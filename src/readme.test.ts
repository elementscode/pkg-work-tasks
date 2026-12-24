import { AuthError, ForbiddenError, test, assert, equal, throws } from "@elements/app";
import { WorkTasksHooks, configure } from "./configure";
import { TaskStatus, WorkTasksAction } from "./models";
import projectsLoad from "./pages/projects";
import tasksLoad from "./pages/tasks";
import unbilledLoad from "./pages/unbilled";
import { saveProject } from "./projects";
import { recordTask, saveTask, setTaskStatus } from "./tasks";
import { logTime } from "./time";
import { ADA, BEN, HARBOR, NORTHWIND, RESPONSE, request } from "./test-data";

/* Who is signed in, with the roles the app's users table gives them. */
let me: { id: string; roles: string[] } | undefined;

/* The two functions of `@elements/auth` the README's hooks call, with the
   same signatures, over the user of this file. The package does not depend
   on `@elements/auth`, so the tests stand in for it. */
const auth = {
  currentUser: () => me,

  requireRoles: (roles: string[]) => {
    if (me === undefined) {
      throw new AuthError();
    }

    if (!roles.every((role) => me!.roles.includes(role))) {
      throw new ForbiddenError();
    }

    return me;
  },
};

/* The hooks of the README's Setup, as the README prints them, so the build
   type checks them and the tests run them. */
const SETUP: WorkTasksHooks = {
  authorize: (action) => {
    switch (action) {
      case WorkTasksAction.Read:
      case WorkTasksAction.ManageTasks:
      case WorkTasksAction.LogTime:
        auth.requireRoles(["staff"]);

        return true;

      case WorkTasksAction.ManageProjects:
      case WorkTasksAction.ManageTime:
      case WorkTasksAction.Bill:
        auth.requireRoles(["owner"]);

        return true;

      default:
        return false;
    }
  },
  currentUserId: () => auth.currentUser()?.id ?? null,
  clients: () => [HARBOR, NORTHWIND],
};

/* The hooks of the README's Hooks section, as the README prints them. */
const BY_ASSIGNEE: WorkTasksHooks = {
  authorize: (action, about) => {
    const user = auth.requireRoles(["staff"]);
    const manager = user.roles.includes("manager");

    switch (action) {
      case WorkTasksAction.Read:
        return true;

      case WorkTasksAction.ManageTasks:
      case WorkTasksAction.LogTime:
        // about.change says what a ManageTasks request does: TaskChange.Add, Status or Edit.
        return manager || about.assigneeUserId === user.id;

      case WorkTasksAction.ManageProjects:
      case WorkTasksAction.ManageTime:
      case WorkTasksAction.Bill:
        return manager;

      default:
        return false;
    }
  },
  currentUserId: () => auth.currentUser()?.id ?? null,
  clients: () => [HARBOR, NORTHWIND],
};

/* The calls a visitor and a user with no role are refused. unassigned is a
   task nobody is assigned. */
function refusedCalls(unassigned: string): Record<string, () => unknown> {
  return {
    tasks: () => tasksLoad(request(), RESPONSE),
    projects: () => projectsLoad(request(), RESPONSE),
    unbilled: () => unbilledLoad(request(), RESPONSE),
    saveTask: () => saveTask({ clientId: HARBOR.id, title: "x" }),
    "setTaskStatus of a task nobody is assigned": () => setTaskStatus(unassigned, TaskStatus.Done),
    "logTime on a task nobody is assigned": () => logTime({ taskId: unassigned, workedOn: "2026-12-21", minutes: 30 }),
    saveProject: () => saveProject({ clientId: HARBOR.id, name: "x" }),
  };
}

test("readme", () => {
  test("the setup's hook refuses a visitor and a user with no role, and gives staff the tasks and an owner the money", () => {
    const unassigned = recordTask({ clientId: HARBOR.id, title: "Nobody's" });

    configure({}, SETUP);

    me = { id: BEN.id, roles: ["staff"] };
    equal(tasksLoad(request(), RESPONSE).title, "Tasks");
    equal(setTaskStatus(unassigned.id, TaskStatus.Doing).status, TaskStatus.Doing);
    assert(throws(() => unbilledLoad(request(), RESPONSE)) instanceof ForbiddenError, "staff do not bill");
    assert(throws(() => saveProject({ clientId: HARBOR.id, name: "x" })) instanceof ForbiddenError, "staff add no project");

    me = { id: ADA.id, roles: ["staff", "owner"] };
    equal(unbilledLoad(request(), RESPONSE).title, "Unbilled");

    for (const visitor of [undefined, { id: BEN.id, roles: [] }]) {
      me = visitor;

      for (const [name, call] of Object.entries(refusedCalls(unassigned.id))) {
        // A visitor is refused with a 401 and a user with no role with a 403.
        assert(throws(call) instanceof (visitor ? ForbiddenError : AuthError), `${name} for ${visitor ? "a user with no role" : "a visitor"}`);
      }
    }
  });

  test("the hook by assignee refuses a visitor everything, and gives a person their own tasks and a manager every task", () => {
    const unassigned = recordTask({ clientId: HARBOR.id, title: "Nobody's" });
    const bens = recordTask({ clientId: HARBOR.id, title: "Ben's", assigneeUserId: BEN.id });
    const adas = recordTask({ clientId: HARBOR.id, title: "Ada's", assigneeUserId: ADA.id });

    configure({}, BY_ASSIGNEE);

    me = { id: BEN.id, roles: ["staff"] };
    equal(setTaskStatus(bens.id, TaskStatus.Doing).status, TaskStatus.Doing);
    equal(logTime({ taskId: bens.id, workedOn: "2026-12-21", minutes: 30 }).userId, BEN.id);
    assert(throws(() => setTaskStatus(adas.id, TaskStatus.Done)) instanceof ForbiddenError, "another person's task");
    assert(throws(() => setTaskStatus(unassigned.id, TaskStatus.Done)) instanceof ForbiddenError, "a task nobody is assigned");
    assert(throws(() => unbilledLoad(request(), RESPONSE)) instanceof ForbiddenError, "the unbilled page");

    me = { id: ADA.id, roles: ["staff", "manager"] };
    equal(setTaskStatus(unassigned.id, TaskStatus.Doing).status, TaskStatus.Doing);
    equal(setTaskStatus(bens.id, TaskStatus.Done).status, TaskStatus.Done);

    for (const visitor of [undefined, { id: BEN.id, roles: [] }]) {
      me = visitor;

      for (const [name, call] of Object.entries(refusedCalls(unassigned.id))) {
        // A visitor is refused with a 401 and a user with no role with a 403.
        assert(throws(call) instanceof (visitor ? ForbiddenError : AuthError), `${name} for ${visitor ? "a user with no role" : "a visitor"}`);
      }
    }
  });
});
