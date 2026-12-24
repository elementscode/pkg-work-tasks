import { Request, Response } from "@elements/app";
import { authorize, canCreateInvoice, clientOptions, workTasksOptions } from "../../configure";
import { ClientOption, UnbilledClient, UnbilledLine, WorkTasksAction, localDay } from "../../models";
import { unbilledByClient, unbilledLinesByClient } from "../../unbilled";

/** One client's unbilled time with the lines an invoice would have. */
export interface UnbilledRow extends UnbilledClient {
  lines: UnbilledLine[];
}

/**
 * What the unbilled page shows. title is the page's title, for the app's
 * <title>.
 */
export interface UnbilledData {
  title: string;
  currency: string;
  today: string;
  clients: ClientOption[];

  /** Each client with unbilled time, the one waiting longest first. */
  rows: UnbilledRow[];

  /** Whether the app passed a createInvoice hook. Without one the page has no action. */
  canCreateInvoice: boolean;
}

/**
 * The addresses the unbilled page links to. The app's page passes them to
 * the template as `links`.
 */
export interface UnbilledLinks {
  /** The page of one task. */
  task: (id: string) => string;

  /**
   * The page of one project. null when the app has no project page, and a
   * project's name is then text with no link.
   */
  project: ((id: string) => string) | null;

  /**
   * The app's page of one client. null when the app has no client page, and
   * a client's name is then text with no link.
   */
  client: ((id: string) => string) | null;

  /**
   * The app's page of one invoice. The page opens it with the id the app's
   * createInvoice hook returned, after Create invoice. null when the app
   * has no invoice page, and the browser then stays on the unbilled page
   * and reads it again, without the time the invoice billed.
   */
  invoice: ((id: string) => string) | null;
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

  const lines = unbilledLinesByClient();

  const rows = unbilledByClient().map((client): UnbilledRow => {
    return { ...client, lines: lines.get(client.clientId) ?? [] };
  });

  return {
    title: "Unbilled",
    currency: options.currency,
    today: localDay(new Date()),
    clients: clientOptions(),
    rows,
    canCreateInvoice: canCreateInvoice(),
  };
}
