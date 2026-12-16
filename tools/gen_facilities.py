#!/usr/bin/env python3
"""주요 50곳의 시설(수유실·기저귀교환대·유모차·아기의자)·휴관일을 data/facilities.js로 굽는다.

원본은 `reports/2026-12-17/facilities-50.json`(2026-12-17 공식 홈페이지·TourAPI 무장애
관광정보에서 직접 확인한 값)이다. 앱은 이 파일을 읽어
  - 시설 필터(🍼 수유실 · 🚼 기저귀 · 🛒 유모차)
  - 상세 시트의 시설 배지
  - 카드·상세의 '오늘 문 열었나요'(✅ 오늘 운영 / ⚠️ 오늘 휴관 / 🔧 임시 휴관)
에 쓴다.

휴관일 문장은 사람이 읽는 문장이라, 화면에서 요일과 대조하려면 규칙으로 나눠 두어야 한다.
그래서 아래처럼 기계가 읽을 수 있는 형태로 함께 저장한다.
  weekly      매주 X요일 휴관            → [1] (0=일 … 6=토)
  monthly     매월 셋째 X요일 휴관       → [{nth:3, wd:1}]
  seasonal    12~2월 매주 X요일 휴관     → [{months:[12,1,2], wd:0}]
  fixedDates  1월 1일·12월 12일 같은 날짜 → [{m:1, d:1}]
  alwaysOpen  연중무휴
  tempClosed  임시 휴관(공사·보수 등)
  holidayOpen 공휴일이면 정상 개관(요일 휴관의 예외)

실행:
    python3 tools/gen_facilities.py
    python3 tools/gen_facilities.py --src ../../reports/2026-12-17/facilities-50.json
"""
from __future__ import annotations

import argparse
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
DEFAULT_SRC = os.path.join(os.path.dirname(os.path.dirname(APP)), "reports", "2026-12-17", "facilities-50.json")
OUT = os.path.join(APP, "data", "facilities.js")

WEEKDAYS = {"일": 0, "월": 1, "화": 2, "수": 3, "목": 4, "금": 5, "토": 6}
NTH = {"첫째": 1, "둘째": 2, "셋째": 3, "넷째": 4, "다섯째": 5, "마지막": 5}


def parse_rules(text: str) -> dict:
    """휴관일 문장 → 화면이 요일과 대조할 수 있는 규칙."""
    raw = str(text or "")
    rules = {
        "weekly": [],
        "monthly": [],
        "seasonal": [],
        "fixedDates": [],
        "alwaysOpen": False,
        "tempClosed": False,
        "holidayOpen": False,
    }
    if re.match(r"\s*연중\s*무휴", raw):
        # 연중무휴 뒤 괄호에 적힌 부속 시설 휴무(예: 나이트 유니버스 월요일)는
        # 동물원·공원 전체 휴관이 아니므로 요일 휴관으로 옮기지 않는다.
        rules["alwaysOpen"] = True
        return rules

    if "임시 휴관" in raw or "임시휴관" in raw:
        rules["tempClosed"] = True

    # 눈썰매장·스케이트장처럼 기간 중 매일 여는 곳.
    if re.search(r"매일\s*운영\(?\s*휴무일\s*없음", raw):
        rules["alwaysOpen"] = True

    # 공휴일이면 정상 개관/운영 — 요일 휴관의 예외라 화면에 함께 적는다.
    if re.search(r"공휴일[^)]{0,12}(정상\s*(?:개관|운영)|개관)", raw) and "공휴일에도" not in raw:
        rules["holidayOpen"] = True

    # 12~2월 매주 일요일 (계절 휴관)
    for m in re.finditer(r"(\d{1,2})\s*[~∼-]\s*(\d{1,2})\s*월\s*매주\s*([일월화수목금토])요일", raw):
        a, b, wd = int(m.group(1)), int(m.group(2)), WEEKDAYS[m.group(3)]
        months = []
        cur = a
        while True:
            months.append(cur)
            if cur == b:
                break
            cur = cur % 12 + 1
        rules["seasonal"].append({"months": months, "wd": wd})
    rest = re.sub(r"(\d{1,2})\s*[~∼-]\s*(\d{1,2})\s*월\s*매주\s*[일월화수목금토]요일", " ", raw)

    # 매월 셋째 월요일
    for m in re.finditer(r"매월\s*(첫째|둘째|셋째|넷째|다섯째|마지막)\s*([일월화수목금토])요일", rest):
        rules["monthly"].append({"nth": NTH[m.group(1)], "wd": WEEKDAYS[m.group(2)]})
    rest = re.sub(r"매월\s*(?:첫째|둘째|셋째|넷째|다섯째|마지막)\s*[일월화수목금토]요일", " ", rest)

    # 매주 월요일 / 매주 토·일
    for m in re.finditer(r"매주\s*([일월화수목금토](?:\s*[·,/]\s*[일월화수목금토])*)요일", rest):
        for ch in re.findall(r"[일월화수목금토]", m.group(1)):
            if WEEKDAYS[ch] not in rules["weekly"]:
                rules["weekly"].append(WEEKDAYS[ch])
    rules["weekly"].sort()

    # 1월 1일·12월 12일 같은 날짜 휴관(설·추석 당일은 날짜가 매년 달라 뺀다)
    for m in re.finditer(r"(\d{1,2})\s*월\s*(\d{1,2})\s*일", raw):
        month, day = int(m.group(1)), int(m.group(2))
        if 1 <= month <= 12 and 1 <= day <= 31:
            row = {"m": month, "d": day}
            if row not in rules["fixedDates"]:
                rules["fixedDates"].append(row)
    return rules


