import { ClientOption, Project, Task, TimeEntry } from "./models";

/* What a caller without the Bill action is given. Rates, budgets and dollar
   amounts are for the Bill action only, so a page's load function and an
   rpc take them out of the rows before the rows leave the server. */

/** A project with no rate, no budget and, where it has one, no amount. */
export function projectWithoutMoney<T extends Project>(project: T): T {
  const hidden = { ...project, rateCents: null, budgetCents: null };

  if ("amountCents" in hidden) {
    (hidden as { amountCents: number }).amountCents = 0;
  }

  return hidden;
}

/** A task with no rate. */
export function taskWithoutMoney<T extends Task>(task: T): T {
  return { ...task, rateCents: null };
}

/** A time entry with a rate of 0 and, where it has one, an amount of 0. */
export function timeWithoutMoney<T extends TimeEntry>(entry: T): T {
  const hidden = { ...entry, rateCents: 0 };

  if ("amountCents" in hidden) {
    (hidden as { amountCents: number }).amountCents = 0;
  }

  return hidden;
}

/** A client with a default rate of 0. */
export function clientWithoutMoney(client: ClientOption): ClientOption {
  return { ...client, defaultRateCents: 0 };
}
