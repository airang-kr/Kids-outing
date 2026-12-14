"""미니앱 index.html → 독립 웹앱(PWA) index.html 패치.

한 번만 쓰는 변환 스크립트다(미니앱 원본은 그대로 두고 webapp 폴더만 고친다).
각 단계는 바꿀 문자열을 정확히 찾지 못하면 즉시 실패하므로, 원본이 달라지면
조용히 어긋나지 않고 바로 알 수 있다.

실행: python3 tools/patch_index.py
"""
from __future__ import annotations

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
PATH = os.path.join(APP, "index.html")


def once(html: str, old: str, new: str, label: str) -> str:
    count = html.count(old)
    if count != 1:
        raise SystemExit(f"[{label}] 바꿀 문자열이 {count}번 나옴(1번이어야 함)")
    return html.replace(old, new, 1)


def regex_once(html: str, pattern: str, new: str, label: str, flags=re.S) -> str:
    matches = list(re.finditer(pattern, html, flags))
    if len(matches) != 1:
        raise SystemExit(f"[{label}] 정규식 매치 {len(matches)}번(1번이어야 함)")
    m = matches[0]
    return html[: m.start()] + new + html[m.end() :]


def main() -> int:
    html = open(PATH, encoding="utf-8").read()

    # ── 1. head: PWA·iOS 홈 화면 메타 ─────────────────────────────
    html = once(
        html,
        '  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />\n  <title>아이랑폴짝</title>\n',
        '''  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>아이랑폴짝 — 전국 아이 축제·나들이</title>
  <meta name="description" content="전국 아이 축제·특별전과 상시 나들이, 반값·여행혜택까지. 주차 꿀팁·월령 배지·최종 확인일·지도까지 한 화면에서." />
  <meta name="theme-color" content="#1b6b4a" />
  <meta name="theme-color" content="#1b6b4a" media="(prefers-color-scheme: light)" />
  <meta name="theme-color" content="#111312" media="(prefers-color-scheme: dark)" />
  <meta name="color-scheme" content="light dark" />
  <link rel="manifest" href="manifest.json" />
  <link rel="icon" href="icons/icon.svg?v=60" type="image/svg+xml" />
  <link rel="icon" href="icons/favicon-32.png?v=60" sizes="32x32" type="image/png" />
  <link rel="apple-touch-icon" sizes="180x180" href="icons/apple-touch-icon.png?v=60" />
  <!-- iOS 홈 화면에 추가했을 때 앱처럼(주소창 없이) 열리게 하는 메타 -->
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  <meta name="apple-mobile-web-app-title" content="아이랑폴짝" />
  <meta name="format-detection" content="telephone=no" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="아이랑폴짝 — 전국 아이 축제·나들이" />
  <meta property="og:description" content="아이와 갈 곳, 오늘 열리는지·주차는 되는지까지 한 번에 확인하세요." />
  <meta property="og:image" content="icons/icon-512.png" />
  <!-- 배포 주소가 정해지면 og:image는 https://내주소/icons/icon-512.png 처럼 절대 주소로 바꿔 주세요(카톡·SNS 미리보기). -->
''',
        "head",
    )

    # ── 2. 미니앱 전용 prompt: 링크 → 일반 웹앱 동작(공유) ─────────
    html = once(
        html,
        '''        <a class="live-pill" href="prompt:아이랑폴짝 앱에서 지금 내가 보고 있는 조건으로 오늘 실제 운영·예약 자리 확인해 줘">
          ⚡ 실시간 확인
        </a>''',
        '''        <button class="live-pill" id="shareAppBtn" type="button" aria-label="앱 링크 공유">
          🔗 공유
        </button>''',
        "header share",
    )

    # ── 3. 오너 패널 문구에서 미니앱(피클) 의존 표현 제거 ───────────
    html = once(
        html,
        '<p class="owner-note">이 화면은 오너에게만 보여요. 남긴 요청은 아래에 쌓이고, 피클이 답변을 달면 바로 나타나요.</p>',
        '<p class="owner-note">이 화면은 오너에게만 보여요(?owner=1). 남긴 요청은 아래에 쌓이고, 답변이 달리면 바로 나타납니다.</p>',
        "owner note",
    )
    html = once(
        html,
        '      <a class="owner-notify" href="prompt:아이랑폴짝 오너 Q&A에 새 요청 남겼어 확인해줘">피클에게 바로 알리기 ↗</a>\n',
        "",
        "owner notify link",
    )

    # ── 3-1. 위치 안내 문구: Pickle 앱이 아니라 '이 사이트' 기준으로 ──
    html = once(
        html,
        '<p class="depart-tip-sub">아이폰은 설정 › 개인정보 보호 및 보안 › 위치 서비스에서 Pickle을 켜면 내 위치로도 볼 수 있어요.</p>',
        '<p class="depart-tip-sub">아이폰은 설정 › 개인정보 보호 및 보안 › 위치 서비스에서 이 사이트(또는 홈 화면 앱)를 허용하면 내 위치로도 볼 수 있어요.</p>',
        "depart tip",
    )

    # ── 3-2. 오너 답변 문구에서 미니앱 표현 제거 ──────────────
    html = once(
        html,
        "아직 피클 답변이 없어요.",
        "아직 답변이 없어요.",
        "owner card text",
    )
    html = once(
        html,
        'setOwnerMsg("등록했어요. 피클이 확인하면 여기에 답변이 붙어요.");',
        'setOwnerMsg("등록했어요. 답변이 달리면 여기에 표시됩니다.");',
        "owner submit text",
    )

    # ── 4. 상세 시트 하단 버튼: 정적 공식 링크 72개 + prompt 링크 교체 ──
    html = regex_once(
        html,
        r'      <div class="sheet-actions" id="sheetActions">.*?\n      </div>',
        '''      <div class="sheet-actions" id="sheetActions">
        <div class="route-row" id="routeRow">
          <a class="btn-primary route-btn" id="kakaoRoute" target="_blank" rel="noopener">🧭 카카오맵 길찾기</a>
          <a class="btn-secondary route-btn" id="naverRoute" target="_blank" rel="noopener">🗺️ 네이버지도 길찾기</a>
        </div>
        <p class="route-note" id="routeNote">길찾기는 카카오·네이버 지도로 열려요. 출발 지역을 골라 두면 그곳에서 출발하는 경로로 열립니다.</p>
        <a class="btn-secondary" id="officialLink" target="_blank" rel="noopener" style="display:none">🔗 공식 안내 보기</a>
        <a class="btn-secondary" id="searchLink" target="_blank" rel="noopener" style="display:none">🔎 공식 홈페이지 없음 · 검색으로 찾기</a>
        <button class="btn-secondary" id="officialCopyBtn" type="button" style="display:none">📋 공식 안내 주소 복사</button>
        <button class="btn-secondary" id="sheetBookmarkBtn" type="button" style="display:none">🎟️ 예매 오픈 찜</button>
        <button class="btn-secondary" id="sheetFavBtn" type="button"></button>
        <button class="btn-secondary" id="shareBtn" type="button">🔗 이 장소 공유</button>
      </div>''',
        "sheet actions",
    )

    # ── 5. 스타일: 길찾기 두 버튼 줄 · 공유 버튼 ──────────────────
    html = once(
        html,
        """    .sheet-actions > .btn-full { flex-basis: 100%; }
""",
        """    .sheet-actions > .btn-full { flex-basis: 100%; }
    /* 길찾기 두 버튼은 한 줄을 다 쓰고 나란히 둔다 */
    .sheet-actions > .route-row {
      flex-basis: 100%;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .sheet-actions > .route-note { flex-basis: 100%; }
    .route-row[hidden] { display: none !important; }
    .route-note {
      margin: -2px 0 2px;
      font-size: 11.5px;
      line-height: 1.5;
      color: var(--text-muted);
    }
    button.live-pill {
      border: 0;
      font-family: inherit;
      cursor: pointer;
    }
""",
        "route css",
    )

    # ── 6. 스크립트: 정적 데이터 · 백엔드 설정 · 중복 제거 ─────────
    html = once(
        html,
        '''    // TourAPI(한국관광공사) 실시간 축제 — 백엔드 /api/load 가 window.initialData.tourapi 로 넘겨준다.
    // 큐레이션 목록을 우선 두고, 같은 축제(제목 핵심어 중복)는 TourAPI 쪽을 버린다.
    const TOURAPI_ITEMS = (() => {
      const incoming =
        window.initialData && Array.isArray(window.initialData.tourapi) ? window.initialData.tourapi : [];
      if (!incoming.length) return [];

      const coreOf = (title) =>
        String(title || "")
          .replace(/\\([^)]*\\)|\\[[^\\]]*\\]|〈[^〉]*〉|“[^”]*”|'[^']*'/g, " ")
          .replace(/제?\\s*\\d+\\s*회/g, " ")
          .replace(/20\\d{2}\\s*[~\\-]\\s*\\d{2,4}/g, " ")
          .replace(/20\\d{2}/g, " ")
          .replace(/[^0-9A-Za-z가-힣]/g, "")
          .toLowerCase();

      const curated = [...FESTIVALS, ...REGULARS]
        .map((item) => coreOf(item.title))
        .filter((core) => core.length >= 4);
      const taken = new Set(curated);

      const merged = [];
      incoming.forEach((item) => {
        if (!item || !item.id || !item.title) return;
        const core = coreOf(item.title);
        if (core.length < 4) return;
        if (taken.has(core)) return;
        if (curated.some((c) => c.includes(core) || core.includes(c))) return;
        taken.add(core);
        merged.push({ ...item, source: "tourapi" });
      });
      return merged;
    })();
''',
        '''    /* ───────── 정적 호스팅 설정 ─────────
     * 이 앱은 서버 없이(GitHub Pages·Vercel·Cloudflare Pages) 그대로 돌아간다.
     * - 상세·월령·편의시설: data/tourapi.js 번들(목록 68건 + 상세 68건 + 최종 확인일)
     * - 한 줄 후기·스탬프: 백엔드가 없으면 이 기기 localStorage, 있으면 그 서버
     * - 백엔드를 붙일 때는 index.html을 열기 전에 window.KIDS_API_BASE = "https://…" 만 정해 주면 된다.
     */
    const API_BASE = (() => {
      try { return String(window.KIDS_API_BASE || "").replace(/\\/+$/, ""); } catch (err) { return ""; }
    })();
    const apiUrl = (path) => (API_BASE ? API_BASE + path : path);
    const queryParam = (() => {
      try { return new URLSearchParams(location.search); } catch (err) { return { get: () => null }; }
    })();

    // 오너 전용 '요청·Q&A' 탭: 일반 방문자에게는 아예 없앤다. ?owner=1 + 백엔드 연결일 때만 보인다.
    const OWNER_MODE = queryParam.get("owner") === "1" && !!API_BASE;

    // TourAPI 정적 번들(data/tourapi.js) — 별도 파이썬 서버 없이 목록·상세를 그대로 쓴다.
    const TOURAPI_BUNDLE = (window.KIDS_TOURAPI && typeof window.KIDS_TOURAPI === "object")
      ? window.KIDS_TOURAPI : { items: [], details: {}, checkedAt: "" };
    const TOURAPI_DATA = Array.isArray(TOURAPI_BUNDLE.items) ? TOURAPI_BUNDLE.items : [];
    const TOURAPI_DETAILS = (TOURAPI_BUNDLE.details && typeof TOURAPI_BUNDLE.details === "object")
      ? TOURAPI_BUNDLE.details : {};

    // 수기 목록을 우선 두고, 같은 축제(제목 핵심어 중복)는 TourAPI 쪽을 버린다.
    const TOURAPI_ITEMS = (window.KidsCore && KidsCore.mergeItems)
      ? KidsCore.mergeItems([...FESTIVALS, ...REGULARS], TOURAPI_DATA)
      : [];
''',
        "tourapi items",
    )

    # ── 7. 스크립트 태그: core.js · tourapi.js 먼저 ────────────────
    html = once(
        html,
        "  <script>\n    const FESTIVALS = [",
        '  <script src="assets/core.js"></script>\n  <script src="data/tourapi.js"></script>\n  <script>\n    const FESTIVALS = [',
        "script tags",
    )

    # ── 8. 최종 확인일: 번들 값 사용 ──────────────────────────────
    html = once(
        html,
        '''    const CHECKED_AT_MANUAL = "2026-12-10";
    const CHECKED_AT_TOURAPI = "2026-12-11";''',
        '''    const CHECKED_AT_MANUAL = "2026-12-10";
    const CHECKED_AT_TOURAPI = String(TOURAPI_BUNDLE.checkedAt || "2026-12-11");''',
        "checked at",
    )

    # ── 9. 상세 캐시에 번들 상세 68건 미리 채우기 ──────────────────
    html = once(
        html,
        '''    const detailCache = {};
    const detailInflight = {};
''',
        '''    const detailCache = {};
    const detailInflight = {};

    // 정적 번들에 이미 있는 상세는 시트를 여는 순간 바로 보여 준다(서버 왕복 없음).
    Object.keys(TOURAPI_DETAILS).forEach((contentId) => {
      const row = TOURAPI_DETAILS[contentId];
      if (!row || typeof row !== "object") return;
      detailCache["tourapi-" + contentId] = Object.assign({}, row, { checkedAt: CHECKED_AT_TOURAPI });
    });
''',
        "detail cache prefill",
    )

    # ── 10. 상세 조회: 번들 → (설정 시) 백엔드 ─────────────────────
    html = once(
        html,
        '''      let request;
      try {
        request = fetch("api/detail?id=" + encodeURIComponent(id), { cache: "no-store" });
      } catch (err) {
        return Promise.resolve(null);
      }''',
        '''      // 번들에 없는 상세만 백엔드에 묻는다. 정적 호스팅(API_BASE 없음)이면 그대로 기본 정보로 끝.
      if (!API_BASE) return Promise.resolve(null);
      let request;
      try {
        request = fetch(apiUrl("/api/detail?id=" + encodeURIComponent(id)), { cache: "no-store" });
      } catch (err) {
        return Promise.resolve(null);
      }''',
        "loadDetail fetch",
    )
    html = once(
        html,
        '''          if (activeDetailId === id) {
            const current = ALL_ITEMS.find((x) => x.id === id);
            if (current) renderDetailSheet(current, data.item);
          }''',
        '''          if (activeDetailId === id) {
            const current = ALL_ITEMS.find((x) => x.id === id);
            if (current) {
              renderDetailSheet(current, data.item);
              applySheetActions(current, data.item);
            }
          }''',
        "loadDetail rerender",
    )

    # ── 11. 지도 임베드: 미니앱 전용 embed/ 경로 → 구글 지도 공개 임베드 ──
    html = once(
        html,
        '''      const lat = Number(item.lat), lng = Number(item.lng);
      return `embed/googlemap/${lat.toFixed(6)},${lng.toFixed(6)},15`;''',
        '''      const lat = Number(item.lat), lng = Number(item.lng);
      // 키 없이 쓰는 구글 지도 임베드(output=embed). 미니앱의 embed/ 경로는 웹에선 열리지 않는다.
      return `https://maps.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}&hl=ko&z=15&output=embed`;''',
        "map embed",
    )

    # ── 12. 후기 저장소: API 있으면 API, 없으면 localStorage ────────
    html = once(
        html,
        '''    function loadReviewCounts() {
      let req = null;
      try {
        req = fetch("api/reviews?counts=1", { cache: "no-store" });
      } catch (err) {
        return Promise.resolve(false);
      }
      return Promise.resolve(req)
        .then((res) => (res && res.ok ? res.json() : null))
        .then((data) => {
          if (!data || data.ok !== true || !data.counts) return false;
          const next = {};
          Object.keys(data.counts).forEach((key) => { next[key] = Number(data.counts[key]) || 0; });
          reviewState.counts = next;
          return true;
        })
        .catch(() => false);
    }''',
        '''    // 후기·스탬프 저장소: 백엔드(API_BASE)가 있으면 그 서버를 쓰고,
    // 정적 호스팅이면 이 기기 localStorage에 쌓아 오류 없이 보여 준다.
    const reviewStore = (window.KidsCore && KidsCore.createReviews)
      ? KidsCore.createReviews({
          apiBase: API_BASE,
          storage: (() => { try { return window.localStorage; } catch (err) { return null; } })()
        })
      : { mode: "off", counts: () => Promise.resolve(null), list: () => Promise.resolve(null), add: () => Promise.resolve(null) };

    function loadReviewCounts() {
      return Promise.resolve(reviewStore.counts())
        .then((counts) => {
          if (!counts) return false;
          const next = {};
          Object.keys(counts).forEach((key) => { next[key] = Number(counts[key]) || 0; });
          reviewState.counts = next;
          return true;
        })
        .catch(() => false);
    }''',
        "review counts",
    )

    html = once(
        html,
        '''      let req = null;
      try {
        req = fetch("api/reviews?place_id=" + encodeURIComponent(placeId), { cache: "no-store" });
      } catch (err) {
        reviewState.loading = false;
        reviewFailed[placeId] = true;
        return Promise.resolve(false);
      }
      return Promise.resolve(req)
        .then((res) => (res && res.ok ? res.json() : null))
        .then((data) => {
          if (!data || data.ok !== true) return false;''',
        '''      return Promise.resolve(reviewStore.list(placeId))
        .then((data) => {
          if (!data) return false;''',
        "review list",
    )

    html = once(
        html,
        '''      let req = null;
      try {
        req = fetch("api/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ place_id: item.id, nickname: nickname, months: monthsVal, text: text })
        });
      } catch (err) {
        req = null;
      }

      return Promise.resolve(req)
        .then((res) => (res && res.ok ? res.json() : null))
        .then((data) => {
          if (!data || data.ok !== true || !data.item) {''',
        '''      return Promise.resolve(reviewStore.add({ place_id: item.id, nickname: nickname, months: monthsVal, text: text }))
        .then((data) => {
          if (!data || !data.item) {''',
        "review add",
    )

    # ── 12-1. 후기 안내 문구: 저장 위치에 맞게(서버 공유 vs 이 기기만) ──
    html = once(
        html,
        '''      form.appendChild(mkEl("p", "rv-note", "남긴 후기와 닉네임은 이 앱을 여는 모든 분께 보여요."));''',
        '''      form.appendChild(mkEl("p", "rv-note", reviewStore.mode === "api"
        ? "남긴 후기와 닉네임은 이 앱을 여는 모든 분께 보여요."
        : "지금은 이 기기에만 저장돼요. 같은 폰에서 다시 열면 그대로 남아 있어요."));''',
        "review note",
    )

    # ── 13. 오너 API 경로에 API_BASE 적용 ──────────────────────────
    html = html.replace('fetch("api/owner/check"', 'fetch(apiUrl("/api/owner/check")')
    html = html.replace('fetch("api/owner/feedback"', 'fetch(apiUrl("/api/owner/feedback")')
    for leftover in ('fetch("api/owner', "fetch('api/owner", 'fetch("api/review', 'fetch("api/detail'):
        if leftover in html:
            raise SystemExit(f"[owner api] 예전 경로가 남음: {leftover}")
    if 'fetch(apiUrl("/api/owner/check")' not in html:
        raise SystemExit("[owner api] check 경로 치환 실패")

    # ── 14. 상세 시트 버튼(공식 안내·길찾기·공유) 렌더 함수 ────────
    html = once(
        html,
        '''    function openDetail(id) {''',
        '''    /* ───────── 상세 시트 버튼: 공식 안내 · 카카오/네이버 길찾기 · 공유 ───────── */
    // 출발지(userLoc)가 있으면 그곳에서 출발하는 경로로, 없으면 도착지만 넘긴다.
    function applySheetActions(item, detail) {
      const official = (window.KidsCore && KidsCore.officialUrl)
        ? KidsCore.officialUrl(item, detail)
        : String(item.url || "");
      const search = (window.KidsCore && KidsCore.searchUrl) ? KidsCore.searchUrl(item, detail) : "";
      const link = document.getElementById("officialLink");
      const searchLink = document.getElementById("searchLink");
      const copyBtn = document.getElementById("officialCopyBtn");
      if (link) {
        if (official) {
          link.href = official;
          link.style.display = "inline-flex";
        } else {
          link.removeAttribute("href");
          link.style.display = "none";
        }
      }
      // 공식 홈페이지를 못 받은 TourAPI 항목은 검색 링크를 따로 보여 준다(공식 안내로 오해하지 않게).
      if (searchLink) {
        if (search) {
          searchLink.href = search;
          searchLink.style.display = "inline-flex";
        } else {
          searchLink.removeAttribute("href");
          searchLink.style.display = "none";
        }
      }
      if (copyBtn) {
        copyBtn.style.display = official ? "inline-flex" : "none";
        copyBtn.onclick = official ? () => copyUrlToClipboard(official) : null;
      }

      const routes = (window.KidsCore && KidsCore.routeLinks) ? KidsCore.routeLinks(item, userLoc) : null;
      const kakao = document.getElementById("kakaoRoute");
      const naver = document.getElementById("naverRoute");
      const row = document.getElementById("routeRow");
      const note = document.getElementById("routeNote");
      if (kakao && naver) {
        if (routes) {
          kakao.href = routes.kakao;
          naver.href = routes.naver;
          if (row) row.hidden = false;
          if (note) {
            note.textContent = userLoc && userLoc.label
              ? `출발: ${userLoc.label} → ${item.title} · 카카오·네이버 지도에서 열려요.`
              : "길찾기는 카카오·네이버 지도로 열려요. 출발 지역을 골라 두면 그곳에서 출발하는 경로로 열립니다.";
          }
        } else {
          kakao.removeAttribute("href");
          naver.removeAttribute("href");
          if (row) row.hidden = true;
        }
      }

      const shareBtn = document.getElementById("shareBtn");
      if (shareBtn) shareBtn.onclick = () => shareTarget(item.title + " — 아이랑폴짝", placeLink(item.id));
    }

    function openDetail(id) {''',
        "applySheetActions",
    )

    html = once(
        html,
        '''      document.querySelectorAll(".official-link").forEach((a) => {
        a.style.display = a.dataset.id === item.id ? "inline-flex" : "none";
      });

      // 예전에는 TourAPI 항목의 공식 링크를 스크립트로 걸었는데, 그런 링크는 화면에서 열리지 않아
      // 무반응 버튼만 남았다. 정적 링크가 없는 항목은 지도 임베드만 보여 준다.
      const dynamicLink = document.getElementById("dynamicOfficialLink");
      if (dynamicLink) dynamicLink.style.display = "none";

''',
        '''      // 공식 안내·길찾기·공유 버튼은 항목마다 매번 새로 건다(웹앱은 링크 개수 제한이 없다).
      applySheetActions(item, detailCache[id] || null);

''',
        "openDetail actions",
    )

    # ── 15. 하단: 오너 게이트 · 공유/딥링크 · 서비스워커 등록 ────────
    html = once(
        html,
        '''    ownerCheck().then((isOwner) => {
      if (!isOwner) {
        if (state.tab === "owner") {
          state.tab = "festival";
          sessionStorage.setItem("kidapp_tab", state.tab);
          render();
        }
        return;
      }
      ownerMode = true;
      showOwnerTab();
      if (state.tab === "owner") render();
    });''',
        '''    // 오너 전용 화면은 기본으로 닫아 둔다(HTML의 hidden과 별개로 한 번 더 확실히).
    hideOwnerUi();
    // ?owner=1 + 백엔드 연결일 때만 실제 권한을 확인한다(일반 방문자 화면에는 없다).
    if (OWNER_MODE) {
      ownerCheck().then((isOwner) => {
        if (!isOwner) return;
        ownerMode = true;
        showOwnerTab();
        if (state.tab === "owner") render();
      });
    }

    /* ───────── 공유 · 장소 딥링크 · 서비스워커 ───────── */
    function placeLink(id) {
      return location.href.split("#")[0] + "#p=" + encodeURIComponent(id);
    }

    // navigator.share가 있는 폰이면 공유 시트를, 없으면 주소 복사로 넘어간다.
    function shareTarget(titleText, url) {
      if (navigator && typeof navigator.share === "function") {
        return Promise.resolve(navigator.share({ title: titleText, text: titleText, url: url }))
          .then(() => true)
          .catch(() => false);
      }
      const ok = legacyCopyText(url);
      showToast(ok ? "링크를 복사했어요. 붙여넣기만 하면 돼요." : "주소를 길게 눌러 복사해 주세요.", 2400);
      return Promise.resolve(ok);
    }

    const shareAppBtn = document.getElementById("shareAppBtn");
    if (shareAppBtn) {
      shareAppBtn.addEventListener("click", () => shareTarget("아이랑폴짝 — 전국 아이 나들이", location.href.split("#")[0]));
    }

    // 공유 링크(#p=장소ID)로 들어오면 그 장소를 바로 연다.
    function openFromHash() {
      const hash = String(location.hash || "");
      if (hash.indexOf("#p=") !== 0) return false;
      let id = "";
      try { id = decodeURIComponent(hash.slice(3)); } catch (err) { return false; }
      if (!ALL_ITEMS.some((x) => x.id === id)) return false;
      openDetail(id);
      return true;
    }
    window.addEventListener("hashchange", openFromHash);
    openFromHash();

    // 홈 화면에 설치했을 때 오프라인에서도 열리도록 서비스워커를 붙인다(https에서만 동작).
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("sw.js").catch(() => { /* file://·미지원 환경은 그냥 넘어간다 */ });
      });
    }''',
        "bottom init",
    )

    with open(PATH, "w", encoding="utf-8") as handle:
        handle.write(html)
    print(f"· {PATH} ({os.path.getsize(PATH):,} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
