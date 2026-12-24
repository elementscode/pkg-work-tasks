# @elements/work-tasks

The work of a service business: tasks for a client, projects that group a
client's tasks, and the time logged on tasks. Billable time that no invoice
has billed is called unbilled, and the package gives it to the app as invoice
lines. Money is an integer number of cents, and a rate is cents per hour.

A client is a row of another package. This package stores the client's id, a
UUID, and reads the client's name and default hourly rate from the app's
`clients` hook.

## Integration

### Install

```bash Terminal
elements install @elements/work-tasks
```

### Config Keys

No key must be set. The two keys have working defaults and are listed under
Configuration.

### Setup

```ts setup/packages.ts
import * as workTasks from "@elements/work-tasks";

workTasks.configure({}, {
  authorize: () => true,
  currentUserId: () => "3f2b8c1e-6a4d-4e9b-8c7a-5d1e2f3a4b6c",
  clients: () => [
    {
      id: "9a7c5e3b-1d2f-4a6b-8c0d-2e4f6a8b0c1d",
      name: "First Client",
      defaultRateCents: 15000,
    },
  ],
});
```

`authorize` returns `true` to allow an action. `clients` returns the clients
a task can be for, and `currentUserId` returns the person time is logged for.
Each id is a UUID. These three hooks make the pages work in an app with no
users and no clients. Hooks below reads both from `@elements/auth` and
`@elements/work-clients`.

### Routes

These two pages work by themselves: the tasks page and the page of one task.

```ts index.ts
import tasks from "#app/pages/tasks";
import task from "#app/pages/task";

app.route("/tasks", tasks);
app.route("/tasks/:id", task);
```

```ts app/pages/tasks/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/work-tasks/pages/tasks";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/tasks/template.ehtml
import "#app/shared/styles/page.css";
import type { TasksData } from "@elements/work-tasks/pages/tasks";
import { Tasks } from "@elements/work-tasks/pages/tasks/template";

<html lang="en" (data: TasksData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Tasks
      {data}
      links={{
        task: (id) => `/tasks/${id}`,
        project: null,
        client: null,
      }}
    />
  </body>
</html>
```

`app/pages/task/index.ts` is the same `index.ts` with `pages/task` in place
of `pages/tasks` in the import.

```ehtml app/pages/task/template.ehtml
import "#app/shared/styles/page.css";
import type { TaskData } from "@elements/work-tasks/pages/task";
import { Task } from "@elements/work-tasks/pages/task/template";

<html lang="en" (data: TaskData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Task
      {data}
      links={{
        tasks: "/tasks",
        project: null,
        client: null,
      }}
    />
  </body>
</html>
```

The other four pages are written the same way:

- `app.route("/projects", projects)` with `<Projects>`, whose links are
  `project` and `client`, and `app.route("/projects/:id", project)` with
  `<Project>`, whose links are `projects`, `task` and `client`. The path of
  the project page replaces `project: null`.
- `app.route("/time", time)` with `<Time>`, whose one link is `task`.
- `app.route("/unbilled", unbilled)` with `<Unbilled>`, whose links are
  `task`, `project`, `client` and `invoice`.

The path of the app's page of one client replaces `client: null`, and the
path of its page of one invoice replaces `invoice: null`.

### Menu

| Path | Label | Icon |
|---|---|---|
| `/tasks` | Tasks | `list-checks` |

### Hooks

With `@elements/auth` and `@elements/work-clients` installed, the hooks read
the signed-in person, the clients and the people a task can be assigned to:

```ts setup/packages.ts
import * as auth from "@elements/auth";
import * as workClients from "@elements/work-clients";
import * as workTasks from "@elements/work-tasks";

workTasks.configure({}, {
  authorize: () => auth.currentUser() !== undefined,
  currentUserId: () => auth.currentUser()?.id ?? null,
  clients: () => workClients.clientOptions(),
  users: () => auth.listUsers().map((user) => ({ id: user.id, name: user.name || user.email })),
});
```

The package makes no invoice. `createInvoice` connects the unbilled page to
an invoices package, and with no hook that page has no Create invoice
button. Hooks further down has the hook written with
`@elements/accounting-invoices`.

`elements scaffold show services` describes the services scaffold, which uses
this package in `setup/packages.ts` and `app/pages/work/tasks/template.ehtml`.

## Exports

Each function is exported from `@elements/work-tasks`. A day is a string such
as `"2026-12-21"`, and an id is a UUID.

