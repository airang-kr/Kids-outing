# 아이랑폴짝 — 독립 웹앱(PWA)

전국 아이 축제·특별전과 상시 나들이 **196곳**(수기 161곳 + TourAPI 53건 중 중복 18건 제외)과
지자체 반값여행·관광주민증·가족 할인 혜택 **18건**을 목록·지도·주차 꿀팁·월령 배지로 보는 앱입니다. 서버 없이 정적 호스팅에 그대로 올려도
목록·상세·길찾기·후기가 모두 동작하고, 홈 화면에 설치하면 앱처럼 열립니다.

- 미니앱(`mini-apps/kids-outing/`)과 화면은 같지만, 미니앱 런타임 제약(고유 링크 100개,
  `prompt:` 링크, `embed/` 지도, 백엔드 필수)을 모두 걷어낸 배포용 버전입니다.
- 나중에 Capacitor로 감싸 스토어에 올릴 수 있게 파일을 상대경로로만 엮었습니다.

## 폴더

```
webapp/kids-outing/
├── index.html            화면 + 앱 로직 (수기 데이터 161곳 = 축제 76 + 상시 85)
├── assets/core.js        DOM을 모르는 계산: 중복 제거 · 길찾기 주소 · 공식 링크 · 캘린더(.ics) · 후기 저장소 · 장소 추천 등록 · 방문 집계
├── data/tourapi.js       TourAPI 목록 53건 + 상세 53건 + 최종 확인일 (자동 생성)
├── data/benefits.js      반값여행·관광주민증·가족 할인 18건 + 최종 확인일 (2026-12-12)
├── supabase/schema.sql   후기·별점 + 장소 추천(제보) + 익명 방문 집계 테이블 + RLS (Supabase에 붙여 실행)
├── manifest.json         PWA 매니페스트
├── robots.txt            검색 로봇 허용 + 사이트맵 주소
├── sw.js                 서비스워커(정적 자산 캐시 · 오프라인)
├── icons/                앱 아이콘 (192 · 512 · maskable · apple-touch 180 · favicon)
├── p/<id>/               장소별 정적 페이지 196개 (검색·카톡 미리보기용, tools/build_seo.py가 생성)
├── guide/                지역·테마 검색 가이드 61개 + 허브 (같은 생성기가 만든 정적 페이지)
├── privacy/              개인정보처리방침 (수집 항목·위치 미전송·익명 통계·아동·삭제 요청)
├── terms/                이용약관 · 출처 · 면책 (TourAPI·공공누리, 후기 규칙, 환불·사업자 정보)
├── sitemap.xml           메인 + 가이드 허브 + 가이드 61 + 장소 196 + 법적 안내 2 = 261 URL (자동 생성)
├── tools/export_data.py  TourAPI 데이터를 data/tourapi.js로 다시 굽기
├── tools/build_seo.py    p/ · guide/ · sitemap.xml 다시 만들기 (python3 tools/build_seo.py --mirror ../repos/kids-outing)
├── tools/make_icons.py   아이콘 다시 그리기
├── tools/patch_index.py  미니앱 index.html → 이 폴더 index.html 변환 기록
└── tests/verify.py       검증 스크립트(브라우저 없이 실행)
```

## 로컬에서 보기

`index.html`을 더블클릭해도 화면은 뜨지만, 서비스워커·매니페스트는 `http://`에서만 동작합니다.

```bash
cd webapp/kids-outing
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000
```

검증(브라우저 불필요, quickjs + 최소 DOM 스텁):

```bash
python3 tests/verify.py
```

## 배포

어디든 **빌드 없이 이 폴더를 그대로** 올리면 됩니다. (`npm install` 없음)

### GitHub Pages

1. 이 폴더를 저장소에 올립니다(예: `docs/` 아래에 두면 설정이 간단합니다).
2. 저장소 → Settings → Pages → Source `Deploy from a branch`, Branch `main` / 폴더 `/docs`(또는 `/root`).
3. `https://<아이디>.github.io/<저장소>/` 로 열립니다. 상대경로만 써서 하위 경로 배포도 그대로 동작합니다.

### Vercel

1. `vercel` CLI 또는 대시보드에서 저장소를 연결합니다.
2. Framework Preset `Other`, Build Command 비움, Output Directory를 이 폴더로 지정합니다.
3. 커스텀 도메인을 붙이면 https가 자동입니다.

### Cloudflare Pages

1. 저장소 연결 → Framework preset `None` → Build command 비움 → Build output directory `webapp/kids-outing`.
2. 배포 후 `*.pages.dev` 주소가 나옵니다.

### 홈 화면에 설치

- **iPhone(Safari)**: 공유 → 홈 화면에 추가
- **Android(Chrome)**: 주소창 오른쪽 메뉴 → 앱 설치

배포 주소가 나오면 `index.html`의 `og:image`를 `https://내주소/icons/icon-512.png` 같은 **절대 주소**로
바꿔 주세요. 상대경로로 두면 카카오톡·SNS 미리보기에 썸네일이 뜨지 않습니다.

## 데이터 갱신

TourAPI 원본은 미니앱의 파이썬 모듈입니다. 그쪽을 고친 뒤 아래를 다시 돌립니다.

```bash
python3 tools/export_data.py          # data/tourapi.js 갱신
python3 tools/export_data.py --json   # data/tourapi.json도 함께 필요할 때
python3 tests/verify.py               # 건수·링크 다시 확인
```

### 아이 동반과 무관한 행사 걸러내기

TourAPI에는 마라톤·뷰티 박람회·성인 공연처럼 아이와 가기 어려운 행사도 축제로 올라옵니다.
`mini-apps/kids-outing/tourapi_data.py`의 `IRRELEVANT_IDS`(직접 확인해 뺀 12곳과 이유),
`IRRELEVANT_TITLE_RE`(제목 키워드), `IRRELEVANT_AGE_RE`(상세 관람 연령)가 그 기준이고,
`is_kid_friendly()`·`filter_festivals()`가 목록을 만들 때마다 적용합니다.
`tools/export_data.py`는 걸러 낸 건수와 이유를 실행할 때 함께 출력합니다.

