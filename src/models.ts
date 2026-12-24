import type { LiveView } from "@elements/app";

/** What a person can do with the work. The app's authorize hook is given one. */
export enum WorkTasksAction {
  /** Open the tasks, task, projects, project and time pages. */
  Read,

  /** Add a task, change a task and set a task's status. */
  ManageTasks,

  /** Add a project and change a project. */
  ManageProjects,

  /** Add, change and delete one's own time entries that are not billed. */
  LogTime,

  /** Add, change and delete anybody's time entries that are not billed. */
  ManageTime,

  /** Open the unbilled page, create an invoice, and see and set rates, budgets and dollar amounts. */
  Bill,
}

/**
 * Where a project stands. The check constraint projectsStatusCheck of
 * workTasks.projects holds the same list.
 */
export enum ProjectStatus {
  Active = "active",
  OnHold = "onHold",
  Done = "done",
}

/** Every project status, in the order a project moves through them. */
export const PROJECT_STATUSES: ProjectStatus[] = [
  ProjectStatus.Active,
  ProjectStatus.OnHold,
  ProjectStatus.Done,
];

/**
 * Where a task stands. The check constraint tasksStatusCheck of
 * workTasks.tasks holds the same list. A done task has a completedAt.
 */
export enum TaskStatus {
  Todo = "todo",
  Doing = "doing",
  Done = "done",
}

/** Every task status, in the order of the board's columns. */
export const TASK_STATUSES: TaskStatus[] = [
  TaskStatus.Todo,
  TaskStatus.Doing,
  TaskStatus.Done,
];

/**
 * A group of work for a client. A day is "2026-12-21". budgetCents is what
 * the client agreed to spend, and rateCents is an hourly rate that overrides
 * the client's default. Each is null when there is none.
 */
export interface Project {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  clientId: string;
  name: string;
  status: ProjectStatus;
  budgetCents: number | null;
  rateCents: number | null;
  startsOn: string | null;
  endsOn: string | null;
}

/**
 * A project to add, or with an id, the changes to a project. In a change, a
 * field left out keeps its value, and null removes a budget, a rate or a day.
 */
export interface NewProject {
  id?: string;
  clientId: string;
  name: string;
  status?: ProjectStatus;
  budgetCents?: number | null;
  rateCents?: number | null;
  startsOn?: string | null;
  endsOn?: string | null;
}

/**
 * A project with what was done on it. amountCents is the amount of its
 * billable time, which is the budget used.
 */
export interface ProjectWithTotals extends Project {
  taskCount: number;
  openTaskCount: number;
  minutes: number;
  billableMinutes: number;
  amountCents: number;
}

/**
 * A record of the app a task is about: kind is a word the app chooses, such
 * as "deal", of a lower case letter and then up to 39 letters, digits and
 * dashes, and id is the record's id.
 */
export interface Subject {
  kind: string;
  id: string;
}

/**
 * The nouns the task pages use, in lower case. An app's page passes them to
 * a page's load function, so one app says "Client" and another "Company".
 * area is the small label over a page's title.
 */
export interface Words {
  area: string;
  client: string;
  clients: string;
}

/** The words of a service business. Every page uses them when it is given none. */
export const CLIENT_WORDS: Words = {
  area: "Work",
  client: "client",
  clients: "clients",
};

/**
 * What a request is about, for the app's authorize hook. userId is the
 * signed-in user's id from the currentUserId hook, never null. For a request
 * about one task, or about time logged on one, subject is the record the
 * task is about, clientId its client and assigneeUserId its assignee. For a
 * project, and for an invoice of unbilled time, clientId is the client. On
 * a page of many tasks they are what the app's page limited the page to.
 * A field is null when the request names no such thing: a task about no
 * record, a task nobody is assigned, or a page of everyone's tasks.
 * change is what a request with the ManageTasks action does to the task,
 * and null for every other request, such as a page that asks whether to
 * draw the controls of a task.
 */
export interface WorkTasksRequest {
  userId: string;
  subject: Subject | null;
  clientId: string | null;
  assigneeUserId: string | null;
  change: TaskChange | null;
}

/**
 * What a request with the ManageTasks action does to a task. The package
 * works it out from the stored task and what was sent, so an app's
 * authorize hook can let a person set the status of a task and not rename
 * or reassign it.
 */
export enum TaskChange {
  /** A new task. */
  Add = "add",

  /** The status of a stored task and nothing else: started, done or open again. */
  Status = "status",

  /** Any other field of a stored task, with or without its status. */
  Edit = "edit",
}

