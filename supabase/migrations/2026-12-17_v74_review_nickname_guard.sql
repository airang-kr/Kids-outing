-- v74 · B5 — 후기 닉네임에도 이메일·전화번호·주소 차단 (운영 DB 에 한 번 실행)
--
-- 무엇을 고치나
--   v69 트리거(reviews_guard)는 본문(text)만 검사했다. 닉네임(nickname)은 화면에 그대로
--   공개되는 칸인데 같은 검사가 없어, 닉네임에 이메일(test@example.com)을 넣은 후기가 저장됐다.
--   (2026-12-17 v73 점검 중 실제 1건이 들어간 것을 확인 — 운영 DB에서 삭제 필요)
--
-- 어떻게 바꾸나
--   1) BEFORE INSERT 트리거 reviews_guard 가 본문과 같은 규칙으로 nickname 도 검사한다.
--        ⓐ 주소(URL) ⓑ 이메일 ⓒ 전화번호·주민등록번호 → 한국어 안내와 함께 거부
--   2) 앱(core.js)의 입력 화면·저장 직전 검증에도 같은 규칙을 넣었다(이미 v74 배포분).
--
-- 실행 방법
--   Supabase 대시보드 → SQL Editor 에 아래를 붙여 실행한다. 여러 번 실행해도 안전하다.
--
-- 적용 확인
--   닉네임 test@example.com   후기 POST → 400 (이메일 같은 개인정보는 닉네임에…)
--   닉네임 010-1234-5678      후기 POST → 400 (전화번호·주민등록번호 같은…)
--   닉네임 https://spam.test  후기 POST → 400 (닉네임에는 인터넷 주소…)
--   보통 닉네임(예: 두부맘)    후기 POST → 201

begin;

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

  -- v74 B5: 닉네임도 화면에 그대로 공개되는 자리 — 본문과 같은 제한을 건다.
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
  '아이랑폴짝 v69·v74 — 후기 본문·닉네임의 주소·개인정보와 단시간 도배를 DB에서 막는다(앱을 거치지 않은 직접 호출도 포함)';

drop trigger if exists reviews_guard_before_insert on public.reviews;
create trigger reviews_guard_before_insert
  before insert on public.reviews
  for each row execute function public.reviews_guard();

commit;

-- ── 운영 DB에 남아 있는 v73 점검용 테스트 후기 1건 삭제(부록 A) ──
-- delete from public.reviews where id = 'cbf02359-c876-4db5-9e83-2fa6d93ed0a3';