`data/tourapi.js`는 fetch가 아니라 `<script>`로 읽습니다. 그래서 CORS·`file://` 문제가 없고,
서비스워커가 캐시하면 비행기 모드에서도 상세가 열립니다.

## 백엔드 연결(선택)

지금 배포본은 **Supabase 공용 모드**입니다(2026-12-11 연결). 상세는 번들에서 읽고, 한 줄 후기·별점은
Supabase `public.reviews`에 쌓여 방문자끼리 공유됩니다. 설정이 비거나 요청이 실패하면 이 기기
`localStorage`(`kidsout_reviews_v1`)로 물러납니다.

- 프로젝트: `https://gpxcvmvhkkdyeuxyfyxm.supabase.co` (테이블·RLS는 `supabase/schema.sql`)
- 키: Supabase 새 방식의 publishable 키(`sb_publishable_…`)를 `index.html` 인라인 스크립트에 둡니다.
  실측 결과 이 키는 `apikey` 헤더만으로도, `apikey`+`Authorization: Bearer` 조합으로도 200을 줍니다
  (앱은 기존대로 둘 다 보냅니다). 읽기·등록 권한은 전부 RLS가 정합니다.

우선순위는 **Supabase → Flask API → localStorage** 입니다. 설정이 비면 조용히 다음 단계로
내려가고, 요청이 실패해도 화면은 멈추지 않습니다(이 기기에 남은 후기로 계속).

### 1) Supabase (현재 적용됨 · 서버 코드 없음)

1. Supabase 프로젝트를 만들고 **SQL Editor**에서 `supabase/schema.sql` 전체를 실행합니다.
   `public.reviews` 테이블과 RLS(읽기·등록만, 수정·삭제 차단)가 함께 만들어집니다.
2. `index.html`에서 `assets/core.js` 스크립트 **앞**에 두 줄을 넣습니다.

   ```html
   <script>
     window.KIDS_SUPABASE_URL = "https://<프로젝트>.supabase.co";
     window.KIDS_SUPABASE_ANON_KEY = "<anon public key>";
   </script>
   ```

3. 앱에서 별점·후기를 남기고 Table Editor → `reviews`에 행이 쌓이는지 확인합니다.

앱이 쓰는 PostgREST 경로는 아래와 같습니다(anon 키는 헤더로만 보내고 URL에 넣지 않습니다).

| 요청 | 용도 |
| --- | --- |
| `GET /rest/v1/reviews?select=place_id,rating&limit=2000` | 카드·시트의 장소별 평균 별점·후기 수 집계 |
| `GET /rest/v1/reviews?place_id=eq.<id>&select=id,place_id,nickname,months,rating,text,created_at&order=created_at.desc&limit=50` | 장소 후기 목록(전체 수는 `Prefer: count=exact`의 `Content-Range`) |
| `POST /rest/v1/reviews` | 후기 등록 `{place_id, nickname, months, rating, text}` (`Prefer: return=representation`) |
| `POST /rest/v1/place_suggestions` | ➕ 장소 추천(제보) `{place_name, region, reason, official_url}` (`Prefer: return=minimal`) |
| `POST /rest/v1/page_views` | 익명 방문 `{event_type, place_id, utm_source, referrer_host, visitor_id}` (`Prefer: return=minimal`) |

평균은 지금 브라우저에서 셉니다. 후기가 2000건을 넘어가면 `schema.sql` 끝에 적어 둔
`review_stats` 뷰처럼 DB 집계로 옮기면 됩니다.

### ➕ 나들이 장소 추천(제보)

목록에 없는 곳을 방문자가 알려 주는 입구입니다. 보낸 제보는 화면에 바로 뜨지 않고
`public.place_suggestions`(제보함)에만 쌓입니다. 오너가 Supabase Table Editor에서 확인한 뒤
직접 목록(`index.html`의 `FESTIVALS`·`REGULARS`)에 올립니다.

- `place_suggestions`는 **insert 권한만** 줍니다(select 없음). 그래서 앱은 등록 응답을 받지 않도록
  `Prefer: return=minimal`로 보냅니다. `return=representation`을 쓰면 401이 납니다.
- 앱 쪽 검사(`core.js`의 `suggestionCheck`)와 DB의 check·RLS가 같은 기준입니다:
  이름 2~40자 · 지역 2~30자 · 추천 이유 5~120자(링크 `http(s)://` 금지) · 공식 링크는 `https://`로
  시작하는 200자 이하(선택).
- 봇·스팸 차단: 숨김 허니팟(`#sgSite`, `aria-hidden`·`tabindex="-1"`·화면 밖 배치)이 채워지면
  API 호출 없이 조용히 닫고, 보낸 뒤 1분 동안은 `localStorage` 쿨다운으로 막습니다.
- 보낸 값은 화면에 다시 그리지 않습니다(다른 사람이 쓴 글 → `textContent`만 사용).

### 📊 익명 방문 집계 (page_views)

화면을 열면 `visit`, 장소 상세를 열면 `place_view` 한 줄을 `public.page_views`에 남깁니다.
**누가 왔는지는 모릅니다** — 이름·번호·IP 없이, 이 기기 `localStorage`에 둔 짧은 무작위 ID
(`kidapp_vid_v1`, 20자) 하나로만 구분합니다. 유입은 공유 링크의 `utm_source`와
넘어온 사이트 이름(`referrer_host`, 내 도메인·빈 값은 버림)만 봅니다.

- `POST /rest/v1/page_views` `{event_type, place_id, utm_source, referrer_host, visitor_id}`,
  `Prefer: return=minimal` — 응답을 받지 않습니다(화면은 이걸 기다리지도, 읽지도 않음).
