/* 아이랑폴짝 — 오늘·이번 주 날씨·미세먼지 (서울 기준, 2026-12-18 07:26 생성)
 *
 * 생성: python3 tools/update_weather.py   ← 매일 10시 일일 업데이트에서 갱신
 * 자료: Apple Weather(weather 명령) · AirKorea 미세먼지
 * 앱은 generatedAt이 3일 넘게 지났으면 띠를 그리지 않는다(오래된 날씨를 보여 주지 않음).
 */
window.KIDS_WEATHER = {
  "generatedAt": "2026-12-18T07:26:12+09:00",
  "place": "37.5665, 126.978",
  "label": "서울",
  "timeZone": "Asia/Seoul",
  "now": {
    "time": "2026-12-18T07:25",
    "temp": -1,
    "feels": -4,
    "cond": "구름 조금",
    "emoji": "⛅",
    "humidity": 67
  },
  "days": [
    {
      "date": "2026-12-18",
      "weekday": "Fri",
      "cond": "대체로 흐림",
      "emoji": "🌥️",
      "low": -3,
      "high": 4,
      "precip": 0
    },
    {
      "date": "2026-12-19",
      "weekday": "Sat",
      "cond": "흐림",
      "emoji": "☁️",
      "low": -5,
      "high": 1,
      "precip": 0
    },
    {
      "date": "2026-12-20",
      "weekday": "Sun",
      "cond": "대체로 흐림",
      "emoji": "🌥️",
      "low": -6,
      "high": 3,
      "precip": 0
    },
    {
      "date": "2026-12-21",
      "weekday": "Mon",
      "cond": "구름 조금",
      "emoji": "⛅",
      "low": -4,
      "high": 3,
      "precip": 0
    },
    {
      "date": "2026-12-22",
      "weekday": "Tue",
      "cond": "대체로 흐림",
      "emoji": "🌥️",
      "low": 0,
      "high": 6,
      "precip": 0
    },
    {
      "date": "2026-12-23",
      "weekday": "Wed",
      "cond": "대체로 흐림",
      "emoji": "🌥️",
      "low": 0,
      "high": 7,
      "precip": 0
    },
    {
      "date": "2026-12-24",
      "weekday": "Thu",
      "cond": "대체로 흐림",
      "emoji": "🌥️",
      "low": 0,
      "high": 6,
      "precip": 0
    }
  ],
  "air": {
    "station": "중구",
    "pm10": 44.0,
    "pm10Grade": "보통",
    "pm25": 35.0,
    "pm25Grade": "보통",
    "observedAt": "2026-12-18T07:00:00+09:00"
  },
  "attribution": {
    "apple": "[&#xF8FF; Weather](https://developer.apple.com/weatherkit/data-source-attribution/)",
    "air": "[AirKorea · 한국환경공단](https://www.airkorea.or.kr/)",
    "appleUrl": "https://developer.apple.com/weatherkit/data-source-attribution/",
    "airUrl": "https://www.airkorea.or.kr/"
  }
};
