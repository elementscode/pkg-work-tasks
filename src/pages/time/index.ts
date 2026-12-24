import { Request, Response } from "@elements/app";
import { authorize, currentUser, workTasksOptions } from "../../configure";
import {
  ClientOption,
  PageScope,
  TimeEntryRow,
  WorkTasksAction,
  addDays,
  isDay,
  localDay,
  userName,
  weekStart,
} from "../../models";
import { clientsInScope, pageContext, scopeFilter, scopeOf } from "../../page-data";
import { listTasks } from "../../tasks";
import { listTimeEntries } from "../../time";
import { timeWithoutMoney } from "../../viewer";

/** An open task time can be logged on. mine is whether it is assigned to the person. */
export interface TimeTask {
  id: string;
  title: string;
  clientId: string;
  projectId: string | null;
  projectName: string | null;
  billable: boolean;
  mine: boolean;
}

/**
 * What the time page shows: one person's week. title is the page's title,
 * for the app's <title>.
 */
export interface TimeData {
  title: string;
  currency: string;
  today: string;

  /** The Monday of the week shown. */
  weekStartsOn: string;

  /** The current user's id, or null when the app names nobody. */
  userId: string | null;
  userName: string;
  clients: ClientOption[];

  /** The person's time in the week. */
  entries: TimeEntryRow[];

  /** Every open task, the person's own first. */
  tasks: TimeTask[];

  /** The minutes a person is expected to bill in a week. */
  weekTargetMinutes: number;
  canBill: boolean;
  canLogTime: boolean;
}

/**
 * The addresses the time page links to. The app's page passes them to the
 * template as `links`.
 */
export interface TimeLinks {
  /** The page of one task. */
  task: (id: string) => string;
}

/**
 * Loads the time page for the current user, from the app's currentUserId
 * hook. The query's `week` is any day of the week to show, and with none it
 * is this week. It has a route's signature, so an app's route passes its
 * own req and res, and `{ onlyAssignee?, onlyClient? }` to limit the tasks
 * time can be logged on, the person's entries and the clients named to one
 * person's tasks or one client's.
 *
 * @server
 */
export default function load(req: Request, res: Response, limit: PageScope = {}): TimeData {
  const about = scopeOf(limit);

  authorize(WorkTasksAction.Read, about);

  const options = workTasksOptions();
  const context = pageContext(about);
  const today = localDay(new Date());
  const week = req.query?.week;
  const weekStartsOn = weekStart(isDay(week) ? week : today);
  const me = currentUser();

  const entries = me === null
    ? []
    : listTimeEntries({ ...scopeFilter(about), userId: me, fromOn: weekStartsOn, toOn: addDays(weekStartsOn, 6) });

  const tasks = listTasks({ ...scopeFilter(about), open: true }).map((task): TimeTask => {
    return {
      id: task.id,
      title: task.title,
      clientId: task.clientId,
      projectId: task.projectId,
      projectName: task.projectName,
      billable: task.billable,
      mine: me !== null && task.assigneeUserId === me,
    };
  });

  return {
    title: "Time",
    currency: options.currency,
    today,
    weekStartsOn,
    userId: me,
    userName: me === null ? "" : userName(context.users, me),
    clients: clientsInScope(context.clients, about),
    entries: context.canBill ? entries : entries.map(timeWithoutMoney),
    tasks: tasks.filter((task) => task.mine).concat(tasks.filter((task) => !task.mine)),
    weekTargetMinutes: options.weekTargetMinutes,
    canBill: context.canBill,
    canLogTime: context.canLogTime,
  };
}
