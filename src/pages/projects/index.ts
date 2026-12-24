import { Request, Response } from "@elements/app";
import { isId } from "../../checks";
import { authorize, workTasksOptions } from "../../configure";
import {
  ClientOption,
  PROJECT_STATUSES,
  PageScope,
  ProjectFilter,
  ProjectWithTotals,
  WorkTasksAction,
  lastPage,
  pageNumber,
} from "../../models";
import { clientsInScope, pageContext, scopeFilter, scopeOf } from "../../page-data";
import { listProjectsPage } from "../../projects";
import { projectWithoutMoney } from "../../viewer";

/** How many projects one page of the list shows. */
export const PROJECTS_PAGE_SIZE = 50;

/** The list's filters as the query string holds them. Empty is no filter. */
export interface ProjectsFilter {
  /** A client's id. */
  client: string;

  /** A project status, such as "active". */
  status: string;
}

/**
 * What the projects page shows. title is the page's title, for the app's
 * <title>.
 */
export interface ProjectsData {
  title: string;
  currency: string;
  clients: ClientOption[];

  /** One page of the projects that pass the filter, by name. */
  projects: ProjectWithTotals[];
  filter: ProjectsFilter;

  /** The page shown, counted from 1. */
  page: number;
  pageSize: number;

  /** How many projects pass the filter. */
  total: number;

  /**
   * Whether the person has the Bill action. Without it the projects have no
   * budget, no rate and no amount, and the page shows hours only.
   */
  canBill: boolean;
  canManage: boolean;
}

/**
 * The addresses the projects page links to. The app's page passes them to
 * the template as `links`.
 */
export interface ProjectsLinks {
  /** The page of one project. */
  project: (id: string) => string;

  /**
   * The app's page of one client. null when the app has no client page, and
   * a client's name is then text with no link.
   */
  client: ((id: string) => string) | null;
}

/**
 * Loads the projects page: one page of projects, by name. The query narrows
 * it: `client` is a client's id, `status` is a project status and `page` is
 * the page. It has a route's signature, so an app's route passes its own
 * req and res, and `{ onlyAssignee?, onlyClient? }` to limit the list to
 * the projects that have a task of one person's, or to one client's.
 *
 * @server
 */
export default function load(req: Request, res: Response, limit: PageScope = {}): ProjectsData {
  const about = scopeOf(limit);

  authorize(WorkTasksAction.Read, about);

  const options = workTasksOptions();
  const context = pageContext(about);
  const query = req.query ?? {};
  const status = PROJECT_STATUSES.find((each) => each === query.status);

  // What the app's page limited the page to replaces what the query asks for.
  const filter: ProjectsFilter = {
    client: about.clientId ?? (isId(query.client) ? query.client : ""),
    status: status ?? "",
  };

  const narrowed: ProjectFilter = {
    ...scopeFilter(about),
    clientId: filter.client || undefined,
    status,
  };

  let page = pageNumber(query.page);
  let list = listProjectsPage(narrowed, page, PROJECTS_PAGE_SIZE);

  // A page past the last one, as an old link can ask for, shows the last.
  if (list.rows.length === 0 && list.total > 0) {
    page = lastPage(list.total, PROJECTS_PAGE_SIZE);
    list = listProjectsPage(narrowed, page, PROJECTS_PAGE_SIZE);
  }

  return {
    title: "Projects",
    currency: options.currency,
    clients: clientsInScope(context.clients, about),
    projects: context.canBill ? list.rows : list.rows.map(projectWithoutMoney),
    filter,
    page,
    pageSize: PROJECTS_PAGE_SIZE,
    total: list.total,
    canBill: context.canBill,
    canManage: context.canManageProjects,
  };
}
