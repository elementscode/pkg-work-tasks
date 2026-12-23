import { Request, Response } from "@elements/app";
import { authorize, workTasksOptions } from "../../configure";
import {
  ClientOption,
  ProjectOption,
  TaskWithTotals,
  TimeEntryRow,
  UserOption,
  WorkTasksAction,
  localDay,
} from "../../models";
import { pageContext, projectOptions } from "../../page-data";
import { findTask } from "../../tasks";
import { listTimeEntries } from "../../time";
import { taskWithoutMoney, timeWithoutMoney } from "../../viewer";

/**
 * What the page of one task shows. title is the page's title, for the app's
 * <title>. path is the work path from the app's config, and the links in
 * the page start with it.
 */
export interface TaskData {
  title: string;
  path: string;
  clientPath: string;
  currency: string;
  today: string;
  task: TaskWithTotals;
  clients: ClientOption[];
  users: UserOption[];

  /** The projects of the task's client, which the form offers. */
  projects: ProjectOption[];

  /** The task's time, the latest day first. */
  entries: TimeEntryRow[];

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
 * Loads the page of the task whose id is `req.params.id`. An app routes it
 * at `<path>/tasks/:id`. It throws a NotFoundError when no task has the id.
 * It has a route's signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): TaskData {
  authorize(WorkTasksAction.Read);

  const options = workTasksOptions();
  const context = pageContext();
  const task = findTask(String(req.params?.id ?? ""));
  const entries = listTimeEntries({ taskId: task.id });

  return {
    title: task.title,
    path: options.path,
    clientPath: options.clientPath,
    currency: options.currency,
    today: localDay(new Date()),
    task: context.canBill ? task : taskWithoutMoney(task),
    clients: context.clients,
    users: context.users,
    projects: projectOptions(task.clientId),
    entries: context.canBill ? entries : entries.map(timeWithoutMoney),
    canBill: context.canBill,
    canManage: context.canManageTasks,
    canLogTime: context.canLogTime,
  };
}
