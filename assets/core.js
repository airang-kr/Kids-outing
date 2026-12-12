/* 아이랑폴짝 — 공통 로직 (DOM을 모르는 순수 함수 모음)
 *
 * 브라우저에서는 <script src="assets/core.js">로 먼저 읽고,
 * 테스트(tests/verify.py)는 같은 파일을 quickjs에서 그대로 실행한다.
 * 여기 있는 것은 화면과 무관한 계산만: 장소 중복 제거, 지도 길찾기 주소,
 * 공식 안내 주소 뽑기, 예매 오픈 캘린더(.ics) 파일 만들기, 한 줄 후기·별점 저장소.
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

  /* ───────── 예매 오픈 캘린더(.ics) ───────── */
  // 아이폰·갤럭시 기본 캘린더에 "예매 오픈 10분 전" 알림을 넣어 주는 파일을 만든다.
  // 따로 앱을 설치하거나 권한을 줄 필요가 없고, 파일을 한 번 열면 캘린더가 기억한다.
  // RFC 5545: 줄은 CRLF, TEXT 값의 \\ ; , 와 줄바꿈은 이스케이프, 시각은 UTC(Z).
  var ICS_PRODID = "-//Airang//KidsOuting//KO";
  var ICS_UID_HOST = "kids-outing.airang.kr";
  var ICS_KST = 9 * 60; // 한국은 서머타임이 없어 항상 +09:00
  var ICS_MINUTES = 30 * 60 * 1000;
  var ICS_WEEKDAY = "일월화수목금토";
  var ICS_BYDAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

  function icsPad(value) {
    var n = Number(value);
    return (n < 10 ? "0" : "") + n;
  }

  // TEXT 값 이스케이프. 역슬래시를 가장 먼저 바꿔야 두 번 바뀌지 않는다.
  function icsEscape(value) {
    return String(value == null ? "" : value)
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r\n|\r|\n/g, "\\n");
  }

  // "2026-12-12T10:00:00+09:00" · "2026-12-14" → UTC 밀리초. 시간이 없으면 그날 0시(한국).
  // RFC 5545는 한 줄을 75바이트(UTF-8)까지만 두고, 넘으면 CRLF + 공백으로 접으라고 한다.
  // 펼 때는 "CRLF + 공백"을 지우면 되니 내용은 그대로다. 한국어는 글자당 3바이트라 자주 접힌다.
  function icsFold(line) {
    var text = String(line == null ? "" : line);
    var out = "";
    var used = 0;
    var at = 0;
    while (at < text.length) {
      var code = text.codePointAt(at);
      var ch = String.fromCodePoint(code);
      var size = code < 0x80 ? 1 : (code < 0x800 ? 2 : (code < 0x10000 ? 3 : 4));
      if (used + size > 73) {
        out += "\r\n ";
        used = 1; // 이어지는 줄 맨 앞 공백도 1바이트로 센다
      }
      out += ch;
      used += size;
      at += ch.length;
    }
    return out;
  }

  function icsParseDate(value) {
    var text = String(value == null ? "" : value).trim();
    if (!text) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(text);
    if (!m) return null;
    var hour = m[4] === undefined ? 0 : Number(m[4]);
    var minute = m[5] === undefined ? 0 : Number(m[5]);
    var second = m[6] === undefined ? 0 : Number(m[6]);
    var offset = ICS_KST;
    if (m[7]) {
      if (m[7] === "Z") {
        offset = 0;
      } else {
        var digits = m[7].replace(":", "").slice(1);
        offset = (m[7].charAt(0) === "-" ? -1 : 1) * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)));
      }
    }
    var ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour, minute, second) - offset * 60000;
    return isFinite(ms) ? ms : null;
  }

  function icsUtc(ms) {
    var d = new Date(Number(ms));
    return String(d.getUTCFullYear()) + icsPad(d.getUTCMonth() + 1) + icsPad(d.getUTCDate())
      + "T" + icsPad(d.getUTCHours()) + icsPad(d.getUTCMinutes()) + icsPad(d.getUTCSeconds()) + "Z";
  }

  // UTC 밀리초 → 한국 시계 기준 연·월·일·요일·시·분
  function icsKst(ms) {
    var d = new Date(Number(ms) + ICS_KST * 60000);
    return {
      y: d.getUTCFullYear(),
      m: d.getUTCMonth(),
      d: d.getUTCDate(),
      day: d.getUTCDay(),
      h: d.getUTCHours(),
      mi: d.getUTCMinutes()
    };
  }

  // "10:00" → { h: 10, mi: 0 }. 비어 있으면 오전 10시.
  function icsTimeOfDay(value) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(value == null ? "" : value).trim());
    if (!m) return { h: 10, mi: 0 };
    var h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) return { h: 10, mi: 0 };
    return { h: h, mi: mi };
  }

  function icsWhenText(ms) {
    var p = icsKst(ms);
    return (p.m + 1) + "/" + p.d + "(" + ICS_WEEKDAY.charAt(p.day) + ") " + icsPad(p.h) + ":" + icsPad(p.mi);
  }

  function icsDayList(value) {
    var list = [];
    String(Array.isArray(value) ? value.join(",") : (value == null ? "" : value))
      .toUpperCase().split(",").forEach(function (raw) {
        var code = raw.replace(/[^A-Z]/g, "");
        if (code.length >= 2 && Object.prototype.hasOwnProperty.call(ICS_BYDAY, code.slice(0, 2))) list.push(code.slice(0, 2));
      });
    return list;
  }

  // 매주 반복에서 "가장 가까운 다음 화·수 10:00(한국)"을 찾는다. now와 같은 시각이면 다음 주.
  function icsNextWeekly(nowMs, time, byday) {
    var days = icsDayList(byday);
    if (!days.length) return null;
    var wanted = days.map(function (code) { return ICS_BYDAY[code]; });
    for (var step = 0; step <= 7; step += 1) {
      var p = icsKst(nowMs + step * 86400000);
      if (wanted.indexOf(p.day) < 0) continue;
      var at = Date.UTC(p.y, p.m, p.d, time.h, time.mi, 0) - ICS_KST * 60000;
      if (at > nowMs) return at;
    }
    return null;
  }

  // 항목의 bookingOpen → { start, rrule } (없으면 null)
  function bookingOpenSchedule(item, nowMs) {
    var open = item && item.bookingOpen;
    if (!open) return null;
    var now = isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    var repeat = open.repeat || null;
    var start = icsParseDate(open.openStart || open.at);

    if (repeat && String(repeat.freq || "").toUpperCase() === "WEEKLY") {
      var time = icsTimeOfDay(repeat.time);
      var until = repeat.until ? icsParseDate(repeat.until) : null;
      if (start === null || start <= now) start = icsNextWeekly(now, time, repeat.byday);
      if (start === null) return null;
      if (until !== null && start > until) return null;
      var rule = "FREQ=WEEKLY";
      var days = icsDayList(repeat.byday);
      if (days.length) rule += ";BYDAY=" + days.join(",");
      if (until !== null) rule += ";UNTIL=" + icsUtc(until);
      return { start: start, rrule: rule };
    }

    if (start === null) return null;
    return { start: start, rrule: "" };
  }

  function bookingIcsUid(item) {
    var id = String((item && item.id) || "booking-open").replace(/[^A-Za-z0-9_-]+/g, "-");
    return id + "-booking-open@" + ICS_UID_HOST;
  }

  function bookingIcsFileName(item) {
    var id = String((item && item.id) || "booking-open").replace(/[^A-Za-z0-9_-]+/g, "-");
    return id + "-booking-open.ics";
  }

  function bookingIcsDescription(item, schedule) {
    var open = item.bookingOpen || {};
    var lines = [];
    lines.push("예매 오픈: " + (String(open.label || "").trim() || icsWhenText(schedule.start)));
    if (open.timeGuessed) {
      lines.push("오픈다는 날짜만 공지돼 있어 오전 10시로 맞춰 뒀어요. 실제 시각은 공식 안내를 확인해 주세요.");
    }
    if (String(open.note || "").trim()) lines.push(String(open.note).trim());
    var official = officialUrl(item);
    if (official) lines.push("공식 안내: " + official);
    if (schedule.rrule) lines.push("매주 반복되는 일정이에요. 필요 없으면 캘린더에서 반복을 끄면 돼요.");
    lines.push("아이랑폴짝 · 10분 전에 알려 드려요.");
    return lines.join("\n");
  }

  // 예매 오픈 알림용 .ics 본문. 캘린더 일정이 없는 항목이면 빈 문자열.
  function buildBookingIcs(item, nowMs) {
    if (!item || !item.bookingOpen) return "";
    var schedule = bookingOpenSchedule(item, nowMs);
    if (!schedule) return "";
    var now = isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    var title = String(item.title || "아이랑 나들이").trim();
    var where = String(item.regionLabel || "").trim();

    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:" + ICS_PRODID,
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:" + bookingIcsUid(item),
      "DTSTAMP:" + icsUtc(now),
      "DTSTART:" + icsUtc(schedule.start),
      "DTEND:" + icsUtc(schedule.start + ICS_MINUTES),
      "SUMMARY:" + icsEscape("[아이랑폴짝] " + title + " 예매 오픈"),
      "DESCRIPTION:" + icsEscape(bookingIcsDescription(item, schedule)),
      where ? "LOCATION:" + icsEscape(where) : null,
      schedule.rrule ? "RRULE:" + schedule.rrule : null,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-PT10M",
      "DESCRIPTION:10분 뒤 예매 오픈!",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR"
    ];

    return lines.filter(function (line) { return line !== null; }).map(icsFold).join("\r\n") + "\r\n";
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

  /* ───────── 나들이 장소 추천(제보) ───────── */
  // 손님이 보낸 추천은 화면에 바로 뜨지 않고 Supabase의 place_suggestions(제보함)에만 쌓인다.
  // anon 키에는 insert만 주고 select는 주지 않았으므로, 등록 응답(행)을 받지 않는다.
  // 그래서 등록은 반드시 Prefer: return=minimal — return=representation이면 401이 난다.
  // 보낸 값은 화면에 다시 그리지 않는다(다른 사람이 쓴 글이라 innerHTML 금지).
  var SUGGEST_NAME = { min: 2, max: 40 };
  var SUGGEST_REGION = { min: 2, max: 30 };
  var SUGGEST_REASON = { min: 5, max: 120 };
  var SUGGEST_URL_MAX = 200;
  var SUGGEST_LINK_RE = /https?:\/\//i;
  var SUGGEST_HTTPS_RE = /^https:\/\//i;
  // 💬 불편·오류 제보는 같은 제보함(place_suggestions)을 그대로 쓴다(표를 하나 더 만들지 않는다).
  // 오너가 목록에서 바로 알아보도록 place_name 앞에 표시를 붙이고, 표의 칸 길이(40자)에 맞춘다.
  // 화면 입력칸은 35자까지 받고, 붙인 결과가 40자를 넘으면 뒤를 잘라 낸다.
  var SUGGEST_FEEDBACK_PREFIX = "[불편제보] ";
  var SUGGEST_FEEDBACK_NAME = { min: 2, max: 35 };
  var SUGGEST_PLACE_NAME_MAX = 40; // supabase/schema.sql 의 place_name check 와 같은 값

  function suggestionKind(payload) {
    var body = payload || {};
    return String(body.kind || "").toLowerCase() === "feedback" ? "feedback" : "place";
  }

  // 화면·장소 이름 → DB에 넣을 place_name. 접두사를 붙이고 40자에 맞춘다.
  function feedbackPlaceName(name) {
    var text = suggestText(name);
    var room = SUGGEST_PLACE_NAME_MAX - SUGGEST_FEEDBACK_PREFIX.length;
    if (text.length > room) {
      text = text.slice(0, room);
      // 이모지 등 두 칸짜리 글자가 잘려 반쪽만 남지 않게 한다.
      if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
    }
    return text ? SUGGEST_FEEDBACK_PREFIX + text : text;
  }

  // 입력값을 한 줄로 정리한다. 자르지 않는다 — 길이 검사가 정확해야 하기 때문.
  function suggestText(value) {
    return String(value == null ? "" : value)
      .replace(/[\x00-\x1f\x7f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function suggestionHasLink(value) {
    return SUGGEST_LINK_RE.test(String(value == null ? "" : value));
  }

  // 화면과 DB(supabase/schema.sql)가 같은 기준으로 검사한다.
  // 실패하면 어느 칸인지(field)와 이유(code)를 돌려주어 그 자리에 안내할 수 있게 한다.
  // kind: "place"(장소 추천, 기본) / "feedback"(불편·오류 제보 — 같은 표에 접두사를 붙여 넣는다)
  function suggestionCheck(payload) {
    var body = payload || {};
    var kind = suggestionKind(body);
    var feedback = kind === "feedback";
    var name = suggestText(body.place_name !== undefined ? body.place_name : body.placeName);
    var region = suggestText(body.region);
    var reason = suggestText(body.reason);
    var url = suggestText(body.official_url !== undefined ? body.official_url : body.officialUrl);
    var nameLimit = feedback ? SUGGEST_FEEDBACK_NAME : SUGGEST_NAME;

    function bad(field, code, message) {
      return { ok: false, kind: kind, field: field, code: code, message: message };
    }

    if (!name) {
      return bad("place_name", "required", feedback
        ? "어느 화면이나 장소가 불편했는지 적어 주세요."
        : "장소·축제 이름을 적어 주세요.");
    }
    if (name.length < nameLimit.min) return bad("place_name", "too_short", "2자 이상 적어 주세요.");
    if (name.length > nameLimit.max) return bad("place_name", "too_long", nameLimit.max + "자까지 적을 수 있어요.");

    if (!region) {
      return bad("region", "required", feedback
        ? "사용 기기나 지역을 적어 주세요. 예) 아이폰 / 광주 서구"
        : "지역을 적어 주세요. 예) 광주 서구");
    }
    if (region.length < SUGGEST_REGION.min) return bad("region", "too_short", "지역은 2자 이상 적어 주세요.");
    if (region.length > SUGGEST_REGION.max) return bad("region", "too_long", "지역은 30자까지 적을 수 있어요.");

    if (!reason) {
      return bad("reason", "required", feedback
        ? "불편하거나 고쳤으면 하는 점을 적어 주세요."
        : "추천 이유를 적어 주세요.");
    }
    if (reason.length < SUGGEST_REASON.min) return bad("reason", "too_short", "5자 이상 적어 주세요.");
    if (reason.length > SUGGEST_REASON.max) return bad("reason", "too_long", "120자까지 적을 수 있어요.");
    if (suggestionHasLink(reason)) {
      return bad("reason", "link", feedback
        ? "링크(주소)는 넣을 수 없어요. 광고·홍보성 제보는 받지 않고 있어요."
        : "추천 이유에는 링크(주소)를 넣을 수 없어요. 광고·홍보성 제보는 받지 않고 있어요.");
    }

    if (feedback) {
      // 불편 제보는 공식 홈페이지 칸을 쓰지 않는다(같은 표의 칸이라 null로 보낸다).
      return {
        ok: true,
        kind: kind,
        row: { place_name: feedbackPlaceName(name), region: region, reason: reason, official_url: null }
      };
    }

    if (url) {
      if (url.length > SUGGEST_URL_MAX) return bad("official_url", "too_long", "링크는 200자까지 넣을 수 있어요.");
      if (!SUGGEST_HTTPS_RE.test(url)) return bad("official_url", "url_scheme", "공식 홈페이지 링크는 https://로 시작해야 해요.");
    }

    return {
      ok: true,
      kind: kind,
      row: { place_name: name, region: region, reason: reason, official_url: url || null }
    };
  }

  function suggestionRow(payload) {
    var checked = suggestionCheck(payload);
    return checked.ok ? checked.row : null;
  }

  // submit(payload) → Promise<{ ok: true } | { ok: false, reason, field?, code?, status? }>
  //   reason: invalid(값) · cooldown은 화면 몫 · unconfigured(설정 없음) · rejected(서버가 거부) · offline(연결 실패)
  function createSuggestions(opts) {
    var options = opts || {};
    var base = String(options.supabaseUrl || "").replace(/\/+$/, "");
    var anon = String(options.supabaseKey || "");
    var table = base + "/rest/v1/place_suggestions";
    var send = options.fetch || (typeof fetch === "function"
      ? function (url, init) { return fetch(url, init); }
      : null);

    function submit(payload) {
      var checked = suggestionCheck(payload);
      if (!checked.ok) {
        return Promise.resolve({
          ok: false, reason: "invalid", field: checked.field, code: checked.code, message: checked.message
        });
      }
      if (!send || !base || !anon) return Promise.resolve({ ok: false, reason: "unconfigured" });

      var request;
      try {
        request = send(table, {
          method: "POST",
          cache: "no-store",
          headers: {
            apikey: anon,
            Authorization: "Bearer " + anon,
            "Content-Type": "application/json",
            Accept: "application/json",
            // select 권한이 없는 표다. new 행을 돌려 달라고 하면 401이 난다.
            Prefer: "return=minimal"
          },
          body: JSON.stringify(checked.row)
        });
      } catch (err) {
        return Promise.resolve({ ok: false, reason: "offline" });
      }

      return Promise.resolve(request)
        .then(function (res) {
          if (!res) return { ok: false, reason: "offline" };
          if (res.ok) return { ok: true };
          var status = Number(res.status) || 0;
          // 값이 규칙에 안 맞거나(400) 권한이 막힌 경우(401·403)는 다시 보내도 같다.
          if (status === 400 || status === 401 || status === 403 || status === 409 || status === 422) {
            return { ok: false, reason: "rejected", status: status };
          }
          return { ok: false, reason: "offline", status: status };
        })
        .catch(function () { return { ok: false, reason: "offline" }; });
    }

    return {
      mode: base && anon ? "supabase" : "off",
      validate: suggestionCheck,
      submit: submit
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

  /* ───────── 🎲 이번 주말 딱 한 곳 뽑기 ───────── */
  // '지금 갈 수 있는 곳' = 진행 중 축제(live) + 상시 나들이(regular).
  // 개막 전(soon)은 이번 주말에 갈 수 없으니 후보에서 뺀다.
  var PICK_MODES = ["all", "indoor", "outdoor", "free"];

  function pickMode(value) {
    var mode = String(value == null ? "" : value).toLowerCase();
    return PICK_MODES.indexOf(mode) > -1 ? mode : "all";
  }

  function pickableNow(item) {
    if (!item || !item.id) return false;
    if (item.kind === "regular") return true; // always — 상시 운영
    return item.status === "live"; // ongoing — 지금 진행 중
  }

  function pickIsFree(item) {
    return /무료/.test(String(item && item.fee ? item.fee : ""));
  }

  // 칩 조건으로 좁힌 후보. 그 조건에 맞는 곳이 하나도 없으면
  // (예: 무료 & 진행 중이 0곳) '지금 갈 수 있는 곳' 전체로 되돌려 뽑기가 비지 않게 한다.
  function pickPool(items, mode) {
    var list = Array.isArray(items) ? items.filter(pickableNow) : [];
    var picked = pickMode(mode);
    if (picked === "indoor") list = list.filter(function (x) { return x.env === "indoor"; });
    else if (picked === "outdoor") list = list.filter(function (x) { return x.env === "outdoor"; });
    else if (picked === "free") list = list.filter(pickIsFree);
    if (!list.length && picked !== "all") return (Array.isArray(items) ? items : []).filter(pickableNow);
    return list;
  }

  function pickDistanceKm(lat1, lng1, lat2, lng2) {
    var R = 6371;
    var rad = function (deg) { return (Number(deg) * Math.PI) / 180; };
    var dLat = rad(lat2 - lat1);
    var dLng = rad(lng2 - lng1);
    var a = Math.pow(Math.sin(dLat / 2), 2)
      + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.pow(Math.sin(dLng / 2), 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // 가까울수록 자주 뽑히게 하는 무게(0km 4.0 → 15km 2.5 → 100km 1.39).
  // 출발지를 모르면 모두 같은 무게라서 전국에서 고르게 뽑힌다.
  function pickWeight(item, origin) {
    if (!item) return 0;
    var weight = 1;
    if (origin && hasCoord(origin) && hasCoord(item)) {
      var km = pickDistanceKm(origin.lat, origin.lng, item.lat, item.lng);
      weight += 3 / (1 + km / 15);
    }
    if (item.status === "live") weight *= 1.1; // 진행 중을 살짝 더 자주
    return weight;
  }

  // 무게 비례로 하나 뽑는다. rand를 넘기면 테스트에서 결과를 고정할 수 있다.
  function weightedPick(items, weightOf, rand) {
    var list = Array.isArray(items) ? items.filter(function (x) { return !!x; }) : [];
    if (!list.length) return null;
    var weights = list.map(function (item) {
      var w = Number(weightOf ? weightOf(item) : 1);
      return isFinite(w) && w > 0 ? w : 0;
    });
    var total = weights.reduce(function (sum, w) { return sum + w; }, 0);
    if (!(total > 0)) return list[0];
    var r = typeof rand === "function" ? Number(rand()) : Math.random();
    if (!isFinite(r)) r = 0;
    r = Math.min(Math.max(r, 0), 0.999999999);
    var at = r * total;
    for (var i = 0; i < list.length; i += 1) {
      at -= weights[i];
      if (at < 0) return list[i];
    }
    return list[list.length - 1];
  }

  // 뽑기 한 번. exclude(지금 보고 있는 곳)가 있으면 그곳은 빼고 뽑아 '다른 곳 뽑기'가 늘 바뀐다.
  function pickOne(items, opts) {
    var options = opts || {};
    var pool = pickPool(items, options.mode);
    var exclude = String(options.exclude == null ? "" : options.exclude);
    var narrowed = exclude ? pool.filter(function (x) { return x.id !== exclude; }) : pool;
    if (!narrowed.length) narrowed = pool;
    var origin = options.origin || null;
    return weightedPick(narrowed, function (item) { return pickWeight(item, origin); }, options.rand);
  }

  // ?pick=장소ID 읽기(URLSearchParams가 없는 환경도 있다). 없으면 빈 문자열.
  function pickIdFromSearch(search) {
    var raw = String(search == null ? "" : search).replace(/^\?/, "");
    if (!raw) return "";
    var found = "";
    raw.split("&").forEach(function (pair) {
      if (!pair) return;
      var eq = pair.indexOf("=");
      var key = eq < 0 ? pair : pair.slice(0, eq);
      var value = eq < 0 ? "" : pair.slice(eq + 1);
      var decode = function (text) {
        try { return decodeURIComponent(text.replace(/\+/g, " ")); } catch (err) { return text; }
      };
      if (decode(key) === "pick") found = decode(value);
    });
    return found.trim();
  }

  // 공유 링크: https://airang-kr.github.io/Kids-outing/p/장소ID/ (로그인 없이 열린다).
  // 장소마다 정적 페이지가 있어 카톡·SNS 미리보기에 그 장소 사진과 제목이 뜨고,
  // 사람이 열면 그 페이지가 곧바로 메인 앱의 ?pick= 한 장 뷰로 넘긴다(tools/build_seo.py).
  function pickUrl(baseUrl, id) {
    var base = String(baseUrl == null ? "" : baseUrl).split("#")[0].split("?")[0];
    if (!/^https?:\/\//i.test(base)) base = "https://airang-kr.github.io/Kids-outing/";
    if (base.charAt(base.length - 1) !== "/") base += "/";
    var placeId = String(id == null ? "" : id).trim();
    if (!placeId) return base;
    return base + "p/" + encodeURIComponent(placeId) + "/";
  }

  function pickShareTitle(item) {
    var title = String(item && item.title ? item.title : "").trim();
    return title ? "이번 주말엔 " + title + " 어때요?" : "이번 주말 아이랑 딱 한 곳";
  }

  // 공유 문구: 받은 사람이 링크를 열기 전에 무엇인지 알 수 있게.
  function pickShareText(item) {
    if (!item) return "";
    var title = String(item.title || "").trim();
    var where = String(item.regionLabel || "").trim();
    var line = where ? title + " (" + where + ")" : title;
    return "이번 주말 여기 어때요? " + line;
  }

  // 카드에 한 줄로 보여 줄 핵심 매력 — 실제 메모(kidTips)를 먼저 쓰고, 없으면 기간·예약 안내.
  function pickWhy(item) {
    if (!item) return "";
    var tips = Array.isArray(item.kidTips) ? item.kidTips : [];
    for (var i = 0; i < tips.length; i += 1) {
      var text = String(tips[i] == null ? "" : tips[i]).trim();
      if (text.length < 12) continue;
      if (/^(문의|전화|위치|주소|오시는)[^:：\n]{0,8}[:：]/.test(text)) continue;
      if (/^[\d\-\s]+$/.test(text)) continue;
      // TourAPI 연계 안내문 같은 껍데기 문장은 '매력'이 아니다(그럴 땐 기간이 더 쓸모 있다).
      if (/TourAPI|한국관광공사|실시간 연계|공식 안내에서 확인|네이버 지도·공식/.test(text)) continue;
      return text;
    }
    return String(item.period || item.booking || "").trim();
  }

  /* ───────── 퀵 테마 · 나이 · 마감/휴관 · 근처 추천 ───────── */
  // 홈 퀵 타일과 같은 키. 화면(index.html)과 테스트가 같은 목록을 쓴다.
  var THEMES = ["indoor", "zoo", "museum", "free"];

  var ZOO_RE = /동물원|아쿠아|수족관|아쿠아리움|해양수산|해양박물관|수달|펭귄|상어|돌고래|물개|바다거북|동물농장|목장/;
  var MUSEUM_RE = /박물관|과학관|미술관|전시관|기념관|전시|과학/;

  // 입장이 무료인 곳만. "입장료 유료(36개월 미만 무료)" 같은 문장은 무료가 아니다.
  function isFreeEntry(item) {
    if (!item) return false;
    var fee = String(item.fee == null ? "" : item.fee).replace(/\([^)]*\)/g, " ");
    if (/유료|할인|예매/.test(fee)) return false;
    if (/^\s*무료/.test(fee)) return true;
    return /입장\s*무료|관람\s*무료|전\s*연령\s*무료/.test(fee);
  }

  function themeMatch(item, key) {
    var theme = String(key == null ? "" : key).toLowerCase();
    if (!item || THEMES.indexOf(theme) < 0) return theme === "all" || !theme;
    if (theme === "indoor") return item.env === "indoor";
    if (theme === "free") return isFreeEntry(item);
    var title = String(item.title || "");
    if (theme === "zoo") return ZOO_RE.test(title);
    if (theme === "museum") return MUSEUM_RE.test(title);
    return false;
  }

  // 아이 나이: baby 0~2세 / toddler 3~5세 / kid 6세+. ages에 없으면 걸러지지 않게 둔다.
  var AGES = ["baby", "toddler", "kid"];

  function ageMatch(item, age) {
    var key = String(age == null ? "" : age).toLowerCase();
    if (!key || key === "all" || AGES.indexOf(key) < 0) return true;
    var ages = item && Array.isArray(item.ages) ? item.ages : null;
    if (!ages || !ages.length) return true;
    return ages.indexOf(key) >= 0;
  }

  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  // 기간 문자열에서 마지막 날짜를 읽어 오늘까지 남은 일수를 센다(지난 날짜면 음수). 못 읽으면 null.
  // "2026.12.19(토) ~ 2027.8.31 · 09:30~18:00" / "12.19~1.4" / "2026.12.24~2027.1.31" 모두 읽는다.
  // 기간 문자열에 나오는 날짜를 모두 모아 가장 늦은 날(마지막 날)을 고른다.
  // "2026.12.11~13", "2026.12.5~12.26", "12.18~20 · 12.24~1.3"처럼 줄임표기가 섞여도 읽는다.
  function endDate(item, today) {
    var text = String(item && item.period ? item.period : "");
    if (!text) return null;
    var now = today instanceof Date ? today : new Date();
    var tokens = [], m;
    var fullRe = /(20\d{2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/g;
    while ((m = fullRe.exec(text)) !== null) {
      tokens.push({ at: m.index, to: fullRe.lastIndex, year: +m[1], month: +m[2], day: +m[3] });
    }
    var taken = function (at) {
      for (var i = 0; i < tokens.length; i += 1) {
        if (at >= tokens[i].at && at < tokens[i].to) return true;
      }
      return false;
    };
    var mdRe = /(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/g;
    while ((m = mdRe.exec(text)) !== null) {
      if (taken(m.index)) continue;
      tokens.push({ at: m.index, to: mdRe.lastIndex, month: +m[1], day: +m[2] });
    }
    // "2026.12.11~13"처럼 일만 적힌 마지막 날
    var bareRe = /[~\-–]\s*(\d{1,2})(?![\d.:])/g;
    while ((m = bareRe.exec(text)) !== null) {
      if (taken(m.index)) continue;
      var prev = null;
      for (var i = 0; i < tokens.length; i += 1) if (tokens[i].at < m.index) prev = tokens[i];
      if (prev) tokens.push({ at: m.index, to: bareRe.lastIndex, month: prev.month, day: +m[1] });
    }
    if (!tokens.length) return null;
    tokens.sort(function (a, b) { return a.at - b.at; });
    var year = now.getFullYear();
    var best = null;
    for (var i = 0; i < tokens.length; i += 1) {
      var t = tokens[i];
      if (t.year) {
        year = t.year;
      } else if (t.month < now.getMonth() + 1 - 6) {
        // 연도가 없는 날짜는 오늘과 가장 가까운 해로(12월의 '1.4'는 내년).
        year += 1;
      }
      if (t.month < 1 || t.month > 12 || t.day < 1) continue;
      if (t.day > daysInMonth(year, t.month)) continue;
      var d = new Date(year, t.month - 1, t.day);
      if (!best || d.getTime() > best.getTime()) best = d;
    }
    if (!best) return null;
    return { year: best.getFullYear(), month: best.getMonth() + 1, day: best.getDate() };
  }

  function endInDays(item, today) {
    var now = today instanceof Date ? today : new Date();
    var end = endDate(item, now);
    if (!end) return null;
    var target = new Date(end.year, end.month - 1, end.day);
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target.getTime() - start.getTime()) / 86400000);
  }

  // 기간에 적힌 휴관 요일이 오늘과 같으면 true. "매주 월요일 휴관", "(월 휴관)", "월·화 휴무".
  // 날짜 숫자에 붙은 '일'(1일)은 요일로 세지 않는다.
  function closedToday(item, today) {
    var text = String(item && item.period ? item.period : "");
    if (!/휴관|휴무/.test(text)) return false;
    var now = today instanceof Date ? today : new Date();
    var names = ["일", "월", "화", "수", "목", "금", "토"];
    var todayName = names[now.getDay()];
    // 새해 첫날 휴관은 요일이 아니라 날짜로 적혀 있다(예: "1월 1일·설·추석 당일 휴관").
    if (now.getMonth() === 0 && now.getDate() === 1 && /1\s*월\s*1\s*일/.test(text)) return true;
    var re = /[일월화수목금토]\s*(?:요일)?(?:\s*[·,/]\s*[일월화수목금토]\s*(?:요일)?)*\s*(?:휴관|휴무)/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      var span = m[0];
      var cut = span.search(/휴관|휴무/);
      var at = span.indexOf(todayName);
      while (at >= 0 && at < cut) {
        if (!/[0-9]/.test(text.charAt(m.index + at - 1))) return true;
        at = span.indexOf(todayName, at + 1);
      }
    }
    return false;
  }

  // 같은 권역에서 가까운 순으로 limit곳. 자기 자신은 뺀다.
  function nearbyItems(items, item, limit) {
    var list = Array.isArray(items) ? items.filter(function (x) { return x && item && x.id !== item.id; }) : [];
    var region = item && item.region ? item.region : "";
    if (region) list = list.filter(function (x) { return x.region === region; });
    var max = Math.max(0, Number(limit) || 3);
    if (hasCoord(item)) {
      list = list.slice().sort(function (a, b) {
        var da = hasCoord(a) ? pickDistanceKm(item.lat, item.lng, a.lat, a.lng) : Infinity;
        var db = hasCoord(b) ? pickDistanceKm(item.lat, item.lng, b.lat, b.lng) : Infinity;
        return da - db;
      });
    }
    return list.slice(0, max);
  }

  var api = {
    REVIEW_KEY: REVIEW_KEY,
    THEMES: THEMES,
    AGES: AGES,
    themeMatch: themeMatch,
    ageMatch: ageMatch,
    isFreeEntry: isFreeEntry,
    endDate: endDate,
    endInDays: endInDays,
    closedToday: closedToday,
    nearbyItems: nearbyItems,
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
    buildBookingIcs: buildBookingIcs,
    bookingOpenSchedule: bookingOpenSchedule,
    bookingIcsFileName: bookingIcsFileName,
    icsEscape: icsEscape,
    cleanLine: cleanLine,
    normalizeRating: normalizeRating,
    starString: starString,
    summarizeReviews: summarizeReviews,
    normalizeStats: normalizeStats,
    averageRating: averageRating,
    formatAverage: formatAverage,
    reviewRow: reviewRow,
    createReviews: createReviews,
    SUGGEST_NAME_MIN: SUGGEST_NAME.min,
    SUGGEST_NAME_MAX: SUGGEST_NAME.max,
    SUGGEST_REGION_MIN: SUGGEST_REGION.min,
    SUGGEST_REGION_MAX: SUGGEST_REGION.max,
    SUGGEST_REASON_MIN: SUGGEST_REASON.min,
    SUGGEST_REASON_MAX: SUGGEST_REASON.max,
    SUGGEST_URL_MAX: SUGGEST_URL_MAX,
    SUGGEST_FEEDBACK_PREFIX: SUGGEST_FEEDBACK_PREFIX,
    SUGGEST_FEEDBACK_NAME_MIN: SUGGEST_FEEDBACK_NAME.min,
    SUGGEST_FEEDBACK_NAME_MAX: SUGGEST_FEEDBACK_NAME.max,
    SUGGEST_PLACE_NAME_MAX: SUGGEST_PLACE_NAME_MAX,
    suggestionKind: suggestionKind,
    feedbackPlaceName: feedbackPlaceName,
    suggestionHasLink: suggestionHasLink,
    suggestionCheck: suggestionCheck,
    suggestionRow: suggestionRow,
    createSuggestions: createSuggestions,
    PICK_MODES: PICK_MODES,
    pickMode: pickMode,
    pickableNow: pickableNow,
    pickPool: pickPool,
    pickWeight: pickWeight,
    weightedPick: weightedPick,
    pickOne: pickOne,
    pickIdFromSearch: pickIdFromSearch,
    pickUrl: pickUrl,
    pickShareTitle: pickShareTitle,
    pickShareText: pickShareText,
    pickWhy: pickWhy
  };

  global.KidsCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : this);
