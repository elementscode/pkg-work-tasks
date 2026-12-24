import { AuthError, ForbiddenError, NotFoundError, ValidationError, test, assert, equal, throws, db, uuidv7 } from "@elements/app";
import { readFileSync, readdirSync } from "#fs";
import { allowed, configure } from "./configure";
import { ListedTask, TaskChange, TaskStatus, UnbilledLine, WorkTasksAction, WorkTasksRequest } from "./models";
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
import { ADA, BEN, HARBOR, LINE_ONE, NORTHWIND, NO_ID, RESPONSE, allowOnly, request, setUp } from "./test-data";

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

/* The names of the `@rpc` functions in the package's source and of its page
   folders, read from the files, so a function added later and left out of
   guarded() fails the test that compares the two. */
function browserReachable(): string[] {
  const src = `${process.cwd()}/src`;
  const names: string[] = [];

  for (const file of readdirSync(src)) {
    if (!file.endsWith(".ts") || file.endsWith(".test.ts")) {
      continue;
    }

    const text = readFileSync(`${src}/${file}`, "utf8");

    for (const found of text.matchAll(/@rpc\b[^/]*\*\/\s*export (?:async )?function (\w+)/g)) {
      names.push(found[1]);
    }
  }

  for (const folder of readdirSync(`${src}/pages`)) {
    names.push(`${folder} load`);
  }

  return names.sort();
}

