import { Request, Response } from "@elements/app";
import { authorize, clientOptions, workTasksHooks, workTasksOptions } from "../../configure";
import { ClientOption, UnbilledClient, UnbilledLine, WorkTasksAction, localDay } from "../../models";
import { unbilledByClient, unbilledLines } from "../../unbilled";

/** One client's unbilled time with the lines an invoice would have. */
export interface UnbilledRow extends UnbilledClient {
  lines: UnbilledLine[];
}

/**
 * What the unbilled page shows. title is the page's title, for the app's
 * <title>. path is the work path from the app's config, and the links in
 * the page start with it.
 */
export interface UnbilledData {
  title: string;
  path: string;
  clientPath: string;
  currency: string;
  today: string;
  clients: ClientOption[];

  /** Each client with unbilled time, the one waiting longest first. */
  rows: UnbilledRow[];

  /** Whether the app passed a createInvoice hook. Without one the page has no action. */
  canCreateInvoice: boolean;
}

/**
 * Loads the unbilled page: every client's billable time that no invoice has
 * billed. It needs the Bill action. It has a route's signature, so an app's
 * route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): UnbilledData {
  authorize(WorkTasksAction.Bill);

  const options = workTasksOptions();

  const rows: UnbilledRow[] = [];

  for (const client of unbilledByClient()) {
    rows.push({ ...client, lines: unbilledLines(client.clientId) });
  }

  return {
    title: "Unbilled",
    path: options.path,
    clientPath: options.clientPath,
    currency: options.currency,
    today: localDay(new Date()),
    clients: clientOptions(),
    rows,
    canCreateInvoice: workTasksHooks().createInvoice !== undefined,
  };
}
