/* 아이랑폴짝 — 오늘·이번 주 날씨·미세먼지 (서울 기준, 2026-12-24 10:11 생성)
 *
 * 생성: python3 tools/update_weather.py   ← 매일 10시 일일 업데이트에서 갱신
 * 자료: Apple Weather(weather 명령) · AirKorea 미세먼지
 * 앱은 generatedAt이 3일 넘게 지났으면 띠를 그리지 않는다(오래된 날씨를 보여 주지 않음).
 */
window.KIDS_WEATHER = {
  "generatedAt": "2026-12-24T10:11:04+09:00",
  "place": "37.5665, 126.978",
  "label": "서울",
  "timeZone": "Asia/Seoul",
  "now": {
    "time": "2026-12-24T10:06",
    "temp": 1,
    "feels": 1,
    "cond": "흐림",
    "emoji": "☁️",
    "humidity": 81
  },
  "days": [
    {
      "date": "2026-12-24",
      "weekday": "Thu",
      "cond": "대체로 흐림",
      "emoji": "🌥️",
      "low": 0,
      "high": 5,
      "precip": 0
    },
    {
      "date": "2026-12-25",
      "weekday": "Fri",
      "cond": "구름 조금",
      "emoji": "⛅",
      "low": -11,
      "high": 1,
      "precip": 0
    },
    {
      "date": "2026-12-26",
      "weekday": "Sat",
      "cond": "맑음",
      "emoji": "☀️",
      "low": -14,
      "high": -7,
      "precip": 0
    },
    {
      "date": "2026-12-27",
      "weekday": "Sun",
      "cond": "눈",
      "emoji": "❄️",
      "low": -12,
      "high": -1,
      "precip": 47
    },
    {
      "date": "2026-12-28",
      "weekday": "Mon",
      "cond": "눈",
      "emoji": "❄️",
      "low": -5,
      "high": 1,
      "precip": 46
    },
    {
      "date": "2026-12-29",
      "weekday": "Tue",
      "cond": "대체로 맑음",
      "emoji": "🌤️",
      "low": -8,
      "high": 1,
      "precip": 0
    },
    {
      "date": "2026-12-30",
      "weekday": "Wed",
      "cond": "구름 조금",
      "emoji": "⛅",
      "low": -6,
      "high": 2,
      "precip": 0
    }
  ],
  "air": {
    "station": "중구",
    "pm10": 75.0,
    "pm10Grade": "보통",
    "pm25": 67.0,
    "pm25Grade": "나쁨",
    "observedAt": "2026-12-24T09:00:00+09:00"
  },
  "attribution": {
    "apple": "[&#xF8FF; Weather](https://developer.apple.com/weatherkit/data-source-attribution/)",
    "air": "[AirKorea · 한국환경공단](https://www.airkorea.or.kr/)",
    "appleUrl": "https://developer.apple.com/weatherkit/data-source-attribution/",
    "airUrl": "https://www.airkorea.or.kr/"
  }
};
