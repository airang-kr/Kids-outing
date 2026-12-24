-- 아이랑폴짝 — 방문자 한 줄 후기·별점 + 나들이 장소 추천(제보) + 익명 방문 집계 테이블 (Supabase)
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
  visitor_id text check (visitor_id is null or visitor_id ~ '^[A-Za-z0-9]{8,40}$'),
  hidden boolean not null default false,
  hidden_at timestamptz,
  hidden_reason text,
  created_at timestamptz not null default now()
);

-- 이미 만들어 둔 표(v68 이전)에도 visitor_id 칸을 더한다(운영 DB 마이그레이션과 같은 모양).
alter table public.reviews add column if not exists visitor_id text;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.reviews'::regclass and conname = 'reviews_visitor_id_shape'
  ) then
    alter table public.reviews
      add constraint reviews_visitor_id_shape
      check (visitor_id is null or visitor_id ~ '^[A-Za-z0-9]{8,40}$');
  end if;
end $$;

-- v73: 임시조치(숨김) — 약관 7항의 24시간 임시조치·30일 뒤 복원/삭제에 쓴다.
--     운영자가 Table Editor/SQL에서 hidden=true로 바꾸면 공개 조회에서 빠진다(줄은 남아 되돌릴 수 있다).
alter table public.reviews add column if not exists hidden boolean not null default false;
alter table public.reviews add column if not exists hidden_at timestamptz;
alter table public.reviews add column if not exists hidden_reason text;

comment on table public.reviews is '아이랑폴짝 — 장소별 한 줄 후기·별점(1~5)';
comment on column public.reviews.place_id is '앱의 장소 ID (fest-…, regular-…, tourapi-…)';
comment on column public.reviews.months is '아이 개월 수(선택, 0~240)';
comment on column public.reviews.rating is '별점 1~5';
comment on column public.reviews.text is '한 줄 후기(1~120자)';
comment on column public.reviews.visitor_id is '기기마다 다른 짧은 무작위 ID(8~40자). 같은 기기의 연속 도배를 막는 데만 쓰며 공개 조회 칸에는 넣지 않는다(v73)';
comment on column public.reviews.hidden is 'v73 임시조치(숨김) 여부. true면 공개 목록·별점 집계에서 빠진다';
comment on column public.reviews.hidden_at is '임시조치한 시각(30일 뒤 복원/삭제 판단용)';
comment on column public.reviews.hidden_reason is '임시조치 사유(신고 접수 내용 등 운영자 메모)';

-- 목록: 장소별 최신순 / 카드 배지용 전체 집계
create index if not exists reviews_place_created_idx on public.reviews (place_id, created_at desc);
create index if not exists reviews_created_idx on public.reviews (created_at desc);
create index if not exists reviews_visitor_created_idx on public.reviews (visitor_id, created_at desc);

-- ─────────────────────────────────────────────────────────────
-- 2. RLS: 읽기·등록만, 수정·삭제는 정책 없음(=거부)
-- ─────────────────────────────────────────────────────────────
alter table public.reviews enable row level security;

drop policy if exists "reviews: everyone can read" on public.reviews;
create policy "reviews: everyone can read"
  on public.reviews
  for select
  to anon, authenticated
  using (not hidden);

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
-- 3. 역할 권한: 표 전체가 아니라 필요한 칸만 (v73 · 보안 A1)
--    id·created_at은 기본값으로만 채워지게 두어, 앱이 시각을 조작하지 못한다.
--    visitor_id·hidden 칸은 공개 조회에서 뺀다 — 공개 키로 부르면 401 permission denied.
--    앱은 core.js에서 필요한 칸만 지정해 읽는다(select=id,place_id,nickname,months,rating,text,created_at).
-- ─────────────────────────────────────────────────────────────
revoke all on table public.reviews from anon, authenticated;
revoke select on table public.reviews from anon, authenticated;
revoke select (visitor_id, hidden, hidden_at, hidden_reason) on table public.reviews from anon, authenticated;
grant select (id, place_id, nickname, months, rating, text, created_at) on table public.reviews to anon, authenticated;
grant insert (place_id, nickname, months, rating, text, visitor_id) on table public.reviews to anon, authenticated;

