-- Apply transactionally. Counts span all deployments using this project.
-- Cost unit: nano-USD. gpt-4.1-mini-2025-04-14 standard input/output rates
-- are USD 0.40 / 1.60 per million. No discount is assumed for cached input.
create schema citysight_assistant;
revoke all on schema citysight_assistant from public, anon, authenticated, service_role;

create table citysight_assistant.guard (
  singleton boolean primary key check (singleton),
  revision bigint not null default 0,
  pricing_review_required boolean not null default false
);
insert into citysight_assistant.guard(singleton) values (true);

create table citysight_assistant.operations (
  request_id uuid primary key,
  session_id uuid not null,
  client_hash text not null check (client_hash ~ '^[0-9a-f]{64}$'),
  turn_id uuid not null,
  kind text not null check (kind in ('call','work')),
  created_at timestamptz not null,
  lease_until timestamptz not null,
  state text not null check (state in ('pending','settled','unknown')),
  units integer not null,
  requested_input integer not null,
  max_output integer not null,
  hold_nano bigint not null check (hold_nano >= 0),
  actual_input bigint,
  actual_output bigint,
  disputed_nano numeric,
  charge_nano numeric generated always as (
    greatest(disputed_nano,case when actual_input is null then hold_nano else 400::numeric * actual_input + 1600::numeric * actual_output end)
  ) stored,
  check ((actual_input is null) = (actual_output is null)),
  check (actual_input >= 0 and actual_output >= 0)
);
create index on citysight_assistant.operations(kind,created_at);
create index on citysight_assistant.operations(turn_id,session_id,kind);
create table citysight_assistant.consumed (
  session_id uuid not null,
  action_id uuid not null,
  expires_at timestamptz not null,
  primary key(session_id,action_id)
);
create index on citysight_assistant.consumed(expires_at);
alter table citysight_assistant.guard enable row level security;
alter table citysight_assistant.operations enable row level security;
alter table citysight_assistant.consumed enable row level security;
revoke all on all tables in schema citysight_assistant from public,anon,authenticated,service_role;