- `visit`은 탭(세션)당 1번, `place_view`는 같은 탭에서 장소마다 1번(`sessionStorage` 표시).
- **표가 없거나(404) 네트워크가 끊겨도 조용히 끝납니다** — `createTracker()`의 Promise는
  `{ok:false}`로만 끝나며 reject 하지 않아서 화면 동작에 영향이 없습니다.
- 표를 만들려면 `supabase/schema.sql`의 6번(맨 아래)을 SQL Editor에서 한 번 실행합니다.
  앱은 insert 5칸만 보낼 수 있고(시각·id는 DB 기본값), 수정·삭제 권한은 없습니다.
- 보는 법(오너, SQL Editor):

  ```sql
  select event_type, count(*) from public.page_views
   where created_at > now() - interval '7 days' group by 1;
  select place_id, count(*) as views from public.page_views
   where event_type = 'place_view' and created_at > now() - interval '7 days'
   group by 1 order by views desc limit 20;
  select referrer_host, utm_source, count(*) as visits from public.page_views
   where event_type = 'visit' and created_at > now() - interval '7 days'
   group by 1, 2 order by visits desc limit 20;
  ```

### 🚫 내 폰은 집계에서 빼기 (?notrack)

오너가 자기 폰으로 앱을 열어 보는 것까지 `visit`·`place_view`로 세면 통계가 부풀어 오릅니다.
그 기기만 빼두는 스위치를 주소에 붙여 둡니다.

- **켜기**: `https://airang-kr.github.io/Kids-outing/?notrack=1` (또는 `?notrack=true`)
  → `localStorage`의 `kidapp_notrack_v1`에 `"1"`을 남기고 **그 로드부터** `visit`·`place_view`를
  한 건도 보내지 않습니다(`{ok:false, skipped:"notrack"}`). 주소에서 빠져도 새로고침·다음 방문은 계속 제외입니다.
- **끄기**: `?notrack=0`(또는 `?notrack=false`) → 저장 키를 지우고 그 로드부터 다시 셉니다.
- 켜져 있을 때는 첫 화면 맨 아래(가이드 허브 밑)에 `🚫 내 기기 통계 제외 중 · 해제` 조그만 줄이 보이고,
  누르면 바로 해제됩니다. 적용·해제할 때는 토스트로 한 줄 알려 줍니다.
- **숨은 스위치(오너 전용)**: `👣 내 기록` 탭 맨 아래에도 같은 스위치가 있지만 평소에는 완전히 숨어 있습니다.
  `⚠️ 기록은 이 휴대폰에만 저장돼요` 안내 제목을 **2초 안에 5번 연속** 누르면 그 기기에서 스위치가 나타나고,
  다시 5연타하면 숨습니다. 한 번 제외를 켜 두면(`kidapp_notrack_v1 === "1"`) 다음 접속에도 스위치가
  계속 보여서 언제든 끌 수 있습니다. 일반 방문자 화면에는 아무 표시도 없습니다.
- 주소창의 `notrack`은 적용 뒤 `history.replaceState`로 지워서, 그 주소를 남에게 복사해도 따라가지 않습니다.
- `createTracker()`가 `isExcluded()` / `setExcluded(bool)`을 돌려주므로 화면에서도 상태를 읽고 바꿀 수 있습니다.

### 2) 기존 Flask API
1. `index.html`에서 `assets/core.js` 스크립트 **앞**에 한 줄을 추가합니다.

   ```html
   <script>window.KIDS_API_BASE = "https://api.example.com";</script>
   ```

2. 서버가 아래 경로를 구현합니다(미니앱 `app.py`가 그대로 이 규격입니다).

   | 경로 | 용도 |
   | --- | --- |
   | `GET /api/detail?id=tourapi-<contentId>` | 상세(없으면 번들 상세 사용) |
   | `GET /api/reviews?counts=1` | 장소별 후기 수(별점 집계 `stats`를 주면 평균도 표시) |
   | `GET /api/reviews?place_id=<id>` | 장소 후기 목록 |
   | `POST /api/review` | 후기 등록 `{place_id, nickname, months, rating, text}` |
   | `GET /api/owner/check` | 오너 확인(`X-User-Role: owner`) |
   | `GET·POST /api/owner/feedback` | 오너 요청·Q&A |

`API_BASE`가 비어 있으면 모든 요청이 생략되고 화면은 로컬 데이터로 계속 동작합니다.

## 오너 전용 요청·Q&A 탭

일반 방문자에게는 **보이지 않습니다.** `?owner=1`로 열고, 그때도 `KIDS_API_BASE`가 설정돼
있어야 합니다(`/api/owner/check`가 오너로 확인해 줄 때만 탭이 나타납니다).
백엔드 없이 `?owner=1`만 붙이면 아무 일도 일어나지 않습니다.

## 아이콘

```bash
python3 tools/make_icons.py
```

초록 바탕 + 흰 별(앱 상단 로고와 같은 모양)을 코드로 그립니다. 색을 바꾸려면
`GREEN`/`GREEN_DARK` 값과 `SVG` 문자열을 함께 고쳐 주세요.

## 나중에 앱스토어(Capacitor)로 감쌀 때

```bash
npm init -y
npm i @capacitor/core @capacitor/cli
npx cap init "아이랑폴짝" kr.onepick.kidsouting --web-dir=.
npx cap add ios
npx cap add android
npx cap sync
```

- `webDir`는 이 폴더입니다. 상대경로만 쓰므로 그대로 복사됩니다.
- 앱 아이콘은 `icons/icon-1024.png` 규격이 필요합니다. `tools/make_icons.py`의
  `draw_icon(1024, ...)`을 한 번 더 돌려 `npx @capacitor/assets generate`에 넘기면 됩니다.
- **서비스워커는 Capacitor 웹뷰(`capacitor://`)에서 등록되지 않습니다.** 앱 안에서는
  이미 파일이 기기에 있으니 오프라인 동작에 문제가 없고, 등록 실패는 조용히 넘어가게 해 두었습니다.
