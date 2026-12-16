#!/usr/bin/env python3
"""오늘·이번 주 날씨를 data/weather.js로 굽는다(서울 기준).

앱은 이 파일 하나만 읽어 첫 화면 위쪽에 날씨 추천 띠를 띄운다.
  비·눈·한파·미세먼지 나쁨 → "실내 추천" + 원탭 실내 필터
  맑고 공기 좋음            → "야외 나들이 좋아요" + 원탭 야외 목록
파일이 오래됐거나(3일 이상) 없으면 앱은 띠를 그리지 않는다(틀린 날씨를 보여 주지 않음).

자료: `weather` 명령(Apple Weather) + AirKorea 미세먼지. 매일 오전 10시
일일 업데이트(`scheduled-actions/🎠-아이랑-어디가지-일일-업데이트/action.md`)에서
이 스크립트를 돌려 갱신한다.

실행:
    python3 tools/update_weather.py
    python3 tools/update_weather.py --place '37.5665,126.9780'
"""
from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
OUT = os.path.join(APP, "data", "weather.js")
DEFAULT_PLACE = "37.5665,126.9780"  # 서울시청 — 앱의 기본 기준(서울·전국)

COND_KO = [
    (r"thunder|storm", "천둥번개", "⛈️"),
    (r"snow|flurr", "눈", "❄️"),
    (r"rain|shower", "비", "🌧️"),
    (r"drizzle", "약한 비", "🌦️"),
    (r"fog|haze", "안개", "🌫️"),
    (r"clear|sunny", "맑음", "☀️"),
    (r"mostly clear", "대체로 맑음", "🌤️"),
    (r"partly cloudy", "구름 조금", "⛅"),
    (r"mostly cloudy", "대체로 흐림", "🌥️"),
    (r"cloudy|overcast", "흐림", "☁️"),
    (r"wind", "바람", "💨"),
]


def cond_ko(cond: str) -> tuple[str, str]:
    low = str(cond or "").lower()
    if "mostly clear" in low:
        return "대체로 맑음", "🌤️"
    if "partly cloudy" in low:
        return "구름 조금", "⛅"
    if "mostly cloudy" in low:
        return "대체로 흐림", "🌥️"
    for pattern, ko, emoji in COND_KO:
        if re.search(pattern, low):
            return ko, emoji
    return (cond or "날씨 확인", "🌡️")


def run_weather(place: str) -> dict:
    proc = subprocess.run(["weather", place], capture_output=True, text=True, timeout=90)
    if proc.returncode != 0:
        raise SystemExit("weather 명령 실패: " + (proc.stderr or "").strip()[:300])
    payload = json.loads(proc.stdout)
    if not payload.get("ok"):
        raise SystemExit("weather 응답 오류: " + str(payload.get("message"))[:300])
    return payload["data"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--place", default=DEFAULT_PLACE)
    ap.add_argument("--label", default="서울")
    ap.add_argument("--keep-on-fail", action="store_true",
                    help="실패해도 기존 data/weather.js를 그대로 둔다(기본 동작)")
    args = ap.parse_args()

    try:
        data = run_weather(args.place)
    except Exception as err:  # noqa: BLE001 — 실패해도 앱은 예전 파일로 동작한다
        print("날씨를 받지 못했어요: %s" % err)
        if os.path.isfile(OUT):
            print("기존 %s를 그대로 둡니다." % os.path.relpath(OUT, APP))
            return 0
        return 1

    now = data.get("now") or {}
    days = []
    for row in (data.get("days") or [])[:7]:
        ko, emoji = cond_ko(row.get("condition"))
        days.append({
            "date": row.get("date"),
            "weekday": row.get("weekday"),
            "cond": ko,
            "emoji": emoji,
            "low": row.get("low_c"),
            "high": row.get("high_c"),
            "precip": row.get("precipitation_chance"),
        })

    air = data.get("air_quality") or {}
    pm10 = (air.get("pm10") or {})
    pm25 = (air.get("pm25") or {})
    air_out = {
        "station": (air.get("station") or {}).get("name", ""),
        "pm10": pm10.get("value"),
        "pm10Grade": pm10.get("grade_1h"),
        "pm25": pm25.get("value"),
        "pm25Grade": pm25.get("grade_1h"),
        "observedAt": air.get("observed_at", ""),
    }

    now_ko, now_emoji = cond_ko(now.get("condition"))
    bundle = {
        "generatedAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "place": data.get("place") or args.label,
        "label": args.label,
        "timeZone": data.get("time_zone", "Asia/Seoul"),
        "now": {
            "time": now.get("time"),
            "temp": now.get("temperature_c"),
            "feels": now.get("feels_like_c"),
            "cond": now_ko,
            "emoji": now_emoji,
            "humidity": now.get("humidity"),
        },
        "days": days,
        "air": air_out,
        "attribution": {
            "apple": data.get("attribution", ""),
            "air": air.get("attribution", ""),
            "appleUrl": "https://developer.apple.com/weatherkit/data-source-attribution/",
            "airUrl": "https://www.airkorea.or.kr/",
        },
    }

    header = [
        "/* 아이랑폴짝 — 오늘·이번 주 날씨·미세먼지 (%s 기준, %s 생성)" % (args.label, bundle["generatedAt"][:16].replace("T", " ")),
        " *",
        " * 생성: python3 tools/update_weather.py   ← 매일 10시 일일 업데이트에서 갱신",
        " * 자료: Apple Weather(weather 명령) · AirKorea 미세먼지",
        " * 앱은 generatedAt이 3일 넘게 지났으면 띠를 그리지 않는다(오래된 날씨를 보여 주지 않음).",
        " */",
        "window.KIDS_WEATHER = " + json.dumps(bundle, ensure_ascii=False, indent=2) + ";",
        "",
    ]
    with open(OUT, "w", encoding="utf-8") as handle:
        handle.write("\n".join(header))
    print("wrote %s — %s %s° / %s" % (os.path.relpath(OUT, APP), bundle["now"]["cond"],
                                      bundle["now"]["temp"], bundle["days"][0]["cond"] if bundle["days"] else "-"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
