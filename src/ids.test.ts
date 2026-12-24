import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
  test,
  assert,
  equal,
  throws,
  db,
} from "@elements/app";
import { configure } from "./configure";
import { ClientOption, ListedTask, TaskListData, TaskStatus } from "./models";
import projectLoad from "./pages/project";
import projectsLoad from "./pages/projects";
import taskLoad from "./pages/task";
import tasksLoad from "./pages/tasks";
import timeLoad from "./pages/time";
import { recordProject, saveProject } from "./projects";
import { loadTaskList } from "./task-list";
import { addTask, saveTask, setTaskStatus } from "./tasks";
import { deleteTimeEntry, logTime, recordTime, updateTimeEntry } from "./time";
import { createInvoiceFor } from "./unbilled";
import { ADA, RESPONSE, request, setUp } from "./test-data";

/* The ids in this file are in no other test file. Each has letters, so the
   id in capitals is another text. */
const CLIENT: ClientOption = {
  id: "abcdef11-1d1d-4d1d-8d1d-1d1d1d1d1d1d",
  name: "Ids Held Co",
  defaultRateCents: 10000,
};

const PROJECT_ID = "abcdef12-1d1d-4d1d-8d1d-1d1d1d1d1d1d";

const TASK_ID = "abcdef13-1d1d-4d1d-8d1d-1d1d1d1d1d1d";

const LISTED_ID = "abcdef14-1d1d-4d1d-8d1d-1d1d1d1d1d1d";

const ENTRY_ID = "abcdef15-1d1d-4d1d-8d1d-1d1d1d1d1d1d";

const DEAL = { kind: "deal", id: "abcdef16-1d1d-4d1d-8d1d-1d1d1d1d1d1d" };

/* The person the rows belong to. Ada is the signed-in user. */
const OWNER_ID = "abcdef17-1d1d-4d1d-8d1d-1d1d1d1d1d1d";

const NEW_ID = "abcdef18-1d1d-4d1d-8d1d-1d1d1d1d1d1d";

/* A value that is not the text of an id and that code which converts it to
   text reads as the id: each with its name. */
function shapesOf(id: string): Record<string, unknown> {
  return {
    "an array that holds the id": [id],
    "an object whose toString returns the id": { toString: () => id },
    "a number": 12345,
    "the id with spaces around it": ` ${id} `,
    "the id in capitals": id.toUpperCase(),
  };
}

/* The live list of the record and its one row. */
interface Listed {
  list: TaskListData["tasks"];
  row: ListedTask;
}

/* Another person's project, two tasks and time, written with the functions
   that check no access, and the live list of the record one task is about. */
function ground(): Listed {
  setUp({ clients: () => [CLIENT] });

  const project = recordProject({ clientId: CLIENT.id, name: "Ids Project" });

  db.query`
    update workTasks.projects
    set id = ${PROJECT_ID}
    where id = ${project.id}
  `;

  addTask({ clientId: CLIENT.id, projectId: PROJECT_ID, title: "Ids Task", assigneeUserId: OWNER_ID }, TASK_ID);
  addTask({ clientId: CLIENT.id, title: "Ids Listed", subject: DEAL, assigneeUserId: OWNER_ID }, LISTED_ID);

  const entry = recordTime({ taskId: TASK_ID, userId: OWNER_ID, workedOn: "2026-12-21", minutes: 60 });

  db.query`
    update workTasks.timeEntries
    set id = ${ENTRY_ID}
    where id = ${entry.id}
  `;

  const list = loadTaskList(DEAL, CLIENT.id).tasks;

  return { list, row: list.get(LISTED_ID) as ListedTask };
}

