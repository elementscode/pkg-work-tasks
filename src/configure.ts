import { AuthError, ForbiddenError } from "@elements/app";
import { ClientOption, UnbilledLine, UserOption, WorkTasksAction, WorkTasksRequest } from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.workTasks`.
 */
export interface WorkTasksOptions {
  /** The ISO 4217 code the pages format money in. */
  currency?: string;

  /** The minutes a person is expected to bill in a week. The time page shows the week against it. */
  weekTargetMinutes?: number;
}

/**
 * Functions the app passes to the package. A plain verb is a function the
 * app supplies. Each may return a promise, as a function that reads the
 * app's database does.
 */
export interface WorkTasksHooks {
  /**
   * Decides whether the signed-in user may take an action. It returns
   * true to allow it. Any other answer refuses: false, nothing, or no
   * `authorize` passed. It may also throw to refuse, and that error is
   * thrown on unchanged. Every page's load function, every `@rpc` function
   * and every handler of the live task list calls it first with the action
   * it performs. It may return a promise, which is awaited before anything
   * is read or written. With nobody signed in, which is a `currentUserId`
   * that answers null or is not passed, the package refuses with a
   * AuthError and does not call it.
   *
   * `about` is what the request reads or changes. `about.userId` is the
   * signed-in user, always an id. For one task, and for time logged on it,
   * `about.subject` is the record the task is about, `about.clientId` its
   * client and `about.assigneeUserId` its assignee, so
   * `about.assigneeUserId === about.userId` is "their own task". For a
   * change, a status change or a delete they are the stored task's, read
   * by its id. For a project `about.clientId` is its client. On a page of
   * many tasks they are what the app's page limited the page to, or null.
   * `about.change` is what a ManageTasks request does to the task:
   * `TaskChange.Add`, `TaskChange.Status` for a change of its status and
   * nothing else, or `TaskChange.Edit`. It is null for every other request.
   */
  authorize?: (action: WorkTasksAction, about: WorkTasksRequest) => boolean | Promise<boolean>;

  /**
   * The id of the current user: who is logging time, and whose week the
   * time page shows. Null, or no hook, is nobody, and the package refuses
   * every request of nobody.
   */
  currentUserId?: () => string | null | Promise<string | null>;

  /**
   * Every client that can be given work, with its default hourly rate. The
   * package reads the names the pages show and the rate of a time entry
   * from it. With no hook the pages show the start of a client's id and the
   * default rate is 0.
   */
  clients?: () => ClientOption[] | Promise<ClientOption[]>;

  /** The people a task can be assigned to and whose time is shown. */
  users?: () => UserOption[] | Promise<UserOption[]>;

  /**
   * Creates an invoice for a client from lines of unbilled time, marks the
   * entries of each line billed with `markBilled`, and returns the id of
   * the invoice. The unbilled page then opens the address its `links.invoice`
   * gives for that id. The package calls it inside its own `db.tx()`, so the
   * hook's writes commit together and a throw rolls all of them back. With
   * no hook the unbilled page has no action.
   */
  createInvoice?: (clientId: string, lines: UnbilledLine[]) => string | Promise<string>;
}

const DEFAULTS: Required<WorkTasksOptions> = {
  currency: "USD",
  weekTargetMinutes: 2400,
};

let options: Required<WorkTasksOptions> = DEFAULTS;

let hooks: WorkTasksHooks = {};

/**
 * Sets the options and hooks. Call it in the app's setup/packages.ts, which
 * the web server, the job worker and tests all run.
 *
 * @server
 */
export function configure(opts?: WorkTasksOptions, fns?: WorkTasksHooks): void {
  options = { ...DEFAULTS, ...opts };
  hooks = { ...fns };
}

/** @server */
export function workTasksOptions(): Required<WorkTasksOptions> {
  return options;
}

/**
 * Throws unless the app's `authorize` hook returns true for the action.
 * The package decides: no hook, nobody signed in, false, nothing or any
 * other answer is a ForbiddenError. An error the hook throws is thrown on
 * unchanged.
 *
 * The build awaits the call, because the hook may read the app's database.
 *
 * @server
 * @redirect to=authorizeAsync
 */
export function authorize(action: WorkTasksAction, about: About = {}): void {
  throw new Error("@elements/work-tasks: authorize() is called through authorizeAsync().");
}

/** @server */
export async function authorizeAsync(action: WorkTasksAction, about: About = {}): Promise<void> {
  // Nobody is signed in. The package has no public action, so it refuses
  // here, with the error of a missing sign-in, and the hook is never asked
  // to decide for nobody.
  const userId = await requireUserAsync();

  if (!hooks.authorize) {
    throw new ForbiddenError();
  }

  const request: WorkTasksRequest = {
    userId,
    subject: about.subject ?? null,
    clientId: about.clientId ?? null,
    assigneeUserId: about.assigneeUserId ?? null,
    change: about.change ?? null,
  };

  if ((await hooks.authorize(action, request)) !== true) {
    throw new ForbiddenError();
  }
}

/**
 * What a caller of `authorize` says its request is about. A field left out
 * is null in what the hook receives.
 */
export type About = Partial<Omit<WorkTasksRequest, "userId">>;

/**
 * What a request for one stored task is about: the record the task is
 * about, its client and its assignee.
 */
export function aboutTask(task: {
  subjectKind: string | null;
  subjectId: string | null;
  clientId: string;
  assigneeUserId: string | null;
}): About {
  return {
    subject: task.subjectKind !== null && task.subjectId !== null
      ? { kind: task.subjectKind, id: task.subjectId }
      : null,
    clientId: task.clientId,
    assigneeUserId: task.assigneeUserId,
  };
}

/**
 * Whether the app's `authorize` hook returns true for the action. A page
 * asks it to decide what to show, such as rates and dollar amounts for the
 * Bill action, after its own action was authorized. Only true is yes.
 *
 * A hook that throws a ForbiddenError also answers no, and any other error
 * it throws is thrown on unchanged.
 *
 * @server
 * @redirect to=allowedAsync
 */
export function allowed(action: WorkTasksAction, about: About = {}): boolean {
  throw new Error("@elements/work-tasks: allowed() is called through allowedAsync().");
}

/** @server */
export async function allowedAsync(action: WorkTasksAction, about: About = {}): Promise<boolean> {
  try {
    await authorizeAsync(action, about);

    return true;
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return false;
    }

    throw err;
  }
}

/**
 * The clients from the app's hook, or none with no hook.
 *
 * @server
 * @redirect to=clientOptionsAsync
 */
export function clientOptions(): ClientOption[] {
  throw new Error("@elements/work-tasks: clientOptions() is called through clientOptionsAsync().");
}

/** @server */
export async function clientOptionsAsync(): Promise<ClientOption[]> {
  return hooks.clients ? await hooks.clients() : [];
}

/**
 * The people from the app's hook, or none with no hook.
 *
 * @server
 * @redirect to=userOptionsAsync
 */
export function userOptions(): UserOption[] {
  throw new Error("@elements/work-tasks: userOptions() is called through userOptionsAsync().");
}

/** @server */
export async function userOptionsAsync(): Promise<UserOption[]> {
  return hooks.users ? await hooks.users() : [];
}

/**
 * The id of the current user from the app's hook, or null with no hook.
 *
 * @server
 * @redirect to=currentUserAsync
 */
export function currentUser(): string | null {
  throw new Error("@elements/work-tasks: currentUser() is called through currentUserAsync().");
}

/** @server */
export async function currentUserAsync(): Promise<string | null> {
  const userId = hooks.currentUserId ? await hooks.currentUserId() : null;

  return typeof userId === "string" && userId !== "" ? userId : null;
}

/**
 * The id of the current user, or an AuthError when nobody is signed
 * in. A function a browser reaches calls it before it reads a row by an id
 * the browser sent, so nobody learns whether an id names a row.
 *
 * @server
 * @redirect to=requireUserAsync
 */
export function requireUser(): string {
  throw new Error("@elements/work-tasks: requireUser() is called through requireUserAsync().");
}

/** @server */
export async function requireUserAsync(): Promise<string> {
  const userId = await currentUserAsync();

  if (userId === null) {
    throw new AuthError();
  }

  return userId;
}

/**
 * Whether the app passed a createInvoice hook.
 *
 * @server
 */
export function canCreateInvoice(): boolean {
  return hooks.createInvoice !== undefined;
}

/**
 * The id of the invoice the app's createInvoice hook creates from a
 * client's unbilled lines.
 *
 * @server
 * @redirect to=createInvoiceAsync
 */
export function createInvoice(clientId: string, lines: UnbilledLine[]): string {
  throw new Error("@elements/work-tasks: createInvoice() is called through createInvoiceAsync().");
}

/** @server */
export async function createInvoiceAsync(clientId: string, lines: UnbilledLine[]): Promise<string> {
  if (!hooks.createInvoice) {
    throw new Error("@elements/work-tasks: createInvoice() needs the createInvoice hook. Check canCreateInvoice() first.");
  }

  return await hooks.createInvoice(clientId, lines);
}

/**
 * Whether the app passed a clients hook. Without one every client id is
 * taken as given.
 *
 * @server
 */
export function hasClients(): boolean {
  return hooks.clients !== undefined;
}
