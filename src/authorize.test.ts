import { ForbiddenError, NotFoundError, test, assert, equal, throws, db, uuidv7 } from "@elements/app";
import { allowed, configure } from "./configure";
import { ListedTask, TaskStatus, UnbilledLine, WorkTasksAction, WorkTasksRequest } from "./models";
import { loadTaskList } from "./task-list";
import projectLoad from "./pages/project";
import projectsLoad from "./pages/projects";
import taskLoad from "./pages/task";
import tasksLoad from "./pages/tasks";
import timeLoad from "./pages/time";
import unbilledLoad from "./pages/unbilled";
import { recordProject, saveProject } from "./projects";
import { recordTask, saveTask, setTaskStatus } from "./tasks";
import { deleteTimeEntry, logTime, recordTime, updateTimeEntry } from "./time";
import { createInvoiceFor, markBilled } from "./unbilled";
import { ADA, BEN, HARBOR, LINE_ONE, NORTHWIND, RESPONSE, allowOnly, request, setUp } from "./test-data";

/* Two invented records of an app that tasks are about. */
const DEAL_A = { kind: "deal", id: "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1" };

const DEAL_B = { kind: "deal", id: "b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2" };

const ACTIONS = [
  WorkTasksAction.Read,
  WorkTasksAction.ManageTasks,
  WorkTasksAction.ManageProjects,
  WorkTasksAction.LogTime,
  WorkTasksAction.ManageTime,
  WorkTasksAction.Bill,
];

type Calls = Record<string, () => unknown>;

/* The rows the guarded functions act on. They are written with the
   functions that check no access, so they exist whatever the hook refuses.
   Ada is the current user, so adas is her own time and bens is someone
   else's. */
function rows(projectName: string = "Website") {
  const website = recordProject({ clientId: HARBOR.id, name: projectName });
  const home = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page" });
  const catalog = recordTask({ clientId: NORTHWIND.id, title: "Catalog" });
  const adas = recordTime({ taskId: home.id, userId: ADA.id, workedOn: "2026-12-21", minutes: 60 });
  const bens = recordTime({ taskId: home.id, userId: BEN.id, workedOn: "2026-12-21", minutes: 60 });

  recordTime({ taskId: catalog.id, userId: ADA.id, workedOn: "2026-12-21", minutes: 60 });

  return { website, home, catalog, adas, bens };
}

type Rows = ReturnType<typeof rows>;

/* How many rows each table holds, how many are billed, and when a row was
   last changed, so a refused write that still wrote is seen. */
function counts(): unknown {
  return db.query`
    select
      (select count(*) from workTasks.projects)::int as projects,
      (select count(*) from workTasks.tasks)::int as tasks,
      (select count(*) from workTasks.timeEntries)::int as entries,
      (select count(*) from workTasks.timeEntries where invoiceLineId is not null)::int as billed,
      (select max(updatedAt) from workTasks.projects) as projectChangedAt,
      (select max(updatedAt) from workTasks.tasks) as taskChangedAt,
      (select max(updatedAt) from workTasks.timeEntries) as entryChangedAt
  `.firstOrThrow();
}

/* Every function a browser can reach, under the action it passes to the
   authorize hook. */
