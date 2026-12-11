-- 아이랑폴짝 — 방문자 한 줄 후기·별점 + 나들이 장소 추천(제보) 테이블 (Supabase)
--
-- 쓰는 법
--   1) Supabase 프로젝트 → SQL Editor 에 이 파일 전체를 붙여 실행
--      (또는 supabase/migrations/… 로 두고 `supabase db push`)
--   2) index.html 의 assets/core.js 스크립트 앞에 두 줄을 넣는다.
--        window.KIDS_SUPABASE_URL = "https://<프로젝트>.supabase.co";
--        window.KIDS_SUPABASE_ANON_KEY = "<anon public key>";
--   3) 앱에서 후기를 남겨 보고, Table Editor → reviews 에 행이 쌓이는지 확인.
--
-- 앱은 anon 키 하나로만 동작한다(로그인 없음).
-- 그래서 권한은 "읽기 + 새 후기 등록"만 주고, 고치기·지우기는 막는다.
-- anon 키는 공개돼도 되는 키이고, 실제 권한은 아래 RLS가 정한다.
-- service_role 키는 절대 앱에 넣지 않는다(RLS를 통째로 넘어간다).

-- ─────────────────────────────────────────────────────────────
-- 1. 테이블
-- ─────────────────────────────────────────────────────────────
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  place_id text not null check (place_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  nickname text not null default '익명' check (char_length(nickname) between 1 and 16),
  months integer check (months is null or (months between 0 and 240)),
  rating integer not null check (rating between 1 and 5),
  text text not null check (char_length(btrim(text)) between 1 and 120),
  created_at timestamptz not null default now()
);

comment on table public.reviews is '아이랑폴짝 — 장소별 한 줄 후기·별점(1~5)';
comment on column public.reviews.place_id is '앱의 장소 ID (fest-…, regular-…, tourapi-…)';
comment on column public.reviews.months is '아이 개월 수(선택, 0~240)';
comment on column public.reviews.rating is '별점 1~5';
comment on column public.reviews.text is '한 줄 후기(1~120자)';

-- 목록: 장소별 최신순 / 카드 배지용 전체 집계
create index if not exists reviews_place_created_idx on public.reviews (place_id, created_at desc);
create index if not exists reviews_created_idx on public.reviews (created_at desc);

-- ─────────────────────────────────────────────────────────────
-- 2. RLS: 읽기·등록만, 수정·삭제는 정책 없음(=거부)
-- ─────────────────────────────────────────────────────────────
alter table public.reviews enable row level security;

drop policy if exists "reviews: everyone can read" on public.reviews;
create policy "reviews: everyone can read"
  on public.reviews
  for select
  to anon, authenticated
  using (true);

drop policy if exists "reviews: anyone can add" on public.reviews;
create policy "reviews: anyone can add"
  on public.reviews
  for insert
  to anon, authenticated
  with check (
    place_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'
    and char_length(btrim(text)) between 1 and 120
    and char_length(nickname) between 1 and 16
    and rating between 1 and 5
    and (months is null or months between 0 and 240)
  );

-- UPDATE·DELETE 정책은 만들지 않는다 → anon은 남의 후기를 고치거나 지울 수 없다.

-- ─────────────────────────────────────────────────────────────
-- 3. 역할 권한: 표 전체가 아니라 필요한 칸만
--    (id·created_at은 기본값으로만 채워지게 두어, 앱이 시각을 조작하지 못한다)
-- ─────────────────────────────────────────────────────────────
revoke all on table public.reviews from anon, authenticated;
grant select on table public.reviews to anon, authenticated;
grant insert (place_id, nickname, months, rating, text) on table public.reviews to anon, authenticated;

-- PostgREST가 새 행을 돌려주려면(Prefer: return=representation) select 권한이 필요하다 — 위에서 부여됨.

-- ─────────────────────────────────────────────────────────────
-- 4. 확인용 (필요할 때만)
-- ─────────────────────────────────────────────────────────────
-- select place_id, count(*) as count, round(avg(rating)::numeric, 1) as avg_rating
--   from public.reviews group by place_id order by count desc limit 20;
--
-- 후기가 많아져 앱이 별점 칸을 전부 받아 세는 방식(2000건)이 부담이 되면,
-- 아래 뷰처럼 DB에서 집계하고 앱의 supabaseReviews.summary()를 뷰 조회로 바꾸면 된다.
-- create or replace view public.review_stats
--   with (security_invoker = true) as
--   select place_id,
--          count(*)::int as count,
--          count(rating)::int as "ratingCount",
--          coalesce(sum(rating), 0)::int as "ratingSum"
--   from public.reviews
--   group by place_id;
-- grant select on public.review_stats to anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- 5. 나들이 장소 추천(제보) 테이블
--    앱의 ➕ 장소 추천 시트가 여기로 insert만 한다. 보낸 제보는 화면에 바로 뜨지 않고,
--    오너가 Table Editor에서 확인한 뒤 정식 목록에 올린다(그래서 select 권한을 주지 않는다).
--    insert 권한이 네 칸뿐이라 앱이 status·created_at을 조작할 수 없다.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.place_suggestions (
  id uuid primary key default gen_random_uuid(),
  place_name text not null check (char_length(btrim(place_name)) between 2 and 40),
  region text not null check (char_length(btrim(region)) between 2 and 30),
  reason text not null check (char_length(btrim(reason)) between 5 and 120 and reason !~* 'https?://'),
  official_url text check (official_url is null or (char_length(official_url) <= 200 and official_url ~* '^https://')),
  status text not null default 'pending' check (status = 'pending'),
  created_at timestamptz not null default now()
);

comment on table public.place_suggestions is '아이랑폴짝 — 방문자가 보낸 나들이 장소 추천(제보함). 확인 후 목록 반영';
comment on column public.place_suggestions.status is '처리 상태(pending만 허용). 앱은 보내지 않는다';

create index if not exists suggestions_created_idx on public.place_suggestions (created_at desc);

alter table public.place_suggestions enable row level security;

drop policy if exists "suggestions: anyone can submit" on public.place_suggestions;
create policy "suggestions: anyone can submit"
  on public.place_suggestions for insert to anon, authenticated
  with check (
    char_length(btrim(place_name)) between 2 and 40
    and char_length(btrim(region)) between 2 and 30
    and char_length(btrim(reason)) between 5 and 120
    and reason !~* 'https?://'
    and (official_url is null or (char_length(official_url) <= 200 and official_url ~* '^https://'))
    and status = 'pending'
  );

-- SELECT 정책도 만들지 않는다 → 앱(anon)은 제보를 읽을 수 없다.
revoke all on table public.place_suggestions from anon, authenticated;
grant insert (place_name, region, reason, official_url) on table public.place_suggestions to anon, authenticated;

-- 앱은 Prefer: return=minimal 로 보낸다. select 권한이 없어 return=representation 은 401이 난다.
-- 새 제보 보기(오너): Supabase 대시보드 Table Editor → place_suggestions
