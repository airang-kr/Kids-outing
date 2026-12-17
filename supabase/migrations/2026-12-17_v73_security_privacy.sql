-- 아이랑폴짝 v73 — 보안·규정 마이그레이션 (2026-12-17)
--   A1  reviews: anon·authenticated의 전체 SELECT 회수 → 공개 칸만 SELECT 허용(visitor_id 비공개)
--   A9  reviews: 임시조치(숨김) 칸 hidden·hidden_at·hidden_reason + RLS(hidden=false만 공개)
--   B3  place_suggestions: status를 pending/resolved/dismissed로 허용 + handled_at 칸
-- 여러 번 실행해도 안전하게 작성했습니다(idempotent). Supabase 대시보드 SQL Editor에 붙여 실행.

-- ── A9. reviews 임시조치(숨김) 칸 ─────────────────────────────
alter table public.reviews add column if not exists hidden boolean not null default false;
alter table public.reviews add column if not exists hidden_at timestamptz;
alter table public.reviews add column if not exists hidden_reason text;

comment on column public.reviews.visitor_id is '기기마다 다른 짧은 무작위 ID(8~40자). 같은 기기의 연속 도배를 막는 데만 쓰며 공개 조회 칸에는 넣지 않는다(v73)';
comment on column public.reviews.hidden is 'v73 임시조치(숨김) 여부. true면 공개 목록·별점 집계에서 빠진다';
comment on column public.reviews.hidden_at is '임시조치한 시각(30일 뒤 복원/삭제 판단용)';
comment on column public.reviews.hidden_reason is '임시조치 사유(신고 접수 내용 등 운영자 메모)';

drop policy if exists "reviews: everyone can read" on public.reviews;
create policy "reviews: everyone can read"
  on public.reviews
  for select
  to anon, authenticated
  using (not hidden);

-- ── A1. reviews 컬럼 단위 SELECT 권한 ─────────────────────────
-- 표 전체(visitor_id·hidden 포함) SELECT를 회수하고 공개 칸만 허용한다.
revoke all on table public.reviews from anon, authenticated;
revoke select (visitor_id, hidden, hidden_at, hidden_reason) on table public.reviews from anon, authenticated;
grant select (id, place_id, nickname, months, rating, text, created_at) on table public.reviews to anon, authenticated;
grant insert (place_id, nickname, months, rating, text, visitor_id) on table public.reviews to anon, authenticated;
-- 앱은 Prefer: return=representation 으로 등록 직후 행을 돌려받는다 — 공개 칸 SELECT 권한으로 동작한다.

-- ── B3. place_suggestions 처리 상태 ────────────────────────────
alter table public.place_suggestions add column if not exists handled_at timestamptz;
alter table public.place_suggestions drop constraint if exists place_suggestions_status_check;
alter table public.place_suggestions
  add constraint place_suggestions_status_check
  check (status in ('pending', 'resolved', 'dismissed'));

comment on column public.place_suggestions.status is '처리 상태: pending(대기) / resolved(처리 완료) / dismissed(반려·문제없음). 앱은 보내지 않는다';
comment on column public.place_suggestions.handled_at is '처리한 시각(v73)';
