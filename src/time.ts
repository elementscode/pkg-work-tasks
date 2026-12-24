import { NotFoundError, Sql, ValidationError, db, sql } from "@elements/app";
import { checkedDay, checkedId, checkedRate, isId, typed } from "./checks";
import { entryCentsSql, timeEntryColumns } from "./columns";
import { About, aboutTask, allowed, authorize, currentUser, requireUser } from "./configure";
import {
  NewTimeEntry,
  Paged,
  TaskChange,
  TimeEntry,
  TimeEntryChanges,
  TimeEntryFilter,
  TimeEntryRow,
  WorkTasksAction,
} from "./models";
import { findTask, resolveRateCents } from "./tasks";
import { timeWithoutMoney } from "./viewer";

/* Whole minutes from one minute to a day. */
function checkedMinutes(minutes: number): number {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    throw new ValidationError("Time is from 1 minute to 24 hours.");
  }

  return minutes;
}

/* The task time is logged on, or a ValidationError when there is none. */
function taskOf(taskId: string): { id: string; billable: boolean } {
  if (!isId(taskId)) {
    throw new ValidationError("Time is logged on a task.");
  }

  const task = db.query<{ id: string; billable: boolean }>`
    select
      t.id,
      t.billable
    from workTasks.tasks t
    where t.id = ${taskId}
  `.first();

  if (!task) {
    throw new ValidationError("No task has that id.");
  }

  return task;
}

/* The id of the task a browser sent to log time on. A value that is not the
   text of an id throws the ValidationError of a missing task, before the
   authorize hook is asked. The value is not converted. */
function sentTaskId(taskId: unknown): string {
  if (!isId(taskId)) {
    throw new ValidationError("Time is logged on a task.");
  }

  return taskId;
}

/* What a request about time on a task is about: the stored task's record,
   client and assignee. Nothing for an id that names no task, which the
   write then refuses. */
function aboutTaskOf(taskId: string): About {
  if (!isId(taskId)) {
    return {};
  }

  const task = db.query<{
    subjectKind: string | null;
    subjectId: string | null;
    clientId: string;
    assigneeUserId: string | null;
  }>`
    select
      t.subjectKind,
      t.subjectId,
      t.clientId,
      t.assigneeUserId
    from workTasks.tasks t
    where t.id = ${taskId}
  `.first();

  return task ? aboutTask(task) : {};
}

/* The stored row of the time entry a browser named by id. For an id no
   entry has, a person who would be refused for some stored entry, which is
   one without both the LogTime and the ManageTime action, gets the same
   ForbiddenError, so the answer does not say whether the id names an entry.
   Only a person with both gets the NotFoundError. A value that is not the
   text of an id names no entry: it gets the NotFoundError and the hook is
   not asked. */
function readTimeEntry(id: unknown): TimeEntry {
  if (!isId(id)) {
    throw new NotFoundError("No time entry has that id.");
  }

  const entry = db.query<TimeEntry>`
    select ${timeEntryColumns()}
    from workTasks.timeEntries e
    where e.id = ${id}
  `.first();

  if (!entry) {
    authorize(WorkTasksAction.LogTime);
    authorize(WorkTasksAction.ManageTime);

    throw new NotFoundError("No time entry has that id.");
  }

  return entry;
}

/**
 * Logs time for a person with no access check and no current user, for an
 * app's seed or job. With no rateCents the entry takes the rate of its task
 * as it is now (the task's, else the project's, else the client's default),
 * and keeps it when a rate changes later. With no billable it takes the
 * task's.
 *
 * @server
 */
export function recordTime(input: NewTimeEntry & { userId: string }): TimeEntry {
  return db.tx(() => {
    const task = taskOf(input.taskId);
    const rateCents = checkedRate(input.rateCents ?? resolveRateCents(task.id));

    return db.query<TimeEntry>`
      insert into workTasks.timeEntries as e (
        taskId,
        userId,
        workedOn,
        minutes,
        note,
        billable,
        rateCents
      ) values (
        ${task.id},
        ${checkedId(input.userId, "The person who did the work")},
        ${checkedDay(input.workedOn, "The day")}::date,
        ${checkedMinutes(input.minutes)},
        ${typed(input.note)}::text,
        ${input.billable ?? task.billable},
        ${rateCents}::bigint
      )
      returning ${timeEntryColumns()}
    `.firstOrThrow();
  });
}