-- Every admission and reconciliation locks and writes the same guard row.
-- A repeatable-read writer with a stale snapshot gets serialization_failure.
create function public.citysight_assistant_reserve(
  p_kind text, p_session uuid, p_client text, p_turn uuid, p_request uuid,
  p_input integer, p_output integer, p_units integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t timestamptz;
  hold bigint := 0;
  paused boolean;
  calls bigint;
  spent numeric;
  c record;
begin
  if p_kind is null or p_kind not in ('call','work') or p_session is null or p_turn is null or p_request is null
    or p_client is null or p_client !~ '^[0-9a-f]{64}$' or p_input is null or p_output is null or p_units is null
    or (p_kind='call' and (p_input not between 1 and 32768 or p_output not between 1 and 450 or p_units <> 1))
    or (p_kind='work' and (p_units not between 1 and 8 or p_input <> 0 or p_output <> 0))
  then return '{"ok":false,"reason":"invalid"}'; end if;

  update citysight_assistant.guard set revision=revision+1 where singleton returning pricing_review_required into strict paused;
  t := clock_timestamp();
  delete from citysight_assistant.operations where kind='work' and created_at <= t-interval '24 hours';
  if exists(select 1 from citysight_assistant.operations where request_id=p_request)
    then return '{"ok":false,"reason":"replay"}'; end if;

  if p_kind='call' then
    if paused then return '{"ok":false,"reason":"pricing_review"}'; end if;
    -- A serialized byte estimate is an application work bound. The provider's
    -- documented maximum input gives a monetary bound even for unknown usage.
    hold := 1047576::bigint * 400 + p_output * 1600;
    select count(*),coalesce(sum(charge_nano),0) into calls,spent
      from citysight_assistant.operations where kind='call';
    if spent+hold > 5000000000 then return '{"ok":false,"reason":"budget"}'; end if;
    if calls >= 10000 then return '{"ok":false,"reason":"lifetime_calls"}'; end if;
  end if;

  if (select count(*) from citysight_assistant.operations where session_id=p_session and turn_id=p_turn and kind=p_kind)
     >= (case when p_kind='call' then 8 else 7 end) then return '{"ok":false,"reason":"turn_limit"}'; end if;

  select
    count(*) filter(where state <> 'settled' and lease_until>t) as active_global,
    count(*) filter(where state <> 'settled' and lease_until>t and client_hash=p_client) as active_client,
    count(*) filter(where state <> 'settled' and lease_until>t and session_id=p_session) as active_session,
    coalesce(sum(units) filter(where created_at>t-interval '1 minute'),0) as global_min,
    coalesce(sum(units) filter(where created_at>t-interval '1 minute' and client_hash=p_client),0) as client_min,
    coalesce(sum(units) filter(where created_at>t-interval '1 minute' and session_id=p_session),0) as session_min,
    coalesce(sum(units),0) as global_hour,
    coalesce(sum(units) filter(where client_hash=p_client),0) as client_hour,
    coalesce(sum(units) filter(where session_id=p_session),0) as session_hour
  into c from citysight_assistant.operations where kind=p_kind and created_at>t-interval '1 hour';
  if p_kind='call' then
    if c.active_session>=1 or c.active_client>=2 or c.active_global>=5 then return '{"ok":false,"reason":"concurrency"}'; end if;
    if c.session_min+1>12 or c.client_min+1>24 or c.global_min+1>90 or c.session_hour+1>48 or c.client_hour+1>96 or c.global_hour+1>360
      then return '{"ok":false,"reason":"rate"}'; end if;
  else
    if c.active_session>=2 or c.active_client>=4 or c.active_global>=12 then return '{"ok":false,"reason":"concurrency"}'; end if;
    if c.session_min+p_units>32 or c.client_min+p_units>64 or c.global_min+p_units>256 or c.session_hour+p_units>96 or c.client_hour+p_units>192 or c.global_hour+p_units>720
      then return '{"ok":false,"reason":"work_limit"}'; end if;
  end if;

  insert into citysight_assistant.operations(request_id,session_id,client_hash,turn_id,kind,created_at,lease_until,state,units,requested_input,max_output,hold_nano)
  values (p_request,p_session,p_client,p_turn,p_kind,t,t+case when p_kind='call' then interval '2 minutes' else interval '4 minutes' end,
          'pending',p_units,p_input,p_output,hold);
  return '{"ok":true}';
end $$;

create function public.citysight_assistant_finish(p_kind text,p_request uuid,p_input bigint,p_output bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare op citysight_assistant.operations;
begin
  update citysight_assistant.guard set revision=revision+1 where singleton;
  select * into op from citysight_assistant.operations where kind=(case when p_kind='pricing_review' then 'call' else p_kind end) and request_id=p_request for update;
  if not found then return '{"ok":false,"reason":"missing"}'; end if;
  if p_kind='pricing_review' then
    update citysight_assistant.operations set disputed_nano=greatest(disputed_nano,hold_nano),state='unknown' where request_id=p_request;
    update citysight_assistant.guard set pricing_review_required=true where singleton;
    return '{"ok":true}';
  end if;
  if op.kind='work' then
    update citysight_assistant.operations set state='settled' where request_id=p_request;
    return '{"ok":true}';
  end if;
  -- Missing, negative or partial counters leave the full financial hold in place.
  if p_input is null or p_output is null or p_input<0 or p_output<0 then
    update citysight_assistant.operations set state='unknown' where request_id=p_request and state='pending';
    return '{"ok":true}';
  end if;
  if op.state='settled' and op.actual_input=p_input and op.actual_output=p_output then return '{"ok":true}'; end if;
  if (op.state='settled') or p_input>1047576 or p_output>op.max_output then
    -- Conflicting/unsupported provider reports cannot enable further spend.
    update citysight_assistant.operations set disputed_nano=greatest(disputed_nano,hold_nano,400::numeric*p_input+1600::numeric*p_output)
      where request_id=p_request;
    update citysight_assistant.guard set pricing_review_required=true where singleton;
    return '{"ok":false,"reason":"pricing_review"}';
  end if;
  update citysight_assistant.operations set state='settled',actual_input=p_input,actual_output=p_output where request_id=p_request;
  return '{"ok":true}';
end $$;

create function public.citysight_assistant_consume(p_session uuid,p_action uuid,p_expires timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp();
begin
  if p_session is null or p_action is null or p_expires is null or p_expires<=t or p_expires>t+interval '10 minutes 30 seconds'
    then return '{"ok":false,"reason":"expired"}'; end if;
  delete from citysight_assistant.consumed where expires_at<=t;
  insert into citysight_assistant.consumed values(p_session,p_action,p_expires) on conflict do nothing;
  if not found then return '{"ok":false,"reason":"replay"}'; end if;
  if p_expires<=clock_timestamp() then return '{"ok":false,"reason":"expired"}'; end if;
  return '{"ok":true}';
end $$;

create function public.citysight_assistant_usage() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'allowanceNanoUSD',5000000000,'accountedNanoUSD',coalesce(sum(charge_nano),0),
    'settledNanoUSD',coalesce(sum(charge_nano) filter(where state='settled' and disputed_nano is null),0),
    'unresolvedNanoUSD',coalesce(sum(charge_nano) filter(where state<>'settled' or disputed_nano is not null),0),
    'modelCalls',count(*),'settledCalls',count(*) filter(where state='settled' and disputed_nano is null),
    'anomalousCalls',count(*) filter(where disputed_nano is not null),
    'inputTokens',coalesce(sum(actual_input),0),'outputTokens',coalesce(sum(actual_output),0),
    'pricingReviewRequired',(select pricing_review_required from citysight_assistant.guard where singleton))
  from citysight_assistant.operations where kind='call';
$$;

revoke all on function public.citysight_assistant_reserve(text,uuid,text,uuid,uuid,integer,integer,integer),
  public.citysight_assistant_finish(text,uuid,bigint,bigint),public.citysight_assistant_consume(uuid,uuid,timestamptz),
  public.citysight_assistant_usage() from public,anon,authenticated;
grant execute on function public.citysight_assistant_reserve(text,uuid,text,uuid,uuid,integer,integer,integer),
  public.citysight_assistant_finish(text,uuid,bigint,bigint),public.citysight_assistant_consume(uuid,uuid,timestamptz),
  public.citysight_assistant_usage() to service_role;
