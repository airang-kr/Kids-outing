/* 아이랑폴짝 — 정적 페이지(p/장소 · guide/가이드 · guide/허브)의 유입 집계 (v79 · v86 place_view · v92 정확도)
 *
 * 왜 필요한가
 *   검색(구글·네이버)이나 카톡·SNS로 장소 페이지(p/<id>/)에 바로 들어온 사람은 앱(index.html)을
 *   거치지 않아 page_views 에 한 줄도 남지 않았다. 2026-12-18 감사에서 "사이트맵 285 URL로 들어온
 *   검색 유입은 사실상 블라인드"로 잡힌다(P7). 이 스크립트가 정적 페이지를 열 때 visit 한 줄을 남긴다.
 *
 * v86 — 장소 페이지(p/<id>/)는 visit 과 함께 place_view 한 줄도 보낸다
 *   가이드(guide/*)에서 장소 카드를 눌러 p/<id>/?from=guide 로 오면 같은 탭의 visit 은 이미 가이드에서
 *   세었으므로(kidapp_pv_visit_v1) p/ 에서는 visit 이 빠지고, 앱의 ?pick= 한 장은 openPickViewer 라
 *   place_view 를 부르지 않아 '가이드 → 장소'가 0행이었다. 이제 p/ 를 열 때 place_view 를 바로 보낸다.
 *   같은 탭에서 같은 장소는 앱(core.js)과 같은 열쇠(kidapp_pv_places_v1)로 한 번만 센다 —
 *   p/ 에서 센 뒤 앱에서 그 장소 상세를 열어도 두 번 세지 않는다. guide·허브에는 kids-place 메타가
 *   없으므로 visit 한 줄만 간다.
 *
 * 앱과 같은 것을 쓴다
 *   같은 표(page_views) · 같은 기기 ID(kidapp_vid_v1) · 같은 '내 기기 방문 통계 제외' 스위치
 *   (kidapp_notrack_v1) · 같은 탭 중복 방지(kidapp_pv_visit_v1 · kidapp_pv_places_v1). 키 이름을
 *   assets/core.js 와 똑같이 맞춰 두어서, 검색으로 장소 페이지에 들어온 뒤 그 탭에서 앱으로 이어져도
 *   방문은 한 번만 센다.
 *
 * v92 — 유입 계측 정확도 패치(2026-12-24)
 *   검수·업로드용 자동화 브라우저와 SNS 링크 미리보기 크롤러가 연 페이지가 '직접 접속'으로 섞이던 문제를 막는다.
 *   ① 자동화·봇 차단 isBotOrAutomation(): navigator.webdriver === true 이거나 봇/크롤러 UA면 보내지 않는다.
 *      인스타·스레드·카카오톡 인앱 브라우저의 실제 사용자 UA(Instagram·Barcelona·KAKAOTALK)는 막지 않는다.
 *   ② ?nolog=1 도 ?notrack=1 과 같은 '이 기기 제외' 스위치다(?nolog=0 으로 해제).
 *   ③ 같은 기기에서 같은 줄(visit|장소ID)을 아주 짧은 사이(15초)에 두 번 보내지 않는다(여러 탭·빠른 연속 열림 대비).
 *      다른 장소 클릭이나 시간이 지난 뒤의 새 방문은 그대로 센다.
 *
 * v93 — 정적 장소 페이지(p/)의 공식 예매·안내 버튼 클릭(outbound_click)
 *   검색으로 바로 들어온 사람이 공식 예매·안내 링크를 눌렀는지 센다. event_type='outbound_click' · place_id=이 페이지의 장소.
 *   페이지가 다른 주소로 넘어가도 전송이 남도록 keepalive: true 로 보낸다(이동은 막지 않는다).
 *   visit·place_view 와 같은 제외 스위치·?check=1·봇 차단·15초 중복 가드를 그대로 쓴다.
 *
 * 보내는 것: event_type(visit·place_view·outbound_click) · place_id(장소 페이지일 때만) · utm_source · referrer_host · visitor_id
 *            → 이름·전화·이메일·IP·화면 내용은 보내지 않는다. 쿠키도 쓰지 않는다.
 * 안 보내는 때: ?notrack=1·?nolog=1(이 기기 제외) · ?check=1(자동 점검) · 자동화 브라우저·봇 UA·SNS 미리보기 크롤러
 *            · 이 기기 제외 스위치가 켜져 있을 때 · 15초 안에 같은 줄을 또 보낼 때 · ?notrack=0·?nolog=0 이면 다시 보낸다.
 * 실패는 조용히 넘긴다(표가 없거나·광고 차단·오프라인이어도 페이지는 그대로 읽힌다).
 */
