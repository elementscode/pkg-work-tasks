import { NotFoundError, Sql, ValidationError, db, sql } from "@elements/app";
import { checkedDay, checkedId, checkedRate, checkedSubject, isId, optionalDay, optionalId, typed } from "./checks";
import { taskColumns } from "./columns";
import { About, aboutTask, allowed, authorize, clientOptions, requireUser } from "./configure";
import {
  NewTask,
  Paged,
  Subject,
  TASK_STATUSES,
  Task,
  TaskChange,
  TaskFilter,
  TaskStatus,
  TaskWithTotals,
  WorkTasksAction,
} from "./models";
import { checkClientOffered } from "./projects";
import { taskWithoutMoney } from "./viewer";

/* Every task that passes a filter, with the minutes logged on it and the
   name of its project. The open tasks come first, the soonest due at the
   top, then the done ones, the last finished at the top. */
function selectTasks(filter: Sql, limit: Sql): Sql {
  return sql`
    select
      ${taskColumns()},
      coalesce((
        select sum(e.minutes)
        from workTasks.timeEntries e
        where e.taskId = t.id
      ), 0)::int as minutes,
      p.name as projectName
    from workTasks.tasks t
    left join workTasks.projects p on p.id = t.projectId
    where ${filter}
    order by
      arrayPosition(${Object.values(TaskStatus)}::text[], t.status),
      t.completedAt desc nulls last,
      t.dueOn nulls last,
      t.createdAt,
      t.id
    ${limit}
  `;
}

/* The where clause of a task filter. */
function taskFilter(filter: TaskFilter): Sql {
  const filters: Sql[] = [sql`true`];

  if (filter.clientId !== undefined) {
    filters.push(sql`t.clientId = ${checkedId(filter.clientId, "A client")}`);
  }

  if (filter.projectId !== undefined) {
    filters.push(sql`t.projectId = ${checkedId(filter.projectId, "A project")}`);
  }

  if (filter.subject !== undefined) {
    const subject = checkedSubject(filter.subject);

    filters.push(sql`t.subjectKind = ${subject.kind} and t.subjectId = ${subject.id}`);
  }

  if (filter.assigneeUserId !== undefined) {
    filters.push(sql`t.assigneeUserId = ${checkedId(filter.assigneeUserId, "An assignee")}`);
  }

  if (filter.status !== undefined) {
    filters.push(sql`t.status = ${filter.status}`);
  }

  if (filter.dueBy !== undefined) {
    filters.push(sql`t.dueOn <= ${checkedDay(filter.dueBy, "The due day")}::date`);
  }

  if (filter.open === true) {
    filters.push(sql`t.status <> ${TaskStatus.Done}`);
  }

  if (filter.open === false) {
    filters.push(sql`t.status = ${TaskStatus.Done}`);
  }

  return sql.join(filters, sql` and `);
}

/**
 * The tasks that pass a filter, each with the minutes logged on it and the
 * name of its project. The open tasks come first, the soonest due at the
 * top, then the done ones, the last finished at the top.
 *
 * @server
 */
export function listTasks(filter: TaskFilter = {}): TaskWithTotals[] {
  return db.query<TaskWithTotals>(selectTasks(taskFilter(filter), sql``)).all();
}

/**
 * One page of the tasks that pass a filter, in the order listTasks gives
 * them, and how many tasks pass the filter. page counts from 1.
 *
 * @server
 */
export function listTasksPage(filter: TaskFilter, page: number, pageSize: number): Paged<TaskWithTotals> {
  const where = taskFilter(filter);

  const counted = db.query<{ total: number }>`
    select count(*)::int as total
    from workTasks.tasks t
    where ${where}
  `.firstOrThrow();

  const limit = sql`
    limit ${pageSize}::int
    offset ${(page - 1) * pageSize}::int
  `;

  return {
    rows: db.query<TaskWithTotals>(selectTasks(where, limit)).all(),
    total: counted.total,
  };
}

/**
 * The done tasks that pass a filter, the last finished first, and no more
 * than `count` of them. The board's Done column reads it.
 *
 * @server
 */
export function listRecentlyDone(filter: TaskFilter, count: number): TaskWithTotals[] {
  const done = taskFilter({ ...filter, status: undefined, open: false });

  return db.query<TaskWithTotals>(selectTasks(done, sql`limit ${count}::int`)).all();
}

/**
 * The tasks a board draws: every open task that passes a filter, then the
 * `doneCount` done ones finished last.
 *
 * @server
 */
