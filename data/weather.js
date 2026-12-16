/* 아이랑폴짝 — 오늘·이번 주 날씨·미세먼지 (서울 기준, 2026-12-17 00:28 생성)
 *
 * 생성: python3 tools/update_weather.py   ← 매일 10시 일일 업데이트에서 갱신
 * 자료: Apple Weather(weather 명령) · AirKorea 미세먼지
 * 앱은 generatedAt이 3일 넘게 지났으면 띠를 그리지 않는다(오래된 날씨를 보여 주지 않음).
 */
window.KIDS_WEATHER = {
  "generatedAt": "2026-12-17T00:28:17+09:00",
  "place": "37.5665, 126.978",
  "label": "서울",
  "timeZone": "Asia/Seoul",
  "now": {
    "time": "2026-12-17T00:26",
    "temp": 5,
    "feels": 6,
    "cond": "비",
    "emoji": "🌧️",
    "humidity": 93
  },
  "days": [
    {
      "date": "2026-12-17",
      "weekday": "Thu",
      "cond": "비",
      "emoji": "🌧️",
      "low": 4,
      "high": 6,
      "precip": 99
    },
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
      "cond": "눈",
      "emoji": "❄️",
      "low": -4,
      "high": 4,
      "precip": 48
    },
    {
      "date": "2026-12-21",
      "weekday": "Mon",
      "cond": "대체로 맑음",
      "emoji": "🌤️",
      "low": -2,
      "high": 4,
      "precip": 0
    },
    {
      "date": "2026-12-22",
      "weekday": "Tue",
      "cond": "대체로 맑음",
      "emoji": "🌤️",
      "low": -3,
      "high": 5,
      "precip": 0
    },
    {
      "date": "2026-12-23",
      "weekday": "Wed",
      "cond": "구름 조금",
      "emoji": "⛅",
      "low": -1,
      "high": 7,
      "precip": 0
    }
  ],
  "air": {
    "station": "중구",
    "pm10": 6.0,
    "pm10Grade": "좋음",
    "pm25": 6.0,
    "pm25Grade": "좋음",
    "observedAt": "2026-12-17T00:00:00+09:00"
  },
  "attribution": {
    "apple": "[&#xF8FF; Weather](https://developer.apple.com/weatherkit/data-source-attribution/)",
    "air": "[AirKorea · 한국환경공단](https://www.airkorea.or.kr/)",
    "appleUrl": "https://developer.apple.com/weatherkit/data-source-attribution/",
    "airUrl": "https://www.airkorea.or.kr/"
  }
};