-- PostgREST가 새 행을 돌려주려면(Prefer: return=representation) select 권한이 필요하다 — 위에서 부여됨.

-- ─────────────────────────────────────────────────────────────
-- 3-1. 후기 서버 측 제한 (v69 · H4)
--    앱을 거치지 않고 API를 직접 불러도 막히도록 DB에서 한 번 더 본다.
--      ⓐ 주소(URL) ⓑ 이메일 ⓒ 전화번호·주민등록번호 ⓓ 같은 기기 10분 내 3건 초과
--    기기 ID(visitor_id)는 page_views 와 같은 익명 ID이고, 저장이 막힌 환경에서는 비어 있다.
--    그때는 '기기 모름' 묶음으로 10분 8건까지 허용한다(옛 화면·사생활 모드가 막히지 않게).
-- ─────────────────────────────────────────────────────────────
create or replace function public.reviews_guard() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  body text := coalesce(new.text, '');
  nick text := coalesce(new.nickname, '');
  recent integer := 0;
begin
  if body ~* 'https?://' or body ~* 'www\.[A-Za-z0-9-]+\.[A-Za-z]{2,}' then
    raise exception '후기에는 인터넷 주소(링크)를 적을 수 없어요. 알려 주실 곳은 불편·오류 제보로 보내 주세요.'
      using errcode = 'check_violation';
  end if;

  if body ~* '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' then
    raise exception '이메일 같은 개인정보는 후기에 적을 수 없어요. 불편·오류 제보로 보내 주세요.'
      using errcode = 'check_violation';
  end if;

  if body ~ '01[016789][-. ]?[0-9]{3,4}[-. ]?[0-9]{4}'
     or body ~ '(^|[^0-9])0[2-9][0-9]?[-.][0-9]{3,4}[-.][0-9]{4}([^0-9]|$)'
     or body ~ '(^|[^0-9])1[5-9][0-9]{2}[-. ]?[0-9]{4}([^0-9]|$)'
     or body ~ '[0-9]{6}[-.][0-9]{7}' then
    raise exception '전화번호·주민등록번호 같은 개인정보는 후기에 적을 수 없어요. 불편·오류 제보로 보내 주세요.'
      using errcode = 'check_violation';
  end if;

  -- v74 B5: 닉네임도 화면에 그대로 공개되는 자리 — 본문과 같은 주소·이메일·전화번호 제한을 건다.
  if nick ~* 'https?://' or nick ~* 'www\.[A-Za-z0-9-]+\.[A-Za-z]{2,}' then
    raise exception '닉네임에는 인터넷 주소(링크)를 적을 수 없어요. 다른 이름으로 바꿔 주세요.'
      using errcode = 'check_violation';
  end if;

  if nick ~* '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' then
    raise exception '이메일 같은 개인정보는 닉네임에 적을 수 없어요. 다른 이름으로 바꿔 주세요.'
      using errcode = 'check_violation';
  end if;

  if nick ~ '01[016789][-. ]?[0-9]{3,4}[-. ]?[0-9]{4}'
     or nick ~ '(^|[^0-9])0[2-9][0-9]?[-.][0-9]{3,4}[-.][0-9]{4}([^0-9]|$)'
     or nick ~ '(^|[^0-9])1[5-9][0-9]{2}[-. ]?[0-9]{4}([^0-9]|$)'
     or nick ~ '[0-9]{6}[-.][0-9]{7}' then
    raise exception '전화번호·주민등록번호 같은 개인정보는 닉네임에 적을 수 없어요. 다른 이름으로 바꿔 주세요.'
      using errcode = 'check_violation';
  end if;

  if new.visitor_id is not null then
    select count(*) into recent
      from public.reviews
     where visitor_id = new.visitor_id
       and created_at > now() - interval '10 minutes';
    if recent >= 3 then
      raise exception '같은 기기에서는 10분에 후기를 3건까지 남길 수 있어요. 잠시 뒤 다시 해 주세요.'
        using errcode = 'check_violation';
    end if;
  else
    select count(*) into recent
      from public.reviews
     where visitor_id is null
       and created_at > now() - interval '10 minutes';
    if recent >= 8 then
      raise exception '지금 후기가 많이 몰려 잠시 등록이 제한됐어요. 몇 분 뒤 다시 해 주세요.'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.reviews_guard() is
  '아이랑폴짝 v69·v74 — 후기 본문·닉네임의 주소·개인정보와 단시간 도배를 DB에서 막는다(앱을 거치지 않은 직접 호출도 포함)';

