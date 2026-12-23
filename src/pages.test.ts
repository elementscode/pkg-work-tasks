import { NotFoundError, test, assert, equal, throws } from "@elements/app";
import { ProjectStatus, TaskStatus, WorkTasksAction, addDays, localDay, weekStart } from "./models";
import projectLoad from "./pages/project";
import { Project } from "./pages/project/template";
import projectsLoad from "./pages/projects";
import { Projects, budgetText, projectsUrl } from "./pages/projects/template";
import taskLoad from "./pages/task";
import { Task, taskUrl } from "./pages/task/template";
import tasksLoad from "./pages/tasks";
import { Tasks, tasksUrl } from "./pages/tasks/template";
import timeLoad from "./pages/time";
import { Time } from "./pages/time/template";
import unbilledLoad from "./pages/unbilled";
import { Unbilled } from "./pages/unbilled/template";
import { recordProject } from "./projects";
import { recordTask } from "./tasks";
import { recordTime } from "./time";
import { markBilled } from "./unbilled";
import { ADA, BEN, HARBOR, LINE_ONE, NORTHWIND, NO_ID, RESPONSE, allowOnly, request, setUp } from "./test-data";

const PATHS = { path: "/w", clientPath: "/c" };

const TODAY = localDay(new Date());

const MONDAY = weekStart(TODAY);

/* Every href of a page. */
function links(page: string): string[] {
  return [...page.matchAll(/href=['"]([^'"]*)['"]/g)].map((match) => match[1]);
}

/* Checks that every link of a page starts with the work path or the
   clients path the app configured. */
function linksStartWithPaths(page: string): void {
  const all = links(page);

  assert(all.length > 0, "the page has links");

  for (const href of all) {
    assert(href.startsWith("/w/") || href.startsWith("/c/"), `${href} starts with a configured path`);
  }
}

/* A project with a budget, three tasks and time this week, some billed. */
function work() {
  const website = recordProject({ clientId: HARBOR.id, name: "Website", budgetCents: 6000000, rateCents: 20000 });
  const home = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page", assigneeUserId: ADA.id, dueOn: "2026-01-05" });
  const about = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "About page", status: TaskStatus.Doing, assigneeUserId: BEN.id });
  const catalog = recordTask({ clientId: NORTHWIND.id, title: "Catalog", status: TaskStatus.Done });
  const billed = recordTime({ taskId: home.id, userId: ADA.id, workedOn: MONDAY, minutes: 90, note: "Layout" });
  const open = recordTime({ taskId: home.id, userId: ADA.id, workedOn: addDays(MONDAY, 1), minutes: 60 });
  const bens = recordTime({ taskId: catalog.id, userId: BEN.id, workedOn: "2026-01-02", minutes: 120 });

  markBilled([billed.id], LINE_ONE);

  return { website, home, about, catalog, billed, open, bens };
}