/** What an app's page decides about a page of the package. */
export interface PageOptions {
  /** The nouns the page uses. CLIENT_WORDS when left out. */
  words?: Words;

  /**
   * False for a business that does not bill its clients by the hour: the
   * page then has no hours, no logged time, no Billable and no hourly rate.
   * True when left out.
   */
  billing?: boolean;
}

/** A word with its first letter a capital: "Company". */
export function capitalized(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * One piece of work for a client. subjectKind and subjectId name the record
 * the task is about, and both are null for a task about its client alone.
 * rateCents is an hourly rate that overrides the project's and the client's,
 * or null. completedAt is set exactly while the status is done.
 */
export interface Task {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  clientId: string;
  projectId: string | null;
  subjectKind: string | null;
  subjectId: string | null;
  title: string;
  notes: string | null;
  status: TaskStatus;
  assigneeUserId: string | null;
  dueOn: string | null;
  billable: boolean;
  rateCents: number | null;
  completedAt: Date | null;
}

/**
 * A task to add, or with an id, the changes to a task. In a change, a field
 * left out keeps its value, and null removes a project, the subject, the
 * notes, an assignee, a due day or a rate.
 */
export interface NewTask {
  id?: string;
  clientId: string;
  projectId?: string | null;

  /** The record the task is about. Left out, a new task is about its client alone. */
  subject?: Subject | null;
  title: string;
  notes?: string | null;
  status?: TaskStatus;
  assigneeUserId?: string | null;
  dueOn?: string | null;
  billable?: boolean;
  rateCents?: number | null;
}

/** A task with the minutes logged on it and the name of its project. */
export interface TaskWithTotals extends Task {
  minutes: number;
  projectName: string | null;
}

/**
 * A task as a record's task list holds it. It has no rate. billable is what
 * a task added through the list is given.
 */
export interface ListedTask {
  id: string;
  createdAt: Date;
  clientId: string;
  subjectKind: string;
  subjectId: string;
  title: string;
  status: TaskStatus;
  assigneeUserId: string | null;
  dueOn: string | null;
  billable: boolean;
  completedAt: Date | null;
}

/**
 * What `<TaskList>` draws, from `loadTaskList`. tasks is the live view of
 * the open tasks about the record and the ones finished in the last 30
 * days. clientId is the client a task added through the list is filed
 * under, and billable is whether its time is billed.
 */
export interface TaskListData {
  subject: Subject;
  clientId: string;
  billable: boolean;
  tasks: LiveView<ListedTask>;
  users: UserOption[];
  currentUserId: string | null;
  canManage: boolean;
  today: string;
}

/** The addresses a task list links to. The app's page passes them to the template as `links`. */
export interface TaskListLinks {
  /** The page of one task. */
  task: (id: string) => string;
}

/**
 * What narrows a list of projects. assigneeUserId keeps the projects that
 * have a task assigned to the person.
 */
export interface ProjectFilter {
  clientId?: string;
  status?: ProjectStatus;
  assigneeUserId?: string;
}

/**
 * What an app's page limits a page of the package to. onlyAssignee limits
 * it to one person's tasks, the projects that have one and the time logged
 * on them. onlyClient limits it to one client's projects, tasks and time,
 * and to that client's name. They replace what the query asks for, and the
 * authorize hook is given them as `about.assigneeUserId` and
 * `about.clientId`. An app passes them for a person who may see only their
 * own tasks or only one client's.
 */
export interface PageScope {
  onlyAssignee?: string;
  onlyClient?: string;
}

/**
 * What narrows a list of tasks. dueBy keeps the tasks due on or before a
 * day. open true keeps the tasks that are not done, and open false keeps
 * the done ones. subject keeps the tasks about one record.
 */
export interface TaskFilter {
  clientId?: string;
  projectId?: string;
  subject?: Subject;
  assigneeUserId?: string;
  status?: TaskStatus;
  dueBy?: string;
  open?: boolean;
}

/**
 * Time logged on a task. rateCents is the hourly rate when the entry was
 * written. invoiceLineId is the invoice line that billed it, or null.
 */
export interface TimeEntry {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  taskId: string;
  userId: string;
  workedOn: string;
  minutes: number;
  note: string | null;
  billable: boolean;
  rateCents: number;
  invoiceLineId: string | null;
}

/**
 * Time to log. With no userId it is the current user's. With no billable it
 * takes the task's. With no rateCents it takes the task's rate, else the
 * project's, else the client's default.
 */
export interface NewTimeEntry {
  taskId: string;
  userId?: string;
  workedOn: string;
  minutes: number;
  note?: string | null;
  billable?: boolean;
  rateCents?: number;
}

/** The changes to a time entry. A field left out keeps its value. */
export interface TimeEntryChanges {
  taskId?: string;
  workedOn?: string;
  minutes?: number;
  note?: string | null;
  billable?: boolean;
  rateCents?: number;
}

/** A time entry with its task, project and client, and its amount. */
export interface TimeEntryRow extends TimeEntry {
  taskTitle: string;
  projectId: string | null;
  projectName: string | null;
  clientId: string;
  amountCents: number;
}

/**
 * What narrows a list of time entries. fromOn and toOn are the first and
 * last day. unbilled true keeps the billable entries no invoice has billed.
 * assigneeUserId keeps the time logged on the tasks assigned to a person.
 */
export interface TimeEntryFilter {
  userId?: string;
  assigneeUserId?: string;
  clientId?: string;
  projectId?: string;
  taskId?: string;
  fromOn?: string;
  toOn?: string;
  unbilled?: boolean;
}

/** A client that can be given work, from the app's clients hook. */
export interface ClientOption {
  id: string;
  name: string;
  defaultRateCents: number;
}

/** A person a task can be assigned to, from the app's users hook. */
export interface UserOption {
  id: string;
  name: string;
}

/** A client's billable time that no invoice has billed. */
export interface UnbilledClient {
  clientId: string;
  minutes: number;
  amountCents: number;
  entries: number;
  oldestOn: string;
}

/**
 * A client's unbilled time on one task at one rate, which becomes one line
 * of an invoice. amountCents is the sum of the amounts of its entries.
 */
export interface UnbilledLine {
  taskId: string;
  taskTitle: string;
  projectId: string | null;
  projectName: string | null;
  rateCents: number;
  minutes: number;
  amountCents: number;
  entryIds: string[];
  fromOn: string;
  toOn: string;
}

/** The time of one week, which starts on the Monday weekStartsOn. */
export interface WeekHours {
  weekStartsOn: string;
  billableMinutes: number;
  nonBillableMinutes: number;
}

/** Billable and other minutes over a period. */
export interface MinutesSplit {
  billableMinutes: number;
  nonBillableMinutes: number;
}

/** Every client's unbilled time added up. */
export interface UnbilledTotals {
  amountCents: number;
  minutes: number;
  clients: number;
}

/** The project a select offers: its id, client, name and status. */
export interface ProjectOption {
  id: string;
  clientId: string;
  name: string;
  status: ProjectStatus;
}

/** One page of a list, and how many rows the list has on every page together. */
export interface Paged<T> {
  rows: T[];
  total: number;
}

/** The page a query string names, counted from 1. Text that is no page is 1. */
export function pageNumber(value: unknown): number {
  const given = typeof value === "string" ? Math.trunc(Number(value)) : 1;

  return Number.isSafeInteger(given) && given >= 1 ? given : 1;
}

/** The number of the last page of a list of total rows, at least 1. */
export function lastPage(total: number, pageSize: number): number {
  return Math.max(Math.ceil(total / pageSize), 1);
}

/**
 * The query string of a list with its filters and its page, as a link
 * relative to the page it is on: `?client=...&page=2`. An empty filter and
 * page 1 are left out, so the first page with no filter is `?`, which a
 * browser reads as the page's own address with no query.
 */
export function listQuery(filters: Record<string, string>, page: number = 1): string {
  const query: string[] = [];

  for (const [name, value] of Object.entries(filters)) {
    if (value !== "") {
      query.push(`${name}=${encodeURIComponent(value)}`);
    }
  }

  if (page > 1) {
    query.push(`page=${page}`);
  }

  return `?${query.join("&")}`;
}

/**
 * The amount of a time entry in whole cents: its minutes at its hourly rate,
 * rounded to the nearest cent. The queries compute the same amount.
 */
export function entryCents(minutes: number, rateCents: number): number {
  return Math.round(minutes * rateCents / 60);
}

/** Minutes as hours with at most two decimals: 450 is "7.5 h". */
export function formatHours(minutes: number): string {
  return `${Number((minutes / 60).toFixed(2))} h`;
}

/** Minutes as the hours a field shows: 90 is "1.5". parseHours reads it back to the same minutes. */
export function hoursText(minutes: number): string {
  return String(Number((minutes / 60).toFixed(2)));
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether text is a calendar day that exists, written "2026-12-21". */
export function isDay(text: unknown): text is string {
  if (typeof text !== "string" || !DAY.test(text)) {
    return false;
  }

  const date = new Date(`${text}T00:00:00Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** The day a number of days after a day. A negative number goes back. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

/** The Monday of the week a day is in, as "2026-12-21". */
export function weekStart(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();

  // getUTCDay counts from Sunday, and a week here starts on Monday.
  return addDays(day, -((weekday + 6) % 7));
}

/** The whole days from one day to a later one. */
export function daysBetween(fromOn: string, toOn: string): number {
  const from = new Date(`${fromOn}T00:00:00Z`).getTime();
  const to = new Date(`${toOn}T00:00:00Z`).getTime();

  return Math.round((to - from) / 86400000);
}

/** The calendar day of an instant where the code runs, as "2026-12-21". */
export function localDay(at: Date): string {
  const month = String(at.getMonth() + 1).padStart(2, "0");
  const day = String(at.getDate()).padStart(2, "0");

  return `${at.getFullYear()}-${month}-${day}`;
}

/** A day for a person to read: "Mon, Dec 21". */
export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** The weekday of a day: "Mon". */
export function formatWeekday(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
}

/** A day with no weekday and no year: "Dec 21". */
export function formatMonthDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** A day with its year: "Dec 21, 2026". */
export function formatDate(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Whole cents as money: "$1,234.50". whole true leaves the cents out, for a
 * budget: "$60,000".
 */
export function formatCents(cents: number, currency: string, whole: boolean = false): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(cents / 100);
}

/**
 * The minutes a person typed as hours: "1.5" and "1:30" are both 90. It is
 * null for text that is not a time from one minute to a day.
 */
export function parseHours(text: string): number | null {
  const typed = text.trim();
  let minutes = Number.NaN;

  if (/^\d{1,2}:[0-5]\d$/.test(typed)) {
    const parts = typed.split(":");

    minutes = Number(parts[0]) * 60 + Number(parts[1]);
  } else if (/^(\d+\.?\d*|\.\d+)$/.test(typed)) {
    minutes = Math.round(Number(typed) * 60);
  }

  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    return null;
  }

  return minutes;
}

/**
 * The whole cents a person typed as dollars: "150" and "150.00" are both
 * 15000. It is null for text that is not an amount of zero or more.
 */
export function parseDollars(text: string): number | null {
  const typed = text.trim().replace(/^\$/, "").replace(/,/g, "");

  if (!/^\d+(\.\d{1,2})?$/.test(typed)) {
    return null;
  }

  return Math.round(Number(typed) * 100);
}

/** Whole cents as the dollars a field shows: 15000 is "150", 15050 is "150.50". */
export function dollarsText(cents: number | null): string {
  if (cents === null) {
    return "";
  }

  if (cents % 100 === 0) {
    return String(cents / 100);
  }

  return (cents / 100).toFixed(2);
}

/** A client's name, or the start of its id when the app's clients hook does not name it. */
export function clientName(clients: ClientOption[], clientId: string): string {
  const client = clients.find((each) => each.id === clientId);

  return client ? client.name : clientId.slice(0, 8);
}

/** A person's name, or the start of the id when the app's users hook does not name them. */
export function userName(users: UserOption[], userId: string): string {
  const user = users.find((each) => each.id === userId);

  return user ? user.name : userId.slice(0, 8);
}

/** The initials of a name, two letters at most: "Ada Lovelace" is "AL". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter((word) => word !== "");
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? words[words.length - 1][0] : "";

  return (first + last).toUpperCase();
}

/** What a task status is called on a page. */
export function taskStatusName(status: TaskStatus): string {
  if (status === TaskStatus.Todo) {
    return "Todo";
  }

  if (status === TaskStatus.Doing) {
    return "Doing";
  }

  return "Done";
}

/** What a project status is called on a page. */
export function projectStatusName(status: ProjectStatus): string {
  if (status === ProjectStatus.Active) {
    return "Active";
  }

  if (status === ProjectStatus.OnHold) {
    return "On hold";
  }

  return "Done";
}

/** The Badge variant a task status is drawn with. */
export function taskStatusVariant(status: TaskStatus): "neutral" | "info" | "success" {
  if (status === TaskStatus.Todo) {
    return "neutral";
  }

  if (status === TaskStatus.Doing) {
    return "info";
  }

  return "success";
}

/** The Badge variant a project status is drawn with. */
export function projectStatusVariant(status: ProjectStatus): "success" | "warning" | "neutral" {
  if (status === ProjectStatus.Active) {
    return "success";
  }

  if (status === ProjectStatus.OnHold) {
    return "warning";
  }

  return "neutral";
}

/** Whether a task is late: it has a due day before today and is not done. */
export function isPastDue(task: Task, today: string): boolean {
  return task.dueOn !== null && task.dueOn < today && task.status !== TaskStatus.Done;
}