- 스토어 등록에는 개인정보처리방침 URL, 스크린샷, 개발자 계정이 필요합니다
  (구글 1회 $25, 애플 연 $99).

## 예매 오픈 캘린더 알림(.ics)

예매 오픈 일정이 있는 4곳(포켓몬 화석 박물관·거북섬 스케이트장·생명누리공원 눈썰매장·평창송어축제)은
상세 시트의 `🎟️ 예매 오픈` 박스에 **📅 캘린더에 알림 넣기** 버튼이 있습니다. 누르면 그 자리에서
`.ics` 파일이 만들어져 내려받아지고, 파일을 열면 아이폰·갤럭시 기본 캘린더에
**예매 오픈 10분 전** 알림이 들어갑니다(앱 설치·권한·서버 호출 없음).

- 만드는 곳: `assets/core.js`의 `buildBookingIcs(item)` — 화면과 무관한 순수 함수라 테스트가 직접 돌립니다.
- 규격: RFC 5545(`VERSION:2.0`, `PRODID:-//Airang//KidsOuting//KO`, CRLF, TEXT 이스케이프,
  75바이트 줄 접기), 시각은 `YYYYMMDDTHHMMSSZ`(UTC), 구간 30분, `VALARM` `TRIGGER:-PT10M`.
- 데이터: `bookingOpen.openStart`(예: `2026-12-12T10:00:00+09:00`)와, 반복이면
  `bookingOpen.repeat`(`{freq:'WEEKLY', byday:['TU','WE'], time:'10:00', until:'2027-01-31…'}`).
  반복 일정은 누른 시점 기준 **가장 가까운 다음 화·수 10:00**으로 `DTSTART`를 잡고 `RRULE`을 붙입니다.
- 공지에 날짜만 있고 시각이 없으면 오전 10시로 잡고 `timeGuessed: true`로 표시해, 파일 안내문에
  "실제 시각은 공식 안내를 확인해 주세요"를 함께 적습니다(시흥·평창).
- 버튼은 상세 시트에 한 번만 건 클릭 위임(`handleCalendarIcsClick`)이 받고,
  `Blob`(`text/calendar;charset=utf-8`) + `<a download="<항목ID>-booking-open.ics">`로 내려받습니다.
- 서비스워커가 옛 `core.js`를 캐시에서 먼저 주는 경우(배포 직후 첫 실행)가 있어,
  `buildBookingIcs`가 없으면 `assets/core.js?reload=<시각>`으로 캐시를 건너뛰고 한 번 더 받아 버튼을 살립니다.

## 🎲 이번 주말 딱 한 곳 뽑기 · 공유 링크

검색창 아래 퀵 테마 타일 `🎲 딱 한 곳`을 누르면 바텀시트가 열리고, **지금 갈 수 있는 곳**
(진행 중 축제 `status:"live"` + 상시 나들이 `kind:"regular"`) 중 한 곳을 뽑아 카드 한 장으로 보여 줍니다.

- 조건 칩: **전체 / 🏠 실내 위주 / 🌳 야외 위주 / 🎟️ 무료 위주**. 바꾸면 그 자리에서 그 조건으로 다시 뽑습니다.
  조건에 맞는 곳이 0곳이면(예: 진행 중이면서 무료인 곳이 없음) 조용히 '지금 갈 수 있는 곳' 전체로 되돌립니다.
- `🔄 다른 곳 뽑기`는 지금 보고 있는 곳을 빼고 뽑아서 늘 다른 곳이 나옵니다(후보가 한 곳뿐이면 그대로).
- 가까울수록 자주 뽑힙니다: 출발지(내 위치 또는 고른 출발 지역)가 있으면 `무게 = 1 + 3/(1+거리km/15)`,
  없으면 전국이 같은 무게. 진행 중(`live`)은 1.1배.
- 결과 카드 한 장: **사진 · 장소명 · 지역/거리 · 핵심 매력(아이 메모 한 줄) · 요금·월령·주차·예약·수유실 배지 ·
  공식 안내 · 카카오/네이버 길찾기 · 📤 가족·지인에게 보내기 · 주차·꿀팁 자세히**.
- 계산은 `assets/core.js`의 순수 함수(`pickableNow` · `pickPool` · `pickWeight` · `weightedPick` ·
  `pickOne` · `pickIdFromSearch` · `pickUrl` · `pickShareTitle` · `pickShareText` · `pickWhy`)에 있고,
  `tests/verify.py`가 그대로 돌립니다(거리 가중치·제외 뽑기·?pick= 파싱·공유 주소 형식).

### 공유 링크 `?pick=장소ID`

결과 카드의 `📤 가족·지인에게 보내기`는 **폰·태블릿**(터치 기기)에서는 `navigator.share` 공유 시트를,
**데스크톱**이거나 공유 시트가 없거나 막힌 환경에서는 **문구+링크를 클립보드로 복사**하고 토스트로 알려 줍니다.
(복사도 안 되면 주소를 직접 복사하도록 안내하고, 공유 시트를 사용자가 그냥 닫았을 때는 복사하지 않습니다.)
링크는 `https://airang-kr.github.io/Kids-outing/?pick=<장소ID>` 형태이고 **로그인이 필요 없습니다.**

받은 사람이 그 주소로 들어오면 로그인·설치 없이 **"이번 주말 여기 어때요?"** 한 장 뷰(`#pickViewer`)가 먼저 뜨고,
같은 카드에서 공식 안내·길찾기·공유를 그대로 쓸 수 있습니다. 아래 `📋 전체 목록 보기`를 누르면
주소에서 `?pick=`을 지우고 일반 화면으로 넘어갑니다. 없는 ID면 아무 안내 없이 평소 화면이 열립니다.

GA4 이벤트: `pick_one_draw`(뽑기, `mode`·`place_id`·`has_origin`·`first`), `pick_one_share`(`method`: share/copy),
`pick_one_open`(공유 링크로 열림). `gtag`가 없거나 막힌 환경에서는 조용히 넘어갑니다.

