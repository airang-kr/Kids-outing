/* 아이랑폴짝 — 정적 페이지(p/장소 · guide/가이드 · guide/허브)의 유입 집계 (v79 · v86 place_view 추가)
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
 * 보내는 것: event_type(visit·place_view) · place_id(장소 페이지일 때만) · utm_source · referrer_host · visitor_id
 *            → 이름·전화·이메일·IP·화면 내용은 보내지 않는다. 쿠키도 쓰지 않는다.
 * 안 보내는 때: ?notrack=1(이 기기 제외) · ?check=1(자동 점검) · 자동화 브라우저(navigator.webdriver)
 *            · 이 기기 제외 스위치가 켜져 있을 때 · ?notrack=0 이면 다시 보낸다.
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
  var VISITOR_MAX = 40;
  var VISITOR_LEN = 20;
  var UTM_MAX = 40;
  var REFERRER_MAX = 80;
  var VISITOR_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"; // 0/o, 1/l 처럼 헷갈리는 글자는 뺀다
  var PLACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
  // 내 주소(깃허브 페이지)에서 넘어온 것은 유입으로 치지 않는다.
  var OWN_HOSTS = ["airang-kr.github.io", "airangpolzzak.kr", "www.airangpolzzak.kr"];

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

  // ?notrack=1 → 이 기기 영구 제외, ?notrack=0 → 다시 센다(앱과 같은 스위치).
  function notrackParam() {
    var value = query("notrack").trim().toLowerCase();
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

  // 제외 스위치·자동 점검·설정·fetch 지원 — visit·place_view 가 같은 규칙을 쓴다.
  function canSend(local) {
    if (isExcluded(local)) return false;
    if (isCheck()) return false;
    if (!SUPABASE_URL || !SUPABASE_KEY) return false;
    if (typeof fetch !== "function") return false;
    return true;
  }

  function eventRow(eventType) {
    var local = store("localStorage");
    return {
      event_type: eventType,
      place_id: placeId() || null,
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
    kept.push(pid);
    if (kept.length > PLACES_KEEP) kept = kept.slice(kept.length - PLACES_KEEP);
    write(session, PLACES_SESSION_KEY, kept.join(","));
    sendRow(eventRow("place_view"));
    return true;
  }

  try { visit(); } catch (err) { /* 페이지는 그대로 읽힌다 */ }
  try { placeView(); } catch (err) { /* 페이지는 그대로 읽힌다 */ }

  // 점검용(브라우저 콘솔·tests/verify.py): window.KidsStaticTrack.visit() 로 한 번 더 시도할 수 있다.
  try {
    if (typeof window !== "undefined") {
      window.KidsStaticTrack = {
        visit: visit,
        placeView: placeView,
        row: function (eventType) {
          var type = String(eventType || "visit");
          if (type !== "visit" && type !== "place_view") type = "visit";
          return eventRow(type);
        },
        isCheck: isCheck,
        isExcluded: function () { return isExcluded(store("localStorage")); },
        KEYS: { NOTRACK: NOTRACK_KEY, VISIT: VISIT_SESSION_KEY, PLACES: PLACES_SESSION_KEY, VISITOR: VISITOR_KEY }
      };
    }
  } catch (err) { /* 무시 */ }
})();
