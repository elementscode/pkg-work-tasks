import { ForbiddenError } from "@elements/app";
import { ClientOption, UnbilledLine, UserOption, WorkTasksAction } from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.workTasks`.
 */
export interface WorkTasksOptions {
  /** The path the app routes the work pages under. Links in the pages start with it. */
  path?: string;

  /** The path of the app's clients pages. A client's name links to `${clientPath}/${clientId}`. */
  clientPath?: string;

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
   * Decides whether the current session may take an action. It returns
   * true to allow it. Any other answer refuses: false, nothing, or no
   * `authorize` passed. It may also throw to refuse, such as an AuthError
   * that sends a signed-out person to sign in, and that error is thrown on
   * unchanged. Every page's load function and every `@rpc` function calls
   * it first with the action it performs. It may return a promise, which is
   * awaited before anything is read or written.
   */
  authorize?: (action: WorkTasksAction) => boolean | Promise<boolean>;

  /**
   * The id of the current user: who is logging time, and whose week the
   * time page shows. Null, or no hook, is nobody.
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
   * entries of each line billed with `markBilled`, and returns the URL of
   * the invoice. The package calls it inside its own `db.tx()`, so the
   * hook's writes commit together and a throw rolls all of them back. With
   * no hook the unbilled page has no action.
   */
  createInvoice?: (clientId: string, lines: UnbilledLine[]) => string | Promise<string>;
}

const DEFAULTS: Required<WorkTasksOptions> = {
  path: "/work",
  clientPath: "/clients",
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

/** @server */
export function workTasksHooks(): WorkTasksHooks {
  return hooks;
}

/**
 * Throws unless the app's `authorize` hook returns true for the action.
 * The package decides: no hook, false, nothing or any other answer is a
 * ForbiddenError. An error the hook throws is thrown on unchanged.
 *
 * @server
 */
export function authorize(action: WorkTasksAction): void {
  // The hook may read the app's database, and then it returns a promise. It
  // is settled here, so its answer is known before the caller goes on.
  if (settle(hooks.authorize?.(action)) !== true) {
    throw new ForbiddenError(
      "@elements/work-tasks: pass an authorize function that returns true to workTasks.configure() to allow access.",
    );
  }
}

/**
 * Whether the app's `authorize` hook returns true for the action. A page
 * asks it to decide what to show, such as rates and dollar amounts for the
 * Bill action, after its own action was authorized. Only true is yes.
 *
 * @server
 */
export function allowed(action: WorkTasksAction): boolean {
  try {
    authorize(action);

    return true;
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return false;
    }

    throw err;
  }
}

/**
 * Returns the value of a hook that may be async. The build awaits this
 * call, so the functions that call hooks are written like the rest of the
 * package, without `await`.
 *
 * @redirect to=settleAsync
 */
export function settle<T>(value: T | Promise<T>): T {
  return value as T;
}

export async function settleAsync<T>(value: T | Promise<T>): Promise<T> {
  return await value;
}

/**
 * The clients from the app's hook, or none with no hook.
 *
 * @server
 */
export function clientOptions(): ClientOption[] {
  return hooks.clients ? settle(hooks.clients()) : [];
}

/**
 * The people from the app's hook, or none with no hook.
 *
 * @server
 */
export function userOptions(): UserOption[] {
  return hooks.users ? settle(hooks.users()) : [];
}

/**
 * The id of the current user from the app's hook, or null with no hook.
 *
 * @server
 */
export function currentUser(): string | null {
  return hooks.currentUserId ? settle(hooks.currentUserId()) : null;
}
