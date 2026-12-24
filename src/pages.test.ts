import { NotFoundError, test, assert, equal, throws } from "@elements/app";
import { ProjectStatus, TaskStatus, WorkTasksAction, addDays, localDay, weekStart } from "./models";
import projectLoad from "./pages/project";
import { Project } from "./pages/project/template";
import projectsLoad from "./pages/projects";
import { Projects, budgetText, projectsQuery } from "./pages/projects/template";
import taskLoad from "./pages/task";
import { Task } from "./pages/task/template";
import tasksLoad from "./pages/tasks";
import { Tasks, tasksQuery } from "./pages/tasks/template";
import timeLoad from "./pages/time";
import { Time } from "./pages/time/template";
import unbilledLoad from "./pages/unbilled";
import { Unbilled } from "./pages/unbilled/template";
import { recordProject } from "./projects";
import { recordTask } from "./tasks";
import { recordTime } from "./time";
import { markBilled } from "./unbilled";
import { ADA, BEN, HARBOR, LINE_ONE, NORTHWIND, NO_ID, RESPONSE, allowOnly, request, setUp } from "./test-data";

/* The addresses an app's pages pass to the templates. Each has a start no
   template writes, so a link that did not come from them shows. */
const LINKS = {
  tasks: "/x-tasks",
  projects: "/x-projects",
  task: (id: string) => `/x-task/${id}`,
  project: (id: string) => `/x-project/${id}`,
  client: (id: string) => `/x-client/${id}`,
  invoice: (id: string) => `/x-invoice/${id}`,
};

const TODAY = localDay(new Date());

const MONDAY = weekStart(TODAY);

/* Every href of a page. */
function links(page: string): string[] {
  return [...page.matchAll(/href=['"]([^'"]*)['"]/g)].map((match) => match[1]);
}

/* Every address a form of a page is sent to. */
function actions(page: string): string[] {
  return [...page.matchAll(/action=['"]([^'"]*)['"]/g)].map((match) => match[1]);
}

/* Checks that every link of a page is one the app passed in LINKS, or is
   relative to the page: a query that starts with ? or a fragment that
   starts with #. A form is sent to a fragment of its own page. */
function linksComeFromLinks(page: string): void {
  const all = links(page);

  assert(all.length > 0, "the page has links");

  for (const href of all) {
    assert(
      href.startsWith("/x-") || href.startsWith("?") || href.startsWith("#"),
      `${href} comes from links or is relative to the page`,
    );
  }

  for (const action of actions(page)) {
    assert(action.startsWith("#"), `the form's action ${action} is a fragment of the page`);
  }
}