## 🏨 대형 앱식 첫 화면 — 퀵 테마 · 가로 큐레이션 · 나이 필터

2026-12-12에 NOL(야놀자)·여기어때·마이리얼트립·대한민국 구석구석·애기야가자의 첫 화면 구조를 조사해
(`reports/2026-12-12/travel-app-benchmark.md`) 우리 앱에 맞게 재구성했습니다.

- **퀵 테마 타일 6개** (검색창 아래): `🏠 실내` · `🦁 동물원·아쿠아` · `🏛️ 박물관·과학` · `🎟️ 무료입장` · `💸 반값·혜택` · `🎲 딱 한 곳`.
  앞의 네 개는 **축제·상시 두 종류를 가로질러** 그 테마만 모읍니다. 같은 타일을 다시 누르거나 위의 `해제 ✕`를 누르면 전체로 돌아갑니다.
  `반값·혜택`은 혜택 탭으로, `딱 한 곳`은 기존 뽑기 시트를 엽니다. 선택한 테마는 그 탭을 직접 고를 때까지 유지됩니다.
- **가로 큐레이션 2줄** (목록 맨 위, 검색어·테마가 없을 때만):
  `🔥 이번 주말 바로 갈 수 있는 곳`(진행 중 축제 + 상시, 오늘 휴관은 제외, 출발지가 있으면 가까운 순/없으면 아래 '인기·진행중 순')
  `💸 무료·반값으로 가는 곳`(입장 무료 + 지자체 혜택). 카드를 누르면 상세 시트가 열립니다.
- **아이 나이 칩**: `나이 전체 / 영아 0~2세 / 유아 3~5세 / 어린이 6세+`. 데이터의 `ages`(baby·toddler·kid)를 그대로 쓰고,
  나이 정보가 없는 항목은 걸러지지 않습니다. 권역·검색·테마와 함께 걸립니다.
- **마감·휴관 신호**: 기간 문자열에서 마지막 날을 읽어 7일 이내면 카드에 `~12.20 마감`, 기간에 적힌 휴관 요일이
  오늘이면 `오늘 휴관`을 붙입니다(읽지 못하면 아무것도 붙이지 않습니다 — `assets/core.js`의 `endDate`·`closedToday`).
  카드 한 줄은 `지역 · 기간 · 마감/휴관 · 거리 · 별점` 순서입니다.

## 🔥 기본 정렬 — 인기·진행중 순 (거리순이 꺼졌을 때)

2026-12-12: `전국 전체 + 전체 일정`처럼 거리순이 꺼진 화면이 등록 순서로 나오던 것을, 지금 화면에서 '핫한' 곳이
위로 오도록 바꿨습니다. 계산은 `assets/core.js`의 `hotnessScore`·`sortByHotness` 한 곳에서만 하고(화면과 테스트가 같은 함수),
**조회수 같은 숫자를 지어내지 않습니다** — 데이터에 실제로 있는 값만 더합니다.

| 순서 | 보는 값 | 점수 |
| --- | --- | --- |
| ① 층 | 지금 진행 중(`live`) & 오늘 휴관 아님 | 3000 |
| | 곧 개막(`soon`) | 2000 |
| | 상시(`regular`, 상태를 모르는 축제) | 1000 |
| | 오늘 휴관 | −300 |
| | 기간이 끝난 곳 | −600 |
| ② 실제 반응 | 공용 후기 1건마다(최대 8건) | +22 |
| | 평균 별점이 3.5보다 높을 때 | +40까지 |
| | 마감 임박(진행 중·개막 축제, D-7 이내) | +80~150 |
| | 개막 임박(개막 예정, D-30 이내) | +30~200 |
| | 예매 오픈 일정이 있음 / 오픈이 7일 안 | +60 / +60 |
| | 개막·예매 임박 핫(14일 안 개막 + 예매 오픈 또는 `HOT_IDS`) → 진행 중 층보다 300만 낮게 | +700 |
| ③ 알려진 곳·정보 | 대표 축제·랜드마크(`HOT_IDS`, 핵심 280 · 지역 200) | +200~280 |
| | 사진 / 공식 링크 / 직접 정리한 아이 팁 / 주차 팁 | +30 / +10 / 최대 45 / +10 |

- ①은 층(tier)이라 ②③이 아무리 커도 뒤집히지 않습니다. 같은 층 안에서만 ②③을 더하고, 동점이면 상태 → 마감 임박 → 이름 순입니다.
- **2026-12-12 밤: 개막·예매 임박 핫한 예정작도 상단으로.** 아직 개막 전(`soon`)이라도 14일 안에 열리고
  예매 오픈이 잡혔거나 대표 목록(`HOT_IDS`)에 있으면, 진행 중 층에서 300만 낮춘 자리(+700)로 끌어올립니다.
  그래서 포켓몬 화석 박물관 특별전(12.19 개막·12.13 10:00 예매)이 전국+전체 일정에서 7번째, 진행 중 대표 축제들
  사이에 함께 뜨고, 인지도 없는 진행 중 행사보다 위에 옵니다. 반대로 인지도 없거나 15일 밖에 열리는 예정작은
  예전처럼 아래쪽에 남습니다.
- 가로 큐레이션 `🔥 이번 주말 바로 갈 수 있는 곳`은 이름 그대로 **이번 주말 갈 수 있는 곳**만 담으므로,
  개막 전(`soon`)은 이 줄에 섞지 않습니다(개막 예정작은 목록·`개막 예정 (12~2월)` 칩에서 봅니다).
- 결과가 이미 나온 화면은 후기 집계를 받아 온 뒤(`loadReviewStats`) 한 번 더 그려, 후기가 쌓인 곳이 자연히 올라갑니다.
- 가로 큐레이션 두 줄도 같은 함수를 씁니다(거리순이 켜져 있으면 지금처럼 가까운 순).
- 목록 머리의 작은 안내가 지금 순서를 보여 줍니다 — `🔥 인기·진행중 순` / 거리순이 켜지면 `📍 거리순`.

