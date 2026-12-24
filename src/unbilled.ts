import { Sql, ValidationError, db, sql } from "@elements/app";
import { checkedDay, checkedId } from "./checks";
import { entryCentsSql } from "./columns";
import { authorize, canCreateInvoice, createInvoice, requireUser } from "./configure";
import { MinutesSplit, UnbilledClient, UnbilledLine, UnbilledTotals, WeekHours, WorkTasksAction, weekStart } from "./models";

/**
 * Each client's billable time that no invoice has billed: its minutes, its
 * amount, how many entries it is and the day of the oldest. The client
 * waiting longest comes first.
 *
 * @server
 */
export function unbilledByClient(): UnbilledClient[] {
  return db.query<UnbilledClient>`
    select
      t.clientId,
      sum(e.minutes)::int as minutes,
      sum(${entryCentsSql()})::float8 as amountCents,
      count(*)::int as entries,
      min(e.workedOn)::text as oldestOn
    from workTasks.timeEntries e
    join workTasks.tasks t on t.id = e.taskId
    where
      e.billable
      and e.invoiceLineId is null
    group by t.clientId
    order by
      min(e.workedOn),
      t.clientId
  `.all();
}

/**
 * A client's unbilled billable time as the lines of an invoice: one line
 * for each task and rate, ordered by project then task. A line's amount is
 * the sum of the amounts of its entries. throughOn keeps the time worked on
 * or before a day.
 *
 * @server
 */
export function unbilledLines(clientId: string, throughOn?: string): UnbilledLine[] {
  const through = throughOn === undefined ? "9999-12-31" : checkedDay(throughOn, "The last day");

  const where = sql`
    t.clientId = ${checkedId(clientId, "A client")}
    and e.workedOn <= ${through}::date
  `;

  return db.query<ClientLine>(selectUnbilledLines(where)).all().map(lineOf);
}

/**
 * Every client's unbilled lines, as unbilledLines gives them for one
 * client, by the client's id. One query reads them all, so a page that
 * shows every client runs no query for each client.
 *
 * @server
 */
export function unbilledLinesByClient(): Map<string, UnbilledLine[]> {
  const byClient = new Map<string, UnbilledLine[]>();

  for (const row of db.query<ClientLine>(selectUnbilledLines(sql`true`)).all()) {
    const lines = byClient.get(row.clientId) ?? [];

    lines.push(lineOf(row));
    byClient.set(row.clientId, lines);
  }

  return byClient;
}

/* An unbilled line as the query reads it, with the client it is for. */
interface ClientLine extends UnbilledLine {
  clientId: string;
}

function lineOf(row: ClientLine): UnbilledLine {
  const { clientId, ...line } = row;

  return line;
}

/* The unbilled billable time that passes a where clause, as lines: one for
   each task and rate, ordered by client, then project, then task. */
function selectUnbilledLines(where: Sql): Sql {
  return sql`
    select
      t.clientId,
      t.id as taskId,
      t.title as taskTitle,
      t.projectId,
      p.name as projectName,
      e.rateCents::float8 as rateCents,
      sum(e.minutes)::int as minutes,
      sum(${entryCentsSql()})::float8 as amountCents,
      array_agg(e.id::text order by e.workedOn, e.createdAt, e.id) as entryIds,
      min(e.workedOn)::text as fromOn,
      max(e.workedOn)::text as toOn
    from workTasks.timeEntries e
    join workTasks.tasks t on t.id = e.taskId
    left join workTasks.projects p on p.id = t.projectId
    where
      e.billable
      and e.invoiceLineId is null
      and ${where}
    group by
      t.clientId,
      t.id,
      t.title,
      t.projectId,
      p.name,
      e.rateCents
    order by
      t.clientId,
      lower(p.name) nulls last,
      lower(t.title),
      t.id,
      e.rateCents
  `;
}

/**
 * Marks time entries billed on an invoice line and returns how many. It
 * throws and writes nothing when any of them is missing, is not billable or
 * is already billed, so the same time is never billed twice. Called inside
 * the caller's `db.tx()`, the write is part of it.
 *
 * @server
 */
export function markBilled(entryIds: string[], invoiceLineId: string): number {
  const lineId = checkedId(invoiceLineId, "An invoice line");
  const ids = [...new Set(entryIds.map((id) => checkedId(id, "A time entry")))];

  if (ids.length === 0) {
    return 0;
  }

  return db.tx(() => {
    const entries = db.query<{ id: string; billable: boolean; invoiceLineId: string | null }>`
      select
        e.id,
        e.billable,
        e.invoiceLineId
      from workTasks.timeEntries e
      where e.id = any(${ids}::uuid[])
      for update
    `.all();

    const missing = ids.find((id) => !entries.some((entry) => entry.id === id));

    if (missing !== undefined) {
      throw new ValidationError(`No time entry has the id ${missing}.`);
    }

    for (const entry of entries) {
      if (entry.invoiceLineId !== null) {
        throw new ValidationError(
          `Time entry ${entry.id} is already billed on invoice line ${entry.invoiceLineId}.`,
        );
      }

      if (!entry.billable) {
        throw new ValidationError(`Time entry ${entry.id} is not billable.`);
      }
    }

    return db.query<{ id: string }>`
      update workTasks.timeEntries e
      set invoiceLineId = ${lineId}
      where e.id = any(${ids}::uuid[])
      returning e.id
    `.length;
  });
}

