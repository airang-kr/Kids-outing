#!/usr/bin/env python3
"""장소별 정적 페이지(p/<장소ID>/)와 sitemap.xml을 만든다.

왜 필요한가
- 앱은 한 장짜리 HTML이라 카톡·SNS로 링크를 보내면 미리보기가 늘 같은 앱 소개로 떴다.
  장소마다 정적 페이지를 두면 그 장소 사진·제목이 미리보기(OG)로 뜬다.
- 검색(구글·네이버)에는 <head> 메타·JSON-LD·본문이 그대로 읽히고,
  사람이 열면 그 페이지가 곧바로 메인 앱의 ?pick= 한 장 뷰로 넘어간다.

데이터는 앱과 똑같은 것을 쓴다(FESTIVALS + REGULARS + 중복 제거한 TourAPI = 186곳).
그래서 앱에 장소를 추가하고 이 스크립트를 다시 돌리면 페이지·사이트맵이 함께 늘어난다.

실행:
    python3 tools/build_seo.py            # p/ 페이지 + sitemap.xml 생성
    python3 tools/build_seo.py --mirror ../repos/kids-outing   # 배포 저장소에도 사이트맵 사본
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import shutil
import sys

try:
    import quickjs
except ImportError:  # pragma: no cover
    print("이 스크립트는 quickjs 파이썬 패키지가 필요해요:  pip install quickjs")
    raise SystemExit(2)

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)

SITE = "https://airang-kr.github.io/Kids-outing/"
DEFAULT_OG = SITE + "icons/og.png"
BRAND = "아이랑폴짝"


# ────────────────────────── 앱 데이터 읽기 ──────────────────────────

def load_items() -> tuple[list[dict], dict]:
    """index.html의 앱 스크립트를 DOM 스텁에서 한 번 돌려 ALL_ITEMS를 받아 온다."""
    with open(os.path.join(APP, "index.html"), encoding="utf-8") as handle:
        page = handle.read()
    script = re.findall(r"<script(?:\s[^>]*)?>(.*?)</script>", page, re.S)[-1]

    ctx = quickjs.Context()
    ctx.eval(open(os.path.join(APP, "tests", "dom_stub.js"), encoding="utf-8").read())
    ctx.eval("globalThis.window = globalThis;")
    ctx.eval(open(os.path.join(APP, "assets", "core.js"), encoding="utf-8").read())
    ctx.eval(open(os.path.join(APP, "data", "tourapi.js"), encoding="utf-8").read())
    ctx.eval(open(os.path.join(APP, "data", "benefits.js"), encoding="utf-8").read())
    ctx.eval(
        script
        + "\n;globalThis.__seo = JSON.stringify({"
        + "items: ALL_ITEMS,"
        + "details: (window.KIDS_TOURAPI && window.KIDS_TOURAPI.details) || {}"
        + "});"
    )
    bundle = json.loads(ctx.eval("__seo"))
    return bundle["items"], bundle["details"]


# ────────────────────────── 글 다듬기 ──────────────────────────

def plain(value) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def clamp(text: str, limit: int) -> str:
    text = plain(text)
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rsplit(" ", 1)[0] or text[: limit - 1]
    return cut + "…"


def https_url(value: str) -> str:
    url = plain(value)
    if not url:
        return ""
    if url.startswith("//"):
        url = "https:" + url
    if url.startswith("http://"):
        url = "https://" + url[len("http://"):]
    return url if url.startswith("https://") else ""


def item_image(item: dict, detail: dict) -> str:
    for candidate in (item.get("image"), (detail or {}).get("image")):
        url = https_url(candidate)
        # TourAPI 썸네일 주소가 아닌 엑박·로고 파일은 걸러 낸다.
        if url and not re.search(r"no_image|noimage|/common/", url, re.I):
            return url
    return DEFAULT_OG


def official_link(item: dict, detail: dict) -> str:
    """공식 안내 링크(없으면 네이버 검색 링크)."""
    for candidate in ((detail or {}).get("homepage"), item.get("url")):
        url = https_url(candidate)
        if url and "search.naver.com" not in url and "search.daum.net" not in url:
            return url
    for candidate in ((detail or {}).get("homepage"), item.get("url")):
        url = https_url(candidate)
        if url:
            return url
    query = plain(item.get("title"))
    return "https://search.naver.com/search.naver?query=" + query.replace(" ", "%20")


def kid_tip(item: dict) -> str:
    """카드·검색 결과에 쓸 한 줄짜리 아이 팁."""
    tips = [plain(t) for t in (item.get("kidTips") or [])]
    for tip in tips:
        if len(tip) < 8:
            continue
        if re.search(r"^(문의|전화|위치|주소|오시는)", tip):
            continue
        if re.search(r"TourAPI|한국관광공사|실시간 연계", tip):
            continue
        return tip
    return plain(item.get("freeChild")) or plain(item.get("booking"))


DATE_FULL = re.compile(r"(20\d{2})\s*[.\-]\s*(\d{1,2})\s*[.\-]\s*(\d{1,2})")


def period_dates(period: str) -> tuple[str, str]:
    """'2026.12.19(토) ~ 2027.8.31' → ('2026-12-19', '2027-08-31'). 못 읽으면 빈 문자열."""
    found = DATE_FULL.findall(plain(period))
    if not found:
        return "", ""
    def iso(parts):
        year, month, day = (int(p) for p in parts)
        if not (1 <= month <= 12 and 1 <= day <= 31):
            return ""
        return f"{year:04d}-{month:02d}-{day:02d}"
    start = iso(found[0])
    end = iso(found[1]) if len(found) > 1 else start
    return start, end


def page_title(item: dict) -> str:
    return f"{plain(item.get('title'))} — 아이랑 갈 만한 곳 | {BRAND}"


def page_description(item: dict) -> str:
    bits = [
        plain(item.get("regionLabel")),
        clamp(plain(item.get("period")), 60),
        clamp(plain(item.get("fee")), 40),
    ]
    head = " · ".join([b for b in bits if b])
    tip = kid_tip(item)
    text = f"{head}. {tip}" if head else tip
    return clamp(text, 150)


# ────────────────────────── 페이지 한 장 ──────────────────────────

def json_ld(item: dict, detail: dict, url: str, image: str, desc: str) -> dict:
    start, end = period_dates(item.get("period"))
    is_event = item.get("kind") == "festival"
    data: dict = {
        "@context": "https://schema.org",
        "@type": "Event" if is_event else "TouristAttraction",
        "name": plain(item.get("title")),
        "description": desc,
        "url": url,
        "image": image,
    }
    place = {
        "@type": "Place",
        "name": plain(item.get("regionLabel")) or "대한민국",
        "address": {
            "@type": "PostalAddress",
            "addressCountry": "KR",
            "addressLocality": plain((detail or {}).get("addr")) or plain(item.get("regionLabel")),
        },
    }
    if is_event:
        data["location"] = place
        data["eventStatus"] = "https://schema.org/EventScheduled"
        if start:
            data["startDate"] = start
        if end:
            data["endDate"] = end
        data["eventAttendanceMode"] = "https://schema.org/OfflineEventAttendanceMode"
        fee = plain(item.get("fee"))
        if "전 연령 무료" in plain(item.get("freeChild")) or "입장 무료" in plain(item.get("freeChild")) \
                or ("무료" in fee and "원" not in fee):
            data["offers"] = {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "KRW",
                "availability": "https://schema.org/InStock",
                "url": url,
            }
    else:
        data["address"] = place["address"]
        data["isAccessibleForFree"] = (
            "전 연령 무료" in plain(item.get("freeChild"))
            or "입장 무료" in plain(item.get("freeChild"))
            or ("무료" in plain(item.get("fee")) and "원" not in plain(item.get("fee")))
        )
    return data


def render_page(item: dict, detail: dict) -> str:
    pid = plain(item.get("id"))
    url = SITE + "p/" + pid + "/"
    title = page_title(item)
    desc = page_description(item)
    image = item_image(item, detail)
    official = official_link(item, detail)
    start, end = period_dates(item.get("period"))
    status = "진행 중" if item.get("status") == "live" else (
        "상시" if item.get("kind") == "regular" else "개막 예정"
    )

    rows = [
        ("지역", plain(item.get("regionLabel"))),
        ("기간", plain(item.get("period"))),
        ("요금", plain(item.get("fee"))),
        ("유아", plain(item.get("freeChild"))),
        ("주차", plain(item.get("parkingShort"))),
        ("예약", plain(item.get("booking"))),
        ("전화", plain((detail or {}).get("tel"))),
        ("확인일", plain((detail or {}).get("checkedAt") or "2026-12-12")),
    ]
    facts = "".join(
        f'        <div class="row"><dt>{html.escape(k)}</dt><dd>{html.escape(v)}</dd></div>\n'
        for k, v in rows
        if v
    )
    tips = [plain(t) for t in (item.get("kidTips") or []) if plain(t)][:4]
    tip_html = "".join(f"        <li>{html.escape(t)}</li>\n" for t in tips)

    data = json_ld(item, detail, url, image, desc)

    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}" />
<link rel="canonical" href="{url}" />
<meta name="robots" content="index,follow,max-image-preview:large" />
<meta name="theme-color" content="#1b6b4a" />
<!-- 카톡·SNS 미리보기 -->
<meta property="og:type" content="website" />
<meta property="og:site_name" content="{BRAND}" />
<meta property="og:title" content="{html.escape(title)}" />
<meta property="og:description" content="{html.escape(desc)}" />
<meta property="og:image" content="{html.escape(image)}" />
<meta property="og:url" content="{url}" />
<meta property="og:locale" content="ko_KR" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="icon" href="https://airang-kr.github.io/Kids-outing/icons/icon.svg" type="image/svg+xml" />
<script type="application/ld+json">
{json.dumps(data, ensure_ascii=False, indent=2)}
</script>
<style>
  :root {{ color-scheme: light dark; }}
  body {{ margin: 0; padding: 20px 16px 40px; font-family: Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif;
         background: #f5f6f8; color: #171a18; line-height: 1.55; }}
  main {{ max-width: 620px; margin: 0 auto; background: #fff; border: 1px solid #eceef0; border-radius: 18px; padding: 20px 18px; }}
  .crumb {{ margin: 0 0 10px; font-size: 12px; color: #626965; }}
  .crumb a {{ color: #1b6b4a; text-decoration: none; font-weight: 700; }}
  h1 {{ margin: 0 0 6px; font-size: 22px; line-height: 1.3; letter-spacing: -0.02em; }}
  .status {{ display: inline-block; margin: 0 0 12px; padding: 3px 8px; border-radius: 7px; font-size: 11px; font-weight: 800; background: #e7f4ed; color: #1b6b4a; }}
  img.hero {{ display: block; width: 100%; height: auto; border-radius: 14px; background: #f0f2ef; }}
  dl {{ display: grid; gap: 0; margin: 16px 0; border: 1px solid #eceef0; border-radius: 14px; overflow: hidden; }}
  .row {{ display: grid; grid-template-columns: 68px 1fr; gap: 10px; padding: 9px 12px; border-bottom: 1px solid #eceef0; font-size: 13px; }}
  .row:last-child {{ border-bottom: 0; }}
  dt {{ color: #626965; font-weight: 700; margin: 0; }}
  dd {{ margin: 0; }}
  h2 {{ font-size: 15px; margin: 18px 0 8px; }}
  ul {{ margin: 0; padding-left: 18px; font-size: 13.5px; }}
  li {{ margin-bottom: 6px; }}
  .cta {{ display: inline-block; margin-top: 18px; padding: 11px 16px; border-radius: 12px; background: #1b6b4a; color: #fff;
          font-size: 13.5px; font-weight: 800; text-decoration: none; }}
  .official {{ display: inline-block; margin: 8px 12px 0 0; font-size: 13px; color: #1f639e; }}
  footer {{ max-width: 620px; margin: 14px auto 0; font-size: 11.5px; color: #8a918d; text-align: center; }}
</style>
</head>
<body>
<main>
  <p class="crumb"><a href="https://airang-kr.github.io/Kids-outing/">{BRAND}</a> · 전국 아이 축제·나들이</p>
  <h1>{html.escape(plain(item.get("title")))}</h1>
  <p class="status">{html.escape(status)}</p>
  <img class="hero" src="{html.escape(image)}" alt="{html.escape(plain(item.get('title')))} 사진" />
  <dl>
{facts}  </dl>
  <h2>아이와 가기 전에</h2>
  <ul>
{tip_html}  </ul>
  <p>
    <a class="cta" href="https://airang-kr.github.io/Kids-outing/?pick={html.escape(pid)}">지도·후기까지 한 번에 보기</a>
    <a class="official" href="{html.escape(official)}" target="_blank" rel="noopener">공식 안내 보기</a>
  </p>
</main>
<footer>{BRAND} — 전국 아이 축제·특별전과 상시 나들이 186곳, 주차 꿀팁과 반값·혜택까지</footer>
<script>location.replace('../../?pick=' + encodeURIComponent('{html.escape(pid)}'));</script>
</body>
</html>
"""