test("pages", () => {
  test("the tasks page loads the open tasks and the done ones, and its links start with the path", () => {
    setUp({}, PATHS);

    const made = work();
    const data = tasksLoad(request(), RESPONSE);

    equal(data.title, "Tasks");
    equal(data.path, "/w");
    equal(data.tasks.map((task) => task.id), [made.home.id, made.about.id, made.catalog.id]);
    equal(data.filter, { client: "", project: "", assignee: "" });
    equal(data.canManage, true);
    equal(data.currentUserId, ADA.id);
    equal(data.projects.map((project) => project.name), ["Website"]);

    const page = new Tasks({ data }).toHtml();

    assert(page.includes(">Tasks</h1>"), "the page has its heading");
    assert(links(page).includes(`/w/tasks/${made.home.id}`), "a card links to its task");
    assert(page.includes("Harbor Dental · Website"), "a card names its client and project");
    assert(page.includes("Past due"), "a late task is marked");
    assert(page.includes("1.5 h") || page.includes("2.5 h"), "a card has its hours");
    assert(page.includes("What needs doing"), "the quick add is shown");
    linksStartWithPaths(page);
  });

  test("the tasks page reads client, project and assignee from the query", () => {
    setUp({}, PATHS);

    const made = work();
    const ids = (query: Record<string, string>) => tasksLoad(request({}, query), RESPONSE).tasks.map((task) => task.id);

    equal(ids({ client: NORTHWIND.id }), [made.catalog.id]);
    equal(ids({ project: made.website.id }), [made.home.id, made.about.id]);
    equal(ids({ assignee: BEN.id }), [made.about.id]);
    equal(ids({ assignee: "me" }), [made.home.id]);
    equal(ids({ client: HARBOR.id, assignee: "me" }), [made.home.id]);
    equal(ids({ client: "harbor" }).length, 3);
    equal(tasksLoad(request({}, { assignee: "me", client: "x" }), RESPONSE).filter, { client: "", project: "", assignee: "me" });

    setUp({ currentUserId: () => null }, PATHS);

    equal(ids({ assignee: "me" }), []);
  });

  test("the Done column holds the 20 tasks finished last", () => {
    setUp({}, PATHS);

    for (let index = 0; index < 22; index++) {
      recordTask({ clientId: HARBOR.id, title: `Finished ${index}`, status: TaskStatus.Done });
    }

    const data = tasksLoad(request(), RESPONSE);

    equal(data.tasks.length, 20);
    equal(data.doneShown, 20);
  });

  test("a link to a filtered page carries the filter, the view and the page", () => {
    const mine = { client: HARBOR.id, project: "", assignee: "me" };

    equal(tasksUrl("/w", { client: "", project: "", assignee: "" }), "/w/tasks");
    equal(tasksUrl("/w", mine), `/w/tasks?client=${HARBOR.id}&assignee=me`);
    equal(tasksUrl("/w", mine, "list", 3), `/w/tasks?view=list&client=${HARBOR.id}&assignee=me&page=3`);
    equal(projectsUrl("/w", { client: "", status: "" }), "/w/projects");
    equal(projectsUrl("/w", { client: HARBOR.id, status: "onHold" }), `/w/projects?client=${HARBOR.id}&status=onHold`);
    equal(projectsUrl("/w", { client: "", status: "done" }, 2), "/w/projects?status=done&page=2");
    equal(taskUrl("/w", NO_ID), `/w/tasks/${NO_ID}`);
    equal(taskUrl("/w", NO_ID, 2), `/w/tasks/${NO_ID}?page=2`);
  });

  test("the list of tasks reads one page of every task, done ones included", () => {
    setUp({}, PATHS);

    for (let index = 0; index < 52; index++) {
      recordTask({ clientId: HARBOR.id, title: `Finished ${index}`, status: TaskStatus.Done });
    }

    const open = recordTask({ clientId: NORTHWIND.id, title: "Open" });
    const first = tasksLoad(request({}, { view: "list" }), RESPONSE);
    const second = tasksLoad(request({}, { view: "list", page: "2" }), RESPONSE);

    equal([first.view, first.page, first.pageSize, first.total], ["list", 1, 50, 53]);
    equal(first.tasks.length, 50);
    equal(first.tasks[0].id, open.id);
    equal([second.page, second.tasks.length], [2, 3]);
    equal(first.tasks.concat(second.tasks).map((task) => task.id).filter((id, at, ids) => ids.indexOf(id) !== at), []);

    // A page past the last one shows the last, and text that is no page is page 1.
    equal(tasksLoad(request({}, { view: "list", page: "9" }), RESPONSE).page, 2);
    equal(tasksLoad(request({}, { view: "list", page: "x" }), RESPONSE).page, 1);
    equal(tasksLoad(request({}, { view: "list", client: NORTHWIND.id }), RESPONSE).total, 1);
    equal(tasksLoad(request({}, { view: "grid" }), RESPONSE).view, "board");

    const page = new Tasks({ data: second }).toHtml();

    assert(links(page).includes("/w/tasks?view=list"), "the first page of the list is linked");
    assert(!page.includes("What needs doing"), "the list has no quick add");
  });

  test("without ManageTasks the board has no quick add", () => {
    allowOnly([WorkTasksAction.Read], {});
    work();

    const data = tasksLoad(request(), RESPONSE);
    const page = new Tasks({ data }).toHtml();

    equal(data.canManage, false);
    equal(data.tasks.map((task) => task.rateCents), [null, null, null]);
    assert(!page.includes("What needs doing"), "the quick add is not on the page");
    assert(page.includes("Home page"), "the cards are");
  });

  test("the task page loads one task with its time, and its links start with the path", () => {
    setUp({}, PATHS);

    const made = work();
    const data = taskLoad(request({ id: made.home.id }), RESPONSE);

    equal(data.title, "Home page");
    equal(data.task.minutes, 150);
    equal(data.task.projectName, "Website");
    equal(data.entries.map((entry) => entry.id), [made.open.id, made.billed.id]);
    equal(data.entries.map((entry) => entry.amountCents), [20000, 30000]);
    equal(data.projects.map((project) => project.name), ["Website"]);
    equal([data.canBill, data.canManage, data.canLogTime], [true, true, true]);

    const page = new Task({ data }).toHtml();

    equal([data.page, data.pageSize, data.entryTotal], [1, 25, 2]);
    assert(page.includes(">Home page</h1>"), "the page is headed by the task");
    assert(links(page).includes(`/c/${HARBOR.id}`), "the client links to the clients path");
    assert(links(page).includes(`/w/projects/${made.website.id}`), "the project links to its page");
    assert(links(page).includes("/w/tasks"), "the page links back to the board");
    assert(page.includes("Billed") && page.includes("Unbilled"), "each entry says whether it is billed");
    assert(page.includes("$300.00") && page.includes("$200.00"), "amounts are shown with the Bill action");
    assert(page.includes("Log time"), "the log form is shown");
    linksStartWithPaths(page);
  });

  test("without the Bill action the task page has no rates and no amounts", () => {
    allowOnly([WorkTasksAction.Read, WorkTasksAction.LogTime], {});

    const made = work();
    const data = taskLoad(request({ id: made.home.id }), RESPONSE);

    equal(data.canBill, false);
    equal(data.canManage, false);
    equal(data.canLogTime, true);
    equal(data.task.rateCents, null);
    equal(data.entries.map((entry) => [entry.rateCents, entry.amountCents]), [[0, 0], [0, 0]]);
    equal(data.clients.map((client) => client.defaultRateCents), [0, 0]);

    const page = new Task({ data }).toHtml();

    assert(!page.includes("$"), "no dollar amount is on the page");
    assert(!page.includes("Hourly rate"), "the rate field is not on the page");
    assert(page.includes("1.5 h"), "hours are still shown");
  });

  test("the task page refuses an id that names no task", () => {
    setUp({}, PATHS);

    assert(throws(() => taskLoad(request({ id: NO_ID }), RESPONSE)) instanceof NotFoundError, "an unknown id");
    assert(throws(() => taskLoad(request({ id: "home" }), RESPONSE)) instanceof NotFoundError, "text that is no id");
    assert(throws(() => taskLoad(request(), RESPONSE)) instanceof NotFoundError, "no id");
  });

  test("the projects page lists each project with its budget used, and its links start with the path", () => {
    setUp({}, PATHS);

    const made = work();

    recordProject({ clientId: NORTHWIND.id, name: "Audit", status: ProjectStatus.OnHold });

    const data = projectsLoad(request(), RESPONSE);

    equal(data.title, "Projects");
    equal(data.projects.map((project) => project.name), ["Audit", "Website"]);
    equal(data.projects[1].amountCents, 50000);
    equal(data.projects[1].openTaskCount, 2);
    equal(budgetText(data.projects[1], "USD"), "$500 of $60,000");
    equal([data.canBill, data.canManage], [true, true]);

    const page = new Projects({ data }).toHtml();

    equal([data.page, data.pageSize, data.total], [1, 50, 2]);
    assert(page.includes(">Projects</h1>"), "the page has its heading");
    assert(links(page).includes(`/w/projects/${made.website.id}`), "a project links to its page");
    assert(links(page).includes(`/c/${NORTHWIND.id}`), "a client links to the clients path");
    assert(page.includes("$500 of $60,000"), "the budget used is written out");
    assert(page.includes("On hold"), "the status is named");
    assert(page.includes("Add a project"), "the form is shown");
    linksStartWithPaths(page);
  });

  test("the projects page reads client and status from the query", () => {
    setUp({}, PATHS);
    work();
    recordProject({ clientId: NORTHWIND.id, name: "Audit", status: ProjectStatus.OnHold });

    const names = (query: Record<string, string>) => projectsLoad(request({}, query), RESPONSE).projects.map((each) => each.name);

    equal(names({ client: HARBOR.id }), ["Website"]);
    equal(names({ status: "onHold" }), ["Audit"]);
    equal(names({ status: "archived" }), ["Audit", "Website"]);
    equal(projectsLoad(request({}, { status: "archived", client: "x" }), RESPONSE).filter, { client: "", status: "" });
  });

  test("the projects page reads one page of projects by name, and the project page the latest time", () => {
    setUp({}, PATHS);

    for (let index = 0; index < 52; index++) {
      recordProject({ clientId: HARBOR.id, name: `Project ${String(index).padStart(2, "0")}` });
    }

    const first = projectsLoad(request(), RESPONSE);
    const second = projectsLoad(request({}, { page: "2" }), RESPONSE);

    equal([first.page, first.total, first.projects.length], [1, 52, 50]);
    equal(first.projects[0].name, "Project 00");
    equal(second.projects.map((project) => project.name), ["Project 50", "Project 51"]);
    equal(projectsLoad(request({}, { page: "7" }), RESPONSE).page, 2);
    equal(projectsLoad(request({}, { client: NORTHWIND.id }), RESPONSE).total, 0);

    const task = recordTask({ clientId: HARBOR.id, projectId: first.projects[0].id, title: "Plan" });

    for (let index = 0; index < 27; index++) {
      recordTime({ taskId: task.id, userId: ADA.id, workedOn: addDays("2026-01-01", index), minutes: 30 });
    }

    const project = projectLoad(request({ id: first.projects[0].id }), RESPONSE);

    equal([project.entries.length, project.entryTotal], [20, 27]);
    equal(project.entries[0].workedOn, "2026-01-27");

    const time = taskLoad(request({ id: task.id }, { page: "2" }), RESPONSE);

    equal([time.page, time.entries.length, time.entryTotal], [2, 2, 27]);
    equal(time.entries.map((entry) => entry.workedOn), ["2026-01-02", "2026-01-01"]);
    equal(taskLoad(request({ id: task.id }, { page: "5" }), RESPONSE).page, 2);
  });

  test("without the Bill action the projects page shows hours and no money", () => {
    allowOnly([WorkTasksAction.Read], {});
    work();

    const data = projectsLoad(request(), RESPONSE);

    equal(data.canBill, false);
    equal(data.canManage, false);
    equal(data.projects.map((each) => [each.budgetCents, each.rateCents, each.amountCents]), [[null, null, 0]]);

    const page = new Projects({ data }).toHtml();

    assert(!page.includes("$"), "no dollar amount is on the page");
    assert(!page.includes("Add a project"), "the form is not on the page");
    assert(page.includes("2.5 h"), "hours are still shown");
  });

  test("the project page loads one project with its tasks and time, and its links start with the path", () => {
    setUp({}, PATHS);

    const made = work();
    const data = projectLoad(request({ id: made.website.id }), RESPONSE);

    equal(data.title, "Website");
    equal(data.project.minutes, 150);
    equal(data.project.amountCents, 50000);
    equal(data.tasks.map((task) => task.id), [made.home.id, made.about.id]);
    equal(data.entries.map((entry) => entry.id), [made.open.id, made.billed.id]);
    equal(data.projects.map((project) => project.id), [made.website.id]);

    const page = new Project({ data }).toHtml();

    equal([data.entriesShown, data.entryTotal, data.doneShown], [20, 2, 20]);
    assert(page.includes(">Website</h1>"), "the page is headed by the project");
    assert(links(page).includes(`/c/${HARBOR.id}`), "the client links to the clients path");
    assert(links(page).includes("/w/projects"), "the page links back to the projects");
    assert(links(page).includes(`/w/tasks/${made.home.id}`), "a task links to its page");
    assert(page.includes("$500 of $60,000"), "the budget used is written out");
    assert(page.includes("Budget used"), "the stat cards are shown");
    linksStartWithPaths(page);

    assert(throws(() => projectLoad(request({ id: NO_ID }), RESPONSE)) instanceof NotFoundError, "an unknown id");
  });

  test("the time page loads the current user's week, and its links start with the path", () => {
    setUp({}, PATHS);

    const made = work();
    const data = timeLoad(request(), RESPONSE);

    equal(data.title, "Time");
    equal(data.weekStartsOn, MONDAY);
    equal(data.today, TODAY);
    equal(data.userId, ADA.id);
    equal(data.userName, "Ada Park");
    equal(data.entries.map((entry) => entry.id).sort(), [made.billed.id, made.open.id].sort());
    equal(data.tasks.map((task) => [task.title, task.mine]), [["Home page", true], ["About page", false]]);
    equal(data.weekTargetMinutes, 2400);

    const page = new Time({ data }).toHtml();

    assert(page.includes(">Time</h1>"), "the page has its heading");
    assert(links(page).includes(`/w/time?week=${addDays(MONDAY, -7)}`), "the previous week is linked");
    assert(links(page).includes(`/w/time?week=${addDays(MONDAY, 7)}`), "the next week is linked");
    assert(links(page).includes(`/w/tasks/${made.home.id}`), "an entry links to its task");
    assert(page.includes("Harbor Dental: Home page"), "a task is labeled with its client");
    assert(page.includes("Billed"), "a billed entry is marked");
    assert(page.includes("2.5 h"), "the week's total is shown");
    assert(page.includes("6%"), "150 billable minutes of 2400 is 6%");
    assert((page.match(/work-tasks-time-day /g) ?? []).length + (page.match(/work-tasks-time-day'/g) ?? []).length >= 7, "seven days");
    linksStartWithPaths(page);
  });

  test("the time page reads the week from the query, from any day of it", () => {
    setUp({}, { ...PATHS, weekTargetMinutes: 1800 });

    const made = work();
    const data = timeLoad(request({}, { week: "2026-01-03" }), RESPONSE);

    equal(data.weekStartsOn, "2025-12-29");
    equal(data.entries, []);
    equal(data.weekTargetMinutes, 1800);
    equal(timeLoad(request({}, { week: "next" }), RESPONSE).weekStartsOn, MONDAY);

    setUp({ currentUserId: () => BEN.id }, PATHS);

    equal(timeLoad(request({}, { week: "2026-01-02" }), RESPONSE).entries.map((entry) => entry.id), [made.bens.id]);
  });

  test("with nobody signed in, the time page says so", () => {
    setUp({ currentUserId: undefined }, PATHS);
    work();

    const data = timeLoad(request(), RESPONSE);

    equal(data.userId, null);
    equal(data.entries, []);
    assert(new Time({ data }).toHtml().includes("Nobody is signed in."), "the page says nobody is signed in");
  });

  test("the unbilled page lists each client's unbilled time with its lines, and its links start with the path", () => {
    setUp({ createInvoice: () => "/invoices/1" }, PATHS);

    const made = work();
    const data = unbilledLoad(request(), RESPONSE);

    equal(data.title, "Unbilled");
    equal(data.canCreateInvoice, true);
    equal(data.rows.map((row) => [row.clientId, row.minutes, row.amountCents]), [
      [NORTHWIND.id, 120, 24000],
      [HARBOR.id, 60, 20000],
    ]);
    equal(data.rows[1].lines.map((line) => line.entryIds), [[made.open.id]]);

    const page = new Unbilled({ data }).toHtml();

    assert(page.includes(">Unbilled</h1>"), "the page has its heading");
    assert(links(page).includes(`/c/${NORTHWIND.id}`), "a client links to the clients path");
    assert(links(page).includes(`/w/tasks/${made.home.id}`), "a line links to its task");
    assert(page.includes("Northwind Supply"), "the client is named");
    assert(page.includes("$440.00"), "the grand total is shown");
    assert(page.includes("Create invoice"), "the action is shown");
    assert(!page.includes("createInvoice hook"), "the hook note is not shown");
    linksStartWithPaths(page);
  });

  test("with no createInvoice hook the unbilled page has no action and says what the hook is for", () => {
    setUp({}, PATHS);
    work();

    const data = unbilledLoad(request(), RESPONSE);
    const page = new Unbilled({ data }).toHtml();

    equal(data.canCreateInvoice, false);
    assert(!page.includes("Create invoice"), "there is no action");
    assert(page.includes("createInvoice hook"), "the page says what the hook is for");
  });

  test("with nothing unbilled, the unbilled page says so", () => {
    setUp({}, PATHS);

    const data = unbilledLoad(request(), RESPONSE);

    equal(data.rows, []);
    assert(new Unbilled({ data }).toHtml().includes("Nothing is waiting to be billed."), "the empty state");
  });

  test("with no clients hook the pages show the start of a client's id", () => {
    setUp({ clients: undefined, users: undefined }, PATHS);
    work();

    const page = new Tasks({ data: tasksLoad(request(), RESPONSE) }).toHtml();

    assert(page.includes("11111111 · Website"), "the id stands in for the name");
  });
});