/**
 * Sets the time billed on invoice lines back to unbilled and returns how
 * many entries were released. An app calls it when an invoice is voided or
 * a draft line is removed.
 *
 * @server
 */
export function releaseBilled(invoiceLineIds: string[]): number {
  const ids = [...new Set(invoiceLineIds.map((id) => checkedId(id, "An invoice line")))];

  if (ids.length === 0) {
    return 0;
  }

  return db.query<{ id: string }>`
    update workTasks.timeEntries e
    set invoiceLineId = null
    where e.invoiceLineId = any(${ids}::uuid[])
    returning e.id
  `.length;
}

/**
 * Creates an invoice for a client's unbilled time and returns the id of
 * the invoice, which the app's createInvoice hook returned. It calls the app's createInvoice hook with the client's
 * unbilled lines inside one transaction, so the invoice and the billed
 * marks commit together. The hook must mark every entry it was given billed.
 *
 * @rpc
 */
export function createInvoiceFor(clientId: string): string {
  requireUser();

  // The client's id is read once, here, and a value that is not an id is
  // refused before the hook is asked. The hook, the lines and the invoice
  // all take this one value.
  const client = checkedId(clientId, "A client");

  authorize(WorkTasksAction.Bill, { clientId: client });

  if (!canCreateInvoice()) {
    throw new ValidationError("This app has no createInvoice hook, so it cannot create an invoice from time.");
  }

  return db.tx(() => {
    const lines = unbilledLines(client);

    if (lines.length === 0) {
      throw new ValidationError("This client has no unbilled time to invoice.");
    }

    const invoiceId = createInvoice(client, lines);
    const entryIds = lines.flatMap((line) => line.entryIds);

    const left = db.query<{ id: string }>`
      select e.id
      from workTasks.timeEntries e
      where
        e.id = any(${entryIds}::uuid[])
        and e.invoiceLineId is null
      limit 1
    `;

    // Time left unbilled here would be invoiced again by the next call.
    if (!left.empty()) {
      throw new Error("@elements/work-tasks: the createInvoice hook must mark every entry of its lines billed with markBilled().");
    }

    return invoiceId;
  });
}

/**
 * The billable and other minutes of each week from the week of fromOn to
 * the week of toOn, counting the days from fromOn to toOn. A week starts on
 * Monday, and a week with no time has a row of zeros.
 *
 * @server
 */
export function hoursByWeek(fromOn: string, toOn: string): WeekHours[] {
  const from = checkedDay(fromOn, "The first day");
  const to = checkedDay(toOn, "The last day");

  return db.query<WeekHours>`
    select
      w.weekStartsOn::text as weekStartsOn,
      coalesce(sum(e.minutes) filter (where e.billable), 0)::int as billableMinutes,
      coalesce(sum(e.minutes) filter (where not e.billable), 0)::int as nonBillableMinutes
    from (
      select generate_series(${weekStart(from)}::date, ${weekStart(to)}::date, interval '7 days')::date as weekStartsOn
    ) w
    left join workTasks.timeEntries e
      on e.workedOn >= w.weekStartsOn
      and e.workedOn < w.weekStartsOn + 7
      and e.workedOn >= ${from}::date
      and e.workedOn <= ${to}::date
    group by w.weekStartsOn
    order by w.weekStartsOn
  `.all();
}

/**
 * The billable and other minutes logged from fromOn to toOn, by everybody
 * or by one person.
 *
 * @server
 */
export function minutesBetween(fromOn: string, toOn: string, userId?: string): MinutesSplit {
  const person = userId === undefined ? sql`true` : sql`e.userId = ${checkedId(userId, "A person")}`;

  return db.query<MinutesSplit>`
    select
      coalesce(sum(e.minutes) filter (where e.billable), 0)::int as billableMinutes,
      coalesce(sum(e.minutes) filter (where not e.billable), 0)::int as nonBillableMinutes
    from workTasks.timeEntries e
    where
      e.workedOn >= ${checkedDay(fromOn, "The first day")}::date
      and e.workedOn <= ${checkedDay(toOn, "The last day")}::date
      and ${person}
  `.firstOrThrow();
}

/**
 * Every client's unbilled billable time added up: its amount, its minutes
 * and how many clients it is for. olderThanOn keeps the time worked before
 * a day.
 *
 * @server
 */
export function unbilledTotals(olderThanOn?: string): UnbilledTotals {
  const before = olderThanOn === undefined ? "9999-12-31" : checkedDay(olderThanOn, "The day");

  return db.query<UnbilledTotals>`
    select
      coalesce(sum(${entryCentsSql()}), 0)::float8 as amountCents,
      coalesce(sum(e.minutes), 0)::int as minutes,
      count(distinct t.clientId)::int as clients
    from workTasks.timeEntries e
    join workTasks.tasks t on t.id = e.taskId
    where
      e.billable
      and e.invoiceLineId is null
      and e.workedOn < ${before}::date
  `.firstOrThrow();
}