export function listBoardTasks(filter: TaskFilter, doneCount: number): TaskWithTotals[] {
  return listTasks({ ...filter, open: true }).concat(listRecentlyDone(filter, doneCount));
}

/**
 * The task with an id, with the minutes logged on it and the name of its
 * project. It throws a NotFoundError when no task has the id.
 *
 * @server
 */
export function findTask(id: string): TaskWithTotals {
  const task = storedTask(id);

  if (task === null) {
    throw new NotFoundError("No task has that id.");
  }

  return task;
}

/**
 * The task with an id, as findTask gives it, or null when no task has the
 * id.
 *
 * @server
 */
export function storedTask(id: string): TaskWithTotals | null {
  if (!isId(id)) {
    return null;
  }

  return db.query<TaskWithTotals>(selectTasks(sql`t.id = ${id}`, sql``)).first() ?? null;
}

/**
 * The task a browser named by id, for an action. For an id no task has, a
 * caller the hook refuses for the action gets the ForbiddenError a stored
 * task would give, so the answer does not say whether the id names a task.
 * Only a caller the hook allows gets the NotFoundError. `about` is what the
 * hook is asked about when there is no task. The caller then asks the hook
 * about the task returned. A value that is not the text of an id names no
 * task: it gets the NotFoundError and the hook is not asked.
 *
 * @server
 */
export function taskNamed(id: unknown, action: WorkTasksAction, about: About = {}): TaskWithTotals {
  if (!isId(id)) {
    throw new NotFoundError("No task has that id.");
  }

  const task = storedTask(id);

  if (task === null) {
    authorize(action, about);

    throw new NotFoundError("No task has that id.");
  }

  return task;
}

/* What a task will hold: the input over the stored row, checked. */
function checkedTask(input: NewTask, stored: Task | null): Omit<Task, "id" | "createdAt" | "updatedAt" | "completedAt"> {
  const title = (input.title ?? "").trim();
  const status = input.status ?? stored?.status ?? TaskStatus.Todo;
  const projectId = input.projectId === undefined ? stored?.projectId ?? null : input.projectId;
  const assigneeUserId = input.assigneeUserId === undefined ? stored?.assigneeUserId ?? null : input.assigneeUserId;
  const dueOn = input.dueOn === undefined ? stored?.dueOn ?? null : input.dueOn;
  const rateCents = input.rateCents === undefined ? stored?.rateCents ?? null : input.rateCents;
  let subject: Subject | null = stored?.subjectKind && stored.subjectId
    ? { kind: stored.subjectKind, id: stored.subjectId }
    : null;

  if (input.subject !== undefined) {
    subject = input.subject === null ? null : checkedSubject(input.subject);
  }

  if (title === "") {
    throw new ValidationError("A task needs a title.");
  }

  if (!TASK_STATUSES.includes(status)) {
    throw new ValidationError("A task is todo, doing or done.");
  }

  return {
    clientId: checkedId(input.clientId, "A task's client"),
    projectId: projectId === null || projectId === "" ? null : checkedId(projectId, "A task's project"),
    subjectKind: subject === null ? null : subject.kind,
    subjectId: subject === null ? null : subject.id,
    title,
    notes: input.notes === undefined ? stored?.notes ?? null : typed(input.notes),
    status,
    assigneeUserId: assigneeUserId === null || assigneeUserId === "" ? null : checkedId(assigneeUserId, "An assignee"),
    dueOn: optionalDay(dueOn, "The due day"),
    billable: input.billable ?? stored?.billable ?? true,
    rateCents: checkedRate(rateCents),
  };
}

/* Refuses a project that is not a project of the client. The database
   holds the same rule with the foreign key on the pair. */
function checkProjectOfClient(projectId: string | null, clientId: string): void {
  if (projectId === null) {
    return;
  }

  const project = db.query<{ clientId: string }>`
    select p.clientId
    from workTasks.projects p
    where p.id = ${projectId}
  `.first();

  if (!project) {
    throw new ValidationError("No project has that id.");
  }

  if (project.clientId !== clientId) {
    throw new ValidationError("That project belongs to another client.");
  }
}

/* Refuses to move a task to another client once any of its time is billed.
   The database holds the same rule with a trigger. */
function checkNoBilledTime(taskId: string): void {
  const billed = db.query<{ id: string }>`
    select e.id
    from workTasks.timeEntries e
    where
      e.taskId = ${taskId}
      and e.invoiceLineId is not null
    limit 1
  `;

  if (!billed.empty()) {
    throw new ValidationError("A task with billed time cannot move to another client.");
  }
}