/**
 * Logs time on a task. With no userId it is the current user's, from the
 * app's currentUserId hook. One's own time needs the LogTime action and
 * someone else's needs ManageTime. Giving a rateCents also needs the Bill
 * action, and a caller without it gets the entry back with a rateCents
 * of 0.
 *
 * @rpc
 */
export function logTime(input: NewTimeEntry): TimeEntry {
  const me = requireUser();

  // The two ids are read once, here, and a value that is not an id is
  // refused before the hook is asked. The person the hook's action is
  // chosen by is the person the entry is written for.
  const taskId = sentTaskId(input.taskId);
  const given: unknown = input.userId;
  const userId = given === undefined || given === null ? me : checkedId(given, "The person who did the work");
  const own = userId === me;
  const about = aboutTaskOf(taskId);

  authorize(own ? WorkTasksAction.LogTime : WorkTasksAction.ManageTime, about);

  if (input.rateCents !== undefined) {
    authorize(WorkTasksAction.Bill, about);
  }

  const saved = recordTime({
    taskId,
    userId,
    workedOn: input.workedOn,
    minutes: input.minutes,
    note: input.note,
    billable: billableGiven(input.billable, about),
    rateCents: input.rateCents,
  });

  return allowed(WorkTasksAction.Bill, about) ? saved : timeWithoutMoney(saved);
}

/* The billable a caller gave, when the caller may set it. Whether time is
   billable is a fact of the task, which a person with the ManageTasks action
   for the task decides. For anyone else nothing is given: a new entry takes
   its task's billable and a changed one keeps the stored value. */
function billableGiven(billable: boolean | undefined, about: About): boolean | undefined {
  if (billable === undefined) {
    return undefined;
  }

  return allowed(WorkTasksAction.ManageTasks, { ...about, change: TaskChange.Edit }) ? billable === true : undefined;
}

/* The action a person needs for an entry: LogTime for the current user's
   own entry and ManageTime for anybody else's. */
function timeAction(entry: TimeEntry): WorkTasksAction {
  return entry.userId === currentUser() ? WorkTasksAction.LogTime : WorkTasksAction.ManageTime;
}

/* Authorizes a change to an entry, about the stored task the entry's time
   is logged on. Then refuses a billed entry. */
function authorizeChange(entry: TimeEntry, what: string): void {
  authorize(timeAction(entry), aboutTaskOf(entry.taskId));

  if (entry.invoiceLineId !== null) {
    throw new ValidationError(
      `This time is billed on invoice line ${entry.invoiceLineId} and cannot be ${what}.`,
    );
  }
}

/**
 * Changes a time entry that is not billed. One's own entry needs the
 * LogTime action and someone else's needs ManageTime. A field left out
 * keeps its value. Moving the entry to another task takes that task's rate
 * unless a rateCents is given, and giving one also needs the Bill action. A
 * billed entry is refused with a message that names its invoice line.
 *
 * @rpc
 */
export function updateTimeEntry(id: string, changes: TimeEntryChanges): TimeEntry {
  requireUser();

  // The task the entry moves to is read once, here, and a value that is
  // not an id is refused before the hook is asked. Left out, the entry
  // stays on its task.
  const given: unknown = changes.taskId;
  const movedTo = given === undefined || given === null ? null : sentTaskId(given);
  const stored = readTimeEntry(id);

  authorizeChange(stored, "changed");

  const taskId = movedTo ?? stored.taskId;
  const about = aboutTaskOf(taskId);

  // An entry moved to another task is also asked about that task.
  if (taskId !== stored.taskId) {
    authorize(timeAction(stored), about);
  }

  if (changes.rateCents !== undefined && changes.rateCents !== stored.rateCents) {
    authorize(WorkTasksAction.Bill, about);
  }

  const billable = billableGiven(changes.billable, about) ?? stored.billable;

  const saved = db.tx(() => {
    const task = taskOf(taskId);
    let rateCents = changes.rateCents ?? stored.rateCents;

    if (task.id !== stored.taskId && changes.rateCents === undefined) {
      rateCents = resolveRateCents(task.id);
    }

    return db.query<TimeEntry>`
      update workTasks.timeEntries e
      set
        taskId = ${task.id},
        workedOn = ${checkedDay(changes.workedOn ?? stored.workedOn, "The day")}::date,
        minutes = ${checkedMinutes(changes.minutes ?? stored.minutes)},
        note = ${changes.note === undefined ? stored.note : typed(changes.note)}::text,
        billable = ${billable},
        rateCents = ${checkedRate(rateCents)}::bigint
      where e.id = ${stored.id}
      returning ${timeEntryColumns()}
    `.firstOrThrow();
  });

  return allowed(WorkTasksAction.Bill, about) ? saved : timeWithoutMoney(saved);
}

