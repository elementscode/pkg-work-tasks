import { Request, Response } from "@elements/app";
import { aboutTask, authorize, requireUser, workTasksOptions } from "../../configure";
import {
  CLIENT_WORDS,
  ClientOption,
  PageOptions,
  Paged,
  ProjectOption,
  TaskWithTotals,
  TimeEntryRow,
  UserOption,
  WorkTasksAction,
  Words,
  lastPage,
  localDay,
  pageNumber,
} from "../../models";
import { pageContext } from "../../page-data";
import { listProjectOptions } from "../../projects";
import { taskNamed } from "../../tasks";
import { listTimeEntriesPage } from "../../time";
import { taskWithoutMoney, timeWithoutMoney } from "../../viewer";

/** How many time entries one page of the task's time shows. */
export const TASK_TIME_PAGE_SIZE = 25;

/**
 * What the page of one task shows. title is the page's title, for the app's
 * <title>.
 */
export interface TaskData {
  title: string;
  currency: string;
  today: string;

  /** The nouns the page uses, from the app's page or CLIENT_WORDS. */
  words: Words;

  /**
   * False when the app's page turned billing off: the page has no hours,
   * no logged time, no Billable and no hourly rate.
   */
  billing: boolean;
  task: TaskWithTotals;
  clients: ClientOption[];
  users: UserOption[];

  /** The projects of the task's client, which the form offers. */
  projects: ProjectOption[];

  /** One page of the task's time, the latest day first. */
  entries: TimeEntryRow[];

  /** The page of the task's time shown, counted from 1. */
  page: number;
  pageSize: number;

  /** How many time entries the task has. */
  entryTotal: number;

  /**
   * Whether the person has the Bill action. Without it the task has no
   * rate and the entries have no rate and no amount, and the page shows
   * neither.
   */
  canBill: boolean;
  canManage: boolean;
  canLogTime: boolean;
}

/**
 * The addresses the page of one task links to. The app's page passes them
 * to the template as `links`.
 */
export interface TaskLinks {
  /** The tasks page, which the back link opens. */
  tasks: string;

  /**
   * The page of one project. null when the app has no project page, and the
   * project's name is then text with no link.
   */
  project: ((id: string) => string) | null;

  /**
   * The app's page of one client. null when the app has no client page, and
   * the client's name is then text with no link.
   */
  client: ((id: string) => string) | null;
}

/**
 * Loads the page of the task whose id is `req.params.id`, so an app routes
 * it at an address that ends in `:id`. The query's `page` is the page of the task's time.
 * It throws a NotFoundError when no task has the id, and a ForbiddenError
 * instead for a person the hook refuses the Read action with no task. The
 * authorize hook is given the task's record, client and assignee. It has a route's
 * signature, so an app's route passes its own req and res, and options for
 * the page's words and for no billing. With no billing the task's time is
 * not read.
 *
 * @server
 */
export default function load(req: Request, res: Response, shown: PageOptions = {}): TaskData {
  requireUser();

  // The route's id is not converted: a value that is not the text of an id
  // names no task, and the hook is not asked about it.
  const task = taskNamed(req.params?.id, WorkTasksAction.Read);

  authorize(WorkTasksAction.Read, aboutTask(task));

  const options = workTasksOptions();
  const context = pageContext(aboutTask(task));
  const billing = shown.billing !== false;

  let page = pageNumber(req.query?.page);
  let time: Paged<TimeEntryRow> = { rows: [], total: 0 };

  if (billing) {
    time = listTimeEntriesPage({ taskId: task.id }, page, TASK_TIME_PAGE_SIZE);
  }

  // A page past the last one, as an old link can ask for, shows the last.
  if (time.rows.length === 0 && time.total > 0) {
    page = lastPage(time.total, TASK_TIME_PAGE_SIZE);
    time = listTimeEntriesPage({ taskId: task.id }, page, TASK_TIME_PAGE_SIZE);
  }

  context.canBill = context.canBill && billing;

  return {
    title: task.title,
    currency: options.currency,
    today: localDay(new Date()),
    words: shown.words ?? CLIENT_WORDS,
    billing,
    task: context.canBill ? task : taskWithoutMoney(task),
    // A person who only reads the task is given its own client and no other.
    clients: context.canManageTasks ? context.clients : context.clients.filter((client) => client.id === task.clientId),
    users: context.users,
    projects: listProjectOptions({ clientId: task.clientId }),
    entries: context.canBill ? time.rows : time.rows.map(timeWithoutMoney),
    page,
    pageSize: TASK_TIME_PAGE_SIZE,
    entryTotal: time.total,
    canBill: context.canBill,
    canManage: context.canManageTasks,
    canLogTime: context.canLogTime && billing,
  };
}
