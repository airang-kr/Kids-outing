/* 아이랑폴짝 — 오늘·이번 주 날씨·미세먼지 (서울 기준, 2026-12-31 10:05 생성)
 *
 * 생성: python3 tools/update_weather.py   ← 매일 10시 일일 업데이트에서 갱신
 * 자료: Apple Weather(weather 명령) · AirKorea 미세먼지
 * 앱은 generatedAt이 3일 넘게 지났으면 띠를 그리지 않는다(오래된 날씨를 보여 주지 않음).
 */
window.KIDS_WEATHER = {
  "generatedAt": "2026-12-31T10:05:35+09:00",
  "place": "37.5665, 126.978",
  "label": "서울",
  "timeZone": "Asia/Seoul",
  "now": {
    "time": "2026-12-31T10:05",
    "temp": 0,
    "feels": 1,
    "cond": "흐림",
    "emoji": "☁️",
    "humidity": 72
  },
  "days": [
    {
      "date": "2026-12-31",
      "weekday": "Thu",
      "cond": "눈",
      "emoji": "❄️",
      "low": -9,
      "high": 3,
      "precip": 70
    },
    {
      "date": "2027-01-01",
      "weekday": "Fri",
      "cond": "맑음",
      "emoji": "☀️",
      "low": -13,
      "high": -6,
      "precip": 0
    },
    {
      "date": "2027-01-02",
      "weekday": "Sat",
      "cond": "구름 조금",
      "emoji": "⛅",
      "low": -10,
      "high": -3,
      "precip": 0
    },
    {
      "date": "2027-01-03",
      "weekday": "Sun",
      "cond": "구름 조금",
      "emoji": "⛅",
      "low": -11,
      "high": -2,
      "precip": 27
    },
    {
      "date": "2027-01-04",
      "weekday": "Mon",
      "cond": "눈",
      "emoji": "❄️",
      "low": -8,
      "high": 0,
      "precip": 58
    },
    {
      "date": "2027-01-05",
      "weekday": "Tue",
      "cond": "눈",
      "emoji": "❄️",
      "low": -8,
      "high": -2,
      "precip": 32
    },
    {
      "date": "2027-01-06",
      "weekday": "Wed",
      "cond": "대체로 맑음",
      "emoji": "🌤️",
      "low": -9,
      "high": -2,
      "precip": 0
    }
  ],
  "air": {
    "station": "중구",
    "pm10": 38.0,
    "pm10Grade": "보통",
    "pm25": 31.0,
    "pm25Grade": "보통",
    "observedAt": "2026-12-31T09:00:00+09:00"
  },
  "attribution": {
    "apple": "[&#xF8FF; Weather](https://developer.apple.com/weatherkit/data-source-attribution/)",
    "air": "[AirKorea · 한국환경공단](https://www.airkorea.or.kr/)",
    "appleUrl": "https://developer.apple.com/weatherkit/data-source-attribution/",
    "airUrl": "https://www.airkorea.or.kr/"
  }
};
