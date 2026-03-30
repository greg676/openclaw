-- Canonical store for n8n supervisor + OpenClaw mesh (MVP).
-- Apply against the same Postgres used by n8n (see docs/automation/n8n-supervisor-canonical-store.md).

create table if not exists source_messages (
  source_key text primary key,
  channel text not null,
  account_id text not null,
  chat_id text not null,
  topic_id text not null default '0',
  message_id text not null,
  sender_id text,
  message_ts timestamptz not null,
  text_snapshot text not null,
  chain_id text,
  ingested_at timestamptz not null default now()
);

create index if not exists source_messages_chat_window_idx
  on source_messages (channel, account_id, chat_id, topic_id, message_ts desc);

create index if not exists source_messages_pending_digest_idx
  on source_messages (channel, account_id, chat_id, topic_id)
  where chain_id is null;

create table if not exists digests (
  digest_id uuid primary key,
  chain_id text not null unique,
  channel text not null,
  account_id text not null,
  chat_id text not null,
  topic_id text not null default '0',
  window_start_ts timestamptz not null,
  window_end_ts timestamptz not null,
  summary text not null,
  decisions_json jsonb not null default '[]'::jsonb,
  open_questions_json jsonb not null default '[]'::jsonb,
  refs_json jsonb not null default '[]'::jsonb,
  next_role text,
  status text not null,
  created_at timestamptz not null default now()
);

create index if not exists digests_chat_created_idx
  on digests (channel, account_id, chat_id, topic_id, created_at desc);

create index if not exists digests_status_idx
  on digests (status, created_at desc);

create table if not exists handoffs (
  handoff_id uuid primary key,
  chain_id text not null,
  digest_id uuid not null references digests (digest_id) on delete cascade,
  target_kind text not null,
  target_id text not null,
  payload_json jsonb not null,
  idempotency_key text not null unique,
  status text not null,
  delivered_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);

create index if not exists handoffs_chain_created_idx
  on handoffs (chain_id, created_at desc);

create index if not exists handoffs_digest_kind_idx
  on handoffs (digest_id, target_kind);
