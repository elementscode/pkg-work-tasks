# @elements/work-tasks

The work of a service business for an Elements app: tasks for a client,
projects that group a client's tasks, and the time logged on tasks. Billable
time that no invoice has billed is called unbilled, and the package gives it
to the app as invoice lines. Money is stored as an integer number of cents, and a rate is
cents per hour.

A client is a row of another package. This package stores the client's id
and reads the client's name and default hourly rate from the app's `clients`
hook.

## Integration

The examples are copied from the scaffold `apps/services`, which also
installs `@elements/auth`, `@elements/work-clients` and
`@elements/accounting-invoices`. The hooks below read all three.

### Install

```bash Terminal
elements install @elements/work-tasks
```

### Config Keys

The package reads one section of the app's `config.jsoc`. Every key has a
default and works in development and in production as written here. No key
holds a secret.

```jsoc config.jsoc
workTasks: {
  path: "/b/work",
  clientPath: "/b/clients",
  currency: "USD",
  weekTargetMinutes: 2400,
},
```

`path` is the path the six pages are routed under. `clientPath` is the path
of the app's client pages, and a client's name links to
`<clientPath>/<clientId>`. `currency` is the ISO 4217 code the pages format
money in. `weekTargetMinutes` is the minutes a person is expected to bill in
a week.

### Setup

The call goes in `setup/packages.ts`, which the web server, the job worker
and tests all run. `staffOptions` and `clientNames` are functions of the same
file, and "Hooks" below has both.

```ts setup/packages.ts
import config from "#config";
import * as auth from "@elements/auth";
import * as workTasks from "@elements/work-tasks";
import { authorizeWorkTasks } from "#app/shared/guard";
import { createInvoiceFromUnbilled, invoicePath } from "#app/shared/work/invoicing";

workTasks.configure(config.workTasks, {
  authorize: authorizeWorkTasks,
  currentUserId: () => auth.currentUser()?.id ?? null,
  clients: clientNames,
  users: staffOptions,
  createInvoice: (clientId, lines) => invoicePath(createInvoiceFromUnbilled(clientId, lines).id),
});
```

### Routes

The package has six pages. Each is a page of the app, which holds `<html>`
and the app's layout. This is the tasks page of `apps/services`. `shellFor`,
`Shell`, `SiteLayout` and the favicon are files of that scaffold. The other five
are written the same way, with the folder, tag and data type from the table
under "Pages".

```ts app/pages/work/tasks/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/work-tasks/pages/tasks";
import { shellFor } from "#app/shared/shell";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({
    shell: shellFor(req),
    data: load(req, res),
  });
}
```

```ehtml app/pages/work/tasks/template.ehtml
import "./style.css";
import favicon from "#app/shared/assets/favicons/favicon.svg";
import type { TasksData } from "@elements/work-tasks/pages/tasks";
import { Tasks } from "@elements/work-tasks/pages/tasks/template";
import { Shell } from "#app/shared/site";
import { SiteLayout } from "#app/shared/templates/site-layout";

<html lang="en" class="page-work-tasks" (
  shell: Shell = { sidebarOpen: true, userName: "" },
  data: TasksData,
)>
  <head>
    <title>{data.title}</title>
    <meta name="description" content="The firm's tasks by status.">
    <link rel="icon" type="image/svg+xml" href={favicon} />
  </head>
  <body>
    <SiteLayout {shell} active="tasks">
      <Tasks {data} />
    </SiteLayout>
  </body>
</html>
```

The routes go in `index.ts`, each under the `path` key:

```ts index.ts
import tasks from "#app/pages/work/tasks";
import task from "#app/pages/work/task";
import projects from "#app/pages/work/projects";
import project from "#app/pages/work/project";
import time from "#app/pages/work/time";
import unbilled from "#app/pages/work/unbilled";

app.route("/b/work/tasks", tasks);
app.route("/b/work/tasks/:id", task);
app.route("/b/work/projects", projects);
app.route("/b/work/projects/:id", project);
app.route("/b/work/time", time);
app.route("/b/work/unbilled", unbilled);
```