drop trigger if exists reviews_guard_before_insert on public.reviews;
create trigger reviews_guard_before_insert
  before insert on public.reviews
  for each row execute function public.reviews_guard();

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
  status text not null default 'pending' check (status in ('pending', 'resolved', 'dismissed')),
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

-- v73: 처리 완료 표시가 가능하도록 상태를 '대기/처리 완료/반려'로 허용하고 처리 시각 칸을 더한다.
--     (앱은 4개 칸만 insert할 수 있어 status·handled_at을 조작할 수 없다. 운영자가 Table Editor에서 바꾼다.)
alter table public.place_suggestions add column if not exists handled_at timestamptz;
alter table public.place_suggestions drop constraint if exists place_suggestions_status_check;
alter table public.place_suggestions
  add constraint place_suggestions_status_check
  check (status in ('pending', 'resolved', 'dismissed'));

comment on table public.place_suggestions is '아이랑폴짝 — 방문자가 보낸 나들이 장소 추천·불편 제보·후기 신고(제보함). 확인 후 목록 반영';
comment on column public.place_suggestions.place_name is '접두사로 종류를 구분: [불편제보] / [권리침해신고] / [기타문의]';
comment on column public.place_suggestions.status is '처리 상태: pending(대기) / resolved(처리 완료) / dismissed(반려·문제없음). 앱은 보내지 않는다';
comment on column public.place_suggestions.handled_at is '처리한 시각(v73)';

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