| Function | What it does |
|---|---|
| `listProjects(filter?: { clientId?, status? }): ProjectWithTotals[]` | Projects by name, each with `taskCount`, `openTaskCount`, `minutes`, `billableMinutes` and `amountCents`. |
| `listProjectsPage(filter, page, pageSize): Paged<ProjectWithTotals>` | `{ rows, total }`: one page of the same list, counted from page 1. |
| `findProject(id): ProjectWithTotals` | One project, or a `NotFoundError`. |
| `saveProject(input: NewProject): Project` | `@rpc`. Adds a project, or with an `id` changes it. A `NewProject` is `{ clientId, name: "Website" }` with the optional `id`, `status`, `budgetCents`, `rateCents`, `startsOn` and `endsOn`. |
| `recordProject(input: NewProject): Project` | The same write with no access check. |
| `listTasks(filter?: { clientId?, projectId?, assigneeUserId?, status?, dueBy?, open? }): TaskWithTotals[]` | Tasks, each with its `minutes` and `projectName`. Open tasks first by due day, then done tasks. |
| `listTasksPage(filter, page, pageSize): Paged<TaskWithTotals>` | `{ rows, total }`: one page of the same list. |
| `findTask(id): TaskWithTotals` | One task, or a `NotFoundError`. |
| `saveTask(input: NewTask): Task` | `@rpc`. Adds a task, or with an `id` changes it. A `NewTask` is `{ clientId, title: "Draft the home page" }` with the optional `id`, `projectId`, `notes`, `status`, `assigneeUserId`, `dueOn`, `billable` and `rateCents`. |
| `setTaskStatus(id, status: TaskStatus): Task` | `@rpc`. Sets a task's status. |
| `recordTask(input: NewTask): Task` | The same write as `saveTask` with no access check. |
| `resolveRateCents(taskId): number` | The hourly rate of time logged on the task now. |
| `logTime(input: NewTimeEntry): TimeEntry` | `@rpc`. Logs time, for the current user when `userId` is left out. A `NewTimeEntry` is `{ taskId, workedOn: "2026-12-21", minutes: 90 }` with the optional `userId`, `note`, `billable` and `rateCents`. The minutes are typed in: the package has no running timer. |
| `recordTime(input: NewTimeEntry & { userId: string }): TimeEntry` | The same write with no access check. |
| `updateTimeEntry(id, changes: TimeEntryChanges): TimeEntry` | `@rpc`. Changes an unbilled entry. `TimeEntryChanges` is any of `{ taskId, workedOn, minutes, note, billable, rateCents }`. |
| `deleteTimeEntry(id): void` | `@rpc`. Deletes an unbilled entry. |
| `listTimeEntries(filter?: { userId?, clientId?, projectId?, taskId?, fromOn?, toOn?, unbilled? }): TimeEntryRow[]` | Entries, the latest day first, each with `taskTitle`, `projectId`, `projectName`, `clientId` and `amountCents`. |
| `listTimeEntriesPage(filter, page, pageSize): Paged<TimeEntryRow>` | `{ rows, total }`: one page of the same list. |
| `unbilledByClient(): UnbilledClient[]` | `{ clientId, minutes, amountCents, entries, oldestOn }` for each client with unbilled time, the oldest first. |
| `unbilledLines(clientId, throughOn?): UnbilledLine[]` | The client's unbilled time as one line per task and rate. Hooks has the fields of `UnbilledLine`. |
| `unbilledLinesByClient(): Map<string, UnbilledLine[]>` | Every client's lines by the client's id. |
| `markBilled(entryIds: string[], invoiceLineId): number` | Sets the invoice line on the entries and returns how many. It throws and writes nothing when an entry is missing, not billable or billed already. |
| `releaseBilled(invoiceLineIds: string[]): number` | Sets the entries of the invoice lines back to unbilled, for a voided invoice or a removed line. Only the app calls it. |
| `createInvoiceFor(clientId): string` | `@rpc`. Calls the `createInvoice` hook with `unbilledLines(clientId)` and returns the invoice id. |
| `hoursByWeek(fromOn, toOn): WeekHours[]` | `{ weekStartsOn, billableMinutes, nonBillableMinutes }` for every week of the range. A week starts on Monday. |
| `minutesBetween(fromOn, toOn, userId?): MinutesSplit` | The billable and other minutes of a period, for everybody or one person. |
| `unbilledTotals(olderThanOn?): UnbilledTotals` | `{ amountCents, minutes, clients }` over every client's unbilled time. |

`@elements/work-tasks/models` exports the types, the enums and helpers that
also run in the browser: `entryCents`, `formatHours`, `weekStart`, `addDays`,
`daysBetween`, `isDay`, `localDay`, `formatDay`, `formatDate`, `formatCents`,
`parseHours`, `hoursText`, `parseDollars`, `dollarsText`, `clientName`,
`userName`, `initials`, `taskStatusName`, `projectStatusName`,
`taskStatusVariant`, `projectStatusVariant`, `isPastDue`, `pageNumber`,
`lastPage` and `listQuery`.

