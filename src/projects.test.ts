import { NotFoundError, ValidationError, test, assert, equal, throws } from "@elements/app";
import { ProjectStatus, TaskStatus } from "./models";
import {
  findProject,
  listProjectOptions,
  listProjects,
  listProjectsPage,
  recordProject,
  saveProject,
} from "./projects";
import { recordTask } from "./tasks";
import { recordTime } from "./time";
import { ADA, HARBOR, NORTHWIND, NO_ID, project, setUp } from "./test-data";

function invalid(call: () => unknown, message: string): void {
  const err = throws(call);

  assert(err instanceof ValidationError, `threw ${err}`);
  equal(err.message, message);
}

test("projects", () => {
  test("saveProject adds a project with its defaults", () => {
    setUp();

    const saved = saveProject({ clientId: HARBOR.id, name: "  Website  " });

    equal(saved.name, "Website");
    equal(saved.clientId, HARBOR.id);
    equal(saved.status, ProjectStatus.Active);
    equal(saved.budgetCents, null);
    equal(saved.rateCents, null);
    equal(saved.startsOn, null);
    equal(saved.endsOn, null);
  });

  test("saveProject with an id changes what is given and keeps the rest", () => {
    setUp();

    const saved = saveProject({
      clientId: HARBOR.id,
      name: "Website",
      budgetCents: 6000000,
      rateCents: 17500,
      startsOn: "2026-12-01",
      endsOn: "2027-02-26",
    });

    const changed = saveProject({
      id: saved.id,
      clientId: HARBOR.id,
      name: "Website rebuild",
      status: ProjectStatus.OnHold,
      endsOn: null,
    });

    equal(changed.id, saved.id);
    equal(changed.name, "Website rebuild");
    equal(changed.status, ProjectStatus.OnHold);
    equal(changed.budgetCents, 6000000);
    equal(changed.rateCents, 17500);
    equal(changed.startsOn, "2026-12-01");
    equal(changed.endsOn, null);
  });

  test("saveProject refuses what the schema would refuse, with a message a person can read", () => {
    setUp();
    project("Website");

    invalid(() => saveProject({ clientId: HARBOR.id, name: " " }), "A project needs a name.");

    invalid(
      () => saveProject({ clientId: HARBOR.id, name: "website" }),
      "This client already has a project named website.",
    );

    invalid(
      () => saveProject({ clientId: HARBOR.id, name: "Audit", budgetCents: 0 }),
      "A budget must be a whole number of cents above zero.",
    );

    invalid(
      () => saveProject({ clientId: HARBOR.id, name: "Audit", rateCents: -1 }),
      "A rate must be a whole number of cents, zero or more.",
    );

    invalid(
      () => saveProject({ clientId: HARBOR.id, name: "Audit", startsOn: "2026-12-21", endsOn: "2026-12-20" }),
      "A project cannot end before it starts.",
    );

    invalid(
      () => saveProject({ clientId: HARBOR.id, name: "Audit", startsOn: "12/21/2026" }),
      "The start day must be a day such as 2026-12-21.",
    );

    invalid(
      () => saveProject({ clientId: NO_ID, name: "Audit" }),
      "No client that can be given work has that id.",
    );

    equal(listProjects().map((each) => each.name), ["Website"]);
  });

  test("the same name can be used again by the project that has it and by another client", () => {
    setUp();

    const website = project("Website");

    equal(saveProject({ id: website.id, clientId: HARBOR.id, name: "WEBSITE" }).name, "WEBSITE");
    equal(saveProject({ clientId: NORTHWIND.id, name: "Website" }).clientId, NORTHWIND.id);
  });

  test("a project with tasks stays with its client", () => {
    setUp();

    const website = project("Website");

    equal(saveProject({ id: website.id, clientId: NORTHWIND.id, name: "Website" }).clientId, NORTHWIND.id);

    recordTask({ clientId: NORTHWIND.id, projectId: website.id, title: "Home page" });

    invalid(
      () => saveProject({ id: website.id, clientId: HARBOR.id, name: "Website" }),
      "A project with tasks cannot move to another client.",
    );
  });

  test("recordProject takes any client id, for a seed that runs with no hooks", () => {
    setUp();

    equal(recordProject({ clientId: NO_ID, name: "Audit" }).clientId, NO_ID);
  });

  test("listProjects counts each project's tasks and adds up its time", () => {
    setUp();

    const website = recordProject({ clientId: HARBOR.id, name: "Website", rateCents: 20000 });
    const audit = project("Audit");
    const home = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page" });
    const about = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "About page", status: TaskStatus.Done });

    recordTime({ taskId: home.id, userId: ADA.id, workedOn: "2026-12-21", minutes: 90 });
    recordTime({ taskId: about.id, userId: ADA.id, workedOn: "2026-12-22", minutes: 20 });
    recordTime({ taskId: home.id, userId: ADA.id, workedOn: "2026-12-22", minutes: 30, billable: false });

    const listed = listProjects();

    equal(listed.map((each) => each.name), ["Audit", "Website"]);
    equal(listed[1].taskCount, 2);
    equal(listed[1].openTaskCount, 1);
    equal(listed[1].minutes, 140);
    equal(listed[1].billableMinutes, 110);

    // 90 minutes at $200 is $300.00, and 20 minutes is $66.67.
    equal(listed[1].amountCents, 36667);
    equal(listed[0].id, audit.id);
    equal(listed[0].taskCount, 0);
    equal(listed[0].minutes, 0);
    equal(listed[0].amountCents, 0);
  });

  test("listProjects narrows by client and by status", () => {
    setUp();
    project("Website");
    project("Catalog", NORTHWIND.id);
    recordProject({ clientId: HARBOR.id, name: "Audit", status: ProjectStatus.Done });

    equal(listProjects({ clientId: HARBOR.id }).map((each) => each.name), ["Audit", "Website"]);
    equal(listProjects({ status: ProjectStatus.Done }).map((each) => each.name), ["Audit"]);
    equal(listProjects({ clientId: NORTHWIND.id, status: ProjectStatus.Done }), []);
  });

  test("listProjectsPage gives one page by name and the count, and listProjectOptions the names", () => {
    setUp();
    project("Website");
    project("Catalog", NORTHWIND.id);
    recordProject({ clientId: HARBOR.id, name: "audit", status: ProjectStatus.Done });

    const first = listProjectsPage({}, 1, 2);
    const second = listProjectsPage({}, 2, 2);

    equal([first.total, second.total], [3, 3]);
    equal(first.rows.map((each) => each.name), ["audit", "Catalog"]);
    equal(second.rows.map((each) => each.name), ["Website"]);
    equal(listProjectsPage({ clientId: HARBOR.id }, 1, 2).total, 2);
    equal(listProjectsPage({}, 3, 2).rows, []);

    equal(listProjectOptions().map((each) => each.name), ["audit", "Catalog", "Website"]);
    equal(listProjectOptions({ clientId: NORTHWIND.id }), [
      { id: first.rows[1].id, clientId: NORTHWIND.id, name: "Catalog", status: ProjectStatus.Active },
    ]);
  });

  test("findProject gives one project with its totals, and refuses an id that names none", () => {
    setUp();

    const website = project("Website");

    equal(findProject(website.id).name, "Website");
    equal(findProject(website.id).taskCount, 0);
    assert(throws(() => findProject(NO_ID)) instanceof NotFoundError, "an unknown id is not found");
    assert(throws(() => findProject("website")) instanceof NotFoundError, "text that is no id is not found");
  });
});