## 📍 위치 기반 자동 거리순 · 첫 방문 안내 바

2026-12-12: 위치를 켜 둔 사람은 묻지 않고도 바로 가까운 곳부터 보이도록 손봤습니다.

- **저장된 출발지가 있으면 첫 화면부터 거리순**: 이번 세션에 출발지(내 위치 또는 고른 동네)가 남아 있으면 목록과
  가로 큐레이션 두 줄이 처음부터 가까운 순으로 시작하고, 칩은 `📍 {라벨} 거리순 ✓`(`aria-pressed="true"`)입니다.
  칩을 직접 누르면 꺼지고, 그 상태(`kidapp_near=0`)는 새로 고쳐도 이번 세션 동안 유지됩니다.
- **`전국 전체` 칩을 누르면 거리순을 끄고 🔥 인기·진행중 순**: 거리순이 켜져 있어도 지역 `전국 전체`를 누르면
  전국을 한눈에 보려는 뜻이니 거리순을 저절로 끄고(`kidapp_near=0`) 핫한 축제·장소부터 보여 줍니다.
  다시 `📍 내 위치 거리순`을 누르면 거리순으로 돌아옵니다. 다른 권역(서울·경기 등)을 고를 때는 그대로 거리순입니다.
- **이미 허용된 위치는 조용히 갱신**: `navigator.permissions.query({name:"geolocation"})`가 `granted`면 팝업 없이
  `getCurrentPosition`으로 최신 좌표만 받아 거리순을 켭니다. 직접 고른 출발 지역(`source: "manual"`)은 GPS로 덮지 않고,
  아직 허용 전(`prompt`)이면 묻지 않고 아래 안내 바에 맡깁니다. 실패해도 토스트·시트를 띄우지 않습니다.
- **첫 방문자 안내 바**: 위치도 출발지도 없을 때 첫 화면 맨 위(검색창 아래)에 한 줄 바를 띄웁니다.
  `📍 내 주변 가까운 곳부터 볼까요?` + `내 위치 켜기`(거부·실패하면 출발지 시트) + `출발지 고르기` + `✕`(이번 세션만 닫힘).
  위치나 출발지가 정해지면 바는 스스로 숨습니다. 좁은 폰에서는 문구와 버튼이 두 줄로 내려가 가로로 넘치지 않습니다.

## 📍 상세 시트 — 핵심 정보 요약 · 근처 함께 가볼 곳

- 시트 맨 위는 **사진 → 핵심 정보 6칸 → 지도 → 상세 정보** 순서입니다.
- 6칸 요약: `👶 월령 · 🎫 요금 · 🅿️ 주차 · 📅 예약 · 🍼 수유실 · 🚼 기저귀교환대`. 확인된 값은 초록, 확인 전은 점선 `미확인`.
  아래에 `최종 확인일 · 출처`와 `미확인 = 공식 안내에서 확인 전`을 함께 적습니다.
- 하단 `📍 이 근처 함께 가볼 만한 곳`: 같은 권역에서 가까운 2~3곳(자기 자신 제외)을 거리와 함께 보여 주고,
  누르면 그 장소 상세로 바로 바뀝니다.
- **손가락으로 닫기(iOS 대응)**: 시트 위쪽 손잡이(회색 막대)를 잡아 아래로 **80px** 넘게 내리거나 짧게 튕기면 시트가 손가락을 따라 내려오다 닫힙니다.
  내용이 맨 위(`scrollTop 0`)일 때 내용을 잡아 내려도 같고, 내용을 한창 내려 보는 중이면 스크롤이 먼저라 닫히지 않습니다. 80px 미만은 제자리로 돌아갑니다.
  버튼·링크·입력칸에서 시작한 손짓은 끌기로 가로채지 않습니다.
- **배경 스크롤 잠금**: 시트가 열려 있는 동안 `body`를 `position: fixed`(열기 전 `scrollY`만큼 `top: -Ypx`)로 붙잡아
  뒤 화면이 밀리거나 아이폰 고무줄·아래로 당겨 새로고침이 걸리지 않습니다. 닫을 때 `scrollTo(0, 저장한 Y)`로 튐 없이 돌아갑니다.
  네 시트(상세·출발지·제보·딱 한 곳) 모두 같은 방식을 쓰고, 겹쳐 열려도 잠금은 한 번만 겁니다.

## 💸 반값·혜택 탭

목록·지도 옆의 **`💸 반값·혜택`** 보기에서 이번 겨울 반값여행·관광주민증·가족 할인을 모아 보여 줍니다.

- 데이터: `data/benefits.js`(`window.KIDS_BENEFITS`, 18건 · 2026-12-12 확인).
  원본은 `reports/2026-12-12/travel-benefits.json`이고, 카테고리는
  `local_support`(반값여행 안내) · `halfprice`(지자체 반값여행) · `tourcard`(관광주민증) · `family_discount`(가족 할인)입니다.
- 필터 칩: **전체 / 🏷️ 반값여행 / 🪪 관광주민증 / 👨‍👩‍👧 가족할인**.
  반값여행 칩은 안내 1건 + 지자체 5건(강진·완도·거창·밀양·화천)을 함께 보여 줍니다.
- 혜택 카드: 제목 · 종류/상태 배지 · 지역 · 핵심 요약 · 지원 대상/한도 · 신청 기간/여행 기간 · 신청 방법 ·
  접어 둔 `⚠️ 주의사항` · `🔗 공식 안내 보기`(`target="_blank" rel="noopener"`).
