import { ForbiddenError, test, assert, equal, throws, db } from "@elements/app";
import { allowed, configure } from "./configure";
import { TaskStatus, UnbilledLine, WorkTasksAction } from "./models";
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
import { ADA, BEN, HARBOR, LINE_ONE, NORTHWIND, RESPONSE, allowOnly, request } from "./test-data";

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

  return "/invoices/INV-0001";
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
        assert(err.message.includes("returns true"), `${name} says what the hook must return`);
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

  test("the functions an app calls from its own code ask no hook", () => {
    configure();

    const made = rows();

    equal(made.adas.userId, ADA.id);
    equal(markBilled([made.bens.id], LINE_ONE), 1);
  });
});
