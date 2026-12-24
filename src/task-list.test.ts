import { ForbiddenError, NotFoundError, ValidationError, test, assert, equal, throws, db, uuidv7 } from "@elements/app";
import { ListedTask, TaskStatus, WorkTasksAction, localDay } from "./models";
import { loadTaskList } from "./task-list";
import { findTask, listTasks, recordTask, saveTask, setTaskStatus } from "./tasks";
import { TaskList } from "./templates/task-list";
import { ADA, BEN, HARBOR, NORTHWIND, NO_ID, allowOnly, setUp } from "./test-data";

/* Two invented records of an app: a deal and an invoice. */
const DEAL = { kind: "deal", id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" };

const OTHER_DEAL = { kind: "deal", id: "ffffffff-ffff-4fff-8fff-ffffffffffff" };

const INVOICE = { kind: "invoice", id: DEAL.id };

const LINKS = { task: (id: string) => `/x-task/${id}` };

/* A row as the list's form sends it. */
function typed(fields: Partial<ListedTask> = {}): Partial<ListedTask> {
  return {
    id: uuidv7(),
    createdAt: new Date(),
    clientId: HARBOR.id,
    title: "Send the proposal",
    status: TaskStatus.Todo,
    assigneeUserId: ADA.id,
    dueOn: null,
    billable: true,
    completedAt: null,
    ...fields,
  };
}

/* What a stored task holds that a list can change, and the record it is about, read from the table. */
function storedTask(id: string): Record<string, unknown> {
  return db.query<Record<string, unknown>>`
    select
      t.title,
      t.status,
      t.assigneeUserId,
      t.dueOn::text as dueOn,
      t.completedAt,
      t.clientId,
      t.subjectKind,
      t.subjectId,
      t.updatedAt
    from workTasks.tasks t
    where t.id = ${id}
  `.firstOrThrow();
}

function titles(subject: { kind: string; id: string }): string[] {
  return loadTaskList(subject, HARBOR.id).tasks.map((task) => task.title).sort();
}

test("task list", () => {
  test("a task with no subject is about its client alone, as before", () => {
    setUp();

    const plain = recordTask({ clientId: HARBOR.id, title: "Write the proposal" });

    equal([plain.subjectKind, plain.subjectId], [null, null]);
    equal(findTask(plain.id).clientId, HARBOR.id);
    equal(listTasks({ clientId: HARBOR.id }).map((task) => task.id), [plain.id]);
    equal(listTasks({ subject: DEAL }), []);
    equal(titles(DEAL), []);
  });

  test("recordTask stores the record a task is about, keeps it in a change, and null removes it", () => {
    setUp();

    const about = recordTask({ clientId: HARBOR.id, title: "Call back", subject: DEAL });

    equal([about.subjectKind, about.subjectId], [DEAL.kind, DEAL.id]);

    const renamed = recordTask({ id: about.id, clientId: HARBOR.id, title: "Call back today" });

    equal([renamed.subjectKind, renamed.subjectId], [DEAL.kind, DEAL.id]);
    equal(setTaskStatus(about.id, TaskStatus.Done).subjectId, DEAL.id);

    const moved = recordTask({ id: about.id, clientId: HARBOR.id, title: "Call back today", subject: INVOICE });

    equal(moved.subjectKind, "invoice");

    const cleared = recordTask({ id: about.id, clientId: HARBOR.id, title: "Call back today", subject: null });

    equal([cleared.subjectKind, cleared.subjectId], [null, null]);
  });

  test("saveTask takes a subject, and a subject that is no record is refused", () => {
    setUp();

    equal(saveTask({ clientId: HARBOR.id, title: "Quote", subject: DEAL }).subjectId, DEAL.id);

    const bad = [
      { kind: "Deal", id: DEAL.id },
      { kind: "", id: DEAL.id },
      { kind: "deal", id: "seven" },
    ];

    for (const subject of bad) {
      assert(
        throws(() => recordTask({ clientId: HARBOR.id, title: "Quote", subject })) instanceof ValidationError,
        `${subject.kind} ${subject.id} is refused`,
      );
    }
  });

  test("listTasks with a subject keeps the tasks about that record, of any client", () => {
    setUp();

    const one = recordTask({ clientId: HARBOR.id, title: "One", subject: DEAL });
    const two = recordTask({ clientId: NORTHWIND.id, title: "Two", subject: DEAL });

    recordTask({ clientId: HARBOR.id, title: "Other deal", subject: OTHER_DEAL });
    recordTask({ clientId: HARBOR.id, title: "Same id, other kind", subject: INVOICE });
    recordTask({ clientId: HARBOR.id, title: "No record" });

    equal(listTasks({ subject: DEAL }).map((task) => task.id).sort(), [one.id, two.id].sort());
    equal(listTasks({ subject: DEAL, clientId: NORTHWIND.id }).map((task) => task.id), [two.id]);
    equal(listTasks({ clientId: HARBOR.id }).length, 4);
  });

  test("loadTaskList gives the open tasks about a record and the ones finished lately", () => {
    setUp();

    recordTask({ clientId: HARBOR.id, title: "Open", subject: DEAL, dueOn: "2026-01-05" });
    recordTask({ clientId: HARBOR.id, title: "Done now", subject: DEAL, status: TaskStatus.Done });
    recordTask({ clientId: HARBOR.id, title: "Elsewhere", subject: OTHER_DEAL });

    const old = recordTask({ clientId: HARBOR.id, title: "Done long ago", subject: DEAL, status: TaskStatus.Done });

    db.query`
      update workTasks.tasks
      set completedAt = now() - interval '31 days'
      where id = ${old.id}
    `;

    const data = loadTaskList(DEAL, HARBOR.id);

    equal(data.tasks.map((task) => task.title).sort(), ["Done now", "Open"]);
    equal(data.subject, DEAL);
    equal(data.clientId, HARBOR.id);
    equal([data.billable, data.canManage, data.currentUserId], [true, true, ADA.id]);
    equal(data.today, localDay(new Date()));
    equal(data.users.map((user) => user.id), [ADA.id, BEN.id]);
    equal(data.tasks.find((task) => task.title === "Open")?.dueOn, "2026-01-05");
    equal(loadTaskList(DEAL, HARBOR.id, { billing: false }).billable, false);
  });

  test("loadTaskList refuses a subject that is no record and a client that is no id", () => {
    setUp();

    assert(throws(() => loadTaskList({ kind: "Deal", id: DEAL.id }, HARBOR.id)) instanceof ValidationError, "the kind");
    assert(throws(() => loadTaskList({ kind: "deal", id: "x" }, HARBOR.id)) instanceof ValidationError, "the id");
    assert(throws(() => loadTaskList(DEAL, "harbor")) instanceof ValidationError, "the client");
  });

  test("a task added through the list is about the record, under the list's client, with its due day", () => {
    setUp();

    const data = loadTaskList(DEAL, HARBOR.id, { billing: false });
    const sent = typed({ dueOn: "2026-12-30", billable: data.billable });

    data.tasks.insert(sent);

    const stored = findTask(sent.id ?? "");

    equal(stored.title, "Send the proposal");
    equal([stored.subjectKind, stored.subjectId, stored.clientId], [DEAL.kind, DEAL.id, HARBOR.id]);
    equal([stored.dueOn, stored.assigneeUserId, stored.billable], ["2026-12-30", ADA.id, false]);
    equal([stored.status, stored.projectId, stored.rateCents], [TaskStatus.Todo, null, null]);
    equal(titles(DEAL), ["Send the proposal"]);
    equal(titles(OTHER_DEAL), []);
  });

  test("the list refuses a task with no title, a day that is no day, and a client the app does not offer", () => {
    setUp();

    const data = loadTaskList(DEAL, HARBOR.id);

    assert(throws(() => data.tasks.insert(typed({ title: "  " }))) instanceof ValidationError, "no title");
    assert(throws(() => data.tasks.insert(typed({ dueOn: "Friday" }))) instanceof ValidationError, "no day");

    // A list loaded for a client the app does not offer adds nothing.
    const unknown = loadTaskList(DEAL, NO_ID);

    assert(throws(() => unknown.tasks.insert(typed({ clientId: NO_ID }))) instanceof ValidationError, "no such client");
    equal(titles(DEAL), []);
    equal(unknown.tasks.length, 0);
  });

  test("completing a task through the list sets it done, and unchecking opens it again", () => {
    setUp();

    const task = recordTask({ clientId: HARBOR.id, title: "Call back", subject: DEAL, assigneeUserId: BEN.id });
    const data = loadTaskList(DEAL, HARBOR.id);
    const row = data.tasks.get(task.id) as ListedTask;

    data.tasks.update({ ...row, status: TaskStatus.Done });

    const done = findTask(task.id);

    equal(done.status, TaskStatus.Done);
    assert(done.completedAt !== null, "a done task has the instant it was finished");
    equal([done.assigneeUserId, done.subjectId, done.clientId], [BEN.id, DEAL.id, HARBOR.id]);

    data.tasks.update({ ...row, status: TaskStatus.Todo, dueOn: "2026-12-31" });

    const open = findTask(task.id);

    equal([open.status, open.completedAt, open.dueOn], [TaskStatus.Todo, null, "2026-12-31"]);
  });

  test("a change through the list never moves a task to another client", () => {
    setUp();

    const task = recordTask({ clientId: HARBOR.id, title: "Call back", subject: DEAL });
    const data = loadTaskList(DEAL, HARBOR.id);
    const row = data.tasks.get(task.id) as ListedTask;

    assert(throws(() => data.tasks.update({ ...row, clientId: NORTHWIND.id, title: "Moved" })) instanceof Error, "another client");
    equal([findTask(task.id).clientId, findTask(task.id).title], [HARBOR.id, "Call back"]);

    data.tasks.update({ ...row, title: "Call back soon" });

    equal([findTask(task.id).clientId, findTask(task.id).title], [HARBOR.id, "Call back soon"]);
  });

  test("a list for one record and one client adds no task under another client or about another record", () => {
    setUp();

    const data = loadTaskList(DEAL, HARBOR.id);
    const counted = () => db.query<{ count: number }>`
      select count(*)::int as count
      from workTasks.tasks
    `.firstOrThrow().count;
    const before = counted();

    const otherClient = throws(() => data.tasks.insert(typed({ clientId: NORTHWIND.id })));
    const otherRecord = throws(() => data.tasks.insert(typed({ subjectKind: OTHER_DEAL.kind, subjectId: OTHER_DEAL.id })));

    assert(otherClient instanceof Error, "a row that names another client");
    assert(otherRecord instanceof Error, "a row that names another record");
    equal(counted(), before);
    equal(listTasks({ clientId: NORTHWIND.id }), []);
    equal(listTasks({ subject: OTHER_DEAL }), []);

    // A row that names neither is filed under the list's client, about the list's record.
    const sent = typed();

    delete sent.clientId;
    data.tasks.insert(sent);

    const stored = findTask(sent.id ?? "");

    equal([stored.clientId, stored.subjectKind, stored.subjectId], [HARBOR.id, DEAL.kind, DEAL.id]);
  });

  test("a list holds the tasks filed under its client, and changes no task of the record under another client", () => {
    setUp();

    recordTask({ clientId: HARBOR.id, title: "Harbor's", subject: DEAL });

    const other = recordTask({ clientId: NORTHWIND.id, title: "Northwind's", subject: DEAL });
    const row = loadTaskList(DEAL, NORTHWIND.id).tasks.get(other.id) as ListedTask;
    const before = storedTask(other.id);
    const data = loadTaskList(DEAL, HARBOR.id);

    equal(data.tasks.map((task) => task.title), ["Harbor's"]);
    assert(throws(() => data.tasks.update({ ...row, clientId: HARBOR.id, status: TaskStatus.Done })) instanceof NotFoundError, "complete");
    equal(storedTask(other.id), before);
  });

  test("the list deletes no task, and a view writes only to its own record", () => {
    setUp();

    const task = recordTask({ clientId: HARBOR.id, title: "Call back", subject: DEAL });
    const elsewhere = recordTask({ clientId: HARBOR.id, title: "Elsewhere", subject: OTHER_DEAL });
    const data = loadTaskList(DEAL, HARBOR.id);
    const row = data.tasks.get(task.id) as ListedTask;

    assert(throws(() => data.tasks.delete(row)) instanceof ForbiddenError, "delete");
    equal(findTask(task.id).title, "Call back");

    const forged = { ...row, id: elsewhere.id, title: "Taken over" };

    assert(throws(() => data.tasks.update(forged)) instanceof NotFoundError, "a task of another record");
    equal(findTask(elsewhere.id).title, "Elsewhere");

    const other = typed({ subjectKind: OTHER_DEAL.kind, subjectId: OTHER_DEAL.id });

    assert(throws(() => data.tasks.insert(other)) instanceof Error, "a row that names another record");
    equal(titles(OTHER_DEAL), ["Elsewhere"]);
  });

  test("a task about another record cannot be completed, renamed or deleted through a record's list", () => {
    setUp();

    const elsewhere = recordTask({ clientId: HARBOR.id, title: "Elsewhere", subject: OTHER_DEAL });
    const row = loadTaskList(OTHER_DEAL, HARBOR.id).tasks.get(elsewhere.id) as ListedTask;
    const before = storedTask(elsewhere.id);
    const data = loadTaskList(DEAL, HARBOR.id);

    // The other record's task, sent as a row of this list's record.
    const forged = { ...row, subjectKind: DEAL.kind, subjectId: DEAL.id };

    assert(throws(() => data.tasks.update({ ...forged, status: TaskStatus.Done })) instanceof NotFoundError, "complete");
    assert(throws(() => data.tasks.update({ ...forged, title: "Taken over" })) instanceof NotFoundError, "rename");
    assert(throws(() => data.tasks.update({ ...forged, dueOn: "2026-12-31", assigneeUserId: BEN.id })) instanceof NotFoundError, "due day");
    assert(throws(() => data.tasks.delete(forged)) instanceof ForbiddenError, "delete");
    equal(storedTask(elsewhere.id), before);
    equal([before.title, before.status, before.subjectId], ["Elsewhere", TaskStatus.Todo, OTHER_DEAL.id]);
    equal(titles(DEAL), []);
  });

  test("a row added through a list with the id of another record's task writes nothing over that task", () => {
    setUp();

    const elsewhere = recordTask({ clientId: HARBOR.id, title: "Elsewhere", subject: OTHER_DEAL });
    const before = storedTask(elsewhere.id);
    const data = loadTaskList(DEAL, HARBOR.id);

    assert(throws(() => data.tasks.insert(typed({ id: elsewhere.id, title: "Taken over" }))) instanceof Error, "add");
    equal(storedTask(elsewhere.id), before);
    equal(titles(DEAL), []);
    equal(titles(OTHER_DEAL), ["Elsewhere"]);
  });

  test("loadTaskList needs Read, and a write through the list needs ManageTasks", () => {
    setUp();

    const task = recordTask({ clientId: HARBOR.id, title: "Call back", subject: DEAL });

    allowOnly([WorkTasksAction.ManageTasks]);

    assert(throws(() => loadTaskList(DEAL, HARBOR.id)) instanceof ForbiddenError, "no Read");

    allowOnly([WorkTasksAction.Read]);

    const data = loadTaskList(DEAL, HARBOR.id);
    const row = data.tasks.get(task.id) as ListedTask;

    equal(data.canManage, false);
    assert(throws(() => data.tasks.insert(typed())) instanceof ForbiddenError, "add");
    assert(throws(() => data.tasks.update({ ...row, status: TaskStatus.Done })) instanceof ForbiddenError, "complete");
    equal(findTask(task.id).status, TaskStatus.Todo);
    equal(titles(DEAL), ["Call back"]);

    setUp({ authorize: undefined });

    assert(throws(() => loadTaskList(DEAL, HARBOR.id)) instanceof ForbiddenError, "no hook");
  });

  test("the template draws each task with its box, its due day and a line that adds one", () => {
    setUp();

    const late = recordTask({ clientId: HARBOR.id, title: "Call back", subject: DEAL, dueOn: "2026-01-05", assigneeUserId: BEN.id });

    recordTask({ clientId: HARBOR.id, title: "Sent the quote", subject: DEAL, status: TaskStatus.Done, assigneeUserId: ADA.id });

    const page = new TaskList({ data: loadTaskList(DEAL, HARBOR.id), links: LINKS }).toHtml();
    const hrefs = [...page.matchAll(/href=['"]([^'"]*)['"]/g)].map((match) => match[1]);

    assert(page.includes("Call back") && page.includes("Sent the quote"), "both tasks are listed");
    assert(page.indexOf("Call back") < page.indexOf("Sent the quote"), "the open task comes first");
    assert(page.includes("Past due Mon, Jan 5 · Ben Ortiz"), "a late task of another person says so");
    assert(!page.includes("Ada Park"), "the reader's own task does not name them");
    assert(page.includes("Add a task"), "the add line is shown");
    assert(hrefs.includes(`/x-task/${late.id}`), "a title links to the task's page");
    assert(hrefs.every((href) => href.startsWith("/x-task/")), "every link comes from links");

    allowOnly([WorkTasksAction.Read]);

    const read = new TaskList({ data: loadTaskList(DEAL, HARBOR.id), links: LINKS }).toHtml();

    assert(!read.includes("Add a task"), "without ManageTasks the list has no add line");

    const empty = new TaskList({ data: loadTaskList(OTHER_DEAL, HARBOR.id), links: LINKS }).toHtml();

    assert(empty.includes("No tasks yet."), "an empty list says so");
  });
});
