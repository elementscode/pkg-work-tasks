-- create work tasks
--
-- The work of a service business in its own schema. workTasks.projects groups
-- the work for a client. workTasks.tasks is one piece of work for a client,
-- in a project or on its own. workTasks.timeEntries is the time logged on a
-- task. A billable entry no invoice has billed yet has a null invoiceLineId,
-- and is called unbilled. Money is whole cents and a rate is cents per hour.
-- A column that ends in On is a calendar day, and a column that ends in At
-- is an instant. No amount is stored: the amount of an entry is
-- round(minutes * rateCents / 60.0), computed by the queries that read it.
--
-- Every statement can run twice without error, and names only the workTasks
-- schema.

create schema if not exists workTasks;

-- active is being worked on. onHold is paused. done is finished.
do $$
begin
  create type workTasks.projectStatus as enum ('active', 'onHold', 'done');
exception
  when duplicate_object then null;
end;
$$;

-- todo is not started. doing is being worked on. done is finished, and has
-- the instant it was finished in completedAt.
do $$
begin
  create type workTasks.taskStatus as enum ('todo', 'doing', 'done');
exception
  when duplicate_object then null;
end;
$$;

create or replace function workTasks.touchUpdatedAt()
returns trigger
language plpgsql
as $$
begin
  new.updatedAt = now();
  return new;
end;
$$;

create table if not exists workTasks.projects (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- The client the project is for, a row of workClients.clients. The clients
  -- are another package, so this is a plain id the app fills and not a
  -- foreign key.
  clientId uuid not null,
  name text not null,
  status workTasks.projectStatus not null default 'active',

  -- What the client agreed to spend on the project. Null is no budget.
  budgetCents bigint,

  -- An hourly rate that overrides the client's default rate for the time
  -- logged on the project's tasks. Null is no override.
  rateCents bigint,
  startsOn date,
  endsOn date,

  constraint projectsNameGiven check (btrim(name) <> ''),
  constraint projectsBudget check (budgetCents > 0),
  constraint projectsRate check (rateCents >= 0),
  constraint projectsDays check (endsOn >= startsOn),

  -- The pair a task references, so the database holds that a task's project
  -- belongs to the task's client.
  constraint projectsIdClient unique (id, clientId)
);

-- A client has one project of a name, whatever its capitals. The index also
-- serves every query that reads the projects of one client.
create unique index if not exists projectsClientName
  on workTasks.projects (clientId, lower(name));

create index if not exists projectsStatus on workTasks.projects (status);

create or replace trigger projectsTouchUpdatedAt
  before update on workTasks.projects
  for each row execute function workTasks.touchUpdatedAt();

create table if not exists workTasks.tasks (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- The client the task is for, a row of workClients.clients. A plain id the
  -- app fills and not a foreign key, because the clients are another package.
  clientId uuid not null,

  -- The project the task is part of. Null is a task with no project.
  projectId uuid,

  -- The record the task is about, when the app names one: subjectKind is a
  -- word the app chooses, such as deal or invoice, and subjectId is a row of
  -- another package, which subjectKind names. A plain id the app fills and
  -- not a foreign key. Both are null for a task about its client alone.
  subjectKind text,
  subjectId uuid,
  title text not null,
  notes text,
  status workTasks.taskStatus not null default 'todo',

  -- The person the task is assigned to, a row of auth.users. A plain id
  -- the app fills and not a foreign key. Null is nobody.
  assigneeUserId uuid,
  dueOn date,

  -- Whether time logged on the task is billed to the client unless the entry
  -- says otherwise.
  billable boolean not null default true,

  -- An hourly rate that overrides the project's and the client's rate for
  -- the time logged on the task. Null is no override.
  rateCents bigint,

  -- When the task was finished. The functions set it with the status.
  completedAt timestamptz,

  -- The project and the client are referenced together, so a task's project
  -- is always a project of the task's client. The match is simple, so a
  -- task with a null projectId is not checked against any project.
  constraint tasksProject foreign key (projectId, clientId)
    references workTasks.projects (id, clientId) on delete restrict,
  constraint tasksTitleGiven check (btrim(title) <> ''),
  constraint tasksNotesGiven check (notes <> ''),
  constraint tasksRate check (rateCents >= 0),

  -- A subject is a kind and an id together, or neither.
  constraint tasksSubjectWhole check ((subjectKind is null) = (subjectId is null)),
  constraint tasksSubjectKind check (subjectKind ~ '^[a-z][a-z0-9-]{0,39}$'),

  -- A task has a completedAt exactly when it is done.
  constraint tasksCompleted check ((status = 'done') = (completedAt is not null))
);

create index if not exists tasksClientId on workTasks.tasks (clientId);

-- The columns of the tasksProject foreign key, in its order. The index also
-- serves every query that reads the tasks of one project.
create index if not exists tasksProjectIdClientId on workTasks.tasks (projectId, clientId);

create index if not exists tasksAssigneeUserId on workTasks.tasks (assigneeUserId);

create index if not exists tasksStatus on workTasks.tasks (status);