/**
 * Deletes a time entry that is not billed. One's own entry needs the
 * LogTime action and someone else's needs ManageTime. A billed entry is
 * refused with a message that names its invoice line.
 *
 * @rpc
 */
export function deleteTimeEntry(id: string): void {
  requireUser();

  const stored = readTimeEntry(id);

  authorizeChange(stored, "deleted");

  db.query`
    delete from workTasks.timeEntries e
    where e.id = ${stored.id}
  `;
}

/* The where clause of a time entry filter. */
function timeFilter(filter: TimeEntryFilter): Sql {
  const filters: Sql[] = [sql`true`];

  if (filter.userId !== undefined) {
    filters.push(sql`e.userId = ${checkedId(filter.userId, "A person")}`);
  }

  if (filter.assigneeUserId !== undefined) {
    filters.push(sql`t.assigneeUserId = ${checkedId(filter.assigneeUserId, "An assignee")}`);
  }

  if (filter.clientId !== undefined) {
    filters.push(sql`t.clientId = ${checkedId(filter.clientId, "A client")}`);
  }

  if (filter.projectId !== undefined) {
    filters.push(sql`t.projectId = ${checkedId(filter.projectId, "A project")}`);
  }

  if (filter.taskId !== undefined) {
    filters.push(sql`e.taskId = ${checkedId(filter.taskId, "A task")}`);
  }

  if (filter.fromOn !== undefined) {
    filters.push(sql`e.workedOn >= ${checkedDay(filter.fromOn, "The first day")}::date`);
  }

  if (filter.toOn !== undefined) {
    filters.push(sql`e.workedOn <= ${checkedDay(filter.toOn, "The last day")}::date`);
  }

  if (filter.unbilled === true) {
    filters.push(sql`e.billable and e.invoiceLineId is null`);
  }

  return sql.join(filters, sql` and `);
}

/* The time entries that pass a where clause, the latest day first, each
   with its task, project, client and amount. */
function selectTimeEntries(where: Sql, limit: Sql = sql``): Sql {
  return sql`
    select
      ${timeEntryColumns()},
      t.title as taskTitle,
      t.projectId,
      p.name as projectName,
      t.clientId,
      ${entryCentsSql()}::float8 as amountCents
    from workTasks.timeEntries e
    join workTasks.tasks t on t.id = e.taskId
    left join workTasks.projects p on p.id = t.projectId
    where ${where}
    order by
      e.workedOn desc,
      e.createdAt desc,
      e.id
    ${limit}
  `;
}

/**
 * The time entries that pass a filter, the latest day first, each with its
 * task, project, client and amount. unbilled true keeps the billable
 * entries no invoice has billed.
 *
 * @server
 */
export function listTimeEntries(filter: TimeEntryFilter = {}): TimeEntryRow[] {
  return db.query<TimeEntryRow>(selectTimeEntries(timeFilter(filter))).all();
}

/**
 * One page of the time entries that pass a filter, the latest day first,
 * as listTimeEntries gives them, and how many entries pass the filter.
 * page counts from 1.
 *
 * @server
 */
export function listTimeEntriesPage(filter: TimeEntryFilter, page: number, pageSize: number): Paged<TimeEntryRow> {
  const where = timeFilter(filter);

  const counted = db.query<{ total: number }>`
    select count(*)::int as total
    from workTasks.timeEntries e
    join workTasks.tasks t on t.id = e.taskId
    where ${where}
  `.firstOrThrow();

  const limit = sql`
    limit ${pageSize}::int
    offset ${(page - 1) * pageSize}::int
  `;

  return {
    rows: db.query<TimeEntryRow>(selectTimeEntries(where, limit)).all(),
    total: counted.total,
  };
}
