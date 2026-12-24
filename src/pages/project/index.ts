import { NotFoundError, Request, Response } from "@elements/app";
import { isId } from "../../checks";
import { authorize, requireUser, workTasksOptions } from "../../configure";
import {
  ClientOption,
  PageScope,
  ProjectOption,
  ProjectWithTotals,
  TaskWithTotals,
  TimeEntryRow,
  UserOption,
  WorkTasksAction,
  localDay,
} from "../../models";
import { clientsInScope, pageContext, scopeFilter, scopeOf } from "../../page-data";
import { storedProject } from "../../projects";
import { listBoardTasks } from "../../tasks";
import { listTimeEntriesPage } from "../../time";
import { projectWithoutMoney, taskWithoutMoney, timeWithoutMoney } from "../../viewer";

/* The most time entries the page lists, the latest day first. */
const RECENT_TIME = 20;

/* The most done tasks the board's Done column shows, the last finished first. */
const DONE_SHOWN = 20;

/**
 * What the page of one project shows. title is the page's title, for the
 * app's <title>.
 */
export interface ProjectData {
  title: string;
  currency: string;
  today: string;
  project: ProjectWithTotals;
  clients: ClientOption[];
  users: UserOption[];

  /** The project itself, as the board's quick add needs it. */
  projects: ProjectOption[];

  /** The project's open tasks, and the done ones finished last. */
  tasks: TaskWithTotals[];
  doneShown: number;

  /** The latest time logged on the project's tasks. */
  entries: TimeEntryRow[];

  /** The most entries the page lists. */
  entriesShown: number;

  /** How many time entries the project's tasks have. */
  entryTotal: number;

  /**
   * Whether the person has the Bill action. Without it the project has no
   * budget, no rate and no amount, and the page shows hours only.
   */
  canBill: boolean;
  canManageTasks: boolean;
  canManageProject: boolean;
}

/**
 * The addresses the page of one project links to. The app's page passes
 * them to the template as `links`.
 */
export interface ProjectLinks {
  /** The projects page, which the back link opens. */
  projects: string;

  /** The page of one task. */
  task: (id: string) => string;

  /**
   * The app's page of one client. null when the app has no client page, and
   * the client's name is then text with no link.
   */
  client: ((id: string) => string) | null;
}

/**
 * Loads the page of the project whose id is `req.params.id`, so an app
 * routes it at an address that ends in `:id`. It throws a NotFoundError when no project
 * has the id. It has a route's signature, so an app's route passes its own
 * req and res, and `{ onlyAssignee?, onlyClient? }` to limit the page. With
 * onlyClient a project of another client is not found. With onlyAssignee a
 * project with no task of that person's is not found, and the page holds
 * that person's tasks, the time logged on them and their totals.
 *
 * @server
 */
export default function load(req: Request, res: Response, limit: PageScope = {}): ProjectData {
  requireUser();

  const id: unknown = req.params?.id;

  // A value that is not the text of an id names no project, and the hook
  // is not asked about it.
  if (!isId(id)) {
    throw new NotFoundError("No project has that id.");
  }

  const scope = scopeOf(limit);
  const project = storedProject(id, scopeFilter(scope));

  // No project, or one outside what the page is limited to. A person the
  // hook refuses is refused here as for a project that is stored, so the
  // answer does not say whether the id names a project.
  if (project === null) {
    authorize(WorkTasksAction.Read, scope);

    throw new NotFoundError("No project has that id.");
  }

  const about = { clientId: project.clientId, assigneeUserId: scope.assigneeUserId };

  authorize(WorkTasksAction.Read, about);

  const options = workTasksOptions();
  const context = pageContext(about);
  const within = { projectId: project.id, assigneeUserId: scope.assigneeUserId ?? undefined };
  const tasks = listBoardTasks(within, DONE_SHOWN);
  const time = listTimeEntriesPage(within, 1, RECENT_TIME);

  return {
    title: project.name,
    currency: options.currency,
    today: localDay(new Date()),
    project: context.canBill ? project : projectWithoutMoney(project),
    clients: clientsInScope(context.clients, scope),
    users: context.users,
    projects: [{ id: project.id, clientId: project.clientId, name: project.name, status: project.status }],
    tasks: context.canBill ? tasks : tasks.map(taskWithoutMoney),
    doneShown: DONE_SHOWN,
    entries: context.canBill ? time.rows : time.rows.map(timeWithoutMoney),
    entriesShown: RECENT_TIME,
    entryTotal: time.total,
    canBill: context.canBill,
    canManageTasks: context.canManageTasks,
    canManageProject: context.canManageProjects,
  };
}