create index if not exists tasksDueOn on workTasks.tasks (dueOn);

create index if not exists tasksCompletedAt on workTasks.tasks (completedAt);

-- The tasks about one record, as a record's task list reads them.
create index if not exists tasksSubject
  on workTasks.tasks (subjectKind, subjectId)
  where subjectId is not null;

create or replace trigger tasksTouchUpdatedAt
  before update on workTasks.tasks
  for each row execute function workTasks.touchUpdatedAt();

-- Tells every open task list that a task about a record was written. A task
-- list is a live view of workTasks.tasks, and each app server listens on the
-- channel named below. The message is the id of the task, and the app server
-- reads the row before a browser is sent it. With this trigger a write from
-- any place is live: a page, a hook of another package, a job, or SQL typed
-- by hand. A task about no record is on no list, and sends no message.
create or replace function workTasks.notifyTaskLists()
returns trigger
language plpgsql
as $$
declare
  written record;
begin
  written := coalesce(new, old);

  if written.subjectId is not null or (tg_op = 'UPDATE' and old.subjectId is not null) then
    perform pg_notify(
      channel_name('workTasks.tasks'),
      json_build_object('op', lower(tg_op), 'id', written.id)::text
    );
  end if;

  return null;
end;
$$;

create or replace trigger tasksNotifyTaskLists
  after insert or update or delete on workTasks.tasks
  for each row execute function workTasks.notifyTaskLists();

create table if not exists workTasks.timeEntries (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- Time is a record of the task, so a task with time cannot be deleted.
  taskId uuid not null references workTasks.tasks (id) on delete restrict,

  -- The person who did the work, a row of auth.users. A plain id the
  -- app fills and not a foreign key.
  userId uuid not null,
  workedOn date not null,
  minutes integer not null,
  note text,
  billable boolean not null,

  -- The hourly rate when the entry was written: the task's rate, else the
  -- project's, else the client's default. It is a fact of the entry and
  -- not a copy that follows its source, so a rate that changes later does
  -- not change what time already logged is worth.
  rateCents bigint not null,

  -- The line of the invoice that billed the entry, a row of
  -- accountingInvoices.lines. A plain id the app fills and not a foreign
  -- key. Null until the entry is billed.
  invoiceLineId uuid,

  constraint timeEntriesMinutes check (minutes between 1 and 1440),
  constraint timeEntriesNoteGiven check (note <> ''),
  constraint timeEntriesRate check (rateCents >= 0),

  -- Only billable time is billed.
  constraint timeEntriesBilledBillable check (invoiceLineId is null or billable)
);

create index if not exists timeEntriesTaskId on workTasks.timeEntries (taskId);

create index if not exists timeEntriesUserId on workTasks.timeEntries (userId);

create index if not exists timeEntriesWorkedOn on workTasks.timeEntries (workedOn);

create index if not exists timeEntriesInvoiceLineId on workTasks.timeEntries (invoiceLineId);

create or replace trigger timeEntriesTouchUpdatedAt
  before update on workTasks.timeEntries
  for each row execute function workTasks.touchUpdatedAt();

-- Keeps billed time as the invoice billed it. An entry with an invoice line
-- cannot be deleted, cannot change what was billed, and cannot move to
-- another invoice line, so time is never billed twice or altered after the
-- fact. Setting invoiceLineId back to null is allowed: a voided invoice or
-- a removed draft line releases its time.
create or replace function workTasks.guardBilledTime()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.invoiceLineId is not null then
      raise exception 'A time entry billed on invoice line % cannot be deleted.', old.invoiceLineId
        using errcode = 'check_violation';
    end if;

    return old;
  end if;

  if old.invoiceLineId is null then
    return new;
  end if;

  if new.invoiceLineId is not null and new.invoiceLineId <> old.invoiceLineId then
    raise exception 'A time entry billed on invoice line % cannot move to another invoice line.', old.invoiceLineId
      using errcode = 'check_violation';
  end if;

  if new.minutes <> old.minutes
    or new.rateCents <> old.rateCents
    or new.billable <> old.billable
    or new.workedOn <> old.workedOn
    or new.taskId <> old.taskId
    or new.userId <> old.userId
  then
    raise exception 'A time entry billed on invoice line % cannot be changed.', old.invoiceLineId
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create or replace trigger timeEntriesGuardBilled
  before update or delete on workTasks.timeEntries
  for each row execute function workTasks.guardBilledTime();

-- Keeps a task with billed time with the client that was billed. A task
-- whose time is all unbilled can still be moved to another client.
create or replace function workTasks.guardBilledTaskClient()
returns trigger
language plpgsql
as $$
begin
  if exists (
    select 1
    from workTasks.timeEntries e
    where e.taskId = old.id
      and e.invoiceLineId is not null
  ) then
    raise exception 'A task with billed time cannot move to another client.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create or replace trigger tasksGuardBilledClient
  before update of clientId on workTasks.tasks
  for each row
  when (new.clientId <> old.clientId)
  execute function workTasks.guardBilledTaskClient();
