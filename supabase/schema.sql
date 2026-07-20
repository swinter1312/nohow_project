create extension if not exists pgcrypto;

create table if not exists public.knowhow (
  id uuid primary key default gen_random_uuid(),
  knowhow_id text not null unique,
  title text not null,
  category jsonb not null,
  tags text[] not null check (cardinality(tags) > 0),
  content jsonb not null,
  source jsonb not null default '{"input_type":"manual"}'::jsonb,
  review jsonb not null default '{"status":"pending_review"}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.knowhow enable row level security;

drop policy if exists "approved knowhow can be read" on public.knowhow;
create policy "approved knowhow can be read" on public.knowhow
  for select using ((review ->> 'status') = 'approved');

create index if not exists knowhow_review_status_idx on public.knowhow ((review ->> 'status'));
create index if not exists knowhow_tags_idx on public.knowhow using gin (tags);
create index if not exists knowhow_category_idx on public.knowhow using gin (category);

insert into public.knowhow (knowhow_id, title, category, tags, content, source, review)
values (
  'KH-2026-000123',
  '컨베이어 기동 직후 OC 트립 반복 발생',
  '{"primary":"전기","secondary":"인버터 > 과전류"}'::jsonb,
  array['컨베이어', 'OC 트립', '인버터', '모터', '가속시간'],
  '{"상황":"컨베이어 기동 직후 인버터에서 OC 트립이 발생하고 모터가 정상 속도까지 올라가지 못한다.","원인":"구동부 롤러·체인의 이물 또는 기계적 걸림, 인버터 가속 시간이 너무 짧게 설정된 경우가 많다.","조치":"설비를 정지하고 전원을 차단한 뒤 잔류 에너지를 확인한다. 롤러와 체인에 걸림·이물이 있는지 점검한다. 기계 이상이 없으면 트립 이력과 가속 시간을 확인한다.","주의사항":"전원 차단과 잔류 에너지 확인 없이 구동부를 점검하지 않는다. 인버터 보호 설정값을 임의로 높이지 않는다."}'::jsonb,
  '{"display_name":"김OO 선배","experience_years":18,"input_type":"manual"}'::jsonb,
  '{"status":"approved"}'::jsonb
)
on conflict (knowhow_id) do nothing;
