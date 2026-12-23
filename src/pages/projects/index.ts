import { Request, Response } from "@elements/app";
import { isId } from "../../checks";
import { authorize, workTasksOptions } from "../../configure";
import { ClientOption, PROJECT_STATUSES, ProjectStatus, ProjectWithTotals, WorkTasksAction } from "../../models";
import { pageContext } from "../../page-data";
import { listProjects } from "../../projects";
import { projectWithoutMoney } from "../../viewer";

/** The list's filters as the query string holds them. Empty is no filter. */
export interface ProjectsFilter {
  /** A client's id. */
  client: string;

  /** A project status, such as "active". */
  status: string;
}

/**
 * What the projects page shows. title is the page's title, for the app's
 * <title>. path is the work path from the app's config, and the links in
 * the page start with it.
 */
export interface ProjectsData {
  title: string;
  path: string;
  clientPath: string;
  currency: string;
  clients: ClientOption[];
  projects: ProjectWithTotals[];
  filter: ProjectsFilter;

  /**
   * Whether the person has the Bill action. Without it the projects have no
   * budget, no rate and no amount, and the page shows hours only.
   */
  canBill: boolean;
  canManage: boolean;
}

/**
 * Loads the projects page. The query narrows it: `client` is a client's id
 * and `status` is a project status. It has a route's signature, so an app's
 * route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): ProjectsData {
  authorize(WorkTasksAction.Read);

  const options = workTasksOptions();
  const context = pageContext();
  const query = req.query ?? {};
  const status = PROJECT_STATUSES.find((each) => each === query.status);

  const filter: ProjectsFilter = {
    client: isId(query.client) ? query.client : "",
    status: status ?? "",
  };

  const projects = listProjects({
    clientId: filter.client || undefined,
    status: status as ProjectStatus | undefined,
  });

  return {
    title: "Projects",
    path: options.path,
    clientPath: options.clientPath,
    currency: options.currency,
    clients: context.clients,
    projects: context.canBill ? projects : projects.map(projectWithoutMoney),
    filter,
    canBill: context.canBill,
    canManage: context.canManageProjects,
  };
}