/* The select of the assignee filter, with its options. */
function assigneeSelect(page: string): string {
  const from = page.indexOf("Every assignee");

  return page.slice(page.lastIndexOf("<select", from), page.indexOf("</select>", from));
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
  test("the tasks page loads the open tasks and the done ones, and its links come from links", () => {
    setUp();

    const made = work();
    const data = tasksLoad(request(), RESPONSE);

    equal(data.title, "Tasks");
    equal(data.tasks.map((task) => task.id), [made.home.id, made.about.id, made.catalog.id]);
    equal(data.filter, { client: "", project: "", assignee: "" });
    equal(data.canManage, true);
    equal(data.currentUserId, ADA.id);
    equal(data.projects.map((project) => project.name), ["Website"]);

    const page = new Tasks({ data, links: LINKS }).toHtml();

    assert(page.includes(">Tasks</h1>"), "the page has its heading");
    assert(links(page).includes(`/x-task/${made.home.id}`), "a card links to its task");
    assert(links(page).includes("?view=list"), "the list is a query on the tasks page");
    equal(actions(page), ["#work-tasks-list"]);
    assert(page.includes("Harbor Dental · Website"), "a card names its client and project");
    assert(page.includes("Past due"), "a late task is marked");
    assert(page.includes("1.5 h") || page.includes("2.5 h"), "a card has its hours");
    assert(page.includes("What needs doing"), "the quick add is shown");
    linksComeFromLinks(page);
  });

  test("the tasks page reads client, project and assignee from the query", () => {
    setUp();

    const made = work();
    const ids = (query: Record<string, string>) => tasksLoad(request({}, query), RESPONSE).tasks.map((task) => task.id);

    equal(ids({ client: NORTHWIND.id }), [made.catalog.id]);
    equal(ids({ project: made.website.id }), [made.home.id, made.about.id]);
    equal(ids({ assignee: BEN.id }), [made.about.id]);
    equal(ids({ assignee: "me" }), [made.home.id]);
    equal(ids({ client: HARBOR.id, assignee: "me" }), [made.home.id]);
    equal(ids({ client: "harbor" }).length, 3);
    equal(tasksLoad(request({}, { assignee: "me", client: "x" }), RESPONSE).filter, { client: "", project: "", assignee: "me" });

    setUp({ currentUserId: () => null });

    equal(ids({ assignee: "me" }), []);
  });

  test("the Done column holds the 20 tasks finished last", () => {
    setUp();

    for (let index = 0; index < 22; index++) {
      recordTask({ clientId: HARBOR.id, title: `Finished ${index}`, status: TaskStatus.Done });
    }

    const data = tasksLoad(request(), RESPONSE);

    equal(data.tasks.length, 20);
    equal(data.doneShown, 20);
  });

  test("a link to a filtered page carries the filter, the view and the page", () => {
    const mine = { client: HARBOR.id, project: "", assignee: "me" };

    equal(tasksQuery({ client: "", project: "", assignee: "" }), "?");
    equal(tasksQuery(mine), `?client=${HARBOR.id}&assignee=me`);
    equal(tasksQuery(mine, "list", 3), `?view=list&client=${HARBOR.id}&assignee=me&page=3`);
    equal(projectsQuery({ client: "", status: "" }), "?");
    equal(projectsQuery({ client: HARBOR.id, status: "onHold" }), `?client=${HARBOR.id}&status=onHold`);
    equal(projectsQuery({ client: "", status: "done" }, 2), "?status=done&page=2");
  });

  test("the list of tasks reads one page of every task, done ones included", () => {
    setUp();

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

    const page = new Tasks({ data: second, links: LINKS }).toHtml();

    assert(links(page).includes("?view=list#work-tasks-list"), "the first page of the list is linked");
    assert(links(page).includes(`/x-client/${HARBOR.id}`), "a row links to its client");
    linksComeFromLinks(page);
    assert(!page.includes("What needs doing"), "the list has no quick add");
  });

  test("without ManageTasks the board has no quick add", () => {
    allowOnly([WorkTasksAction.Read], {});
    work();

    const data = tasksLoad(request(), RESPONSE);
    const page = new Tasks({ data, links: LINKS }).toHtml();

    equal(data.canManage, false);
    equal(data.tasks.map((task) => task.rateCents), [null, null, null]);
    assert(!page.includes("What needs doing"), "the quick add is not on the page");
    assert(page.includes("Home page"), "the cards are");
  });

  test("the task page loads one task with its time, and its links come from links", () => {
    setUp();

    const made = work();
    const data = taskLoad(request({ id: made.home.id }), RESPONSE);

    equal(data.title, "Home page");
    equal(data.task.minutes, 150);
    equal(data.task.projectName, "Website");
    equal(data.entries.map((entry) => entry.id), [made.open.id, made.billed.id]);
    equal(data.entries.map((entry) => entry.amountCents), [20000, 30000]);
    equal(data.projects.map((project) => project.name), ["Website"]);
    equal([data.canBill, data.canManage, data.canLogTime], [true, true, true]);

    const page = new Task({ data, links: LINKS }).toHtml();

    equal([data.page, data.pageSize, data.entryTotal], [1, 25, 2]);
    assert(page.includes(">Home page</h1>"), "the page is headed by the task");
    assert(links(page).includes(`/x-client/${HARBOR.id}`), "the client links to the app's client page");
    assert(links(page).includes(`/x-project/${made.website.id}`), "the project links to its page");
    assert(links(page).includes("/x-tasks"), "the page links back to the board");
    assert(page.includes("Billed") && page.includes("Unbilled"), "each entry says whether it is billed");
    assert(page.includes("$300.00") && page.includes("$200.00"), "amounts are shown with the Bill action");
    assert(page.includes("Log time"), "the log form is shown");
    linksComeFromLinks(page);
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

    const page = new Task({ data, links: LINKS }).toHtml();

    assert(!page.includes("$"), "no dollar amount is on the page");
    assert(!page.includes("Hourly rate"), "the rate field is not on the page");
    assert(page.includes("1.5 h"), "hours are still shown");
  });

  test("the task page refuses an id that names no task", () => {
    setUp();

    assert(throws(() => taskLoad(request({ id: NO_ID }), RESPONSE)) instanceof NotFoundError, "an unknown id");
    assert(throws(() => taskLoad(request({ id: "home" }), RESPONSE)) instanceof NotFoundError, "text that is no id");
    assert(throws(() => taskLoad(request(), RESPONSE)) instanceof NotFoundError, "no id");
  });

  test("the projects page lists each project with its budget used, and its links come from links", () => {
    setUp();

    const made = work();

    recordProject({ clientId: NORTHWIND.id, name: "Audit", status: ProjectStatus.OnHold });

    const data = projectsLoad(request(), RESPONSE);

    equal(data.title, "Projects");
    equal(data.projects.map((project) => project.name), ["Audit", "Website"]);
    equal(data.projects[1].amountCents, 50000);
    equal(data.projects[1].openTaskCount, 2);
    equal(budgetText(data.projects[1], "USD"), "$500 of $60,000");
    equal([data.canBill, data.canManage], [true, true]);

    const page = new Projects({ data, links: LINKS }).toHtml();

    equal([data.page, data.pageSize, data.total], [1, 50, 2]);
    assert(page.includes(">Projects</h1>"), "the page has its heading");
    assert(links(page).includes(`/x-project/${made.website.id}`), "a project links to its page");
    assert(links(page).includes(`/x-client/${NORTHWIND.id}`), "a client links to the app's client page");
    equal(actions(page), ["#work-tasks-projects-list"]);
    assert(page.includes("$500 of $60,000"), "the budget used is written out");
    assert(page.includes("On hold"), "the status is named");
    assert(page.includes("Add a project"), "the form is shown");
    linksComeFromLinks(page);
  });

  test("the projects page reads client and status from the query", () => {
    setUp();
    work();
    recordProject({ clientId: NORTHWIND.id, name: "Audit", status: ProjectStatus.OnHold });

    const names = (query: Record<string, string>) => projectsLoad(request({}, query), RESPONSE).projects.map((each) => each.name);

    equal(names({ client: HARBOR.id }), ["Website"]);
    equal(names({ status: "onHold" }), ["Audit"]);
    equal(names({ status: "archived" }), ["Audit", "Website"]);
    equal(projectsLoad(request({}, { status: "archived", client: "x" }), RESPONSE).filter, { client: "", status: "" });

    const filtered = new Projects({
      data: projectsLoad(request({}, { status: "onHold" }), RESPONSE),
      links: LINKS,
    }).toHtml();

    assert(links(filtered).includes("?#work-tasks-projects-list"), "Clear filters is the page with no query");
    linksComeFromLinks(filtered);
  });

  test("the projects page reads one page of projects by name, and the project page the latest time", () => {
    setUp();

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

    const list = new Projects({ data: first, links: LINKS }).toHtml();

    assert(links(list).includes("?page=2#work-tasks-projects-list"), "the second page is a query on the page");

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

    const timePage = new Task({ data: time, links: LINKS }).toHtml();

    assert(links(timePage).includes("?#work-tasks-time-list"), "the first page of the time is the page with no query");
    linksComeFromLinks(timePage);
  });

  test("without the Bill action the projects page shows hours and no money", () => {
    allowOnly([WorkTasksAction.Read], {});
    work();

    const data = projectsLoad(request(), RESPONSE);

    equal(data.canBill, false);
    equal(data.canManage, false);
    equal(data.projects.map((each) => [each.budgetCents, each.rateCents, each.amountCents]), [[null, null, 0]]);

    const page = new Projects({ data, links: LINKS }).toHtml();

    assert(!page.includes("$"), "no dollar amount is on the page");
    assert(!page.includes("Add a project"), "the form is not on the page");
    assert(page.includes("2.5 h"), "hours are still shown");
  });

  test("the project page loads one project with its tasks and time, and its links come from links", () => {
    setUp();

    const made = work();
    const data = projectLoad(request({ id: made.website.id }), RESPONSE);

    equal(data.title, "Website");
    equal(data.project.minutes, 150);
    equal(data.project.amountCents, 50000);
    equal(data.tasks.map((task) => task.id), [made.home.id, made.about.id]);
    equal(data.entries.map((entry) => entry.id), [made.open.id, made.billed.id]);
    equal(data.projects.map((project) => project.id), [made.website.id]);

    const page = new Project({ data, links: LINKS }).toHtml();

    equal([data.entriesShown, data.entryTotal, data.doneShown], [20, 2, 20]);
    assert(page.includes(">Website</h1>"), "the page is headed by the project");
    assert(links(page).includes(`/x-client/${HARBOR.id}`), "the client links to the app's client page");
    assert(links(page).includes("/x-projects"), "the page links back to the projects");
    assert(links(page).includes(`/x-task/${made.home.id}`), "a task links to its page");
    assert(page.includes("$500 of $60,000"), "the budget used is written out");
    assert(page.includes("Budget used"), "the stat cards are shown");
    linksComeFromLinks(page);

    assert(throws(() => projectLoad(request({ id: NO_ID }), RESPONSE)) instanceof NotFoundError, "an unknown id");
  });

  test("the time page loads the current user's week, and its links come from links", () => {
    setUp();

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

    const page = new Time({ data, links: LINKS }).toHtml();

    assert(page.includes(">Time</h1>"), "the page has its heading");
    assert(links(page).includes(`?week=${addDays(MONDAY, -7)}`), "the previous week is linked");
    assert(links(page).includes(`?week=${addDays(MONDAY, 7)}`), "the next week is linked");
    assert(links(page).includes("?"), "this week is the page with no query");
    assert(links(page).includes(`/x-task/${made.home.id}`), "an entry links to its task");
    assert(page.includes("Harbor Dental: Home page"), "a task is labeled with its client");
    assert(page.includes("Billed"), "a billed entry is marked");
    assert(page.includes("2.5 h"), "the week's total is shown");
    assert(page.includes("6%"), "150 billable minutes of 2400 is 6%");
    assert((page.match(/work-tasks-time-day /g) ?? []).length + (page.match(/work-tasks-time-day'/g) ?? []).length >= 7, "seven days");
    linksComeFromLinks(page);
  });

  test("the time page reads the week from the query, from any day of it", () => {
    setUp({}, { weekTargetMinutes: 1800 });

    const made = work();
    const data = timeLoad(request({}, { week: "2026-01-03" }), RESPONSE);

    equal(data.weekStartsOn, "2025-12-29");
    equal(data.entries, []);
    equal(data.weekTargetMinutes, 1800);
    equal(timeLoad(request({}, { week: "next" }), RESPONSE).weekStartsOn, MONDAY);

    setUp({ currentUserId: () => BEN.id });

    equal(timeLoad(request({}, { week: "2026-01-02" }), RESPONSE).entries.map((entry) => entry.id), [made.bens.id]);
  });

  test("with nobody signed in, the time page says so", () => {
    setUp({ currentUserId: undefined });
    work();

    const data = timeLoad(request(), RESPONSE);

    equal(data.userId, null);
    equal(data.entries, []);
    assert(new Time({ data, links: LINKS }).toHtml().includes("Nobody is signed in."), "the page says nobody is signed in");
  });

  test("the unbilled page lists each client's unbilled time with its lines, and its links come from links", () => {
    setUp({ createInvoice: () => "INV-0001" });

    const made = work();
    const data = unbilledLoad(request(), RESPONSE);

    equal(data.title, "Unbilled");
    equal(data.canCreateInvoice, true);
    equal(data.rows.map((row) => [row.clientId, row.minutes, row.amountCents]), [
      [NORTHWIND.id, 120, 24000],
      [HARBOR.id, 60, 20000],
    ]);
    equal(data.rows[1].lines.map((line) => line.entryIds), [[made.open.id]]);

    const page = new Unbilled({ data, links: LINKS }).toHtml();

    assert(page.includes(">Unbilled</h1>"), "the page has its heading");
    assert(links(page).includes(`/x-client/${NORTHWIND.id}`), "a client links to the app's client page");
    assert(links(page).includes(`/x-task/${made.home.id}`), "a line links to its task");
    assert(links(page).includes(`/x-project/${made.website.id}`), "a line links to its project");
    assert(page.includes("Northwind Supply"), "the client is named");
    assert(page.includes("$440.00"), "the grand total is shown");
    assert(page.includes("Create invoice"), "the action is shown");
    assert(!page.includes("createInvoice hook"), "the hook note is not shown");
    linksComeFromLinks(page);
  });

  test("with no createInvoice hook the unbilled page has no action and says what the hook is for", () => {
    setUp();
    work();

    const data = unbilledLoad(request(), RESPONSE);
    const page = new Unbilled({ data, links: LINKS }).toHtml();

    equal(data.canCreateInvoice, false);
    assert(!page.includes("Create invoice"), "there is no action");
    assert(page.includes("createInvoice hook"), "the page says what the hook is for");
  });

  test("with nothing unbilled, the unbilled page says so", () => {
    setUp();

    const data = unbilledLoad(request(), RESPONSE);

    equal(data.rows, []);
    assert(new Unbilled({ data, links: LINKS }).toHtml().includes("Nothing is waiting to be billed."), "the empty state");
  });

  test("with no options the task pages use the words and the billing of a service business", () => {
    setUp();

    const made = work();
    const tasks = tasksLoad(request({}, { view: "list" }), RESPONSE);
    const task = taskLoad(request({ id: made.home.id }), RESPONSE);

    equal([tasks.words.client, tasks.words.area, tasks.billing], ["client", "Work", true]);
    equal([task.words.client, task.billing], ["client", true]);

    const board = new Tasks({ data: tasksLoad(request(), RESPONSE), links: LINKS }).toHtml();
    const list = new Tasks({ data: tasks, links: LINKS }).toHtml();
    const page = new Task({ data: task, links: LINKS }).toHtml();

    assert(board.includes("Every client") && board.includes("Choose a client"), "the board says client");
    assert(board.includes("Every project") && board.includes("No project"), "the board offers projects");
    assert(list.includes(">Client<") && list.includes(">Project<") && list.includes(">Hours<"), "the list's columns");
    assert(page.includes("Billable") && page.includes("Project") && page.includes("Log time"), "the task page");
  });

  test("with billing off and other words the task pages have no hours, Billable, Project or Client", () => {
    setUp();

    const call = recordTask({ clientId: HARBOR.id, title: "Call back", assigneeUserId: ADA.id });
    const shown = { words: { area: "Sales", client: "company", clients: "companies" }, billing: false };

    recordTime({ taskId: call.id, userId: ADA.id, workedOn: MONDAY, minutes: 90 });

    const boardData = tasksLoad(request(), RESPONSE, shown);
    const listData = tasksLoad(request({}, { view: "list" }), RESPONSE, shown);
    const taskData = taskLoad(request({ id: call.id }), RESPONSE, shown);

    equal([boardData.words.client, boardData.billing], ["company", false]);
    equal([taskData.billing, taskData.canBill, taskData.canLogTime], [false, false, false]);
    equal([taskData.entries, taskData.entryTotal, taskData.task.rateCents], [[], 0, null]);

    const pages = [
      new Tasks({ data: boardData, links: LINKS }).toHtml(),
      new Tasks({ data: listData, links: LINKS }).toHtml(),
      new Task({ data: taskData, links: LINKS }).toHtml(),
    ];

    for (const page of pages) {
      assert(page.includes("Call back"), "the task is on the page");

      for (const word of ["Client", " client", "Project", " project", "Billable", "Hours", "1.5 h", "Hourly", "Log time", "Time ·"]) {
        assert(!page.includes(word), `${word} is not on the page`);
      }
    }

    assert(pages[0].includes("Every company") && pages[0].includes("Choose a company"), "the board says company");
    assert(pages[0].includes(">Sales<"), "the label over the title is the app's");
    assert(pages[1].includes(">Company<"), "the list's column is Company");
  });

  test("a project shows its controls again in an app with billing off that has one", () => {
    setUp();
    work();

    const page = new Tasks({ data: tasksLoad(request(), RESPONSE, { billing: false }), links: LINKS }).toHtml();

    assert(page.includes("Every project"), "the project filter is offered when a project exists");
    assert(!page.includes(" h<"), "and no card has hours");
  });

  test("the assignee filter offers Me and leaves the reader out of the names", () => {
    setUp();
    work();

    const data = tasksLoad(request({}, { assignee: ADA.id }), RESPONSE);
    const page = new Tasks({ data, links: LINKS }).toHtml();
    const filter = assigneeSelect(page);

    equal(data.filter.assignee, "me");
    assert(filter.includes(">Me<") && filter.includes("Ben Ortiz"), "Me and the other people are offered");
    assert(!filter.includes("Ada Park"), "the reader's name is not offered a second time");

    setUp({ currentUserId: () => null });

    const signedOut = new Tasks({ data: tasksLoad(request(), RESPONSE), links: LINKS }).toHtml();
    const names = assigneeSelect(signedOut);

    assert(!names.includes(">Me<") && names.includes("Ada Park"), "with nobody signed in every name is offered");
  });

  test("with no clients hook the pages show the start of a client's id", () => {
    setUp({ clients: undefined, users: undefined });
    work();

    const page = new Tasks({ data: tasksLoad(request(), RESPONSE), links: LINKS }).toHtml();

    assert(page.includes("11111111 · Website"), "the id stands in for the name");
  });
});
