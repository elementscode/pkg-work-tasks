import { ForbiddenError, LiveTable, NotFoundError, Sql, db, sql } from "@elements/app";
import { checkedId, checkedSubject, isId, optionalId } from "./checks";
import { aboutTask, allowed, authorize, currentUser, requireUser, userOptions } from "./configure";
import {
  ListedTask,
  PageOptions,
  Subject,
  TaskChange,
  TaskListData,
  TaskStatus,
  WorkTasksAction,
  localDay,
} from "./models";
import { checkClientOffered } from "./projects";
import { addTask, recordTask, storedTask } from "./tasks";

/* How long a finished task stays on a record's list. */
const DONE_DAYS = 30;

/* The tasks of a list that pass a where clause: the open ones, and the ones
   finished in the last DONE_DAYS days. */
function listedSelect(where: Sql): Sql {
  return sql`
    select
      t.id,
      t.createdAt,
      t.clientId,
      t.subjectKind,
      t.subjectId,
      t.title,
      t.status,
      t.assigneeUserId,
      t.dueOn::text as dueOn,
      t.billable,
      t.completedAt
    from workTasks.tasks t
    where
      ${where}
      and (
        t.status <> ${TaskStatus.Done}        or t.completedAt >= now() - make_interval(days => ${DONE_DAYS}::int)
      )
  `;
}

/* The where clause of one list: the tasks about its record that are filed
   under its client. */
function ofList(item: Partial<ListedTask>): Sql {
  const subject = subjectOf(item);
  const clientId = checkedId(item.clientId, "A task's client");

  return sql`
    t.subjectKind = ${subject.kind}
    and t.subjectId = ${subject.id}
    and t.clientId = ${clientId}
  `;
}

/* The record a row of a list belongs to. */
function subjectOf(item: Partial<ListedTask>): Subject {
  return checkedSubject({ kind: item.subjectKind ?? "", id: item.subjectId ?? "" });
}

/* One stored row of a record's list. */
function readListed(id: string): ListedTask {
  return db.query<ListedTask>(listedSelect(sql`t.id = ${id}`)).firstOrThrow("No task has that id.");
}

/* Adds the task a list's form sent, filed under the list's client and about
   the list's record. Both are columns of the view's partition, so a row
   that names another client or another record is refused before this
   function is called. It keeps the id the browser gave it. */
function addListed(item: Partial<ListedTask>): ListedTask {
  // Every id of the row is read once, here, and a value that is not an id
  // is refused before the hook is asked. The task is added with these
  // values and never with the ones the browser sent.
  const clientId = checkedId(item.clientId, "A task's client");
  const subject = subjectOf(item);
  const assigneeUserId = optionalId(item.assigneeUserId, "An assignee") ?? null;
  const id = checkedId(item.id, "A task");

  authorize(WorkTasksAction.ManageTasks, {
    subject,
    clientId,
    assigneeUserId,
    change: TaskChange.Add,
  });

  checkClientOffered(clientId);

  return db.tx(() => {
    const added = addTask(
      {
        clientId,
        subject,
        title: item.title ?? "",
        assigneeUserId,
        dueOn: item.dueOn ?? null,
        billable: item.billable === true,
      },
      id,
    );

    return readListed(added.id);
  });
}

/* Saves what a list changes of a task: its title, status, assignee and due
   day. The client and the record stay as stored. A task that is not about
   the list's record, or not filed under the list's client, is not found,
   so a list changes only its own tasks. */
function changeListed(item: ListedTask): ListedTask {
  requireUser();

  // Every id of the row is read once, here, and a value that is not an id
  // is refused before the hook is asked.
  const subject = subjectOf(item);
  const clientId = checkedId(item.clientId, "A task's client");
  const assigneeUserId = optionalId(item.assigneeUserId, "An assignee");
  const id: unknown = item.id;

  if (!isId(id)) {
    throw new NotFoundError("No task has that id.");
  }

  const stored = storedTask(id);

  // No task, or a task of another list. A person the hook refuses for the
  // list is refused here as for a task of the list, so the answer does not
  // say whether the id names a task.
  if (
    stored === null
    || stored.subjectKind !== subject.kind
    || stored.subjectId !== subject.id
    || stored.clientId !== clientId
  ) {
    authorize(WorkTasksAction.ManageTasks, { subject, clientId, change: TaskChange.Edit });

    throw new NotFoundError("No task has that id.");
  }

  // A row that keeps the stored title, assignee and due day changes the
  // status and nothing else.
  const statusOnly = item.title === stored.title
    && (assigneeUserId ?? null) === stored.assigneeUserId
    && (item.dueOn ?? null) === stored.dueOn
    && item.status !== stored.status;

  // The hook is asked about the stored task, never about the row sent.
  authorize(WorkTasksAction.ManageTasks, {
    ...aboutTask(stored),
    change: statusOnly ? TaskChange.Status : TaskChange.Edit,
  });

  return db.tx(() => {
    recordTask({
      id: stored.id,
      clientId: stored.clientId,
      title: item.title,
      status: item.status,
      assigneeUserId,
      dueOn: item.dueOn,
    });

    return readListed(stored.id);
  });
}

/**
 * The live rows of every record's task list. A view of it is the tasks
 * about one record that are filed under one client, and `loadTaskList`
 * opens one. A write through a view needs the ManageTasks action, and a
 * write from anywhere else reaches the open views through the trigger of
 * the migration. No task is deleted.
 */
export const listedTasks: LiveTable<ListedTask> = new LiveTable<ListedTask>({
  table: "workTasks.tasks",
  channel: "workTasks.tasks",
  fields: ["subjectKind", "subjectId", "clientId"],
  select: (partition) => listedSelect(ofList(partition as Partial<ListedTask>)),
  insert: (item) => addListed(item),
  update: (item) => changeListed(item),

  delete: () => {
    throw new ForbiddenError();
  },
});

/**
 * What `<TaskList>` draws for one record: a live view of the open tasks
 * about it and the ones finished lately, the people a task can be assigned
 * to, and whether the current person may add and complete tasks. An app's
 * page calls it in its route and passes the result to the template.
 * clientId is the client a task added through the list is filed under.
 * With `billing: false` in options an added task is not billable. It needs
 * the Read action.
 *
 * @server
 */
export function loadTaskList(subject: Subject, clientId: string, options: PageOptions = {}): TaskListData {
  const ref = checkedSubject(subject);
  const client = checkedId(clientId, "A task's client");
  const about = { subject: ref, clientId: client };

  authorize(WorkTasksAction.Read, about);

  return {
    subject: ref,
    clientId: client,
    billable: options.billing !== false,
    tasks: listedTasks.view({ subjectKind: ref.kind, subjectId: ref.id, clientId: client }),
    users: userOptions(),
    currentUserId: currentUser(),
    canManage: allowed(WorkTasksAction.ManageTasks, about),
    today: localDay(new Date()),
  };
}
