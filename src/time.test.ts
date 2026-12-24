import { AuthError, ForbiddenError, NotFoundError, ValidationError, test, assert, equal, throws } from "@elements/app";
import { WorkTasksAction } from "./models";
import { recordProject, saveProject } from "./projects";
import { recordTask } from "./tasks";
import { deleteTimeEntry, listTimeEntries, logTime, recordTime, updateTimeEntry } from "./time";
import { markBilled } from "./unbilled";
import { ADA, BEN, HARBOR, LINE_ONE, NORTHWIND, NO_ID, allowOnly, project, setUp, task, time } from "./test-data";

function invalid(call: () => unknown, message: string): void {
  const err = throws(call);

  assert(err instanceof ValidationError, `threw ${err}`);
  equal(err.message, message);
}

function forbidden(call: () => unknown, action: WorkTasksAction): void {
  const err = throws(call);

  assert(err instanceof ForbiddenError, `threw ${err}`);
  equal(err.message, `refused ${WorkTasksAction[action]}`);
}

test("time", () => {
  test("logTime logs the current user's time at the task's rate and billable", () => {
    setUp();

    const proposal = task();
    const entry = logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 90, note: " Draft " });

    equal(entry.userId, ADA.id);
    equal(entry.taskId, proposal.id);
    equal(entry.workedOn, "2026-12-21");
    equal(entry.minutes, 90);
    equal(entry.note, "Draft");
    equal(entry.billable, true);
    equal(entry.rateCents, 15000);
    equal(entry.invoiceLineId, null);
  });

  test("time on a task that is not billable is not billable unless the entry says so", () => {
    setUp();

    const internal = recordTask({ clientId: HARBOR.id, title: "Team meeting", billable: false });

    equal(logTime({ taskId: internal.id, workedOn: "2026-12-21", minutes: 30 }).billable, false);
    equal(logTime({ taskId: internal.id, workedOn: "2026-12-21", minutes: 30, billable: true }).billable, true);
    equal(logTime({ taskId: internal.id, workedOn: "2026-12-21", minutes: 30, note: "" }).note, null);
  });

  test("an entry keeps the rate it was written at when a rate changes later", () => {
    setUp();

    const website = recordProject({ clientId: HARBOR.id, name: "Website", rateCents: 20000 });
    const home = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page" });
    const before = logTime({ taskId: home.id, workedOn: "2026-12-21", minutes: 60 });

    saveProject({ id: website.id, clientId: HARBOR.id, name: "Website", rateCents: 25000 });

    const after = logTime({ taskId: home.id, workedOn: "2026-12-22", minutes: 60 });
    const amounts = listTimeEntries({ taskId: home.id }).map((each) => each.amountCents);

    equal(before.rateCents, 20000);
    equal(after.rateCents, 25000);
    equal(amounts, [25000, 20000]);
    equal(logTime({ taskId: home.id, workedOn: "2026-12-22", minutes: 60, rateCents: 9900 }).rateCents, 9900);
  });

  test("the rate of an async clients hook is the one an entry captures", () => {
    setUp({
      currentUserId: async () => ADA.id,
      clients: async () => [{ ...HARBOR, defaultRateCents: 17700 }],
    });

    const entry = logTime({ taskId: task().id, workedOn: "2026-12-21", minutes: 60 });

    equal(entry.userId, ADA.id);
    equal(entry.rateCents, 17700);
    equal(listTimeEntries()[0].amountCents, 17700);
  });

  test("logTime refuses time that is not a day's worth of minutes on a task", () => {
    setUp();

    const proposal = task();

    invalid(() => logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 0 }), "Time is from 1 minute to 24 hours.");
    invalid(() => logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 1441 }), "Time is from 1 minute to 24 hours.");
    invalid(() => logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 1.5 }), "Time is from 1 minute to 24 hours.");
    invalid(() => logTime({ taskId: proposal.id, workedOn: "yesterday", minutes: 60 }), "The day must be a day such as 2026-12-21.");
    invalid(() => logTime({ taskId: NO_ID, workedOn: "2026-12-21", minutes: 60 }), "No task has that id.");
    invalid(() => logTime({ taskId: "", workedOn: "2026-12-21", minutes: 60 }), "Time is logged on a task.");

    invalid(
      () => logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 60, rateCents: -1 }),
      "A rate must be a whole number of cents, zero or more.",
    );

    equal(listTimeEntries(), []);
  });

  test("only a person who manages the task sets billable, and for anyone else the task's or the stored value stands", () => {
    setUp();

    const internal = recordTask({ clientId: HARBOR.id, title: "Team meeting", billable: false });
    const proposal = task();

    allowOnly([WorkTasksAction.LogTime]);

    equal(logTime({ taskId: internal.id, workedOn: "2026-12-21", minutes: 30, billable: true }).billable, false, "the task's stands");
    equal(logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 30, billable: false }).billable, true);

    const entry = logTime({ taskId: internal.id, workedOn: "2026-12-21", minutes: 30 });
    const changed = updateTimeEntry(entry.id, { minutes: 45, billable: true });

    equal([changed.minutes, changed.billable], [45, false], "the stored value stands and the rest is saved");

    allowOnly([WorkTasksAction.LogTime, WorkTasksAction.ManageTasks]);

    equal(updateTimeEntry(entry.id, { billable: true }).billable, true, "a person who manages the task sets it");
    equal(logTime({ taskId: internal.id, workedOn: "2026-12-21", minutes: 30, billable: true }).billable, true);
  });

  test("with nobody signed in, logTime is refused, for oneself and for a person named", () => {
    setUp({ currentUserId: () => null });

    const proposal = task();

    assert(throws(() => logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 60 })) instanceof AuthError);

    assert(
      throws(() => logTime({ taskId: proposal.id, userId: BEN.id, workedOn: "2026-12-21", minutes: 60 })) instanceof AuthError,
      "a person named in the call signs nobody in",
    );

    equal(listTimeEntries({ taskId: proposal.id }), []);
  });

  test("LogTime is for one's own time and ManageTime is for someone else's", () => {
    allowOnly([WorkTasksAction.LogTime]);

    const proposal = task();
    const bens = recordTime({ taskId: proposal.id, userId: BEN.id, workedOn: "2026-12-21", minutes: 60 });
    const mine = logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 60 });

    equal(logTime({ taskId: proposal.id, userId: ADA.id, workedOn: "2026-12-21", minutes: 15 }).userId, ADA.id);
    equal(updateTimeEntry(mine.id, { minutes: 45 }).minutes, 45);

    forbidden(
      () => logTime({ taskId: proposal.id, userId: BEN.id, workedOn: "2026-12-21", minutes: 60 }),
      WorkTasksAction.ManageTime,
    );

    forbidden(() => updateTimeEntry(bens.id, { minutes: 45 }), WorkTasksAction.ManageTime);
    forbidden(() => deleteTimeEntry(bens.id), WorkTasksAction.ManageTime);
    deleteTimeEntry(mine.id);

    allowOnly([WorkTasksAction.ManageTime]);

    const other = time(proposal.id);

    equal(logTime({ taskId: proposal.id, userId: BEN.id, workedOn: "2026-12-21", minutes: 60 }).userId, BEN.id);
    equal(updateTimeEntry(bens.id, { minutes: 45 }).minutes, 45);
    deleteTimeEntry(bens.id);

    forbidden(() => logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 60 }), WorkTasksAction.LogTime);
    forbidden(() => updateTimeEntry(other.id, { minutes: 45 }), WorkTasksAction.LogTime);
    forbidden(() => deleteTimeEntry(other.id), WorkTasksAction.LogTime);
  });

  test("a rate is set and seen with the Bill action only", () => {
    allowOnly([WorkTasksAction.LogTime]);

    const proposal = task();
    const entry = logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 60 });

    equal(entry.rateCents, 0);
    equal(updateTimeEntry(entry.id, { minutes: 30 }).rateCents, 0);
    equal(listTimeEntries({ taskId: proposal.id })[0].rateCents, 15000);

    forbidden(
      () => logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 60, rateCents: 100 }),
      WorkTasksAction.Bill,
    );

    forbidden(() => updateTimeEntry(entry.id, { rateCents: 100 }), WorkTasksAction.Bill);
  });

  test("recordTime writes time for a person with no hooks at all", () => {
    setUp({ authorize: undefined, currentUserId: undefined });

    const proposal = task();
    const entry = recordTime({ taskId: proposal.id, userId: BEN.id, workedOn: "2026-12-21", minutes: 480, rateCents: 9000 });

    equal(entry.userId, BEN.id);
    equal(entry.minutes, 480);
    equal(entry.rateCents, 9000);
    equal(recordTime({ taskId: proposal.id, userId: BEN.id, workedOn: "2026-12-21", minutes: 5 }).rateCents, 15000);
  });

  test("updateTimeEntry changes what is given and keeps the rest", () => {
    setUp();

    const proposal = task();
    const entry = logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 60, note: "Draft" });
    const changed = updateTimeEntry(entry.id, { minutes: 75, workedOn: "2026-12-22" });

    equal(changed.minutes, 75);
    equal(changed.workedOn, "2026-12-22");
    equal(changed.note, "Draft");
    equal(changed.billable, true);
    equal(changed.rateCents, 15000);
    equal(updateTimeEntry(entry.id, { note: "", billable: false }).note, null);
    equal(updateTimeEntry(entry.id, {}).billable, false);
    invalid(() => updateTimeEntry(entry.id, { minutes: 0 }), "Time is from 1 minute to 24 hours.");
    assert(throws(() => updateTimeEntry(NO_ID, { minutes: 5 })) instanceof NotFoundError, "no entry to change");
  });

  test("an entry moved to another task takes that task's rate", () => {
    setUp();

    const proposal = task();
    const catalog = task("Catalog", NORTHWIND.id);
    const entry = logTime({ taskId: proposal.id, workedOn: "2026-12-21", minutes: 60 });
    const moved = updateTimeEntry(entry.id, { taskId: catalog.id });

    equal(moved.taskId, catalog.id);
    equal(moved.rateCents, 12000);
    equal(updateTimeEntry(entry.id, { taskId: proposal.id, rateCents: 5000 }).rateCents, 5000);
    invalid(() => updateTimeEntry(entry.id, { taskId: NO_ID }), "No task has that id.");
  });

  test("a billed entry cannot be changed or deleted, and the message names the invoice line", () => {
    setUp();

    const entry = time(task().id);

    markBilled([entry.id], LINE_ONE);

    invalid(
      () => updateTimeEntry(entry.id, { minutes: 5 }),
      `This time is billed on invoice line ${LINE_ONE} and cannot be changed.`,
    );

    invalid(
      () => deleteTimeEntry(entry.id),
      `This time is billed on invoice line ${LINE_ONE} and cannot be deleted.`,
    );

    equal(listTimeEntries()[0].minutes, 60);
  });

  test("deleteTimeEntry removes an unbilled entry", () => {
    setUp();

    const entry = time(task().id);

    deleteTimeEntry(entry.id);

    equal(listTimeEntries(), []);
    assert(throws(() => deleteTimeEntry(entry.id)) instanceof NotFoundError, "it is gone");
  });

  test("listTimeEntries gives each entry its task, project, client and amount, the latest day first", () => {
    setUp();

    const website = project();
    const home = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page" });
    const first = time(home.id, 20, "2026-12-21");
    const second = time(home.id, 90, "2026-12-22");
    const rows = listTimeEntries();

    equal(rows.map((each) => each.id), [second.id, first.id]);
    equal(rows[0].taskTitle, "Home page");
    equal(rows[0].projectId, website.id);
    equal(rows[0].projectName, "Website");
    equal(rows[0].clientId, HARBOR.id);
    equal(rows[0].amountCents, 22500);
    equal(rows[1].amountCents, 5000);
  });

  test("listTimeEntries narrows by person, client, project, task, days and unbilled", () => {
    setUp();

    const website = project();
    const home = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page" });
    const catalog = task("Catalog", NORTHWIND.id);
    const adas = time(home.id, 60, "2026-12-21");
    const bens = recordTime({ taskId: home.id, userId: BEN.id, workedOn: "2026-12-22", minutes: 60 });
    const other = time(catalog.id, 60, "2026-12-23");
    const unpaid = recordTime({ taskId: catalog.id, userId: ADA.id, workedOn: "2026-12-24", minutes: 60, billable: false });

    markBilled([adas.id], LINE_ONE);

    const ids = (rows: { id: string }[]) => rows.map((each) => each.id);

    equal(ids(listTimeEntries({ userId: BEN.id })), [bens.id]);
    equal(ids(listTimeEntries({ clientId: NORTHWIND.id })), [unpaid.id, other.id]);
    equal(ids(listTimeEntries({ projectId: website.id })), [bens.id, adas.id]);
    equal(ids(listTimeEntries({ taskId: catalog.id })), [unpaid.id, other.id]);
    equal(ids(listTimeEntries({ fromOn: "2026-12-22", toOn: "2026-12-23" })), [other.id, bens.id]);
    equal(ids(listTimeEntries({ unbilled: true })), [other.id, bens.id]);
    equal(ids(listTimeEntries({ userId: ADA.id, unbilled: true })), [other.id]);
  });
});
