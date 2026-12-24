import { NotFoundError, ValidationError, test, assert, equal, throws } from "@elements/app";
import { TaskStatus } from "./models";
import { recordProject } from "./projects";
import { findTask, listTasks, listTasksPage, recordTask, resolveRateCents, saveTask, setTaskStatus } from "./tasks";
import { markBilled } from "./unbilled";
import { ADA, BEN, HARBOR, LINE_ONE, NORTHWIND, NO_ID, project, setUp, task, time } from "./test-data";

function invalid(call: () => unknown, message: string): void {
  const err = throws(call);

  assert(err instanceof ValidationError, `threw ${err}`);
  equal(err.message, message);
}

test("tasks", () => {
  test("saveTask adds a task with its defaults", () => {
    setUp();

    const saved = saveTask({ clientId: HARBOR.id, title: " Write the proposal " });

    equal(saved.title, "Write the proposal");
    equal(saved.status, TaskStatus.Todo);
    equal(saved.projectId, null);
    equal(saved.notes, null);
    equal(saved.assigneeUserId, null);
    equal(saved.dueOn, null);
    equal(saved.billable, true);
    equal(saved.rateCents, null);
    equal(saved.completedAt, null);
  });

  test("saveTask with an id changes what is given and keeps the rest", () => {
    setUp();

    const website = project();

    const saved = saveTask({
      clientId: HARBOR.id,
      projectId: website.id,
      title: "Home page",
      notes: "Use the new photos.",
      assigneeUserId: ADA.id,
      dueOn: "2026-12-30",
      billable: false,
      rateCents: 18000,
    });

    const changed = saveTask({ id: saved.id, clientId: HARBOR.id, title: "Home page copy", assigneeUserId: BEN.id });

    equal(changed.title, "Home page copy");
    equal(changed.assigneeUserId, BEN.id);
    equal(changed.projectId, website.id);
    equal(changed.notes, "Use the new photos.");
    equal(changed.dueOn, "2026-12-30");
    equal(changed.billable, false);
    equal(changed.rateCents, 18000);

    const cleared = saveTask({
      id: saved.id,
      clientId: HARBOR.id,
      title: "Home page copy",
      projectId: null,
      notes: " ",
      assigneeUserId: null,
      dueOn: null,
      rateCents: null,
    });

    equal(cleared.projectId, null);
    equal(cleared.notes, null);
    equal(cleared.assigneeUserId, null);
    equal(cleared.dueOn, null);
    equal(cleared.rateCents, null);
  });

  test("a status of done sets completedAt, and any other status clears it", () => {
    setUp();

    const added = saveTask({ clientId: HARBOR.id, title: "Send the invoice", status: TaskStatus.Done });

    assert(added.completedAt instanceof Date, "a task added as done has a completedAt");

    const proposal = task();
    const done = setTaskStatus(proposal.id, TaskStatus.Done);

    assert(done.completedAt instanceof Date, "done sets completedAt");

    const renamed = saveTask({ id: proposal.id, clientId: HARBOR.id, title: "Write the long proposal" });

    equal(renamed.status, TaskStatus.Done);
    equal(renamed.completedAt, done.completedAt);

    const reopened = setTaskStatus(proposal.id, TaskStatus.Doing);

    equal(reopened.status, TaskStatus.Doing);
    equal(reopened.completedAt, null);
    equal(setTaskStatus(proposal.id, TaskStatus.Todo).status, TaskStatus.Todo);
  });

  test("saveTask refuses what the schema would refuse, with a message a person can read", () => {
    setUp();

    const catalog = project("Catalog", NORTHWIND.id);

    invalid(() => saveTask({ clientId: HARBOR.id, title: "" }), "A task needs a title.");

    invalid(
      () => saveTask({ clientId: HARBOR.id, projectId: catalog.id, title: "Home page" }),
      "That project belongs to another client.",
    );

    invalid(
      () => saveTask({ clientId: HARBOR.id, projectId: NO_ID, title: "Home page" }),
      "No project has that id.",
    );

    invalid(
      () => saveTask({ clientId: HARBOR.id, title: "Home page", rateCents: 1.5 }),
      "A rate must be a whole number of cents, zero or more.",
    );

    invalid(
      () => saveTask({ clientId: HARBOR.id, title: "Home page", dueOn: "soon" }),
      "The due day must be a day such as 2026-12-21.",
    );

    invalid(
      () => saveTask({ clientId: HARBOR.id, title: "Home page", status: "blocked" as TaskStatus }),
      "A task is todo, doing or done.",
    );

    invalid(
      () => saveTask({ clientId: NO_ID, title: "Home page" }),
      "No client that can be given work has that id.",
    );

    equal(listTasks(), []);
  });

  test("a task with unbilled time can move to another client, and one with billed time cannot", () => {
    setUp();

    const proposal = task();
    const entry = time(proposal.id);

    equal(saveTask({ id: proposal.id, clientId: NORTHWIND.id, title: proposal.title }).clientId, NORTHWIND.id);

    markBilled([entry.id], LINE_ONE);

    invalid(
      () => saveTask({ id: proposal.id, clientId: HARBOR.id, title: proposal.title }),
      "A task with billed time cannot move to another client.",
    );
  });

  test("listTasks gives each task its minutes and project name, open tasks first by due day", () => {
    setUp();

    const website = project();
    const later = recordTask({ clientId: HARBOR.id, title: "Later", dueOn: "2026-12-30" });
    const sooner = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Sooner", dueOn: "2026-12-24" });
    const undated = recordTask({ clientId: HARBOR.id, title: "Undated", status: TaskStatus.Doing });
    const done = recordTask({ clientId: HARBOR.id, title: "Done", status: TaskStatus.Done });

    time(sooner.id, 45);
    time(sooner.id, 30);

    const listed = listTasks();

    equal(listed.map((each) => each.id), [sooner.id, later.id, undated.id, done.id]);
    equal(listed[0].minutes, 75);
    equal(listed[0].projectName, "Website");
    equal(listed[1].minutes, 0);
    equal(listed[1].projectName, null);
  });

  test("listTasks lists the statuses in the order of TaskStatus, not by their letters", () => {
    setUp();

    // Written in the reverse order, one task for each status.
    for (const status of [...Object.values(TaskStatus)].reverse()) {
      recordTask({ clientId: HARBOR.id, title: `A ${status} task`, status });
    }

    equal(listTasks().map((each) => each.status), Object.values(TaskStatus));
    equal(listTasksPage({}, 1, 10).rows.map((each) => each.status), Object.values(TaskStatus));
  });

  test("listTasks narrows by client, project, assignee, status, due day and open", () => {
    setUp();

    const website = project();
    const home = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home", assigneeUserId: ADA.id, dueOn: "2026-12-24" });
    const about = recordTask({ clientId: HARBOR.id, title: "About", assigneeUserId: BEN.id, dueOn: "2026-12-30" });
    const catalog = recordTask({ clientId: NORTHWIND.id, title: "Catalog", status: TaskStatus.Done });

    const ids = (tasks: { id: string }[]) => tasks.map((each) => each.id);

    equal(ids(listTasks({ clientId: NORTHWIND.id })), [catalog.id]);
    equal(ids(listTasks({ projectId: website.id })), [home.id]);
    equal(ids(listTasks({ assigneeUserId: BEN.id })), [about.id]);
    equal(ids(listTasks({ status: TaskStatus.Done })), [catalog.id]);
    equal(ids(listTasks({ dueBy: "2026-12-24" })), [home.id]);
    equal(ids(listTasks({ open: true })), [home.id, about.id]);
    equal(ids(listTasks({ open: false })), [catalog.id]);
    equal(ids(listTasks({ clientId: HARBOR.id, open: true, assigneeUserId: ADA.id })), [home.id]);
  });

  test("findTask gives one task, and refuses an id that names none", () => {
    setUp();

    const proposal = task();

    equal(findTask(proposal.id).title, "Write the proposal");
    equal(findTask(proposal.id).minutes, 0);
    assert(throws(() => findTask(NO_ID)) instanceof NotFoundError, "an unknown id is not found");
    assert(throws(() => findTask("proposal")) instanceof NotFoundError, "text that is no id is not found");
    assert(throws(() => setTaskStatus(NO_ID, TaskStatus.Done)) instanceof NotFoundError, "no task to set");
  });

  test("resolveRateCents is the task's rate, else the project's, else the client's default", () => {
    setUp();

    const website = recordProject({ clientId: HARBOR.id, name: "Website", rateCents: 20000 });
    const plain = task();
    const inProject = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page" });
    const own = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Rush fix", rateCents: 30000 });
    const zero = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Goodwill", rateCents: 0 });
    const northwind = task("Catalog", NORTHWIND.id);

    equal(resolveRateCents(plain.id), 15000);
    equal(resolveRateCents(inProject.id), 20000);
    equal(resolveRateCents(own.id), 30000);
    equal(resolveRateCents(zero.id), 0);
    equal(resolveRateCents(northwind.id), 12000);
    assert(throws(() => resolveRateCents(NO_ID)) instanceof NotFoundError, "no task, no rate");
  });

  test("with no clients hook, or a client the hook does not name, the default rate is 0", () => {
    setUp({ clients: undefined });

    equal(resolveRateCents(task().id), 0);

    setUp();

    equal(resolveRateCents(recordTask({ clientId: NO_ID, title: "Unknown client" }).id), 0);
  });
});
