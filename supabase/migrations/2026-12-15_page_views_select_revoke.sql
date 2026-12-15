-- v65 · H1 — page_views 원본 행 노출 차단 (운영 DB 에 한 번 실행)
--
-- 무엇을 고치나
--   schema.sql 예전판이 page_views 에 `for select to anon using (true)` 정책과
--   `grant select` 를 주고 있었다. anon(publishable) 키는 index.html 에 공개돼 있으니
--   주소만 알면 누구나 전체 방문 기록(id·visitor_id·created_at)을 받아 갈 수 있었다.
--   visitor_id 는 기기마다 고정이라, 받아 가면 기기별 열람 이력을 시간순으로 재구성하거나
--   특정 기기가 지금 무엇을 보는지 지켜볼 수 있다.
--
-- 어떻게 바꾸나
--   SELECT 정책과 SELECT 권한만 회수한다. 앱이 쓰는 INSERT(5칸)는 그대로라
--   앱의 방문 집계는 계속 쌓인다. 집계는 오너 도구(방문 현황 미니앱 백엔드)가
--   service_role 키로 읽는다.
--
-- 실행 방법
--   Supabase 대시보드 → SQL Editor 에 아래를 붙여 실행한다. 여러 번 실행해도 안전하다.
--
-- 적용 확인
--   anon 키로 GET /rest/v1/page_views?select=id&limit=1 → 401 (예전에는 200 + 행)
--   anon 키로 POST /rest/v1/page_views (정상 행)         → 201 (계속 허용)
--   service_role 키로 같은 GET                            → 200

begin;

-- 1) 예전판이 만든 '누구나 읽기' 정책 제거
drop policy if exists "page_views: everyone can read" on public.page_views;

-- 2) SELECT 권한 회수(정책이 없어도 표 권한이 남아 있으면 막히지 않는다)
revoke select on table public.page_views from anon, authenticated;

-- 3) 쓰기 권한은 그대로 — 앱은 insert 만 한다
grant insert (event_type, place_id, utm_source, referrer_host, visitor_id)
  on table public.page_views to anon, authenticated;

-- 4) 오너 도구(방문 현황 미니앱 백엔드)가 집계를 읽는 권한
--    이 프로젝트는 새 표에 service_role 권한을 자동으로 주지 않는다(실제로 403 이 났다).
grant select on table public.page_views to service_role;

commit;