/**
 * Adds a task, or with an id changes it, with no access check. An app calls
 * it from a seed or a job. In a change, a field left out keeps its value. A
 * status of done sets completedAt to now, and any other status clears it.
 * A task's project must be a project of the task's client.
 *
 * @server
 */
export function recordTask(input: NewTask): Task {
  return db.tx(() => {
    if (input.id === undefined) {
      return addTask(input, null);
    }

    const stored = findTask(input.id);
    const changed = checkedTask(input, stored);

    checkProjectOfClient(changed.projectId, changed.clientId);

    if (changed.clientId !== stored.clientId) {
      checkNoBilledTime(stored.id);
    }

    // A task that was already done keeps the instant it was finished.
    return db.query<Task>`
      update workTasks.tasks t
      set
        clientId = ${changed.clientId},
        projectId = ${changed.projectId}::uuid,
        subjectKind = ${changed.subjectKind}::text,
        subjectId = ${changed.subjectId}::uuid,
        title = ${changed.title},
        notes = ${changed.notes}::text,
        status = ${changed.status},
        assigneeUserId = ${changed.assigneeUserId}::uuid,
        dueOn = ${changed.dueOn}::date,
        billable = ${changed.billable},
        rateCents = ${changed.rateCents}::bigint,
        completedAt = case when ${changed.status === TaskStatus.Done}::boolean then coalesce(t.completedAt, now()) end
      where t.id = ${stored.id}
      returning ${taskColumns()}
    `.firstOrThrow();
  });
}

/**
 * Adds a task with no access check. id is the id a browser gave the row it
 * already shows, and null lets the database give one.
 *
 * @server
 */
export function addTask(input: NewTask, id: string | null): Task {
  const added = checkedTask(input, null);

  checkProjectOfClient(added.projectId, added.clientId);

  return db.query<Task>`
    insert into workTasks.tasks as t (
      id,
      clientId,
      projectId,
      subjectKind,
      subjectId,
      title,
      notes,
      status,
      assigneeUserId,
      dueOn,
      billable,
      rateCents,
      completedAt
    ) values (
      coalesce(${id}::uuid, uuidGenerateV7()),
      ${added.clientId},
      ${added.projectId}::uuid,
      ${added.subjectKind}::text,
      ${added.subjectId}::uuid,
      ${added.title},
      ${added.notes}::text,
      ${added.status},
      ${added.assigneeUserId}::uuid,
      ${added.dueOn}::date,
      ${added.billable},
      ${added.rateCents}::bigint,
      case when ${added.status === TaskStatus.Done}::boolean then now() end
    )
    returning ${taskColumns()}
  `.firstOrThrow();
}

/**
 * Adds a task, or with an id changes it. A status of done sets completedAt.
 * The authorize hook is given the stored task's record, client and
 * assignee for a change, and the new ones for a new task or a task the
 * change moves to another record or client. Its `about.change` is
 * TaskChange.Add for a new task, TaskChange.Status for an input that
 * changes the status and no other field, and TaskChange.Edit otherwise.
 * Setting or changing a task's rate also needs the Bill action, and a
 * caller without it gets the task back with a null rateCents.
 *
 * @rpc
 */
export function saveTask(input: NewTask): Task {
  requireUser();

  // Every id the browser sent is read once, here, and a value that is not
  // an id is refused before the hook is asked. Every line below uses these
  // values and never the ones the browser sent.
  const sent = sentTask(input);
  const edit = { change: TaskChange.Edit };
  const stored = sent.id === undefined ? null : taskNamed(sent.id, WorkTasksAction.ManageTasks, edit);
  const before = stored === null ? null : aboutTask(stored);
  const after = aboutSaved(sent, stored);
  const change = stored === null ? TaskChange.Add : changeOf(sent, stored);

  // A change is asked about the stored task. A new task, and a change that
  // moves a task to another record or another client, is asked about the
  // record and the client the task is written under.
  if (before !== null) {
    authorize(WorkTasksAction.ManageTasks, { ...before, change });
  }

  if (before === null || !sameRecord(before, after)) {
    authorize(WorkTasksAction.ManageTasks, { ...after, change });
  }

  if (sent.rateCents !== undefined && sent.rateCents !== (stored?.rateCents ?? null)) {
    authorize(WorkTasksAction.Bill, before ?? after);
  }

  if (stored === null || stored.clientId !== sent.clientId) {
    checkClientOffered(sent.clientId);
  }

  const saved = recordTask(sent);

  return allowed(WorkTasksAction.Bill, aboutTask(saved)) ? saved : taskWithoutMoney(saved);
}

