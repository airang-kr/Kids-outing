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
})();