### Menu

The menu entries, in the form of the menu list in
`app/shared/templates/site-layout/index.ehtml`. The page of one task and the
page of one project have no menu entry.

```ts app/shared/templates/site-layout/index.ehtml
{ page: "tasks", label: "Tasks", href: "/b/work/tasks", icon: "list-checks", audience: "staff" },
{ page: "projects", label: "Projects", href: "/b/work/projects", icon: "folder", audience: "staff" },
{ page: "time", label: "Time", href: "/b/work/time", icon: "clock", audience: "staff" },
{ page: "unbilled", label: "Unbilled", href: "/b/work/unbilled", icon: "inbox", audience: "finance" },
```

### Hooks

`authorize` decides who may take each action. The package allows an action
only when the hook returns `true`. The app keeps one list of roles for each
action and checks it with `requireRoles` of `@elements/auth`, which throws
when nobody is signed in or a role is missing. `STAFF` is `["staff"]` and
`FINANCE` is `["staff", "finance"]`.

```ts app/shared/guard.ts
import * as auth from "@elements/auth";
import { WorkTasksAction } from "@elements/work-tasks/models";
import { FINANCE, STAFF } from "./access";

const WORK_TASKS: Record<WorkTasksAction, string[]> = {
  [WorkTasksAction.Read]: STAFF,
  [WorkTasksAction.ManageTasks]: STAFF,
  [WorkTasksAction.LogTime]: STAFF,
  [WorkTasksAction.ManageProjects]: FINANCE,
  [WorkTasksAction.ManageTime]: FINANCE,
  [WorkTasksAction.Bill]: FINANCE,
};

/** @server */
export function authorizeWorkTasks(action: WorkTasksAction): boolean {
  auth.requireRoles(WORK_TASKS[action]);

  return true;
}
```

`currentUserId` returns the id of the signed-in person, which the app reads
from `@elements/auth` in the `configure` call above.

`users` returns the people a task can be assigned to. The app returns every
user of `@elements/auth` with the staff role:

```ts setup/packages.ts
function staffOptions(): { id: string; name: string }[] {
  return auth
    .listUsers()
    .filter((user) => user.roles.includes("staff"))
    .map((user) => ({ id: user.id, name: user.name || user.email }));
}
```

`clients` returns every client with its name and default hourly rate. The app
reads them from `@elements/work-clients`:

```ts setup/packages.ts
import * as workClients from "@elements/work-clients";

function clientNames(): { id: string; name: string; defaultRateCents: number }[] {
  return workClients.listClients().map((client) => {
    return { id: client.id, name: client.name, defaultRateCents: client.defaultRateCents };
  });
}
```

`createInvoice` is called by the Create invoice button of the unbilled page
with a client's unbilled time as lines. The app makes a draft invoice with
`@elements/accounting-invoices`, marks each time entry with the invoice line
that bills it, and returns the address of the invoice. `billToOf`,
`invoiceLineFor`, `dayAfter` and `today` are functions of the same file of
`apps/services`.

```ts app/shared/work/invoicing.ts
import config from "#config";
import * as accountingInvoices from "@elements/accounting-invoices";
import type { InvoiceWithLines } from "@elements/accounting-invoices/models";
import * as workClients from "@elements/work-clients";
import * as workTasks from "@elements/work-tasks";
import type { UnbilledLine } from "@elements/work-tasks/models";

/** @server */
export function createInvoiceFromUnbilled(clientId: string, lines: UnbilledLine[], madeOn: string = today()): InvoiceWithLines {
  const client = workClients.findClient(clientId);

  const invoice = accountingInvoices.createInvoice({
    clientId,
    billTo: billToOf(client),
    lines: lines.map(invoiceLineFor),
    dueOn: dayAfter(madeOn, client.paymentTermsDays),
  });

  for (let index = 0; index < lines.length; index += 1) {
    workTasks.markBilled(lines[index].entryIds, invoice.lines[index].id);
  }

  return invoice;
}

/** The page of an invoice in the business application. */
export function invoicePath(invoiceId: string): string {
  return `${config.accountingInvoices.path}/${invoiceId}`;
}
```

