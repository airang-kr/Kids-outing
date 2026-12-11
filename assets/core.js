/* 아이랑 어디가지 — 공통 로직 (DOM을 모르는 순수 함수 모음)
 *
 * 브라우저에서는 <script src="assets/core.js">로 먼저 읽고,
 * 테스트(tests/verify.py)는 같은 파일을 quickjs에서 그대로 실행한다.
 * 여기 있는 것은 화면과 무관한 계산만: 장소 중복 제거, 지도 길찾기 주소,
 * 공식 안내 주소 뽑기, 한 줄 후기·별점 저장소.
 *
 * 후기·별점 저장소는 세 갈래다(index.html이 window 설정만 넘긴다).
 *   1) window.KIDS_SUPABASE_URL + KIDS_SUPABASE_ANON_KEY → Supabase REST(/rest/v1/reviews)
 *   2) window.KIDS_API_BASE → 기존 Flask API(/api/review, /api/reviews)
 *   3) 둘 다 없음 → 이 기기 localStorage (kidsout_reviews_v1)
 */
(function (global) {
  "use strict";

  var REVIEW_KEY = "kidsout_reviews_v1";
  var REVIEW_MAX = 120;
  var NICK_MAX = 16;
  var MONTHS_MAX = 240;
  var REVIEW_KEEP = 400;
  var PLACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

  var RATING_MIN = 1;
  var RATING_MAX = 5;
  var RATING_DEFAULT = 5;
  var STARS = "★★★★★";
  var STARS_EMPTY = "☆";

  // 한 번에 받아 오는 양. 목록은 화면에 보여 줄 만큼만, 집계는 넉넉히.
  var LIST_LIMIT = 50;
  var STAT_LIMIT = 2000;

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

  /* ───────── 한 줄 후기 · 별점 ───────── */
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

  // 별점은 1~5 정수만 인정한다. 없거나 범위를 벗어나면 null(집계에서 뺀다).
  function normalizeRating(value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    var n = Number(value);
    if (!isFinite(n)) return null;
    n = Math.round(n);
    return n >= RATING_MIN && n <= RATING_MAX ? n : null;
  }

  function starString(value) {
    var rating = normalizeRating(value);
    if (rating === null) return "";
    return STARS.slice(0, rating) + STARS_EMPTY.slice(0, RATING_MAX - rating);
  }

  // 후기 배열 → { place_id: { count, ratingCount, ratingSum } }
  // 별점 없는 옛 후기는 count에만 들어가고 평균에서는 빠진다.
  function summarizeReviews(rows) {
    var out = {};
    (Array.isArray(rows) ? rows : []).forEach(function (row) {
      if (!row || !row.place_id) return;
      var key = String(row.place_id);
      var stat = out[key] || (out[key] = { count: 0, ratingCount: 0, ratingSum: 0 });
      stat.count += 1;
      var rating = normalizeRating(row.rating);
      if (rating !== null) {
        stat.ratingCount += 1;
        stat.ratingSum += rating;
      }
    });
    return out;
  }

  // API·외부에서 온 집계를 같은 모양으로 맞춘다(숫자만 온 경우도 받아 준다).
  function normalizeStats(raw) {
    var out = {};
    if (!raw || typeof raw !== "object") return out;
    Object.keys(raw).forEach(function (key) {
      var row = raw[key];
      if (row === null || row === undefined) return;
      var isRow = typeof row === "object";
      var count = Number(isRow ? row.count : row) || 0;
      if (count <= 0) return;
      var ratingCount = Number(isRow ? row.ratingCount : 0) || 0;
      var ratingSum = Number(isRow ? row.ratingSum : 0) || 0;
      out[key] = { count: count, ratingCount: ratingCount, ratingSum: ratingSum };
    });
    return out;
  }

  // 평균 별점(소수 그대로). 별점이 하나도 없으면 null.
  function averageRating(stat) {
    if (!stat) return null;
    var count = Number(stat.ratingCount);
    var sum = Number(stat.ratingSum);
    if (!isFinite(count) || count <= 0 || !isFinite(sum)) return null;
    return sum / count;
  }

  // 화면에 쓰는 "4.8" 문자열. 별점이 없으면 빈 문자열(0.0을 억지로 띄우지 않는다).
  function formatAverage(stat) {
    var avg = averageRating(stat);
    return avg === null ? "" : avg.toFixed(1);
  }

  // 저장·수정 요청을 한 곳에서 검증한다. 잘못된 값이면 null.
  function reviewRow(payload) {
    var body = payload || {};
    var placeId = String(body.place_id || body.placeId || "").trim();
    if (!PLACE_ID_RE.test(placeId)) return null;
    var text = cleanLine(body.text, REVIEW_MAX);
    if (!text) return null;
    var nickname = cleanLine(body.nickname, NICK_MAX) || "익명";
    var months = null;
    if (body.months !== null && body.months !== undefined && String(body.months) !== "") {
      var n = Number(body.months);
      if (!isFinite(n) || n < 0 || n > MONTHS_MAX) return null;
      months = Math.round(n);
    }
    // 별점을 안 보낸 옛 화면은 기본 5점으로 채운다(schema의 not null과 맞춤).
    var rating = RATING_DEFAULT;
    if (body.rating !== null && body.rating !== undefined && String(body.rating).trim() !== "") {
      rating = normalizeRating(body.rating);
      if (rating === null) return null;
    }
    return { place_id: placeId, nickname: nickname, months: months, rating: rating, text: text };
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

    return {
      mode: "local",
      summary: function () {
        return Promise.resolve(summarizeReviews(readAll()));
      },
      list: function (placeId) {
        var id = String(placeId || "");
        if (!PLACE_ID_RE.test(id)) return Promise.resolve(null);
        var mine = readAll().filter(function (row) { return row.place_id === id; });
        mine.sort(function (a, b) { return (b.id || 0) - (a.id || 0); });
        return Promise.resolve({ count: mine.length, items: mine.slice(0, LIST_LIMIT) });
      },
      add: function (payload) {
        var row = reviewRow(payload);
        if (!row) return Promise.resolve(null);

        var rows = readAll();
        var maxId = rows.reduce(function (acc, item) { return Math.max(acc, Number(item.id) || 0); }, 0);
        var item = {
          id: maxId + 1,
          place_id: row.place_id,
          nickname: row.nickname,
          months: row.months,
          rating: row.rating,
          text: row.text,
          created_at: new Date().toISOString()
        };
        rows.unshift(item);
        writeAll(rows);
        return Promise.resolve({ item: item, count: rows.filter(function (x) { return x.place_id === row.place_id; }).length });
      }
    };
  }

  function apiReviews(apiBase) {
    function request(path, init) {
      if (typeof fetch !== "function") return Promise.resolve(null);
      var options = Object.assign({ cache: "no-store" }, init || {});
      return fetch(apiBase + path, options)
        .then(function (res) { return res && res.ok ? res.json() : null; })
        .catch(function () { return null; });
    }

    return {
      mode: "api",
      summary: function () {
        // Flask 백엔드는 후기 수만 준다. 별점 집계(stats)를 주면 그쪽을 먼저 쓴다.
        return request("/api/reviews?counts=1").then(function (data) {
          if (!data || data.ok !== true) return null;
          if (data.stats && typeof data.stats === "object") return normalizeStats(data.stats);
          if (data.counts && typeof data.counts === "object") return normalizeStats(data.counts);
          return null;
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
        var row = reviewRow(payload);
        if (!row) return Promise.resolve(null);
        return request("/api/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(row)
        }).then(function (data) {
          if (!data || data.ok !== true || !data.item) return null;
          return { item: data.item, count: Number(data.count) || 0 };
        });
      }
    };
  }

  /* ───────── Supabase(PostgREST) 후기·별점 ───────── */
  // 테이블·RLS는 supabase/schema.sql 참고. anon 키는 공개돼도 되는 키이고,
  // 실제 권한(읽기·등록만)은 RLS가 정한다.
  function supabaseReviews(supabaseUrl, supabaseKey, fetchImpl) {
    var base = String(supabaseUrl || "").replace(/\/+$/, "");
    var anon = String(supabaseKey || "");
    var table = base + "/rest/v1/reviews";
    var send = fetchImpl || (typeof fetch === "function"
      ? function (url, init) { return fetch(url, init); }
      : null);

    function headers(extra) {
      var out = { apikey: anon, Authorization: "Bearer " + anon, Accept: "application/json" };
      if (extra) Object.keys(extra).forEach(function (key) { out[key] = extra[key]; });
      return out;
    }

    // 실패(네트워크·권한·문법)는 모두 null로 돌려 화면이 멈추지 않게 한다.
    function call(query, init) {
      if (!send || !base || !anon) return Promise.resolve(null);
      var options = { cache: "no-store", headers: headers(init && init.headers) };
      if (init) {
        Object.keys(init).forEach(function (key) {
          if (key !== "headers") options[key] = init[key];
        });
      }
      var request;
      try {
        request = send(table + String(query || ""), options);
      } catch (err) {
        return Promise.resolve(null);
      }
      return Promise.resolve(request)
        .then(function (res) {
          if (!res || !res.ok) return null;
          var total = null;
          try {
            // Prefer: count=exact 를 보내면 Content-Range: 0-24/137 로 전체 개수를 준다.
            var range = res.headers && typeof res.headers.get === "function"
              ? String(res.headers.get("content-range") || "")
              : "";
            var slash = range.lastIndexOf("/");
            if (slash >= 0) {
              var n = Number(range.slice(slash + 1));
              if (isFinite(n)) total = n;
            }
          } catch (err) { total = null; }
          return Promise.resolve(res.json()).then(function (data) {
            return { data: data, total: total };
          });
        })
        .catch(function () { return null; });
    }

    function rowOf(raw) {
      if (!raw || typeof raw !== "object") return null;
      var nickname = cleanLine(raw.nickname, NICK_MAX);
      return {
        id: raw.id,
        place_id: String(raw.place_id || ""),
        nickname: nickname || "익명",
        months: raw.months === undefined ? null : raw.months,
        rating: normalizeRating(raw.rating),
        text: String(raw.text == null ? "" : raw.text),
        created_at: raw.created_at || ""
      };
    }

    return {
      mode: "supabase",
      summary: function () {
        // PostgREST 집계 함수(select=rating.avg())는 프로젝트 설정에 따라 달라서,
        // 별점 칸만 받아 브라우저에서 센다. 한도(STAT_LIMIT)를 넘는 규모가 되면
        // DB 뷰나 RPC로 옮기면 된다.
        return call("?select=place_id,rating&limit=" + STAT_LIMIT).then(function (res) {
          if (!res || !Array.isArray(res.data)) return null;
          return summarizeReviews(res.data);
        });
      },
      list: function (placeId) {
        var id = String(placeId || "");
        if (!PLACE_ID_RE.test(id)) return Promise.resolve(null);
        return call(
          "?place_id=eq." + encodeURIComponent(id)
            + "&select=id,place_id,nickname,months,rating,text,created_at"
            + "&order=created_at.desc&limit=" + LIST_LIMIT,
          { headers: { Prefer: "count=exact" } }
        ).then(function (res) {
          if (!res || !Array.isArray(res.data)) return null;
          var items = [];
          res.data.forEach(function (raw) {
            var row = rowOf(raw);
            if (row && row.place_id) items.push(row);
          });
          return { count: res.total === null ? items.length : res.total, items: items };
        });
      },
      add: function (payload) {
        var row = reviewRow(payload);
        if (!row) return Promise.resolve(null);
        return call("", {
          method: "POST",
          headers: { "Content-Type": "application/json", Prefer: "return=representation" },
          body: JSON.stringify(row)
        }).then(function (res) {
          if (!res) return null;
          var rows = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
          var item = rowOf(rows[0]);
          return item ? { item: item, count: null } : null;
        });
      }
    };
  }

  // 우선순위: Supabase → Flask API_BASE → 이 기기 localStorage.
  function createReviews(opts) {
    var options = opts || {};
    var supabaseUrl = String(options.supabaseUrl || "").replace(/\/+$/, "");
    var supabaseKey = String(options.supabaseKey || "");
    if (supabaseUrl && supabaseKey) return supabaseReviews(supabaseUrl, supabaseKey, options.fetch);

    var apiBase = String(options.apiBase || "").replace(/\/+$/, "");
    if (apiBase) return apiReviews(apiBase);

    return localReviews(options.storage || (typeof localStorage !== "undefined" ? localStorage : null));
  }

  var api = {
    REVIEW_KEY: REVIEW_KEY,
    REVIEW_MAX: REVIEW_MAX,
    NICK_MAX: NICK_MAX,
    RATING_MIN: RATING_MIN,
    RATING_MAX: RATING_MAX,
    RATING_DEFAULT: RATING_DEFAULT,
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
    normalizeRating: normalizeRating,
    starString: starString,
    summarizeReviews: summarizeReviews,
    normalizeStats: normalizeStats,
    averageRating: averageRating,
    formatAverage: formatAverage,
    reviewRow: reviewRow,
    createReviews: createReviews
  };

  global.KidsCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : this);
