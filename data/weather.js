/* 아이랑폴짝 — 오늘·이번 주 날씨·미세먼지 (서울 기준, 2026-12-19 10:13 생성)
 *
 * 생성: python3 tools/update_weather.py   ← 매일 10시 일일 업데이트에서 갱신
 * 자료: Apple Weather(weather 명령) · AirKorea 미세먼지
 * 앱은 generatedAt이 3일 넘게 지났으면 띠를 그리지 않는다(오래된 날씨를 보여 주지 않음).
 */
window.KIDS_WEATHER = {
  "generatedAt": "2026-12-19T10:13:05+09:00",
  "place": "37.5665, 126.978",
  "label": "서울",
  "timeZone": "Asia/Seoul",
  "now": {
    "time": "2026-12-19T10:11",
    "temp": -3,
    "feels": -4,
    "cond": "대체로 흐림",
    "emoji": "🌥️",
    "humidity": 51
  },
  "days": [
    {
      "date": "2026-12-19",
      "weekday": "Sat",
      "cond": "대체로 흐림",
      "emoji": "🌥️",
      "low": -5,
      "high": 1,
      "precip": 0
    },
    {
      "date": "2026-12-20",
      "weekday": "Sun",
      "cond": "구름 조금",
      "emoji": "⛅",
      "low": -7,
      "high": 1,
      "precip": 0
    },
    {
      "date": "2026-12-21",
      "weekday": "Mon",
      "cond": "구름 조금",
      "emoji": "⛅",
      "low": -6,
      "high": 2,
      "precip": 0
    },
    {
      "date": "2026-12-22",
      "weekday": "Tue",
      "cond": "구름 조금",
      "emoji": "⛅",
      "low": 0,
      "high": 5,
      "precip": 0
    },
    {
      "date": "2026-12-23",
      "weekday": "Wed",
      "cond": "대체로 흐림",
      "emoji": "🌥️",
      "low": 1,
      "high": 8,
      "precip": 0
    },
    {
      "date": "2026-12-24",
      "weekday": "Thu",
      "cond": "구름 조금",
      "emoji": "⛅",
      "low": 0,
      "high": 6,
      "precip": 0
    },
    {
      "date": "2026-12-25",
      "weekday": "Fri",
      "cond": "눈",
      "emoji": "❄️",
      "low": -5,
      "high": 2,
      "precip": 49
    }
  ],
  "air": {
    "station": "중구",
    "pm10": 13.0,
    "pm10Grade": "좋음",
    "pm25": 7.0,
    "pm25Grade": "좋음",
    "observedAt": "2026-12-19T09:00:00+09:00"
  },
  "attribution": {
    "apple": "[&#xF8FF; Weather](https://developer.apple.com/weatherkit/data-source-attribution/)",
    "air": "[AirKorea · 한국환경공단](https://www.airkorea.or.kr/)",
    "appleUrl": "https://developer.apple.com/weatherkit/data-source-attribution/",
    "airUrl": "https://www.airkorea.or.kr/"
  }
};
