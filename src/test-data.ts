import { ForbiddenError, Request, Response } from "@elements/app";
import { WorkTasksHooks, WorkTasksOptions, configure } from "./configure";
import { ClientOption, Project, Task, TimeEntry, UserOption, WorkTasksAction } from "./models";
import { recordProject } from "./projects";
import { recordTask } from "./tasks";
import { recordTime } from "./time";

/* Invented clients and people for the tests. The ids are fixed so a test
   can name them. */
export const HARBOR: ClientOption = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Harbor Dental",
  defaultRateCents: 15000,
};

export const NORTHWIND: ClientOption = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Northwind Supply",
  defaultRateCents: 12000,
};

export const ADA: UserOption = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Ada Park" };

export const BEN: UserOption = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "Ben Ortiz" };

export const NO_ID = "00000000-0000-4000-8000-000000000000";

export const LINE_ONE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

export const LINE_TWO = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

/* A response nothing reads. */
export const RESPONSE = {} as unknown as Response;

/** A request with route params and a query, as a load function reads it. */
export function request(params: Record<string, string> = {}, query: Record<string, string> = {}): Request {
  return { params, query } as unknown as Request;
}

/**
 * Configures the package as an app would: every action allowed, two
 * clients, two people, and Ada signed in. `fns` replaces hooks.
 */
export function setUp(fns: WorkTasksHooks = {}, opts: WorkTasksOptions = {}): void {
  configure(opts, {
    authorize: () => true,
    currentUserId: () => ADA.id,
    clients: () => [HARBOR, NORTHWIND],
    users: () => [ADA, BEN],
    ...fns,
  });
}

/** Configures the package with a hook that allows only the actions named. */
export function allowOnly(actions: WorkTasksAction[], fns: WorkTasksHooks = {}): void {
  setUp({
    authorize: (action) => {
      if (!actions.includes(action)) {
        throw new ForbiddenError(`refused ${WorkTasksAction[action]}`);
      }

      return true;
    },
    ...fns,
  });
}

/** A project of Harbor Dental. */
export function project(name: string = "Website", clientId: string = HARBOR.id): Project {
  return recordProject({ clientId, name });
}

/** A task of Harbor Dental with no project. */
export function task(title: string = "Write the proposal", clientId: string = HARBOR.id): Task {
  return recordTask({ clientId, title });
}

/** Time Ada logged on a task. */
export function time(taskId: string, minutes: number = 60, workedOn: string = "2026-12-21"): TimeEntry {
  return recordTime({ taskId, userId: ADA.id, workedOn, minutes });
}