/* Every row of the three tables, as lines, with when it was last changed. */
function stored(): string[] {
  const projects = db.query<{ line: string }>`
    select 'project | ' || p.id::text || ' | ' || p.clientId::text || ' | ' || p.name || ' | ' || p.updatedAt::text as line
    from workTasks.projects p
    order by p.id
  `.all();

  const tasks = db.query<{ line: string }>`
    select
      'task | ' || t.id::text || ' | ' || t.clientId::text || ' | ' || coalesce(t.projectId::text, 'no project')
        || ' | ' || coalesce(t.subjectId::text, 'no record') || ' | ' || t.title || ' | ' || t.status
        || ' | ' || coalesce(t.assigneeUserId::text, 'nobody') || ' | ' || t.updatedAt::text as line
    from workTasks.tasks t
    order by t.id
  `.all();

  const entries = db.query<{ line: string }>`
    select
      'time | ' || e.id::text || ' | ' || e.taskId::text || ' | ' || e.userId::text || ' | ' || e.minutes::text
        || ' | ' || e.updatedAt::text as line
    from workTasks.timeEntries e
    order by e.id
  `.all();

  return [...projects, ...tasks, ...entries].map((row) => row.line);
}

/* The ids of the stored rows, in the order stored() gives them. */
function storedIds(lines: string[]): string[] {
  return lines.map((line) => line.split(" | ")[1]);
}

/*
 * Every argument of a page, an @rpc function and a handler of the live list
 * that names a row or a record, with the real id it is tested with and a
 * call that sends a value in its place. The ids of the other arguments are
 * real, so only the one value is wrong.
 */
function entryPoints(listed: Listed): Record<string, { id: string; call: (sent: any) => unknown }> {
  const kept = { id: TASK_ID, clientId: CLIENT.id, title: "Ids Task" };
  const added = { title: "Ids Added", status: TaskStatus.Todo, assigneeUserId: null, dueOn: null, billable: true };
  const day = { workedOn: "2026-12-22", minutes: 30 };

  return {
    "task load params.id": { id: TASK_ID, call: (sent) => taskLoad(request({ id: sent }), RESPONSE) },
    "project load params.id": { id: PROJECT_ID, call: (sent) => projectLoad(request({ id: sent }), RESPONSE) },
    "saveTask id": { id: TASK_ID, call: (sent) => saveTask({ ...kept, id: sent, title: "Ids Taken" }) },
    "saveTask clientId of a new task": { id: CLIENT.id, call: (sent) => saveTask({ clientId: sent, title: "Ids New" }) },
    "saveTask clientId of a stored task": { id: CLIENT.id, call: (sent) => saveTask({ ...kept, clientId: sent }) },
    "saveTask projectId": { id: PROJECT_ID, call: (sent) => saveTask({ ...kept, projectId: sent }) },
    "saveTask subject.id": { id: DEAL.id, call: (sent) => saveTask({ ...kept, subject: { kind: DEAL.kind, id: sent } }) },
    "saveTask assigneeUserId": { id: OWNER_ID, call: (sent) => saveTask({ ...kept, assigneeUserId: sent }) },
    "setTaskStatus id": { id: TASK_ID, call: (sent) => setTaskStatus(sent, TaskStatus.Done) },
    "saveProject id": { id: PROJECT_ID, call: (sent) => saveProject({ id: sent, clientId: CLIENT.id, name: "Ids Taken" }) },
    "saveProject clientId of a new project": {
      id: CLIENT.id,
      call: (sent) => saveProject({ clientId: sent, name: "Ids New" }),
    },
    "saveProject clientId of a stored project": {
      id: CLIENT.id,
      call: (sent) => saveProject({ id: PROJECT_ID, clientId: sent, name: "Ids Project" }),
    },
    "logTime taskId": { id: TASK_ID, call: (sent) => logTime({ ...day, taskId: sent }) },
    "logTime userId": { id: OWNER_ID, call: (sent) => logTime({ ...day, taskId: TASK_ID, userId: sent }) },
    "updateTimeEntry id": { id: ENTRY_ID, call: (sent) => updateTimeEntry(sent, { minutes: 5 }) },
    "updateTimeEntry taskId": { id: LISTED_ID, call: (sent) => updateTimeEntry(ENTRY_ID, { taskId: sent }) },
    "deleteTimeEntry id": { id: ENTRY_ID, call: (sent) => deleteTimeEntry(sent) },
    "createInvoiceFor clientId": { id: CLIENT.id, call: (sent) => createInvoiceFor(sent) },
    "a list's insert id": { id: TASK_ID, call: (sent) => listed.list.insert({ ...added, id: sent }) },
    "a list's insert assigneeUserId": {
      id: OWNER_ID,
      call: (sent) => listed.list.insert({ ...added, id: NEW_ID, assigneeUserId: sent }),
    },
    "a list's update id": {
      id: LISTED_ID,
      call: (sent) => listed.list.update({ ...listed.row, id: sent, status: TaskStatus.Done }),
    },
    "a list's update assigneeUserId": {
      id: OWNER_ID,
      call: (sent) => listed.list.update({ ...listed.row, assigneeUserId: sent, status: TaskStatus.Done }),
    },
  };
}

