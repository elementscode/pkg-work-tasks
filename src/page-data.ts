import { isId } from "./checks";
import { About, allowed, clientOptions, userOptions } from "./configure";
import { ClientOption, PageScope, UserOption, WorkTasksAction } from "./models";
import { clientWithoutMoney } from "./viewer";

/* What every page of the package reads before it draws. */

/**
 * What an app's page limited a page to, as the queries and the authorize
 * hook take it: one person's tasks, one client's, both or neither. A value
 * that is not an id limits nothing.
 */
export interface Scope {
  assigneeUserId: string | null;
  clientId: string | null;
}

/** The scope of a page from the options its load function was given. */
export function scopeOf(options: PageScope): Scope {
  return {
    assigneeUserId: isId(options.onlyAssignee) ? options.onlyAssignee : null,
    clientId: isId(options.onlyClient) ? options.onlyClient : null,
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
