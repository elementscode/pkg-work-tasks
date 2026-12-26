![The task board: Todo, Doing and Done columns of tasks, each with its company, assignee and due date, and a form to add a task.](.github/work-tasks.png)

# @elements/work-tasks

The work of a service business: tasks for a client, projects that group a
client's tasks, and the time logged on tasks. Billable time that waits for
an invoice is called unbilled, and the package gives it to the app as invoice
lines. Money is an integer number of cents, and a rate is cents per hour.

Install [Elements](https://elements.dev), then add this package to your app:

```bash Terminal
elements install @elements/work-tasks
```

Or tell your agent to add `@elements/work-tasks` to your app.

A client is a row of another package: this package stores the client's id.
A task can also name a record of the app that it is about, such as a deal.
The app's `createInvoice` hook makes the invoice from the unbilled lines.

## Integration

### Install

```bash Terminal
elements install @elements/work-tasks
```

### Config Keys

No key has to be set. Configuration lists the two optional keys.

### Setup

```ts setup/packages.ts
import * as auth from "@elements/auth";
import * as workTasks from "@elements/work-tasks";
import { WorkTasksAction } from "@elements/work-tasks/models";

workTasks.configure({}, {
  authorize: (action) => {
    switch (action) {
      case WorkTasksAction.Read:
      case WorkTasksAction.ManageTasks:
      case WorkTasksAction.LogTime:
        auth.requireRoles(["staff"]);

        return true;

      case WorkTasksAction.ManageProjects:
      case WorkTasksAction.ManageTime:
      case WorkTasksAction.Bill:
        auth.requireRoles(["owner"]);

        return true;

      default:
        return false;
    }
  },
  currentUserId: () => auth.currentUser()?.id ?? null,
  clients: () => [
    {
      id: "9a7c5e3b-1d2f-4a6b-8c0d-2e4f6a8b0c1d",
      name: "First Client",
      defaultRateCents: 15000,
    },
  ],
});
```

These three hooks make the pages work, and this call takes the first two
from `@elements/auth`. Every page and function is for a signed-in user: with
nobody signed in the package throws an `AuthError` before it asks
`authorize`. Each id is a UUID.

### Routes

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
import "./style.css";
import type { TasksData } from "@elements/work-tasks/pages/tasks";
import { Tasks } from "@elements/work-tasks/pages/tasks/template";

<html lang="en" (data: TasksData)>
  <head><title>{data.title}</title></head>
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

```css app/pages/tasks/style.css
@import "#app/shared/styles/page.css";
```

Every page has the same three files, with the folder's name in the two import
paths, the tag and the data type: `pages/unbilled`, `<Unbilled>` and
`UnbilledData`.

| Folder | Route | Required `links` | `links` that accept `null` |
|---|---|---|---|
| `tasks` | `/tasks` | `task` | `project`, `client` |
| `task` | `/tasks/:id` | `tasks` | `project`, `client` |
| `projects` | `/projects` | `project` | `client` |
| `project` | `/projects/:id` | `projects`, `task` | `client` |
| `time` | `/time` | `task` | |
| `unbilled` | `/unbilled` | `task` | `project`, `client`, `invoice` |

Each member is `(id: string) => string`, except `tasks` and `projects`,
which are a `string`. `client` and `invoice` are the app's own pages of one
client and one invoice. With `null` the template shows no link.

### Menu

| Path | Label | Icon |
|---|---|---|
| `/tasks` | Tasks | `list-checks` |
| `/projects` | Projects | `folder` |
| `/time` | Time | `clock` |
| `/unbilled` | Unbilled | `inbox` |

### Hooks

With `@elements/auth` and `@elements/work-clients`:

```ts setup/packages.ts
import * as auth from "@elements/auth";
import * as workClients from "@elements/work-clients";
import * as workTasks from "@elements/work-tasks";
import { WorkTasksAction } from "@elements/work-tasks/models";

workTasks.configure({}, {
  authorize: (action, about) => {
    const user = auth.requireRoles(["staff"]);
    const manager = user.roles.includes("manager");

    switch (action) {
      case WorkTasksAction.Read:
        return true;

      case WorkTasksAction.ManageTasks:
      case WorkTasksAction.LogTime:
        // about.change says what a ManageTasks request does: TaskChange.Add, Status or Edit.
        return manager || about.assigneeUserId === user.id;

      case WorkTasksAction.ManageProjects:
      case WorkTasksAction.ManageTime:
      case WorkTasksAction.Bill:
        return manager;

      default:
        return false;
    }
  },
  currentUserId: () => auth.currentUser()?.id ?? null,
  clients: () => workClients.clientOptions(),
  users: () => auth.listUsers().map((user) => ({ id: user.id, name: user.name || user.email })),
});
```

`about` is `{ userId, subject, clientId, assigneeUserId, change }`. `about.userId` is
the signed-in user, always an id. For a task, and for time logged on a task, `about.subject`
is the record the task is about (`{ kind, id }`, or `null`), `about.clientId`
its client and `about.assigneeUserId` its assignee, or `null`. For a change, a
status change and a change through `<TaskList>` they are the stored task's.
For a new task they are the new task's, and `saveTask` asks a second time
with the new record and client when a change moves a task to another one.
For a project and for `createInvoiceFor`, `about.clientId` is the client and
the other two are `null`. For `loadTaskList` they are its `subject` and
`clientId`. For the `load` of `tasks`, `projects`, `project` and `time` they
are the `onlyAssignee` and `onlyClient` the app passed, or `null`, and for
`unbilled` all three are `null`.

```ts app/pages/tasks/index.ts
const user = auth.requireRoles(["staff"]);
const limit = user.roles.includes("manager") ? {} : { onlyAssignee: user.id };

return new html({ data: load(req, res, limit) });
```

With no `createInvoice` hook the unbilled page has no Create invoice button.
Hooks has that hook.
`elements scaffold show services` describes an app with
`@elements/work-tasks`.

## Exports

Each function is exported from `@elements/work-tasks`. A day is a string such
as `"2026-12-21"`, and an id is a UUID.

| Function | What it does | Access |
|---|---|---|
| `listProjects(filter?: { clientId?, status? }): ProjectWithTotals[]` | Projects by name, each with `taskCount`, `openTaskCount`, `minutes`, `billableMinutes` and `amountCents`. | the caller authorizes |
| `listProjectsPage`, `listTasksPage`, `listTimeEntriesPage(filter, page, pageSize)` | `{ rows, total }`: one page of the list of the function without `Page`, counted from page 1. | the caller authorizes |
| `findProject(id): ProjectWithTotals`, `findTask(id): TaskWithTotals` | One project or task, or a `NotFoundError`. | the caller authorizes |
| `saveProject(input: NewProject): Project` | `@rpc`. Adds a project, or with an `id` changes it. A `NewProject` is `{ clientId, name: "Website" }` with the optional `id`, `status`, `budgetCents`, `rateCents`, `startsOn` and `endsOn`. | checks access itself |
| `recordProject(input)`, `recordTask(input)`, `recordTime(input: NewTimeEntry & { userId: string })` | The same writes as `saveProject`, `saveTask` and `logTime`. | the caller authorizes |
| `listTasks(filter?: { clientId?, projectId?, subject?, assigneeUserId?, status?, dueBy?, open? }): TaskWithTotals[]` | Tasks, each with its `minutes` and `projectName`, open tasks first. `subject` keeps the tasks about one record. | the caller authorizes |
| `saveTask(input: NewTask): Task` | `@rpc`. Adds a task, or with an `id` changes it. A `NewTask` is `{ clientId, title: "Draft the home page" }` with the optional `id`, `projectId`, `subject`, `notes`, `status`, `assigneeUserId`, `dueOn`, `billable` and `rateCents`. A `subject` is `{ kind: "deal", id }`: the app chooses the word, and the id is the record's. | checks access itself |
| `loadTaskList(subject, clientId, options?): TaskListData` | What `<TaskList>` draws: a live view of the open tasks about the record that are filed under `clientId`, and the ones finished in the last 30 days. A task added through the list is filed under `clientId`. It calls `authorize` with `Read`. | checks access itself |
| `setTaskStatus(id, status: TaskStatus): Task` | `@rpc`. Sets a task's status. | checks access itself |
| `resolveRateCents(taskId): number` | The hourly rate of time logged on the task now: the task's `rateCents`, else the project's, else the client's `defaultRateCents`, else 0. | the caller authorizes |
| `logTime(input: NewTimeEntry): TimeEntry` | `@rpc`. Logs time, for the current user when `userId` is left out. A `NewTimeEntry` is `{ taskId, workedOn: "2026-12-21", minutes: 90 }` with the optional `userId`, `note`, `billable` and `rateCents`. The package has no timer. | checks access itself |
| `updateTimeEntry(id, changes: TimeEntryChanges): TimeEntry` | `@rpc`. Changes an unbilled entry. `TimeEntryChanges` is any of `{ taskId, workedOn, minutes, note, billable, rateCents }`. | checks access itself |
| `deleteTimeEntry(id): void` | `@rpc`. Deletes an unbilled entry. | checks access itself |
| `listTimeEntries(filter?: { userId?, clientId?, projectId?, taskId?, fromOn?, toOn?, unbilled? }): TimeEntryRow[]` | Entries, the latest day first, each with `taskTitle`, `projectId`, `projectName`, `clientId` and `amountCents`. | the caller authorizes |
| `unbilledByClient(): UnbilledClient[]` | `{ clientId, minutes, amountCents, entries, oldestOn }` for each client with unbilled time, the oldest first. | the caller authorizes |
| `unbilledLines(clientId, throughOn?): UnbilledLine[]` | The client's unbilled time as one line per task and rate. | the caller authorizes |
| `unbilledLinesByClient(): Map<string, UnbilledLine[]>` | Every client's lines by the client's id. | the caller authorizes |
| `markBilled(entryIds: string[], invoiceLineId): number` | Sets the invoice line on the entries and returns how many. It throws and writes nothing when an entry is missing, not billable or billed already. | the caller authorizes |
| `releaseBilled(invoiceLineIds: string[]): number` | Sets the entries of the invoice lines back to unbilled, for a voided invoice or a removed line. | the caller authorizes |
| `createInvoiceFor(clientId): string` | `@rpc`. Calls the `createInvoice` hook with `unbilledLines(clientId)` inside a `db.tx()` and returns the invoice id. It throws when the hook returns with an entry of its lines still unbilled. | checks access itself |
| `hoursByWeek(fromOn, toOn): WeekHours[]` | `{ weekStartsOn, billableMinutes, nonBillableMinutes }` for every week of the range. A week starts on Monday. | the caller authorizes |
| `minutesBetween(fromOn, toOn, userId?): MinutesSplit` | The billable and other minutes of a period, for everybody or one person. | the caller authorizes |
| `unbilledTotals(olderThanOn?): UnbilledTotals` | `{ amountCents, minutes, clients }` over every client's unbilled time. | the caller authorizes |

`@elements/work-tasks/models` exports the types, the enums and functions
that also run in the browser: `entryCents`, `formatHours`, `formatCents`,
`formatDay`, `formatDate`, `parseHours`, `parseDollars`, `weekStart`,
`addDays`, `daysBetween`, `localDay`, `isPastDue`, `taskStatusName` and
`projectStatusName` among them.

| Template | Attributes | What it draws |
|---|---|---|
| `templates/task-board`, `<TaskBoard>` | `taskHref: (id: string) => string`, required | The board of the tasks page. |
| `templates/time-list`, `<TimeList>` | `taskHref`, optional | A table of time entries. |
| `templates/task-list`, `<TaskList>` | `data` from `loadTaskList`, `links={{ task: (id) => string }}` | The tasks about one record, for a card of the record's page: a box that completes each task, its due day, and a line that adds a task with a due day. A task that anyone adds, completes or changes appears in every open list with no reload, also when a hook of another package wrote it with `recordTask`. |

## Hooks

The package awaits each hook.

| Hook | Type | What the app supplies |
|---|---|---|
| `authorize` | `(action: WorkTasksAction, about: WorkTasksRequest) => boolean \| Promise<boolean>` | `true` to allow the action. Any other answer, and no hook, is a `ForbiddenError`. An error the hook throws is thrown on unchanged. It is asked only about a signed-in user. `about` is `{ userId, subject, clientId, assigneeUserId, change }`. `change` is what a `ManageTasks` request does to the task: `TaskChange.Add`, `TaskChange.Status` for a change of its status and nothing else, or `TaskChange.Edit`. It is `null` for every other request. |
| `currentUserId` | `() => string \| null \| Promise<string \| null>` | The signed-in person's id, for `logTime` and the week of the time page. `null` is nobody, and every page and function then throws an `AuthError`. |
| `clients` | `() => ClientOption[] \| Promise<ClientOption[]>` | Every client that can be given work: `{ id, name, defaultRateCents }`. |
| `users` | `() => UserOption[] \| Promise<UserOption[]>` | The people a task can be assigned to: `{ id, name }`. |
| `createInvoice` | `(clientId: string, lines: UnbilledLine[]) => string \| Promise<string>` | Creates an invoice from the lines, calls `markBilled` for each line's `entryIds`, and returns the id of the invoice. A throw undoes the billed marks. |

An `UnbilledLine` has `taskId`, `taskTitle`, `projectId`, `projectName`,
`rateCents`, `minutes`, `amountCents`, `entryIds`, and `fromOn` and `toOn`,
the first and last day worked. This `createInvoice` makes a draft with
`@elements/accounting-invoices`. The app passes it as
`createInvoice: invoiceUnbilled`.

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

The package is not told when an invoice is made void or loses a line. The
app calls `releaseBilled` from the invoices package's hooks:
`onLineRemoved: (line) => { workTasks.releaseBilled([line.id]); }`, and in
`onVoided`, `workTasks.releaseBilled(invoice.lines.map((line) => line.id))`.

## Pages

`tasks` reads the queries `client`, `project`, `assignee` (an id, or `me`)
and `view=list` for the table of every task. `time` reads `week`, any day
of the week to show. `task` and `project` throw `NotFoundError` for an unknown `req.params.id`.

The `load` of `tasks`, `projects`, `project` and `time` also takes
`{ onlyAssignee?, onlyClient? }`, as its third argument, or among the options
of `tasks`. The page then holds one person's tasks or one client's, whatever
its query asks for: with `onlyAssignee` the person's tasks, the projects that
have one, the time logged on them and their totals, and with `onlyClient`
that client's projects, tasks, time and name. `project` throws
`NotFoundError` for a project outside the limit.

The `load` of `tasks` and of `task` takes a third argument,
`{ words?, billing? }`, as does `loadTaskList`. `words` is
`{ area, client, clients }` in lower case, such as
`{ area: "Work", client: "company", clients: "companies" }`, and the pages
then say "Company" where they say "Client". `billing: false` is for an app
that bills no time: the two pages show no hours, no Billable, no hourly rate
and no logged time, and a task added through `<TaskList>` is not billable.
The Project filter, column and field show only when a project exists.

## Configuration

`configure(opts?: WorkTasksOptions, hooks?: WorkTasksHooks): void`. The
app's section is `workTasks: { currency: "USD", weekTargetMinutes: 2400 }`,
passed as `config.workTasks`.

| Option | Default | What it sets |
|---|---|---|
| `currency` | `"USD"` | The ISO 4217 code the pages format money in. |
| `weekTargetMinutes` | `2400` | The minutes a person is expected to bill in a week, for the time page. |

## Permissions

| `WorkTasksAction` | Functions it guards |
|---|---|
| `Read` | The `load` of the tasks, task, projects, project and time pages, and `loadTaskList`. |
| `ManageTasks` | `saveTask`, `setTaskStatus`, and adding or completing a task in `<TaskList>`. Setting `billable` on a time entry: for a person without it a new entry takes its task's `billable` and a changed entry keeps its own. |
| `ManageProjects` | `saveProject`. |
| `LogTime` | `logTime`, `updateTimeEntry` and `deleteTimeEntry` for the current user's own entry. |
| `ManageTime` | `logTime`, `updateTimeEntry` and `deleteTimeEntry` for another person's entry. |
| `Bill` | The `load` of the unbilled page and `createInvoiceFor`. Setting a `rateCents` or a `budgetCents`. Seeing rates, budgets and amounts. |

For a person without `Bill`, each `load` and each `@rpc` function returns a
null `rateCents` and `budgetCents` on tasks and projects, and a `rateCents`,
`amountCents` and `defaultRateCents` of 0.

## Tables

Schema `workTasks`. Every table has `id`, `createdAt` and `updatedAt`. The
id of a client, a user or an invoice line has no foreign key.

| Table | Columns |
|---|---|
| `projects` | `clientId`, `name` (unique per client without regard to case), `status` (default `active`), `budgetCents`, `rateCents`, `startsOn`, `endsOn`. A project with tasks cannot be deleted. |
| `tasks` | `clientId`, `projectId` (null, or a project of the same client), `subjectKind` and `subjectId` (the record the task is about, both null or both set), `title`, `notes`, `status` (default `todo`), `assigneeUserId`, `dueOn`, `billable` (default true), `rateCents`, `completedAt` (set while `status` is `done`). A task with time cannot be deleted, and the `clientId` of a task with a billed time entry cannot change. |
| `timeEntries` | `taskId`, `userId`, `workedOn`, `minutes` (1 to 1440), `note`, `billable`, `rateCents` (the rate on the day the entry was written), `invoiceLineId` (null until billed). An entry with an `invoiceLineId` cannot be deleted or changed, except to set `invoiceLineId` to null. |

Each function checks these rules first and throws a `ValidationError`. No
amount is stored. The amount of an entry is
`round(minutes * rateCents / 60.0)`, and `entryCents(minutes, rateCents)` is
the same arithmetic in TypeScript.

## Values

| Column | TypeScript enum | Values |
|---|---|---|
| `projects.status` | `ProjectStatus` | `active`, `onHold`, `done` |
| `tasks.status` | `TaskStatus` | `todo`, `doing`, `done` |

## Tests

`elements test` runs the package's tests.
