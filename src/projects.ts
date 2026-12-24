import { NotFoundError, Sql, ValidationError, db, sql } from "@elements/app";
import { checkedId, checkedRate, isId, optionalDay } from "./checks";
import { entryCentsSql, projectColumns } from "./columns";
import { allowed, authorize, clientOptions, hasClients, requireUser } from "./configure";
import {
  NewProject,
  PROJECT_STATUSES,
  Paged,
  Project,
  ProjectFilter,
  ProjectOption,
  ProjectStatus,
  ProjectWithTotals,
  TaskStatus,
  WorkTasksAction,
} from "./models";
import { projectWithoutMoney } from "./viewer";

/* Every project that passes a filter, with its counts of tasks and the time
   logged on them. With an assignee the counts and the time are of the
   tasks assigned to that person, so a list limited to one person's tasks
   adds up nobody else's. */
function selectProjects(filter: Sql, limit: Sql = sql``, assigneeUserId?: string): Sql {
  const counted = assigneeUserId === undefined
    ? sql`true`
    : sql`t.assigneeUserId = ${checkedId(assigneeUserId, "An assignee")}`;

  return sql`
    select
      ${projectColumns()},
      (
        select count(*)
        from workTasks.tasks t
        where
          t.projectId = p.id
          and ${counted}
      )::int as taskCount,
      (
        select count(*)
        from workTasks.tasks t
        where
          t.projectId = p.id
          and t.status <> ${TaskStatus.Done}
          and ${counted}
      )::int as openTaskCount,
      coalesce(w.minutes, 0)::int as minutes,
      coalesce(w.billableMinutes, 0)::int as billableMinutes,
      coalesce(w.amountCents, 0)::float8 as amountCents
    from workTasks.projects p
    left join lateral (
      select
        sum(e.minutes) as minutes,
        sum(e.minutes) filter (where e.billable) as billableMinutes,
        sum(${entryCentsSql()}) filter (where e.billable) as amountCents
      from workTasks.timeEntries e
      join workTasks.tasks t on t.id = e.taskId
      where
        t.projectId = p.id
        and ${counted}
    ) w on true
    where ${filter}
    order by
      lower(p.name),
      p.id
    ${limit}
  `;
}

/* The where clause of a project filter. */
function projectFilter(filter: ProjectFilter): Sql {
  const filters: Sql[] = [sql`true`];

  if (filter.clientId !== undefined) {
    filters.push(sql`p.clientId = ${checkedId(filter.clientId, "A client")}`);
  }

  if (filter.status !== undefined) {
    filters.push(sql`p.status = ${filter.status}`);
  }

  if (filter.assigneeUserId !== undefined) {
    filters.push(sql`
      exists (
        select 1
        from workTasks.tasks own
        where
          own.projectId = p.id
          and own.assigneeUserId = ${checkedId(filter.assigneeUserId, "An assignee")}
      )
    `);
  }

  return sql.join(filters, sql` and `);
}

/**
 * The projects, by name, each with its tasks counted and its time added up.
 * amountCents is the amount of the project's billable time, which is how
 * much of its budget is used.
 *
 * @server
 */
export function listProjects(filter: ProjectFilter = {}): ProjectWithTotals[] {
  return db.query<ProjectWithTotals>(selectProjects(projectFilter(filter), sql``, filter.assigneeUserId)).all();
}

/**
 * One page of the projects that pass a filter, by name, as listProjects
 * gives them, and how many projects pass the filter. page counts from 1.
 *
 * @server
 */
export function listProjectsPage(filter: ProjectFilter, page: number, pageSize: number): Paged<ProjectWithTotals> {
  const where = projectFilter(filter);

  const counted = db.query<{ total: number }>`
    select count(*)::int as total
    from workTasks.projects p
    where ${where}
  `.firstOrThrow();

  const limit = sql`
    limit ${pageSize}::int
    offset ${(page - 1) * pageSize}::int
  `;

  return {
    rows: db.query<ProjectWithTotals>(selectProjects(where, limit, filter.assigneeUserId)).all(),
    total: counted.total,
  };
}