# ────────────────────────── 사이트맵 ──────────────────────────

def render_sitemap(items: list[dict], today: str) -> str:
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        "  <url>",
        f"    <loc>{SITE}</loc>",
        f"    <lastmod>{today}</lastmod>",
        "    <changefreq>daily</changefreq>",
        "    <priority>1.0</priority>",
        "  </url>",
    ]
    for item in items:
        pid = plain(item.get("id"))
        lines += [
            "  <url>",
            f"    <loc>{SITE}p/{pid}/</loc>",
            f"    <lastmod>{today}</lastmod>",
            "    <changefreq>weekly</changefreq>",
            "    <priority>0.7</priority>",
            "  </url>",
        ]
    lines.append("</urlset>")
    return "\n".join(lines) + "\n"


# ────────────────────────── 실행 ──────────────────────────

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mirror", default="", help="사이트맵 사본을 둘 배포 저장소 경로")
    parser.add_argument("--today", default="2026-12-12", help="sitemap lastmod (YYYY-MM-DD)")
    args = parser.parse_args()

    items, details = load_items()
    if not items:
        print("장소 데이터를 읽지 못했어요.")
        return 1

    out_root = os.path.join(APP, "p")
    if os.path.isdir(out_root):
        shutil.rmtree(out_root)

    seen = set()
    written = 0
    for item in items:
        pid = plain(item.get("id"))
        if not pid or pid in seen:
            continue
        seen.add(pid)
        folder = os.path.join(out_root, pid)
        os.makedirs(folder, exist_ok=True)
        detail = details.get(pid.replace("tourapi-", ""), {}) if pid.startswith("tourapi-") else {}
        with open(os.path.join(folder, "index.html"), "w", encoding="utf-8") as handle:
            handle.write(render_page(item, detail))
        written += 1

    sitemap = render_sitemap(items, args.today)
    with open(os.path.join(APP, "sitemap.xml"), "w", encoding="utf-8") as handle:
        handle.write(sitemap)

    if args.mirror:
        mirror = os.path.abspath(os.path.join(APP, args.mirror))
        if os.path.isdir(mirror):
            with open(os.path.join(mirror, "sitemap.xml"), "w", encoding="utf-8") as handle:
                handle.write(sitemap)

    print(f"장소 페이지 {written}개 · sitemap URL {written + 1}개 → {out_root}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