function guarded(made: Rows): Record<WorkTasksAction, Calls> {
  return {
    [WorkTasksAction.Read]: {
      "tasks load": () => tasksLoad(request(), RESPONSE),
      "task load": () => taskLoad(request({ id: made.home.id }), RESPONSE),
      "projects load": () => projectsLoad(request(), RESPONSE),
      "project load": () => projectLoad(request({ id: made.website.id }), RESPONSE),
      "time load": () => timeLoad(request(), RESPONSE),
    },

    [WorkTasksAction.ManageTasks]: {
      "saveTask adds": () => saveTask({ clientId: HARBOR.id, title: "About page" }),
      "saveTask changes": () => saveTask({ id: made.home.id, clientId: HARBOR.id, title: "Home" }),
      setTaskStatus: () => setTaskStatus(made.home.id, TaskStatus.Doing),
    },

    [WorkTasksAction.ManageProjects]: {
      "saveProject adds": () => saveProject({ clientId: HARBOR.id, name: "Audit" }),
      "saveProject changes": () => saveProject({ id: made.website.id, clientId: HARBOR.id, name: "Site" }),
    },

    [WorkTasksAction.LogTime]: {
      "logTime for oneself": () => logTime({ taskId: made.home.id, workedOn: "2026-12-22", minutes: 30 }),
      "updateTimeEntry of one's own": () => updateTimeEntry(made.adas.id, { minutes: 45 }),
      "deleteTimeEntry of one's own": () => deleteTimeEntry(made.adas.id),
    },

    [WorkTasksAction.ManageTime]: {
      "logTime for someone else": () => logTime({ taskId: made.home.id, userId: BEN.id, workedOn: "2026-12-22", minutes: 30 }),
      "updateTimeEntry of someone else's": () => updateTimeEntry(made.bens.id, { minutes: 45 }),
      "deleteTimeEntry of someone else's": () => deleteTimeEntry(made.bens.id),
    },

    [WorkTasksAction.Bill]: {
      "unbilled load": () => unbilledLoad(request(), RESPONSE),
      createInvoiceFor: () => createInvoiceFor(NORTHWIND.id),
      "saveTask sets a rate": () => saveTask({ id: made.home.id, clientId: HARBOR.id, title: "Home page", rateCents: 20000 }),
      "saveProject sets a rate": () => saveProject({ id: made.website.id, clientId: HARBOR.id, name: "Website", rateCents: 20000 }),
      "saveProject sets a budget": () => saveProject({ id: made.website.id, clientId: HARBOR.id, name: "Website", budgetCents: 500000 }),
      "logTime sets a rate": () => logTime({ taskId: made.home.id, workedOn: "2026-12-22", minutes: 30, rateCents: 100 }),
      "updateTimeEntry sets a rate": () => updateTimeEntry(made.adas.id, { rateCents: 100 }),
    },
  };
}

/* One call of each action that returns when the hook allows it. */
function allowedCalls(made: Rows): Record<WorkTasksAction, () => unknown> {
  return {
    [WorkTasksAction.Read]: () => timeLoad(request(), RESPONSE),
    [WorkTasksAction.ManageTasks]: () => setTaskStatus(made.catalog.id, TaskStatus.Doing),
    [WorkTasksAction.ManageProjects]: () => saveProject({ clientId: NORTHWIND.id, name: "Catalog" }),
    [WorkTasksAction.LogTime]: () => logTime({ taskId: made.catalog.id, workedOn: "2026-12-22", minutes: 30 }),
    [WorkTasksAction.ManageTime]: () => logTime({ taskId: made.catalog.id, userId: BEN.id, workedOn: "2026-12-22", minutes: 30 }),
    [WorkTasksAction.Bill]: () => createInvoiceFor(NORTHWIND.id),
  };
}

/* The hook an app would pass: it marks every line billed. */
function createInvoice(clientId: string, lines: UnbilledLine[]): string {
  for (const line of lines) {
    markBilled(line.entryIds, LINE_ONE);
  }

  return "INV-0001";
}

/* Checks that a hook which refuses one action refuses every function of
   that action, and no function of another action. The calls are held as
   values, so they are awaited here by hand. */
async function refusesOnly(refused: WorkTasksAction): Promise<void> {
  allowOnly(ACTIONS.filter((action) => action !== refused), { createInvoice });

  const made = rows();

  for (const [name, call] of Object.entries(guarded(made)[refused])) {
    const err = throws(call);

    assert(err instanceof ForbiddenError, `${name} threw ${err}`);
    equal(err.message, `refused ${WorkTasksAction[refused]}`);
  }

  const calls = allowedCalls(made);

  for (const action of ACTIONS) {
    if (action !== refused) {
      await calls[action]();
    }
  }
}