`@elements/work-tasks/templates/task-board` exports `<TaskBoard>`, the three
columns with the quick add, which takes a required
`taskHref: (id: string) => string`. `@elements/work-tasks/templates/time-list`
exports `<TimeList>`, a table of time entries for a `TableFrame`, which takes
`taskHref` as an option.

## Hooks

Each hook may return a promise, and the package awaits it.

| Hook | Type | What the app supplies |
|---|---|---|
| `authorize` | `(action: WorkTasksAction) => boolean \| Promise<boolean>` | `true` to allow the action. Any other answer, and no hook, is a `ForbiddenError`. An error the hook throws, such as `AuthError`, is thrown on unchanged. |
| `currentUserId` | `() => string \| null \| Promise<string \| null>` | The id of the person who is signed in. `logTime` logs time for that person, and the time page shows that person's week. |
| `clients` | `() => ClientOption[] \| Promise<ClientOption[]>` | Every client that can be given work: `{ id, name, defaultRateCents }`. With no hook the pages show the first 8 characters of a client's id and the default rate is 0. |
| `users` | `() => UserOption[] \| Promise<UserOption[]>` | The people a task can be assigned to: `{ id, name }`. |
| `createInvoice` | `(clientId: string, lines: UnbilledLine[]) => string \| Promise<string>` | Creates an invoice from the lines, calls `markBilled` for each line's `entryIds`, and returns the id of the invoice. With no hook the unbilled page has no Create invoice button. |

`createInvoice` is given the client's unbilled time as one `UnbilledLine` for
each task and rate:

```ts
interface UnbilledLine {
  taskId: string;
  taskTitle: string;
  projectId: string | null;
  projectName: string | null;
  rateCents: number;    // cents per hour
  minutes: number;
  amountCents: number;
  entryIds: string[];   // the time entries of the line, for markBilled
  fromOn: string;       // the first and last day worked, "2026-12-21"
  toOn: string;
}
```

This hook makes a draft with `@elements/accounting-invoices` and reads the
address from `@elements/work-clients`:

```ts app/work/invoicing.ts
import * as accountingInvoices from "@elements/accounting-invoices";
import * as workClients from "@elements/work-clients";
import * as workTasks from "@elements/work-tasks";
import type { UnbilledLine } from "@elements/work-tasks/models";

/** @server */
export function invoiceUnbilled(clientId: string, lines: UnbilledLine[]): string {
  const client = workClients.findClient(clientId);

  const invoice = accountingInvoices.createInvoice({
    clientId,
    billTo: {
      name: client.name,
      email: client.billingEmail,
      line1: client.addressLine1,
      line2: client.addressLine2,
      city: client.city,
      region: client.region,
      postalCode: client.postalCode,
      country: client.country,
    },
    lines: lines.map((line) => {
      return {
        description: line.taskTitle,
        quantity: line.minutes / 60,
        unitPriceCents: line.rateCents,
        source: "task",
        sourceId: line.taskId,
      };
    }),
  });

  for (let index = 0; index < lines.length; index += 1) {
    workTasks.markBilled(lines[index].entryIds, invoice.lines[index].id);
  }

  return invoice.id;
}
```

The app passes it as `createInvoice: invoiceUnbilled`. `createInvoiceFor`
calls the hook inside the package's `db.tx()`, so a throw in the hook undoes
the billed marks, and it throws when the hook returns with an entry of its
lines still unbilled. The package is not told when an invoice is made void or
loses a line. The app calls `releaseBilled` from the invoices package's
hooks: `onLineRemoved: (line) => { workTasks.releaseBilled([line.id]); }`,
and in `onVoided`, `workTasks.releaseBilled(invoice.lines.map((line) => line.id))`.

## Pages

Each template takes `data`, which the page's `load(req, res)` returns, and
`links`. A links member typed `| null` accepts `null` for a page the app does
not have, and the template then shows the name as text with no link.

| Folder | Tag | Data type | Menu label | Icon | What `load` checks and reads |
|---|---|---|---|---|---|
| `tasks` | `<Tasks>` | `TasksData` | Tasks | `list-checks` | `Read`. Query `client`, `project` (ids) and `assignee` (an id, or `me`). Query `view=list` and `page` for the table of every task. |
| `task` | `<Task>` | `TaskData` | | | `Read`. `req.params.id`. Query `page`, the page of the task's time. Throws `NotFoundError` for an id that names no task. |
| `projects` | `<Projects>` | `ProjectsData` | Projects | `folder` | `Read`. Query `client` (an id), `status` and `page`. |
| `project` | `<Project>` | `ProjectData` | | | `Read`. `req.params.id`. Throws `NotFoundError` for an id that names no project. |
| `time` | `<Time>` | `TimeData` | Time | `clock` | `Read`. Query `week`, any day of the week to show. |
| `unbilled` | `<Unbilled>` | `UnbilledData` | Unbilled | `inbox` | `Bill`. |

