-- Stanchion event store.
--
-- Two rules drive this schema:
--
--  1. Every tenant-owned table carries tenant_id IN ITS PRIMARY KEY, and every
--     foreign key is composite. A single-column FK would let an object from one
--     tenant be attached to another.
--
--  2. Ordering is by recorded `seq`, never by occurred_at. A device that was
--     offline submits events with earlier wall-clock times; re-sorting on those
--     would make the report explain decisions in an order that never happened.

create schema if not exists stanchion;
set search_path = stanchion;

create table if not exists tenant (
  id            text primary key,
  slug          text not null unique,
  display_name  text not null,
  is_demo       boolean not null default false,
  branding      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create table if not exists launch (
  tenant_id   text not null references tenant(id) on delete cascade,
  id          text not null,
  name        text not null,
  city        text not null,
  venue       text not null,
  phase       text not null default 'planning',
  opens_at    timestamptz,
  closes_at   timestamptz,
  created_at  timestamptz not null default now(),
  primary key (tenant_id, id)
);

-- Serialises sequence allocation per launch. A single UPDATE ... RETURNING
-- inside the append transaction is the whole concurrency story; at human
-- operational scale that is ample, and separate launches never contend.
create table if not exists launch_stream (
  tenant_id  text not null,
  launch_id  text not null,
  last_seq   bigint not null default 0,
  fixture_generation integer not null default 1,
  primary key (tenant_id, launch_id),
  foreign key (tenant_id, launch_id) references launch(tenant_id, id) on delete cascade
);

create table if not exists operational_event (
  tenant_id      text   not null,
  launch_id      text   not null,
  seq            bigint not null,
  type           text   not null,
  schema_version integer not null default 1,
  occurred_at    timestamptz not null,   -- evidence only, never an ordering key
  recorded_at    timestamptz not null default now(),
  actor_id       text not null,
  actor_role     text not null,
  approved_by    text,
  authority      text,
  reason         text,
  payload        jsonb not null default '{}'::jsonb,
  primary key (tenant_id, launch_id, seq),
  foreign key (tenant_id, launch_id) references launch(tenant_id, id) on delete cascade
);

create index if not exists operational_event_type_idx
  on operational_event (tenant_id, launch_id, type, seq);

-- Repeating an idempotency key returns the original result. Reusing the same
-- key with a DIFFERENT payload is a conflict, not a replay: request_hash is
-- what tells those two cases apart.
create table if not exists command_idempotency (
  tenant_id     text not null,
  launch_id     text not null,
  key           text not null,
  command_type  text not null,
  request_hash  text not null,
  through_seq   bigint not null,
  emitted       jsonb not null default '[]'::jsonb,
  created_at    timestamptz not null default now(),
  primary key (tenant_id, launch_id, key)
);

-- Pre-redacted, per audience class. Raw events never reach a browser.
create table if not exists launch_projection_current (
  tenant_id         text not null,
  launch_id         text not null,
  audience_class    text not null,
  projector_version integer not null,
  through_seq       bigint not null,
  state             jsonb not null,
  updated_at        timestamptz not null default now(),
  primary key (tenant_id, launch_id, audience_class, projector_version)
);

-- Written every SNAPSHOT_EVERY events so "state as of N" is a bounded amount
-- of work: newest snapshot at or before N, then replay the remainder.
create table if not exists launch_state_snapshot (
  tenant_id         text not null,
  launch_id         text not null,
  projector_version integer not null,
  seq               bigint not null,
  state             jsonb not null,
  primary key (tenant_id, launch_id, projector_version, seq)
);

-- Restricted, deletable, and deliberately OUTSIDE the permanent event log.
-- Accommodation needs and contact details are not evidence and must be
-- erasable without punching a hole in the audit trail.
create table if not exists restricted_detail (
  tenant_id   text not null,
  launch_id   text not null,
  subject_ref text not null,
  kind        text not null,
  value       text not null,
  created_at  timestamptz not null default now(),
  primary key (tenant_id, launch_id, subject_ref, kind)
);

create table if not exists launch_report_version (
  tenant_id         text not null,
  launch_id         text not null,
  version           integer not null,
  basis_seq         bigint not null,
  projector_version integer not null,
  content           jsonb not null,
  content_digest    text not null,
  frozen_by         text not null,
  frozen_at         timestamptz not null default now(),
  primary key (tenant_id, launch_id, version)
);