test("authorize", () => {
  test("a hook that refuses Read refuses the five work pages and nothing else", async () => {
    await refusesOnly(WorkTasksAction.Read);
  });

  test("a hook that refuses ManageTasks refuses saveTask and setTaskStatus and nothing else", async () => {
    await refusesOnly(WorkTasksAction.ManageTasks);
  });

  test("a hook that refuses ManageProjects refuses saveProject and nothing else", async () => {
    await refusesOnly(WorkTasksAction.ManageProjects);
  });

  test("a hook that refuses LogTime refuses writes to one's own time and nothing else", async () => {
    await refusesOnly(WorkTasksAction.LogTime);
  });

  test("a hook that refuses ManageTime refuses writes to someone else's time and nothing else", async () => {
    await refusesOnly(WorkTasksAction.ManageTime);
  });

  test("a hook that refuses Bill refuses the unbilled page, the invoice and every rate and budget, and nothing else", async () => {
    await refusesOnly(WorkTasksAction.Bill);
  });

  test("with no hook, every function of every action refuses", () => {
    configure({}, { currentUserId: () => ADA.id });

    const made = rows();

    for (const action of ACTIONS) {
      for (const [name, call] of Object.entries(guarded(made)[action])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      }
    }
  });

  test("a hook that takes no argument allows every action", async () => {
    let asked = 0;

    configure({}, {
      currentUserId: () => ADA.id,
      createInvoice,
      authorize: () => {
        asked++;

        return true;
      },
    });

    const calls = allowedCalls(rows());

    for (const action of ACTIONS) {
      await calls[action]();
    }

    assert(asked >= ACTIONS.length, `the hook was asked ${asked} times`);
  });

  test("an authorize hook that reads the database is awaited, so its refusal stops the call", () => {
    configure({}, {
      currentUserId: () => ADA.id,
      authorize: () => {
        const none = db.query`select 1 from workTasks.tasks`.length;

        if (none === 0) {
          throw new ForbiddenError("refused after a query");
        }

        return true;
      },
    });

    const err = throws(() => saveTask({ clientId: HARBOR.id, title: "About page" }));

    assert(err instanceof ForbiddenError, `threw ${err}`);
    equal(db.query`select 1 from workTasks.tasks`.length, 0);
  });

  test("an async authorize hook that rejects refuses every function of its action, and nothing is written", () => {
    for (const refused of ACTIONS) {
      configure({}, {
        currentUserId: async () => ADA.id,
        createInvoice,
        authorize: async (action) => {
          if (action === refused) {
            throw new ForbiddenError(`refused ${WorkTasksAction[action]}`);
          }

          return true;
        },
      });

      const made = rows(`Website ${WorkTasksAction[refused]}`);
      const before = counts();

      for (const [name, call] of Object.entries(guarded(made)[refused])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} threw ${err}`);
        equal(err.message, `refused ${WorkTasksAction[refused]}`);
      }

      equal(counts(), before);
    }
  });

  test("a hook that returns nothing is refused by every function of every action, and nothing is written", () => {
    // An app written for the old rule: its hook checks and returns nothing.
    configure({}, {
      currentUserId: () => ADA.id,
      createInvoice,
      authorize: (() => {}) as unknown as () => boolean,
    });

    const made = rows();
    const before = counts();

    for (const action of ACTIONS) {
      for (const [name, call] of Object.entries(guarded(made)[action])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      }
    }

    equal(counts(), before);
  });

  test("an async hook that returns true is allowed", async () => {
    configure({}, {
      currentUserId: async () => ADA.id,
      createInvoice,
      authorize: async () => true,
    });

    const calls = allowedCalls(rows());

    for (const action of ACTIONS) {
      await calls[action]();
    }
  });

  test("an async hook that returns false is refused, and false for Bill alone leaves rates out of a page", async () => {
    configure({}, {
      currentUserId: async () => ADA.id,
      createInvoice,
      authorize: async () => false,
    });

    const made = rows();
    const before = counts();

    for (const action of ACTIONS) {
      for (const [name, call] of Object.entries(guarded(made)[action])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      }
    }

    equal(counts(), before);

    configure({}, {
      currentUserId: async () => ADA.id,
      authorize: async (action) => action !== WorkTasksAction.Bill,
    });

    equal(allowed(WorkTasksAction.Bill), false);
    equal(allowed(WorkTasksAction.Read), true);
  });

  test("the hook is given the current user and the stored task's record, client and assignee", () => {
    const asked: [WorkTasksAction, WorkTasksRequest][] = [];

    setUp({
      authorize: (action, about) => {
        asked.push([action, about]);

        return true;
      },
    });

    const website = recordProject({ clientId: NORTHWIND.id, name: "Catalog site" });
    const task = recordTask({ clientId: HARBOR.id, title: "Call back", subject: DEAL_A, assigneeUserId: BEN.id });
    const entry = recordTime({ taskId: task.id, userId: ADA.id, workedOn: "2026-12-21", minutes: 60 });
    const stored = { userId: ADA.id, subject: DEAL_A, clientId: HARBOR.id, assigneeUserId: BEN.id };

    // What the hook was given the first time it was asked for an action,
    // since the last time this was read.
    const given = (action: WorkTasksAction): WorkTasksRequest | undefined => {
      const about = asked.find((each) => each[0] === action)?.[1];

      asked.length = 0;

      return about;
    };

    given(WorkTasksAction.Read);

    // What the browser sends names another assignee. The hook is told the stored one.
    saveTask({ id: task.id, clientId: HARBOR.id, title: "Call back", assigneeUserId: ADA.id });
    equal(given(WorkTasksAction.ManageTasks), stored);

    const now = { ...stored, assigneeUserId: ADA.id };

    setTaskStatus(task.id, TaskStatus.Doing);
    equal(given(WorkTasksAction.ManageTasks), now);

    taskLoad(request({ id: task.id }), RESPONSE);
    equal(given(WorkTasksAction.Read), now);

    updateTimeEntry(entry.id, { minutes: 30 });
    equal(given(WorkTasksAction.LogTime), now);

    loadTaskList(DEAL_A, HARBOR.id);
    equal(given(WorkTasksAction.Read), { ...stored, assigneeUserId: null });

    saveTask({ clientId: NORTHWIND.id, title: "New", subject: DEAL_B });
    equal(given(WorkTasksAction.ManageTasks), { userId: ADA.id, subject: DEAL_B, clientId: NORTHWIND.id, assigneeUserId: null });

    const none = { userId: ADA.id, subject: null, clientId: null, assigneeUserId: null };

    tasksLoad(request(), RESPONSE);
    equal(given(WorkTasksAction.Read), none);

    projectLoad(request({ id: website.id }), RESPONSE);
    equal(given(WorkTasksAction.Read), { ...none, clientId: NORTHWIND.id });

    saveProject({ id: website.id, clientId: NORTHWIND.id, name: "Site" });
    equal(given(WorkTasksAction.ManageProjects), { ...none, clientId: NORTHWIND.id });

    tasksLoad(request({}, { assignee: ADA.id }), RESPONSE, { onlyAssignee: BEN.id });
    equal(given(WorkTasksAction.Read), { ...none, assigneeUserId: BEN.id });
  });

  test("a hook that allows a task only when it is about one record refuses another record's task on every path", () => {
    setUp();

    const mine = recordTask({ clientId: HARBOR.id, title: "Mine", subject: DEAL_A });
    const theirs = recordTask({ clientId: HARBOR.id, title: "Theirs", subject: DEAL_B });
    const myTime = recordTime({ taskId: mine.id, userId: ADA.id, workedOn: "2026-12-21", minutes: 60 });
    const theirTime = recordTime({ taskId: theirs.id, userId: ADA.id, workedOn: "2026-12-21", minutes: 60 });
    const otherList = loadTaskList(DEAL_B, HARBOR.id).tasks;
    const theirRow = otherList.get(theirs.id) as ListedTask;

    setUp({ authorize: (action, about) => about.subject?.kind === DEAL_A.kind && about.subject.id === DEAL_A.id });

    const myList = loadTaskList(DEAL_A, HARBOR.id).tasks;
    const myRow = myList.get(mine.id) as ListedTask;
    const added = { id: uuidv7(), title: "Added", status: TaskStatus.Todo, assigneeUserId: null, dueOn: null, billable: true };
    const before = counts();

    const refused: Calls = {
      "saveTask changes it": () => saveTask({ id: theirs.id, clientId: HARBOR.id, title: "Taken over" }),
      "saveTask changes it and names my record": () => saveTask({ id: theirs.id, clientId: HARBOR.id, title: "Theirs", subject: DEAL_A }),
      "saveTask moves mine to their record": () => saveTask({ id: mine.id, clientId: HARBOR.id, title: "Mine", subject: DEAL_B }),
      "saveTask adds one about their record": () => saveTask({ clientId: HARBOR.id, title: "New", subject: DEAL_B }),
      "saveTask adds one about no record": () => saveTask({ clientId: HARBOR.id, title: "New" }),
      setTaskStatus: () => setTaskStatus(theirs.id, TaskStatus.Done),
      logTime: () => logTime({ taskId: theirs.id, workedOn: "2026-12-22", minutes: 30 }),
      updateTimeEntry: () => updateTimeEntry(theirTime.id, { minutes: 5 }),
      "updateTimeEntry moves my time to their task": () => updateTimeEntry(myTime.id, { taskId: theirs.id }),
      deleteTimeEntry: () => deleteTimeEntry(theirTime.id),
      "the task page": () => taskLoad(request({ id: theirs.id }), RESPONSE),
      "the tasks page": () => tasksLoad(request(), RESPONSE),
      loadTaskList: () => loadTaskList(DEAL_B, HARBOR.id),
      "a list's update": () => otherList.update({ ...theirRow, status: TaskStatus.Done }),
      "a list's insert": () => otherList.insert({ ...added }),
      "a list's delete": () => otherList.delete(theirRow),
    };

    for (const [name, call] of Object.entries(refused)) {
      const err = throws(call);

      assert(err instanceof ForbiddenError, `${name} threw ${err}`);
    }

    // Their row sent through my own list, as a row of my record, is not found.
    const forged = { ...theirRow, subjectKind: DEAL_A.kind, subjectId: DEAL_A.id, status: TaskStatus.Done };

    assert(throws(() => myList.update(forged)) instanceof NotFoundError, "their row through my list");
    equal(counts(), before);

    // The same person works on the task about their own record.
    equal(setTaskStatus(mine.id, TaskStatus.Doing).status, TaskStatus.Doing);
    equal(saveTask({ id: mine.id, clientId: HARBOR.id, title: "Mine, renamed" }).title, "Mine, renamed");
    equal(taskLoad(request({ id: mine.id }), RESPONSE).canManage, true);
    equal(updateTimeEntry(myTime.id, { minutes: 45 }).minutes, 45);
    myList.update({ ...myRow, title: "Mine, renamed", status: TaskStatus.Done });
    myList.insert({ ...added });
    equal(loadTaskList(DEAL_A, HARBOR.id).tasks.map((task) => task.title).sort(), ["Added", "Mine, renamed"]);
  });

  test("the tasks page an app limits to one person holds that person's tasks, whatever the query asks for", () => {
    setUp();

    recordTask({ clientId: HARBOR.id, title: "Ada's", assigneeUserId: ADA.id });
    recordTask({ clientId: HARBOR.id, title: "Ben's", assigneeUserId: BEN.id });
    recordTask({ clientId: NORTHWIND.id, title: "Ben's, at Northwind", assigneeUserId: BEN.id });

    setUp({ authorize: (action, about) => about.assigneeUserId === BEN.id });

    const titles = (query: Record<string, string>, options: { onlyAssignee?: string; onlyClient?: string }) => {
      return tasksLoad(request({}, query), RESPONSE, options).tasks.map((task) => task.title).sort();
    };

    equal(titles({ assignee: ADA.id }, { onlyAssignee: BEN.id }), ["Ben's", "Ben's, at Northwind"]);
    equal(titles({ client: HARBOR.id }, { onlyAssignee: BEN.id, onlyClient: NORTHWIND.id }), ["Ben's, at Northwind"]);
    assert(throws(() => tasksLoad(request({}, { assignee: BEN.id }), RESPONSE)) instanceof ForbiddenError, "not limited");
  });

  test("the functions an app calls from its own code ask no hook", () => {
    configure();

    const made = rows();

    equal(made.adas.userId, ADA.id);
    equal(markBilled([made.bens.id], LINE_ONE), 1);
  });
});