test("authorize", () => {
  test("guarded() names every @rpc function and every page of the package", () => {
    setUp();

    const named = new Set<string>();

    for (const calls of Object.values(guarded(rows()))) {
      for (const name of Object.keys(calls)) {
        named.add(name.endsWith(" load") ? name : name.split(" ")[0]);
      }
    }

    equal([...named].sort(), browserReachable());
  });

  test("signed out, every function refuses before the hook is asked and writes nothing", () => {
    setUp({ createInvoice });

    const made = rows();
    const listed = recordTask({ clientId: HARBOR.id, title: "Listed", subject: DEAL_A });
    const list = loadTaskList(DEAL_A, HARBOR.id).tasks;
    const row = list.get(listed.id) as ListedTask;
    const before = counts();
    let asked = 0;

    configure({}, {
      currentUserId: () => null,
      createInvoice,
      clients: () => [HARBOR, NORTHWIND],

      authorize: () => {
        asked += 1;

        return true;
      },
    });

    const calls: Calls = {
      loadTaskList: () => loadTaskList(DEAL_A, HARBOR.id),
      "a list's insert": () => list.insert({ id: uuidv7(), title: "Added", status: TaskStatus.Todo, assigneeUserId: null, dueOn: null, billable: true }),
      "a list's update": () => list.update({ ...row, status: TaskStatus.Done }),
      "a limited tasks load": () => tasksLoad(request(), RESPONSE, { onlyAssignee: BEN.id, onlyClient: HARBOR.id }),
      "logTime that names a person": () => logTime({ taskId: made.home.id, userId: BEN.id, workedOn: "2026-12-22", minutes: 30 }),

      // An id no row has is refused like one a row has, so nobody learns which ids exist.
      "task load of no task": () => taskLoad(request({ id: uuidv7() }), RESPONSE),
      "project load of no project": () => projectLoad(request({ id: uuidv7() }), RESPONSE),
      "saveTask of no task": () => saveTask({ id: uuidv7(), clientId: HARBOR.id, title: "x" }),
      "setTaskStatus of no task": () => setTaskStatus(uuidv7(), TaskStatus.Done),
      "saveProject of no project": () => saveProject({ id: uuidv7(), clientId: HARBOR.id, name: "x" }),
      "updateTimeEntry of no entry": () => updateTimeEntry(uuidv7(), { minutes: 5 }),
      "deleteTimeEntry of no entry": () => deleteTimeEntry(uuidv7()),
    };

    for (const group of Object.values(guarded(made))) {
      Object.assign(calls, group);
    }

    // Nobody is refused with the error of a missing sign-in, a 401.
    for (const [name, call] of Object.entries(calls)) {
      const err = throws(call);

      assert(err instanceof AuthError, `${name} threw ${err}`);
      equal(err.message, new AuthError().message, name);
    }

    assert(throws(() => allowed(WorkTasksAction.Read)) instanceof AuthError);
    equal(asked, 0, "the hook is not asked about nobody");
    equal(counts(), before, "nothing was written");

    const answers: unknown[] = [undefined, "", 0, false];

    for (const answer of answers) {
      configure({}, { currentUserId: (() => answer) as never, authorize: () => true });
      assert(throws(() => tasksLoad(request(), RESPONSE)) instanceof AuthError, `${String(answer)} is nobody`);
    }

    configure({}, { authorize: () => true });
    assert(throws(() => tasksLoad(request(), RESPONSE)) instanceof AuthError, "no currentUserId hook is nobody");
  });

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
    const stored = { userId: ADA.id, subject: DEAL_A, clientId: HARBOR.id, assigneeUserId: BEN.id, change: null };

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
    equal(given(WorkTasksAction.ManageTasks), { ...stored, change: TaskChange.Edit });

    const now = { ...stored, assigneeUserId: ADA.id };

    setTaskStatus(task.id, TaskStatus.Doing);
    equal(given(WorkTasksAction.ManageTasks), { ...now, change: TaskChange.Status });

    taskLoad(request({ id: task.id }), RESPONSE);
    equal(given(WorkTasksAction.Read), now);

    updateTimeEntry(entry.id, { minutes: 30 });
    equal(given(WorkTasksAction.LogTime), now);

    loadTaskList(DEAL_A, HARBOR.id);
    equal(given(WorkTasksAction.Read), { ...stored, assigneeUserId: null });

    saveTask({ clientId: NORTHWIND.id, title: "New", subject: DEAL_B });
    equal(given(WorkTasksAction.ManageTasks), {
      userId: ADA.id,
      subject: DEAL_B,
      clientId: NORTHWIND.id,
      assigneeUserId: null,
      change: TaskChange.Add,
    });

    const none = { userId: ADA.id, subject: null, clientId: null, assigneeUserId: null, change: null };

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

  test("a page an app limits holds no project, task, time entry or client outside its scope", () => {
    const told: [WorkTasksAction, WorkTasksRequest][] = [];

    setUp({
      currentUserId: () => BEN.id,
      authorize: (action, about) => {
        told.push([action, about]);

        return true;
      },
    });

    const harborSite = recordProject({ clientId: HARBOR.id, name: "Harbor site" });
    const northSite = recordProject({ clientId: NORTHWIND.id, name: "Northwind site" });
    const adasAlone = recordProject({ clientId: HARBOR.id, name: "Ada's alone" });
    const bensHarbor = recordTask({ clientId: HARBOR.id, projectId: harborSite.id, title: "Ben's, Harbor", assigneeUserId: BEN.id });
    const adasHarbor = recordTask({ clientId: HARBOR.id, projectId: harborSite.id, title: "Ada's, Harbor", assigneeUserId: ADA.id });
    const bensNorth = recordTask({ clientId: NORTHWIND.id, projectId: northSite.id, title: "Ben's, Northwind", assigneeUserId: BEN.id });

    recordTask({ clientId: HARBOR.id, projectId: adasAlone.id, title: "Ada's alone", assigneeUserId: ADA.id });
    recordTime({ taskId: bensHarbor.id, userId: BEN.id, workedOn: "2026-12-21", minutes: 30 });
    recordTime({ taskId: adasHarbor.id, userId: BEN.id, workedOn: "2026-12-21", minutes: 20 });
    recordTime({ taskId: adasHarbor.id, userId: ADA.id, workedOn: "2026-12-21", minutes: 40 });
    recordTime({ taskId: bensNorth.id, userId: BEN.id, workedOn: "2026-12-21", minutes: 10 });

    const week = request({}, { week: "2026-12-21" });
    const names = (rows: { name: string }[]) => rows.map((row) => row.name).sort();
    const minutes = (rows: { minutes: number }[]) => rows.map((row) => row.minutes).sort();

    // One person's tasks, whatever the query asks for.
    const own = { onlyAssignee: BEN.id };
    const ownTasks = tasksLoad(request({}, { assignee: ADA.id }), RESPONSE, own);

    assert(ownTasks.tasks.length === 2 && ownTasks.tasks.every((task) => task.assigneeUserId === BEN.id), "the tasks page");
    equal(names(ownTasks.projects), ["Harbor site", "Northwind site"], "the project choices of the tasks page");

    const ownTime = timeLoad(week, RESPONSE, own);

    equal(ownTime.tasks.map((task) => task.title).sort(), ["Ben's, Harbor", "Ben's, Northwind"], "the tasks of the time page");
    equal(minutes(ownTime.entries), [10, 30], "the entries of the time page");

    const ownProjects = projectsLoad(request(), RESPONSE, own);

    equal(names(ownProjects.projects), ["Harbor site", "Northwind site"], "the projects page");
    equal(ownProjects.total, 2);
    equal(ownProjects.projects.map((project) => [project.taskCount, project.minutes]), [[1, 30], [1, 10]], "its totals are the person's");

    const ownProject = projectLoad(request({ id: harborSite.id }), RESPONSE, own);

    equal(ownProject.tasks.map((task) => task.title), ["Ben's, Harbor"], "the tasks of the project page");
    equal(minutes(ownProject.entries), [30], "the time of the project page");
    equal([ownProject.entryTotal, ownProject.project.minutes, ownProject.project.taskCount], [1, 30, 1]);
    assert(throws(() => projectLoad(request({ id: adasAlone.id }), RESPONSE, own)) instanceof NotFoundError, "a project with no task of theirs");

    // One client's work, whatever the query asks for.
    const client = { onlyClient: NORTHWIND.id };
    const clientTasks = tasksLoad(request({}, { client: HARBOR.id }), RESPONSE, client);

    equal(clientTasks.tasks.map((task) => task.title), ["Ben's, Northwind"]);
    equal(names(clientTasks.projects), ["Northwind site"]);
    equal(names(clientTasks.clients), [NORTHWIND.name]);

    const clientTime = timeLoad(week, RESPONSE, client);

    equal(clientTime.tasks.map((task) => task.title), ["Ben's, Northwind"]);
    equal(minutes(clientTime.entries), [10]);
    equal(names(clientTime.clients), [NORTHWIND.name]);

    const clientProjects = projectsLoad(request({}, { client: HARBOR.id }), RESPONSE, client);

    equal(names(clientProjects.projects), ["Northwind site"]);
    equal(names(clientProjects.clients), [NORTHWIND.name]);
    equal(clientProjects.filter.client, NORTHWIND.id);
    equal(names(projectLoad(request({ id: northSite.id }), RESPONSE, client).clients), [NORTHWIND.name]);
    assert(throws(() => projectLoad(request({ id: harborSite.id }), RESPONSE, client)) instanceof NotFoundError, "another client's project");

    // The hook is told what each page is limited to.
    told.length = 0;
    timeLoad(week, RESPONSE, own);
    projectsLoad(request(), RESPONSE, client);
    projectLoad(request({ id: harborSite.id }), RESPONSE, own);

    const reads = told.filter((each) => each[0] === WorkTasksAction.Read).map((each) => [each[1].assigneeUserId, each[1].clientId]);

    equal(reads, [[BEN.id, null], [null, NORTHWIND.id], [BEN.id, HARBOR.id]]);

    // A page that is not limited holds everything.
    equal(names(projectsLoad(request(), RESPONSE).projects), ["Ada's alone", "Harbor site", "Northwind site"]);
    equal(minutes(projectLoad(request({ id: harborSite.id }), RESPONSE).entries), [20, 30, 40]);
  });

  test("a refused person gets one answer for an id that names a row and an id that names none", () => {
    setUp();

    const made = rows();
    const listed = recordTask({ clientId: HARBOR.id, title: "Listed", subject: DEAL_A });
    const elsewhere = recordTask({ clientId: HARBOR.id, title: "Elsewhere", subject: DEAL_B });
    const list = loadTaskList(DEAL_A, HARBOR.id).tasks;
    const row = list.get(listed.id) as ListedTask;
    const onlyNorthwind = { onlyClient: NORTHWIND.id };

    /* Every function a browser reaches that takes the id of a row: the
       action a hook refuses, the id of a stored row, the call, and the
       error a person the hook allows gets for an id no row has. */
    const named: { name: string; refused: WorkTasksAction; stored: string; missing: unknown; call: (id: string) => unknown }[] = [
      {
        name: "task load",
        refused: WorkTasksAction.Read,
        stored: made.home.id,
        missing: NotFoundError,
        call: (id) => taskLoad(request({ id }), RESPONSE),
      },
      {
        name: "project load",
        refused: WorkTasksAction.Read,
        stored: made.website.id,
        missing: NotFoundError,
        call: (id) => projectLoad(request({ id }), RESPONSE),
      },
      {
        name: "project load limited to another client",
        refused: WorkTasksAction.Read,
        stored: made.website.id,
        missing: NotFoundError,
        call: (id) => projectLoad(request({ id }), RESPONSE, onlyNorthwind),
      },
      {
        name: "saveTask",
        refused: WorkTasksAction.ManageTasks,
        stored: made.home.id,
        missing: NotFoundError,
        call: (id) => saveTask({ id, clientId: HARBOR.id, title: "Home" }),
      },
      {
        name: "setTaskStatus",
        refused: WorkTasksAction.ManageTasks,
        stored: made.home.id,
        missing: NotFoundError,
        call: (id) => setTaskStatus(id, TaskStatus.Doing),
      },
      {
        name: "saveProject",
        refused: WorkTasksAction.ManageProjects,
        stored: made.website.id,
        missing: NotFoundError,
        call: (id) => saveProject({ id, clientId: HARBOR.id, name: "Site" }),
      },
      {
        name: "logTime for oneself",
        refused: WorkTasksAction.LogTime,
        stored: made.home.id,
        missing: ValidationError,
        call: (id) => logTime({ taskId: id, workedOn: "2026-12-22", minutes: 30 }),
      },
      {
        name: "logTime for someone else",
        refused: WorkTasksAction.ManageTime,
        stored: made.home.id,
        missing: ValidationError,
        call: (id) => logTime({ taskId: id, userId: BEN.id, workedOn: "2026-12-22", minutes: 30 }),
      },
      {
        name: "updateTimeEntry of one's own",
        refused: WorkTasksAction.LogTime,
        stored: made.adas.id,
        missing: NotFoundError,
        call: (id) => updateTimeEntry(id, { minutes: 45 }),
      },
      {
        name: "updateTimeEntry of someone else's",
        refused: WorkTasksAction.ManageTime,
        stored: made.bens.id,
        missing: NotFoundError,
        call: (id) => updateTimeEntry(id, { minutes: 45 }),
      },
      {
        name: "deleteTimeEntry of one's own",
        refused: WorkTasksAction.LogTime,
        stored: made.adas.id,
        missing: NotFoundError,
        call: (id) => deleteTimeEntry(id),
      },
      {
        name: "deleteTimeEntry of someone else's",
        refused: WorkTasksAction.ManageTime,
        stored: made.bens.id,
        missing: NotFoundError,
        call: (id) => deleteTimeEntry(id),
      },
      {
        name: "a list's update",
        refused: WorkTasksAction.ManageTasks,
        stored: listed.id,
        missing: NotFoundError,
        call: (id) => list.update({ ...row, id, status: TaskStatus.Done }),
      },
      {
        name: "a list's update of another list's task",
        refused: WorkTasksAction.ManageTasks,
        stored: elsewhere.id,
        missing: NotFoundError,
        call: (id) => list.update({ ...row, id, status: TaskStatus.Done }),
      },
    ];

    // The table names every @rpc function and page that takes a row's id,
    // so one added later and left out fails here.
    const noId = ["createInvoiceFor", "projects load", "tasks load", "time load", "unbilled load"];
    const reached = new Set(noId);

    for (const each of named) {
      const page = each.name.indexOf(" load");

      // A handler of the live list is neither an @rpc function nor a page.
      if (!each.name.startsWith("a list's")) {
        reached.add(page < 0 ? each.name.split(" ")[0] : each.name.slice(0, page + " load".length));
      }
    }

    equal([...reached].sort(), browserReachable());

    /* What an answer tells a caller: the error's class, status and text. */
    const answer = (call: () => unknown): unknown[] => {
      const err = throws(call) as (Error & { status?: number }) | null;

      return [err?.constructor.name, err?.status, err?.message];
    };

    const before = counts();

    for (const each of named) {
      allowOnly(ACTIONS.filter((action) => action !== each.refused));

      const stored = answer(() => each.call(each.stored));

      equal(stored[0], "ForbiddenError", `${each.name}, an id that names a row`);
      equal(answer(() => each.call(NO_ID)), stored, `${each.name}, an id that names no row`);
      equal(answer(() => each.call("not an id")), stored, `${each.name}, a text that is no id`);
    }

    equal(counts(), before, "nothing was written");

    // A person the hook allows is told the id names no row.
    setUp();

    for (const each of named) {
      const err = throws(() => each.call(NO_ID));

      assert(err instanceof (each.missing as typeof Error), `${each.name} threw ${err}`);
    }

    // Outside what a page or a list is limited to is the answer of no row.
    assert(throws(() => projectLoad(request({ id: made.website.id }), RESPONSE, onlyNorthwind)) instanceof NotFoundError);
    assert(throws(() => list.update({ ...row, id: elsewhere.id })) instanceof NotFoundError);
  });

  test("a hook that allows an assignee only a change of status refuses their rename, reassignment, move and delete", () => {
    setUp();

    const mine = recordTask({ clientId: HARBOR.id, title: "Call back", subject: DEAL_A, assigneeUserId: ADA.id });
    const list = loadTaskList(DEAL_A, HARBOR.id).tasks;
    const row = list.get(mine.id) as ListedTask;
    const told: (TaskChange | null)[] = [];

    setUp({
      authorize: (action, about) => {
        if (action !== WorkTasksAction.ManageTasks) {
          return true;
        }

        told.push(about.change);

        return about.change === TaskChange.Status && about.assigneeUserId === about.userId;
      },
    });

    const kept = { id: mine.id, clientId: HARBOR.id, title: "Call back" };
    const stored = () => db.query`
      select
        t.clientId,
        t.subjectKind,
        t.subjectId,
        t.title,
        t.notes,
        t.status,
        t.assigneeUserId,
        t.dueOn::text as dueOn,
        t.billable,
        t.updatedAt
      from workTasks.tasks t
      where t.id = ${mine.id}
    `.firstOrThrow();

    const count = () => db.query`select 1 from workTasks.tasks`.length;

    // A change of status and nothing else, through each way in.
    equal(setTaskStatus(mine.id, TaskStatus.Doing).status, TaskStatus.Doing);
    equal(saveTask({ ...kept, status: TaskStatus.Done }).status, TaskStatus.Done);
    list.update({ ...row, status: TaskStatus.Todo });
    equal((stored() as { status: string }).status, TaskStatus.Todo);
    equal(told, [TaskChange.Status, TaskChange.Status, TaskChange.Status]);

    const before = stored();
    const tasks = count();

    const refused: Record<string, () => unknown> = {
      "saveTask renames": () => saveTask({ ...kept, title: "Renamed" }),
      "saveTask renames and completes": () => saveTask({ ...kept, title: "Renamed", status: TaskStatus.Done }),
      "saveTask reassigns": () => saveTask({ ...kept, assigneeUserId: BEN.id }),
      "saveTask takes the assignee off": () => saveTask({ ...kept, assigneeUserId: null }),
      "saveTask moves to another record": () => saveTask({ ...kept, subject: DEAL_B, status: TaskStatus.Done }),
      "saveTask moves to another client": () => saveTask({ ...kept, clientId: NORTHWIND.id }),
      "saveTask sets a due day": () => saveTask({ ...kept, dueOn: "2026-12-31" }),
      "saveTask writes notes": () => saveTask({ ...kept, notes: "x" }),
      "saveTask sets billable": () => saveTask({ ...kept, billable: false }),
      "saveTask changes nothing": () => saveTask(kept),
      "saveTask adds": () => saveTask({ clientId: HARBOR.id, title: "New", assigneeUserId: ADA.id }),
      "the list renames": () => list.update({ ...row, title: "Renamed" }),
      "the list renames and completes": () => list.update({ ...row, title: "Renamed", status: TaskStatus.Done }),
      "the list reassigns": () => list.update({ ...row, assigneeUserId: BEN.id }),
      "the list sets a due day": () => list.update({ ...row, dueOn: "2026-12-31" }),
      "the list deletes": () => list.delete(row),
      "the list adds": () => list.insert({ id: uuidv7(), title: "Added", status: TaskStatus.Todo, assigneeUserId: ADA.id, dueOn: null, billable: true }),
    };

    for (const [name, call] of Object.entries(refused)) {
      assert(throws(call) instanceof ForbiddenError, `${name} threw ${throws(call)}`);
      equal(stored(), before, `${name} left the task as stored`);
    }

    equal(count(), tasks, "no task was added or deleted");

    // What the hook was told is worked out from the stored task.
    told.length = 0;
    throws(() => saveTask({ ...kept, title: "Renamed", change: TaskChange.Status } as never));
    throws(() => list.update({ ...row, title: "Renamed", change: TaskChange.Status } as never));
    throws(() => saveTask({ clientId: HARBOR.id, title: "New" }));
    equal(told, [TaskChange.Edit, TaskChange.Edit, TaskChange.Add]);
  });

  test("the functions an app calls from its own code ask no hook", () => {
    configure();

    const made = rows();

    equal(made.adas.userId, ADA.id);
    equal(markBilled([made.bens.id], LINE_ONE), 1);
  });
});
