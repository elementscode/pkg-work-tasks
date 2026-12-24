import { test, assert } from "@elements/app";
import projectLoad from "./pages/project";
import { Project } from "./pages/project/template";
import projectsLoad from "./pages/projects";
import { Projects } from "./pages/projects/template";
import taskLoad from "./pages/task";
import { Task } from "./pages/task/template";
import tasksLoad from "./pages/tasks";
import { Tasks } from "./pages/tasks/template";
import unbilledLoad from "./pages/unbilled";
import { Unbilled } from "./pages/unbilled/template";
import { recordProject } from "./projects";
import { recordTask } from "./tasks";
import { recordTime } from "./time";
import { ADA, HARBOR, RESPONSE, request, setUp } from "./test-data";

/* The addresses an app's pages pass to the templates. Each has a start no
   template writes. */
const LINKS = {
  tasks: "/y-tasks",
  projects: "/y-projects",
  task: (id: string) => `/y-task/${id}`,
  project: (id: string) => `/y-project/${id}`,
  client: (id: string) => `/y-client/${id}`,
  invoice: (id: string) => `/y-invoice/${id}`,
};

/* Every href of a page. */
function links(page: string): string[] {
  return [...page.matchAll(/href=['"]([^'"]*)['"]/g)].map((match) => match[1]);
}

/* A page without the comments the renderer leaves between pieces of text. */
function clean(page: string): string {
  return page.replace(/<!--.*?-->/g, "");
}

/* A project of Harbor Dental with one task and an hour of billable time. */
function work() {
  const website = recordProject({ clientId: HARBOR.id, name: "Website", rateCents: 20000 });
  const home = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page", assigneeUserId: ADA.id });

  recordTime({ taskId: home.id, userId: ADA.id, workedOn: "2026-12-21", minutes: 60 });

  return { website, home };
}

/* Checks the two renderings of one page: with addresses, the client and
   the project are links. With null, each name is still on the page and no
   link to a client or a project is. */
function namesWithoutLinks(withLinks: string, without: string, names: string[]): void {
  for (const name of names) {
    assert(withLinks.includes(name), `${name} is on the page with links`);
    assert(without.includes(`<span>${name}</span>`), `${name} is text on the page with null`);
  }

  assert(!links(without).some((href) => href.startsWith("/y-client/")), "null draws no link to a client");
  assert(!links(without).some((href) => href.startsWith("/y-project/")), "null draws no link to a project");
  assert(!links(without).includes(""), "no link is empty");
}

/*
 * A link member that is null is a page the app does not have. Each test
 * renders one page twice with the same data: once with the function, and
 * once with null in its place.
 */
test("links an app does not have", () => {
  test("the tasks list shows the client and the project as text", () => {
    setUp();

    const made = work();
    const data = tasksLoad(request({}, { view: "list" }), RESPONSE);
    const withLinks = clean(new Tasks({ data, links: LINKS }).toHtml());
    const without = clean(new Tasks({ data, links: { ...LINKS, client: null, project: null } }).toHtml());

    assert(links(withLinks).includes(`/y-client/${HARBOR.id}`), "a function links the client");
    assert(links(withLinks).includes(`/y-project/${made.website.id}`), "a function links the project");
    assert(links(without).includes(`/y-task/${made.home.id}`), "the task is still a link");
    namesWithoutLinks(withLinks, without, ["Harbor Dental", "Website"]);
  });

  test("the task page shows the client and the project as text", () => {
    setUp();

    const made = work();
    const data = taskLoad(request({ id: made.home.id }), RESPONSE);
    const withLinks = clean(new Task({ data, links: LINKS }).toHtml());
    const without = clean(new Task({ data, links: { ...LINKS, client: null, project: null } }).toHtml());

    assert(links(withLinks).includes(`/y-client/${HARBOR.id}`), "a function links the client");
    assert(links(withLinks).includes(`/y-project/${made.website.id}`), "a function links the project");
    assert(links(without).includes("/y-tasks"), "the back link is still drawn");
    namesWithoutLinks(withLinks, without, ["Harbor Dental", "Website"]);
  });

  test("the projects page shows the client as text", () => {
    setUp();

    const made = work();
    const data = projectsLoad(request(), RESPONSE);
    const withLinks = clean(new Projects({ data, links: LINKS }).toHtml());
    const without = clean(new Projects({ data, links: { ...LINKS, client: null } }).toHtml());

    assert(links(withLinks).includes(`/y-client/${HARBOR.id}`), "a function links the client");
    assert(links(without).includes(`/y-project/${made.website.id}`), "the project is still a link");
    assert(without.includes("<span>Harbor Dental</span>"), "the client is text on the page with null");
    assert(!links(without).some((href) => href.startsWith("/y-client/")), "null draws no link to a client");
  });

  test("the project page shows the client as text", () => {
    setUp();

    const made = work();
    const data = projectLoad(request({ id: made.website.id }), RESPONSE);
    const withLinks = clean(new Project({ data, links: LINKS }).toHtml());
    const without = clean(new Project({ data, links: { ...LINKS, client: null } }).toHtml());

    assert(links(withLinks).includes(`/y-client/${HARBOR.id}`), "a function links the client");
    assert(links(without).includes("/y-projects"), "the back link is still drawn");
    assert(without.includes("<span>Harbor Dental</span>"), "the client is text on the page with null");
    assert(!links(without).some((href) => href.startsWith("/y-client/")), "null draws no link to a client");
  });

  test("the unbilled page shows the client and the project as text, and keeps Create invoice with no invoice page", () => {
    setUp({ createInvoice: () => "INV-0001" });

    const made = work();
    const data = unbilledLoad(request(), RESPONSE);
    const withLinks = clean(new Unbilled({ data, links: LINKS }).toHtml());
    const without = clean(new Unbilled({ data, links: { ...LINKS, client: null, project: null, invoice: null } }).toHtml());

    assert(links(withLinks).includes(`/y-client/${HARBOR.id}`), "a function links the client");
    assert(links(withLinks).includes(`/y-project/${made.website.id}`), "a function links the project");
    assert(withLinks.includes("Create invoice"), "the action is drawn with an invoice page");
    assert(without.includes("Create invoice"), "the action is drawn with no invoice page");
    assert(links(without).includes(`/y-task/${made.home.id}`), "the task is still a link");
    assert(!links(without).some((href) => href.startsWith("/y-invoice/")), "null draws no link to an invoice");
    namesWithoutLinks(withLinks, without, ["Harbor Dental", "Website"]);
  });
});