(function () {
  "use strict";

  // ⚠️ index.html 의 window.KIDS_SUPABASE_* 와 같은 값이어야 한다(tests/verify.py 가 대조한다).
  var SUPABASE_URL = "https://gpxcvmvhkkdyeuxyfyxm.supabase.co";
  var SUPABASE_KEY = "sb_publishable_e1x3isffpPO9sUNwUhZmyg_AcW66Xcm";

  var NOTRACK_KEY = "kidapp_notrack_v1";     // assets/core.js NOTRACK_KEY 와 같은 이름
  var VISIT_SESSION_KEY = "kidapp_pv_visit_v1";
  var PLACES_SESSION_KEY = "kidapp_pv_places_v1"; // assets/core.js PLACES_SESSION_KEY 와 같은 이름
  var PLACES_KEEP = 60;                      // assets/core.js PLACES_KEEP 과 같은 값
  var VISITOR_KEY = "kidapp_vid_v1";
  var RECENT_KEY = "kidapp_pv_recent_v1";  // assets/core.js RECENT_KEY 와 같은 이름
  var RECENT_MS = 15000;                    // 같은 줄을 두 번 세지 않는 짧은 창(15초)
  var VISITOR_MAX = 40;
  var VISITOR_LEN = 20;
  var UTM_MAX = 40;
  var REFERRER_MAX = 80;
  var VISITOR_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"; // 0/o, 1/l 처럼 헷갈리는 글자는 뺀다
  var PLACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
  // 내 주소(커스텀 도메인 airangpolzzak.kr · 옛 깃허브 페이지)에서 넘어온 것은 유입으로 치지 않는다.
  var OWN_HOSTS = ["airangpolzzak.kr", "www.airangpolzzak.kr", "airang-kr.github.io"];
  // 봇·크롤러·링크 미리보기·자동화 브라우저 UA(v92 · v122 검색봇 추가: Google-InspectionTool·AdsBot·NaverBot·Daum·DuckDuckBot·Slurp·YandexBot·Applebot·일반 *bot 패턴).
  // ⚠️ Instagram·Barcelona(스레드)·KAKAOTALK 인앱 브라우저는 실제 사용자이므로 넣지 않는다.
  var BOT_UA_RE = /(?:Googlebot|Google-InspectionTool|AdsBot|bingbot|NaverBot|Yeti|Daumoa|Daum|DuckDuckBot|Slurp|Baiduspider|YandexBot|Applebot|Bytespider|facebookexternalhit|Facebot|Meta-ExternalAgent|meta-externalfetcher|Twitterbot|LinkedInBot|Slackbot|Discordbot|TelegramBot|WhatsApp|kakaotalk-scrap|HeadlessChrome|Playwright|Puppeteer|Selenium|PhantomJS|Lighthouse|AhrefsBot|SemrushBot|crawler|spider|(?:[a-z0-9_.-]+bot)(?:[\/\s;:)\-]|$))/i;
  var doc = typeof document !== "undefined" ? document : null;
  var loc = typeof location !== "undefined" ? location : null;
  var search = loc ? String(loc.search || "") : "";

  function read(store, key) {
    try { return store ? String(store.getItem(key) || "") : ""; } catch (err) { return ""; }
  }
  function write(store, key, value) {
    try { if (store) store.setItem(key, value); } catch (err) { /* 저장이 막혀도 페이지는 그대로 */ }
  }
  function drop(store, key) {
    try { if (store) store.removeItem(key); } catch (err) { /* 무시 */ }
  }
  function clip(text, limit) {
    var out = String(text == null ? "" : text);
    return out.length > limit ? out.slice(0, limit) : out;
  }
  function store(name) {
    try { return typeof window !== "undefined" && window[name] ? window[name] : null; } catch (err) { return null; }
  }

  function query(name) {
    var raw = search.replace(/^[?#]+/, "");
    if (!raw) return "";
    var parts = raw.split("&");
    var want = String(name == null ? "" : name);
    for (var i = 0; i < parts.length; i += 1) {
      var pair = parts[i];
      var at = pair.indexOf("=");
      var key = at < 0 ? pair : pair.slice(0, at);
      if (key !== want) continue;
      var value = at < 0 ? "" : pair.slice(at + 1).replace(/\+/g, " ");
      try { return decodeURIComponent(value); } catch (err) { return value; }
    }
    return "";
  }

  function utmSource() {
    return clip(query("utm_source").trim(), UTM_MAX);
  }

  // 자동화 브라우저(webdriver)이거나 봇·크롤러·미리보기 UA면 true (v92 · v122 검색봇 추가).
  function isBotOrAutomation() {
    var ua = "";
    try {
      if (typeof navigator !== "undefined" && navigator) {
        if (navigator.webdriver === true) return true;
        ua = String(navigator.userAgent || "");
      }
    } catch (err) { return false; }
    // v122: 'CUBOT' 휴대폰 이름처럼 사람 UA의 기기 이름에 들어 있는 'bot'은 봇으로 보지 않는다.
    if (ua && /cubot/i.test(ua)) ua = ua.replace(/cubot/ig, " ");
    return !!ua && BOT_UA_RE.test(ua);
  }

  function nowMs() {
    try { return typeof Date !== "undefined" && Date.now ? Number(Date.now()) : new Date().getTime(); }
    catch (err) { return 0; }
  }

  // 같은 기기에서 같은 줄(visit|<장소ID>)을 RECENT_MS 안에 또 보내려 하면 true (v92).
  // 보내기로 정한 순간 시각을 RECENT_KEY 에 남긴다. 저장이 막혀 있으면 막지 않는다.
  function recentBlocked(local, eventType, pid) {
    var key = String(eventType || "visit") + "|" + String(pid || "");
    var now = nowMs();
    var map = {};
    try {
      var raw = read(local, RECENT_KEY);
      if (raw) map = JSON.parse(raw) || {};
    } catch (err) { map = {}; }
    if (!map || typeof map !== "object") map = {};
    var last = Number(map[key] || 0);
    if (now > 0 && isFinite(last) && last > 0 && now >= last && now - last < RECENT_MS) return true;
    if (now > 0) {
      var kept = {};
      for (var k in map) {
        if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
        var at = Number(map[k] || 0);
        if (isFinite(at) && at > 0 && now - at < RECENT_MS) kept[k] = at;
      }
      kept[key] = now;
      write(local, RECENT_KEY, JSON.stringify(kept));
    }
    return false;
  }

  // 참조 사이트 host — assets/core.js 의 trackReferrerHost 와 같은 규칙(포트·아이디:비번·내 도메인 제외).
  function referrerHost() {
    var raw = "";
    try { raw = doc ? String(doc.referrer || "").trim() : ""; } catch (err) { raw = ""; }
    if (!raw) return "";
    var match = /^[A-Za-z][A-Za-z0-9+.\-]*:\/\/([^\/?#]*)/.exec(raw);
    if (!match) return "";
    var host = String(match[1])
      .replace(/^[^@]*@/, "")
      .replace(/:\d+$/, "")
      .replace(/\.+$/, "")
      .toLowerCase();
    if (!host || OWN_HOSTS.indexOf(host) > -1) return "";
    var self = "";
    try { self = loc ? String(loc.hostname || "").toLowerCase() : ""; } catch (err) { self = ""; }
    if (self && host === self) return "";
    return clip(host, REFERRER_MAX);
  }

  // 장소 페이지에서만 붙는 <meta name="kids-place"> 를 읽는다(가이드·허브는 없음).
  function placeId() {
    var value = "";
    try {
      var el = doc && doc.querySelector ? doc.querySelector('meta[name="kids-place"]') : null;
      value = el ? String(el.getAttribute("content") || "") : "";
    } catch (err) { value = ""; }
    value = value.trim();
    return PLACE_ID_RE.test(value) ? value : "";
  }

  var memoryVisitor = "";
  function visitorId(store_) {
    var seen = read(store_, VISITOR_KEY);
    if (/^[A-Za-z0-9]{16,40}$/.test(seen)) return seen;
    var made = "";
    for (var i = 0; i < VISITOR_LEN; i += 1) {
      var value = Number(Math.random());
      if (!isFinite(value) || value < 0) value = 0;
      made += VISITOR_ALPHABET.charAt(Math.floor((value % 1) * VISITOR_ALPHABET.length));
    }
    if (!made) return memoryVisitor;
    if (store_) { write(store_, VISITOR_KEY, made); return made; }
    memoryVisitor = made;
    return made;
  }

  // ?notrack=1·?nolog=1 → 이 기기 영구 제외, 0 → 다시 센다(앱과 같은 스위치).
  function notrackParam() {
    var value = query("notrack").trim().toLowerCase();
    if (value !== "1" && value !== "true" && value !== "0" && value !== "false") {
      value = query("nolog").trim().toLowerCase(); // v92: ?nolog=1 도 같은 제외 스위치
    }
    if (value === "1" || value === "true") return "1";
    if (value === "0" || value === "false") return "0";
    return "";
  }

  function isExcluded(local) {
    var flag = notrackParam();
    if (flag === "1") write(local, NOTRACK_KEY, "1");
    else if (flag === "0") drop(local, NOTRACK_KEY);
    return read(local, NOTRACK_KEY) === "1";
  }

  // 자동 점검(?check=1)과 자동화 브라우저는 통계를 부풀리므로 보내지 않는다(2026-12-18 감사 1.3).
  function isCheck() {
    var flag = query("check").trim().toLowerCase();
    if (flag === "1" || flag === "true") return true;
    try { return !!(typeof navigator !== "undefined" && navigator && navigator.webdriver); } catch (err) { return false; }
  }

  // 제외 스위치·자동 점검·자동화/봇·설정·fetch 지원 — visit·place_view 가 같은 규칙을 쓴다.
  function canSend(local) {
    if (isExcluded(local)) return false;
    if (isCheck()) return false;
    if (isBotOrAutomation()) return false; // v92: webdriver·봇/크롤러·미리보기 UA
    if (!SUPABASE_URL || !SUPABASE_KEY) return false;
    if (typeof fetch !== "function") return false;
    return true;
  }

  function eventRow(eventType, pidOverride) {
    var local = store("localStorage");
    var place = pidOverride !== undefined ? String(pidOverride || "").trim() : placeId();
    if (place && !PLACE_ID_RE.test(place)) place = "";
    return {
      event_type: eventType,
      place_id: place || null,
      utm_source: utmSource() || null,
      referrer_host: referrerHost() || null,
      visitor_id: clip(visitorId(local), VISITOR_MAX) || null
    };
  }

  function sendRow(row) {
    try {
      var request = fetch(SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/page_views", {
        method: "POST",
        cache: "no-store",
        keepalive: true, // 가이드→장소 페이지처럼 곧바로 다른 주소로 넘어가도 전송이 남는다
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: "Bearer " + SUPABASE_KEY,
          "Content-Type": "application/json",
          Prefer: "return=minimal" // 행을 돌려받지 않는다(select 권한이 없어도 된다)
        },
        body: JSON.stringify(row)
      });
      if (request && request.catch) request.catch(function () { /* 조용히 */ });
    } catch (err) { /* 조용히 */ }
  }

  function visit() {
    var local = store("localStorage");
    var session = store("sessionStorage");
    if (!canSend(local)) return false;
    if (read(session, VISIT_SESSION_KEY) === "1") return false; // 이 탭에서 이미 셈
    if (recentBlocked(local, "visit", "")) return false; // v92: 같은 기기에서 15초 안 연속 visit
    write(session, VISIT_SESSION_KEY, "1");
    sendRow(eventRow("visit"));
    return true;
  }

  // 장소 페이지(p/<id>/)를 열면 'place_view' 한 줄. 같은 탭에서 같은 장소는 한 번만(앱과 같은 열쇠).
  function placeView() {
    var pid = placeId();
    if (!pid) return false; // 가이드·허브에는 장소 메타가 없다
    var local = store("localStorage");
    var session = store("sessionStorage");
    if (!canSend(local)) return false;
    var raw = read(session, PLACES_SESSION_KEY);
    var ids = raw ? raw.split(",") : [];
    var kept = [];
    for (var i = 0; i < ids.length; i += 1) { if (ids[i]) kept.push(ids[i]); }
    if (kept.indexOf(pid) > -1) return false; // 이 탭에서 이미 이 장소를 셈
    if (recentBlocked(local, "place_view", pid)) return false; // v92: 같은 기기에서 15초 안 같은 장소
    kept.push(pid);
    if (kept.length > PLACES_KEEP) kept = kept.slice(kept.length - PLACES_KEEP);
    write(session, PLACES_SESSION_KEY, kept.join(","));
    sendRow(eventRow("place_view"));
    return true;
  }

  // v93: 정적 장소 페이지(p/)의 '🎫 공식 예매·안내 보기' · '🔗 공식 안내 보기' 링크 클릭.
  //   페이지가 곧바로 다른 주소로 넘어가도 전송이 남도록 keepalive: true(sendRow)로 보낸다.
  function outboundClick(pid) {
    var id = pid === undefined ? placeId() : String(pid || "").trim();
    if (!id || !PLACE_ID_RE.test(id)) return false;
    var local = store("localStorage");
    if (!canSend(local)) return false;
    if (recentBlocked(local, "outbound_click", id)) return false;
    sendRow(eventRow("outbound_click", id));
    return true;
  }

  // 장소 페이지(p/)의 공식 안내·예매 링크에만 클릭을 건다(가이드·허브는 kids-place 메타가 없어 걸리지 않는다).
  function isOutboundLink(node) {
    var el = node;
    for (var depth = 0; el && depth < 8; depth += 1) {
      if (el.tagName && String(el.tagName).toLowerCase() === "a") {
        var cls = " " + String(el.className || "") + " ";
        return cls.indexOf(" book-btn ") > -1 || cls.indexOf(" official ") > -1;
      }
      el = el.parentNode;
    }
    return false;
  }

  function bindOutboundClicks() {
    if (!doc || typeof doc.addEventListener !== "function") return;
    if (!placeId()) return;
    try {
      doc.addEventListener("click", function (ev) {
        try {
          var target = ev && ev.target;
          if (target && isOutboundLink(target)) outboundClick(placeId());
        } catch (err) { /* 조용히 */ }
      }, true);
    } catch (err) { /* 조용히 */ }
  }

  try { visit(); } catch (err) { /* 페이지는 그대로 읽힌다 */ }
  try { placeView(); } catch (err) { /* 페이지는 그대로 읽힌다 */ }
  try { bindOutboundClicks(); } catch (err) { /* 페이지는 그대로 읽힌다 */ }

  // 점검용(브라우저 콘솔·tests/verify.py): window.KidsStaticTrack.visit() 로 한 번 더 시도할 수 있다.
  try {
    if (typeof window !== "undefined") {
      window.KidsStaticTrack = {
        visit: visit,
        placeView: placeView,
        outboundClick: outboundClick,
        row: function (eventType, pid) {
          var type = String(eventType || "visit");
          if (type !== "visit" && type !== "place_view" && type !== "outbound_click") type = "visit";
          return eventRow(type, pid);
        },
        isCheck: isCheck,
        isBotOrAutomation: isBotOrAutomation,
        isExcluded: function () { return isExcluded(store("localStorage")); },
        KEYS: { NOTRACK: NOTRACK_KEY, VISIT: VISIT_SESSION_KEY, PLACES: PLACES_SESSION_KEY, VISITOR: VISITOR_KEY, RECENT: RECENT_KEY }
      };
    }
  } catch (err) { /* 무시 */ }
})();