test("ids", () => {
  test("a value that is not the text of an id is refused by every page, @rpc function and list handler before the hook is asked, and nothing is written", () => {
    let asked = 0;

    const listed = ground();

    setUp({
      clients: () => [CLIENT],

      authorize: () => {
        asked++;

        return true;
      },
    });

    const before = stored();

    equal(storedIds(before), [PROJECT_ID, TASK_ID, LISTED_ID, ENTRY_ID]);

    for (const [name, entry] of Object.entries(entryPoints(listed))) {
      for (const [shape, sent] of Object.entries(shapesOf(entry.id))) {
        const err = throws(() => entry.call(sent));

        assert(
          err instanceof NotFoundError || err instanceof ValidationError,
          `${name} sent ${shape} threw ${err}`,
        );

        equal([name, shape, asked], [name, shape, 0]);
        equal([name, shape, stored()], [name, shape, before]);
      }
    }
  });

  test("the real id is taken by every one of them: the hook is asked, and refuses", () => {
    let asked = 0;

    const listed = ground();

    setUp({
      clients: () => [CLIENT],

      authorize: () => {
        asked++;

        return false;
      },
    });

    const before = stored();

    for (const [name, entry] of Object.entries(entryPoints(listed))) {
      const was = asked;
      const err = throws(() => entry.call(entry.id));

      assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      equal([name, asked], [name, was + 1]);
    }

    equal(stored(), before);
  });

  test("a page an app limits with a value that is not an id holds no row", () => {
    ground();

    const capitals = { onlyClient: CLIENT.id.toUpperCase() };
    const padded = { onlyAssignee: ` ${OWNER_ID} ` };

    for (const limit of [capitals, padded]) {
      equal(tasksLoad(request(), RESPONSE, limit).tasks, []);
      equal(tasksLoad(request({}, { view: "list" }), RESPONSE, limit).total, 0);
      equal(projectsLoad(request(), RESPONSE, limit).projects, []);
      equal(timeLoad(request(), RESPONSE, limit).tasks, []);
      assert(throws(() => projectLoad(request({ id: PROJECT_ID }), RESPONSE, limit)) instanceof NotFoundError);
    }

    equal(tasksLoad(request(), RESPONSE, capitals).clients, []);

    // The same limits as ids hold the rows.
    equal(tasksLoad(request(), RESPONSE, { onlyClient: CLIENT.id }).tasks.length, 2);
    equal(projectsLoad(request(), RESPONSE, { onlyAssignee: OWNER_ID }).projects.length, 1);
  });

  test("a task sent with another client's id in capitals is not added to that client", () => {
    ground();

    // A person who may work for every client but one: the hook refuses the
    // id of that client. The app passes no clients hook, so every client id
    // is taken as given.
    configure({}, {
      currentUserId: () => ADA.id,
      authorize: (action, about) => about.clientId !== CLIENT.id,
    });

    const before = stored();
    const err = throws(() => saveTask({ clientId: CLIENT.id.toUpperCase(), title: "Ids Stranger" }));

    assert(err instanceof ValidationError, `saveTask threw ${err}`);

    equal(stored(), before);
    equal(storedIds(before), [PROJECT_ID, TASK_ID, LISTED_ID, ENTRY_ID]);
  });
});
