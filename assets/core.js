/* 아이랑 어디가지 — 공통 로직 (DOM을 모르는 순수 함수 모음)
 *
 * 브라우저에서는 <script src="assets/core.js">로 먼저 읽고,
 * 테스트(tests/verify.py)는 같은 파일을 quickjs에서 그대로 실행한다.
 * 여기 있는 것은 화면과 무관한 계산만: 장소 중복 제거, 지도 길찾기 주소,
 * 공식 안내 주소 뽑기, 한 줄 후기 저장소(백엔드가 있으면 API, 없으면 localStorage).
 */
(function (global) {
  "use strict";

  var REVIEW_KEY = "kidsout_reviews_v1";
  var REVIEW_MAX = 120;
  var NICK_MAX = 16;
  var MONTHS_MAX = 240;
  var REVIEW_KEEP = 400;
  var PLACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

  /* ───────── TourAPI · 수기 목록 중복 제거 ───────── */
  // 축제명에서 회차·연도·괄호 같은 껍데기를 떼고 핵심 글자만 비교한다.
  function coreOf(title) {
    return String(title == null ? "" : title)
      .replace(/\([^)]*\)|\[[^\]]*\]|〈[^〉]*〉|“[^”]*”|'[^']*'/g, " ")
      .replace(/제?\s*\d+\s*회/g, " ")
      .replace(/20\d{2}\s*[~\-]\s*\d{2,4}/g, " ")
      .replace(/20\d{2}/g, " ")
      .replace(/[^0-9A-Za-z가-힣]/g, "")
      .toLowerCase();
  }

  // 수기 목록을 우선 두고, 같은 축제로 보이는 TourAPI 항목은 버린다.
  function mergeItems(curated, incoming) {
    var list = Array.isArray(incoming) ? incoming : [];
    var cores = (Array.isArray(curated) ? curated : [])
      .map(function (item) { return coreOf(item && item.title); })
      .filter(function (core) { return core.length >= 4; });
    var taken = {};
    cores.forEach(function (core) { taken[core] = true; });

    var merged = [];
    list.forEach(function (item) {
      if (!item || !item.id || !item.title) return;
      var core = coreOf(item.title);
      if (core.length < 4) return;
      if (taken[core]) return;
      var clash = cores.some(function (c) { return c.indexOf(core) >= 0 || core.indexOf(c) >= 0; });
      if (clash) return;
      taken[core] = true;
      merged.push(Object.assign({}, item, { source: "tourapi" }));
    });
    return merged;
  }

  /* ───────── 지도 길찾기 주소 ───────── */
  function num(value) {
    var n = Number(value);
    return isFinite(n) ? n : NaN;
  }

  function hasCoord(item) {
    if (!item) return false;
    var lat = num(item.lat), lng = num(item.lng);
    return isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  }

  function fixed6(value) {
    return num(value).toFixed(6);
  }

  // 카카오맵: 이름,위도,경도 (공식 길찾기 URL). 출발지를 알면 from/to로 묶는다.
  function kakaoUrl(item, origin) {
    if (!hasCoord(item)) return "";
    var name = encodeURIComponent(String(item.title || "도착지"));
    var dest = name + "," + fixed6(item.lat) + "," + fixed6(item.lng);
    if (origin && hasCoord(origin)) {
      var from = encodeURIComponent(String(origin.label || "출발지")) + "," + fixed6(origin.lat) + "," + fixed6(origin.lng);
      return "https://map.kakao.com/link/from/" + from + "/to/" + dest;
    }
    return "https://map.kakao.com/link/to/" + dest;
  }

  // 네이버 지도: /p/directions/{출발}/{도착}/{경유지}/{이동수단}
  // 한 지점은 "경도,위도,이름,장소ID,종류" 순서다(위도·경도 순서인 카카오와 반대).
  function naverUrl(item, origin, mode) {
    if (!hasCoord(item)) return "";
    var dest = [fixed6(item.lng), fixed6(item.lat), encodeURIComponent(String(item.title || "도착지")), "", ""].join(",");
    var start = "-";
    if (origin && hasCoord(origin)) {
      start = [fixed6(origin.lng), fixed6(origin.lat), encodeURIComponent(String(origin.label || "출발지")), "", ""].join(",");
    }
    var by = String(mode || "car");
    return "https://map.naver.com/p/directions/" + start + "/" + dest + "/-/" + by;
  }

  function routeLinks(item, origin) {
    if (!hasCoord(item)) return null;
    return { kakao: kakaoUrl(item, origin), naver: naverUrl(item, origin) };
  }

  /* ───────── 공식 안내 주소 ───────── */
  // TourAPI homepage는 "공식 홈페이지 https://…\n공식 인스타그램 …" 같은 자유 문장이다.
  // 줄에 '홈페이지'가 적힌 곳을 먼저 고르고, 없으면 글에서 가장 먼저 나온 주소를 쓴다.
  function extractHomepageUrl(text) {
    var plain = String(text == null ? "" : text).replace(/&amp;/g, "&");
    var re = /https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|(?:[a-z0-9-]+\.)+(?:kr|com|net|org|io|me|info|tv|re)(?:\/[^\s<>"']*)?/gi;
    var found = [];
    var match;
    while ((match = re.exec(plain)) !== null) {
      var lineStart = plain.lastIndexOf("\n", match.index) + 1;
      found.push({
        at: match.index,
        raw: match[0],
        label: plain.slice(lineStart, match.index)
      });
    }
    if (!found.length) return "";

    var isHome = function (row) { return /홈페이지|사이트|homepage/i.test(row.label); };
    var pick = found.filter(isHome)[0] || found[0];
    var url = pick.raw.replace(/[.,;:!?)\]}>"']+$/, "");
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
    return url;
  }

  function officialUrl(item, detail) {
    if (!item) return "";
    var homepage = detail && detail.homepage ? extractHomepageUrl(detail.homepage) : "";
    if (homepage) return homepage;

    var url = String(item.url || "").trim();
    if (!url) return "";
    // TourAPI가 홈페이지를 주지 않은 항목의 url은 네이버 검색 주소다. 그건 '공식 안내'가 아니다.
    if (item.source === "tourapi" || String(item.id || "").indexOf("tourapi-") === 0) {
      return /^https?:\/\/(search\.)?naver\.com\//i.test(url) ? "" : url;
    }
    if (/^https?:\/\//i.test(url)) return url;
    if (/^[\w.-]+\.[a-z]{2,}/i.test(url)) return "https://" + url;
    return "";
  }

  // 공식 홈페이지가 없을 때만 쓰는 보조 링크(네이버 검색 등).
  function searchUrl(item, detail) {
    if (officialUrl(item, detail)) return "";
    var url = String(item && item.url ? item.url : "").trim();
    return /^https?:\/\//i.test(url) ? url : "";
  }

  /* ───────── 한 줄 후기 저장소 ───────── */
  function cleanLine(value, limit) {
    var text = String(value == null ? "" : value)
      .replace(/[\x00-\x1f\x7f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return text.slice(0, limit);
  }

  function hasStorage(storage) {
    return !!(storage && typeof storage.getItem === "function" && typeof storage.setItem === "function");
  }

  function localReviews(storage) {
    function readAll() {
      if (!hasStorage(storage)) return [];
      try {
        var raw = storage.getItem(REVIEW_KEY);
        var rows = raw ? JSON.parse(raw) : [];
        return Array.isArray(rows) ? rows.filter(function (row) { return row && row.place_id; }) : [];
      } catch (err) {
        return [];
      }
    }

    function writeAll(rows) {
      if (!hasStorage(storage)) return;
      try {
        storage.setItem(REVIEW_KEY, JSON.stringify(rows.slice(0, REVIEW_KEEP)));
      } catch (err) {
        /* 저장 공간이 꽉 차도 화면은 계속 쓴다 */
      }
    }

    function countsOf(rows) {
      var counts = {};
      rows.forEach(function (row) {
        counts[row.place_id] = (counts[row.place_id] || 0) + 1;
      });
      return counts;
    }

    return {
      mode: "local",
      counts: function () {
        return Promise.resolve(countsOf(readAll()));
      },
      list: function (placeId) {
        var id = String(placeId || "");
        if (!PLACE_ID_RE.test(id)) return Promise.resolve(null);
        var mine = readAll().filter(function (row) { return row.place_id === id; });
        mine.sort(function (a, b) { return (b.id || 0) - (a.id || 0); });
        return Promise.resolve({ count: mine.length, items: mine.slice(0, 50) });
      },
      add: function (payload) {
        var body = payload || {};
        var placeId = String(body.place_id || body.placeId || "").trim();
        if (!PLACE_ID_RE.test(placeId)) return Promise.resolve(null);
        var text = cleanLine(body.text, REVIEW_MAX);
        if (!text) return Promise.resolve(null);
        var nickname = cleanLine(body.nickname, NICK_MAX) || "익명";
        var months = null;
        if (body.months !== null && body.months !== undefined && String(body.months) !== "") {
          var n = Number(body.months);
          if (!isFinite(n) || n < 0 || n > MONTHS_MAX) return Promise.resolve(null);
          months = Math.round(n);
        }

        var rows = readAll();
        var maxId = rows.reduce(function (acc, row) { return Math.max(acc, Number(row.id) || 0); }, 0);
        var item = {
          id: maxId + 1,
          place_id: placeId,
          nickname: nickname,
          months: months,
          text: text,
          created_at: new Date().toISOString()
        };
        rows.unshift(item);
        writeAll(rows);
        return Promise.resolve({ item: item, count: rows.filter(function (row) { return row.place_id === placeId; }).length });
      }
    };
  }

  function apiReviews(apiBase) {
    function request(path, init) {
      var options = Object.assign({ cache: "no-store" }, init || {});
      return fetch(apiBase + path, options)
        .then(function (res) { return res && res.ok ? res.json() : null; })
        .catch(function () { return null; });
    }

    return {
      mode: "api",
      counts: function () {
        return request("/api/reviews?counts=1").then(function (data) {
          return data && data.ok === true && data.counts ? data.counts : null;
        });
      },
      list: function (placeId) {
        return request("/api/reviews?place_id=" + encodeURIComponent(String(placeId || ""))).then(function (data) {
          if (!data || data.ok !== true) return null;
          var items = Array.isArray(data.items) ? data.items : [];
          return { count: Number(data.count) || items.length, items: items };
        });
      },
      add: function (payload) {
        return request("/api/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload || {})
        }).then(function (data) {
          if (!data || data.ok !== true || !data.item) return null;
          return { item: data.item, count: Number(data.count) || 0 };
        });
      }
    };
  }

  // apiBase가 비어 있으면(정적 호스팅) 이 기기 저장소만 쓴다.
  function createReviews(opts) {
    var options = opts || {};
    var apiBase = String(options.apiBase || "").replace(/\/+$/, "");
    if (apiBase) return apiReviews(apiBase);
    return localReviews(options.storage || (typeof localStorage !== "undefined" ? localStorage : null));
  }

  var api = {
    REVIEW_KEY: REVIEW_KEY,
    REVIEW_MAX: REVIEW_MAX,
    NICK_MAX: NICK_MAX,
    coreOf: coreOf,
    mergeItems: mergeItems,
    hasCoord: hasCoord,
    routeLinks: routeLinks,
    kakaoUrl: kakaoUrl,
    naverUrl: naverUrl,
    extractHomepageUrl: extractHomepageUrl,
    officialUrl: officialUrl,
    searchUrl: searchUrl,
    cleanLine: cleanLine,
    createReviews: createReviews
  };

  global.KidsCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : this);
