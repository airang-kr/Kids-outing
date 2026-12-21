/* 아이랑폴짝 — 오늘·이번 주 날씨·미세먼지 (서울 기준, 2026-12-21 10:12 생성)
 *
 * 생성: python3 tools/update_weather.py   ← 매일 10시 일일 업데이트에서 갱신
 * 자료: Apple Weather(weather 명령) · AirKorea 미세먼지
 * 앱은 generatedAt이 3일 넘게 지났으면 띠를 그리지 않는다(오래된 날씨를 보여 주지 않음).
 */
window.KIDS_WEATHER = {
  "generatedAt": "2026-12-21T10:12:06+09:00",
  "place": "37.5665, 126.978",
  "label": "서울",
  "timeZone": "Asia/Seoul",
  "now": {
    "time": "2026-12-21T10:11",
    "temp": -3,
    "feels": -2,
    "cond": "흐림",
    "emoji": "☁️",
    "humidity": 55
  },
  "days": [
    {
      "date": "2026-12-21",
      "weekday": "Mon",
      "cond": "눈",
      "emoji": "❄️",
      "low": -7,
      "high": 3,
      "precip": 44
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
      "cond": "약한 비",
      "emoji": "🌦️",
      "low": 2,
      "high": 8,
      "precip": 35
    },
    {
      "date": "2026-12-24",
      "weekday": "Thu",
      "cond": "대체로 흐림",
      "emoji": "🌥️",
      "low": 1,
      "high": 6,
      "precip": 24
    },
    {
      "date": "2026-12-25",
      "weekday": "Fri",
      "cond": "눈",
      "emoji": "❄️",
      "low": -9,
      "high": 2,
      "precip": 52
    },
    {
      "date": "2026-12-26",
      "weekday": "Sat",
      "cond": "맑음",
      "emoji": "☀️",
      "low": -12,
      "high": -7,
      "precip": 0
    },
    {
      "date": "2026-12-27",
      "weekday": "Sun",
      "cond": "눈",
      "emoji": "❄️",
      "low": -12,
      "high": -2,
      "precip": 30
    }
  ],
  "air": {
    "station": "중구",
    "pm10": 34.0,
    "pm10Grade": "보통",
    "pm25": 21.0,
    "pm25Grade": "보통",
    "observedAt": "2026-12-21T10:00:00+09:00"
  },
  "attribution": {
    "apple": "[&#xF8FF; Weather](https://developer.apple.com/weatherkit/data-source-attribution/)",
    "air": "[AirKorea · 한국환경공단](https://www.airkorea.or.kr/)",
    "appleUrl": "https://developer.apple.com/weatherkit/data-source-attribution/",
    "airUrl": "https://www.airkorea.or.kr/"
  }
};