/* The task saveTask was sent, with every id in it checked: the task's own,
   its client's, its project's, its record's and its assignee's. An id that
   is not the text of a row id throws here, before the authorize hook is
   asked: the NotFoundError of a task for the task's own id, and the
   ValidationError of the field for the others. A project and an assignee
   sent as empty text are none, which is null. */
function sentTask(input: NewTask): NewTask {
  if (input.id !== undefined && !isId(input.id)) {
    throw new NotFoundError("No task has that id.");
  }

  return {
    ...input,
    clientId: checkedId(input.clientId, "A task's client"),
    projectId: optionalId(input.projectId, "A task's project"),
    subject: input.subject === undefined || input.subject === null ? input.subject : checkedSubject(input.subject),
    assigneeUserId: optionalId(input.assigneeUserId, "An assignee"),
  };
}

/* What a task will be about once what was sent is saved over the stored
   task. sent is what sentTask() returned, so every id in it is an id. */
function aboutSaved(sent: NewTask, stored: Task | null): About {
  const kept = stored === null ? null : aboutTask(stored);

  return {
    subject: sent.subject === undefined ? kept?.subject ?? null : sent.subject,
    clientId: sent.clientId,
    assigneeUserId: sent.assigneeUserId === undefined ? kept?.assigneeUserId ?? null : sent.assigneeUserId,
  };
}

/* What an input does to the stored task it names: Status when it changes
   the status and every other field it gives is the stored one, and Edit
   otherwise. It is worked out here from the stored row, and nothing a
   browser sends says which it is. */
function changeOf(input: NewTask, stored: Task): TaskChange {
  const kept = (given: unknown, held: unknown): boolean => {
    return given === undefined || given === held || (given === "" && held === null);
  };

  const sameSubject = input.subject === undefined || (
    input.subject === null
      ? stored.subjectKind === null && stored.subjectId === null
      : input.subject.kind === stored.subjectKind && input.subject.id === stored.subjectId
  );

  const same = input.clientId === stored.clientId
    && typeof input.title === "string"
    && input.title.trim() === stored.title
    && kept(input.projectId, stored.projectId)
    && sameSubject
    && (input.notes === undefined || typed(input.notes) === stored.notes)
    && kept(input.assigneeUserId, stored.assigneeUserId)
    && kept(input.dueOn, stored.dueOn)
    && kept(input.billable, stored.billable)
    && kept(input.rateCents, stored.rateCents);

  return same && input.status !== undefined && input.status !== stored.status
    ? TaskChange.Status
    : TaskChange.Edit;
}

/* Whether two requests name the same record and the same client. */
function sameRecord(a: About, b: About): boolean {
  return a.clientId === b.clientId
    && (a.subject?.kind ?? null) === (b.subject?.kind ?? null)
    && (a.subject?.id ?? null) === (b.subject?.id ?? null);
}

/**
 * Sets a task's status. Done sets completedAt to now, and any other status
 * clears it. A caller without the Bill action gets the task back with a
 * null rateCents.
 *
 * @rpc
 */
export function setTaskStatus(id: string, status: TaskStatus): Task {
  requireUser();

  const change = TaskChange.Status;
  const stored = taskNamed(id, WorkTasksAction.ManageTasks, { change });

  authorize(WorkTasksAction.ManageTasks, { ...aboutTask(stored), change });

  const saved = recordTask({ id: stored.id, clientId: stored.clientId, title: stored.title, status });

  return allowed(WorkTasksAction.Bill, aboutTask(saved)) ? saved : taskWithoutMoney(saved);
}

/**
 * The hourly rate, in whole cents, of time logged on a task now: the task's
 * rate, else its project's, else the default rate of its client from the
 * app's clients hook, else 0.
 *
 * @server
 */
export function resolveRateCents(taskId: string): number {
  if (!isId(taskId)) {
    throw new NotFoundError("No task has that id.");
  }

  const rates = db.query<{ clientId: string; taskRateCents: number | null; projectRateCents: number | null }>`
    select
      t.clientId,
      t.rateCents::float8 as taskRateCents,
      p.rateCents::float8 as projectRateCents
    from workTasks.tasks t
    left join workTasks.projects p on p.id = t.projectId
    where t.id = ${taskId}
  `.firstOrThrow("No task has that id.");

  if (rates.taskRateCents !== null) {
    return rates.taskRateCents;
  }

  if (rates.projectRateCents !== null) {
    return rates.projectRateCents;
  }

  const client = clientOptions().find((each) => each.id === rates.clientId);

  return client ? client.defaultRateCents : 0;
}
