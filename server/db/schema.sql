create table ndrs (
  id bigint generated always as identity primary key,
  ndr_id text not null,
  awb text not null,
  tms_key text, -- only for the graders' parcels, which live in their TMS account. Secret.
  brand text not null,
  reason_code text not null,
  customer_name text not null,
  phone text not null,
  language text, -- the TMS doesn't know it for about a third of customers
  address jsonb not null,
  cod_amount integer not null,
  failed_at timestamptz not null,
  -- Two TMS accounts can use the same ndr_id. Our own rows have no key, and those must be unique too.
  unique nulls not distinct (tms_key, ndr_id)
);

create table chats (
  id uuid primary key default gen_random_uuid(), -- it is in the customer's link, so it can't be guessable
  ndr_id bigint not null references ndrs (id),
  draft jsonb, -- the fix the customer hasn't said yes to yet
  failed_tries integer not null default 0,
  handled_by text not null default 'agent' check (handled_by in ('agent', 'desk')),
  needs_desk boolean not null default false, -- the desk should look, but the agent keeps answering until they take over
  language text not null, -- the one we are talking in now
  outcome text check (outcome in ('booked', 'returned', 'stopped'))
);

create table messages (
  id bigint generated always as identity primary key,
  chat_id uuid not null references chats (id),
  sender text not null check (sender in ('customer', 'agent', 'desk')),
  text text not null,
  sent_at timestamptz not null default now()
);
create index on messages (chat_id, id);

-- Our queue. A row is saved here before anything goes to the TMS.
create table writes (
  key text primary key,
  chat_id uuid not null references chats (id),
  action text not null,
  body jsonb not null,
  state text not null default 'pending' check (state in ('pending', 'done', 'rejected')),
  created_at timestamptz not null default now()
);

create table stopped_phones (
  phone text primary key,
  stopped_at timestamptz not null default now()
);

-- Things the server learns while it runs, like which Gemini model still works.
create table settings (
  name text primary key,
  value text not null
);

-- Nobody reaches these through Supabase's own API. Our server connects as the owner.
alter table ndrs enable row level security;
alter table chats enable row level security;
alter table messages enable row level security;
alter table writes enable row level security;
alter table stopped_phones enable row level security;
alter table settings enable row level security;
