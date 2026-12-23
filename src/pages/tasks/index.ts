import { Request, Response } from "@elements/app";
import { isId } from "../../checks";
import { authorize, currentUser, workTasksOptions } from "../../configure";
import { ClientOption, ProjectOption, TaskFilter, TaskWithTotals, UserOption, WorkTasksAction, localDay } from "../../models";
import { pageContext, projectOptions } from "../../page-data";
import { listRecentlyDone, listTasks } from "../../tasks";
import { taskWithoutMoney } from "../../viewer";

/* The most done tasks the board's Done column shows, the last finished first. */
const DONE_SHOWN = 20;

/** The board's filters as the query string holds them. Empty is no filter. */
export interface TasksFilter {
  /** A client's id. */
  client: string;

  /** A project's id. */
  project: string;

  /** A person's id, or "me" for the current user. */
  assignee: string;
}

/**
 * What the tasks page shows. title is the page's title, for the app's
 * <title>. path is the work path from the app's config, and the links in
 * the page start with it.
 */
export interface TasksData {
  title: string;
  path: string;
  clientPath: string;
  today: string;
  clients: ClientOption[];
  users: UserOption[];
  projects: ProjectOption[];

  /** Every open task that passes the filter, and the done ones finished last. */
  tasks: TaskWithTotals[];
  filter: TasksFilter;
  doneShown: number;
  canManage: boolean;

  /** The current user's id, or null. With one, the assignee filter offers "Me". */
  currentUserId: string | null;
}

function idOrNone(value: unknown): string {
  return isId(value) ? value : "";
}

/**
 * Loads the tasks board. The query narrows it: `client` and `project` are
 * ids, and `assignee` is a person's id or `me` for the current user. It has
 * a route's signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): TasksData {
  authorize(WorkTasksAction.Read);

  const options = workTasksOptions();
  const context = pageContext();
  const me = currentUser();
  const query = req.query ?? {};

  const filter: TasksFilter = {
    client: idOrNone(query.client),
    project: idOrNone(query.project),
    assignee: query.assignee === "me" ? "me" : idOrNone(query.assignee),
  };

  const narrowed: TaskFilter = {
    clientId: filter.client || undefined,
    projectId: filter.project || undefined,
    assigneeUserId: (filter.assignee === "me" ? me : filter.assignee) || undefined,
  };

  // "me" with nobody signed in names no one, so the board is empty.
  const nobody = filter.assignee === "me" && me === null;
  const open = nobody ? [] : listTasks({ ...narrowed, open: true });
  const done = nobody ? [] : listRecentlyDone(narrowed, DONE_SHOWN);
  const tasks = open.concat(done);

  return {
    title: "Tasks",
    path: options.path,
    clientPath: options.clientPath,
    today: localDay(new Date()),
    clients: context.clients,
    users: context.users,
    projects: projectOptions(),
    tasks: context.canBill ? tasks : tasks.map(taskWithoutMoney),
    filter,
    doneShown: DONE_SHOWN,
    canManage: context.canManageTasks,
    currentUserId: me,
  };
}
