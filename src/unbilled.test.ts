import { ValidationError, test, assert, equal, throws, db } from "@elements/app";
import { UnbilledLine, entryCents } from "./models";
import { recordProject } from "./projects";
import { recordTask } from "./tasks";
import { listTimeEntries, recordTime } from "./time";
import {
  createInvoiceFor,
  hoursByWeek,
  markBilled,
  minutesBetween,
  releaseBilled,
  unbilledByClient,
  unbilledLines,
  unbilledLinesByClient,
  unbilledTotals,
} from "./unbilled";
import { ADA, BEN, HARBOR, LINE_ONE, LINE_TWO, NORTHWIND, NO_ID, setUp, task, time } from "./test-data";

function invalid(call: () => unknown, message: string): void {
  const err = throws(call);

  assert(err instanceof ValidationError, `threw ${err}`);
  equal(err.message, message);
}

/* Harbor has a project with two tasks and a task with no project. Northwind
   has one task. Some of the time is not billable. */
function work() {
  const website = recordProject({ clientId: HARBOR.id, name: "Website", rateCents: 20000 });
  const home = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page" });
  const about = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "About page" });
  const proposal = task("Write the proposal");
  const catalog = task("Catalog", NORTHWIND.id);

  return {
    website,
    home,
    about,
    proposal,
    catalog,
    homeOne: time(home.id, 20, "2026-11-20"),
    homeTwo: time(home.id, 40, "2026-12-21"),
    homeRush: recordTime({ taskId: home.id, userId: BEN.id, workedOn: "2026-12-22", minutes: 60, rateCents: 30000 }),
    aboutOne: time(about.id, 90, "2026-12-22"),
    proposalOne: time(proposal.id, 30, "2026-12-23"),
    proposalFree: recordTime({ taskId: proposal.id, userId: ADA.id, workedOn: "2026-12-23", minutes: 45, billable: false }),
    catalogOne: time(catalog.id, 120, "2026-12-14"),
  };
}

