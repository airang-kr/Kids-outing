/* 아이랑폴짝 — 공통 로직 (DOM을 모르는 순수 함수 모음)
 *
 * 브라우저에서는 <script src="assets/core.js">로 먼저 읽고,
 * 테스트(tests/verify.py)는 같은 파일을 quickjs에서 그대로 실행한다.
 * 여기 있는 것은 화면과 무관한 계산만: 장소 중복 제거, 지도 길찾기 주소,
 * 공식 안내 주소 뽑기, 예매 오픈 캘린더(.ics) 파일 만들기, 한 줄 후기·별점 저장소,
 * 거리순이 꺼졌을 때의 기본 정렬(🔥 인기·진행중 순).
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
    // v74 B2: 한 번짜리 예매 오픈이 이미 지났으면 일정을 만들지 않는다(과거 .ics·배지 방지).
    if (start <= now) return null;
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

  // 후기에 전화번호·이메일·주민등록번호가 들어갔는지 본다.
  // 공개되는 글이라 개인정보가 그대로 노출되지 않도록 입력 화면과 저장 직전에 같이 검사한다.
  var REVIEW_PII_PATTERNS = [
    { label: "전화번호", re: /(?:^|[^0-9])(?:01[016789]|0[2-9]\d?)[-.\s]?\d{3,4}[-.\s]?\d{4}(?:[^0-9]|$)/ },
    { label: "전화번호", re: /(?:^|[^0-9])1[5-9]\d{2}[-.\s]?\d{4}(?:[^0-9]|$)/ },
    { label: "이메일", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
    { label: "주민등록번호", re: /(?:^|[^0-9])\d{6}[-.\s]?\d{7}(?:[^0-9]|$)/ }
  ];

  // 후기에 인터넷 주소(링크)가 들어갔는지 — 광고·스팸 링크를 막는다(제보 reason 칸과 같은 규칙).
  var REVIEW_LINK_RE = /https?:\/\/|www\.[A-Za-z0-9-]+\.[A-Za-z]{2,}/i;

  function reviewTextIssue(text) {
    var body = String(text == null ? "" : text);
    if (!body) return null;
    if (REVIEW_LINK_RE.test(body)) {
      return {
        code: "link",
        label: "인터넷 주소",
        message: "인터넷 주소(링크)는 후기에 적을 수 없어요. 알려 주실 곳은 💬 불편·오류 제보로 보내 주세요."
      };
    }
    for (var i = 0; i < REVIEW_PII_PATTERNS.length; i += 1) {
      if (REVIEW_PII_PATTERNS[i].re.test(body)) {
        return {
          code: "pii",
          label: REVIEW_PII_PATTERNS[i].label,
          message: REVIEW_PII_PATTERNS[i].label
            + " 같은 개인정보는 후기에 적을 수 없어요. 안내가 필요하면 💬 불편·오류 제보로 보내 주세요."
        };
      }
    }
    return null;
  }

  // v74 B5: 닉네임도 화면에 그대로 공개되는 자리 — 이메일·전화번호·주민등록번호·주소를 막는다.
  function reviewNicknameIssue(nickname) {
    var nick = String(nickname == null ? "" : nickname);
    if (!nick) return null;
    if (REVIEW_LINK_RE.test(nick)) {
      return {
        code: "link",
        label: "인터넷 주소",
        message: "닉네임에는 인터넷 주소(링크)를 적을 수 없어요. 다른 이름으로 바꿔 주세요."
      };
    }
    for (var i = 0; i < REVIEW_PII_PATTERNS.length; i += 1) {
      if (REVIEW_PII_PATTERNS[i].re.test(nick)) {
        return {
          code: "pii",
          label: REVIEW_PII_PATTERNS[i].label,
          message: REVIEW_PII_PATTERNS[i].label + " 같은 개인정보는 닉네임에 적을 수 없어요. 다른 이름으로 바꿔 주세요."
        };
      }
    }
    return null;
  }

  // 저장·수정 요청을 한 곳에서 검증한다. 잘못된 값이면 null.
  function reviewRow(payload) {
    var body = payload || {};
    var placeId = String(body.place_id || body.placeId || "").trim();
    if (!PLACE_ID_RE.test(placeId)) return null;
    var text = cleanLine(body.text, REVIEW_MAX);
    if (!text) return null;
    var nickname = cleanLine(body.nickname, NICK_MAX) || "익명";
    // 닉네임에 개인정보·주소가 섞이면 저장하지 않는다(v74 B5).
    if (reviewNicknameIssue(nickname)) return null;
    var months = null;
    if (body.months !== null && body.months !== undefined && String(body.months) !== "") {
      var n = Number(body.months);
      if (!isFinite(n) || n < 0 || n > MONTHS_MAX) return null;
      months = Math.round(n);
    }
    // 전화번호·이메일·주민등록번호가 섞인 후기는 화면에 공개하지 않는다.
    // (입력 화면에서 먼저 막지만, 옛 캐시·직접 호출로도 들어오지 않게 여기서 한 번 더 본다.)
    if (reviewTextIssue(text)) return null;
    // 별점을 안 보낸 옛 화면은 기본 5점으로 채운다(schema의 not null과 맞춤).
    var rating = RATING_DEFAULT;
    if (body.rating !== null && body.rating !== undefined && String(body.rating).trim() !== "") {
      rating = normalizeRating(body.rating);
      if (rating === null) return null;
    }
    return { place_id: placeId, nickname: nickname, months: months, rating: rating, text: text };
  }

  // 서버(Supabase 트리거·RLS)가 거부한 이유 중, 우리가 쓴 안내 문구만 골라 화면에 보여 준다.
  // PostgREST 오류 문구를 그대로 띄우면 영어·내부 코드가 나오므로 한국어 안내에만 통과시킨다.
  var REVIEW_SERVER_HINT_RE = /후기|10분|주소|링크|개인정보|전화번호|이메일/;

  function reviewServerMessage(body) {
    var message = "";
    try {
      if (body && typeof body === "object") {
        message = String(body.message || body.error_description || "");
      }
    } catch (err) {
      message = "";
    }
    message = message.replace(/\s+/g, " ").trim().slice(0, 90);
    if (!message) return "";
    return REVIEW_SERVER_HINT_RE.test(message) ? message : "";
  }

  // 후기 도배를 서버에서 막는 데 쓰는 이 기기의 익명 ID(방문 집계와 같은 키 kidapp_vid_v1).
  // 저장이 막힌 사생활 모드면 빈 값 → 서버는 '기기 모름'으로 따로 제한한다.
  function reviewVisitorId() {
    var store = (typeof localStorage !== "undefined" ? localStorage : null);
    var id = "";
    try { id = String(trackVisitorId(store) || ""); } catch (err) { id = ""; }
    return /^[A-Za-z0-9]{16,40}$/.test(id) ? id : "";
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
    // 다만 등록이 서버에서 거부된 경우(도배·주소·개인정보)에는 그 안내 문구만 담아 돌려준다.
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
          if (!res || !res.ok) {
            if (!res) return null;
            return Promise.resolve()
              .then(function () { return res.json(); })
              .then(function (body) {
                return { data: null, total: null, error: reviewServerMessage(body) };
              })
              .catch(function () { return { data: null, total: null, error: "" }; });
          }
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
        // 같은 기기에서 후기를 연속으로 넣는 도배를 서버(schema.sql 트리거)가 막는다.
        // 그 판단에 쓰는 이 기기의 익명 ID(방문 집계와 같은 값)를 같이 보낸다.
        var visitor = reviewVisitorId();
        if (visitor) row.visitor_id = visitor;
        // v73: anon SELECT 권한이 공개 칸으로만 제한되어 있어(visitor_id·hidden 비공개),
        // return=representation이면 돌려받을 칸을 select=로 지정해야 한다(모르면 401).
        return call("?select=id,place_id,nickname,months,rating,text,created_at", {
          method: "POST",
          headers: { "Content-Type": "application/json", Prefer: "return=representation" },
          body: JSON.stringify(row)
        }).then(function (res) {
          if (!res) return null;
          // 서버가 거부한 이유(10분 3건 초과·주소·개인정보)는 화면에 그대로 알려 준다.
          if (res.error) return { error: res.error };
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
  // 후기 신고·게시중단 요청도 같은 표에 접두사로 구분해 쌓는다(정보통신망법 제44조의2 창구).
  var SUGGEST_REPORT_PREFIX = "[권리침해신고] ";
  var SUGGEST_FEEDBACK_NAME = { min: 2, max: 35 };
  var SUGGEST_PLACE_NAME_MAX = 40; // supabase/schema.sql 의 place_name check 와 같은 값
  // 💬 기타 문의도 같은 제보함을 쓴다(표는 그대로). 답변받을 연락처는 선택이고, 표의 칸 길이에 맞춰
  // region 칸에 넣고 문의 내용 뒤에도 함께 붙여, 표만 봐도 바로 답장할 수 있게 한다.
  var SUGGEST_INQUIRY_PREFIX = "[기타문의] ";
  var SUGGEST_INQUIRY_SEP = " / 연락처 ";
  var SUGGEST_CONTACT = { min: 2, max: 30 };
  var SUGGEST_INQUIRY_NO_CONTACT = "연락처 없음";
  // ⚖️ 후기 신고·게시중단 요청: 소속 같은 항목은 받지 않는다. 신고할 후기 + 침해 내용 + 답변받을 이메일만.
  // 표(place_suggestions)의 reason 칸에 '신고 내용 / 답변 이메일 …'을 넣고, region 칸에는 출처만 적는다.
  var SUGGEST_REPORT_SEP = " / 답변 이메일 ";
  var SUGGEST_REPORT_REGION = "웹앱 신고";
  var SUGGEST_EMAIL_MAX = 60;
  var SUGGEST_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function suggestionKind(payload) {
    var body = payload || {};
    var kind = String(body.kind || "").toLowerCase();
    if (kind === "feedback") return "feedback";
    if (kind === "report") return "report";
    if (kind === "inquiry") return "inquiry";
    return "place";
  }

  // 화면·장소 이름 → DB에 넣을 place_name. 종류별 접두사를 붙이고 40자에 맞춘다.
  function feedbackPlaceName(name, kind) {
    var text = suggestText(name);
    var prefix = kind === "report"
      ? SUGGEST_REPORT_PREFIX
      : (kind === "inquiry" ? SUGGEST_INQUIRY_PREFIX : SUGGEST_FEEDBACK_PREFIX);
    var room = SUGGEST_PLACE_NAME_MAX - prefix.length;
    if (text.length > room) {
      text = text.slice(0, room);
      // 이모지 등 두 칸짜리 글자가 잘려 반쪽만 남지 않게 한다.
      if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
    }
    return text ? prefix + text : text;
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

  // 문의 내용 + (적었을 때만) 연락처 → 표의 reason 칸 한 줄. 화면의 글자 수 안내도 같은 함수를 쓴다.
  function inquiryReason(content, contact) {
    var text = suggestText(content);
    var who = suggestText(contact);
    return who ? text + SUGGEST_INQUIRY_SEP + who : text;
  }

  // 연락처를 적었을 때 문의 내용에 남는 글자 수(연락처 몫을 뺀 값).
  function inquiryRoom(contact) {
    var who = suggestText(contact);
    return SUGGEST_REASON.max - (who ? SUGGEST_INQUIRY_SEP.length + who.length : 0);
  }

  // 이메일 주소 형식인지(답변받을 곳). 형식 검사만 하고 저장은 하지 않는다.
  function isSuggestEmail(value) {
    return SUGGEST_EMAIL_RE.test(suggestText(value));
  }

  // 신고 내용 + (적었을 때만) 답변 이메일 → 표의 reason 칸 한 줄.
  function reportReason(content, email) {
    var text = suggestText(content);
    var mail = suggestText(email);
    return mail ? text + SUGGEST_REPORT_SEP + mail : text;
  }

  // 답변 이메일을 넣었을 때 신고 내용에 남는 글자 수.
  function reportRoom(email) {
    var mail = suggestText(email);
    return SUGGEST_REASON.max - (mail ? SUGGEST_REPORT_SEP.length + mail.length : 0);
  }

  // 화면과 DB(supabase/schema.sql)가 같은 기준으로 검사한다.
  // 실패하면 어느 칸인지(field)와 이유(code)를 돌려주어 그 자리에 안내할 수 있게 한다.
  // kind: "place"(장소 추천, 기본) / "feedback"(불편·오류 제보 — 같은 표에 접두사를 붙여 넣는다)
  function suggestionCheck(payload) {
    var body = payload || {};
    var kind = suggestionKind(body);
    var report = kind === "report";
    var feedback = kind === "feedback";
    var name = suggestText(body.place_name !== undefined ? body.place_name : body.placeName);
    var region = suggestText(body.region);
    var reason = suggestText(body.reason);
    var url = suggestText(body.official_url !== undefined ? body.official_url : body.officialUrl);
    var nameLimit = feedback ? SUGGEST_FEEDBACK_NAME : SUGGEST_NAME;

    function bad(field, code, message) {
      return { ok: false, kind: kind, field: field, code: code, message: message };
    }

    // 💬 기타 문의: 필수는 문의 내용 하나뿐이고, 연락처(이메일·인스타 아이디)는 선택이다.
    // 내용과 연락처를 합쳐 reason 칸(120자)에 넣으므로 두 칸을 함께 본다.
    if (kind === "inquiry") {
      var contact = suggestText(body.contact);
      if (!reason) return bad("reason", "required", "문의하실 내용을 적어 주세요.");
      if (reason.length < SUGGEST_REASON.min) return bad("reason", "too_short", "5자 이상 적어 주세요.");
      if (reason.length > SUGGEST_REASON.max) return bad("reason", "too_long", "문의 내용은 120자까지 쓸 수 있어요.");
      if (suggestionHasLink(reason)) {
        return bad("reason", "link", "링크(주소)는 넣을 수 없어요. 사이트 이름이나 아이디로 알려 주세요.");
      }
      if (contact) {
        if (suggestionHasLink(contact)) {
          return bad("contact", "link", "연락처 칸에는 링크(주소)를 넣을 수 없어요. 이메일이나 인스타그램 아이디만 적어 주세요.");
        }
        if (contact.length < SUGGEST_CONTACT.min) return bad("contact", "too_short", "연락처는 2자 이상 적어 주세요.");
        if (contact.length > SUGGEST_CONTACT.max) {
          return bad("contact", "too_long", SUGGEST_CONTACT.max + "자까지 적을 수 있어요.");
        }
      }
      var room = inquiryRoom(contact);
      if (reason.length > room) {
        return bad("reason", "too_long", "연락처까지 넣으면 120자까지 보낼 수 있어요. 문의 내용을 " + room + "자 안으로 줄여 주세요.");
      }
      return {
        ok: true,
        kind: kind,
        row: {
          place_name: feedbackPlaceName(reason, "inquiry"),
          region: contact || SUGGEST_INQUIRY_NO_CONTACT,
          reason: inquiryReason(reason, contact),
          official_url: null
        }
      };
    }

    // ⚖️ 권리침해 신고: 소속·연락처를 따로 받지 않는다. 어느 후기인지 + 침해 내용 + 답변받을 이메일 셋만 본다.
    if (report) {
      var email = suggestText(body.contact);
      if (!name) return bad("place_name", "required", "어느 장소의 어떤 후기인지 적어 주세요. (장소·축제 이름)");
      if (name.length < SUGGEST_FEEDBACK_NAME.min) return bad("place_name", "too_short", "2자 이상 적어 주세요.");
      if (name.length > SUGGEST_FEEDBACK_NAME.max) {
        return bad("place_name", "too_long", SUGGEST_FEEDBACK_NAME.max + "자까지 적을 수 있어요.");
      }
      if (!reason) return bad("reason", "required", "어떤 권리가 침해되었는지와 원하시는 조치(숨김·삭제)를 적어 주세요.");
      if (reason.length < SUGGEST_REASON.min) return bad("reason", "too_short", "5자 이상 적어 주세요.");
      if (reason.length > SUGGEST_REASON.max) return bad("reason", "too_long", "120자까지 적을 수 있어요.");
      if (suggestionHasLink(reason)) {
        return bad("reason", "link", "신고 내용에는 링크(주소)를 넣을 수 없어요.");
      }
      if (!email) return bad("contact", "required", "답변받으실 이메일을 적어 주세요. 처리 결과를 알려 드리는 데만 씁니다.");
      if (email.length > SUGGEST_EMAIL_MAX) {
        return bad("contact", "too_long", "이메일은 " + SUGGEST_EMAIL_MAX + "자까지 적을 수 있어요.");
      }
      if (!isSuggestEmail(email)) {
        return bad("contact", "email", "이메일 주소 형식으로 적어 주세요. 예) name@example.com");
      }
      var mailRoom = reportRoom(email);
      if (reason.length > mailRoom) {
        return bad("reason", "too_long", "답변 이메일까지 넣으면 120자까지 보낼 수 있어요. 신고 내용을 " + mailRoom + "자 안으로 줄여 주세요.");
      }
      return {
        ok: true,
        kind: kind,
        row: {
          place_name: feedbackPlaceName(name, "report"),
          region: SUGGEST_REPORT_REGION,
          reason: reportReason(reason, email),
          official_url: null
        }
      };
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
        ? "사용 기기나 지역을 적어 주세요. 예) 아이폰 / 서울 강남"
        : "지역을 적어 주세요. 예) 서울 강남");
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
      // 제보·신고는 공식 홈페이지 칸을 쓰지 않는다(같은 표의 칸이라 null로 보낸다).
      return {
        ok: true,
        kind: kind,
        row: { place_name: feedbackPlaceName(name, kind), region: region, reason: reason, official_url: null }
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
    if (item.status !== "live") return false; // ongoing — 지금 진행 중 (ended·soon 제외)
    // v98: 상태가 live여도 기간 종료일이 지났으면(예: endDate를 새로 읽어 12.24 종료로 밝혀진 행사) 뽑지 않는다.
    var left = endInDays(item);
    return left === null || left >= 0;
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

  /* v76: 출발지 30km 제한 — 박님 결정("일단은 1번으로하고 나중에 이런 재미요소 나오면 또 그걸로 바꾸자").
   * 출발지를 알면 그 반경 안에서만 뽑는다. 서울에서 경주까지 튀는 일을 없애는 게 목적이다.
   * 30km 안에 한 곳도 없으면 50km까지 한 번만 넓혀 보고, 그래도 없으면 뽑지 않고 화면이 안내한다. */
  var PICK_RADIUS_KM = 30;
  var PICK_RADIUS_WIDE_KM = 50;

  // 조건 칩·현재 장소 제외까지만 거른 후보(반경은 아직 안 건드림).
  function pickCandidates(items, opts) {
    var options = opts || {};
    var pool = pickPool(items, options.mode);
    var exclude = String(options.exclude == null ? "" : options.exclude);
    var narrowed = exclude ? pool.filter(function (x) { return x.id !== exclude; }) : pool;
    return narrowed.length ? narrowed : pool;
  }

  // 뽑기 한 번의 결과를 자세히 돌려준다 — 화면이 '몇 km 안에서 뽑았는지'를 안내해야 해서.
  // {item, radiusKm, widened, poolSize, radiusPool, hasOrigin}
  //   item      뽑힌 장소(없으면 null)
  //   radiusKm  실제로 쓴 반경(30 또는 50)
  //   widened   30km가 비어 50km로 넓혔는지
  //   radiusPool 반경 안 후보 수(0이면 화면이 조건 완화를 안내한다)
  function pickNear(items, opts) {
    var options = opts || {};
    var list = pickCandidates(items, options);
    var origin = options.origin || null;
    var hasOrigin = !!(origin && hasCoord(origin));
    var out = { item: null, radiusKm: 0, widened: false, poolSize: list.length, radiusPool: 0, hasOrigin: hasOrigin };
    if (!list.length) return out;
    // 출발지를 모르면 전국에서 무작위로 뽑지 않는다(v76) — 화면이 먼저 출발지를 묻는다.
    if (!hasOrigin) return out;
    var maxKm = options.maxKm == null ? PICK_RADIUS_KM : Number(options.maxKm);
    var wideKm = options.fallbackKm == null ? PICK_RADIUS_WIDE_KM : Number(options.fallbackKm);
    if (!isFinite(maxKm) || maxKm <= 0) maxKm = PICK_RADIUS_KM;
    var within = function (km) {
      return list.filter(function (item) {
        return hasCoord(item) && pickDistanceKm(origin.lat, origin.lng, item.lat, item.lng) <= km;
      });
    };
    var near = within(maxKm);
    out.radiusKm = maxKm;
    if (!near.length && isFinite(wideKm) && wideKm > maxKm) {
      var wide = within(wideKm);
      out.radiusKm = wideKm;
      out.widened = wide.length > 0;
      near = wide;
    }
    out.radiusPool = near.length;
    if (!near.length) return out;
    out.item = weightedPick(near, function (item) { return pickWeight(item, origin); }, options.rand);
    return out;
  }

  // 뽑기 한 번. exclude(지금 보고 있는 곳)가 있으면 그곳은 빼고 뽑아 '다른 곳 뽑기'가 늘 바뀐다.
  function pickOne(items, opts) {
    return pickNear(items, opts).item;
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

  // ?from=·?back= 같은 주소 값 하나 읽기(URLSearchParams가 없는 환경도 있다).
  function queryValue(search, name) {
    var want = String(name == null ? "" : name);
    if (!want) return "";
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
      if (decode(key) === want) found = decode(value);
    });
    return found.trim();
  }

  /* ───────── 가이드 목록 → 장소 페이지(p/) → 앱 ?pick= 로 이어진 경우 ─────────
   * 가이드에서 카드를 눌러 상세를 본 사람이 그 상세를 닫으면, 앱 첫 화면(전체)이 아니라
   * 보던 가이드 목록의 그 자리로 돌아가야 한다. 그래서 tools/build_seo.py가 가이드 카드 링크에
   * ?from=guide를 붙이고, 장소 페이지가 그것을 앱 주소로 넘긴다(?back=에는 보던 가이드 주소).
   * 메인 앱에서 바로 연 공유 링크(?pick=만 있음)는 이 표시가 없으니 닫으면 앱 첫 화면으로 간다. */
  function guideArrival(search) {
    return queryValue(search, "from") === "guide";
  }

  // 돌아갈 가이드 주소는 같은 사이트(origin)의 /guide/ 주소만 받는다(엉뚱한 주소로 보내지 않게).
  // v73: 예전에는 주소 속에 '/guide/'만 있으면 외부 사이트도 통과했다(오픈 리다이렉트).
  // URL 객체가 없는 환경(테스트·구형 브라우저)에서도 동작하도록 정규식으로 origin을 뗀다.
  function guideBackUrl(search) {
    var url = queryValue(search, "back");
    if (!url) return "";
    var m = /^(https?:)\/\/([^\/?#]+)(\/[^?#]*)?(?:[?#].*)?$/i.exec(url);
    if (!m) return "";
    var origin = "";
    try { origin = String((global.location && global.location.origin) || ""); } catch (err) { origin = ""; }
    var targetOrigin = (m[1] + "//" + m[2]).toLowerCase();
    if (!origin || targetOrigin !== origin.toLowerCase()) return "";
    var path = m[3] || "/";
    if (!/\/guide\/[^?#]*/i.test(path) && !/\/guide\/?$/i.test(path)) return "";
    return url;
  }

  // 공유 링크: https://airangpolzzak.kr/p/장소ID/ (로그인 없이 열린다).
  // 장소마다 정적 페이지가 있어 카톡·SNS 미리보기에 그 장소 사진과 제목이 뜨고,
  // 사람이 열면 그 페이지가 곧바로 메인 앱의 ?pick= 한 장 뷰로 넘긴다(tools/build_seo.py).
  function pickUrl(baseUrl, id) {
    var base = String(baseUrl == null ? "" : baseUrl).split("#")[0].split("?")[0];
    if (!/^https?:\/\//i.test(base)) base = "https://airangpolzzak.kr/";
    if (base.charAt(base.length - 1) !== "/") base += "/";
    var placeId = String(id == null ? "" : id).trim();
    if (!placeId) return base;
    return base + "p/" + encodeURIComponent(placeId) + "/";
  }

  // v80: 공유 링크 정리 — 주소에 남아 있는 추적·점검용 파라미터(notrack=1 · check=1 · v= · utm_*)를 떼고
  // 공유 표시(utm_source=share&utm_medium=social)를 붙인다. 해시(#p=장소ID)는 그대로 둔다.
  // 내 폰에서 복사한 주소에 notrack=1이 따라가 남의 기기까지 집계에서 빠지던 문제를 막는다.
  var SHARE_DROP_PARAM = /^(notrack|nolog|check|v|utm_source|utm_medium|utm_campaign|utm_term|utm_content|fbclid|gclid)$/i;
  var SHARE_UTM = "utm_source=share&utm_medium=social";
  function shareUrl(rawUrl) {
    var raw = String(rawUrl == null ? "" : rawUrl).trim();
    if (!raw) return "";
    var hashAt = raw.indexOf("#");
    var hash = hashAt >= 0 ? raw.slice(hashAt) : "";
    var noHash = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
    var qAt = noHash.indexOf("?");
    var base = qAt >= 0 ? noHash.slice(0, qAt) : noHash;
    var query = qAt >= 0 ? noHash.slice(qAt + 1) : "";
    var kept = [];
    var parts = query.split("&");
    for (var i = 0; i < parts.length; i += 1) {
      var pair = parts[i];
      if (!pair) continue;
      var eq = pair.indexOf("=");
      var key = eq < 0 ? pair : pair.slice(0, eq);
      var name = key;
      try { name = decodeURIComponent(key.replace(/\+/g, " ")); } catch (err) { name = key; }
      if (SHARE_DROP_PARAM.test(name)) continue;
      kept.push(pair);
    }
    return base + "?" + kept.concat([SHARE_UTM]).join("&") + hash;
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
  // TourAPI 연계 안내문 같은 껍데기 문장은 '매력'이 아니다(그럴 땐 기간이 더 쓸모 있다).
  function pickWhy(item) {
    if (!item) return "";
    // 공식 안내로 확인한 한 줄 요약이 있으면 그것부터.
    var hook = String(item.hook == null ? "" : item.hook).trim();
    if (hook) return hook;
    var tips = usefulTips(item.kidTips);
    return tips.length ? tips[0] : String(item.period || item.booking || "").trim();
  }

  /* ───────── v125: 카테고리 전수 교정 — 명시 목록(앱·가이드 공용) ─────────
   * 2026-12-31 전수 감사에서 제목 낱말 규칙(PARK_RE·ZOO_RE 등)이 엉뚱한 곳을 끌어들여 오분류가 컸다.
   * 성격 테마는 장소 ID 명시 목록으로 바꾸고, tools/build_seo.py의 THEMES도 같은 목록을 쓴다.
   *   amusement(놀이·테마파크) = 테마파크 10 + 워터파크 4 + 키즈파크 4 + 신규 19 = 37곳
   *   zoo(동물원·수족관) = 동물원·아쿠아리움·목장·자연생태관 41곳
   *   scienceExtra = 제목 규칙에 안 걸리는 과학관·박물관·체험관 30곳
   *   freeExtra = '입장 무료 … 일부 유료' 등으로 빠졌던 12곳
   *   nightLight = 겨울 야간·빛 33곳 · snowFestival = 눈축제·빙어 16곳
   *   sledExtra = 제목에 '썰매'가 없는 썰매장 5곳 · winterExtra = 부천 아이스월드 1곳
   *   parkingFreeDrop = '최초 30분 무료' 같은 부분·조건부 무료 35곳
   */
  var CATEGORY_IDS = {
    "amusement": [
      "fest-legoland-xmas", "everland-christmas-wish-2026", "seoulland-christmas-2026", "lotteworld-cookierun-winter-2026",
      "daejeon-oworld-redmagic", "fest-daegu-eworld-lightsup", "masan-robot-land", "pororo-tayo-theme-park-jeju",
      "daejeon-oworld", "gyeongju-world", "ocean-world-vivaldi", "shinhwa-waterpark",
      "sealala-waterpark", "lotte-waterpark-gimhae", "taebaek-365-safetown-kids", "ulsan-children-theme-park",
      "gwacheon-wonderpark", "jeju-arte-kids-park", "seoul-childrens-grand-park-rides", "jeju-shinhwa-themepark",
      "chuncheon-yuklimland", "seocheon-geumgang-hagutdok-amusement-park", "pohang-haesang-park-character-themepark", "jeju-wind1947-cart-themepark",
      "gwangju-familyland", "yeosu-uworld-luge-themepark", "iksan-dino-kids-world", "asan-dinosaur-world",
      "gumi-geumoland", "daegu-spavalley-waterpark", "pyeongchang-yongpyong-dino-ocean-land", "jeongseon-high1-waterworld",
      "jeju-ecoland-themepark", "jeju-soingook-themepark", "jeju-surprise-themepark", "jeju-waterworld",
      "jeju-centralpark"
    ],
    "zoo": [
      "chungbuk-aquarium-christmas-2026", "chungju-aquarium", "gwacheon-grandpark-zoo", "seocheon-nie-ecorium",
      "seocheon-mabik", "jeonju-eco-museum", "busan-marine-natural-history", "seoul-childrens-grand-park-zoo",
      "seoul-lotteworld-aquarium", "seoul-coex-aquarium", "gyeonggi-aquaplanet-ilsan", "cheongju-zoo",
      "danyang-aquarium", "yeosu-aquaplanet", "jeju-aquaplanet", "jeonju-zoo",
      "gwangju-uchi-zoo", "ulsan-grandpark-zoo", "yecheon-insect-ecopark", "busan-sealife",
      "gyeonggi-aquaplanet-gwanggyo", "daegu-daeguakuarium", "daegu-dalseongseubjisaengtaehakseubgwan", "ulsan-ulsanyangttemokjang",
      "ulsan-jangsaengpogoraesaengtaecheheomgwan", "incheon-neulsolgilgongwonyangttemokjang", "jeonnam-ttangkkeuthaeyangjayensabakmulgwan", "daejeon-daejeonekseupoakuarium",
      "daejeon-daejeongonchungsaengtaegwan", "chungbuk-chungjujayensaengtaecheheomgwan", "chungnam-ageuroraendeutaesinmokjang", "gangwon-gangreungsaengtaecheheombakmulgwanjayenanolja",
      "gyeongnam-haeyangsaengmultemapakeu", "gyeongnam-namhaesangsangyangttemokjangpyenbaeksup", "jeju-jejuyangttemokjang", "jeju-dochidolalpakamokjang",
      "seoul-forest-insect-garden", "changwon-junam-eco-center", "gyeongju-birdpark", "anseong-farmland-merry-winter-farm-2026",
      "imsil-cheese-park"
    ],
    "scienceExtra": [
      "incheon-nibr", "seoul-sangsang", "gwangju-acc-children", "incheon-oktokkiujusenteo",
      "gyeonggi-hwaseongsieorinimunhwasenteo", "daejeon-childrens-center", "daegu-childrens-world", "gyeonggi-yongineorinisangsanguisup",
      "cheonan-children-dreamnuri", "gaya-history-center", "incheon-grand-park-wood", "daejeon-wood-culture",
      "gurye-wood-culture", "geochang-wood-culture", "suwon-dodream", "busan-climate-center",
      "yongin-climate-change-center", "seonbisesang", "gwangju-energy-park", "daegu-gunwisamgukyusatemapakeu",
      "danyang-pops-world", "daegu-daegusiminanjeontemapakeu", "jeonbuk-sunchangbalhyotemapakeu", "suncheonman-jobworld",
      "jeonbuk-sinjaesaengeneojitemapakeu", "fest-kintex-boardgame-family-2027", "haslla-art-world", "gyeonggi-jobworld",
      "jeonnam-honggildongtemapakeu", "geoje-shipbuilding-marine-museum"
    ],
    "freeExtra": [
      "fest-gongju-gunbam-2027", "fest-boryeong-winter-sea-2026", "fest-hangang-christmas-market-2026", "natl-science-museum-yangsim",
      "chungbuk-aquarium-christmas-2026", "ngcm-christmas-growing-forest-2026", "jeju-bainacht-xmas-market-2026", "seoul-childrens-grand-park-zoo",
      "seoul-energy-dream", "sejong-national-children", "mmca-gwacheon", "gwacheon-science"
    ],
    "nightLight": [
      "herb-island-light-festival-2026", "hwangsan-park-light-garden-2026", "fest-seoul-lantern", "fest-hampyeong-light",
      "fest-gwangju-yangnim-christmas", "fest-gwangju-bitgoeul-winter", "fest-suncheon-garden-christmas", "fest-daegu-suseong-light",
      "fest-daegu-eworld-lightsup", "fest-busan-haeundae-light", "fest-busan-gwangbokro-tree", "fest-gyeongju-exwinter",
      "fest-boryeong-winter-sea-2026", "fest-busan-oncheoncheon-light-2026", "fest-cheonggyecheon-light-2026", "yuseong-winter-light-street-2026",
      "changwon-light-street-2026", "beartreepark-christmas-fantasy-2026", "morningcalm-light-festival-2026", "bitgoeul-christmas-culture-2026",
      "sejong-arboretum-night-2026", "jinju-chamlight-2026", "gwangju-songjeong-xmas-2026", "ansan-winter-light-land-2026",
      "seoul-botanic-night-dec-2026", "taean-light-festival-2026", "daegu-dongseongro-light-2026", "goseong-light-culture-2026",
      "yangpyeong-winter-2026", "first-garden-christmas-2026", "sokcho-sokroro-winter-glow-2026", "tourapi-2640874",
      "tourapi-3073454"
    ],
    "snowFestival": [
      "cheongyang-chilgapsan-ice-fountain", "fest-ulsan-seongnam-snow", "fest-hwacheon-sancheoneo-2027", "fest-pyeongchang-trout-2027",
      "fest-hongcheon-kkongkkong-2027", "fest-cheorwon-hantangang-ice-2027", "fest-taebaeksan-snow-2027", "fest-daegwallyeong-snow-2027",
      "fest-jecheon-winter-kingdom-2026", "fest-childrens-park-santa-2026", "yangju-snow-festival-sled-2027", "changdong-snowflower-2026",
      "danyang-winter-play-2027", "anseong-farmland-merry-winter-farm-2026", "fest-andong-amsan-ice-2027", "tourapi-1762432"
    ],
    "sledExtra": [
      "letsrun-park-busan-sledhill", "dobong-winterpark-2026", "dalseong-winter-wonder-lake-2026", "nami-winter-wonder-2026",
      "daejeon-ggumdori-skate-2026"
    ],
    "winterExtra": [
      "bucheon-iceworld-2026"
    ],
    "parkingFreeDrop": [
      "fest-legoland-xmas", "nowon-hwarangdae-sled-2026", "seoulland-christmas-2026", "lotteworld-cookierun-winter-2026",
      "siheung-geobukseom-skate-2026", "fest-busan-sciport-buildup", "fest-ulsan-christmas-market", "seongnam-winter-skate-sled-2026",
      "asan-jihae-xmas-treestop-2026", "onemount-snowpark-2026", "namyangju-vision-center-sled-2026", "hmoka-pangyo",
      "gwangju-science", "gwangju-museum", "seoul-aviation-museum", "daejeon-hanbat-arboretum",
      "gyeongju-museum-kids", "danyang-aquarium", "sejong-national-children", "gyeonggi-aquaplanet-gwanggyo",
      "iksan-modern-history-museum", "daegu-daeguakuarium", "daegu-areuttesuseongraendeuaiseuringkeu", "ulsan-jangsaengpogoraesaengtaecheheomgwan",
      "daejeon-daejeonekseupoakuarium", "starfield-suwon", "times-square-yeongdeungpo", "shinsegae-centum-city",
      "shinsegae-daegu", "ikea-gwangmyeong", "gyeonggi-library", "sweetpark-lotte-kids",
      "anyang-ice-rink", "thehyundai-seoul", "hyundai-outlet-space1"
    ],
    "parkingFreeKeep": [
      "incheon-wolmibadayelcha", "taebaek-365-safetown-kids"
    ],
  };
  function idSet(list) {
    var map = {};
    for (var i = 0; i < list.length; i += 1) map[list[i]] = true;
    return map;
  }
  var AMUSEMENT_SET = idSet(CATEGORY_IDS.amusement);
  var ZOO_SET = idSet(CATEGORY_IDS.zoo);
  var SCIENCE_EXTRA_SET = idSet(CATEGORY_IDS.scienceExtra);
  var FREE_EXTRA_SET = idSet(CATEGORY_IDS.freeExtra);
  var NIGHT_LIGHT_SET = idSet(CATEGORY_IDS.nightLight);
  var SNOW_FESTIVAL_SET = idSet(CATEGORY_IDS.snowFestival);
  var SLED_EXTRA_SET = idSet(CATEGORY_IDS.sledExtra);
  var WINTER_EXTRA_SET = idSet(CATEGORY_IDS.winterExtra);
  var PARKING_FREE_DROP_SET = idSet(CATEGORY_IDS.parkingFreeDrop);
  var PARKING_FREE_KEEP_SET = idSet(CATEGORY_IDS.parkingFreeKeep);

  var THEMES = ["indoor", "zoo", "museum", "park", "free", "sled"];

  var MUSEUM_RE = /과학관|박물관|체험관|전시관|천문대|발명|미술관/;
  var SLED_RE = /눈썰매|썰매|스노우|슬라이딩/;
  var WINTER_RE = /겨울|눈썰매|스키|빙어|얼음|눈축제|스케이트|스케이팅|빙상|아이스링크|아이스월드|얼음썰매|윈터/;

  // v125: '주차 무료' — 주차장이 무료인 곳만. '최초 30분 무료·이용 시 2시간 무료·유료' 같은
  //       부분·조건부 무료는 무료로 세지 않는다(가이드 parking-free와 같은 규칙).
  var PARKING_PARTIAL_RE = /유료|최초|\d+\s*시간\s*무료|\d+\s*분\s*무료|회차\s*무료|인증\s*시|이용\s*시|구매\s*시|영수증|사전정산|이후/;
  function isParkingFree(item) {
    if (!item) return false;
    var id = String(item.id || "");
    if (PARKING_FREE_DROP_SET[id]) return false;
    if (PARKING_FREE_KEEP_SET[id]) return true;
    var ps = String(item.parkingShort == null ? "" : item.parkingShort);
    if (ps.indexOf("무료") < 0) return false;
    return !PARKING_PARTIAL_RE.test(ps);
  }

  // 입장이 무료인 곳만. "입장료 유료(36개월 미만 무료)" 같은 문장은 무료가 아니다.
  // v125: '입장 무료 … 일부 유료'·'관람료 무료'·'상설전시 무료' 등으로 빠졌던 12곳은 명시 목록으로 더한다.
  function isFreeEntry(item) {
    if (!item) return false;
    if (FREE_EXTRA_SET[String(item.id || "")]) return true;
    var fee = String(item.fee == null ? "" : item.fee).replace(/\([^)]*\)/g, " ");
    if (/유료|할인|예매/.test(fee)) return false;
    if (/^\s*무료/.test(fee)) return true;
    return /입장\s*무료|관람\s*무료|전\s*연령\s*무료/.test(fee);
  }

  // 상세 '입장 요금' 한 줄 — fee 와 freeChild 를 붙일 때 같은 말을 두 번 쓰지 않는다.
  //   fee "무료 (전 연령)" + freeChild "전 연령 무료"  → "무료 (전 연령)"        (그대로)
  //   fee "무료" + freeChild "36개월 미만 무료"        → "무료 (36개월 미만 무료)" (붙인다)
  // freeChild 의 낱말이 fee 안에 모두 들어 있으면 괄호를 덧붙이지 않는다.
  function feeLine(fee, freeChild) {
    var main = String(fee == null ? "" : fee).replace(/\s+/g, " ").trim();
    var child = String(freeChild == null ? "" : freeChild).replace(/\s+/g, " ").trim();
    if (!main) return child;
    if (!child) return main;
    var squeez = function (text) { return text.replace(/[\s()（）\[\]{}·,./|]+/g, ""); };
    var mainFlat = squeez(main);
    var words = child.match(/[0-9]+[가-힣]*|[가-힣]+|[A-Za-z]+/g) || [];
    var all = words.length > 0;
    for (var i = 0; i < words.length; i += 1) {
      if (mainFlat.indexOf(words[i]) < 0) { all = false; break; }
    }
    if (all) return main;
    return main + " (" + child + ")";
  }

  function themeMatch(item, key) {
    var theme = String(key == null ? "" : key).toLowerCase();
    if (!item || THEMES.indexOf(theme) < 0) return theme === "all" || !theme;
    if (theme === "indoor") return item.env === "indoor";
    if (theme === "free") return isFreeEntry(item);
    var title = String(item.title || "");
    var id = String(item.id || "");
    if (theme === "zoo") return !!ZOO_SET[id];
    if (theme === "museum") return MUSEUM_RE.test(title) || !!SCIENCE_EXTRA_SET[id];
    if (theme === "park") return !!AMUSEMENT_SET[id];
    if (theme === "sled") return SLED_RE.test(title) || !!SLED_EXTRA_SET[id];
    return false;
  }

  // v125: 겨울 나들이 가이드(winter)와 같은 규칙 — 스케이트·빙상·아이스링크·윈터 포함.
  function winterMatch(item) {
    if (!item) return false;
    return WINTER_RE.test(String(item.title || "")) || !!WINTER_EXTRA_SET[String(item.id || "")];
  }

  /* ───────── v75: 첫 화면 윗줄 '지금' 시즌 칩 (자동 생성) ─────────
   * 오늘 날짜(from~to)와 실제 장소 데이터로만 고른다. 매칭 규칙은 가이드(build_seo.py)와 같아서
   * 칩의 숫자가 가이드 페이지 장소 수와 같다. 매칭이 min(5)곳 미만이면 띄우지 않고, 최대 5개(뒤에서 자름).
   * always: true 는 계절과 상관없이 늘 후보(예: 이번 주 개막·이번 주말). */
  var SEASON_CHIPS = [
    { key: "sled", emoji: "🎿", label: "눈썰매", href: "guide/sled/index.html", from: "2026-11-20", to: "2027-02-28", min: 5 },
    { key: "christmas", emoji: "🎄", label: "크리스마스", href: "guide/christmas/index.html", from: "2026-11-15", to: "2026-12-31", min: 5 },
    { key: "night-light", emoji: "✨", label: "빛축제", href: "guide/night-light/index.html", from: "2026-11-20", to: "2027-02-15", min: 5 },
    { key: "january", emoji: "❄️", label: "1월 방학", href: "guide/january/index.html", from: "2026-12-26", to: "2027-01-31", min: 5 },
    // v76: '이번 주말'을 '이번 주 개막'보다 앞에 둔다 — 12/26~31처럼 겨울 칩이 다 차는 기간에도
    //       주말에 바로 갈 수 있는 곳이 5개 안에 남게(개막 예정보다 지금 갈 수 있는 곳이 먼저).
    { key: "weekend", emoji: "📅", label: "이번 주말", href: "guide/weekend/index.html", always: true, min: 5 },
    { key: "upcoming", emoji: "⏰", label: "이번 주 개막", href: "guide/upcoming/index.html", always: true, min: 5 },
    // 봄 가이드가 생기면 href를 guide/spring/index.html로 바꾼다.
    { key: "spring", emoji: "🌸", label: "벚꽃·봄 축제", href: "guide/weekend/index.html", from: "2027-03-20", to: "2027-04-30", min: 5 }
  ];
  var SEASON_MAX = 5;

  // 가이드의 item_text(title + period + statusLabel + freeChild)와 같은 글자 묶음.
  function seasonText(item) {
    return [item.title, item.period, item.statusLabel, item.freeChild]
      .map(function (v) { return String(v == null ? "" : v); })
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // 기간 문자열에서 첫 날짜와 마지막 날짜(YYYY-MM-DD). build_seo.py의 period_dates와 같은 규칙.
  // v84: "2026.12.18(금) ~ 12.27(일)"처럼 뒤 날짜에 연도가 없어도 시작일로 덮어쓰지 않고
  //      endDate()처럼 연도 없는 날짜·줄임표기(~20, ~1.3)를 모두 모아 가장 늦은 날을 고른다.
  function periodRange(item) {
    var text = String(item && item.period != null ? item.period : "").replace(/\s+/g, " ").trim();
    if (!text) return ["", ""];
    var tokens = [], m;
    var fullRe = /(20\d{2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/g;
    while ((m = fullRe.exec(text)) !== null) {
      tokens.push({ at: m.index, to: fullRe.lastIndex, year: +m[1], month: +m[2], day: +m[3] });
    }
    var taken = function (at) {
      for (var i = 0; i < tokens.length; i += 1) if (at >= tokens[i].at && at < tokens[i].to) return true;
      return false;
    };
    var mdRe = /(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/g;
    while ((m = mdRe.exec(text)) !== null) {
      if (taken(m.index)) continue;
      tokens.push({ at: m.index, to: mdRe.lastIndex, month: +m[1], day: +m[2] });
    }
    var bareRe = /[~\-–]\s*(\d{1,2})(?![\d.:])(?!\s*시)/g;
    while ((m = bareRe.exec(text)) !== null) {
      if (taken(m.index)) continue;
      var prev = null;
      for (var j = 0; j < tokens.length; j += 1) {
        if (tokens[j].at < m.index && (!prev || tokens[j].at > prev.at)) prev = tokens[j];
      }
      if (prev) tokens.push({ at: m.index, to: bareRe.lastIndex, month: prev.month, day: +m[1] });
    }
    if (!tokens.length) return ["", ""];
    tokens.sort(function (a, b) { return a.at - b.at; });
    var now = new Date();
    var year = now.getFullYear();
    var lo = null, hi = null;
    for (var k = 0; k < tokens.length; k += 1) {
      var t = tokens[k];
      if (t.year) year = t.year;
      else if (t.month < now.getMonth() + 1 - 6) year += 1;
      if (t.month < 1 || t.month > 12 || t.day < 1) continue;
      if (t.day > daysInMonth(year, t.month)) continue;
      var iso = year + "-" + pad2(t.month) + "-" + pad2(t.day);
      if (!lo || iso < lo) lo = iso;
      if (!hi || iso > hi) hi = iso;
    }
    if (!lo) return ["", ""];
    return [lo, hi];
  }

  function periodInMonth(item, month) {
    var range = periodRange(item);
    if (!range[0]) return false;
    return range[0].slice(0, 7) <= month && month <= range[1].slice(0, 7);
  }

  // v125: sled는 가이드(sled)와 같은 규칙(제목 규칙 + 명시 5곳), night-light는 오분류를 걷어 낸 명시 33곳.
  var SEASON_MATCH = {
    sled: function (item) { return !!item && (SLED_RE.test(String(item.title || "")) || !!SLED_EXTRA_SET[String(item.id || "")]); },
    christmas: function (item) { return /크리스마스|산타|트리/.test(String(item && item.title || "")); },
    "night-light": function (item) { return !!item && !!NIGHT_LIGHT_SET[String(item.id || "")]; },
    january: function (item) { return item ? periodInMonth(item, "2027-01") : false; },
    upcoming: function (item) { return !!item && item.status === "soon"; },
    weekend: function (item) { return !!item && item.status === "live"; },
    spring: function (item) { return /벚꽃|봄꽃|튤립|유채/.test(String(item && item.title || "")); }
  };

  function seasonMatch(item, key) {
    var fn = SEASON_MATCH[String(key == null ? "" : key)];
    return fn ? !!fn(item) : false;
  }

  function seasonCount(items, key) {
    var list = Array.isArray(items) ? items : [];
    var n = 0;
    for (var i = 0; i < list.length; i += 1) if (seasonMatch(list[i], key)) n += 1;
    return n;
  }

  // 오늘 날짜 기준으로 지금 띄울 시즌 칩 [{key, emoji, label, href, count}] — 최대 5개.
  function seasonChips(items, today) {
    var now = today instanceof Date && !isNaN(today.getTime()) ? today : new Date();
    var day = todayIso(now);
    var out = [];
    for (var i = 0; i < SEASON_CHIPS.length && out.length < SEASON_MAX; i += 1) {
      var c = SEASON_CHIPS[i];
      if (!c.always) {
        if (c.from && day < c.from) continue;
        if (c.to && day > c.to) continue;
      }
      var count = seasonCount(items, c.key);
      if (count < (c.min || 5)) continue;
      out.push({ key: c.key, emoji: c.emoji, label: c.label, href: c.href, count: count });
    }
    return out;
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
  // v98: 설명·괄호 속 다른 행사 날짜를 종료일로 오인하지 않게, 괄호 밖 '·'·','로 나눈 첫 조각과
  //      날짜로 시작하는 이어지는 조각("12.18~20", "18~20")만 기간으로 본다.
  //      예) "2026.12.24(목) 하루 · ... 연계 메리 한빛 크리스마스는 12.25 17:30~21:00" → 12.24
  //          "2026.12.6~연말(...), 공원 10:00~22:00, 윈터마켓·퍼레이드 12.11~13" → 12.31(연말)
  //      끝을 날짜로 적지 않은 기간("~폐장 시까지", "~동계시즌", "종료일 미정")은 null(마감 없음).
  //      데이터가 periodEnd("YYYY-MM-DD")를 따로 적어 두면 그것을 우선한다.
  function endDate(item, today) {
    if (!item) return null;
    var override = String(item.periodEnd || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(override)) {
      var oy = +override.slice(0, 4), om = +override.slice(5, 7), od = +override.slice(8, 10);
      if (om >= 1 && om <= 12 && od >= 1 && od <= daysInMonth(oy, om)) return { year: oy, month: om, day: od };
    }
    var text = String(item.period != null ? item.period : "").replace(/\s+/g, " ");
    if (!text) return null;
    var now = today instanceof Date ? today : new Date();
    var fullRe = /(20\d{2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/g;
    var mdRe = /(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/g;
    // "2026.12.11~13"처럼 일만 적힌 마지막 날.
    // 뒤에 '시'가 붙은 숫자는 날짜가 아니라 시각이다 — "간식 부스 13~18시"의 18 을 12월 18일로 읽지 않는다.
    var bareRe = /[~\-–]\s*(\d{1,2})(?![\d.:])(?!\s*시)/g;

    function stripParens(s) {
      var out = s;
      for (var k = 0; k < 3; k += 1) out = out.replace(/\([^()]*\)/g, " ");
      return out;
    }
    function tokensOf(s) {
      var list = [], m;
      fullRe.lastIndex = 0;
      while ((m = fullRe.exec(s)) !== null) list.push({ at: m.index, to: fullRe.lastIndex, year: +m[1], month: +m[2], day: +m[3] });
      var taken = function (at) {
        for (var i = 0; i < list.length; i += 1) if (at >= list[i].at && at < list[i].to) return true;
        return false;
      };
      mdRe.lastIndex = 0;
      while ((m = mdRe.exec(s)) !== null) {
        if (taken(m.index)) continue;
        list.push({ at: m.index, to: mdRe.lastIndex, month: +m[1], day: +m[2] });
      }
      bareRe.lastIndex = 0;
      while ((m = bareRe.exec(s)) !== null) {
        if (taken(m.index)) continue;
        var prev = null;
        for (var j = 0; j < list.length; j += 1) if (list[j].at < m.index && (!prev || list[j].at > prev.at)) prev = list[j];
        if (prev) list.push({ at: m.index, to: bareRe.lastIndex, month: prev.month, year: prev.year, day: +m[1] });
        else list.push({ at: m.index, to: bareRe.lastIndex, month: 0, day: +m[1], carry: true });
      }
      list.sort(function (a, b) { return a.at - b.at; });
      return list;
    }

    // 괄호 밖 '·'·','로 기간을 조각낸다(괄호 안 구분자는 자르지 않는다).
    var segs = [], depth = 0, start = 0;
    for (var i = 0; i < text.length; i += 1) {
      var ch = text.charAt(i);
      if (ch === "(" || ch === "[") depth += 1;
      else if ((ch === ")" || ch === "]") && depth > 0) depth -= 1;
      else if (depth === 0 && (ch === "·" || ch === "," || ch === ";")) {
        segs.push(text.slice(start, i));
        start = i + 1;
      }
    }
    segs.push(text.slice(start));

    var tokens = [];
    var carryMonth = 0, carryYear = 0;
    for (var s = 0; s < segs.length; s += 1) {
      var seg = segs[s];
      var trimmed = seg.replace(/^\s+|\s+$/g, "");
      if (!trimmed) continue;
      var main = stripParens(seg);
      var mainTokens = tokensOf(main);
      var segTokens = mainTokens;
      if (s === 0) {
        var lastTo = mainTokens.length ? mainTokens[mainTokens.length - 1].to : 0;
        var tail = main.slice(lastTo);
        if (mainTokens.length <= 1 && /[~\-–]\s*$/.test(main.replace(/\s+$/, ""))) {
          // "2026.12.7 ~ (12.21~2027.1.31 ...)"처럼 범위가 괄호 안에 이어지는 경우
          segTokens = tokensOf(seg);
        } else if (mainTokens.length === 1 && /[~\-–]\s*[^\d\s]/.test(tail) && !/연말/.test(tail)) {
          // "2026.11.20 ~ 폐장 시까지" / "~ 동계시즌" / "~ 종료일 미정" → 끝 날짜를 모른다.
          return null;
        }
      } else {
        // 이어지는 조각은 날짜로 시작할 때만 기간의 일부로 본다("12.18~20", "18~20").
        if (!/^\d/.test(trimmed)) continue;
      }
      if (!segTokens.length) continue;
      // 이어지는 조각의 "18~20"처럼 월 없는 토큰은 앞 조각의 월을 이어받는다.
      for (var k = 0; k < segTokens.length; k += 1) {
        if (segTokens[k].carry) {
          segTokens[k].month = carryMonth;
          segTokens[k].year = carryYear || 0;
          delete segTokens[k].carry;
        }
      }
      if (s === 0 && /연말/.test(main)) {
        var lastT = segTokens[segTokens.length - 1];
        segTokens.push({ at: 1e9, to: 1e9 + 1, year: lastT.year || 0, month: 12, day: 31 });
      }
      for (var q = 0; q < segTokens.length; q += 1) {
        tokens.push({
          at: tokens.length, to: tokens.length + 1,
          year: segTokens[q].year, month: segTokens[q].month, day: segTokens[q].day
        });
        if (segTokens[q].month) {
          carryMonth = segTokens[q].month;
          if (segTokens[q].year) carryYear = segTokens[q].year;
        }
      }
    }
    if (!tokens.length) return null;
    var best = null, prevDate = null;
    for (var t2 = 0; t2 < tokens.length; t2 += 1) {
      var tok = tokens[t2];
      if (tok.month < 1 || tok.month > 12 || tok.day < 1) continue;
      var y;
      if (tok.year) {
        y = tok.year;
      } else {
        // 연도가 없는 날짜는 앞 날짜(없으면 오늘)에 가장 가까운 해로 읽는다(12월의 '1.4'는 내년, 1월 뒤의 '12.20'은 지난해).
        var ref = prevDate || new Date(now.getFullYear(), now.getMonth(), now.getDate());
        var baseY = ref.getFullYear();
        y = baseY;
        var bestDiff = Infinity;
        for (var dy = -1; dy <= 1; dy += 1) {
          var cy = baseY + dy;
          if (tok.day > daysInMonth(cy, tok.month)) continue;
          var diff = Math.abs(new Date(cy, tok.month - 1, tok.day).getTime() - ref.getTime());
          if (diff < bestDiff) { bestDiff = diff; y = cy; }
        }
      }
      if (tok.day > daysInMonth(y, tok.month)) continue;
      var d = new Date(y, tok.month - 1, tok.day);
      prevDate = d;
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
  /* v134: 휴관일 문장을 요일·날짜 토큰으로 읽는다(v133 7개 팀 점검 TOP5-1).
   *  - 예전 규칙은 "1월 1일" 글자와 "월·화 휴관"처럼 요일이 바로 붙은 짧은 목록만 읽어
   *    "1/1·1.1·신정"과 "매주 월요일·1월 1일·설·추석 당일 휴관" 같은 나열형, "휴무: 매주 월요일 / …",
   *    "휴장"을 놓쳤고 "휴무 없음" 같은 부정문도 구분하지 못했다.
   *  - 휴관/휴무/휴장/휴실 낱말마다 그 앞 목록(또는 "휴무: …" 뒤 목록)을 잘라 오늘이 그 목록의 요일·날짜인지 본다.
   *    "1.1 정상", "(2.8 제외)", "특별개장 1.1", "첫째·마지막 월요일" 같은 조건도 지킨다. */
  function closedToday(item, today) {
    var text = String(item && item.period ? item.period : "");
    if (!/휴관|휴무|휴장|휴실/.test(text)) return false;
    var now = today instanceof Date ? today : new Date();
    var names = ["일", "월", "화", "수", "목", "금", "토"];
    var wd = now.getDay();
    var todayName = names[wd];
    var month = now.getMonth() + 1;
    var day = now.getDate();
    var year = now.getFullYear();
    // 오늘 날짜가 "정상 개장·제외"로 적혀 있으면(예: "1.1 정상", "2.8 제외", "특별개장 1.1", "1월 1일은 13:00 개장") 휴관이 아니다.
    if (dateIsException(text, month, day)) return false;
    // "휴관은 4~9월만(겨울에는 월요일도 개관)" — 그 달이 아니면 요일 휴관은 없다.
    var seasonOnly = false;
    var sl = /휴관은\s*(\d{1,2})\s*~\s*(\d{1,2})\s*월만/.exec(text);
    if (sl) seasonOnly = !(month >= Number(sl[1]) && month <= Number(sl[2]));

    var kwRe = /휴관|휴무|휴장|휴실/g;
    var m;
    while ((m = kwRe.exec(text)) !== null) {
      var afterWord = text.slice(m.index + m[0].length);
      var after = afterWord.slice(0, 24);
      // "휴무 없음", "휴장일 없음" — 쉬는 날이 없다는 말.
      if (/^\s*일?\s*(?:은|는|이)?\s*없/.test(after)) continue;
      // "공식 확인", "전화 문의", "안내가 달라요", "상이" — 아직 확정되지 않은 안내는 휴관일로 단정하지 않는다.
      if (/^\s*일?\s*(?:은|는)?\s*[^·\n]{0,10}(?:확인|문의|달라요|상이)/.test(after)) continue;

      // ① "휴무: 매주 월요일 / 1월 1일" · "휴관일 1월 1일…" 처럼 낱말 뒤에 목록이 오는 꼴
      var fwd = /^일?\s*[:：]\s*/.exec(afterWord);
      if (!fwd) {
        var wm = /^일[ \t]+/.exec(afterWord);
        if (wm && /^(?:매주|매월|매달|매년|매일|주말|평일|[일월화수목금토](?:요일)?|\d{1,2}\s*(?:월|[./])|설|추석|명절|신정|원단|공휴일|법정)/.test(afterWord.slice(wm[0].length))) fwd = wm;
      }
      if (fwd) {
        var rest = afterWord.slice(fwd[0].length);
        var stop = rest.search(/※|\(|（|\n| · /);
        var fList = stop >= 0 ? rest.slice(0, stop) : rest;
        if (listClosesToday(fList, wd, todayName, month, day, year, seasonOnly, true)) return true;
        continue;
      }
      // ② 목록이 낱말 앞에 오는 꼴: 닫힌 괄호 안은 지우고, "둘째, 넷째 월요일"의 쉼표는 붙여 둔다.
      var list = contextBefore(text, m.index);
      if (listClosesToday(list, wd, todayName, month, day, year, seasonOnly, false)) return true;
    }
    return false;
  }

  // 오늘 날짜가 "정상·개장·제외"로 적혀 있는가("1.1 정상", "2.8 제외", "특별개장 1.1", "1월 1일은 13:00 개장").
  function dateIsException(text, month, day) {
    var forms = [
      month + "\\s*\\.\\s*" + day + "(?![\\d.])",
      month + "\\s*\\/\\s*" + day + "(?![\\d\\/])",
      month + "\\s*월\\s*" + day + "\\s*일"
    ];
    for (var i = 0; i < forms.length; i += 1) {
      var d = "(?:^|[^\\d.\\/])" + forms[i];
      if (new RegExp(d + "\\s*(?:은|는|도)?\\s*(?:\\d{1,2}\\s*:\\s*\\d{2}\\s*(?:부터\\s*)?)?(?:특별\\s*)?(?:정상|개장|개관|운영|제외)").test(text)) return true;
      if (new RegExp("(?:특별\\s*개장|정상\\s*운영|정상\\s*개장|정상|개장|개관|제외)\\s*" + forms[i]).test(text)) return true;
    }
    return false;
  }

  // 휴관 낱말 앞의 목록 글자를 모은다. 괄호 안이면 여는 괄호에서 멈추고, 괄호 밖이면 닫힌 괄호 내용은 지운다.
  function contextBefore(text, k) {
    var i = k, depth = 0, out = [], n = 0;
    while (i > 0 && n < 72) {
      var ch = text.charAt(i - 1);
      if (ch === ")" || ch === "）") { depth += 1; i -= 1; continue; }
      if (ch === "(" || ch === "（") {
        if (depth > 0) { depth -= 1; i -= 1; continue; }
        break;
      }
      if (depth === 0) {
        if (ch === "※" || ch === "\n" || ch === ";") break;
        out.push(ch);
        n += 1;
      } else if (ch === "·" || ch === "/" || ch === "," || ch === " ") {
        out.push(" ");
        n += 1;
      }
      i -= 1;
    }
    var s = out.reverse().join("");
    // 쉼표는 보통 앞 문장과 휴관 목록을 가른다("…, 월 휴관"). 다만 "둘째, 넷째 월요일"처럼 몇째 요일 목록 안의 쉼표는 자르지 않는다.
    var cut = s.lastIndexOf(",");
    while (cut >= 0) {
      var head = s.slice(0, cut).replace(/\s+$/, "");
      if (/(?:첫째|둘째|셋째|넷째|다섯째|마지막)(?:\s*주)?$/.test(head)) cut = s.lastIndexOf(",", cut - 1);
      else break;
    }
    if (cut >= 0) s = s.slice(cut + 1);
    return s.trim();
  }

  // 이 글자에 오늘 날짜가 적혀 있는가 — "1월 1일" · "1/1" · "1.1" · (1월 1일이면) 신정·원단.
  function dateTokenHit(s, month, day) {
    if (!s) return false;
    var mm = String(month), dd = String(day);
    if (new RegExp("(?:^|[^\\d])" + mm + "\\s*월\\s*" + dd + "\\s*일").test(s)) return true;
    if (new RegExp("(?:^|[^\\d\\/])" + mm + "\\s*\\/\\s*" + dd + "(?![\\d\\/])").test(s)) return true;
    if (new RegExp("(?:^|[^\\d.])" + mm + "\\s*\\.\\s*" + dd + "(?![\\d.])").test(s)) return true;
    if (month === 1 && day === 1 && /신정|원단|새해\s*첫\s*날/.test(s)) return true;
    return false;
  }

  // 요일 앞에 "매월 마지막·매달 셋째 주·둘째, 넷째·12월 둘째" 같은 조건이 붙으면 오늘의 몇째 주·그 달인지도 본다.
  function weekdayQualifierOk(s, start, month, day, year) {
    var pre = s.slice(Math.max(0, start - 18), start);
    var q = /(?:(\d{1,2})\s*월\s*)?((?:(?:첫째|둘째|셋째|넷째|다섯째|첫|둘|셋|넷|다섯|마지막)(?:\s*주)?\s*,\s*)*(?:첫째|둘째|셋째|넷째|다섯째|첫|둘|셋|넷|다섯|마지막)(?:\s*주)?\s*)?$/.exec(pre);
    if (!q) return true;
    if (q[1] && Number(q[1]) !== month) return false;
    if (!q[2]) return true;
    var words = q[2].match(/첫째|둘째|셋째|넷째|다섯째|마지막|첫|둘|셋|넷|다섯/g) || [];
    var nth = Math.floor((day - 1) / 7) + 1;
    var isLast = day + 7 > daysInMonth(year, month);
    var map = { "첫째": 1, "첫": 1, "둘째": 2, "둘": 2, "셋째": 3, "셋": 3, "넷째": 4, "넷": 4, "다섯째": 5, "다섯": 5 };
    for (var i = 0; i < words.length; i += 1) {
      if (words[i] === "마지막" && isLast) return true;
      if (map[words[i]] === nth) return true;
    }
    return false;
  }

  // 요일 뒤에 목록 구분자·휴관 낱말이 이어지는가("월·화", "월 휴관"은 맞고 "화~일 10:00", "수요일 연장"은 아니다).
  function weekdayTailOk(tail) {
    if (!/^\s*(?:[·,\/)~]|$|및|와|과|또는|휴관|휴무|휴장|휴실|정기\s*휴|임시\s*휴|은\s*휴|는\s*휴|만\s*휴)/.test(tail)) return false;
    // 뒤에 시간("09:30~17:30")이 이어지면 그 요일은 운영 요일이지 휴관 요일이 아니다("월~금·일 09:30~17:30").
    if (/\d{1,2}\s*:\s*\d{2}/.test(tail)) return false;
    return true;
  }

  // 휴관 목록 글자 하나가 오늘을 휴관일로 만드는가.
  function listClosesToday(s, wd, todayName, month, day, year, skipWeekday, allowWeekend) {
    if (!s) return false;
    if (dateTokenHit(s, month, day)) return true;
    if (month === 1 && day === 1) {
      // 1월 1일은 법정 공휴일 — 휴관 목록에 "공휴일"이 있으면 쉬는 날이다("공휴일 다음날"·운영 시간이 뒤에 붙은 목록은 뺀다).
      var holRe = /(?:법정\s*|국가지정\s*|임시\s*)?공휴일/g, hm;
      while ((hm = holRe.exec(s)) !== null) {
        if (weekdayTailOk(s.slice(hm.index + hm[0].length))) return true;
      }
    }
    if (allowWeekend && /주말/.test(s) && (wd === 0 || wd === 6)) return true;
    if (skipWeekday) return false;

    // 1) 전체 이름(월요일)
    var fullRe = /([일월화수목금토])요일/g, fm;
    while ((fm = fullRe.exec(s)) !== null) {
      if (fm[1] !== todayName) continue;
      if (!weekdayTailOk(s.slice(fm.index + 3))) continue;
      if (weekdayQualifierOk(s, fm.index, month, day, year)) return true;
    }
    // 2) 짧은 요일 글자(월·화, 월 휴관) — 낱말 속 글자("1월", "당일", "매일")와 운영 시간("화~일 10:00")은 뺀다.
    var shortRe = /[일월화수목금토]/g, sm;
    while ((sm = shortRe.exec(s)) !== null) {
      var at = sm.index;
      var before = at === 0 ? "" : s.charAt(at - 1);
      var afterCh = s.charAt(at + 1);
      if (before && !/[\s·,\/(~]/.test(before)) continue;
      if (afterCh === "요") continue;
      // 범위("월~금")는 아래 3)에서 따로 본다.
      if (afterCh === "~" || afterCh === "-" || afterCh === "–") continue;
      if (afterCh !== "" && !/[\s·,\/)]/.test(afterCh)) continue;
      if (!weekdayTailOk(s.slice(at + 1))) continue;
      if (sm[0] !== todayName) continue;
      if (weekdayQualifierOk(s, at, month, day, year)) return true;
    }
    // 3) 요일 범위("월요일~수요일", "토~일요일", "화~수")
    var names = ["일", "월", "화", "수", "목", "금", "토"];
    var rangeRe = /([일월화수목금토])(?:요일)?\s*[~\-–]\s*([일월화수목금토])(?:요일)?/g, rm;
    while ((rm = rangeRe.exec(s)) !== null) {
      var st = rm.index;
      var prevCh = st === 0 ? "" : s.charAt(st - 1);
      if (prevCh && !/[\s·,\/(~]/.test(prevCh)) continue;
      if (!weekdayTailOk(s.slice(st + rm[0].length))) continue;
      var a = names.indexOf(rm[1]), b = names.indexOf(rm[2]);
      if (a < 0 || b < 0) continue;
      if (!weekdayQualifierOk(s, st, month, day, year)) continue;
      var span = (b - a + 7) % 7;
      var rel = (wd - a + 7) % 7;
      if (rel <= span) return true;
    }
    return false;
  }

  /* ───────── 🔥 인기·진행중 순 (거리순이 꺼졌을 때의 기본 정렬) ───────── */
  // 등록 순서(수기 목록에 넣은 순서) 대신, 지금 화면에서 '핫한' 곳이 위로 오게 한다.
  // 조회수 같은 숫자를 지어내지 않고 데이터에 실제로 있는 값만 센다:
  //   ① 운영 상태 — 진행 중(live) & 오늘 휴관 아님 > 곧 개막(soon) > 상시(regular) > 오늘 휴관·종료
  //   ② 실제 반응 — 공용 후기 개수·평균 별점, 예매 오픈 일정, 마감 임박(D-7 이내)
  //   ③ 알려진 곳·정보 충실도 — 대표 축제·랜드마크 목록(HOT_IDS), 사진, 공식 링크, 직접 정리한 아이 팁
  // ①이 ②·③보다 항상 크게 작동하도록 층(tier)으로 나누고, 같은 층 안에서만 ②·③을 더한다.
  var HOT_TIER = 1000;
  // 아직 개막 전이라도 14일 안에 열리고 예매가 열렸거나 이름이 알려진 '핫한 개막 임박' 행사는
  // 지금 갈 수 있는 층(tier 3)에서 이만큼만 낮춘 자리에 올린다 → 인지도 없는 진행 중 행사보다는 위,
  // 눈앞의 대표 진행 중 축제보다는 살짝 아래.
  var HOT_SOON_GAP = 300;
  var HOT_SOON_WINDOW = 14;
  // 전국적으로 아이와 많이 찾는 대표 축제·특별전·랜드마크. 실제 목록에 있는 id만 적는다(테스트가 확인).
  // TRUE_CORE는 '이름만으로도 사람이 몰리는' 곳 — 같은 진행 중 축제 안에서도 가장 앞에 둔다.
  var HOT_CORE = [
    "fest-seoul-lantern",            // 서울빛초롱축제
    "everland-christmas-wish-2026",  // 에버랜드 크리스마스 위시
    "lotteworld-cookierun-winter-2026", // 롯데월드 어드벤처
    "fest-busan-haeundae-light",     // 해운대 빛축제
    "fest-suncheon-garden-christmas",// 순천만국가정원
    "fest-gwanghwamun-market-2026",   // 광화문 마켓
    "fest-cheonggyecheon-light-2026", // 청계천의 빛
    "fest-gwangju-pokemon",          // 포켓몬 화석 박물관 특별전
    "fest-hwacheon-sancheoneo-2027", // 화천 산천어축제
    "seoul-nat-museum",              // 국립중앙박물관 어린이박물관
    "gwacheon-science",              // 국립과천과학관 유아체험관
    "gwacheon-grandpark-zoo",        // 서울대공원 동물원
    "seoul-coex-aquarium",           // 코엑스 아쿠아리움
    "seoul-childrens-grand-park-zoo" // 서울어린이대공원 동물원
  ];
  var HOT_MORE = [
    // 축제·특별전
    "tourapi-3073454",               // 서울라이트 광화문
    "tourapi-2640874",               // 서울라이트 DDP 겨울
    "fest-bonghwa-buncheon-santa-2026", // 한겨울 분천 산타마을 축제
    "fest-namwon-winter-fairy-2026",  // 남원겨울동화축제
    "fest-daegu-suseong-light",      // 수성빛예술제
    "fest-daegu-eworld-lightsup",    // 이월드 라이츠업
    "fest-busan-oncheoncheon-light-2026", // 온천천 빛축제
    "seoulland-christmas-2026",      // 서울랜드 겨울축제
    "fest-acc-winter",               // ACC 윈터 페스타
    "hangang-snow-sled-2026",        // 한강공원 눈썰매장
    "slp-childrens-hall-sled-2026",  // SLP 어린이회관 눈썰매장
    "fest-pyeongchang-trout-2027",   // 평창송어축제
    "fest-taebaeksan-snow-2027",     // 태백산 눈축제
    "fest-daegwallyeong-snow-2027",  // 대관령눈꽃축제
    "cheongyang-chilgapsan-ice-fountain", // 칠갑산 얼음분수축제
    "fest-kintex-boardgame-family-2027", // 코리아보드게임즈 패밀리 파크
    "countdown-busan-2027",        // 카운트다운 부산(수기 이관)
    // 상시 명소
    "seoul-nfm-kids",                // 국립민속박물관 어린이박물관
    "seoul-nat-childrens-science",   // 국립어린이과학관
    "seoul-lotteworld-aquarium",     // 롯데월드 아쿠아리움
    "gyeonggi-aquaplanet-ilsan",     // 아쿠아플라넷 일산
    "jeju-aquaplanet",               // 아쿠아플라넷 제주
    "busan-sealife",                 // 씨라이프 부산
    "seoul-sangsang",                // 서울상상나라
    "gyeonggi-jobworld",             // 한국잡월드
    "gwangju-science",               // 국립광주과학관 유아놀이터
    "busan-science",                 // 국립부산과학관 새싹누리관
    "daejeon-science",               // 국립중앙과학관 꿈아띠체험관
    "seocheon-nie-ecorium"           // 국립생태원 에코리움
  ];
  var HOT_WEIGHT = {};
  HOT_CORE.forEach(function (id) { HOT_WEIGHT[id] = 280; });
  HOT_MORE.forEach(function (id) { HOT_WEIGHT[id] = 200; });
  var HOT_IDS = HOT_CORE.concat(HOT_MORE);

  // 기간 첫 날짜로 개막까지 남은 날. 못 읽으면 null. (endInDays의 짝)
  function startInDays(item, today) {
    var text = String(item && item.period ? item.period : "");
    if (!text) return null;
    var now = today instanceof Date ? today : new Date();
    var year = 0, month = 0, day = 0;
    var m = text.match(/(20\d{2})\s*[.\-]\s*(\d{1,2})\s*[.\-]\s*(\d{1,2})/);
    if (m) {
      year = +m[1]; month = +m[2]; day = +m[3];
    } else {
      m = text.match(/^(\d{1,2})\s*[.\-]\s*(\d{1,2})/);
      if (!m) return null;
      month = +m[1]; day = +m[2];
    }
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year || 2000, month)) return null;
    if (!year) {
      // 연도를 안 적은 기간은 오늘에서 가장 가까운 쪽으로 읽는다(12월에 '1.9'는 내년).
      year = now.getFullYear();
      if (new Date(year, month - 1, day).getTime() < now.getTime() - 30 * 86400000) year += 1;
    }
    var start = new Date(year, month - 1, day);
    if (!isFinite(start.getTime())) return null;
    var base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((start.getTime() - base.getTime()) / 86400000);
  }

  // 예매 오픈까지 남은 날(한국 시계 기준 날짜 차이). 일정이 없으면 null.
  function bookingOpenInDays(item, nowMs) {
    var schedule = bookingOpenSchedule(item, nowMs);
    if (!schedule) return null;
    var now = isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    var open = icsKst(schedule.start);
    var today = icsKst(now);
    return Math.round((Date.UTC(open.y, open.m, open.d) - Date.UTC(today.y, today.m, today.d)) / 86400000);
  }

  // 아이 메모(kidTips) 중 실제 '팁'으로 읽히는 줄만. 전화번호·주소·연계 안내문은 뺀다.
  function usefulTips(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (raw) {
      var text = String(raw == null ? "" : raw).trim();
      if (text.length < 12) return;
      if (/^(문의|전화|위치|주소|오시는)[^:：\n]{0,8}[:：]/.test(text)) return;
      if (/^[\d\-\s]+$/.test(text)) return;
      if (/TourAPI|한국관광공사|실시간 연계|공식 안내에서 확인|네이버 지도·공식/.test(text)) return;
      out.push(text);
    });
    return out;
  }

  // 한 곳의 점수와 동점 처리용 값. 화면·테스트가 같은 함수를 쓴다.
  // opts: { now: Date, stats: { 장소ID: {count, ratingCount, ratingSum} } }
  function hotnessRow(item, opts) {
    var options = opts || {};
    var now = options.now instanceof Date ? options.now : (options.now != null ? new Date(options.now) : new Date());
    var stats = options.stats && typeof options.stats === "object" ? options.stats : {};
    var live = !!item && item.kind === "festival" && item.status === "live";
    var soon = !!item && item.kind === "festival" && item.status === "soon";
    var closed = !!item && closedToday(item, now);
    var end = item ? endInDays(item, now) : null;
    var ended = end !== null && end < 0;

    // ① 층: 지금 갈 수 있는 곳이 위, 오늘 휴관·끝난 곳이 아래.
    var tier = 1, rank = 2; // 상시 나들이(상태를 모르는 축제도 여기)
    if (live) { tier = 3; rank = 0; }
    else if (soon) { tier = 2; rank = 1; }
    if (ended) { tier = 0; rank = 4; }
    else if (closed) { tier = 0; rank = 3; }

    var score = tier * HOT_TIER;
    if (rank === 3) score -= 300;
    else if (rank === 4) score -= 600;

    var start = soon ? startInDays(item, now) : null;
    // v74 B2: 지난 한 번짜리 예매 오픈은 일정이 없는 것으로 본다(bookingOpenSchedule가 걸러 준다).
    var bookSchedule = item && item.bookingOpen ? bookingOpenSchedule(item, now) : null;

    if (tier > 0) {
      // ② 마감 임박 — 이번 주에 끝나는 진행 중·개막 축제는 먼저 보여 준다.
      if ((live || soon) && end !== null && end >= 0 && end <= 7) {
        score += end === 0 ? 150 : (end <= 3 ? 110 : 80);
      }
      // 개막 임박 — 전체 일정에서 '곧 열리는' 축제도 앞쪽에.
      if (soon && start !== null && start >= 0) {
        score += start === 0 ? 200 : (start <= 3 ? 160 : (start <= 7 ? 110 : (start <= 14 ? 70 : (start <= 30 ? 30 : 0))));
      }
      // 개막·예매 임박 핫 — 아직 개막 전이어도 화제성 있는 곳(예매 오픈이 잡혔거나 대표 목록 HOT_IDS)이
      // 14일 안에 열리면, 단순 진행 중 비인지 행사보다 위쪽에 함께 보이게 층을 끌어올린다.
      if (soon && start !== null && start >= 0 && start <= HOT_SOON_WINDOW && (bookSchedule || HOT_WEIGHT[String(item.id)])) {
        score += HOT_TIER - HOT_SOON_GAP;
      }
      // ② 실제 반응 — 공용 후기 개수(최대 8건까지)와 평균 별점.
      var stat = stats[item.id];
      var count = Number(stat && stat.count) || 0;
      if (count > 0) score += Math.min(count, 8) * 22;
      var avg = averageRating(stat);
      if (avg !== null && avg > 3.5) score += Math.round((avg - 3.5) * 40);
      // 예매 오픈이 잡혀 있으면 관심이 몰리는 곳, 오픈이 7일 안이면 더 위로.
      if (bookSchedule) {
        score += 60;
        var openIn = bookingOpenInDays(item, now);
        if (openIn !== null && openIn >= 0 && openIn <= 7) score += 60;
      }
      // ③ 알려진 곳·정보가 잘 갖춰진 곳.
      score += HOT_WEIGHT[String(item.id)] || 0;
      if (item.image) score += 30;
      if (item.url && !/^https?:\/\/(search\.|m\.)?(naver|daum)\./i.test(String(item.url))) score += 10;
      score += Math.min(usefulTips(item.kidTips).length, 3) * 15;
      if (usefulTips(item.parkingTips).length) score += 10;
    }

    return { score: score, rank: rank, end: end, start: start };
  }

  // 한 곳의 점수(정렬 기준). 테스트·설명용으로 따로 연다.
  function hotnessScore(item, opts) {
    return hotnessRow(item, opts).score;
  }

  // 점수 높은 순 → (동점) 상태 → 마감 임박 → 이름 → 원래 순서.
  function sortByHotness(items, opts) {
    var options = opts || {};
    var list = Array.isArray(items) ? items : [];
    var rows = list.map(function (item, at) {
      return { item: item, at: at, row: hotnessRow(item, options) };
    });
    rows.sort(function (a, b) {
      if (a.row.score !== b.row.score) return b.row.score - a.row.score;
      if (a.row.rank !== b.row.rank) return a.row.rank - b.row.rank;
      var ea = a.row.end === null ? 99999 : a.row.end;
      var eb = b.row.end === null ? 99999 : b.row.end;
      if (ea !== eb) return ea - eb;
      var ta = String((a.item && a.item.title) || "");
      var tb = String((b.item && b.item.title) || "");
      var byName = ta.localeCompare(tb, "ko");
      return byName !== 0 ? byName : a.at - b.at;
    });
    return rows.map(function (row) { return row.item; });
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

  /* ───────── 다녀온 기록 · 백업/복원 ─────────
   * 화면(index.html)이 localStorage에 장소별 {날짜, 한 줄 메모}를 남기고,
   * 여기서는 값 다듬기·정렬·날짜 표기·백업 JSON 만들기/읽기/합치기만 한다.
   * 전부 순수 함수라 tests/verify.py가 그대로 돌려 볼 수 있다.
   */
  var VISIT_NOTE_MAX = 60;
  var BACKUP_APP = "airang-polzzak";
  var BACKUP_VERSION = 1;
  var VISIT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  // "YYYY-MM-DD"만 받고, 달력에 없는 날(2월 30일)은 없는 것으로 본다.
  function visitDateParts(value) {
    var text = String(value == null ? "" : value).trim();
    if (!VISIT_DATE_RE.test(text)) return null;
    var y = Number(text.slice(0, 4));
    var m = Number(text.slice(5, 7));
    var d = Number(text.slice(8, 10));
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    var date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return { y: y, m: m, d: d, date: date };
  }

  function todayIso(now) {
    var d = now instanceof Date && !isNaN(now.getTime()) ? now : new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function normalizeVisitDate(value, fallback) {
    var text = String(value == null ? "" : value).trim();
    if (visitDateParts(text)) return text;
    var fb = String(fallback == null ? "" : fallback).trim();
    if (visitDateParts(fb)) return fb;
    return todayIso(null);
  }

  // 메모는 한 줄로 접어 60자까지. 줄바꿈·탭은 공백 하나로.
  function normalizeVisitNote(value) {
    return cleanLine(value, VISIT_NOTE_MAX);
  }

  function visitDayTag(date, today) {
    var a = visitDateParts(date);
    var b = visitDateParts(today || todayIso(null));
    if (!a || !b) return "";
    var diff = Math.round((b.date.getTime() - a.date.getTime()) / 86400000);
    if (diff === 0) return "오늘";
    if (diff === 1) return "어제";
    return "";
  }

  function visitDateLabel(date) {
    var parts = visitDateParts(date);
    if (!parts) return "";
    return parts.y + "년 " + parts.m + "월 " + parts.d + "일 (" + WEEKDAYS[parts.date.getUTCDay()] + ")";
  }

  // 카드·목록에 붙는 짧은 날짜: 같은 해면 "12.12", 다른 해면 "2025.12.12"
  function visitShortDate(date, today) {
    var parts = visitDateParts(date);
    if (!parts) return "";
    var base = visitDateParts(today || todayIso(null));
    var md = pad2(parts.m) + "." + pad2(parts.d);
    if (base && base.y === parts.y) return md;
    return parts.y + "." + md;
  }

  function normalizeVisitRow(row) {
    if (!row || typeof row !== "object") return null;
    var id = String(row.id == null ? "" : row.id).trim();
    var date = String(row.date == null ? "" : row.date).trim();
    if (!id || !visitDateParts(date)) return null;
    return { id: id, date: date, note: normalizeVisitNote(row.note), at: String(row.at == null ? "" : row.at) };
  }

  // 최신 날짜 먼저. 같은 날이면 나중에 저장한 것(at) 먼저.
  function sortVisits(rows) {
    var list = [];
    (Array.isArray(rows) ? rows : []).forEach(function (row) {
      var clean = normalizeVisitRow(row);
      if (clean) list.push(clean);
    });
    list.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      var at = String(a.at || "");
      var bt = String(b.at || "");
      if (at !== bt) return at < bt ? 1 : -1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return list;
  }

  function idList(value) {
    var seen = {};
    var out = [];
    (Array.isArray(value) ? value : []).forEach(function (id) {
      var text = String(id == null ? "" : id).trim();
      if (!text || seen[text]) return;
      seen[text] = true;
      out.push(text);
    });
    return out;
  }

  function backupFileName(date) {
    return "airang-polzzak-backup-" + normalizeVisitDate(date, todayIso(null)) + ".json";
  }

  function buildBackup(input) {
    var src = input || {};
    var visits = sortVisits(src.visits).map(function (row) {
      return { id: row.id, date: row.date, note: row.note };
    });
    return {
      app: BACKUP_APP,
      version: BACKUP_VERSION,
      exportedAt: String(src.exportedAt == null ? "" : src.exportedAt),
      favorites: idList(src.favorites),
      bookmarks: idList(src.bookmarks),
      visits: visits
    };
  }

  // 잘못된 파일은 ok:false와 사람이 읽을 이유를 돌려준다(화면은 그 문구만 띄운다).
  function parseBackup(text) {
    var raw = String(text == null ? "" : text).trim();
    if (!raw) return { ok: false, error: "파일이 비어 있어요." };
    var data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      return { ok: false, error: "백업 파일(JSON)이 아니에요." };
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { ok: false, error: "아이랑폴짝 백업 파일 모양이 아니에요." };
    }
    if (data.app !== undefined && String(data.app) !== BACKUP_APP) {
      return { ok: false, error: "아이랑폴짝 백업 파일이 아니에요." };
    }
    var favorites = idList(data.favorites);
    var bookmarks = idList(data.bookmarks);
    var visits = sortVisits(data.visits);
    if (!favorites.length && !bookmarks.length && !visits.length) {
      return { ok: false, error: "복원할 기록이 없어요." };
    }
    return { ok: true, data: { favorites: favorites, bookmarks: bookmarks, visits: visits } };
  }

  // 지금 기록(current)에 백업(incoming)을 합친다. 이미 있는 것은 지우지 않는다.
  // - 찜·예매 찜: 없는 것만 더한다.
  // - 다녀온 기록: 같은 장소가 이미 있으면 날짜는 그대로 두고, 비어 있던 메모만 채운다.
  function mergeBackup(current, incoming) {
    var cur = current || {};
    var add = incoming || {};
    var favorites = idList(cur.favorites);
    var bookmarks = idList(cur.bookmarks);
    var visits = {};
    sortVisits(cur.visits).forEach(function (row) { visits[row.id] = row; });
    var added = { favorites: 0, bookmarks: 0, visits: 0 };
    var noted = 0;
    idList(add.favorites).forEach(function (id) {
      if (favorites.indexOf(id) < 0) { favorites.push(id); added.favorites += 1; }
    });
    idList(add.bookmarks).forEach(function (id) {
      if (bookmarks.indexOf(id) < 0) { bookmarks.push(id); added.bookmarks += 1; }
    });
    sortVisits(add.visits).forEach(function (row) {
      var have = visits[row.id];
      if (!have) { visits[row.id] = row; added.visits += 1; return; }
      if (!have.note && row.note && have.date === row.date) { have.note = row.note; noted += 1; }
    });
    return {
      favorites: favorites,
      bookmarks: bookmarks,
      visits: sortVisits(Object.keys(visits).map(function (id) { return visits[id]; })),
      added: added,
      noted: noted
    };
  }

  /* ───────── 📊 익명 방문·장소 열람 집계 (page_views) ───────── */
  // 무엇을: 앱을 연 횟수(visit)와 어떤 장소를 열어 봤는지(place_view).
  // 누가: 이 기기에만 두는 짧은 무작위 ID 하나. 이름·번호·IP는 보내지 않는다.
  // 어디서: 공유 링크의 utm_source와 넘어온 사이트 이름(referrer host)만.
  // 표가 아직 없거나(404) 네트워크가 끊겨도 조용히 끝난다 — 화면은 이 집계를 기다리지도, 읽지도 않는다.
  var VISITOR_KEY = "kidapp_vid_v1";
  var VISIT_SESSION_KEY = "kidapp_pv_visit_v1";
  var PLACES_SESSION_KEY = "kidapp_pv_places_v1";
  var RECENT_KEY = "kidapp_pv_recent_v1"; // v92: 같은 기기에서 15초 안 같은 줄 중복 전송 방지(assets/track.js 와 같은 이름)
  var RECENT_MS = 15000;
  var NOTRACK_KEY = "kidapp_notrack_v1"; // "1"이면 이 기기는 집계에서 뺀다(내 폰)
  var VISITOR_MAX = 40; // supabase/schema.sql 의 visitor_id check 와 같은 값
  var UTM_MAX = 40;
  var REFERRER_MAX = 80;
  var VISITOR_LEN = 20;
  var PLACES_KEEP = 60; // 한 탭에서 기억할 장소 수(중복 기록만 막는다. 서버로는 안 보낸다)
  // 0/o, 1/l처럼 헷갈리는 글자는 뺀다(사람이 읽을 일은 없지만 로그에서 덜 틀린다).
  var VISITOR_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
  // v104: 커스텀 도메인으로 이전. 옛 깃허브 페이지 주소에서 넘어온 유입도 내 주소로 친다.
  var OWN_HOSTS = ["airangpolzzak.kr", "www.airangpolzzak.kr", "airang-kr.github.io"];
  // 봇·크롤러·링크 미리보기·자동화 브라우저 UA(v92 · v122 검색봇 추가: Google-InspectionTool·AdsBot·NaverBot·Daum·DuckDuckBot·Slurp·YandexBot·Applebot·일반 *bot 패턴). assets/track.js 와 같은 식이다.
  // ⚠️ Instagram·Barcelona(스레드)·KAKAOTALK 인앱 브라우저는 실제 사용자이므로 넣지 않는다.
  var BOT_UA_RE = /(?:Googlebot|Google-InspectionTool|AdsBot|bingbot|NaverBot|Yeti|Daumoa|Daum|DuckDuckBot|Slurp|Baiduspider|YandexBot|Applebot|Bytespider|facebookexternalhit|Facebot|Meta-ExternalAgent|meta-externalfetcher|Twitterbot|LinkedInBot|Slackbot|Discordbot|TelegramBot|WhatsApp|kakaotalk-scrap|HeadlessChrome|Playwright|Puppeteer|Selenium|PhantomJS|Lighthouse|AhrefsBot|SemrushBot|crawler|spider|(?:[a-z0-9_.-]+bot)(?:[\/\s;:)\-]|$))/i;
  // 한 칸 정리: 제어문자·줄바꿈은 공백으로, 앞뒤 공백 제거, 길이 제한.
  function trackText(value, max) {
    var text = String(value == null ? "" : value)
      .replace(/[\x00-\x1f\x7f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text.length > max) text = text.slice(0, max);
    return text;
  }

  function trackDecode(text) {
    var raw = String(text == null ? "" : text);
    try { return decodeURIComponent(raw.replace(/\+/g, " ")); } catch (err) { return raw; }
  }

  // 주소의 쿼리에서 이름 하나를 그대로 읽는다(없으면 "").
  function trackQuery(search, name) {
    var raw = String(search == null ? "" : search).replace(/^[?#]+/, "");
    if (!raw) return "";
    var want = String(name == null ? "" : name);
    var parts = raw.split("&");
    for (var i = 0; i < parts.length; i += 1) {
      var pair = parts[i];
      if (!pair) continue;
      var eq = pair.indexOf("=");
      var key = eq < 0 ? pair : pair.slice(0, eq);
      if (trackDecode(key) !== want) continue;
      return trackDecode(eq < 0 ? "" : pair.slice(eq + 1));
    }
    return "";
  }

  // 공유 링크에 붙여 둔 utm_source만 읽는다(?utm_source=... · 40자). 없으면 "".
  function trackUtm(search) {
    return trackText(trackQuery(search, "utm_source"), UTM_MAX);
  }

  // 자동화 브라우저(webdriver)이거나 봇·크롤러·미리보기 UA면 true (v92 · v122 검색봇 추가).
  function trackIsBotOrAutomation(nav) {
    var navigator_ = nav !== undefined ? nav : (typeof navigator !== "undefined" ? navigator : null);
    if (!navigator_) return false;
    try {
      if (navigator_.webdriver === true) return true;
      var ua = String(navigator_.userAgent || "");
      // v122: 'CUBOT' 휴대폰 이름처럼 사람 UA의 기기 이름에 들어 있는 'bot'은 봇으로 보지 않는다.
      if (/cubot/i.test(ua)) ua = ua.replace(/cubot/ig, " ");
      return !!ua && BOT_UA_RE.test(ua);
    } catch (err) { return false; }
  }

  function trackNowMs() {
    try { return typeof Date !== "undefined" && Date.now ? Number(Date.now()) : new Date().getTime(); }
    catch (err) { return 0; }
  }

  // 같은 기기에서 같은 줄(visit|장소ID)을 RECENT_MS 안에 또 보내려 하면 true (v92).
  // 보내기로 정한 순간 시각을 RECENT_KEY 에 남긴다. 저장이 막혀 있으면 막지 않는다.
  function trackRecentBlocked(store, eventType, placeId) {
    var key = String(eventType || "visit") + "|" + String(placeId || "");
    var now = trackNowMs();
    var map = {};
    try {
      var raw = trackRead(store, RECENT_KEY);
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
      trackWrite(store, RECENT_KEY, JSON.stringify(kept));
    }
    return false;
  }

  // ?notrack=1|true → 이 기기를 집계에서 뺀다("1"), ?notrack=0|false → 다시 켠다("0"), 그 밖은 "".
  function trackNotrackValue(text) {
    var value = String(text == null ? "" : text).trim().toLowerCase();
    if (value === "1" || value === "true") return "1";
    if (value === "0" || value === "false") return "0";
    return "";
  }

  // ?check=1|true → 자동 점검 모드. assets/track.js 의 isCheck() 와 같은 규칙이다(v93).
  // 점검하면서 앱을 눌러도 page_views 에 한 줄도 남기지 않는다.
  function trackIsCheck(search) {
    var flag = String(trackQuery(search, "check") || "").trim().toLowerCase();
    return flag === "1" || flag === "true";
  }

  // 다른 사이트에서 넘어왔을 때 그 사이트 이름(host)만 남긴다.
  // 경로·검색어·내 도메인은 버린다(같은 앱 안 이동은 '유입'이 아니다).
  function trackReferrerHost(referrer, selfHost) {
    var raw = String(referrer == null ? "" : referrer).trim();
    if (!raw) return "";
    var match = /^[A-Za-z][A-Za-z0-9+.\-]*:\/\/([^\/?#]*)/.exec(raw);
    if (!match) return "";
    var host = String(match[1])
      .replace(/^[^@]*@/, "") // 아이디:비번@ 은 버린다
      .replace(/:\d+$/, "") // 포트는 버린다
      .replace(/\.+$/, "")
      .toLowerCase();
    if (!host) return "";
    var self = String(selfHost == null ? "" : selfHost).toLowerCase();
    if (self && host === self) return "";
    if (OWN_HOSTS.indexOf(host) > -1) return "";
    return trackText(host, REFERRER_MAX);
  }

  function trackRandomId(rand) {
    var next = typeof rand === "function" ? rand : Math.random;
    var id = "";
    for (var i = 0; i < VISITOR_LEN; i += 1) {
      var value = Number(next());
      if (!isFinite(value) || value < 0) value = 0;
      id += VISITOR_ALPHABET.charAt(Math.floor((value % 1) * VISITOR_ALPHABET.length));
    }
    return id;
  }

  // 이 기기에 저장된 방문자 ID를 다시 쓴다(없거나 모양이 깨졌으면 새로 만들어 저장).
  // 저장이 막힌 사생활 모드에서는 이 화면에서만 쓰는 ID를 돌려준다.
  var visitorMemory = "";
  function trackVisitorId(store, rand) {
    var seen = "";
    try { seen = store ? String(store.getItem(VISITOR_KEY) || "") : ""; } catch (err) { seen = ""; }
    if (/^[A-Za-z0-9]{16,40}$/.test(seen)) return seen;
    var made = trackRandomId(rand);
    if (!made) return visitorMemory;
    try {
      if (store) {
        store.setItem(VISITOR_KEY, made);
        return made;
      }
    } catch (err) { /* 저장 못 하면 아래 메모리 ID로 */ }
    if (!visitorMemory) visitorMemory = made;
    return visitorMemory;
  }

  function trackRead(store, key) {
    try { return store ? String(store.getItem(key) || "") : ""; } catch (err) { return ""; }
  }

  function trackWrite(store, key, value) {
    try { if (store) store.setItem(key, value); } catch (err) { /* 조용히 넘어간다 */ }
  }

  function trackRemove(store, key) {
    try { if (store) store.removeItem(key); } catch (err) { /* 조용히 넘어간다 */ }
  }

  // createTracker({ supabaseUrl, supabaseKey }) → { mode, visit(), placeView(id), isExcluded(), setExcluded(bool) }
  // visit()     : 이 탭에서 처음 한 번만 'visit'을 보낸다(sessionStorage로 새로고침 중복 방지).
  // placeView() : 장소를 열 때 'place_view'. 같은 탭에서 같은 장소는 한 번만.
  // 내 폰은 ?notrack=1 로 한 번 열어 두면 localStorage의 NOTRACK_KEY("1")로 계속 빠지고,
  // 그동안 visit·placeView는 아무것도 보내지 않고 { ok: false, skipped: "notrack" }로 바로 끝난다.
  // 둘 다 Promise<{ ok, reason? }> 로 끝나고 **절대 reject 하지 않는다**. 화면에서 .catch()도 필요 없다.
  function createTracker(opts) {
    var options = opts || {};
    var base = String(options.supabaseUrl || "").replace(/\/+$/, "");
    var anon = String(options.supabaseKey || "");
    var table = base + "/rest/v1/page_views";
    var send = options.fetch || (typeof fetch === "function"
      ? function (url, init) { return fetch(url, init); }
      : null);
    var local = options.storage !== undefined
      ? options.storage
      : (typeof localStorage !== "undefined" ? localStorage : null);
    var session = options.session !== undefined
      ? options.session
      : (typeof sessionStorage !== "undefined" ? sessionStorage : null);
    var search = options.search !== undefined
      ? options.search
      : (typeof location !== "undefined" && location ? location.search : "");
    var referrer = options.referrer !== undefined
      ? options.referrer
      : (typeof document !== "undefined" && document ? document.referrer : "");
    var selfHost = options.selfHost !== undefined
      ? options.selfHost
      : (typeof location !== "undefined" && location ? location.hostname : "");
    var on = !!(base && anon && send);
    var visitSent = false;
    var places = null;
    var checkParam = trackIsCheck(search); // v93: ?check=1 제외(assets/track.js 와 통일)
    var notrackParam = trackNotrackValue(trackQuery(search, "notrack"));
    // v92: ?nolog=1·?nolog=0 도 ?notrack 과 같은 제외 스위치다.
    if (!notrackParam) notrackParam = trackNotrackValue(trackQuery(search, "nolog"));

    // 주소에 붙은 ?notrack=1/0 을 이 기기에 남긴다. 만든 그 자리에서 바로 적용된다(같은 페이지 로드 포함).
    if (notrackParam === "1") trackWrite(local, NOTRACK_KEY, "1");
    else if (notrackParam === "0") trackRemove(local, NOTRACK_KEY);

    function isExcluded() { return trackRead(local, NOTRACK_KEY) === "1"; }

    function setExcluded(flag) {
      if (flag) trackWrite(local, NOTRACK_KEY, "1");
      else trackRemove(local, NOTRACK_KEY);
      return isExcluded();
    }

    function utm() { return trackUtm(search); }
    function refHost() { return trackReferrerHost(referrer, selfHost); }

    function rememberedPlaces() {
      if (places) return places;
      places = {};
      trackRead(session, PLACES_SESSION_KEY).split(",").forEach(function (id) {
        if (id) places[id] = true;
      });
      return places;
    }

    function post(row) {
      try {
        var request = send(table, {
          method: "POST",
          cache: "no-store",
          headers: {
            apikey: anon,
            Authorization: "Bearer " + anon,
            "Content-Type": "application/json",
            // 행을 돌려받지 않는다(응답 본문·select 권한 불필요).
            Prefer: "return=minimal"
          },
          body: JSON.stringify(row)
        });
        return Promise.resolve(request)
          .then(function (res) {
            if (!res) return { ok: false, reason: "offline" };
            if (res.ok) return { ok: true };
            // 표가 아직 없으면 404, 권한이 막혔으면 401·403 — 어느 쪽이든 다시 보내지 않는다.
            return { ok: false, reason: "rejected", status: Number(res.status) || 0 };
          })
          .catch(function () { return { ok: false, reason: "offline" }; });
      } catch (err) {
        return Promise.resolve({ ok: false, reason: "offline" });
      }
    }

    function eventRow(eventType, placeId) {
      var visitor = trackVisitorId(local);
      return {
        event_type: eventType,
        place_id: placeId || null,
        utm_source: utm() || null,
        referrer_host: refHost() || null,
        visitor_id: visitor ? trackText(visitor, VISITOR_MAX) : null
      };
    }

    function visit() {
      if (isExcluded()) return Promise.resolve({ ok: false, skipped: "notrack" });
      if (!on) return Promise.resolve({ ok: false, reason: "off" });
      if (checkParam) return Promise.resolve({ ok: false, skipped: "check" }); // v93
      if (visitSent || trackRead(session, VISIT_SESSION_KEY) === "1") {
        return Promise.resolve({ ok: false, reason: "duplicate" });
      }
      if (trackIsBotOrAutomation()) return Promise.resolve({ ok: false, skipped: "bot" }); // v92
      if (trackRecentBlocked(local, "visit", "")) return Promise.resolve({ ok: false, reason: "duplicate" }); // v92
      visitSent = true;
      trackWrite(session, VISIT_SESSION_KEY, "1");
      return post(eventRow("visit", ""));
    }

    function placeView(placeId) {
      var id = String(placeId == null ? "" : placeId).trim();
      if (isExcluded()) return Promise.resolve({ ok: false, skipped: "notrack" });
      if (!on) return Promise.resolve({ ok: false, reason: "off" });
      if (checkParam) return Promise.resolve({ ok: false, skipped: "check" }); // v93
      if (!PLACE_ID_RE.test(id)) return Promise.resolve({ ok: false, reason: "invalid" });
      var seen = rememberedPlaces();
      if (seen[id]) return Promise.resolve({ ok: false, reason: "duplicate" });
      if (trackIsBotOrAutomation()) return Promise.resolve({ ok: false, skipped: "bot" }); // v92
      if (trackRecentBlocked(local, "place_view", id)) return Promise.resolve({ ok: false, reason: "duplicate" }); // v92
      seen[id] = true;
      var ids = Object.keys(seen);
      // 오래 머문 탭에서 목록이 끝없이 길어지지 않게 최근 것만 남긴다.
      if (ids.length > PLACES_KEEP) {
        ids = ids.slice(-PLACES_KEEP);
        places = {};
        ids.forEach(function (keep) { places[keep] = true; });
      }
      trackWrite(session, PLACES_SESSION_KEY, ids.join(","));
      return post(eventRow("place_view", id));
    }

    // v93: 전환 행동 4종 — 공식 예매·안내 클릭(outbound_click) · 저장 추가(favorite) · 공유(share) · 검색 0건(search_zero).
    //   - 장소와 무관한 이벤트(search_zero · 앱 전체 공유)는 place_id 를 null 로 보낸다.
    //   - 검색어 원문은 절대 보내지도 저장하지도 않는다 — search_zero 는 '결과가 0건이었다'는 사실만.
    //   - visit·place_view 와 같은 제외 스위치(?notrack/?nolog)·?check=1·봇 차단·15초 중복 가드를 똑같이 쓴다.
    function conversion(eventType, placeId) {
      if (isExcluded()) return Promise.resolve({ ok: false, skipped: "notrack" });
      if (!on) return Promise.resolve({ ok: false, reason: "off" });
      if (checkParam) return Promise.resolve({ ok: false, skipped: "check" });
      if (trackIsBotOrAutomation()) return Promise.resolve({ ok: false, skipped: "bot" });
      var id = placeId == null ? "" : String(placeId).trim();
      if (eventType === "search_zero") id = "";               // 검색 0건에는 장소를 붙이지 않는다
      else if (id && !PLACE_ID_RE.test(id)) return Promise.resolve({ ok: false, reason: "invalid" });
      if (!id && eventType !== "search_zero" && eventType !== "share") {
        return Promise.resolve({ ok: false, reason: "invalid" }); // outbound_click·favorite 는 장소 ID 가 있어야 한다
      }
      if (trackRecentBlocked(local, eventType, id)) return Promise.resolve({ ok: false, reason: "duplicate" });
      return post(eventRow(eventType, id));
    }
    function outboundClick(placeId) { return conversion("outbound_click", placeId); }
    function favorite(placeId) { return conversion("favorite", placeId); }
    function share(placeId) { return conversion("share", placeId); }
    function searchZero() { return conversion("search_zero", ""); }

    return {
      mode: on ? "supabase" : "off",
      table: table,
      visit: visit,
      placeView: placeView,
      outboundClick: outboundClick,
      favorite: favorite,
      share: share,
      searchZero: searchZero,
      row: eventRow,
      notrack: notrackParam,
      isCheck: function () { return checkParam; },
      isBot: trackIsBotOrAutomation,
      isExcluded: isExcluded,
      setExcluded: setExcluded
    };
  }

  var api = {
    REVIEW_KEY: REVIEW_KEY,
    VISIT_NOTE_MAX: VISIT_NOTE_MAX,
    BACKUP_APP: BACKUP_APP,
    BACKUP_VERSION: BACKUP_VERSION,
    todayIso: todayIso,
    normalizeVisitDate: normalizeVisitDate,
    normalizeVisitNote: normalizeVisitNote,
    visitDayTag: visitDayTag,
    visitDateLabel: visitDateLabel,
    visitShortDate: visitShortDate,
    sortVisits: sortVisits,
    backupFileName: backupFileName,
    buildBackup: buildBackup,
    parseBackup: parseBackup,
    mergeBackup: mergeBackup,
    THEMES: THEMES,
    AGES: AGES,
    themeMatch: themeMatch,
    winterMatch: winterMatch,
    CATEGORY_IDS: CATEGORY_IDS,
    isParkingFree: isParkingFree,
    SEASON_CHIPS: SEASON_CHIPS,
    SEASON_MAX: SEASON_MAX,
    seasonMatch: seasonMatch,
    seasonCount: seasonCount,
    seasonChips: seasonChips,
    periodRange: periodRange,
    periodInMonth: periodInMonth,
    ageMatch: ageMatch,
    isFreeEntry: isFreeEntry,
    feeLine: feeLine,
    endDate: endDate,
    endInDays: endInDays,
    startInDays: startInDays,
    closedToday: closedToday,
    nearbyItems: nearbyItems,
    HOT_IDS: HOT_IDS,
    usefulTips: usefulTips,
    bookingOpenInDays: bookingOpenInDays,
    hotnessScore: hotnessScore,
    sortByHotness: sortByHotness,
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
    reviewServerMessage: reviewServerMessage,
    reviewVisitorId: reviewVisitorId,
    SUGGEST_NAME_MIN: SUGGEST_NAME.min,
    SUGGEST_NAME_MAX: SUGGEST_NAME.max,
    SUGGEST_REGION_MIN: SUGGEST_REGION.min,
    SUGGEST_REGION_MAX: SUGGEST_REGION.max,
    SUGGEST_REASON_MIN: SUGGEST_REASON.min,
    SUGGEST_REASON_MAX: SUGGEST_REASON.max,
    SUGGEST_URL_MAX: SUGGEST_URL_MAX,
    SUGGEST_FEEDBACK_PREFIX: SUGGEST_FEEDBACK_PREFIX,
    SUGGEST_REPORT_PREFIX: SUGGEST_REPORT_PREFIX,
    SUGGEST_INQUIRY_PREFIX: SUGGEST_INQUIRY_PREFIX,
    SUGGEST_INQUIRY_SEP: SUGGEST_INQUIRY_SEP,
    SUGGEST_INQUIRY_NO_CONTACT: SUGGEST_INQUIRY_NO_CONTACT,
    SUGGEST_CONTACT_MIN: SUGGEST_CONTACT.min,
    SUGGEST_CONTACT_MAX: SUGGEST_CONTACT.max,
    inquiryReason: inquiryReason,
    inquiryRoom: inquiryRoom,
    SUGGEST_REPORT_REGION: SUGGEST_REPORT_REGION,
    SUGGEST_REPORT_SEP: SUGGEST_REPORT_SEP,
    SUGGEST_EMAIL_MAX: SUGGEST_EMAIL_MAX,
    reportReason: reportReason,
    reportRoom: reportRoom,
    isSuggestEmail: isSuggestEmail,
    reviewTextIssue: reviewTextIssue,
    reviewNicknameIssue: reviewNicknameIssue,
    SUGGEST_FEEDBACK_NAME_MIN: SUGGEST_FEEDBACK_NAME.min,
    SUGGEST_FEEDBACK_NAME_MAX: SUGGEST_FEEDBACK_NAME.max,
    SUGGEST_PLACE_NAME_MAX: SUGGEST_PLACE_NAME_MAX,
    suggestionKind: suggestionKind,
    feedbackPlaceName: feedbackPlaceName,
    suggestionHasLink: suggestionHasLink,
    suggestionCheck: suggestionCheck,
    suggestionRow: suggestionRow,
    createSuggestions: createSuggestions,
    VISITOR_KEY: VISITOR_KEY,
    VISIT_SESSION_KEY: VISIT_SESSION_KEY,
    PLACES_SESSION_KEY: PLACES_SESSION_KEY,
    VISITOR_MAX: VISITOR_MAX,
    VISITOR_ALPHABET: VISITOR_ALPHABET,
    UTM_MAX: UTM_MAX,
    REFERRER_MAX: REFERRER_MAX,
    trackText: trackText,
    trackUtm: trackUtm,
    trackReferrerHost: trackReferrerHost,
    trackRandomId: trackRandomId,
    trackVisitorId: trackVisitorId,
    trackQuery: trackQuery,
    trackNotrackValue: trackNotrackValue,
    trackIsBotOrAutomation: trackIsBotOrAutomation,
    trackIsCheck: trackIsCheck,
    CONVERSION_EVENTS: ["outbound_click", "favorite", "share", "search_zero"],
    createTracker: createTracker,
    NOTRACK_KEY: NOTRACK_KEY,
    RECENT_KEY: RECENT_KEY,
    PICK_MODES: PICK_MODES,
    pickMode: pickMode,
    pickableNow: pickableNow,
    pickPool: pickPool,
    pickWeight: pickWeight,
    weightedPick: weightedPick,
    pickDistanceKm: pickDistanceKm,
    pickCandidates: pickCandidates,
    pickNear: pickNear,
    PICK_RADIUS_KM: PICK_RADIUS_KM,
    PICK_RADIUS_WIDE_KM: PICK_RADIUS_WIDE_KM,
    pickOne: pickOne,
    pickIdFromSearch: pickIdFromSearch,
    queryValue: queryValue,
    guideArrival: guideArrival,
    guideBackUrl: guideBackUrl,
    pickUrl: pickUrl,
    shareUrl: shareUrl,
    pickShareTitle: pickShareTitle,
    pickShareText: pickShareText,
    pickWhy: pickWhy
  };

  global.KidsCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : this);