- **장소 배지 연동**: 혜택의 `region_keywords`(시·군 이름)가 장소의 `regionLabel`·`title`에 그대로 들어 있을 때만
  장소 카드·상세 시트에 `💸 반값여행` / `🪪 관광주민증` 배지가 붙습니다(예: 단양 다누리아쿠아리움 → 관광주민증 50%,
  화천 산천어축제·거창목재문화체험장 → 반값여행). 배지를 누르면 혜택 탭의 그 카드로 이동합니다.
  권역 코드·시·도 이름 같은 광역 키워드는 배지에 쓰지 않아(`BENEFIT_WIDE`) 엉뚱한 장소에 붙지 않습니다.
  가족 할인은 특정 시설 혜택이라 장소 배지 대신 혜택 탭에서만 보여 줍니다.

## 👣 다녀온 기록장 — 날짜·메모 · 캐시 삭제 안내 · 백업/복원

- 다녀온 곳은 장소마다 **날짜(YYYY-MM-DD)와 한 줄 메모(60자)** 를 이 기기에 남깁니다.
  저장 키는 `kidapp_visit_log_v1`(`{장소ID: {date, note, at}}`) 하나이고, 옛 버전이 남긴
  `outing_visit_<장소ID>="1"` 표시는 처음 읽을 때 **오늘 날짜로 한 번 옮겨 적어** 예전 기록도 그대로 보입니다.
- 상세 시트의 `✅ 다녀왔어요` 아래에서 **날짜 바로 고치기 · 한 줄 메모**를 쓰고, `👣 나의 기록장에서 보기`로 이동합니다.
  목록 카드에도 `✅ 12.12 다녀옴`처럼 날짜가 붙습니다.
- 앱바 🤍의 **찜·기록** 화면은 서브 탭 두 개입니다: `❤️ 찜한 곳` / `👣 다녀온 곳`.
  다녀온 곳 탭은 **최근 다녀온 날부터 타임라인**으로 모으고, 위에 `총 N곳 다녀왔어요`를 보여 줍니다(누르면 그 장소 상세).
- 같은 화면 위에 **⚠️ 기록은 이 휴대폰에만 저장돼요** 안내 카드가 있습니다: 로그인이 없어서
  브라우저 캐시·웹사이트 데이터를 지우거나 기기를 바꾸면 찜·다녀온 기록이 사라질 수 있다는 안내입니다.
- `📥 기록 백업하기` → 찜·예매 오픈 찜·다녀온 기록을 `airang-polzzak-backup-YYYY-MM-DD.json`으로 내려받습니다.
  `📤 백업 불러오기` → 고른 파일을 읽어 **지우지 않고 합칩니다**(찜은 없는 것만 추가, 같은 장소는 기존 날짜 유지·빈 메모만 채움).
  JSON이 아니거나 다른 앱 파일, 기록이 없는 파일, 깨진 날짜·ID 항목은 이유를 띄우고 건너뜁니다.
- 순수 로직(날짜 다듬기·정렬·백업 만들기/읽기/합치기)은 `assets/core.js`에 있어 `tests/verify.py`가 그대로 돌려 봅니다.

## 🚫 내 기록 탭 숨은 통계 제외 스위치 (v46, 2026-12-13)

일반 방문자 화면에는 통계 제외 설정이 아예 보이지 않게 숨겼습니다. 오너만 아는 방법으로 엽니다.

- **여는 법**: `👣 내 기록` 탭에서 `⚠️ 기록은 이 휴대폰에만 저장돼요` 안내 제목을 **2초 안에 5번 연속 탭**.
  다섯 번째에 탭 맨 아래(백업·복원 카드 아래)에 `🚫 내 기기 방문 통계 제외 [켜짐/꺼짐]` 스위치(12px)가 나타나고,
  다시 5연타하면 숨겨집니다.
- 스위치를 누르면 `visitTracker.setExcluded(!isExcluded())`로 `kidapp_notrack_v1`을 바로 저장·해제하고,
  토스트(`이 기기는 방문 통계에서 제외했어요` / `이 기기 방문 통계를 다시 켰어요`)와 함께
  가이드 허브 아래 `#notrackNote` 표시줄도 실시간으로 같이 켜지고 꺼집니다.
- 한 번 켜 두면 다음 접속에도 스위치가 5연타 없이 계속 보여서 바로 끌 수 있습니다.
  끈 뒤 새 접속에서는 다시 일반 방문자 화면처럼 숨습니다.
- `?notrack=1/0` 주소 방식은 그대로 남아 있습니다(위 `📊` 항목).
- `tests/verify.py`: `test_notrack_hidden_switch()` 20개 검사(기본 미노출·4탭 무반응·5연타 노출·토글·재접속 유지·끄면 재숨김).

## 🚫 내 폰 통계 제외 모드 · 전국 전체 클릭 시 거리순 해제 (v45, 2026-12-13)

방문 집계(`page_views`)에 오너 본인 폰이 잡히지 않게 `?notrack=1`(끄기: `?notrack=0`)을 추가했습니다.
상세는 위 `📊 익명 방문 집계 (page_views)` 항목의 **🚫 내 폰은 집계에서 빼기**를 보세요.

- `assets/core.js`: `NOTRACK_KEY`(`kidapp_notrack_v1`) · `trackQuery()` · `trackNotrackValue()` ·
  `createTracker()`가 `isExcluded()`/`setExcluded()`를 돌려주고, 제외 중에는 `visit()`/`placeView()`가
  `{ok:false, skipped:"notrack"}`로 바로 끝납니다.
- `index.html`: 진입 시 토스트(`이 기기는 방문 통계에서 제외했어요` / `이 기기 방문 통계를 다시 켰어요`)와
  가이드 허브 아래 조그만 `🚫 내 기기 통계 제외 중 · 해제` 줄(켜져 있을 때만)을 넣었습니다.
- `tests/verify.py`: `test_page_views()`에 notrack 21개 검사를 추가(전체 통과).
- **UX 수정**: `📍 내 위치 거리순`이 켜진 상태에서 지역 `전국 전체`를 누르면 거리순을 끄고
  `🔥 인기·진행중 순`으로 돌아갑니다(`test_region_all_resets_near_sort()` 14개 검사).