test("unbilled", () => {
  test("unbilledByClient adds up each client's billable time that is not billed", () => {
    setUp();
    work();

    equal(unbilledByClient(), [
      // 20 and 40 minutes at $200 are $66.67 and $133.33, an hour at $300,
      // 90 minutes at $200 is $300, and 30 minutes at $150 is $75.
      { clientId: HARBOR.id, minutes: 240, amountCents: 87500, entries: 5, oldestOn: "2026-11-20" },
      { clientId: NORTHWIND.id, minutes: 120, amountCents: 24000, entries: 1, oldestOn: "2026-12-14" },
    ]);
  });

  test("unbilledLines groups a client's unbilled time by task and rate, by project then task", () => {
    setUp();

    const made = work();
    const lines = unbilledLines(HARBOR.id);

    equal(lines.map((line) => [line.taskTitle, line.projectName, line.rateCents, line.minutes, line.amountCents]), [
      ["About page", "Website", 20000, 90, 30000],
      ["Home page", "Website", 20000, 60, 20000],
      ["Home page", "Website", 30000, 60, 30000],
      ["Write the proposal", null, 15000, 30, 7500],
    ]);

    equal(lines[1].taskId, made.home.id);
    equal(lines[1].projectId, made.website.id);
    equal(lines[1].entryIds, [made.homeOne.id, made.homeTwo.id]);
    equal(lines[1].fromOn, "2026-11-20");
    equal(lines[1].toOn, "2026-12-21");
    equal(lines[3].projectId, null);
    equal(lines[3].entryIds, [made.proposalOne.id]);
  });

  test("the lines of a client add up to the client's unbilled amount", () => {
    setUp();
    work();

    const lines = unbilledLines(HARBOR.id);
    const harbor = unbilledByClient()[0];

    equal(lines.reduce((sum, line) => sum + line.amountCents, 0), harbor.amountCents);
    equal(lines.reduce((sum, line) => sum + line.minutes, 0), harbor.minutes);
    equal(lines.reduce((sum, line) => sum + line.entryIds.length, 0), harbor.entries);
  });

  test("unbilledLines with a throughOn leaves out later time", () => {
    setUp();

    const made = work();
    const lines = unbilledLines(HARBOR.id, "2026-12-21");

    equal(lines.length, 1);
    equal(lines[0].entryIds, [made.homeOne.id, made.homeTwo.id]);
    equal(unbilledLines(NO_ID), []);
    invalid(() => unbilledLines(HARBOR.id, "today"), "The last day must be a day such as 2026-12-21.");
  });

  test("unbilledLinesByClient gives every client the lines unbilledLines gives it", () => {
    setUp();
    work();

    const byClient = unbilledLinesByClient();
    const clients = unbilledByClient().map((client) => client.clientId);

    equal([...byClient.keys()].sort(), [...clients].sort());

    for (const clientId of clients) {
      equal(byClient.get(clientId), unbilledLines(clientId));
    }
  });

  test("markBilled sets the invoice line and the time is no longer unbilled", () => {
    setUp();

    const made = work();

    equal(markBilled([made.homeOne.id, made.homeTwo.id, made.homeOne.id], LINE_ONE), 2);
    equal(markBilled([], LINE_ONE), 0);

    const billed = listTimeEntries({ taskId: made.home.id }).filter((each) => each.invoiceLineId === LINE_ONE);

    equal(billed.length, 2);

    // Northwind now waits longest, so it comes first.
    equal(unbilledByClient(), [
      { clientId: NORTHWIND.id, minutes: 120, amountCents: 24000, entries: 1, oldestOn: "2026-12-14" },
      { clientId: HARBOR.id, minutes: 180, amountCents: 67500, entries: 3, oldestOn: "2026-12-22" },
    ]);

    equal(unbilledLines(HARBOR.id).map((line) => line.entryIds.length), [1, 1, 1]);
  });

  test("markBilled writes nothing when an entry is billed already, not billable or missing", () => {
    setUp();

    const made = work();

    markBilled([made.homeOne.id], LINE_ONE);

    invalid(
      () => markBilled([made.homeTwo.id, made.homeOne.id], LINE_TWO),
      `Time entry ${made.homeOne.id} is already billed on invoice line ${LINE_ONE}.`,
    );

    invalid(
      () => markBilled([made.homeTwo.id, made.proposalFree.id], LINE_TWO),
      `Time entry ${made.proposalFree.id} is not billable.`,
    );

    invalid(() => markBilled([made.homeTwo.id, NO_ID], LINE_TWO), `No time entry has the id ${NO_ID}.`);
    invalid(() => markBilled([made.homeTwo.id], "line 2"), "An invoice line needs an id.");

    equal(listTimeEntries().filter((each) => each.invoiceLineId !== null).map((each) => each.id), [made.homeOne.id]);
  });

  test("releaseBilled sets the time of invoice lines back to unbilled", () => {
    setUp();

    const made = work();

    markBilled([made.homeOne.id, made.homeTwo.id], LINE_ONE);
    markBilled([made.aboutOne.id], LINE_TWO);

    equal(releaseBilled([LINE_ONE]), 2);
    equal(releaseBilled([LINE_ONE]), 0);
    equal(releaseBilled([]), 0);
    equal(listTimeEntries().filter((each) => each.invoiceLineId !== null).map((each) => each.id), [made.aboutOne.id]);
    equal(markBilled([made.homeOne.id], LINE_TWO), 1);
  });

  test("createInvoiceFor gives the client's unbilled lines to the hook and returns its url", () => {
    const given: { clientId: string; lines: UnbilledLine[] }[] = [];

    setUp({
      createInvoice: (clientId, lines) => {
        given.push({ clientId, lines });

        for (const line of lines) {
          markBilled(line.entryIds, LINE_ONE);
        }

        return "/invoices/INV-0007";
      },
    });

    work();

    equal(createInvoiceFor(NORTHWIND.id), "/invoices/INV-0007");
    equal(given.length, 1);
    equal(given[0].clientId, NORTHWIND.id);
    equal(given[0].lines.map((line) => line.amountCents), [24000]);
    equal(unbilledByClient().map((each) => each.clientId), [HARBOR.id]);
    invalid(() => createInvoiceFor(NORTHWIND.id), "This client has no unbilled time to invoice.");
  });

  test("a throw in the createInvoice hook rolls back what the hook wrote", () => {
    setUp({
      createInvoice: (clientId, lines) => {
        markBilled(lines[0].entryIds, LINE_ONE);

        throw new ValidationError("The client has no billing address.");
      },
    });

    work();

    invalid(() => createInvoiceFor(HARBOR.id), "The client has no billing address.");
    equal(listTimeEntries().filter((each) => each.invoiceLineId !== null), []);
  });

  test("an async createInvoice hook is awaited: its url is returned, and its rejection rolls back", () => {
    setUp({
      createInvoice: async (clientId, lines) => {
        for (const line of lines) {
          markBilled(line.entryIds, LINE_ONE);
        }

        if (clientId === HARBOR.id) {
          throw new ValidationError("The client has no billing address.");
        }

        return "/invoices/INV-0009";
      },
    });

    work();

    equal(createInvoiceFor(NORTHWIND.id), "/invoices/INV-0009");
    invalid(() => createInvoiceFor(HARBOR.id), "The client has no billing address.");
    equal(unbilledByClient().map((each) => each.clientId), [HARBOR.id]);
    equal(listTimeEntries({ clientId: HARBOR.id }).filter((each) => each.invoiceLineId !== null), []);
  });

  test("a createInvoice hook that leaves time unbilled is refused, and nothing is written", () => {
    setUp({
      createInvoice: (clientId, lines) => {
        markBilled(lines[0].entryIds, LINE_ONE);

        return "/invoices/INV-0008";
      },
    });

    work();

    const err = throws(() => createInvoiceFor(HARBOR.id));

    assert(String(err.message).includes("must mark every entry"), `threw ${err}`);
    equal(listTimeEntries().filter((each) => each.invoiceLineId !== null), []);
  });

  test("with no createInvoice hook, createInvoiceFor says so", () => {
    setUp();
    work();

    invalid(
      () => createInvoiceFor(HARBOR.id),
      "This app has no createInvoice hook, so it cannot create an invoice from time.",
    );
  });

  test("hoursByWeek has a row for every week of the range, empty ones included", () => {
    setUp();
    work();

    equal(hoursByWeek("2026-12-07", "2026-12-27"), [
      { weekStartsOn: "2026-12-07", billableMinutes: 0, nonBillableMinutes: 0 },
      { weekStartsOn: "2026-12-14", billableMinutes: 120, nonBillableMinutes: 0 },
      { weekStartsOn: "2026-12-21", billableMinutes: 220, nonBillableMinutes: 45 },
    ]);
  });

  test("hoursByWeek counts only the days of the range in its first and last week", () => {
    setUp();
    work();

    // The range starts on a Tuesday and ends on a Tuesday.
    equal(hoursByWeek("2026-12-22", "2026-12-22"), [
      { weekStartsOn: "2026-12-21", billableMinutes: 150, nonBillableMinutes: 0 },
    ]);

    equal(hoursByWeek("2026-12-15", "2026-12-21"), [
      { weekStartsOn: "2026-12-14", billableMinutes: 0, nonBillableMinutes: 0 },
      { weekStartsOn: "2026-12-21", billableMinutes: 40, nonBillableMinutes: 0 },
    ]);

    invalid(() => hoursByWeek("2026-12-15", "soon"), "The last day must be a day such as 2026-12-21.");
  });

  test("minutesBetween splits the minutes of a period, for everybody or one person", () => {
    setUp();
    work();

    equal(minutesBetween("2026-12-21", "2026-12-27"), { billableMinutes: 220, nonBillableMinutes: 45 });
    equal(minutesBetween("2026-12-21", "2026-12-27", BEN.id), { billableMinutes: 60, nonBillableMinutes: 0 });
    equal(minutesBetween("2026-12-21", "2026-12-27", ADA.id), { billableMinutes: 160, nonBillableMinutes: 45 });
    equal(minutesBetween("2027-01-01", "2027-01-31"), { billableMinutes: 0, nonBillableMinutes: 0 });
  });

  test("unbilledTotals adds up every client's unbilled time, or only the time older than a day", () => {
    setUp();

    const made = work();

    equal(unbilledTotals(), { amountCents: 111500, minutes: 360, clients: 2 });
    equal(unbilledTotals("2026-12-01"), { amountCents: 6667, minutes: 20, clients: 1 });
    equal(unbilledTotals("2026-01-01"), { amountCents: 0, minutes: 0, clients: 0 });

    markBilled([made.catalogOne.id], LINE_ONE);

    equal(unbilledTotals(), { amountCents: 87500, minutes: 240, clients: 1 });
  });

  test("the amount a query computes is the amount entryCents computes", () => {
    setUp();

    const proposal = task();

    for (const minutes of [1, 7, 20, 40, 61, 1439]) {
      recordTime({ taskId: proposal.id, userId: ADA.id, workedOn: "2026-12-21", minutes, rateCents: 12345 });
    }

    const rows = listTimeEntries({ taskId: proposal.id });
    for (const row of rows) {
      equal(row.amountCents, entryCents(row.minutes, row.rateCents));
    }

    equal(db.query`select 1 from workTasks.timeEntries`.length, 6);
  });
});
