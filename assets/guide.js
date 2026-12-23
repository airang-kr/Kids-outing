/* 아이랑폴짝 — 가이드 목록(guide/*) 공통: 보던 자리 기억
 *
 * 가이드 목록에서 장소 카드를 눌러 상세를 보다가 뒤로 나오면, 아이폰 사파리·안드로이드 크롬이
 * 스크롤 위치를 되돌려 주지 못할 때가 있다(긴 목록 + bfcache가 비워진 경우).
 * 그때 '눈썰매 15번째쯤'에서 다시 처음부터 내려야 했으므로, 떠나기 직전 위치를 적어 두고
 * 뒤로/앞으로 돌아온 경우에만 그 자리로 되돌린다.
 *
 * - 처음 여는 화면은 늘 맨 위부터(저장값을 쓰지 않는다).
 * - 브라우저가 이미 복원했으면 같은 값이라 화면이 튀지 않는다.
 * - 가이드 페이지 본문은 이 파일과 무관하게 HTML 그대로 읽힌다(검색·JS 꺼짐 환경 동일).
 */
(function () {
  "use strict";

  var KEY_PREFIX = "kidsout_guide_scroll:";
  var path = "";
  var key = "";

  function readSaved() {
    try { return sessionStorage.getItem(key); } catch (err) { return null; }
  }

  function save() {
    try {
      var y = Math.round(window.scrollY || window.pageYOffset || 0);
      sessionStorage.setItem(key, String(y < 0 ? 0 : y));
    } catch (err) { /* 저장이 막혀도 화면은 그대로 쓴다 */ }
  }

  function cameBack() {
    try {
      if (window.performance && performance.getEntriesByType) {
        var nav = performance.getEntriesByType("navigation")[0];
        if (nav && nav.type) return nav.type === "back_forward";
      }
      // 예전 사파리: performance.navigation.type === 2 (TYPE_BACK_FORWARD)
      return !!(window.performance && performance.navigation && performance.navigation.type === 2);
    } catch (err) {
      return false;
    }
  }

  function restore() {
    var saved = readSaved();
    if (saved === null || saved === undefined || saved === "") return;
    var y = Number(saved);
    if (!isFinite(y) || y <= 0) return;
    try { window.scrollTo(0, y); } catch (err) { /* 스크롤을 못 옮겨도 목록은 그대로 */ }
  }

  try {
    path = String(location.pathname || "");
    key = KEY_PREFIX + path;
  } catch (err) {
    return;
  }

  window.addEventListener("pagehide", save);
  window.addEventListener("beforeunload", save);
  if (document.addEventListener) {
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") save();
    });
  }

  if (cameBack()) restore();
  // 뒤로 온 페이지가 bfcache에서 그대로 살아났으면 브라우저가 이미 자리를 지키고 있다.
  window.addEventListener("pageshow", function (ev) {
    if (ev && ev.persisted) restore();
  });
  // 사진이 늦게 붙어 페이지 높이가 늘어나 첫 복원이 잘렸을 때를 한 번 더 맞춘다.
  window.addEventListener("load", function () {
    if (cameBack()) restore();
  });

  /* ── v86: 들어온 utm_source 를 가이드 안 링크로 이어 준다 ─────────────
   * 블로그·SNS 에서 guide/<주제>/?utm_source=naver_blog_p12x 로 들어오면 장소 카드(p/)·앱 CTA·
   * 다른 가이드 링크에도 같은 utm_source 를 붙인다. 그래야 가이드에서 장소를 눌러도(place_view) 앱에
   * 도착해도 어느 글로 들어온 사람인지 이어진다. 페이지에 미리 박아 둔 기본값(utm_source=guide_<주제>)은
   * 들어온 값이 있을 때만 바꿔 끼운다. 주소에 아무것도 안 붙이고 화면만 그리므로 쿠키·저장은 쓰지 않는다.
   */
  var UTM_MAX = 40;

  function utmSource() {
    var raw = String((typeof location !== "undefined" && location && location.search) || "").replace(/^[?#]+/, "");
    if (!raw) return "";
    var parts = raw.split("&");
    for (var i = 0; i < parts.length; i += 1) {
      var pair = parts[i];
      var at = pair.indexOf("=");
      if (at < 0) continue;
      if (pair.slice(0, at) !== "utm_source") continue;
      var value = pair.slice(at + 1).replace(/\+/g, " ");
      try { value = decodeURIComponent(value); } catch (err) { /* 그대로 */ }
      value = String(value).replace(/[\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim();
      return value.length > UTM_MAX ? value.slice(0, UTM_MAX) : value;
    }
    return "";
  }

  function withUtmSource(href, source) {
    var hash = "";
    var hashAt = href.indexOf("#");
    if (hashAt >= 0) { hash = href.slice(hashAt); href = href.slice(0, hashAt); }
    var qAt = href.indexOf("?");
    var path = qAt >= 0 ? href.slice(0, qAt) : href;
    var query = qAt >= 0 ? href.slice(qAt + 1) : "";
    var kept = [];
    if (query) {
      var parts = query.split("&");
      for (var i = 0; i < parts.length; i += 1) {
        if (!parts[i]) continue;
        var at = parts[i].indexOf("=");
        var key = at < 0 ? parts[i] : parts[i].slice(0, at);
        if (key === "utm_source") continue;
        kept.push(parts[i]);
      }
    }
    kept.push("utm_source=" + encodeURIComponent(source));
    return path + "?" + kept.join("&") + hash;
  }

  // 같은 사이트 안에서 이어지는 링크만 — 장소(p/) · 앱(../../ · ../) · 다른 가이드(../주제/ · 주제/).
  function isFollowedLink(href) {
    return href === "../../" || href.indexOf("../../?") === 0 || href.indexOf("../../p/") === 0
      || href === "../" || href.indexOf("../?") === 0
      || /^\.\.\/[a-z0-9-]+\/$/.test(href) || /^[a-z0-9-]+\/$/.test(href);
  }

  function carryUtm() {
    var source = utmSource();
    if (!source) return;
    var links = document.querySelectorAll ? document.querySelectorAll("a[href]") : [];
    for (var i = 0; i < links.length; i += 1) {
      var href = String(links[i].getAttribute("href") || "");
      if (!isFollowedLink(href)) continue;
      var next = withUtmSource(href, source);
      if (next !== href) links[i].setAttribute("href", next);
    }
  }

  try { carryUtm(); } catch (err) { /* 링크를 못 바꿔도 목록은 그대로 읽힌다 */ }
})();