def stroller_note(item: dict) -> str:
    """유모차가 '가능'인데 대여가 없는 곳은 화면에서 사실대로 적는다."""
    evidence = str(item.get("evidence") or "")
    ok = item.get("stroller_ok")
    if ok is False:
        return "반입 제한·보관만"
    if ok is not True:
        return ""
    if re.search(r"대여[^.]{0,10}(없|하지\s*않)|대여소[^.]{0,6}없", evidence):
        return "대여 없음(개인 유모차 진입)"
    if re.search(r"유모차[^.]{0,12}출입\s*불가", evidence):
        if "동물원" in evidence:
            return "동물원 구역은 출입 불가"
        return "일부 구역 출입 불가"
    return ""


def js_value(value) -> str:
    return json.dumps(value, ensure_ascii=False)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=DEFAULT_SRC)
    args = ap.parse_args()

    with open(args.src, encoding="utf-8") as handle:
        bundle = json.load(handle)

    items = {}
    for row in bundle.get("items", []):
        pid = str(row.get("id") or "").strip()
        if not pid:
            continue
        rules = parse_rules(row.get("closed_days"))
        items[pid] = {
            "nursing": row.get("nursing_room", "unknown"),
            "diaper": row.get("diaper_station", "unknown"),
            "stroller": row.get("stroller_ok", "unknown"),
            "babyChair": row.get("baby_chair", "unknown"),
            "strollerNote": stroller_note(row),
            "closedText": str(row.get("closed_days") or ""),
            "source": str(row.get("source") or ""),
            "evidence": str(row.get("evidence") or ""),
        }
        items[pid].update(rules)

    checked = str(bundle.get("checkedAt") or bundle.get("generatedAt") or "")
    lines = [
        "/* 아이랑폴짝 — 주요 %d곳 시설·휴관일 (공식 안내 확인 %s)" % (len(items), checked),
        " *",
        " * 생성: python3 tools/gen_facilities.py",
        " * 원본: reports/%s/facilities-50.json (수유실·기저귀교환대·유모차·아기의자·휴관일)" % checked,
        " * true = 공식 안내에서 확인 / false = 없음·불가 / \"unknown\" = 확인 못함(화면에 미확인으로 표시)",
        " *",
        " * 휴관일은 화면이 오늘 요일과 대조할 수 있게 규칙으로도 저장한다.",
        " *   weekly [1]           = 매주 월요일 휴관 (0=일 … 6=토)",
        " *   monthly {nth,wd}     = 매월 셋째 월요일 같은 규칙",
        " *   seasonal {months,wd} = 12~2월 매주 일요일 같은 계절 휴관",
        " *   fixedDates {m,d}     = 1월 1일·12월 12일 같은 날짜 휴관",
        " *   alwaysOpen           = 연중무휴 · tempClosed = 임시 휴관중",
        " *   holidayOpen          = 공휴일이면 정상 개관(요일 휴관의 예외)",
        " */",
        "window.KIDS_FACILITY_DATA = {",
        '  "checkedAt": %s,' % js_value(checked),
        '  "count": %d,' % len(items),
        '  "items": {',
    ]
    ids = list(items.keys())
    for idx, pid in enumerate(ids):
        row = items[pid]
        body = []
        for key in ("nursing", "diaper", "stroller", "babyChair", "strollerNote", "closedText",
                    "weekly", "monthly", "seasonal", "fixedDates", "alwaysOpen", "tempClosed",
                    "holidayOpen", "source", "evidence"):
            body.append("      %s: %s" % (js_value(key), js_value(row[key])))
        lines.append("    %s: {" % js_value(pid))
        lines.append(",\n".join(body))
        lines.append("    }" + ("," if idx < len(ids) - 1 else ""))
    lines += ["  }", "};", ""]

    with open(OUT, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))
    print("wrote %s — %d곳" % (os.path.relpath(OUT, APP), len(items)))
    unknown = sum(1 for r in items.values() if r["nursing"] == "unknown")
    print("  수유실 미확인 %d곳 · 휴관일 규칙 있는 곳 %d곳"
          % (unknown, sum(1 for r in items.values() if r["weekly"] or r["monthly"] or r["seasonal"]
                          or r["fixedDates"] or r["alwaysOpen"] or r["tempClosed"])))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