-- ─────────────────────────────────────────────────────────────
-- 6. 익명 방문·장소 열람·행동 집계 (page_views)
--    앱이 화면을 열 때 'visit', 장소 상세를 열 때 'place_view' 한 줄을 남긴다.
--    v93부터 행동(전환) 4종도 같은 표에 남긴다:
--      outbound_click(공식 예매·안내 버튼 클릭) · favorite(장소 저장 추가) · share(공유 버튼) · search_zero(검색 결과 0건)
--      search_zero 에는 검색어 원문을 담지 않는다(place_id null).
--    누가 왔는지는 모르고(이름·번호·IP 없음), 이 기기의 짧은 무작위 visitor_id 하나로만 구분한다.
--    유입은 utm_source(공유 링크 표시)와 referrer_host(넘어온 사이트 이름)만 본다.
--    앱은 insert만 하고 응답을 받지 않는다(Prefer: return=minimal). 고치기·지우기는 막는다.
--    ⚠️ 원본 행은 anon 이 읽을 수 없다(v65). visitor_id 는 기기마다 고정이라, 읽히면
--       누가 언제 무엇을 보는지 재구성할 수 있다. 그래서 SELECT 정책·권한을 주지 않고
--       집계는 오너 도구(방문 현황 미니앱)가 service_role 키로 읽는다.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.page_views (
  id uuid primary key default gen_random_uuid(),
  event_type text not null default 'visit' check (event_type in ('visit', 'place_view', 'outbound_click', 'favorite', 'share', 'search_zero')),
  place_id text check (place_id is null or place_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  utm_source text check (utm_source is null or char_length(utm_source) <= 40),
  referrer_host text check (referrer_host is null or char_length(referrer_host) <= 80),
  visitor_id text check (visitor_id is null or char_length(visitor_id) <= 40),
  created_at timestamptz not null default now()
);

comment on table public.page_views is '아이랑폴짝 — 익명 방문(visit)·장소 열람(place_view)·행동(전환) 집계';
comment on column public.page_views.event_type is 'visit(앱을 엶) / place_view(장소 상세) / outbound_click(공식 예매·안내 클릭) / favorite(저장 추가) / share(공유) / search_zero(검색 0건, 검색어 미저장)';
comment on column public.page_views.place_id is 'place_view·outbound_click·favorite·share 일 때의 장소 ID (visit·search_zero·앱 전체 공유는 null)';
comment on column public.page_views.utm_source is '공유 링크의 utm_source(최대 40자)';
comment on column public.page_views.referrer_host is '넘어온 사이트 host(내 도메인·빈 값은 null, 최대 80자)';
comment on column public.page_views.visitor_id is '이 기기에만 두는 짧은 무작위 ID(최대 40자, 개인 식별 정보 아님)';

-- 최신순 전체 · 이벤트별 최신순(인기 장소·유입 표 만들 때)
create index if not exists page_views_created_idx on public.page_views (created_at desc);
create index if not exists page_views_type_created_idx on public.page_views (event_type, created_at desc);

alter table public.page_views enable row level security;

-- SELECT 정책을 만들지 않는다 → 앱(anon)은 방문 원본을 읽을 수 없다(v65 H1).
-- 예전판이 만든 '누구나 읽기' 정책이 남아 있으면 지운다.
drop policy if exists "page_views: everyone can read" on public.page_views;

drop policy if exists "page_views: anyone can add" on public.page_views;
create policy "page_views: anyone can add"
  on public.page_views
  for insert
  to anon, authenticated
  with check (
    event_type in ('visit', 'place_view', 'outbound_click', 'favorite', 'share', 'search_zero')
    and (place_id is null or place_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$')
    and (utm_source is null or char_length(utm_source) <= 40)
    and (referrer_host is null or char_length(referrer_host) <= 80)
    and (visitor_id is null or char_length(visitor_id) <= 40)
  );

-- UPDATE·DELETE 정책은 만들지 않는다 → anon은 남의 방문 기록을 고치거나 지울 수 없다.
-- SELECT 권한도 주지 않는다(v65 H1: 원본 노출 차단). 남은 SELECT 권한이 있으면 회수한다.
revoke all on table public.page_views from anon, authenticated;
revoke select on table public.page_views from anon, authenticated;
grant insert (event_type, place_id, utm_source, referrer_host, visitor_id) on table public.page_views to anon, authenticated;
-- 오너 도구(방문 현황 미니앱 백엔드)가 집계를 읽을 수 있게 service_role 에는 SELECT 를 준다.
-- 이 키는 브라우저에 넣지 않는다(RLS 를 넘어가므로 공개되면 전부 보인다).
grant select on table public.page_views to service_role;

-- 앱은 id·created_at을 보내지 않는다(기본값으로만 채워져 시각·식별자를 조작할 수 없다).
-- 오너 도구(방문 현황 미니앱)는 service_role 키로 읽는다. 키는 미니앱 데이터 폴더의
-- supabase_service_key 파일(600)이나 백엔드 환경변수(KIDS_SUPABASE_SERVICE_KEY)로만 넣는다.
-- 그래서 anon 키(브라우저에 공개)로는 어떤 원본 행도 나가지 않는다.
-- 확인용(오너): Supabase SQL Editor
--   select event_type, count(*) from public.page_views where created_at > now() - interval '7 days' group by 1;
--   select place_id, count(*) as views from public.page_views
--     where event_type = 'place_view' and created_at > now() - interval '7 days'
--     group by 1 order by views desc limit 20;
--   select referrer_host, utm_source, count(*) as visits from public.page_views
--     where event_type = 'visit' and created_at > now() - interval '7 days'
--     group by 1, 2 order by visits desc limit 20;
