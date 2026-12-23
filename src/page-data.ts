import { allowed, clientOptions, userOptions } from "./configure";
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
 * rate.
 *
 * @server
 */
export function pageContext(): PageContext {
  const canBill = allowed(WorkTasksAction.Bill);
  const clients = clientOptions();

  return {
    clients: canBill ? clients : clients.map(clientWithoutMoney),
    users: userOptions(),
    canBill,
    canManageTasks: allowed(WorkTasksAction.ManageTasks),
    canManageProjects: allowed(WorkTasksAction.ManageProjects),
    canLogTime: allowed(WorkTasksAction.LogTime) || allowed(WorkTasksAction.ManageTime),
  };
}
