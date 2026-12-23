import { Request, Response } from "@elements/app";
import { authorize, workTasksOptions } from "../../configure";
import {
  ClientOption,
  ProjectOption,
  ProjectWithTotals,
  TaskWithTotals,
  TimeEntryRow,
  UserOption,
  WorkTasksAction,
  localDay,
} from "../../models";
import { pageContext } from "../../page-data";
import { findProject } from "../../projects";
import { listBoardTasks } from "../../tasks";
import { listTimeEntriesPage } from "../../time";
import { projectWithoutMoney, taskWithoutMoney, timeWithoutMoney } from "../../viewer";

/* The most time entries the page lists, the latest day first. */
const RECENT_TIME = 20;

/* The most done tasks the board's Done column shows, the last finished first. */
const DONE_SHOWN = 20;

/**
 * What the page of one project shows. title is the page's title, for the
 * app's <title>. path is the work path from the app's config, and the links
 * in the page start with it.
 */
export interface ProjectData {
  title: string;
  path: string;
  clientPath: string;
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
 * Loads the page of the project whose id is `req.params.id`. An app routes
 * it at `<path>/projects/:id`. It throws a NotFoundError when no project
 * has the id. It has a route's signature, so an app's route passes its own
 * req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): ProjectData {
  authorize(WorkTasksAction.Read);

  const options = workTasksOptions();
  const context = pageContext();
  const project = findProject(String(req.params?.id ?? ""));
  const tasks = listBoardTasks({ projectId: project.id }, DONE_SHOWN);
  const time = listTimeEntriesPage({ projectId: project.id }, 1, RECENT_TIME);

  return {
    title: project.name,
    path: options.path,
    clientPath: options.clientPath,
    currency: options.currency,
    today: localDay(new Date()),
    project: context.canBill ? project : projectWithoutMoney(project),
    clients: context.clients,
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