/**
 * The projects that pass a filter as a select offers them, by name: the
 * id, client, name and status of each. With no filter, every project.
 *
 * @server
 */
export function listProjectOptions(filter: ProjectFilter = {}): ProjectOption[] {
  return db.query<ProjectOption>`
    select
      p.id,
      p.clientId,
      p.name,
      p.status
    from workTasks.projects p
    where ${projectFilter(filter)}
    order by
      lower(p.name),
      p.id
  `.all();
}

/**
 * The project with an id, with its totals. It throws a NotFoundError when
 * no project has the id. With a filter the project also has to pass it, so
 * a project outside what a page is limited to is not found.
 *
 * @server
 */
export function findProject(id: string, filter: ProjectFilter = {}): ProjectWithTotals {
  const project = storedProject(id, filter);

  if (project === null) {
    throw new NotFoundError("No project has that id.");
  }

  return project;
}

/**
 * The project with an id, as findProject gives it, or null when no project
 * has the id or the project does not pass the filter.
 *
 * @server
 */
export function storedProject(id: string, filter: ProjectFilter = {}): ProjectWithTotals | null {
  if (!isId(id)) {
    return null;
  }

  const where = sql`p.id = ${id} and ${projectFilter(filter)}`;

  return db.query<ProjectWithTotals>(selectProjects(where, sql``, filter.assigneeUserId)).first() ?? null;
}

/* The stored row of a project, with no totals, or null when no project has
   the id. */
function readProject(id: string): Project | null {
  if (!isId(id)) {
    return null;
  }

  return db.query<Project>`
    select ${projectColumns()}
    from workTasks.projects p
    where p.id = ${id}
  `.first() ?? null;
}

/* The stored row of a project, or a NotFoundError when no project has the
   id. */
function projectOrThrow(id: string): Project {
  const project = readProject(id);

  if (project === null) {
    throw new NotFoundError("No project has that id.");
  }

  return project;
}

/* What a project will hold: the input over the stored row, checked. */
function checkedProject(input: NewProject, stored: Project | null): Omit<Project, "id" | "createdAt" | "updatedAt"> {
  const name = (input.name ?? "").trim();
  const status = input.status ?? stored?.status ?? ProjectStatus.Active;
  const budgetCents = input.budgetCents === undefined ? stored?.budgetCents ?? null : input.budgetCents;
  const rateCents = input.rateCents === undefined ? stored?.rateCents ?? null : input.rateCents;
  const startsOn = input.startsOn === undefined ? stored?.startsOn ?? null : input.startsOn;
  const endsOn = input.endsOn === undefined ? stored?.endsOn ?? null : input.endsOn;

  if (name === "") {
    throw new ValidationError("A project needs a name.");
  }

  if (!PROJECT_STATUSES.includes(status)) {
    throw new ValidationError("A project is active, on hold or done.");
  }

  if (budgetCents !== null && (!Number.isInteger(budgetCents) || budgetCents <= 0)) {
    throw new ValidationError("A budget must be a whole number of cents above zero.");
  }

  const checked = {
    clientId: checkedId(input.clientId, "A project's client"),
    name,
    status,
    budgetCents,
    rateCents: checkedRate(rateCents),
    startsOn: optionalDay(startsOn, "The start day"),
    endsOn: optionalDay(endsOn, "The end day"),
  };

  if (checked.startsOn !== null && checked.endsOn !== null && checked.endsOn < checked.startsOn) {
    throw new ValidationError("A project cannot end before it starts.");
  }

  return checked;
}

/* Refuses a second project of a name for a client, whatever its capitals. */
function checkNameFree(clientId: string, name: string, id: string | null): void {
  const taken = db.query<{ id: string }>`
    select p.id
    from workTasks.projects p
    where
      p.clientId = ${clientId}
      and lower(p.name) = lower(${name})
  `.first();

  if (taken && taken.id !== id) {
    throw new ValidationError(`This client already has a project named ${name}.`);
  }
}