## 🛷 2026-27 겨울 눈썰매장 6곳 · 검색 가이드 20쪽 확장 (v43, 2026-12-13)

2026-12-13 기준으로 **개장일과 요금이 공식 공지로 확인된** 눈썰매장 6곳을 `FESTIVALS`에 넣었습니다.
공지가 아직 없거나 요금이 발표되지 않은 곳(김제 모악랜드·거창 수승대·울산 자수정동굴나라·광주 패밀리랜드 등)은
넣지 않고, 개장 공지가 나오면 추가합니다.

| 장소 | 권역 | 기간 | 요금 | 아이 기준 |
| --- | --- | --- | --- | --- |
| 양재천 겨울눈놀이터(서초) | 서울 | 12.12~2027.2.21 · 월 휴무 | 구민 6,000 / 그 외 8,000 | 지난 시즌 36개월 미만 입장 무료·썰매 불가 |
| 용인시청소년수련원(70m) | 경기 용인 | 12.19~2027.2.21 | 36개월~7세 7,000~25세 이상 10,000 | 36개월 미만 탑승 불가 |
| 웰리힐리 스노우파크 | 강원 횡성 | 12.7~ · 12.21부터 매일 10~18시 | 14,000 (대·소인 동일) | 키 110cm 이상만, 동반탑승 불가 |
| 휘닉스 스노우빌리지 | 강원 평창 | 11.20~ · 10~17시 | 종일권 10,000(12.7~ 공지 전까지) · 온라인 25,500 | 36개월 미만 무료·6세 미만 보호자 동반 |
| 알펜시아 슬라이딩파크 | 강원 평창 | 12.4~ · 10~17:30 | 1회 8,000/6,000 · 5회 30,000/23,000 | 36개월 이하 탑승 불가 |
| 양주 눈꽃축제(14회) | 경기 양주 | 12.24~2027.2.14 · 화 휴장 | 평일 16,000 / 주말 19,000 | 24개월 미만 무료 |

- 좌표는 카카오맵 장소 POI(눈썰매장·슬라이딩파크)를 기준으로 넣고 `tests/coords_expected.json`에 함께 기록했습니다.
- 사진은 TourAPI·지자체 공지에서 **GET 200**을 확인한 `https://` 주소만 썼고, 휘닉스는 겨울 사진을 확인하지 못해 비웠습니다.
- 검색 가이드는 `tools/build_seo.py`의 `THEMES`(13개)와 `ZONES`(7개)를 더해 **41 → 61쪽**이 됐습니다.
  눈썰매장·눈축제·산타마을·12월·1월·무료 실내·영아 실내·3~5세 체험·주차 무료·수유실·야간 빛·놀이공원·무료 박물관과,
  수도권 눈썰매·수도권/강원/전라·광주/경상·부산/충청·대전/제주 겨울 나들이입니다.
  권역 가이드는 `ZONES`의 `names`(시·도 묶음)와 `chips`(지역 바로가기)로 만듭니다.

## 지금 상태와 한계

- 데이터는 **2026-12-11 스냅샷**입니다. 자동 갱신은 없고, 갱신은 `tools/export_data.py` 재실행입니다.
- **장소 사진**: 목록 카드·상세 시트·지도 목록 상세에 사진이 붙습니다(수기 158곳 중 153곳 + TourAPI 상세 사진).
  수기 158곳 중 153곳은 TourAPI `searchKeyword2`·`locationBasedList2`·`detailImage2`와 각 지자체
  공식 페이지에서 **실제 200 OK로 열리는 https 주소**만 골라 `index.html`의 `image` 필드에 넣었고,
  TourAPI 36건은 `data/tourapi.js` 상세의 `image`를 그대로 씁니다.
  사진이 없는 5곳(파주 초리골 눈썰매장·소노벨 천안 스노우어드벤처·거제 리을눈꽃페스타·수원 두드림·휘닉스 스노우빌리지)은
  맞는 사진을 확인하지 못해 사진 칸을 비웠습니다(카드는 글만으로 그려집니다).
  `http://` 주소는 화면에서 `https://`로 바꾸고, 로드 실패 시 `onerror`가 사진 칸만 접어 엑박이 남지 않습니다.
  사진 출처는 상세 시트 아래에 "한국관광공사 TourAPI · 각 지자체 공식 안내"로 적습니다.
- 상세 지도는 키 없이 쓰는 구글 지도 임베드(`maps.google.com/…&output=embed`)입니다.
  길찾기는 카카오맵·네이버지도 공식 링크로 넘깁니다.
- 출발 지역을 고르면 그곳에서 출발하는 경로로 링크가 만들어집니다(카카오 `from/to`, 네이버 `/p/directions`).
- 후기에는 **별점 1~5**가 함께 저장되고, 목록 카드·상세 시트에 `★ 4.8 (3)`처럼 평균과 개수가 보입니다.
  후기가 0건인 곳은 `0.0`을 띄우지 않고 배지를 생략합니다.
- 지도 탭의 아래 목록은 항목을 누르면 **그 행 바로 아래에 상세가 펼쳐집니다**(월령·4배지·주차 팁·
  예매 오픈·캘린더·길찾기·공식 링크·후기). 예전에는 위쪽 미리보기 카드가 떠서 화면을 올려야 했습니다.
  핀·클러스터를 누를 때만 위 미리보기를 씁니다.
- 후기·별점은 백엔드가 없으면 기기에만 남습니다. 공유 링크(`#p=장소ID`)로 특정 장소를 바로 열 수 있습니다.
- 공식 홈페이지가 없는 TourAPI 5곳은 '공식 안내 보기' 대신 '검색으로 찾기'로 표시합니다
  (네이버 검색 주소를 공식 안내로 오해하지 않도록).
- 예매 오픈 `.ics`는 내려받은 파일을 한 번 열어야 캘린더에 들어갑니다(자동 등록은 불가).
  재다운로드하면 `UID`가 같아 중복 일정이 아니라 같은 일정으로 갱신됩니다.
