-- v69 · H4 — 후기·공개 쓰기의 서버 측 제한 (운영 DB 에 한 번 실행)
--
-- 무엇을 고치나
--   지금까지 후기(reviews)의 insert 정책은 글자수·별점 범위만 봤다. 그래서
--   ㆍ앱을 거치지 않고 API를 직접 부르면 브라우저 검사(전화번호·이메일·주민번호)가 그대로 우회되고
--   ㆍ같은 사람이 몇 초에 몇 건을 넣는지 아무도 세지 않았다(스크립트 하나로 수천 건 도배 가능).
--
-- 어떻게 바꾸나
--   1) reviews 에 visitor_id 칸을 더한다(page_views 와 같은 기기 익명 ID, 8~40자 영숫자).
--   2) BEFORE INSERT 트리거가 ⓐ 주소(URL) ⓑ 전화번호·주민등록번호 ⓒ 이메일 ⓓ 10분 내 3건 초과를 거부한다.
--      기기 ID가 없는 요청(사생활 모드·옛 화면)은 '기기 모름' 묶음으로 10분 8건까지 허용한다.
--   3) anon 의 insert 권한에 visitor_id 칸을 더한다(앱이 보낼 수 있게).
--
--   화면은 그대로다. 거부 사유는 한국어 안내 문구로 돌아가 앱이 토스트로 보여 준다(v69 core.js).
--
-- 실행 방법
--   Supabase 대시보드 → SQL Editor 에 아래를 붙여 실행한다. 여러 번 실행해도 안전하다.
--
-- 적용 확인
--   같은 기기 ID로 4건째 POST                → 400 (10분 3건 초과)
--   본문에 https://… / 010-1234-5678 / a@b.co → 400 (주소·개인정보)
--   보통 후기 1건 POST                        → 201
--   옛 화면(visitor_id 없음) 1건 POST         → 201

begin;

-- 1) 기기 익명 ID 칸 (page_views.visitor_id 와 같은 모양)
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

comment on column public.reviews.visitor_id is
  '이 기기에만 두는 짧은 무작위 ID(8~40자). 같은 기기의 연속 도배를 막는 데만 쓴다';

create index if not exists reviews_visitor_created_idx on public.reviews (visitor_id, created_at desc);

-- 2) 서버 측 검사 트리거
create or replace function public.reviews_guard() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  body text := coalesce(new.text, '');
  recent integer := 0;
begin
  -- ⓐ 주소(링크) — 광고·스팸
  if body ~* 'https?://' or body ~* 'www\.[A-Za-z0-9-]+\.[A-Za-z]{2,}' then
    raise exception '후기에는 인터넷 주소(링크)를 적을 수 없어요. 알려 주실 곳은 불편·오류 제보로 보내 주세요.'
      using errcode = 'check_violation';
  end if;

  -- ⓑ 이메일
  if body ~* '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' then
    raise exception '이메일 같은 개인정보는 후기에 적을 수 없어요. 불편·오류 제보로 보내 주세요.'
      using errcode = 'check_violation';
  end if;

  -- ⓒ 전화번호(휴대전화·지역번호·대표번호)와 주민등록번호
  if body ~ '01[016789][-. ]?[0-9]{3,4}[-. ]?[0-9]{4}'
     or body ~ '(^|[^0-9])0[2-9][0-9]?[-.][0-9]{3,4}[-.][0-9]{4}([^0-9]|$)'
     or body ~ '(^|[^0-9])1[5-9][0-9]{2}[-. ]?[0-9]{4}([^0-9]|$)'
     or body ~ '[0-9]{6}[-.][0-9]{7}' then
    raise exception '전화번호·주민등록번호 같은 개인정보는 후기에 적을 수 없어요. 불편·오류 제보로 보내 주세요.'
      using errcode = 'check_violation';
  end if;

  -- ⓓ 같은 기기의 단시간 도배 — 10분에 3건까지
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
    -- 기기 ID를 못 만든 환경(사생활 모드·옛 화면)은 '기기 모름' 묶음으로 넉넉하게 한 번만 막는다.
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
  '아이랑폴짝 v69 — 후기 주소·개인정보·단시간 도배를 DB에서 막는다(앱을 거치지 않은 직접 호출도 포함)';

drop trigger if exists reviews_guard_before_insert on public.reviews;
create trigger reviews_guard_before_insert
  before insert on public.reviews
  for each row execute function public.reviews_guard();

-- 3) 앱(anon)이 visitor_id 를 함께 보낼 수 있게 권한 추가
grant insert (place_id, nickname, months, rating, text, visitor_id)
  on table public.reviews to anon, authenticated;

commit;
