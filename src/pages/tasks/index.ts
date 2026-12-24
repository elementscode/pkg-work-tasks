import { Request, Response } from "@elements/app";
import { isId } from "../../checks";
import { authorize, currentUser } from "../../configure";
import {
  CLIENT_WORDS,
  ClientOption,
  PageOptions,
  ProjectOption,
  TaskFilter,
  TaskWithTotals,
  UserOption,
  WorkTasksAction,
  Words,
  lastPage,
  localDay,
  pageNumber,
} from "../../models";
import { pageContext } from "../../page-data";
import { listProjectOptions } from "../../projects";
import { listBoardTasks, listTasksPage } from "../../tasks";
import { taskWithoutMoney } from "../../viewer";

/* The most done tasks the board's Done column shows, the last finished first. */
const DONE_SHOWN = 20;

/** How many tasks one page of the list shows. */
export const TASKS_PAGE_SIZE = 50;

/**
 * How the tasks are drawn. The board has every open task and the done ones
 * finished last. The list has every task, done ones included, one page at a
 * time.
 */
export type TasksView = "board" | "list";

/** The page's filters as the query string holds them. Empty is no filter. */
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
 * <title>.
 */
export interface TasksData {
  title: string;
  today: string;

  /** The nouns the page uses, from the app's page or CLIENT_WORDS. */
  words: Words;

  /** False when the app's page turned billing off: the page has no hours. */
  billing: boolean;
  view: TasksView;
  clients: ClientOption[];
  users: UserOption[];
  projects: ProjectOption[];

  /**
   * On the board, every open task that passes the filter and the done ones
   * finished last. In the list, one page of the tasks that pass the filter.
   */
  tasks: TaskWithTotals[];
  filter: TasksFilter;
  doneShown: number;

  /** The page of the list, counted from 1. The board has one page. */
  page: number;
  pageSize: number;

  /** In the list, how many tasks pass the filter. On the board, how many it holds. */
  total: number;
  canManage: boolean;

  /**
   * The current user's id, or null. With one, the assignee filter offers
   * "Me" and leaves the person out of the names under it.
   */
  currentUserId: string | null;
}

/**
 * The addresses the tasks page links to. The app's page passes them to the
 * template as `links`.
 */
export interface TasksLinks {
  /** The page of one task. */
  task: (id: string) => string;

  /**
   * The page of one project. null when the app has no project page, and a
   * project's name is then text with no link.
   */
  project: ((id: string) => string) | null;

  /**
   * The app's page of one client. null when the app has no client page, and
   * a client's name is then text with no link.
   */
  client: ((id: string) => string) | null;
}

/**
 * What an app's page decides about the tasks page. onlyAssignee limits the
 * page to one person's tasks and onlyClient to one client's, whatever the
 * query asks for, and the authorize hook is given them as
 * `about.assigneeUserId` and `about.clientId`. An app passes them for a
 * person who may see only their own tasks or only one client's.
 */
export interface TasksPageOptions extends PageOptions {
  onlyAssignee?: string;
  onlyClient?: string;
}

function idOrNone(value: unknown): string {
  return isId(value) ? value : "";
}

/**
 * Loads the tasks page. The query narrows it: `client` and `project` are
 * ids, and `assignee` is a person's id or `me` for the current user.
 * `view=list` shows every task in a table, one page at a time, and `page`
 * is the page of that table. It has a route's signature, so an app's route
 * passes its own req and res, and options for the page's words, for no
 * billing, and to limit the page to one person's tasks or one client's.
 *
 * @server
 */
export default function load(req: Request, res: Response, options: TasksPageOptions = {}): TasksData {
  const onlyAssignee = isId(options.onlyAssignee) ? options.onlyAssignee : null;
  const onlyClient = isId(options.onlyClient) ? options.onlyClient : null;
  const about = { assigneeUserId: onlyAssignee, clientId: onlyClient };

  authorize(WorkTasksAction.Read, about);

  const context = pageContext(about);
  const me = currentUser();
  const query = req.query ?? {};
  const view: TasksView = query.view === "list" ? "list" : "board";

  // What the app's page limited the page to replaces what the query asks for.
  const filter: TasksFilter = {
    client: onlyClient ?? idOrNone(query.client),
    project: idOrNone(query.project),
    assignee: onlyAssignee ?? (query.assignee === "me" ? "me" : idOrNone(query.assignee)),
  };

  // The person's own id is the filter "Me", which the select offers once.
  if (me !== null && filter.assignee === me) {
    filter.assignee = "me";
  }

  const narrowed: TaskFilter = {
    clientId: filter.client || undefined,
    projectId: filter.project || undefined,
    assigneeUserId: (filter.assignee === "me" ? me : filter.assignee) || undefined,
  };

  // "me" with nobody signed in names no one, so the page has no tasks.
  const nobody = filter.assignee === "me" && me === null;
  let page = 1;
  let tasks: TaskWithTotals[] = [];
  let total = 0;

  if (view === "board" && !nobody) {
    tasks = listBoardTasks(narrowed, DONE_SHOWN);
    total = tasks.length;
  }

  if (view === "list" && !nobody) {
    page = pageNumber(query.page);

    let list = listTasksPage(narrowed, page, TASKS_PAGE_SIZE);

    // A page past the last one, as an old link can ask for, shows the last.
    if (list.rows.length === 0 && list.total > 0) {
      page = lastPage(list.total, TASKS_PAGE_SIZE);
      list = listTasksPage(narrowed, page, TASKS_PAGE_SIZE);
    }

    tasks = list.rows;
    total = list.total;
  }

  return {
    title: "Tasks",
    today: localDay(new Date()),
    words: options.words ?? CLIENT_WORDS,
    billing: options.billing !== false,
    view,
    clients: context.clients,
    users: context.users,
    projects: listProjectOptions(),
    tasks: context.canBill ? tasks : tasks.map(taskWithoutMoney),
    filter,
    doneShown: DONE_SHOWN,
    page,
    pageSize: TASKS_PAGE_SIZE,
    total,
    canManage: context.canManageTasks,
    currentUserId: me,
  };
}
