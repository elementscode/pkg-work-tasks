import { isId } from "./checks";
import { About, allowed, clientOptions, userOptions } from "./configure";
import { ClientOption, PageScope, UserOption, WorkTasksAction } from "./models";
import { clientWithoutMoney } from "./viewer";

/* What every page of the package reads before it draws. */

/**
 * What an app's page limited a page to, as the queries and the authorize
 * hook take it: one person's tasks, one client's, both or neither. A limit
 * left out is null. A limit that is given and is not an id is an id no row
 * has, so the page holds no row.
 */
export interface Scope {
  assigneeUserId: string | null;
  clientId: string | null;
}

/* An id no row has. A limit an app passed that is not an id becomes it, so
   the page holds no row. */
const NO_ROW = "00000000-0000-0000-0000-000000000000";

/* One limit of a page: null when the app left it out, the id when it is
   one, and otherwise the id no row has. A limit that is given never limits
   nothing. */
function limitOf(given: unknown): string | null {
  if (given === undefined || given === null || given === "") {
    return null;
  }

  return isId(given) ? given : NO_ROW;
}

/** The scope of a page from the options its load function was given. */
export function scopeOf(options: PageScope): Scope {
  return {
    assigneeUserId: limitOf(options.onlyAssignee),
    clientId: limitOf(options.onlyClient),
  };
}

/**
 * The scope as a filter of tasks, projects or time: each query of a limited
 * page takes it, so the page holds no row outside what it is limited to.
 */
export function scopeFilter(scope: Scope): { assigneeUserId?: string; clientId?: string } {
  return {
    assigneeUserId: scope.assigneeUserId ?? undefined,
    clientId: scope.clientId ?? undefined,
  };
}

/** The clients a limited page names: the one client of its scope, or all. */
export function clientsInScope(clients: ClientOption[], scope: Scope): ClientOption[] {
  return scope.clientId === null ? clients : clients.filter((client) => client.id === scope.clientId);
}

/** The names a page shows, and what the person looking at it may do. */
export interface PageContext {
  clients: ClientOption[];
  users: UserOption[];
  canBill: boolean;
  canManageTasks: boolean;
  canManageProjects: boolean;
  canLogTime: boolean;
}

/**
 * The clients and people from the app's hooks, and what the current session
 * may do. A person without the Bill action gets the clients with no default
 * rate. about is what the page is about, as its load function gave it to
 * `authorize`: one task, one project's client, or what a page of many
 * tasks is limited to.
 *
 * @server
 */
export function pageContext(about: About = {}): PageContext {
  const canBill = allowed(WorkTasksAction.Bill, about);
  const clients = clientOptions();

  return {
    clients: canBill ? clients : clients.map(clientWithoutMoney),
    users: userOptions(),
    canBill,
    canManageTasks: allowed(WorkTasksAction.ManageTasks, about),
    canManageProjects: allowed(WorkTasksAction.ManageProjects, about),
    canLogTime: allowed(WorkTasksAction.LogTime, about) || allowed(WorkTasksAction.ManageTime, about),
  };
}
