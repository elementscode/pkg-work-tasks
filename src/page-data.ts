import { About, allowed, clientOptions, userOptions } from "./configure";
import { ClientOption, UserOption, WorkTasksAction } from "./models";
import { clientWithoutMoney } from "./viewer";

/* What every page of the package reads before it draws. */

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
