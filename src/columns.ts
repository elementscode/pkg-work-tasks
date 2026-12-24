import { Sql, sql } from "@elements/app";

/**
 * The amount of a time entry in whole cents, for a query that reads
 * workTasks.timeEntries as `e`. Every query that needs an amount uses this
 * one expression, and entryCents() in models.ts is the same arithmetic, so
 * a page, a total and an invoice line never disagree by a cent.
 *
 * @server
 */
export function entryCentsSql(): Sql {
  return sql`round(e.minutes * e.rateCents / 60.0)`;
}

/**
 * The columns of a project, for a query that reads workTasks.projects as `p`.
 *
 * @server
 */
export function projectColumns(): Sql {
  return sql`
    p.id,
    p.createdAt,
    p.updatedAt,
    p.clientId,
    p.name,
    p.status,
    p.budgetCents::float8 as budgetCents,
    p.rateCents::float8 as rateCents,
    p.startsOn::text as startsOn,
    p.endsOn::text as endsOn
  `;
}

/**
 * The columns of a task, for a query that reads workTasks.tasks as `t`.
 *
 * @server
 */
export function taskColumns(): Sql {
  return sql`
    t.id,
    t.createdAt,
    t.updatedAt,
    t.clientId,
    t.projectId,
    t.subjectKind,
    t.subjectId,
    t.title,
    t.notes,
    t.status,
    t.assigneeUserId,
    t.dueOn::text as dueOn,
    t.billable,
    t.rateCents::float8 as rateCents,
    t.completedAt
  `;
}

/**
 * The columns of a time entry, for a query that reads workTasks.timeEntries
 * as `e`.
 *
 * @server
 */
export function timeEntryColumns(): Sql {
  return sql`
    e.id,
    e.createdAt,
    e.updatedAt,
    e.taskId,
    e.userId,
    e.workedOn::text as workedOn,
    e.minutes,
    e.note,
    e.billable,
    e.rateCents::float8 as rateCents,
    e.invoiceLineId
  `;
}