/**
 * Adds a project, or with an id changes it, with no access check. An app
 * calls it from a seed or a job. In a change, a field left out keeps its
 * value. A client has one project of a name, and a project with tasks
 * stays with its client.
 *
 * @server
 */
export function recordProject(input: NewProject): Project {
  return db.tx(() => {
    if (input.id === undefined) {
      const added = checkedProject(input, null);

      checkNameFree(added.clientId, added.name, null);

      return db.query<Project>`
        insert into workTasks.projects as p (
          clientId,
          name,
          status,
          budgetCents,
          rateCents,
          startsOn,
          endsOn
        ) values (
          ${added.clientId},
          ${added.name},
          ${added.status},
          ${added.budgetCents}::bigint,
          ${added.rateCents}::bigint,
          ${added.startsOn}::date,
          ${added.endsOn}::date
        )
        returning ${projectColumns()}
      `.firstOrThrow();
    }

    const stored = projectOrThrow(input.id);
    const changed = checkedProject(input, stored);

    checkNameFree(changed.clientId, changed.name, stored.id);

    if (changed.clientId !== stored.clientId) {
      const tasks = db.query<{ id: string }>`
        select t.id
        from workTasks.tasks t
        where t.projectId = ${stored.id}
        limit 1
      `;

      if (!tasks.empty()) {
        throw new ValidationError("A project with tasks cannot move to another client.");
      }
    }

    return db.query<Project>`
      update workTasks.projects p
      set
        clientId = ${changed.clientId},
        name = ${changed.name},
        status = ${changed.status},
        budgetCents = ${changed.budgetCents}::bigint,
        rateCents = ${changed.rateCents}::bigint,
        startsOn = ${changed.startsOn}::date,
        endsOn = ${changed.endsOn}::date
      where p.id = ${stored.id}
      returning ${projectColumns()}
    `.firstOrThrow();
  });
}

/* Whether the client is one the app's clients hook offers. With no hook
   every client id is taken as given. */
export function checkClientOffered(clientId: string): void {
  if (!hasClients()) {
    return;
  }

  if (!clientOptions().some((client) => client.id === clientId)) {
    throw new ValidationError("No client that can be given work has that id.");
  }
}

/**
 * Adds a project, or with an id changes it. Setting or changing a budget or
 * a rate also needs the Bill action, and a caller without it gets the
 * project back with a null budgetCents and rateCents.
 *
 * @rpc
 */
export function saveProject(input: NewProject): Project {
  requireUser();

  // The two ids are read once, here, and a value that is not an id is
  // refused before the hook is asked. Every line below uses these two
  // values and never the ones the browser sent.
  if (input.id !== undefined && !isId(input.id)) {
    throw new NotFoundError("No project has that id.");
  }

  const sent: NewProject = { ...input, clientId: checkedId(input.clientId, "A project's client") };
  const stored = sent.id === undefined ? null : readProject(sent.id);

  // An id no project has. A person the hook refuses is refused here as for
  // a project that is stored, so the answer does not say whether the id
  // names a project.
  if (sent.id !== undefined && stored === null) {
    authorize(WorkTasksAction.ManageProjects);

    throw new NotFoundError("No project has that id.");
  }

  const given = { clientId: sent.clientId };
  const about = stored === null ? given : { clientId: stored.clientId };

  // A change is asked about the stored project's client, and a project
  // that moves to another client about that client too.
  authorize(WorkTasksAction.ManageProjects, about);

  if (about.clientId !== given.clientId) {
    authorize(WorkTasksAction.ManageProjects, given);
  }

  const setsBudget = sent.budgetCents !== undefined && sent.budgetCents !== (stored?.budgetCents ?? null);
  const setsRate = sent.rateCents !== undefined && sent.rateCents !== (stored?.rateCents ?? null);

  if (setsBudget || setsRate) {
    authorize(WorkTasksAction.Bill, about);
  }

  if (stored === null || stored.clientId !== sent.clientId) {
    checkClientOffered(sent.clientId);
  }

  const saved = recordProject(sent);

  return allowed(WorkTasksAction.Bill, { clientId: saved.clientId }) ? saved : projectWithoutMoney(saved);
}
