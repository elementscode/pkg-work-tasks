import { test, assert, equal, throws, db } from "@elements/app";
import { PROJECT_STATUSES, ProjectStatus, TASK_STATUSES, TaskStatus } from "./models";
import { findProject, recordProject } from "./projects";
import { findTask, recordTask } from "./tasks";
import { ADA, BEN, HARBOR, LINE_ONE, LINE_TWO, NORTHWIND, project, setUp, task, time } from "./test-data";

/* Each test writes rows with SQL the functions would refuse, so what is
   checked is the database's own constraint or trigger. */

function refused(write: () => unknown, named: string): void {
  const err = throws(write);

  assert(String(err.message).includes(named), `expected ${named}, got ${err}`);
}

function bill(entryId: string, lineId: string): void {
  db.query`
    update workTasks.timeEntries
    set invoiceLineId = ${lineId}
    where id = ${entryId}
  `;
}

test("schema", () => {
  test("every project status is stored and read back as its enum member", () => {
    setUp();

    for (const status of PROJECT_STATUSES) {
      const saved = recordProject({ clientId: HARBOR.id, name: `Project ${status}`, status });

      equal(findProject(saved.id).status, status);
    }

    equal(Object.values(ProjectStatus), PROJECT_STATUSES);
  });

  test("every task status is stored and read back as its enum member", () => {
    setUp();

    for (const status of TASK_STATUSES) {
      const saved = recordTask({ clientId: HARBOR.id, title: `Task ${status}`, status });

      equal(findTask(saved.id).status, status);
    }

    equal(Object.values(TaskStatus), TASK_STATUSES);
  });

  test("a status outside the enum is refused by the database", () => {
    setUp();

    const website = project();
    const proposal = task();

    refused(() => db.query`
      update workTasks.projects
      set status = 'archived'
      where id = ${website.id}
    `, "project_status");

    refused(() => db.query`
      update workTasks.tasks
      set status = 'blocked'
      where id = ${proposal.id}
    `, "task_status");
  });

  test("a project needs a name, and a client has one project of a name", () => {
    setUp();
    project("Website");

    refused(() => db.query`
      insert into workTasks.projects (
        clientId,
        name
      ) values (
        ${HARBOR.id},
        '  '
      )
    `, "projects_name_given");

    refused(() => db.query`
      insert into workTasks.projects (
        clientId,
        name
      ) values (
        ${HARBOR.id},
        'WEBSITE'
      )
    `, "projects_client_name");

    equal(project("Website", NORTHWIND.id).name, "Website");
  });

  test("a project's budget is above zero, its rate is not negative, and it does not end before it starts", () => {
    setUp();

    const website = project();

    refused(() => db.query`
      update workTasks.projects
      set budgetCents = 0
      where id = ${website.id}
    `, "projects_budget");

    refused(() => db.query`
      update workTasks.projects
      set rateCents = -1
      where id = ${website.id}
    `, "projects_rate");

    refused(() => db.query`
      update workTasks.projects
      set
        startsOn = '2026-12-21',
        endsOn = '2026-12-20'
      where id = ${website.id}
    `, "projects_days");

    db.query`
      update workTasks.projects
      set
        rateCents = 0,
        startsOn = '2026-12-21',
        endsOn = '2026-12-21'
      where id = ${website.id}
    `;

    equal(findProject(website.id).rateCents, 0);
  });

  test("a task's project must be a project of the task's client", () => {
    setUp();

    const website = project("Website", HARBOR.id);

    refused(() => db.query`
      insert into workTasks.tasks (
        clientId,
        projectId,
        title
      ) values (
        ${NORTHWIND.id},
        ${website.id},
        'Wrong client'
      )
    `, "tasks_project");

    const proposal = recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page" });

    refused(() => db.query`
      update workTasks.tasks
      set clientId = ${NORTHWIND.id}
      where id = ${proposal.id}
    `, "tasks_project");
  });

  test("a task with no project is not checked against any project", () => {
    setUp();

    db.query`
      insert into workTasks.tasks (
        clientId,
        projectId,
        title
      ) values (
        ${NORTHWIND.id},
        null,
        'No project'
      )
    `;

    equal(db.query`select 1 from workTasks.tasks where title = 'No project'`.length, 1);
  });

  test("a project with tasks cannot be deleted", () => {
    setUp();

    const website = project();

    recordTask({ clientId: HARBOR.id, projectId: website.id, title: "Home page" });

    refused(() => db.query`
      delete from workTasks.projects
      where id = ${website.id}
    `, "tasks_project");
  });

  test("a task needs a title, its notes are null or text, and its rate is not negative", () => {
    setUp();

    const proposal = task();

    refused(() => db.query`
      update workTasks.tasks
      set title = ''
      where id = ${proposal.id}
    `, "tasks_title_given");

    refused(() => db.query`
      update workTasks.tasks
      set notes = ''
      where id = ${proposal.id}
    `, "tasks_notes_given");

    refused(() => db.query`
      update workTasks.tasks
      set rateCents = -1
      where id = ${proposal.id}
    `, "tasks_rate");
  });

  test("a task has a completedAt exactly when it is done", () => {
    setUp();

    const proposal = task();

    refused(() => db.query`
      update workTasks.tasks
      set status = 'done'
      where id = ${proposal.id}
    `, "tasks_completed");

    refused(() => db.query`
      update workTasks.tasks
      set completedAt = now()
      where id = ${proposal.id}
    `, "tasks_completed");

    db.query`
      update workTasks.tasks
      set
        status = 'done',
        completedAt = now()
      where id = ${proposal.id}
    `;

    equal(findTask(proposal.id).status, TaskStatus.Done);
  });

  test("a task with time cannot be deleted", () => {
    setUp();

    const proposal = task();

    time(proposal.id);

    refused(() => db.query`
      delete from workTasks.tasks
      where id = ${proposal.id}
    `, "time_entries_task_id");
  });

  test("time is from 1 minute to a day, at a rate that is not negative, with a note that is null or text", () => {
    setUp();

    const entry = time(task().id);

    for (const minutes of [0, 1441]) {
      refused(() => db.query`
        update workTasks.timeEntries
        set minutes = ${minutes}
        where id = ${entry.id}
      `, "time_entries_minutes");
    }

    refused(() => db.query`
      update workTasks.timeEntries
      set rateCents = -1
      where id = ${entry.id}
    `, "time_entries_rate");

    refused(() => db.query`
      update workTasks.timeEntries
      set note = ''
      where id = ${entry.id}
    `, "time_entries_note_given");

    db.query`
      update workTasks.timeEntries
      set minutes = 1440
      where id = ${entry.id}
    `;
  });

  test("only billable time is billed", () => {
    setUp();

    const entry = time(task().id);

    db.query`
      update workTasks.timeEntries
      set billable = false
      where id = ${entry.id}
    `;

    refused(() => bill(entry.id, LINE_ONE), "time_entries_billed_billable");
  });

  test("billed time cannot change its minutes, rate, billable, day, task or person", () => {
    setUp();

    const proposal = task();
    const other = task("Review the contract");
    const entry = time(proposal.id);

    bill(entry.id, LINE_ONE);

    const changes = [
      () => db.query`update workTasks.timeEntries set minutes = 30 where id = ${entry.id}`,
      () => db.query`update workTasks.timeEntries set rateCents = 1 where id = ${entry.id}`,
      () => db.query`update workTasks.timeEntries set billable = false where id = ${entry.id}`,
      () => db.query`update workTasks.timeEntries set workedOn = '2026-12-22' where id = ${entry.id}`,
      () => db.query`update workTasks.timeEntries set taskId = ${other.id} where id = ${entry.id}`,
      () => db.query`update workTasks.timeEntries set userId = ${BEN.id} where id = ${entry.id}`,
    ];

    for (const change of changes) {
      refused(change, "cannot be changed");
    }

    refused(() => db.query`
      update workTasks.timeEntries
      set
        invoiceLineId = null,
        minutes = 30
      where id = ${entry.id}
    `, "cannot be changed");

    db.query`
      update workTasks.timeEntries
      set note = 'Corrected the note'
      where id = ${entry.id}
    `;
  });

  test("billed time cannot be deleted or moved to another invoice line", () => {
    setUp();

    const entry = time(task().id);

    bill(entry.id, LINE_ONE);

    refused(() => db.query`
      delete from workTasks.timeEntries
      where id = ${entry.id}
    `, "cannot be deleted");

    refused(() => bill(entry.id, LINE_TWO), "cannot move to another invoice line");

    bill(entry.id, LINE_ONE);
  });

  test("released time can be changed, billed again and deleted", () => {
    setUp();

    const entry = time(task().id);

    bill(entry.id, LINE_ONE);

    db.query`
      update workTasks.timeEntries
      set invoiceLineId = null
      where id = ${entry.id}
    `;

    db.query`
      update workTasks.timeEntries
      set
        minutes = 30,
        userId = ${ADA.id}
      where id = ${entry.id}
    `;

    bill(entry.id, LINE_TWO);

    db.query`
      update workTasks.timeEntries
      set invoiceLineId = null
      where id = ${entry.id}
    `;

    db.query`
      delete from workTasks.timeEntries
      where id = ${entry.id}
    `;

    equal(db.query`select 1 from workTasks.timeEntries where id = ${entry.id}`.length, 0);
  });

  test("a task with billed time stays with its client, and one with unbilled time can move", () => {
    setUp();

    const proposal = task();
    const entry = time(proposal.id);

    db.query`
      update workTasks.tasks
      set clientId = ${NORTHWIND.id}
      where id = ${proposal.id}
    `;

    bill(entry.id, LINE_ONE);

    refused(() => db.query`
      update workTasks.tasks
      set clientId = ${HARBOR.id}
      where id = ${proposal.id}
    `, "cannot move to another client");
  });

  test("a task's subject is a kind and an id together, and the kind is a lower case word", () => {
    setUp();

    const proposal = task();
    const deal = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

    refused(() => db.query`
      update workTasks.tasks
      set subjectKind = 'deal'
      where id = ${proposal.id}
    `, "tasks_subject_whole");

    refused(() => db.query`
      update workTasks.tasks
      set subjectId = ${deal}
      where id = ${proposal.id}
    `, "tasks_subject_whole");

    for (const kind of ["Deal", "9deal", "a deal", ""]) {
      refused(() => db.query`
        update workTasks.tasks
        set
          subjectKind = ${kind},
          subjectId = ${deal}
        where id = ${proposal.id}
      `, "tasks_subject_kind");
    }

    db.query`
      update workTasks.tasks
      set
        subjectKind = 'purchase-order',
        subjectId = ${deal}
      where id = ${proposal.id}
    `;

    equal([findTask(proposal.id).subjectKind, findTask(proposal.id).subjectId], ["purchase-order", deal]);
  });

  test("updatedAt moves when a row is changed", () => {
    setUp();

    const proposal = task();

    db.query`
      update workTasks.tasks
      set
        title = 'Write the proposal again',
        updatedAt = '2020-01-01'
      where id = ${proposal.id}
    `;

    assert(findTask(proposal.id).updatedAt.getFullYear() >= 2026, "the trigger set updatedAt");
  });
});