When an invoice is voided or a line is removed from a draft, the app calls
`releaseBilled` from the hooks of `@elements/accounting-invoices`, and the
time is unbilled again. In `apps/services` the `onVoided` hook also reverses
the invoice's journal entry, which the README of
`@elements/accounting-invoices` shows.

```ts setup/packages.ts
onVoided: (invoice) => {
  workTasks.releaseBilled(invoice.lines.map((line) => line.id));
},

onLineRemoved: (line) => {
  workTasks.releaseBilled([line.id]);
},
```

## Tables

The tables are in the `workTasks` Postgres schema. The build applies the one
migration in `src/migrations/` when the app installs the package. Every
table has `id`, `createdAt` and `updatedAt`.

| Table | Columns |
|---|---|
| `workTasks.projects` | `clientId` (a `workClients.clients.id`, no foreign key), `name` (not blank, unique per client without regard to case), `status` (`workTasks.projectStatus`, default `active`), `budgetCents` (null or above zero), `rateCents` (null or zero and above), `startsOn`, `endsOn` (not before `startsOn`). `(id, clientId)` is unique so a task can reference the pair. |
| `workTasks.tasks` | `clientId` (a `workClients.clients.id`, no foreign key), `projectId` (null, or with `clientId` a foreign key to a project's `(id, clientId)`), `title` (not blank), `notes`, `status` (`workTasks.taskStatus`, default `todo`), `assigneeUserId` (an `auth.users.id`, no foreign key), `dueOn`, `billable` (default true), `rateCents` (null or zero and above), `completedAt` (set exactly while `status` is `done`). |
| `workTasks.timeEntries` | `taskId` (foreign key to a task), `userId` (an `auth.users.id`, no foreign key), `workedOn`, `minutes` (1 to 1440), `note`, `billable`, `rateCents` (zero and above), `invoiceLineId` (an `accountingInvoices.lines.id`, no foreign key, null until billed, and only on a billable entry). |

| Postgres type | TypeScript `enum` | Values |
|---|---|---|
| `workTasks.projectStatus` | `ProjectStatus` | `active`, `onHold`, `done` |
| `workTasks.taskStatus` | `TaskStatus` | `todo`, `doing`, `done` |

The database holds these rules, and each function checks the same rule first
and throws a `ValidationError` a person can read:

- A task's project is a project of the task's client. The foreign key is on
  `(projectId, clientId)` with a simple match, so a task with a null
  `projectId` is not checked against any project.
- A project with tasks cannot be deleted, and a task with time cannot be
  deleted.
- A trigger refuses to delete a time entry that has an `invoiceLineId`, to
  change its `minutes`, `rateCents`, `billable`, `workedOn`, `taskId` or
  `userId`, and to change its `invoiceLineId` to another invoice line.
  Setting `invoiceLineId` back to null is allowed, for a voided invoice.
- A trigger refuses to change the `clientId` of a task that has a billed time
  entry.

An entry's `rateCents` is the rate when the entry was written: the task's
`rateCents`, else the project's, else the client's `defaultRateCents` from
the `clients` hook, else 0. A rate that changes later does not change an
entry that exists.

No amount is stored. The amount of an entry is
`round(minutes * rateCents / 60.0)`. Every query computes it with the one SQL
expression in `src/columns.ts`, and `entryCents(minutes, rateCents)` is the
same arithmetic in TypeScript. The amount of an invoice line, a client or a
project is the sum of the amounts of its entries.

## Configuration

Call `configure` in the app's `setup/packages.ts`.

```ts
configure(opts?: WorkTasksOptions, hooks?: WorkTasksHooks): void
```

| Option | Type | Default | What it sets |
|---|---|---|---|
| `path` | `string` | `"/work"` | The path the app routes the pages under. Every link to a page of this package starts with it. |
| `clientPath` | `string` | `"/clients"` | The path of the app's client pages. A client's name links to `${clientPath}/${clientId}`. |
| `currency` | `string` | `"USD"` | The ISO 4217 code the pages format money in. |
| `weekTargetMinutes` | `number` | `2400` | The minutes a person is expected to bill in a week. The time page shows utilization against it. |

| Hook | Type | What the app supplies |
|---|---|---|
| `authorize` | `(action: WorkTasksAction) => boolean \| Promise<boolean>` | Must return `true` to allow the action for the current session. For any other answer (`false`, nothing, or no hook) every page and every `@rpc` function throws `ForbiddenError`. The hook may also throw to refuse, such as an `AuthError` that sends a signed-out person to sign in, and the package throws that error on unchanged. A page shows rates, budgets and amounts only when the hook returns `true` for `Bill`. |
| `currentUserId` | `() => string \| null \| Promise<string \| null>` | The id of the person who is signed in. `logTime` logs time for that person, and the time page shows that person's week. |
| `clients` | `() => ClientOption[] \| Promise<ClientOption[]>` | Every client that can be given work: `{ id, name, defaultRateCents }`. With no hook the pages show the first 8 characters of a client's id and the default rate is 0. |
| `users` | `() => UserOption[] \| Promise<UserOption[]>` | The people a task can be assigned to: `{ id, name }`. |
| `createInvoice` | `(clientId: string, lines: UnbilledLine[]) => string \| Promise<string>` | Creates an invoice from the lines, calls `markBilled` for each line's `entryIds`, and returns the URL of the invoice. With no hook the unbilled page has no Create invoice button. |

A hook may be async, as a function that reads the app's database is. The
package awaits every hook before it uses the result, so an `authorize` hook
that rejects, or that answers anything but `true`, stops the call before
anything is read or written. The `ForbiddenError` the package throws has no
message.

`createInvoiceFor` calls `createInvoice` inside the package's `db.tx()`. A
throw in the hook rolls back the invoice and the billed marks together. Write
the hook's loop with `for ... of`: the build does not await a call made in a
`forEach` callback. `createInvoiceFor` throws when the hook returns with an
entry of its lines still unbilled.

## Permissions

`WorkTasksAction` is the enum the `authorize` hook is given.

| Member | Functions it guards |
|---|---|
| `Read` | The `load` of the tasks, task, projects, project and time pages. |
| `ManageTasks` | `saveTask`, `setTaskStatus`. |
| `ManageProjects` | `saveProject`. |
| `LogTime` | `logTime`, `updateTimeEntry` and `deleteTimeEntry` for the current user's own entry. |
| `ManageTime` | `logTime`, `updateTimeEntry` and `deleteTimeEntry` for another person's entry. |
| `Bill` | The `load` of the unbilled page and `createInvoiceFor`. Setting or changing a `rateCents` or a `budgetCents` in `saveTask`, `saveProject`, `logTime` or `updateTimeEntry`. Seeing rates, budgets and dollar amounts. |

A person without `Bill` gets no money from a page or an `@rpc` function. Each
`load` asks the hook for `Bill` and, when the hook refuses, returns tasks and
projects with a null `rateCents` and `budgetCents`, time entries with a
`rateCents` and `amountCents` of 0, and clients with a `defaultRateCents` of
0. The `@rpc` functions return their rows the same way.

The functions with no `@rpc` build tag call no hook for access, so the app can
call them from a hook, a job, a seed or a page of its own.

## API

Every function is exported from `@elements/work-tasks`. A day is a string
such as `"2026-12-21"`.

Projects:

- `listProjects(filter?: { clientId?: string; status?: ProjectStatus }): ProjectWithTotals[]` lists projects by name, each with `taskCount`, `openTaskCount`, `minutes`, `billableMinutes` and `amountCents`, the amount of its billable time.
- `listProjectsPage(filter, page: number, pageSize: number): Paged<ProjectWithTotals>` returns `{ rows, total }`: one page of the same list, counted from page 1, and how many projects pass the filter.
- `findProject(id: string): ProjectWithTotals` returns one project, or throws `NotFoundError`.
- `saveProject(input: NewProject): Project` (`@rpc`) adds a project, or with an `id` changes it. A field left out of a change keeps its value.
- `recordProject(input: NewProject): Project` is the same write with no access check.

Tasks:

- `listTasks(filter?: { clientId?: string; projectId?: string; assigneeUserId?: string; status?: TaskStatus; dueBy?: string; open?: boolean }): TaskWithTotals[]` lists tasks, each with the `minutes` logged on it and its `projectName`. Open tasks come first by due day, then done tasks, the last finished first.
- `listTasksPage(filter, page: number, pageSize: number): Paged<TaskWithTotals>` returns `{ rows, total }`: one page of the same list and how many tasks pass the filter.
- `findTask(id: string): TaskWithTotals` returns one task, or throws `NotFoundError`.
- `saveTask(input: NewTask): Task` (`@rpc`) adds a task, or with an `id` changes it. A status of `done` sets `completedAt`.
- `setTaskStatus(id: string, status: TaskStatus): Task` (`@rpc`) sets a task's status.
- `recordTask(input: NewTask): Task` is the same write as `saveTask` with no access check.
- `resolveRateCents(taskId: string): number` returns the hourly rate of time logged on the task now.

Time:

- `logTime(input: NewTimeEntry): TimeEntry` (`@rpc`) logs time. With no `userId` the time is the current user's. With no `billable` the entry takes the task's. With no `rateCents` the entry takes `resolveRateCents(taskId)`.
- `recordTime(input: NewTimeEntry & { userId: string }): TimeEntry` is the same write with no access check and no current user.
- `updateTimeEntry(id: string, changes: TimeEntryChanges): TimeEntry` (`@rpc`) changes an unbilled entry. A billed entry is refused with a message that names its invoice line.
- `deleteTimeEntry(id: string): void` (`@rpc`) deletes an unbilled entry.
- `listTimeEntries(filter?: { userId?: string; clientId?: string; projectId?: string; taskId?: string; fromOn?: string; toOn?: string; unbilled?: boolean }): TimeEntryRow[]` lists entries, the latest day first, each with `taskTitle`, `projectId`, `projectName`, `clientId` and `amountCents`.
- `listTimeEntriesPage(filter, page: number, pageSize: number): Paged<TimeEntryRow>` returns `{ rows, total }`: one page of the same list and how many entries pass the filter.

Unbilled time:

- `unbilledByClient(): UnbilledClient[]` returns `{ clientId, minutes, amountCents, entries, oldestOn }` for each client with unbilled time, the oldest first.
- `unbilledLines(clientId: string, throughOn?: string): UnbilledLine[]` returns the client's unbilled time as one line per task and rate, ordered by project then task: `{ taskId, taskTitle, projectId, projectName, rateCents, minutes, amountCents, entryIds, fromOn, toOn }`.
- `unbilledLinesByClient(): Map<string, UnbilledLine[]>` returns every client's lines by the client's id, read in one query.
- `markBilled(entryIds: string[], invoiceLineId: string): number` sets the invoice line on the entries and returns how many. It throws and writes nothing when an entry is missing, not billable or billed already.
- `releaseBilled(invoiceLineIds: string[]): number` sets the entries of the invoice lines back to unbilled and returns how many.
- `createInvoiceFor(clientId: string): string` (`@rpc`) calls the `createInvoice` hook with `unbilledLines(clientId)` and returns the hook's URL. It throws a `ValidationError` when the client has no unbilled time.

Numbers for a dashboard:

- `hoursByWeek(fromOn: string, toOn: string): WeekHours[]` returns `{ weekStartsOn, billableMinutes, nonBillableMinutes }` for every week of the range, a week with no time included. A week starts on Monday.
- `minutesBetween(fromOn: string, toOn: string, userId?: string): { billableMinutes: number; nonBillableMinutes: number }` adds up a period for everybody or one person.
- `unbilledTotals(olderThanOn?: string): { amountCents: number; minutes: number; clients: number }` adds up every client's unbilled time, or only the time worked before a day.

Helpers that also run in the browser, from `@elements/work-tasks/models`:
`entryCents(minutes, rateCents)`, `formatHours(minutes)` (`"7.5 h"`),
`weekStart(day)` (the Monday of the day's week), `addDays`, `daysBetween`,
`isDay`, `localDay`, `formatDay`, `formatDate`, `formatCents`, `parseHours`,
`hoursText`, `parseDollars`, `dollarsText`, `clientName`, `userName`,
`initials`, `taskStatusName`, `projectStatusName`, `taskStatusVariant` and
`projectStatusVariant` (the `Badge` variant of a status), `isPastDue`,
`pageNumber(value)` (the page a query string names, 1 for text that is no
page), `lastPage(total, pageSize)` and `listUrl(path, filters, page)` (the
address of a list with its filters and its page).

## Pages

The package has no router and no `<html>` page. Each page is a folder under
`src/pages` with two files. `index.ts` exports the page's data type and a
default `load(req, res)` function. `template.ehtml` exports one template that
takes the data as its `data` attribute. The app writes a page of its own for
each one it uses.

| Folder | Tag | Data type | Route in the app | Menu label | Icon | What `load` checks and reads |
|---|---|---|---|---|---|---|
| `tasks` | `<Tasks>` | `TasksData` | `/work/tasks` | Tasks | `list-checks` | `Read`. Query `client`, `project` (ids) and `assignee` (an id, or `me`). Query `view=list` and `page` for the table of every task. |
| `task` | `<Task>` | `TaskData` | `/work/tasks/:id` | | | `Read`. `req.params.id`. Query `page`, the page of the task's time. Throws `NotFoundError` for an id that names no task. |
| `projects` | `<Projects>` | `ProjectsData` | `/work/projects` | Projects | `folder` | `Read`. Query `client` (an id), `status` and `page`. |
| `project` | `<Project>` | `ProjectData` | `/work/projects/:id` | | | `Read`. `req.params.id`. Throws `NotFoundError` for an id that names no project. |
| `time` | `<Time>` | `TimeData` | `/work/time` | Time | `clock` | `Read`. Query `week`, any day of the week to show. |
| `unbilled` | `<Unbilled>` | `UnbilledData` | `/work/unbilled` | Unbilled | `inbox` | `Bill`. |

The icon names are `@elements/ui` icon names. The paths are the ones the
links in the pages use: `${path}/tasks`, `${path}/tasks/:id`,
`${path}/projects`, `${path}/projects/:id`, `${path}/time` and
`${path}/unbilled`.

Each page starts with a `PageHeader` from `@elements/ui`, and its `<h1>` is
the `title` that `load` returns. The filters of the tasks and projects pages
are a `ToolbarForm`, so the filters and the page number are in the address.

The lists that grow are read one page at a time. The projects page reads 50
projects, by name. The tasks page with `view=list` reads 50 tasks of every
status. The task page reads 25 of the task's time entries, and the project
page reads the 20 latest. The board has every open task and the 20 done
tasks finished last. The time page has one person's week, and the unbilled
page has every client with unbilled time.

Two smaller templates are exported for an app's own pages:
`@elements/work-tasks/templates/task-board` (`<TaskBoard>`, the three columns
with the quick add) and `@elements/work-tasks/templates/time-list`
(`<TimeList>`, a table of time entries with no card around it. Put it in a
`TableFrame`, which draws the empty state and the pages).