Each member of a links type is `(id: string) => string`, except `tasks` and
`projects`, which are a `string`.

| Links type | Required | Accepts `null` |
|---|---|---|
| `TasksLinks` | `task` | `project`, `client` |
| `TaskLinks` | `tasks` | `project`, `client` |
| `ProjectsLinks` | `project` | `client` |
| `ProjectLinks` | `projects`, `task` | `client` |
| `TimeLinks` | `task` | |
| `UnbilledLinks` | `task` | `project`, `client`, `invoice` |

`client` and `invoice` are pages of the app that this package does not have.
With `invoice: null`, the unbilled page stays open after Create invoice and
reads its rows again.

The projects page reads 50 projects a page and the tasks page with
`view=list` reads 50 tasks. The task page reads 25 of the task's time
entries a page, and the project page reads the 20 latest. The board has
every open task and the 20 done tasks finished last.

## Configuration

`configure(opts?: WorkTasksOptions, hooks?: WorkTasksHooks): void`

| Option | Type | Default | What it sets |
|---|---|---|---|
| `currency` | `string` | `"USD"` | The ISO 4217 code the pages format money in. |
| `weekTargetMinutes` | `number` | `2400` | The minutes a person is expected to bill in a week. The time page shows utilization against it. |

The app's section is `workTasks: { currency: "USD", weekTargetMinutes: 2400 }`,
passed as `config.workTasks`.

## Permissions

| `WorkTasksAction` | Functions it guards |
|---|---|
| `Read` | The `load` of the tasks, task, projects, project and time pages. |
| `ManageTasks` | `saveTask`, `setTaskStatus`. |
| `ManageProjects` | `saveProject`. |
| `LogTime` | `logTime`, `updateTimeEntry` and `deleteTimeEntry` for the current user's own entry. |
| `ManageTime` | `logTime`, `updateTimeEntry` and `deleteTimeEntry` for another person's entry. |
| `Bill` | The `load` of the unbilled page and `createInvoiceFor`. Setting a `rateCents` or a `budgetCents`. Seeing rates, budgets and amounts. |

For a person without `Bill`, each `load` and each `@rpc` function returns
tasks and projects with a null `rateCents` and `budgetCents`, time entries
with a `rateCents` and `amountCents` of 0, and clients with a
`defaultRateCents` of 0. A function with no `@rpc` build tag calls no hook.

## Tables

Schema `workTasks`. Every table has `id`, `createdAt` and `updatedAt`.

| Table | Columns |
|---|---|
| `projects` | `clientId` (a client's id, no foreign key), `name` (not blank, unique per client without regard to case), `status` (default `active`), `budgetCents` (null or above zero), `rateCents` (null or zero and above), `startsOn`, `endsOn` (not before `startsOn`). |
| `tasks` | `clientId` (a client's id, no foreign key), `projectId` (null, or a project of the same client), `title` (not blank), `notes`, `status` (default `todo`), `assigneeUserId` (a user's id, no foreign key), `dueOn`, `billable` (default true), `rateCents` (null or zero and above), `completedAt` (set exactly while `status` is `done`). |
| `timeEntries` | `taskId` (foreign key to a task), `userId` (a user's id, no foreign key), `workedOn`, `minutes` (1 to 1440), `note`, `billable`, `rateCents` (zero and above), `invoiceLineId` (an invoice line's id, no foreign key, null until billed, and only on a billable entry). |

The database holds these rules, and each function checks the same rule first
and throws a `ValidationError`:

- A project with tasks cannot be deleted, and a task with time cannot be
  deleted.
- A time entry with an `invoiceLineId` cannot be deleted or changed. Setting
  its `invoiceLineId` to null is allowed, for a voided invoice.
- The `clientId` of a task with a billed time entry cannot change.

An entry's `rateCents` is the rate on the day the entry was written: the
task's `rateCents`, else the project's, else the client's `defaultRateCents`,
else 0. No amount is stored. The amount of an entry is
`round(minutes * rateCents / 60.0)`, and `entryCents(minutes, rateCents)` is
the same arithmetic in TypeScript.

## Enums

| Postgres type | TypeScript enum | Values |
|---|---|---|
| `workTasks.projectStatus` | `ProjectStatus` | `active`, `onHold`, `done` |
| `workTasks.taskStatus` | `TaskStatus` | `todo`, `doing`, `done` |

## Tests

`elements test` runs the package's tests.
