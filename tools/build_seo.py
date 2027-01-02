#!/usr/bin/env python3
"""장소별 정적 페이지(p/<장소ID>/)·지역·테마 가이드(guide/<slug>/)·sitemap.xml을 만든다.

왜 필요한가
- 앱은 한 장짜리 HTML이라 카톡·SNS로 링크를 보내면 미리보기가 늘 같은 앱 소개로 떴다.
  장소마다 정적 페이지를 두면 그 장소 사진·제목이 미리보기(OG)로 뜬다.
- 검색(구글·네이버)에는 <head> 메타·JSON-LD·본문이 그대로 읽히고,
  사람이 열면 그 페이지가 곧바로 메인 앱의 ?pick= 한 장 뷰로 넘어간다.
- 부모들이 실제로 검색창에 치는 말("서울 아이랑 가볼만한곳", "비 오는 날 아이랑 실내")에
  맞춘 지역·테마 가이드 60여 장을 두면, 장소 목록만으로는 잡기 어려운 검색어를 받는다.
  가이드 본문에는 조건에 맞는 장소 목록이 정적 HTML로 그대로 들어 있어 JS 없이도 색인된다.

데이터는 앱과 똑같은 것을 쓴다(FESTIVALS + REGULARS + 중복 제거·6개월 밖 제외한 TourAPI = 202곳).
그래서 앱에 장소를 추가하고 이 스크립트를 다시 돌리면 페이지·가이드·사이트맵이 함께 늘어난다.

실행:
    python3 tools/build_seo.py                       # p/ · guide/ · sitemap.xml 생성
    python3 tools/build_seo.py --mirror ../repos/kids-outing
"""
from __future__ import annotations

import argparse
import base64
import datetime
import hashlib
import html
import json
import math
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

SITE = "https://airangpolzzak.kr/"
# 캐시 버스트 판올 — 카톡은 og 이미지를 오래 캐시한다. 이미지를 바꾸면 이 값을 올린다.
# v101: 보딩패스 톤 새 공유 카드는 파일 이름에도 판올을 붙인다(icons/og-wide-v101.png).
# v103: 공유 카드에서 장소 수 숫자를 뺀 숫자 없는 보딩패스(icons/og-wide-v103.png)로 새로 그린다.
# v104: 커스텀 도메인(airangpolzzak.kr)으로 이전 — 절대 주소 전부 SITE 기준, 공유 카드 URL 문구도 새 도메인(og-wide-v104.png).
# v105: 지도 확대 후 드래그 이동 복구 — 캐시 판올만 올린다(공유 카드 그림은 v104와 같음 → og-wide-v105.png).
# v106: 이미지 경량화·점진 렌더·CLS 제거 — 공유 카드는 814KB PNG → 경량 JPG(og-wide-v106.jpg, 그림은 v105와 같음).
# v107: 아이폰 키보드·하단 탭바 버그 수정 — 캐시 판올만 올린다(공유 카드 그림은 v106 JPG와 같음 → og-wide-v107.jpg).
# v108: 지역명 검색 오탐 수정 — 캐시 판올만 올린다(공유 카드 그림은 v107 JPG와 같음 → og-wide-v108.jpg).
# v109: 다중 사진 갤러리·전체 화면 사진 뷰어 — 캐시 판올만 올린다(공유 카드 그림은 v108 JPG와 같음 → og-wide-v109.jpg).
# v111: 일일 업데이트(상시 전환 4곳·호미곶 해맞이축전·정보 보강 6곳) — 캐시 판올만 올린다(공유 카드 그림은 v110 JPG와 같음 → og-wide-v111.jpg).
# v116: UI 개편 3종(예약 오픈 1줄 콤팩트·이번 주말 사진 3배·상세 히어로 사진) + 아이폰 Safari 상단 잘림·스와이프 과민 닫기 수정 — 캐시 판올만 올린다(그림은 v115 JPG와 같음 → og-wide-v116.jpg).
# v118: 일일 업데이트(안동 암산얼음축제 신규·주제 불일치 사진 7곳 교체·동대문 눈썰매장 개장·정보 보강 3곳) — 캐시 판올만 올린다(그림은 v117 JPG와 같음 → og-wide-v118.jpg).
# v117: 공공누리 제3유형(원본 무편집) 사진 장소 추가 — 캐시 판올만 올린다(그림은 v116 JPG와 같음 → og-wide-v117.jpg).
#       제3유형 장소 페이지는 공유 미리보기(og:image)에 그 사진을 쓰지 않는다(2차 가공 금지 → 기본 심볼 카드).
# v115: 미확보 장소 실사 확보 9곳 — 캐시 판올만 올린다(그림은 v114 JPG와 같음 → og-wide-v115.jpg).
# v114: 찜 코스(폴더)·?picks 공유 확장, 예약 오픈 띠, 자연어 검색 — 그림은 v113 JPG와 같음 → og-wide-v114.jpg.
# v113: 겨울방학 신규 1차 배치 44곳 — 캐시 판올만 올린다(그림은 v112 JPG와 같음 → og-wide-v113.jpg).
# v112: P0 정비(세종수목원 중복 병합·검색 색인 확장·image_credit 132곳·CSP·후기 지연 로드) — 캐시 판올만 올린다(그림은 v111 JPG와 같음 → og-wide-v112.jpg).
# v120: 상세 사진 위 라이선스 칩 제거·사진 아래 출처 한 줄(제3유형은 ⓘ로 펼침) — 캐시 판올만 올린다(그림은 v119 JPG와 같음 → og-wide-v120.jpg).
# v121: 포켓몬 화석 박물관 특별전 1번 사진을 직접 촬영 배너(img/opt/fest-gwangju-pokemon.jpg)로 교체 — 캐시 판올만 올린다(그림은 v120 JPG와 같음 → og-wide-v121.jpg).
# v122: 일일 업데이트(수기 1곳 신규 평택 무봉산·종료 22곳 정리·TourAPI 47건) — 캐시 판올만 올린다(그림은 v121 JPG와 같음 → og-wide-v122.jpg).
# v123: 서비스 소개에서 광고 유무 문구 제거(llms.txt·llms-full.txt) — 캐시 판올만 올린다(그림은 v122 JPG와 같음 → og-wide-v123.jpg).
# v124: v200 Phase 1 — 홈 재구성(사진 Peek Rail·칩 1줄·예약 오픈 1줄 띠·4탭) + 공개 제목·소개에서 변동 숫자 제거 — 캐시 판올만 올린다(그림은 v123 JPG와 같음 → og-wide-v124.jpg).
# v125: 카테고리 전수 교정(놀이·테마파크·동물원·눈축제·야간·주차무료·과학관·겨울·눈썰매·무료) + 홈 카테고리 사진 타일·전체/축제/상시 스위치·지도 FAB 제거·예약 스트립 날짜 고정 — 캐시 판올만 올린다(그림은 v124 JPG와 같음 → og-wide-v126.jpg).
# v127: 0곳 시·군 발굴 신규 57곳(수기 651 + TourAPI 32 = 683곳) + 카드 메타 말줄임 CSS — 캐시 판올만 올린다(그림은 v126 JPG와 같음 → og-wide-v127.jpg).
# v128: 홈 화면에 추가 안내(홈 1줄 바 + 저장 탭 기기별 카드) · 지도·저장·가이드 탭 v200 토큰 통일 — 캐시 판올만 올린다(그림은 v127 JPG와 같음 → og-wide-v128.jpg).
# v129: 강릉 정동진 해맞이 빠른 추가(수기 652 + TourAPI 32 = 684곳) — 캐시 판올만 올린다(그림은 v128 JPG와 같음 → og-wide-v129.jpg).
# v130: v128 대기 후보 검증 통과 96곳 추가(수기 748 + TourAPI 32 = 780곳) — 캐시 판올만 올린다(그림은 v129 JPG와 같음 → og-wide-v130.jpg).
# v131: 네이버 여행 커넥트 숙소 레일(상세 시트) + 제휴 고지 — og-wide-v131.jpg(그림은 v130과 같음)
# v132: 전국 21개 여행 커넥트 숙소 — 장소 좌표 기준 40km 이내 가까운 순 최대 3곳 자동 매칭 — og-wide-v132.jpg(그림은 v131과 같음)
# v133: 예약 오픈 5건 제한 해제 + 곧 열리는 예약(8~35일) + 공식 확인 bookingOpen 13곳 추가 — 캐시 판올만 올린다(그림은 v132 JPG와 같음 → og-wide-v133.jpg)
# v134: 버그 TOP5(신정 휴관 파싱·주말 추천·전시·공연 필터·임시 휴관 배지·장소 수 정리) + 숙소 CTA 문구·색·위치 + place_id 계측 — 캐시 판올만 올린다(그림은 v133 JPG와 같음 → og-wide-v134.jpg)
# v135: 상세 시트 아이콘 점프 버튼 바(#sheetJumpBar, sticky · scroll-spy) + 제목 중복 정리 + detail_jump_click 계측 — 캐시 판올만 올린다(그림은 v134 JPG와 같음 → og-wide-v135.jpg)
# v136: 상세 점프 바 '후기' 버튼(#sheetJumpBar 5버튼) + 후기 입력 중 아이폰 키보드 가림(review-typing) — 캐시 판올만 올린다(그림은 v135 JPG와 같음 → og-wide-v136.jpg)
# v137: 지도 탭 리디자인 A안 · 컬러 1(시·도 파스텔) — 바다 그라디언트 · 18개 시·도 파스텔 채움 · 전국 12버블(실시간 개수) · 제주 완전 노출 · 안내/범례 지도 밖 한 줄 · 검색+필터 한 줄 — 캐시 판올만 올린다(그림은 v136 JPG와 같음 → og-wide-v137.jpg)
# v138: 지도 시·군·구 실제 경계선 256개(내부 공유 485구간 · SGIS 공공누리 제1유형·vuski/admdongkor CC BY 4.0) + 지도 행정경계 출처 표기 — 캐시 판올만 올린다(그림은 v137 JPG와 같음 → og-wide-v138.jpg)
# v139: 씨랄라 워터파크(sealala-waterpark) 1곳 제외 — 캐시 판올만 올린다(그림은 v138 JPG와 같음 → og-wide-v139.jpg)
# v140: 일일 업데이트 — 온천·스파 3곳 최신화 · 축제 상태 정리(ended 17·live 6·soon 1) · 상시 전환 7곳(에버랜드·서울랜드·이월드·경주APEC기념공원·퍼스트가든·비체올린·인천도시역사관) · 신규 41곳 · TourAPI 35건 — 캐시 판올만 올린다(그림은 v139 JPG와 같음 → og-wide-v140.jpg)
# v141: 눈썰매 사진 전면 개편 — 실제 한국 실사 6곳(포항·대관령·거창·용인·대전·동대문) · AI 참고 이미지 28곳 · 광주 패밀리랜드 눈썰매장 신규 — 캐시 판올만 올린다(그림은 v140 JPG와 같음 → og-wide-v141.jpg)
# v142: 광주시 워터파크 공공누리 실사 교체 + 겨울 28곳 대표 사진(assets/snap-winter/*.jpg · AI 참고 이미지) + 운영 정보 요약 포스터(assets/posters-winter/*.jpg) 갤러리 2번째 장 — 캐시 판올만 올린다(그림은 v141 JPG와 같음 → og-wide-v142.jpg)
# v144: 상세·필터·반값여행 UI 개편(히어로 275px·점프 바 5버튼 40px·혜택 바텀시트·필터 섹션/아이콘 통일·로고 홈 복귀) — 캐시 판올만 올린다(그림은 v142 JPG와 같음 → og-wide-v144.jpg)
# v145: 1/2 일일 업데이트(TourAPI 24건·수기 상태 9건·대관령 날짜 정정·혜택 문구·해운대 빛축제·광복로 트리축제 제3유형 정정) — 캐시 판올만 올린다(그림은 v144 JPG와 같음 → og-wide-v145.jpg)
# v146: 네이버 여행 커넥트 숙소 21→108곳 + 호텔 카드 다중 사진(점 인디케이터·‹ › 버튼·사진 탭 넘김) · 최대 5곳 — 캐시 판올만 올린다(그림은 v145 JPG와 같음 → og-wide-v146.jpg)
# v147: 종료 행사 완전 숨김·1회성 데이터 삭제 — 캐시 판올만 올린다(그림은 v146 JPG와 같음 → og-wide-v147.jpg)
# v148: 실사 사진 확인 숙소 73곳만 노출(호텔 108→73 · 사진 없는 35곳은 JSON 보관) — 캐시 판올만 올린다(그림은 v147 JPG와 같음 → og-wide-v148.jpg)
# v149: 아이랑 호캉스(역방향) — 숙소 73곳 목록·지역/특징 필터·근처 갈 곳 N곳 · 숙소 상세(네이버 가격 비교 + 이 숙소 근처 아이랑 갈 만한 곳 5곳 · ?hotel= 딥링크) — 캐시 판올만 올린다(그림은 v148 JPG와 같음 → og-wide-v149.jpg)
# v150: 호캉스 사진 터치 스와이프(목록 카드·숙소 상세 히어로) + 73곳 중 45곳에 TourAPI 부대시설·체험 실사 117장 추가(총 342장) · 사진에서 근거가 생긴 태그 11곳 갱신 — 캐시 판올만 올린다(그림은 v149 JPG와 같음 → og-wide-v150.jpg).
VER = "150"
DEFAULT_OG = SITE + "icons/og-wide-v" + VER + ".jpg?v=" + VER

# v106: 180KB가 넘는 외부 사진은 로컬 경량 JPG(img/opt/, 긴 변 960px)로 바꿔 쓴다 — 앱(index.html OPT_IMG)과 같은 표.
OPT_IMAGES = {}
_opt_path = os.path.join(APP, "data", "opt-images.json")
if os.path.isfile(_opt_path):
    try:
        with open(_opt_path, encoding="utf-8") as _opt_fh:
            OPT_IMAGES = json.load(_opt_fh)
    except (ValueError, OSError):
        OPT_IMAGES = {}
BRAND = "아이랑폴짝"

# 계절이 안 맞는 사진은 가이드 대표 사진(og:image)으로 쓰지 않는다.
# 2026-12-15: 청주 무심천 썰매장 TourAPI 사진이 봄 벚꽃 하천이라 guide/sled/ 공유 카드가 봄 사진으로 노출됐다.
SEASON_BLOCKED_IMAGES = {
    "https://tong.visitkorea.or.kr/cms/resource/36/3503536_image2_1.jpg",
}

# 장소 페이지(p/<id>/)를 사람이 열면 앱의 ?pick= 한 장으로 넘긴다.
# v73: 검색·직접 방문(검색 유입)에서는 자동 이동하지 않는다 — 이 페이지의 내용을 그대로 읽고
#      상단 버튼으로 앱에 가게 한다. 우리 가이드 카드에서 누른 경우(?from=guide)에만 이어서 보낸다.
# 가이드 목록에서 카드를 눌러 들어왔으면 보던 가이드 주소(?back=)도 함께 넘겨 주어
# 상세를 닫았을 때 앱 첫 화면이 아니라 보던 가이드 목록으로 돌아갈 수 있게 한다.
PICK_REDIRECT_JS = """
(function () {
  var q = location.search || "";
  // 검색·직접 열람은 이 정적 페이지에서 내용을 읽도록 자동 이동하지 않는다(v73).
  if (!/[?&]from=guide(?:&|$)/.test(q)) return;
  var ref = "";
  try { ref = String(document.referrer || ""); } catch (err) { ref = ""; }
  var isGuidePage = /\\/guide\\/[^?#]*/.test(ref) || /\\/guide\\/?$/.test(ref);
  var next = "../../?pick=" + encodeURIComponent("__PID__") + "&from=guide";
  // v86: 가이드에서 넘어온 utm_source(어느 글에서 왔는지)를 앱 주소까지 그대로 넘긴다.
  try {
    var utm = /[?&]utm_source=([^&#]+)/.exec(q);
    if (utm && utm[1]) {
      var source = decodeURIComponent(utm[1].replace(/\\+/g, " ")).replace(/[\\x00-\\x1f\\x7f]+/g, " ")
        .replace(/\\s+/g, " ").trim().slice(0, 40);
      if (source) next += "&utm_source=" + encodeURIComponent(source);
    }
  } catch (err) { /* 추적 값이 이상해도 이동은 그대로 */ }
  if (isGuidePage) next += "&back=" + encodeURIComponent(ref);
  location.replace(next);
})();
""".strip()

# 가이드 목록에서 장소를 보러 갔다가 돌아왔을 때 보던 스크롤 자리를 지킨다(assets/guide.js).
# 가이드 HTML 본문은 그대로 두고, 스크립트는 외부 파일 하나만 붙인다(인라인 스크립트 없음 = 검색·JS 꺼짐 환경 동일).


# ────────────────────────── 앱 데이터 읽기 ──────────────────────────

def load_items() -> tuple[list[dict], dict, list[dict], str, list[dict]]:
    """index.html의 앱 스크립트를 DOM 스텁에서 한 번 돌려 ALL_ITEMS를 받아 온다.

    돌아오는 값: (전체 항목, 상세, 혜택, 혜택 확인일, 앱의 인기·진행중 순 상위 20곳)
    홈 <noscript> 목록은 앱과 같은 정렬(KidsCore.sortByHotness)을 그대로 쓴다.
    """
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
        + "items: (typeof publicItems === 'function' ? publicItems() : ALL_ITEMS),"
        + "details: (window.KIDS_TOURAPI && window.KIDS_TOURAPI.details) || {},"
        + "benefits: (window.KIDS_BENEFITS && window.KIDS_BENEFITS.benefits) || [],"
        + "benefitsCheckedAt: (window.KIDS_BENEFITS && window.KIDS_BENEFITS.checked_at) || '',"
        + "top: (window.KidsCore && KidsCore.sortByHotness ? KidsCore.sortByHotness(typeof publicItems === 'function' ? publicItems() : ALL_ITEMS) : ALL_ITEMS)"
        + ".slice(0, 20).map(function (x) { return {id: x.id, title: x.title, kind: x.kind, region: x.regionLabel || ''}; })"
        + "});"
    )
    bundle = json.loads(ctx.eval("__seo"))
    return (
        bundle["items"],
        bundle["details"],
        bundle["benefits"],
        bundle["benefitsCheckedAt"],
        bundle.get("top") or [],
    )


# ────────────────────────── 글 다듬기 ──────────────────────────

def plain(value) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def clamp(text: str, limit: int) -> str:
    text = plain(text)
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rsplit(" ", 1)[0] or text[: limit - 1]
    return cut + "…"


def short_clause(text, limit: int) -> str:
    """'…' 없이 절 경계(가운뎃점·쉼표·괄호)에서만 자른다(v106 — '….' 중간 잘림 제거)."""
    text = plain(text)
    if not text or len(text) <= limit:
        return text
    for seps in ((" · ", " / ", "; ", " ("), (" · ", " / ", "; "), (" · ", " / "), (" · ",), (", ",)):
        parts = re.split("|".join(re.escape(s) for s in seps), text)
        out = parts[0].strip()
        if not out:
            continue
        for part in parts[1:]:
            cand = out + " · " + part.strip()
            if len(cand) <= limit:
                out = cand
            else:
                break
        if out:
            return out.rstrip(" ,·/-")
    return text[:limit].rsplit(" ", 1)[0].rstrip(" ,·/-")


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
        raw = plain(candidate)
        # v121: 사이트 안 경량 사진(img/opt/<id>.jpg — 직접 촬영·앱 대표 사진)은 절대 주소로 올린다.
        #       앱의 normalizeImageUrl과 같은 형식만 허용한다(OG·JSON-LD는 https 절대 주소만 받는다).
        if re.match(r"^img/opt/[A-Za-z0-9._-]+\.jpe?g$", raw):
            return SITE + raw
        # v142: 겨울 대표 사진(assets/snap-winter/<id>.jpg)과 운영 정보 요약 포스터(assets/posters-winter/<id>.jpg)도 절대 주소로 올린다.
        if re.match(r"^assets/(?:snap-winter|posters-winter)/[a-z0-9-]+\.jpe?g$", raw):
            return SITE + raw
        url = https_url(candidate)
        # v142: 경량 사진 표(OPT_IMAGES)에 있는 주소는 원본 경로 모양과 상관없이 로컬 경량 JPG를 쓴다.
        #       (광주시 워터파크 공식 사진 = /common/file/img/view.do… 가 /common/ 필터에 걸리지 않게)
        if url and url in OPT_IMAGES:
            return SITE + OPT_IMAGES[url].lstrip("/")
        # TourAPI 썸네일 주소가 아닌 엑박·로고 파일은 걸러 낸다.
        if url and not re.search(r"no_image|noimage|/common/", url, re.I):
            # 계절이 안 맞는 사진(봄 벚꽃 등)은 카드·공유에 쓰지 않는다(2026-12-15).
            if url in SEASON_BLOCKED_IMAGES:
                continue
            # v106: 큰 외부 사진은 로컬 경량 JPG로(절대 주소 — OG·JSON-LD는 https 절대 주소만 받는다).
            local = OPT_IMAGES.get(url)
            if local:
                return SITE + local.lstrip("/")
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
        if re.search(r"TourAPI|한국관광공사|실시간 연계|공식 안내 확인|연령별 요금", tip):
            continue
        return tip
    fallback = plain(item.get("freeChild")) or plain(item.get("booking"))
    if re.search(r"공식 안내 확인|TourAPI|연령별 요금", fallback):
        return ""
    return fallback


DATE_FULL = re.compile(r"(20\d{2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})")
DATE_MD = re.compile(r"(\d{1,2})\s*[.\-\/]\s*(\d{1,2})")
DATE_BARE = re.compile(r"[~\-–]\s*(\d{1,2})(?![\d.:])(?!\s*시)")


def period_dates(period: str) -> tuple[str, str]:
    """기간 문자열의 첫 날짜·마지막 날짜 → ('2026-12-18', '2026-12-27'). 못 읽으면 빈 문자열.

    v84: core.js endDate()와 같은 규칙 — "2026.12.18(금) ~ 12.27(일)"처럼 뒤 날짜에 연도가 없거나
    "~20"처럼 일만 적혀도 버리지 않고, 날짜 토큰을 모두 모아 가장 이른 날과 가장 늦은 날을 고른다.
    "09:30~17:30" 같은 시각의 숫자는 날짜로 읽지 않는다.
    """
    text = plain(period)
    if not text:
        return "", ""
    tokens: list[dict] = []
    for m in DATE_FULL.finditer(text):
        tokens.append({"at": m.start(), "to": m.end(), "year": int(m.group(1)),
                       "month": int(m.group(2)), "day": int(m.group(3))})

    def taken(at: int) -> bool:
        return any(t["at"] <= at < t["to"] for t in tokens)

    for m in DATE_MD.finditer(text):
        if taken(m.start()):
            continue
        tokens.append({"at": m.start(), "to": m.end(), "month": int(m.group(1)), "day": int(m.group(2))})
    for m in DATE_BARE.finditer(text):
        if taken(m.start()):
            continue
        prev = None
        for t in tokens:
            if t["at"] < m.start() and (prev is None or t["at"] > prev["at"]):
                prev = t
        if prev:
            tokens.append({"at": m.start(), "to": m.end(), "month": prev["month"], "day": int(m.group(1))})
    if not tokens:
        return "", ""
    tokens.sort(key=lambda t: t["at"])
    today = datetime.date.today()
    year = today.year
    days: list[datetime.date] = []
    for t in tokens:
        if t.get("year"):
            year = t["year"]
        elif t["month"] < today.month - 6:
            year += 1
        month, day = t["month"], t["day"]
        if not (1 <= month <= 12 and day >= 1):
            continue
        try:
            days.append(datetime.date(year, month, day))
        except ValueError:
            continue
    if not days:
        return "", ""
    days.sort()
    return days[0].isoformat(), days[-1].isoformat()


PARKING_PARTIAL_RE = re.compile(r"유료|최초|\d+\s*시간\s*무료|\d+\s*분\s*무료|회차\s*무료|인증\s*시|이용\s*시|구매\s*시|영수증|사전정산|이후")


def is_parking_free(item: dict) -> bool:
    """주차가 무료인 곳 — 앱의 KidsCore.isParkingFree와 같은 규칙(v125).

    parkingShort에 '무료'가 있어도 '최초 30분 무료·이용 시 2시간 무료·유료' 같은 부분·조건부는
    무료로 세지 않는다. 명시 예외(공영 무료 주차장이 따로 있는 곳 등)는 keep으로 되살린다.
    """
    iid = plain(item.get("id"))
    if iid in PARKING_FREE_DROP_IDS:
        return False
    if iid in PARKING_FREE_KEEP_IDS:
        return True
    ps = plain(item.get("parkingShort"))
    if "무료" not in ps:
        return False
    return PARKING_PARTIAL_RE.search(ps) is None


def is_free(item: dict) -> bool:
    """입장 자체가 무료인 곳 — 앱의 무료 필터(KidsCore.isFreeEntry)와 같은 규칙(v73·v125 통일).

    ① 괄호 안 비고를 지운 뒤 ② 유료·할인·예매가 있으면 무료가 아니고
    ③ '무료'로 시작하거나 입장 무료·관람 무료·전 연령 무료가 있으면 무료로 센다.
    '36개월 미만 무료'처럼 유아만 면제되는 곳은 무료로 세지 않는다.
    v125: '입장 무료 … 일부 유료'·'관람료 무료'·'상설전시 무료' 등으로 빠졌던 12곳은 명시 목록으로 더한다.
    """
    if plain(item.get("id")) in FREE_EXTRA_IDS:
        return True
    fee = re.sub(r"\([^)]*\)", " ", str(item.get("fee") or ""))
    if re.search(r"유료|할인|예매", fee):
        return False
    if re.match(r"^\s*무료", fee):
        return True
    return re.search(r"입장\s*무료|관람\s*무료|전\s*연령\s*무료", fee) is not None


def is_indoor(item: dict) -> bool:
    return plain(item.get("env")) == "indoor"


SNOW_WORDS = re.compile(r"눈썰매|썰매|스노우|슬라이딩")
# v125: 겨울 나들이(winter) — 스케이트·빙상·아이스링크·아이스월드·얼음썰매·윈터 포함(권역 겨울도 같은 낱말).
WINTER_TITLE_RE = re.compile(r"겨울|눈썰매|스키|빙어|얼음|눈축제|스케이트|스케이팅|빙상|아이스링크|아이스월드|얼음썰매|윈터")
WINTER_WORDS = re.compile(r"겨울|눈|빛|크리스마스|산타|스케이트|스케이팅|썰매|스노우|눈꽃|얼음|빙어|빙상|아이스링크|아이스월드|윈터")
EXP_WORDS = re.compile(r"동물원|수족관|아쿠아|생태|과학관|박물관|체험관|전시관|미술관")


def item_text(item: dict) -> str:
    """제목·기간·상태를 한 줄로 붙인 검색용 문자열."""
    return " ".join([plain(item.get("title")), plain(item.get("period")),
                     plain(item.get("statusLabel")), plain(item.get("freeChild"))])


def is_snow_sled(item: dict) -> bool:
    if plain(item.get("id")) in SLED_EXTRA_IDS:
        return True
    return SNOW_WORDS.search(plain(item.get("title"))) is not None


def is_winter(item: dict) -> bool:
    """겨울 나들이 — 앱의 KidsCore.winterMatch와 같은 규칙(v125)."""
    if plain(item.get("id")) in WINTER_EXTRA_IDS:
        return True
    return WINTER_TITLE_RE.search(plain(item.get("title"))) is not None


def is_winterish(item: dict) -> bool:
    """겨울에 갈 만한 곳: 실내이거나 제목·기간에 겨울 낱말이 있는 곳."""
    return is_indoor(item) or WINTER_WORDS.search(item_text(item)) is not None


def has_facility(item: dict, word: str) -> bool:
    """앱의 시설 판정과 같은 규칙: 설명에 낱말이 있고 부정형이 아니면 '있음'."""
    parts = [plain(item.get("parkingShort")), plain(item.get("freeChild")),
             plain(item.get("booking")), plain(item.get("fee"))]
    for key in ("kidTips", "parkingTips"):
        parts += [plain(t) for t in (item.get(key) or [])]
    text = "\n".join(parts)
    at = text.find(word)
    while at >= 0:
        tail = text[at:at + len(word) + 14]
        if not re.search(r"없|불가|미운영|미비|아니", tail):
            return True
        at = text.find(word, at + len(word))
    return False


def app_facility_true(item: dict, key: str) -> bool:
    """앱의 편의시설 필터와 같은 판정(v73): 공식 확인값이 있으면 그 값을 먼저 쓴다.

    data/facilities.js에 그 장소가 있으면 그 값(true/false/unknown)이 우선이고,
    없을 때만 안내문(has_facility)으로 본다. 그래서 가이드와 앱 필터 숫자가 같아진다.
    """
    info = (load_facilities().get("items") or {}).get(plain(item.get("id")))
    if isinstance(info, dict) and key in info:
        return info.get(key) is True
    if key == "nursing":
        return has_facility(item, "수유실")
    if key == "diaper":
        return has_facility(item, "기저귀")
    return False


def nursing_ok(item: dict) -> bool:
    """수유실 가이드 = 앱 🍼 수유실 필터와 같은 기준(공식 확인 47곳 + 안내문 9곳 = 56곳)."""
    return app_facility_true(item, "nursing")


def in_month(item: dict, month: str) -> bool:
    """기간이 그 달을 걸치면 True (month = '2026-12')."""
    start, end = period_dates(item.get("period"))
    if not start:
        return False
    return start[:7] <= month <= end[:7]


def page_title(item: dict) -> str:
    return f"{plain(item.get('title'))} — 아이랑 갈 만한 곳 | {BRAND}"


def page_description(item: dict) -> str:
    """검색 결과에 보이는 150자 이내 설명 — '….'로 문장 중간이 잘리지 않게 문장 경계에서 닫는다(v106)."""
    bits = [
        plain(item.get("regionLabel")),
        short_clause(item.get("period"), 55),
        short_clause(item.get("fee"), 36),
    ]
    head = " · ".join([b for b in bits if b])
    tip = short_clause(kid_tip(item), 85) if kid_tip(item) else ""
    text = f"{head}. {tip}" if (head and tip) else (head or tip)
    text = plain(text).replace("..", ".")
    if len(text) <= 150:
        return text
    # 1) 문장 경계에서 150자 안에 들어오는 문장까지
    out = ""
    for sent in re.split(r"(?<=[.!?])\s+", text):
        cand = (out + " " + sent).strip()
        if len(cand) <= 150:
            out = cand
        else:
            break
    if len(out) >= 60:
        return out
    # 2) 한 문장이 150자를 넘으면 절 경계(가운뎃점·쉼표)에서 자르고 마침표로 닫는다
    out = ""
    for part in re.split(r"\s*(?: · |,\s| / )\s*", text):
        cand = (out + (" · " if out else "") + plain(part)).strip()
        if len(cand) + 1 > 150:
            break
        out = cand
    if not out:
        out = text[:149].rsplit(" ", 1)[0]
    out = out.rstrip(" ,·/—-.")
    return (out + ".") if out else text[:150]


# ────────────────────────── 장소 페이지 한 장 ──────────────────────────

def haversine_km(a: dict, b: dict) -> float:
    try:
        lat1, lng1 = float(a.get("lat")), float(a.get("lng"))
        lat2, lng2 = float(b.get("lat")), float(b.get("lng"))
    except (TypeError, ValueError):
        return 1e9
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lng2 - lng1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def region_guide_slug(item: dict) -> str:
    """지역 라벨("서울 강남구")로 그 시·도 가이드 slug를 찾는다."""
    label = plain(item.get("regionLabel"))
    for slug, name, _neighbors in REGIONS:
        if label.startswith(name):
            return slug
    return ""


def theme_guide_slug(item: dict) -> str:
    """장소 성격에 맞는 테마 가이드 하나 — 가이드가 실제로 있는 slug만 돌려준다."""
    text = item_text(item)
    if is_snow_sled(item):
        return "sled"
    if "크리스마스" in text or "산타" in text:
        return "christmas"
    if is_indoor(item) and is_free(item):
        return "indoor-free"
    if is_indoor(item):
        return "indoor"
    if is_free(item):
        return "free"
    return "weekend"


def related_items(item: dict, items: list[dict], limit: int = 4) -> list[dict]:
    """같은 권역에서 가까운 순으로 limit곳(자기 자신 제외)."""
    same = [x for x in items if x is not item and x.get("id") != item.get("id")
            and plain(x.get("region")) == plain(item.get("region"))]
    same.sort(key=lambda x: haversine_km(item, x))
    return same[:limit]


def breadcrumb_ld(item: dict, url: str, region_slug: str) -> dict:
    crumbs = [{"@type": "ListItem", "position": 1, "name": BRAND, "item": SITE}]
    if region_slug:
        crumbs.append({
            "@type": "ListItem", "position": 2,
            "name": f"{plain(item.get('regionLabel'))} 아이랑 가볼만한곳".strip(),
            "item": SITE + "guide/" + region_slug + "/",
        })
    else:
        crumbs.append({"@type": "ListItem", "position": 2, "name": "지역·테마 가이드",
                       "item": SITE + "guide/index.html"})
    crumbs.append({"@type": "ListItem", "position": 3, "name": plain(item.get("title")), "item": url})
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": crumbs}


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
        if is_free(item) or ("무료" in fee and "원" not in fee):
            data["offers"] = {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "KRW",
                "availability": "https://schema.org/InStock",
                "url": url,
            }
    else:
        data["address"] = place["address"]
        data["isAccessibleForFree"] = is_free(item)
    return data


def p_fee_short(item: dict, detail: dict) -> str:
    """앱의 feeShort 과 같은 규칙 — 한 칸에 들어갈 짧은 요금."""
    if plain(item.get("feeLabel")):
        return plain(item.get("feeLabel"))
    raw = plain((detail or {}).get("fee")) or plain(item.get("fee"))
    if not raw:
        return "확인 필요"
    short = re.sub(r"\([^)]*\)", " ", raw).strip()
    if re.match(r"^(무료|입장\s*무료|전\s*연령\s*무료)", short):
        return "무료"
    m = re.search(r"([\d,]{3,})\s*원", raw)
    if m:
        return m.group(1) + "원~"
    if "무료" in raw:
        return "일부 무료"
    return "요금 확인"


def p_period_short(item: dict) -> str:
    label = plain(item.get("statusLabel"))
    # v143: 상태 라벨의 "~2027.2.18 예정" 같은 연도 네 자리 종료일도 읽는다(앱 periodChipText와 같은 규칙).
    m = re.search(r"~(?:20\d{2}\.)?(\d{1,2})\.(\d{1,2})", label)
    if m:
        return f"~{int(m.group(1))}.{int(m.group(2))}"
    if plain(item.get("kind")) == "regular":
        return "상시"
    start, end = period_dates(item.get("period"))
    if end and start == end:
        # v143: 날짜가 하나뿐인 기간 — 시작일을 종료일 자리에 거꾸로 넣지 않는다(앱 periodChipForSingleDate와 같은 규칙).
        #   "~ 겨울 시즌(종료일 미정)"처럼 열린 기간 → "12.29~" · "2027.1.1 07:00~09:00" 하루짜리 → "1.1"
        #   "2027.01.01 ~ 2027.01.01"처럼 종료일이 적혀 있으면 그대로 "~1.1"
        text = plain(item.get("period"))
        first = re.search(r"(?:20\d{2}\s*[.\-\/]\s*)?\d{1,2}\s*[.\-\/]\s*\d{1,2}", text)
        after = text[first.end():] if first else ""
        sep = re.match(r"^\s*(?:\([^)]*\))?\s*(?:개장|개막|오픈)?\s*[~\-–]\s*(.?)", after)
        _sy, smo, sda = start.split("-")
        if sep and not (sep.group(1) or "").isdigit():
            return f"{int(smo)}.{int(sda)}~"
        if not sep:
            return f"{int(smo)}.{int(sda)}"
    if end:
        _y, mo, da = end.split("-")
        return f"~{int(mo)}.{int(da)}"
    if label.startswith("진행 중"):
        return "진행 중"
    return ""


def p_parking_chip(item: dict) -> str:
    park = plain(item.get("parkingShort"))
    if not park:
        return ""
    has_free = "무료" in park
    has_paid = bool(re.search(r"유료|\d[\d,]*\s*원", park))
    if has_free and has_paid:
        return "무료·유료"
    if has_paid:
        return "유료"
    if has_free:
        return "무료"
    if "공영" in park:
        return "공영"
    return "있음"


def summary_chips_html(item: dict, detail: dict) -> str:
    """v90: 3초 요약 칩(기간 · 요금 · 할인 유무 · 주차) 최대 4개."""
    chips = []
    period = p_period_short(item)
    if period:
        chips.append(f'<span class="sum-chip">📅 {html.escape(period)}</span>')
    fee = p_fee_short(item, detail)
    if fee:
        chips.append(f'<span class="sum-chip fee">🎫 {html.escape(fee)}</span>')
    if [t for t in (item.get("discountTips") or []) if plain(t)]:
        chips.append('<span class="sum-chip discount">💡 할인·우대</span>')
    park = p_parking_chip(item)
    if park:
        cls = "sum-chip park free" if park == "무료" else "sum-chip park"
        chips.append(f'<span class="{cls}">🅿️ 주차 {html.escape(park)}</span>')
    return "".join(chips[:4])


def render_page(item: dict, detail: dict, items: list[dict] | None = None,
                guide_labels: dict | None = None) -> str:
    pid = plain(item.get("id"))
    url = SITE + "p/" + pid + "/"
    title = page_title(item)
    desc = page_description(item)
    image = item_image(item, detail)
    # v117: 공공누리 제3유형(변경금지) 사진은 원본 그대로 화면에만 싣고, SNS 공유 미리보기(og:image)에는 쓰지 않는다.
    is_type3 = plain(item.get("imageLicense")) == "type3"
    share_image = DEFAULT_OG if is_type3 else image
    hero_lic_attr = ' data-license="type3"' if is_type3 else ""
    og_dims = "" if share_image != DEFAULT_OG else (
        '<meta property="og:image:width" content="1200" />\n'
        '<meta property="og:image:height" content="630" />\n'
    )
    official = official_link(item, detail)
    start, end = period_dates(item.get("period"))
    status = "진행 중" if item.get("status") == "live" else (
        "상시" if item.get("kind") == "regular" else "개막 예정"
    )

    # v90: 확인일은 표 맨 아래가 아니라 확인 줄(trust) 한 곳에 모은다. 기본값은 앱과 같은 2026-12-10.
    checked = plain((detail or {}).get("checkedAt") or item.get("checkedAt") or "2026-12-10")
    rows = [
        ("지역", plain(item.get("regionLabel"))),
        ("기간", plain(item.get("period"))),
        ("요금", plain(item.get("fee"))),
        ("유아", plain(item.get("freeChild"))),
        ("주차", plain(item.get("parkingShort"))),
        ("예약", plain(item.get("booking"))),
        ("전화", plain((detail or {}).get("tel"))),
    ]
    facts = "".join(
        f'        <div class="row"><dt>{html.escape(k)}</dt><dd>{html.escape(v)}</dd></div>\n'
        for k, v in rows
        if v
    )
    tips = [plain(t) for t in (item.get("kidTips") or []) if plain(t)][:4]
    tip_html = "".join(f"        <li>{html.escape(t)}</li>\n" for t in tips)
    chips_html = summary_chips_html(item, detail)

    # v88: 유료 장소 공식 할인·무료 조건 꿀팁 박스 — v90: 요금표 위로 올리고 공식 예매·안내 CTA를 붙인다.
    discount_tips = [plain(t) for t in (item.get("discountTips") or []) if plain(t)]
    discount_html = ""
    d_checked = plain(item.get("discountCheckedAt"))
    d_cta_url = ""
    if discount_tips:
        d_items = "".join(f"        <li>{html.escape(t)}</li>\n" for t in discount_tips)
        d_src = plain(item.get("discountSource")) or official
        # v91: 할인 박스의 '🎫 공식 예매·안내 보기'가 단일 공식 안내 컨트롤이라 출처 줄의 중복 링크는 뺐다.
        d_cta_url = d_src
        d_src_html = ""
        d_checked_html = f" · {html.escape(d_checked)} 확인" if d_checked else ""
        d_cta = (
            f'    <a class="book-btn" href="{html.escape(d_src, quote=True)}" target="_blank" rel="noopener">🎫 공식 예매·안내 보기</a>\n'
            if d_src else ""
        )
        discount_html = (
            '  <div class="discount-box">\n'
            '    <h2>💡 할인·무료 꿀팁</h2>\n'
            '    <ul>\n' + d_items + '    </ul>\n'
            + d_cta +
            '    <p class="note">현장 사정으로 변경될 수 있어요 · 방문 전 공식 안내 확인</p>\n'
            f'    <p class="src">공식 홈페이지 안내 기준{d_checked_html}{d_src_html}</p>\n'
            '  </div>\n'
        )
    # v91: 공식 안내 컨트롤은 장소마다 1개만 — 할인 박스 CTA가 있으면 하단 '공식 안내 보기' 링크를 두지 않는다.
    official_line = (
        "" if d_cta_url
        else f'\n    <a class="official" href="{html.escape(official, quote=True)}" target="_blank" rel="noopener">🔗 공식 안내 보기</a>'
    )
    trust_parts = [f"최종 확인 <b>{html.escape(checked)}</b>"]
    if d_checked and d_checked != checked:
        trust_parts.append(f"할인 {html.escape(d_checked)} 확인")
    trust_parts.append("공식 안내")
    trust_parts.append("TourAPI 상세" if detail else "직접 확인 메모")
    trust_html = " · ".join(trust_parts)

    data = json_ld(item, detail, url, image, desc)
    region_slug = region_guide_slug(item)
    theme_slug = theme_guide_slug(item)
    labels = guide_labels or {}
    crumb = breadcrumb_ld(item, url, region_slug)

    # 같은 지역 4곳 + 관련 가이드 2개로 내부링크를 만든다(크롤러가 따라갈 길).
    near = related_items(item, items or []) if items else []
    near_html = ""
    if near:
        rows_near = "".join(
            f'      <li><a href="../{html.escape(plain(x.get("id")))}/">{html.escape(plain(x.get("title")))}</a>'
            f'<span> · {html.escape(plain(x.get("regionLabel")))}</span></li>\n'
            for x in near
        )
        near_html = (
            "  <h2>같은 지역 아이랑 함께 갈 곳</h2>\n"
            "    <ul class=\"links\">\n" + rows_near + "    </ul>\n"
        )
    guide_rows = []
    for slug in (region_slug, theme_slug):
        if slug and slug in labels:
            guide_rows.append(
                f'      <li><a href="../../guide/{html.escape(slug)}/">{html.escape(labels[slug])}</a></li>\n'
            )
    guide_html = ""
    if guide_rows:
        guide_html = (
            "  <h2>같은 지역·테마 가이드</h2>\n"
            "    <ul class=\"links\">\n" + "".join(guide_rows) + "    </ul>\n"
        )

    # 이 장소 페이지를 사람이 열면 곧바로 앱의 ?pick= 한 장으로 넘긴다.
    # 가이드 목록(guide/*)에서 카드를 눌러 들어왔으면 그 사실과 '보던 가이드 주소'를 함께 넘겨
    # 상세를 닫았을 때 앱 첫 화면이 아니라 보던 목록으로 돌아갈 수 있게 한다(index.html의 backToGuide).
    pick_redirect_js = PICK_REDIRECT_JS.replace("__PID__", html.escape(pid))
    # v73: 사진 출처 표시(공공누리 출처표시) — 장소 사진이 실제 사진일 때만 한국관광공사·기관 표기를 붙인다.
    # 기본 공유 카드(og-wide)는 우리 심볼이라 사진 출처를 적지 않는다.
    item_credit = plain(item.get("image_credit"))
    credit_url = plain(item.get("image_credit_url"))
    credit_link = (f' <a href="{html.escape(credit_url)}" target="_blank" rel="noopener">공공데이터포털에서 보기</a>'
                   if re.match(r"^https://", credit_url) else "")
    credit_html = (
        f'  <p class="credit">{html.escape(item_credit)}{credit_link}</p>\n'
        if item_credit else (
            '  <p class="credit">사진: 한국관광공사 TourAPI·포토코리아, 각 기관·지자체 공식 안내</p>\n'
            if image != DEFAULT_OG else ""
        )
    )

    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}" />
<link rel="canonical" href="{url}" />
<meta name="robots" content="index,follow,max-image-preview:large" />
<meta name="theme-color" content="#1F6B4B" />
<!-- v79: 이 페이지가 어느 장소인지 — assets/track.js 가 검색 유입을 셀 때 함께 보낸다 -->
<meta name="kids-place" content="{html.escape(pid)}" />
<!-- 카톡·SNS 미리보기 -->
<meta property="og:type" content="website" />
<meta property="og:site_name" content="{BRAND}" />
<meta property="og:title" content="{html.escape(title)}" />
<meta property="og:description" content="{html.escape(desc)}" />
<meta property="og:image" content="{html.escape(share_image)}" />
{og_dims}<meta property="og:url" content="{url}" />
<meta property="og:locale" content="ko_KR" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="{html.escape(share_image)}" />
<link rel="icon" href="{SITE}icons/icon.svg?v={VER}" type="image/svg+xml" />
<link rel="icon" href="{SITE}icons/favicon-32.png?v={VER}" sizes="32x32" type="image/png" />
<link rel="apple-touch-icon" sizes="180x180" href="{SITE}icons/apple-touch-icon.png?v={VER}" />
<script type="application/ld+json">
{json.dumps(data, ensure_ascii=False, indent=2)}
</script>
<script type="application/ld+json">
{json.dumps(crumb, ensure_ascii=False, indent=2)}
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
  img.hero[data-license="type3"] {{ object-fit: contain; background: #f2f5f3; }}
  .credit {{ margin: 6px 0 0; font-size: 11.5px; color: #6b726e; text-align: right; }}
  .app-open {{ margin: 12px 0 0; }}
  .app-open .cta {{ margin-top: 0; }}
  dl {{ display: grid; gap: 0; margin: 16px 0; border: 1px solid #eceef0; border-radius: 14px; overflow: hidden; }}
  .row {{ display: grid; grid-template-columns: 68px 1fr; gap: 10px; padding: 9px 12px; border-bottom: 1px solid #eceef0; font-size: 13px; }}
  .row:last-child {{ border-bottom: 0; }}
  dt {{ color: #626965; font-weight: 700; margin: 0; }}
  dd {{ margin: 0; }}
  h2 {{ font-size: 15px; margin: 18px 0 8px; }}
  ul {{ margin: 0; padding-left: 18px; font-size: 13.5px; }}
  li {{ margin-bottom: 6px; }}
  ul.links {{ list-style: none; padding: 0; display: grid; gap: 6px; }}
  ul.links li {{ position: relative; margin: 0; padding: 9px 12px; border: 1px solid #eceef0; border-radius: 12px; font-size: 13px; line-height: 1.45; }}
  ul.links li:hover {{ border-color: #cfe2d7; background: #fafcfb; }}
  ul.links li:focus-within {{ border-color: #1b6b4a; box-shadow: 0 0 0 2px #cfe2d7; }}
  ul.links a::after {{ content: ""; position: absolute; inset: 0; border-radius: 12px; }}
  ul.links a {{ color: #171a18; font-weight: 800; text-decoration: none; }}
  ul.links a:hover, ul.links a:focus-visible {{ color: #1b6b4a; text-decoration: underline; }}
  ul.links span {{ color: #626965; font-size: 12px; }}
  .cta {{ display: inline-block; margin-top: 18px; padding: 11px 16px; border-radius: 12px; background: #1b6b4a; color: #fff;
          font-size: 13.5px; font-weight: 800; text-decoration: none; }}
  .discount-box {{ margin: 16px 0 0; padding: 12px 14px; border: 1px solid #f6d9c4; border-radius: 14px; background: #fff6ee; }}
  .discount-box h2 {{ margin: 0 0 6px; font-size: 14.5px; color: #b34a12; }}
  .discount-box ul {{ margin: 0; padding-left: 18px; font-size: 13px; }}
  .discount-box .src {{ margin: 6px 0 0; font-size: 11.5px; color: #6b726e; }}
  .discount-box .src a {{ color: #1f639e; }}
  .discount-box .note {{ margin: 6px 0 0; font-size: 11px; color: #6b726e; }}
  .discount-box .book-btn {{ display: block; margin: 10px 0 0; padding: 11px 14px; border-radius: 12px; background: #1b6b4a; color: #fff;
          text-align: center; font-size: 13.5px; font-weight: 800; text-decoration: none; }}
  .sum-chips {{ display: flex; flex-wrap: wrap; gap: 5px; margin: 10px 0 0; }}
  .sum-chip {{ display: inline-block; padding: 4px 9px; border-radius: 999px; border: 1px solid #eceef0; background: #f5f6f8;
          font-size: 11.5px; font-weight: 800; color: #4b524e; }}
  .sum-chip.fee, .sum-chip.park.free {{ background: #e7f4ed; border-color: transparent; color: #1b6b4a; }}
  .sum-chip.discount {{ background: #fff0e2; border-color: transparent; color: #b34a12; }}
  .trust {{ margin: 12px 0 0; font-size: 11.5px; color: #6b726e; }}
  .trust b {{ color: #4b524e; }}
  .official {{ display: flex; align-items: center; justify-content: center; min-height: 44px; margin: 10px 0 0; padding: 11px 14px;
          border: 1px solid #cfe3d8; border-radius: 12px; background: #e7f4ed; color: #1b6b4a; font-size: 13.5px; font-weight: 800;
          text-decoration: none; box-sizing: border-box; }}
  footer {{ max-width: 620px; margin: 14px auto 0; font-size: 11.5px; color: #6b726e; text-align: center; line-height: 1.7; }}
  footer nav {{ display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 10px; margin-bottom: 4px; }}
  footer a {{ color: #4b524e; font-weight: 700; text-underline-offset: 2px; }}
  footer a:hover, footer a:focus-visible {{ color: #1b6b4a; }}
</style>
</head>
<body>
<main>
  <p class="crumb"><a href="{SITE}">{BRAND}</a> · 전국 아이 축제·나들이</p>
  <h1>{html.escape(plain(item.get("title")))}</h1>
  <p class="status">{html.escape(status)}</p>
  <img class="hero" src="{html.escape(image)}" alt="{html.escape(plain(item.get('title')))} 사진"{hero_lic_attr} />
{credit_html}  <div class="sum-chips">{chips_html}</div>
  <p class="app-open"><a class="cta" href="{SITE}?pick={html.escape(pid)}&amp;utm_source=seo_place">앱에서 지도·후기 보기</a></p>
{discount_html}  <dl>
{facts}  </dl>
  <p class="trust">{trust_html}</p>
  <h2>아이와 가기 전에</h2>
  <ul>
{tip_html}  </ul>
{near_html}{guide_html}  <p>
    <a class="cta" href="{SITE}?pick={html.escape(pid)}&amp;utm_source=seo_place">지도·후기까지 한 번에 보기</a>{official_line}
  </p>
</main>
<footer>
  <nav aria-label="법적 안내"><a href="../../privacy/index.html">개인정보처리방침</a> · <a href="../../terms/index.html">이용약관</a> · <a href="../../terms/index.html#sources">출처·면책</a> · <a href="../../terms/index.html#report">신고·게시중단</a></nav>
  <p>{BRAND} — 전국 아이 축제·특별전과 상시 나들이, 주차 꿀팁과 반값·혜택까지</p>
</footer>
<!-- v79·v86: 이 페이지를 연 방문(visit)과 장소 열람(place_view)을 익명 통계(page_views)에 남긴다.
     가이드에서 온 경우(?from=guide)는 아래 이동 스크립트보다 먼저 보내야 전송이 끊기지 않는다. -->
<script src="../../assets/track.js?v={VER}"></script>
<script>{pick_redirect_js}</script>
</body>
</html>
"""


# ══════════════════════════ 가이드(지역·테마) ══════════════════════════

# ────────────────── v125: 카테고리 전수 교정 — 명시 목록(앱 assets/core.js와 같은 목록) ──────────────────
# 2026-12-31 전수 감사에서 제목 낱말 규칙이 엉뚱한 곳을 끌어들여(놀이공원 68→37, 동물원 68→41 등)
# 성격 테마는 장소 ID 명시 목록으로 바꾼다. 앱의 KidsCore.themeMatch·seasonMatch·isFreeEntry·
# isParkingFree와 같은 목록·같은 규칙을 쓴다(앱 숫자 = 가이드 숫자).
AMUSEMENT_IDS = frozenset([
    "fest-legoland-xmas", "everland-christmas-wish-2026", "seoulland-christmas-2026", "lotteworld-cookierun-winter-2026",
    "fest-daegu-eworld-lightsup", "masan-robot-land", "pororo-tayo-theme-park-jeju", "daejeon-oworld",
    "gyeongju-world", "ocean-world-vivaldi", "shinhwa-waterpark", "lotte-waterpark-gimhae",
    "taebaek-365-safetown-kids", "ulsan-children-theme-park", "gwacheon-wonderpark", "jeju-arte-kids-park",
    "seoul-childrens-grand-park-rides", "jeju-shinhwa-themepark", "chuncheon-yuklimland", "seocheon-geumgang-hagutdok-amusement-park",
    "pohang-haesang-park-character-themepark", "jeju-wind1947-cart-themepark", "gwangju-familyland", "yeosu-uworld-luge-themepark",
    "iksan-dino-kids-world", "asan-dinosaur-world", "gumi-geumoland", "daegu-spavalley-waterpark",
    "pyeongchang-yongpyong-dino-ocean-land", "jeongseon-high1-waterworld", "jeju-ecoland-themepark", "jeju-soingook-themepark",
    "jeju-surprise-themepark", "jeju-waterworld", "jeju-centralpark"
])
ZOO_IDS = frozenset([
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
])
SCIENCE_EXTRA_IDS = frozenset([
    "incheon-nibr", "seoul-sangsang", "gwangju-acc-children", "incheon-oktokkiujusenteo",
    "gyeonggi-hwaseongsieorinimunhwasenteo", "daejeon-childrens-center", "daegu-childrens-world", "gyeonggi-yongineorinisangsanguisup",
    "cheonan-children-dreamnuri", "gaya-history-center", "incheon-grand-park-wood", "daejeon-wood-culture",
    "gurye-wood-culture", "geochang-wood-culture", "suwon-dodream", "busan-climate-center",
    "yongin-climate-change-center", "seonbisesang", "gwangju-energy-park", "daegu-gunwisamgukyusatemapakeu",
    "danyang-pops-world", "daegu-daegusiminanjeontemapakeu", "jeonbuk-sunchangbalhyotemapakeu", "suncheonman-jobworld",
    "jeonbuk-sinjaesaengeneojitemapakeu", "fest-kintex-boardgame-family-2027", "haslla-art-world", "gyeonggi-jobworld",
    "jeonnam-honggildongtemapakeu", "geoje-shipbuilding-marine-museum"
])
FREE_EXTRA_IDS = frozenset([
    "fest-gongju-gunbam-2027", "fest-boryeong-winter-sea-2026", "natl-science-museum-yangsim", "chungbuk-aquarium-christmas-2026",
    "jeju-bainacht-xmas-market-2026", "seoul-childrens-grand-park-zoo", "seoul-energy-dream", "sejong-national-children",
    "mmca-gwacheon", "gwacheon-science"
])
NIGHT_LIGHT_IDS = frozenset([
    "herb-island-light-festival-2026", "hwangsan-park-light-garden-2026", "fest-seoul-lantern", "fest-gwangju-yangnim-christmas",
    "fest-suncheon-garden-christmas", "fest-daegu-suseong-light", "fest-daegu-eworld-lightsup", "fest-busan-haeundae-light",
    "fest-busan-gwangbokro-tree", "fest-gyeongju-exwinter", "fest-boryeong-winter-sea-2026", "fest-busan-oncheoncheon-light-2026",
    "yuseong-winter-light-street-2026", "changwon-light-street-2026", "beartreepark-christmas-fantasy-2026", "morningcalm-light-festival-2026",
    "bitgoeul-christmas-culture-2026", "gwangju-songjeong-xmas-2026", "taean-light-festival-2026", "daegu-dongseongro-light-2026",
    "goseong-light-culture-2026", "yangpyeong-winter-2026", "first-garden-christmas-2026", "tourapi-2640874",
    "tourapi-3073454"
])
SNOW_FESTIVAL_IDS = frozenset([
    "cheongyang-chilgapsan-ice-fountain", "fest-hwacheon-sancheoneo-2027", "fest-pyeongchang-trout-2027", "fest-hongcheon-kkongkkong-2027",
    "fest-cheorwon-hantangang-ice-2027", "fest-taebaeksan-snow-2027", "fest-daegwallyeong-snow-2027", "fest-jecheon-winter-kingdom-2026",
    "yangju-snow-festival-sled-2027", "danyang-winter-play-2027", "anseong-farmland-merry-winter-farm-2026", "fest-andong-amsan-ice-2027",
    "tourapi-1762432"
])
SLED_EXTRA_IDS = frozenset([
    "letsrun-park-busan-sledhill", "dobong-winterpark-2026", "dalseong-winter-wonder-lake-2026", "nami-winter-wonder-2026",
    "daejeon-ggumdori-skate-2026"
])
WINTER_EXTRA_IDS = frozenset([
    "bucheon-iceworld-2026"
])
PARKING_FREE_DROP_IDS = frozenset([
    "fest-legoland-xmas", "nowon-hwarangdae-sled-2026", "seoulland-christmas-2026", "lotteworld-cookierun-winter-2026",
    "siheung-geobukseom-skate-2026", "fest-busan-sciport-buildup", "seongnam-winter-skate-sled-2026", "asan-jihae-xmas-treestop-2026",
    "onemount-snowpark-2026", "namyangju-vision-center-sled-2026", "hmoka-pangyo", "gwangju-science",
    "gwangju-museum", "seoul-aviation-museum", "daejeon-hanbat-arboretum", "gyeongju-museum-kids",
    "danyang-aquarium", "sejong-national-children", "gyeonggi-aquaplanet-gwanggyo", "iksan-modern-history-museum",
    "daegu-daeguakuarium", "daegu-areuttesuseongraendeuaiseuringkeu", "ulsan-jangsaengpogoraesaengtaecheheomgwan", "daejeon-daejeonekseupoakuarium",
    "starfield-suwon", "times-square-yeongdeungpo", "shinsegae-centum-city", "shinsegae-daegu",
    "ikea-gwangmyeong", "gyeonggi-library", "sweetpark-lotte-kids", "anyang-ice-rink",
    "thehyundai-seoul", "hyundai-outlet-space1"
])
PARKING_FREE_KEEP_IDS = frozenset([
    "incheon-wolmibadayelcha", "taebaek-365-safetown-kids"
])


# v125: 과학관·박물관은 제목 낱말 규칙에 명시 목록 30곳을 더한다(로봇 낱말은 뺐다 — 마산로봇랜드는 놀이·테마파크).
SCI_WORDS = re.compile(r"과학관|박물관|체험관|전시관|천문대|발명|미술관")


def is_zoo(item: dict) -> bool:
    return plain(item.get("id")) in ZOO_IDS


def is_amusement(item: dict) -> bool:
    return plain(item.get("id")) in AMUSEMENT_IDS


def is_science(item: dict) -> bool:
    if plain(item.get("id")) in SCIENCE_EXTRA_IDS:
        return True
    return SCI_WORDS.search(plain(item.get("title"))) is not None


def is_snow_festival(item: dict) -> bool:
    return plain(item.get("id")) in SNOW_FESTIVAL_IDS


def is_night_light(item: dict) -> bool:
    return plain(item.get("id")) in NIGHT_LIGHT_IDS

REGIONS = [
    ("seoul", "서울", ["경기", "인천"]),
    ("gyeonggi", "경기", ["서울", "인천"]),
    ("incheon", "인천", ["서울", "경기"]),
    ("busan", "부산", ["경남", "울산"]),
    ("daegu", "대구", ["경북", "경남"]),
    ("gwangju", "광주", ["전남", "전북"]),
    ("daejeon", "대전", ["충남", "세종"]),
    ("ulsan", "울산", ["부산", "경남"]),
    ("sejong", "세종", ["충남", "대전"]),
    ("gangwon", "강원", ["경기", "충북"]),
    ("chungbuk", "충북", ["충남", "강원"]),
    ("chungnam", "충남", ["대전", "세종", "충북"]),
    ("jeonbuk", "전북", ["전남", "광주"]),
    ("jeonnam", "전남", ["광주", "전북"]),
    ("gyeongbuk", "경북", ["대구", "강원"]),
    ("gyeongnam", "경남", ["부산", "울산"]),
    ("jeju", "제주", []),
]

REGION_NOTE = {
    "seoul": "서울은 볼거리가 많은 대신 주말 주차가 어려워요. 지하철로 갈 수 있는 곳을 먼저 보고, 차로 가려면 오전 일찍 움직이는 쪽이 편해요.",
    "gyeonggi": "경기는 차로 1시간 안쪽에 큰 공원·동물원·과학관이 몰려 있어요. 주차비까지 합쳐서 보면 고르기가 쉬워요.",
    "incheon": "인천은 실내 볼거리가 많은 편이라 비 오는 주말에 특히 쓸 만해요. 바다 쪽 나들이는 바람이 센 날을 피하세요.",
    "busan": "부산은 무료로 갈 수 있는 곳이 많아요. 바다 쪽은 겨울 바람이 세니 실내와 함께 반나절씩 나눠 도는 코스가 좋아요.",
    "daegu": "대구는 목록이 짧은 대신 실내 위주로 골라 두면 여름·겨울 모두 쓸 수 있어요. 근처 경북·경남까지 묶어 보세요.",
    "gwangju": "광주는 무료 나들이 비중이 높아요. 과학관·박물관이 붙어 있어 하루에 두 곳을 이어 가기 좋아요.",
    "daejeon": "대전은 과학관 쪽이 강해요. 국립중앙과학관 일대는 하루로도 모자라니 오전부터 움직이세요.",
    "ulsan": "울산은 공원과 동물원 쪽이 가족 나들이에 맞아요. 부산·경남과 묶어 1박으로 도는 것도 방법이에요.",
    "sejong": "세종은 목록이 아직 적어요. 아이랑 갈 곳을 찾는다면 가까운 대전·충남까지 함께 보는 게 현실적이에요.",
    "gangwon": "강원은 겨울 눈썰매·스키 쪽 검색이 많은 지역이에요. 실내는 적으니 날씨를 먼저 확인하고 고르세요.",
    "chungbuk": "충북은 무료 나들이 비중이 높아요. 청주·단양 쪽은 실내와 야외를 반나절씩 나눠 돌기 좋아요.",
    "chungnam": "충남은 공원·동물원·과학관이 고르게 있어요. 대전·세종과 경계가 붙어 있어 함께 묶기 좋습니다.",
    "jeonbuk": "전북은 동물원·수족관 쪽이 있어요. 전주 시내와 익산·군산을 나눠 보면 동선이 짧아집니다.",
    "jeonnam": "전남은 실내 비중이 높은 편이라 비 오는 날에도 선택지가 있어요. 여수·순천은 하루 코스로 묶기 좋아요.",
    "gyeongbuk": "경북은 박물관·체험관 쪽이 많아요. 대구와 붙어 있어 1박 가족여행으로 묶는 경우가 많습니다.",
    "gyeongnam": "경남은 목록이 짧아요. 부산·울산까지 넓혀 보는 게 좋고, 창원·진주 쪽은 주차가 편한 곳이 많아요.",
    "jeju": "제주는 실내 볼거리가 많아 비 오는 날에도 하루를 채울 수 있어요. 렌터카 동선으로 묶어 보세요.",
}


def guide_stats(items: list[dict]) -> dict:
    live = [i for i in items if i.get("status") == "live"]
    soon = [i for i in items if i.get("status") == "soon"]
    regular = [i for i in items if i.get("status") not in ("live", "soon")]
    return {
        "n": len(items),
        "live": len(live),
        "soon": len(soon),
        "regular": len(regular),
        "indoor": sum(1 for i in items if is_indoor(i)),
        "outdoor": sum(1 for i in items if not is_indoor(i)),
        "free": sum(1 for i in items if is_free(i)),
    }


def sort_items(items: list[dict], mode: str) -> list[dict]:
    """가이드 종류에 따라 순서를 잡는다. 같은 순서 규칙을 앱 목록과 맞춘다."""
    def start_key(it):
        return period_dates(it.get("period"))[0] or "9999-99-99"

    def end_key(it):
        return period_dates(it.get("period"))[1] or "9999-99-99"

    live = sorted([i for i in items if i.get("status") == "live"], key=end_key)
    soon = sorted([i for i in items if i.get("status") == "soon"], key=start_key)
    regular = [i for i in items if i.get("status") not in ("live", "soon")]
    if mode == "live":
        return live
    if mode == "soon":
        return soon
    return live + soon + regular


def guide_cards(items: list[dict], details: dict, heading_count: bool = True, utm: str = "") -> str:
    """장소 카드 목록(순수 HTML). 검색봇이 그대로 읽는 본문이다.

    utm — 가이드 기본 유입 표시(guide_<주제>). 카드 링크에 ?from=guide 와 함께 붙고,
          블로그처럼 utm_source 를 달고 들어온 방문은 assets/guide.js 가 이 값을 들어온 값으로 바꾼다(v86).
    """
    rows = []
    utm_q = ("&amp;utm_source=" + html.escape(utm)) if utm else ""
    for item in items:
        pid = plain(item.get("id"))
        detail = details.get(pid.replace("tourapi-", ""), {}) if pid.startswith("tourapi-") else {}
        title = plain(item.get("title"))
        image = item_image(item, detail)
        lic_attr = ' class="lic-type3"' if plain(item.get("imageLicense")) == "type3" else ""
        fee = plain(item.get("fee"))
        if re.search(r"공식 안내 확인|TourAPI", fee):
            fee = ""
        fee = clamp(fee, 30)
        region = plain(item.get("regionLabel"))
        tip = clamp(kid_tip(item), 78)
        badges = []
        if item.get("status") == "live":
            badges.append("진행 중")
        elif item.get("status") == "soon":
            badges.append("개막 예정")
        if is_free(item):
            badges.append("무료")
        if is_indoor(item):
            badges.append("실내")
        badge_html = "".join(f'<span class="badge">{html.escape(b)}</span>' for b in badges[:2])
        meta_bits = [region] if region else []
        if item.get("kind") == "festival" and plain(item.get("period")):
            meta_bits.append(clamp(plain(item.get("period")), 30))
        if fee:
            meta_bits.append(fee)
        rows.append(
            '      <li class="card">\n'
            f'        <a class="thumb" href="../../p/{html.escape(pid)}/?from=guide{utm_q}" tabindex="-1"><img src="{html.escape(image)}" '
            f'alt="{html.escape(title)} 사진" loading="lazy" width="104" height="78"{lic_attr} /></a>\n'
            '        <div class="body">\n'
            f'          <a class="name" href="../../p/{html.escape(pid)}/?from=guide{utm_q}">{html.escape(title)}</a>\n'
            f'          <p class="meta">{html.escape(" · ".join(b for b in meta_bits if b))}</p>\n'
            + (f'          <p class="tip">{html.escape(tip)}</p>\n' if tip else "")
            + (f'          <p class="badges">{badge_html}</p>\n' if badge_html else "")
            + "        </div>\n      </li>\n"
        )
    return "".join(rows)


def guide_sections(items: list[dict], details: dict, mode: str, utm: str = "") -> tuple[str, int]:
    """(섹션 HTML, 카드 수). 섹션 제목은 검색어와 실제 내용을 함께 말한다."""
    groups: list[tuple[str, list[dict]]] = []
    if mode in ("region", "all", "mixed"):
        live = sorted([i for i in items if i.get("status") == "live"],
                      key=lambda it: period_dates(it.get("period"))[1] or "9999-99-99")
        soon = sorted([i for i in items if i.get("status") == "soon"],
                      key=lambda it: period_dates(it.get("period"))[0] or "9999-99-99")
        regular = [i for i in items if i.get("status") not in ("live", "soon")]
        if live:
            groups.append(("지금 열려 있는 축제·특별전", live))
        if soon:
            groups.append(("곧 문 여는 축제·특별전", soon))
        if regular:
            groups.append(("계절 상관없이 갈 수 있는 나들이", regular))
    elif mode == "live":
        groups.append(("이번 주말 문을 여는 곳", sorted(
            items, key=lambda it: period_dates(it.get("period"))[1] or "9999-99-99")))
    elif mode == "soon":
        groups.append(("개막이 빠른 순서", sorted(
            items, key=lambda it: period_dates(it.get("period"))[0] or "9999-99-99")))
    elif mode == "none":
        return "", 0
    else:
        groups.append(("조건에 맞는 곳", sort_items(items, mode)))

    chunks = []
    count = 0
    for heading, group in groups:
        if not group:
            continue
        count += len(group)
        chunks.append(
            f'  <h2>{html.escape(heading)} <span class="count">{len(group)}곳</span></h2>\n'
            '  <ul class="cards">\n'
            + guide_cards(group, details, utm=utm)
            + "  </ul>\n"
        )
    return "".join(chunks), count


GUIDE_CSS = """
  * { box-sizing: border-box; }
  :root {
    color-scheme: light dark;
    --g-bg: #F3F5F4; --g-surface: #FFFFFF; --g-surface2: #EEF2F0;
    --g-ink: #141B17; --g-sub: #525C56; --g-muted: #667068;
    --g-border: #E6EBE8; --g-accent: #1F6B4B; --g-accent-soft: #E8F4EE;
    --g-warm: #B34612; --g-warm-soft: #FFF4EC;
    --g-sh1: 0 1px 2px rgba(20,27,23,.04), 0 6px 14px rgba(20,27,23,.06);
    --g-sh2: 0 8px 22px rgba(20,27,23,.10);
    --g-r-lg: 16px; --g-r-xl: 20px;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --g-bg: #101412; --g-surface: #1A1F1D; --g-surface2: #242A27;
      --g-ink: #F2F5F3; --g-sub: #A9B2AC; --g-muted: #96A099;
      --g-border: #2C3330; --g-accent: #52C08F; --g-accent-soft: #16352A;
      --g-warm: #F2864D; --g-warm-soft: #372319;
      --g-sh1: 0 1px 2px rgba(0,0,0,.30), 0 6px 14px rgba(0,0,0,.35);
      --g-sh2: 0 8px 22px rgba(0,0,0,.45);
    }
  }
  body {
    margin: 0; padding: 0;
    font-family: Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
    background: var(--g-bg); color: var(--g-ink); line-height: 1.6;
    -webkit-text-size-adjust: 100%;
    word-break: keep-all;
  }
  /* v128: 앱과 같은 상단 바 — 로고 이미지 워드마크 + 앱 열기 알약 */
  .gbar {
    position: sticky; top: 0; z-index: 30;
    background: rgba(243, 245, 244, .94);
    -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
    box-shadow: 0 1px 0 var(--g-border);
  }
  @media (prefers-color-scheme: dark) { .gbar { background: rgba(16, 20, 18, .94); } }
  .gbar-in { max-width: 720px; margin: 0 auto; height: 52px; padding: 0 20px; display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .gbar-brand { display: inline-flex; align-items: center; gap: 8px; min-width: 0; text-decoration: none; color: var(--g-ink); font-size: 19px; font-weight: 800; letter-spacing: -0.02em; }
  .gbar-brand img { display: block; width: 30px; height: 30px; border-radius: 9px; }
  .gbar-app { display: inline-flex; align-items: center; height: 36px; padding: 0 14px; border-radius: 999px; background: var(--g-accent); color: #fff; font-size: 12.5px; font-weight: 800; text-decoration: none; white-space: nowrap; }
  @media (prefers-color-scheme: dark) { .gbar-app { background: #1F7A55; } }

  .wrap { max-width: 720px; margin: 0 auto; padding: 14px 20px 44px; }
  .crumb { margin: 2px 0 8px; font-size: 12.5px; font-weight: 600; color: var(--g-muted); }
  .crumb a { color: var(--g-accent); text-decoration: none; font-weight: 700; }
  h1 { margin: 0 0 8px; font-size: 25px; line-height: 32px; font-weight: 800; letter-spacing: -0.02em; overflow-wrap: anywhere; word-break: keep-all; }
  .lead { margin: 0 0 14px; font-size: 14px; line-height: 21px; color: var(--g-sub); }
  .lead strong { color: var(--g-ink); }
  .stats { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 14px; padding: 0; list-style: none; }
  .stats li { font-size: 12px; font-weight: 700; color: var(--g-accent); background: var(--g-accent-soft); border-radius: 999px; padding: 5px 10px; }
  .cta-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 14px; }
  .cta {
    display: inline-flex; align-items: center; justify-content: center; min-height: 48px; padding: 0 18px; border-radius: 14px; background: var(--g-accent); color: #fff;
    font-size: 14.5px; font-weight: 800; letter-spacing: -0.01em; text-decoration: none;
  }
  @media (prefers-color-scheme: dark) { .cta { background: #1F7A55; } }
  .cta.ghost { background: var(--g-surface); color: var(--g-accent); box-shadow: inset 0 0 0 1px var(--g-border), var(--g-sh1); }

  /* v128: 가이드 허브 — 앱으로 가는 큰 카드 · 섹션 카드 · 아이콘 */
  .hero-cta { display: flex; align-items: center; gap: 12px; margin: 4px 0 6px; padding: 12px 14px; border-radius: 18px; background: var(--g-surface); box-shadow: var(--g-sh1); text-decoration: none; color: var(--g-ink); }
  .hero-cta-ic { flex: 0 0 auto; width: 42px; height: 42px; border-radius: 13px; background: var(--g-accent-soft); color: var(--g-accent); display: inline-flex; align-items: center; justify-content: center; }
  .hero-cta-ic svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
  .hero-cta-tx { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .hero-cta-tx b { font-size: 15px; line-height: 20px; font-weight: 800; letter-spacing: -0.01em; color: var(--g-ink); }
  .hero-cta-tx span { font-size: 12.5px; line-height: 18px; color: var(--g-muted); overflow-wrap: anywhere; }
  .hero-cta-go { flex: 0 0 auto; width: 20px; height: 20px; color: var(--g-muted); }
  .hero-cta-go svg { display: block; width: 100%; height: 100%; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  .gsec { margin-top: 26px; }
  .gsec-head { display: flex; align-items: center; gap: 8px; margin: 0 2px 10px; }
  .gsec-ic { flex: 0 0 auto; width: 28px; height: 28px; border-radius: 9px; background: var(--g-accent-soft); color: var(--g-accent); display: inline-flex; align-items: center; justify-content: center; }
  .gsec-ic svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .gsec-head h2 { margin: 0; }
  .gsec-head .count { margin-left: auto; font-size: 12.5px; font-weight: 700; color: var(--g-muted); }

  h2 { margin: 26px 0 10px; font-size: 19px; line-height: 26px; font-weight: 800; letter-spacing: -0.015em; overflow-wrap: anywhere; }
  h2 .count { font-size: 12.5px; font-weight: 700; color: var(--g-muted); margin-left: 4px; }
  .cards { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; margin: 0; padding: 0; list-style: none; }
  .card {
    position: relative;
    display: grid; grid-template-columns: 104px minmax(0, 1fr); gap: 12px;
    background: var(--g-surface); border: 0; border-radius: var(--g-r-xl); padding: 10px; align-items: start;
    box-shadow: var(--g-sh1);
    transition: box-shadow .15s ease, background-color .15s ease, transform .12s ease;
  }
  .card:hover { box-shadow: var(--g-sh2); }
  .card:active { transform: scale(.99); background: var(--g-surface2); }
  .card:focus-within { box-shadow: 0 0 0 2px var(--g-accent), var(--g-sh1); }
  .card .thumb { display: block; }
  .card img { display: block; width: 100%; height: 78px; object-fit: cover; border-radius: 12px; background: var(--g-surface2); }
  /* v117: 공공누리 제3유형(변경금지) 사진은 원본 비율 그대로 — 자르지 않고(contain) 중립 바탕만 깐다 */
  .card img.lic-type3 { object-fit: contain; background: #f2f5f3; }
  .card .body { min-width: 0; }
  .card .name { display: block; font-size: 15.5px; font-weight: 800; line-height: 21px; letter-spacing: -0.01em; color: var(--g-ink); text-decoration: none; overflow-wrap: anywhere; word-break: keep-all; }
  /* v57 카드 어디를 눌러도 장소로 — 이름 링크를 카드 전체로 늘린다(stretched link). 사진·설명·여백 모두 눌린다. */
  .card .name::after { content: ""; position: absolute; inset: 0; border-radius: var(--g-r-xl); }
  .card .name:focus-visible { text-decoration: underline; }
  .card .meta { margin: 3px 0 0; font-size: 12.5px; color: var(--g-muted); overflow-wrap: anywhere; }
  .card .tip { margin: 4px 0 0; font-size: 13px; color: var(--g-sub); overflow-wrap: anywhere; word-break: keep-all; }
  .card .badges { margin: 6px 0 0; display: flex; flex-wrap: wrap; gap: 4px; }
  .card .badge { font-size: 11px; font-weight: 700; color: var(--g-accent); background: var(--g-accent-soft); border-radius: 999px; padding: 3px 8px; }
  .chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; padding: 0; list-style: none; }
  .chip-row a { display: inline-flex; align-items: center; min-height: 36px; font-size: 13px; font-weight: 700; color: var(--g-sub); text-decoration: none; border: 1px solid var(--g-border); border-radius: 999px; padding: 0 13px; background: var(--g-surface); }
  /* v128: 지역·테마 목록 — 흰 카드 + 셰브론 아이콘 */
  .nav-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 0; padding: 0; list-style: none; }
  .nav-grid li { min-width: 0; }
  .nav-grid a { display: flex; align-items: center; gap: 6px; height: 100%; background: var(--g-surface); border: 0; border-radius: var(--g-r-lg); padding: 12px 10px 12px 14px; text-decoration: none; box-shadow: var(--g-sh1); }
  .nav-grid a:active { background: var(--g-surface2); }
  .nav-grid .gt { flex: 1 1 auto; min-width: 0; display: block; margin-top: 0; font-size: inherit; color: inherit; }
  .nav-grid b { display: block; font-size: 15px; line-height: 20px; color: var(--g-ink); font-weight: 700; letter-spacing: -0.01em; overflow-wrap: anywhere; }
  .nav-grid span { display: block; margin-top: 2px; font-size: 12px; line-height: 16px; color: var(--g-muted); overflow-wrap: anywhere; }
  .nav-grid .gchev { flex: 0 0 auto; width: 16px; height: 16px; margin-top: 0; color: var(--g-muted); }
  .nav-grid .gchev svg { display: block; width: 100%; height: 100%; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  /* v71 — AI 검색용 Q&A 블록(본문에 그대로 읽히는 질문·답) */
  .qa { display: grid; gap: 10px; margin: 0; }
  .qa-item { background: var(--g-surface); border: 0; border-radius: var(--g-r-lg); padding: 13px 15px; box-shadow: var(--g-sh1); }
  .qa-q { margin: 0; font-size: 14.5px; line-height: 21px; font-weight: 800; letter-spacing: -0.01em; color: var(--g-ink); overflow-wrap: anywhere; word-break: keep-all; }
  .qa-a { margin: 5px 0 0; font-size: 13px; line-height: 19px; color: var(--g-sub); overflow-wrap: anywhere; word-break: keep-all; }
  .note { margin: 22px 0 0; font-size: 12px; color: var(--g-muted); }
  .note a { color: var(--g-accent); }
  .credit { margin: 14px 0 0; font-size: 11.5px; color: var(--g-muted); text-align: center; }
  .cta-bottom { margin: 16px 0 0; }
  footer { max-width: 720px; margin: 0 auto; padding: 0 20px 30px; font-size: 11.5px; color: var(--g-muted); text-align: center; line-height: 1.7; }
  footer nav { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 10px; margin-bottom: 4px; }
  footer a { color: var(--g-sub); font-weight: 700; text-underline-offset: 2px; }
  footer a:hover, footer a:focus-visible { color: var(--g-accent); }
  @media (min-width: 640px) {
    .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .nav-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    h1 { font-size: 27px; }
  }
"""


# v128: 가이드 허브·하위 페이지가 함께 쓰는 아이콘(앱 탭바와 같은 24 그리드 라인 SVG)
GUIDE_ICONS = {
    "chev": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
    "pin": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>',
    "compass": '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>',
    "layers": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>',
    "map": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/></svg>',
}


def guide_nav_item(href: str, label: str, sub: str) -> str:
    return (
        f'<li><a href="{html.escape(href)}"><span class="gt"><b>{html.escape(label)}</b>'
        f'<span>{html.escape(sub)}</span></span>'
        f'<span class="gchev" aria-hidden="true">{GUIDE_ICONS["chev"]}</span></a></li>'
    )


def guide_topbar(brand_href: str, app_href: str, app_label: str, logo_src: str) -> str:
    return (
        f'<header class="gbar"><div class="gbar-in">'
        f'<a class="gbar-brand" href="{html.escape(brand_href)}"><img src="{html.escape(logo_src)}" width="30" height="30" alt="{html.escape(BRAND)}" />'
        f'<span>{html.escape(BRAND)}</span></a>'
        f'<a class="gbar-app" href="{html.escape(app_href)}">{html.escape(app_label)}</a>'
        f'</div></header>'
    )


def guide_meta(guide: dict) -> tuple[str, str]:
    """가이드 dict에서 (title, description)을 만든다. 페이지마다 문장이 달라야 한다."""
    st = guide["stats"]
    label = guide["label"]
    kind = guide["type"]

    if guide.get("benefit_count"):
        title = f"반값여행·지자체 지원금·가족할인 {guide['benefit_count']}건 총정리"
        desc = (
            f"2026 겨울 반값여행·관광주민증·가족 할인 {guide['benefit_count']}건. "
            f"신청 기간과 환급 조건, 혜택 지역의 아이랑 나들이 {st['n']}곳을 함께 정리했어요."
        )
    elif kind == "region":
        if st["n"] <= 3:
            near = guide.get("extra_note") or "인근"
            title = f"{label} 아이랑 가볼만한곳 — {st['n']}곳 + {near} 나들이"
            desc = (
                f"{label} 아이랑 갈 만한 곳 {st['n']}곳과 {near} 나들이를 한 페이지에. "
                "요금·주차·한 줄 팁과 함께 정리했어요."
            )
            return f"{title} | {BRAND}", clamp(desc, 150)
        title = f"{label} 아이랑 가볼만한곳 {st['n']}곳 — 실내·야외 나들이 총정리"
        desc = (
            f"{label}에서 아이랑 갈 만한 곳 {st['n']}곳. 진행 중인 축제·특별전 {st['live']}곳, "
            f"개막 예정 {st['soon']}곳, 상시 나들이 {st['regular']}곳, 실내 {st['indoor']}곳·무료 {st['free']}곳을 "
            "사진·요금·주차·한 줄 팁과 함께 정리했어요."
        )
    elif kind == "combo":
        title = f"{guide['region_name']} {guide['theme_label']} {st['n']}곳 — 아이랑 주말 나들이"
        bits = []
        if st["indoor"]:
            bits.append(f"실내 {st['indoor']}곳")
        if st["free"]:
            bits.append(f"무료 {st['free']}곳")
        desc = (
            f"{guide['region_name']}에서 {guide['theme_phrase']} {st['n']}곳만 골랐어요. "
            + (", ".join(bits) + ". " if bits else "")
            + "요금과 주차, 아이 나이 조건, 한 줄 팁까지 한 페이지에 정리했어요."
        )
    else:
        title = guide["title_head"].format(n=st["n"])
        desc = guide["desc_tpl"].format(
            n=st["n"], live=st["live"], soon=st["soon"], regular=st["regular"],
            indoor=st["indoor"], outdoor=st["outdoor"], free=st["free"],
        )
    desc = clamp(desc, 150)
    return f"{title} | {BRAND}", desc


def build_region_guide(slug: str, name: str, neighbors: list[str], items: list[dict],
                       details: dict) -> dict:
    mine = [i for i in items if plain(i.get("regionLabel")).startswith(name)]
    extra = []
    if len(mine) < 6:
        for near in neighbors:
            extra += [i for i in items if plain(i.get("regionLabel")).startswith(near)]
            if len(mine) + len(extra) >= 6:
                break
    st = guide_stats(mine)
    return {
        "slug": slug,
        "type": "region",
        "group": "지역",
        "label": name,
        "nav_sub": f"{st['n']}곳 · 실내 {st['indoor']}" if st["indoor"] else f"{st['n']}곳",
        "region_name": name,
        "h1": f"{name} 아이랑 가볼만한곳 — 실내·야외 나들이 총정리",
        "title_head": f"{name} 아이랑 가볼만한곳 {{n}}곳 — 실내·야외 나들이 총정리",
        "items": mine,
        "extra": extra,
        "extra_note": "가까운 " + "·".join(neighbors) if extra else "",
        "stats": st,
        "note": REGION_NOTE.get(slug, ""),
        "mode": "region",
    }


THEMES = [
    {
        "slug": "indoor", "label": "실내 나들이", "nav_sub": "비 오는 날·추운 날",
        "h1": "비 오는 날 아이랑 실내 나들이 — 전국 실내 가볼만한곳",
        "title_head": "비 오는 날 아이랑 실내 나들이 {n}곳 — 추운 날 갈 만한 곳",
        "desc_tpl": "비 오거나 추운 날 아이랑 갈 실내 나들이 {n}곳. 축제·특별전 {live}곳과 상시 나들이 {regular}곳, 무료 {free}곳을 사진·요금·주차 팁과 함께.",
        "lead": "비 오거나 바람 부는 날, 아이 데리고 갈 실내 장소만 모았어요. 현재 문을 연 축제·특별전 {live}곳과 상시로 열어 두는 나들이 {regular}곳, 그중 입장이 무료인 곳 {free}곳이에요.",
        "note": "'실내'는 앱에서 실내로 분류한 곳만 셌어요. 야외 시설이 섞인 곳은 비 오는 날 동선이 길어질 수 있으니 방문 전에 확인하세요.",
        "match": lambda it: is_indoor(it),
    },
    {
        "slug": "outdoor", "label": "야외 나들이", "nav_sub": "날 좋은 날 공원·숲",
        "h1": "날 좋은 날 아이랑 야외 나들이 — 전국 공원·숲·생태",
        "title_head": "아이랑 야외 나들이 {n}곳 — 날 좋은 날 갈 만한 공원·숲",
        "desc_tpl": "날 좋은 날 아이랑 갈 야외 나들이 {n}곳. 무료 {free}곳, 진행 중인 야외 축제 {live}곳을 주차·요금·한 줄 팁과 함께 정리했어요.",
        "lead": "날이 맑은 주말에 아이를 데리고 나가기 좋은 야외 장소를 모았어요. 공원·숲·생태 공간이 대부분이고, 입장이 무료인 곳도 {free}곳 있어요.",
        "note": "겨울에는 해가 짧아요. 오후 3시 이후엔 기온이 빠르게 떨어지니 오전~점심 사이로 도는 걸 권해요.",
        "match": lambda it: not is_indoor(it),
    },
    {
        "slug": "free", "label": "무료 나들이", "nav_sub": "입장료 0원",
        "h1": "아이랑 무료 나들이 — 입장료 0원 박물관·공원·축제",
        "title_head": "아이랑 무료 나들이 {n}곳 — 입장료 0원 박물관·공원",
        "desc_tpl": "입장료가 없는 아이랑 나들이 {n}곳. 무료 박물관·공원·축제를 지역·요금·주차 정보와 함께 모았어요. 유아 무료 조건까지 확인했어요.",
        "lead": "입장료가 아예 없거나 전 연령 무료인 곳만 골랐어요. 무료 축제·특별전 {live}곳과 상시 무료 나들이 {regular}곳이고, 지방은 주차까지 무료인 경우가 많아요.",
        "note": "무료 기준은 입장료가 '무료'이거나 '입장 무료·관람료 무료·전 연령 무료'로 안내된 곳이에요. '입장 무료, 일부 체험 유료'처럼 입장 자체가 무료인 곳은 넣었고, 유아만 무료인 곳은 넣지 않았어요.",
        "match": lambda it: is_free(it),
    },
    {
        "slug": "zoo", "label": "동물원·수족관", "nav_sub": "동물·아쿠아리움·목장",
        "h1": "아이랑 동물원·수족관 — 전국 아쿠아리움·생태관",
        "title_head": "아이랑 동물원·수족관 {n}곳 — 아쿠아리움·생태관 총정리",
        "desc_tpl": "아이랑 갈 동물원·수족관·생태관 {n}곳. 서울대공원부터 롯데월드 아쿠아리움, 지방 동물원까지 요금·주차·아이 팁과 함께 모았어요.",
        "lead": "동물원·수족관·아쿠아리움·목장·자연생태관 {n}곳이에요. 식물원·수목원·해양 박물관은 빼고 동물을 직접 볼 수 있는 곳만 골랐어요. 무료인 곳도 {free}곳 있어요.",
        "note": "겨울엔 야외 사육장 관람 시간이 짧아질 수 있어요. 실내관 중심 수족관은 날씨 영향이 적어요.",
        "match": lambda it: is_zoo(it),
    },
    {
        "slug": "science", "label": "과학관·박물관", "nav_sub": "체험관·전시관",
        "h1": "아이랑 과학관·박물관·체험관 — 전국 실내 체험 나들이",
        "title_head": "아이랑 과학관·박물관 {n}곳 — 체험관·전시관 총정리",
        "desc_tpl": "아이랑 갈 과학관·박물관·체험관 {n}곳. 국립과학관부터 어린이박물관까지 무료 {free}곳, 요금·예약·주차 정보와 함께.",
        "lead": "과학관·박물관·어린이체험관 {n}곳이에요. 대부분 실내라 날씨와 상관없이 갈 수 있고, 무료로 운영하는 국립 시설도 {free}곳 있어요.",
        "note": "인기 체험관은 주말 예약이 빨리 차요. 무료라도 사전 예약이 필요한 곳이 많으니 공식 안내를 먼저 보세요.",
        "match": lambda it: is_science(it),
    },
    {
        "slug": "baby", "label": "0~2세 아기", "nav_sub": "돌 전후 첫 나들이",
        "h1": "0~2세 아기랑 갈 만한 곳 — 돌 전후 첫 나들이",
        "title_head": "0~2세 아기랑 갈 만한 곳 {n}곳 — 돌 전후 첫 나들이",
        "desc_tpl": "0~2세 아기와 갈 만한 곳 {n}곳. 유아 무료 조건과 주차, 수유·기저귀 동선을 확인한 실내 위주 목록이에요.",
        "lead": "만 0~2세와 함께 가기 좋은 곳 {n}곳이에요. 실내 {indoor}곳이 많아 날씨 걱정이 적고, 유아 입장이 무료인 곳도 많아요.",
        "note": "수유실·기저귀 교환대 유무는 장소마다 달라요. 장소 상세의 아이 팁과 공식 안내를 같이 보세요.",
        "match": lambda it: "baby" in (it.get("ages") or []),
    },
    {
        "slug": "toddler", "label": "3~5세 유아", "nav_sub": "걸어다니기 시작한 아이",
        "h1": "3~5세 유아랑 갈 만한 곳 — 전국 나들이 총정리",
        "title_head": "3~5세 유아랑 갈 만한 곳 {n}곳 — 전국 나들이 총정리",
        "desc_tpl": "3~5세 유아와 갈 만한 곳 {n}곳. 체험·동물·실내 놀이까지 무료 {free}곳 포함, 요금·주차·한 줄 팁과 함께 정리했어요.",
        "lead": "걸어다니기 시작한 3~5세와 맞는 곳 {n}곳이에요. 체험 거리가 있는 실내 시설과 동물·공원 쪽이 많아요.",
        "note": "3~5세는 이동 거리가 관건이에요. 한 곳에서 2~3시간, 길면 두 곳까지가 무리 없어요.",
        "match": lambda it: "toddler" in (it.get("ages") or []),
    },
    {
        "slug": "kid", "label": "6세 이상", "nav_sub": "초등 저학년",
        "h1": "6세 이상 어린이랑 갈 만한 곳 — 체험·과학·축제",
        "title_head": "6세 이상 어린이랑 갈 만한 곳 {n}곳 — 체험·과학·축제",
        "desc_tpl": "6세 이상 어린이와 갈 만한 곳 {n}곳. 과학관·체험관·겨울 축제를 요금·주차·아이 팁과 함께 모았어요. 초등 저학년 주말 나들이로 골랐어요.",
        "lead": "초등 저학년과 갈 만한 곳 {n}곳이에요. 과학관·체험관처럼 아이가 직접 만져 보는 곳과 겨울 축제가 많아요.",
        "note": "6세 이상은 체험 시간이 길어요. 하루 한 곳에 집중하고, 이동은 30분 안쪽으로 잡는 게 편해요.",
        "match": lambda it: "kid" in (it.get("ages") or []),
    },
    {
        "slug": "weekend", "label": "이번 주말", "nav_sub": "지금 열려 있는 축제·전시",
        "h1": "이번 주말 아이랑 갈 축제·전시 — 지금 열려 있는 곳",
        "title_head": "이번 주말 아이랑 갈 축제·전시 {n}곳 — 지금 열려 있는 곳",
        "desc_tpl": "이번 주말 문을 여는 아이랑 축제·특별전 {n}곳. 마감이 가까운 순서로 요금·주차·예약 정보까지 한 페이지에 모았어요.",
        "lead": "오늘 기준으로 실제 문을 열고 있는 축제·특별전 {n}곳이에요. 마감이 가까운 순서로 놓았으니 이번 주말에 갈 곳부터 보세요.",
        "note": "운영 시간과 휴관일은 축제마다 달라요. 겨울엔 야간 운영이 짧아지는 곳이 있으니 출발 전에 확인하세요.",
        "mode": "live",
        "match": lambda it: it.get("status") == "live",
    },
    {
        "slug": "upcoming", "label": "개막 예정", "nav_sub": "예매 열린 축제",
        "h1": "곧 개막하는 아이랑 축제 — 예매 일정까지",
        "title_head": "곧 개막하는 아이랑 축제 {n}곳 — 예매 일정까지",
        "desc_tpl": "아직 시작 전이지만 예매가 열린 아이랑 축제·특별전 {n}곳. 개막일과 예매 오픈 일정, 요금·주차를 함께 정리했어요. 겨울 방학 나들이 계획용이에요.",
        "lead": "지금은 시작 전이지만 개막일이 잡혀 있는 축제·특별전 {n}곳이에요. 인기 전시는 예매가 먼저 열리니 개막이 빠른 순서로 확인하세요.",
        "note": "예매 오픈은 장소마다 요일·시간이 달라요. 장소 상세의 '예약' 항목에 적어 두었어요.",
        "mode": "soon",
        "match": lambda it: it.get("status") == "soon",
    },
    {
        "slug": "benefits", "label": "반값·지원금", "nav_sub": "지자체 혜택·가족할인",
        "h1": "반값여행·지자체 지원금·가족할인 총정리",
        "title_head": "반값여행·지자체 지원금·가족할인 {n}건 총정리",
        "desc_tpl": "2026 겨울 반값여행·관광주민증·가족 할인 {n}건. 신청 기간과 환급 조건, 혜택 지역의 아이랑 나들이까지 한 페이지에 정리했어요.",
        "lead": "지자체 반값여행·관광주민증·가족 할인 {n}건이에요. 신청이 열려 있는 곳과 마감된 곳을 구분해 두었고, 혜택을 받을 수 있는 지역의 아이랑 나들이도 함께 골랐어요.",
        "note": "혜택 조건·예산은 수시로 바뀌어요. 신청 전에 각 지자체 공식 안내에서 잔여 예산과 모집 차수를 확인하세요.",
        "mode": "none",
        "match": lambda it: is_free(it),
    },
    {
        "slug": "christmas", "label": "크리스마스", "nav_sub": "마켓·트리·산타",
        "h1": "크리스마스에 아이랑 갈 곳 — 마켓·트리·산타",
        "title_head": "크리스마스에 아이랑 갈 곳 {n}곳 — 마켓·트리·산타",
        "desc_tpl": "크리스마스 시즌에 아이랑 갈 곳 {n}곳. 트리·마켓·산타 행사를 사진·요금·주차 팁과 함께 모았어요. 12월 말에 끝나는 곳은 마감 순서로 놓았어요.",
        "lead": "이름에 크리스마스·산타·트리가 들어간 행사와 그 주변 나들이 {n}곳이에요. 12월 말에 끝나는 곳이 많아 마감 순서로 놓았어요.",
        "note": "크리스마스 당일은 사람이 가장 많이 몰려요. 가능하면 전날이나 다음 날 오전을 노리세요.",
        "mode": "region",
        "match": lambda it: re.search(r"크리스마스|산타|트리", plain(it.get("title"))) is not None,
    },
    {
        "slug": "winter", "label": "겨울 나들이", "nav_sub": "눈썰매·스키·빙어",
        "h1": "겨울에 아이랑 갈 곳 — 눈썰매·스키·빙어축제",
        "title_head": "겨울에 아이랑 갈 곳 {n}곳 — 눈썰매·스키·빙어축제",
        "desc_tpl": "겨울에 아이랑 갈 곳 {n}곳. 눈썰매장·스키장·빙어축제를 요금·주차·아이 나이 조건과 함께 정리했어요. 36개월 미만 탑승 조건도 확인했어요.",
        "lead": "겨울에만 열리는 눈썰매·스키·빙어 축제와 겨울 실내 나들이 {n}곳이에요. 요금과 아이 나이 조건이 곳마다 달라요.",
        "note": "눈썰매장은 36개월 미만이 못 타는 곳이 많아요. 장소 상세의 '유아' 항목을 먼저 확인하세요.",
        "mode": "region",
        "match": lambda it: is_winter(it),
    },
    {
        "slug": "sled", "label": "눈썰매장", "nav_sub": "2026-27 겨울 눈썰매",
        "h1": "2026 겨울 전국 눈썰매장 추천 — 아이랑 갈 눈썰매장 모음",
        "title_head": "2026 겨울 눈썰매장 {n}곳 — 전국 아이랑 눈썰매장 모음",
        "desc_tpl": "2026~27 겨울 전국 눈썰매장 {n}곳. 개장일과 요금, 아이 나이·키 기준, 주차·수유 정보까지 공식 공지로 확인해 정리했어요.",
        "lead": "2026~27 시즌 눈썰매장 {n}곳이에요. 진행 중 {live}곳, 개장 예정 {soon}곳이고, 36개월 미만이 탈 수 없는 곳이 많아 아이 나이 기준을 함께 적었어요.",
        "note": "눈썰매장은 기온과 적설에 따라 개장일이 밀려요. 올겨울은 이상고온으로 서울 뚝섬·여의도와 SLP 어린이회관이 12.24로 밀렸고, 성동구 무지개 눈썰매장은 열지 않아요. 양재천은 사계절 슬로프만 여는 중이에요. 출발 전날 운영처 공지와 당일 운영 여부를 확인하세요.",
        "mode": "region",
        "match": lambda it: is_snow_sled(it),
    },
    {
        "slug": "snow-festival", "label": "눈축제·빙어", "nav_sub": "산천어·송어·얼음",
        "h1": "겨울 눈축제·빙어축제 — 아이랑 갈 얼음나라 축제",
        "title_head": "겨울 눈축제·빙어축제 {n}곳 — 아이랑 갈 얼음나라",
        "desc_tpl": "겨울 눈축제·빙어축제·얼음트레킹 {n}곳. 화천 산천어·평창 송어·홍천 꽁꽁축제를 요금·기간·아이 체험 조건과 함께 정리했어요.",
        "lead": "눈과 얼음으로 노는 겨울 축제 {n}곳이에요. 진행 중 {live}곳, 개막을 앞둔 {soon}곳이 있고, 얼음낚시·눈썰매 체험 요금이 곳마다 달라요.",
        "note": "얼음낚시는 5세 이상만 되는 곳이 많아요. 아이 나이 제한을 먼저 보고 방한 장비와 여벌 옷을 챙기세요.",
        "mode": "region",
        "match": lambda it: is_snow_festival(it),
    },
    {
        "slug": "santa", "label": "산타마을", "nav_sub": "산타·트리 행사",
        "h1": "산타마을·산타축제 — 크리스마스에 아이랑 갈 곳",
        "title_head": "산타마을·산타축제 {n}곳 — 크리스마스 아이랑",
        "desc_tpl": "산타마을·산타축제 {n}곳. 12월에만 열리는 산타 행사와 트리·마켓을 기간·요금·주차 팁과 함께 모았어요. 크리스마스 나들이용이에요.",
        "lead": "이름에 산타가 들어간 겨울 행사 {n}곳이에요. 대부분 12월 말에 끝나니 마감이 가까운 순서로 확인하세요.",
        "note": "산타 행사는 크리스마스 당일과 그 전 주말에 사람이 가장 많아요. 사진은 오전에 찍는 편이 낫습니다.",
        "mode": "region",
        "match": lambda it: "산타" in plain(it.get("title")),
    },
    {
        "slug": "december", "label": "12월 축제", "nav_sub": "이번 달 열리는 곳",
        "h1": "12월에 아이랑 갈 축제·특별전 — 이번 달 열리는 곳",
        "title_head": "12월 아이랑 갈 축제 {n}곳 — 이번 달 열리는 곳",
        "desc_tpl": "2026년 12월에 문을 여는 아이랑 축제·특별전 {n}곳. 진행 중 {live}곳과 이번 달 개막 {soon}곳을 요금·주차·예약 정보와 함께 정리했어요.",
        "lead": "12월 한 달 안에 아이랑 갈 수 있는 축제·특별전 {n}곳이에요. 연말 연휴에 끝나는 곳이 많아 마감 순서로 놓았어요.",
        "note": "12월 말은 연휴·방학이 겹쳐 주차와 예약이 빨리 차요. 무료라도 사전 예약이 필요한 곳이 있으니 공식 안내를 보세요.",
        "mode": "region",
        "match": lambda it: in_month(it, "2026-12"),
    },
    {
        "slug": "january", "label": "1월·겨울방학", "nav_sub": "겨울방학 나들이",
        "h1": "1월 겨울방학 아이랑 갈 곳 — 신정 연휴부터 설까지",
        "title_head": "1월 겨울방학 아이랑 갈 곳 {n}곳 — 신정·설 연휴",
        "desc_tpl": "2027년 1월에 열리는 아이랑 축제·특별전 {n}곳. 겨울방학·신정 연휴에 갈 곳을 기간·요금·주차·예약까지 한 페이지에 정리했어요.",
        "lead": "1월에도 문을 여는 축제·특별전 {n}곳이에요. 방학이라 평일에도 사람이 많으니 오전 시간대를 노리세요.",
        "note": "1월은 한파로 야외 행사가 단축되거나 취소될 수 있어요. 실내 위주로 후보를 하나 더 잡아 두면 좋아요.",
        "mode": "region",
        "match": lambda it: in_month(it, "2027-01"),
    },
    {
        "slug": "indoor-free", "label": "무료 실내", "nav_sub": "비 오는 날 0원",
        "h1": "비 오는 날 아이랑 무료 실내 나들이 — 입장료 0원",
        "title_head": "비 오는 날 무료 실내 나들이 {n}곳 — 입장료 0원",
        "desc_tpl": "비 오거나 추운 날 아이랑 갈 무료 실내 {n}곳. 국립·공립 박물관·과학관·도서관을 요금·주차·한 줄 팁과 함께 모았어요.",
        "lead": "입장이 무료이면서 실내인 곳 {n}곳이에요. 비·눈·미세먼지 걱정 없이 반나절을 보낼 수 있고, 주차까지 무료인 곳도 많아요.",
        "note": "무료라도 주말 예약이 필요한 곳이 있어요. 국립 시설은 월요일 휴관이 많으니 요일을 확인하세요.",
        "mode": "region",
        "match": lambda it: is_indoor(it) and is_free(it),
    },
    {
        "slug": "baby-indoor", "label": "영아 실내", "nav_sub": "0~2세 유모차",
        "h1": "0~2세 아기랑 실내 나들이 — 유모차로 다니기 좋은 곳",
        "title_head": "0~2세 아기랑 실내 나들이 {n}곳 — 유모차·수유 동선",
        "desc_tpl": "0~2세 아기와 갈 실내 나들이 {n}곳. 유모차로 다니기 편한 박물관·수족관·과학관을 요금·수유·주차 정보와 함께 정리했어요.",
        "lead": "만 0~2세와 가기 좋은 실내 {n}곳이에요. 돌 전후 아기는 이동이 관건이라 한 곳에서 1~2시간 머무는 코스로 골랐어요.",
        "note": "수유실·기저귀 교환대 유무는 장소마다 달라요. 장소 상세의 아이 팁과 공식 안내를 함께 보세요.",
        "mode": "region",
        "match": lambda it: is_indoor(it) and "baby" in (it.get("ages") or []),
    },
    {
        "slug": "toddler-experience", "label": "3~5세 체험", "nav_sub": "동물원·과학관",
        "h1": "3~5세 유아랑 동물원·체험관 — 걸음마 끝난 아이 나들이",
        "title_head": "3~5세 유아랑 동물원·체험관 {n}곳 — 체험 나들이",
        "desc_tpl": "3~5세 유아와 갈 동물원·수족관·과학관·체험관 {n}곳. 직접 보고 만지는 체험 위주로 요금·주차·아이 팁까지 정리했어요.",
        "lead": "걸어다니기 시작한 3~5세가 직접 보고 만질 수 있는 동물·과학·체험 시설 {n}곳이에요. 무료인 곳도 {free}곳 있어요.",
        "note": "3~5세는 한 곳에서 2~3시간이 적당해요. 체험 프로그램은 회차가 정해진 곳이 많으니 시간을 먼저 확인하세요.",
        "mode": "region",
        "match": lambda it: "toddler" in (it.get("ages") or []) and EXP_WORDS.search(plain(it.get("title"))) is not None,
    },
    {
        "slug": "parking-free", "label": "주차 무료", "nav_sub": "차로 가기 편한 곳",
        "h1": "주차 무료 아이랑 나들이 — 차로 가기 편한 곳",
        "title_head": "주차 무료 아이랑 나들이 {n}곳 — 차로 가기 편한 곳",
        "desc_tpl": "주차가 무료인 아이랑 나들이 {n}곳. 공원·박물관·동물원 주차장 요금과 만차 시간, 아이와 걷는 거리까지 정리했어요.",
        "lead": "주차장이 무료인 곳 {n}곳이에요. 아이 동반은 짐이 많아 주차비와 주차장에서의 거리가 만족도를 가르는 경우가 많아요.",
        "note": "무료 주차장은 주말 오전에 빨리 차요. 만차 시 대체 주차장을 장소 상세의 주차 팁에서 확인하세요.",
        "mode": "region",
        "match": lambda it: is_parking_free(it),
    },
    {
        "slug": "nursing", "label": "수유실", "nav_sub": "수유·기저귀 확인",
        "h1": "수유실 있는 아이랑 나들이 — 아기랑 가기 편한 곳",
        "title_head": "수유실 있는 나들이 {n}곳 — 수유·기저귀 확인된 곳",
        "desc_tpl": "수유실이 확인된 아이랑 나들이 {n}곳. 공식 안내로 확인한 곳과 안내문에 적힌 곳을 합쳤고, 요금·주차 정보를 함께 정리했어요.",
        "lead": "공식 안내로 수유실을 확인한 곳과 아이 팁·안내문에 수유실이 적힌 곳을 합쳐 {n}곳이에요. 앱의 🍼 수유실 필터와 같은 기준이라 앱에서 보는 목록과 숫자가 같아요.",
        "note": "'확인'은 공식 안내에서 수유실을 확인했거나 장소 안내문에 수유실이 적혀 있다는 뜻이에요. 운영 시간·위치는 방문 전에 시설에 확인하세요.",
        "mode": "region",
        "match": lambda it: nursing_ok(it),
    },
    {
        "slug": "night-light", "label": "겨울 야간·빛", "nav_sub": "빛축제·야간개장",
        "h1": "겨울 야간·빛축제 — 아이랑 저녁에 갈 곳",
        "title_head": "겨울 야간·빛축제 {n}곳 — 아이랑 저녁 나들이",
        "desc_tpl": "겨울 빛축제와 야간 개장 {n}곳. 점등 시간과 아이와 걷기 좋은 구간, 주차·요금까지 정리했어요. 18~19시 짧은 코스로 다녀오기 좋아요.",
        "lead": "겨울 저녁에 불이 들어오는 축제·야간 개장 {n}곳이에요. 야외가 많아 아이와는 18~19시에 밝은 구간만 도는 편이 좋아요.",
        "note": "야간에는 기온이 빠르게 떨어져요. 핫팩과 담요를 챙기고, 밝은 조명이 있는 길로 다니세요.",
        "mode": "region",
        "match": lambda it: is_night_light(it),
    },
    {
        "slug": "amusement", "label": "놀이·테마파크", "nav_sub": "테마파크·놀이동산·워터파크",
        "h1": "아이랑 놀이공원·테마파크 — 전국 키즈 놀이공원",
        "title_head": "아이랑 놀이·테마파크 {n}곳 — 키즈 놀이공원",
        "desc_tpl": "아이랑 갈 놀이·테마파크 {n}곳. 테마파크·놀이동산·워터파크·실내 키즈파크를 36개월 미만 무료·탑승 제한, 자유이용권 요금, 주차까지 한 페이지에 정리했어요.",
        "lead": "놀이기구·퍼레이드·물놀이가 중심인 놀이·테마파크 {n}곳이에요. 이름에 '파크·랜드'가 붙어도 쇼핑몰·체험관·수목원은 빼고 직접 놀 수 있는 곳만 골랐어요. 키 제한과 무료 입장 기준이 곳마다 달라 아이 나이에 맞춰 고르세요.",
        "note": "놀이기구는 키 제한이 있어요. 36개월 미만은 입장 무료여도 탈 수 있는 기구가 적으니 놀이터·퍼레이드 위주로 계획하세요.",
        "mode": "region",
        "match": lambda it: is_amusement(it),
    },
    {
        "slug": "free-museum", "label": "무료 박물관", "nav_sub": "국립·공립 0원",
        "h1": "무료 박물관·과학관 — 아이랑 0원으로 보는 전시",
        "title_head": "무료 박물관·과학관 {n}곳 — 아이랑 0원 전시",
        "desc_tpl": "입장이 무료인 박물관·과학관·기념관 {n}곳. 국립·공립 시설의 관람 시간과 휴관일, 주차·예약까지 정리했어요.",
        "lead": "입장료 없이 아이와 볼 수 있는 박물관·과학관 {n}곳이에요. 상설전시가 무료인 국립 시설이 많고 주차도 무료인 곳이 있어요.",
        "note": "무료관과 유료 특별전이 함께 있는 곳이 있어요. 가려는 전시가 무료인지 공식 안내에서 확인하세요.",
        "mode": "region",
        "match": lambda it: is_free(it) and re.search(r"박물관|과학관|전시관|미술관|기념관", plain(it.get("title"))) is not None,
    },
    {
        "slug": "all", "label": "전국 전체", "nav_sub": "축제·나들이 전체",
        "h1": "전국 아이랑 가볼만한곳 — 축제·특별전·상시 나들이",
        "title_head": "전국 아이랑 가볼만한곳 {n}곳 — 축제·나들이 한 번에",
        "desc_tpl": "전국 아이랑 가볼만한곳 {n}곳. 진행 중인 축제 {live}곳, 개막 예정 {soon}곳, 상시 나들이 {regular}곳을 요금·주차·한 줄 팁과 함께.",
        "lead": "지금 앱에 들어 있는 전국 장소 {n}곳을 한 페이지에 담았어요. 진행 중인 축제·특별전 {live}곳, 곧 개막하는 {soon}곳, 계절 상관없는 상시 나들이 {regular}곳이에요.",
        "note": "6개월 밖으로 지난 축제는 뺐어요. 목록은 앱과 같은 데이터라 앱에서 보는 순서·요금과 같아요.",
        "mode": "all",
        "match": lambda it: True,
    },
]

COMBOS = [
    ("seoul-indoor", "서울", "seoul", "실내 나들이", "비 오는 날 갈 실내", lambda it: is_indoor(it)),
    ("seoul-free", "서울", "seoul", "무료 나들이", "입장이 무료인", lambda it: is_free(it)),
    ("gyeonggi-indoor", "경기", "gyeonggi", "실내 나들이", "비 오는 날 갈 실내", lambda it: is_indoor(it)),
    ("gyeonggi-zoo", "경기", "gyeonggi", "동물원·수족관", "동물원·수족관·목장", lambda it: is_zoo(it)),
    ("incheon-indoor", "인천", "incheon", "실내 나들이", "비 오는 날 갈 실내", lambda it: is_indoor(it)),
    ("busan-indoor", "부산", "busan", "실내 나들이", "비 오는 날 갈 실내", lambda it: is_indoor(it)),
    ("gwangju-free", "광주", "gwangju", "무료 나들이", "입장이 무료인", lambda it: is_free(it)),
    ("gangwon-indoor", "강원", "gangwon", "실내 나들이", "비·눈 오는 날 갈 실내", lambda it: is_indoor(it)),
    ("jeonnam-indoor", "전남", "jeonnam", "실내 나들이", "비 오는 날 갈 실내", lambda it: is_indoor(it)),
    ("jeju-indoor", "제주", "jeju", "실내 나들이", "비 오는 날 갈 실내", lambda it: is_indoor(it)),
]


def build_theme_guide(theme: dict, items: list[dict]) -> dict:
    matched = [i for i in items if theme["match"](i)]
    st = guide_stats(matched)
    return {
        "slug": theme["slug"],
        "type": "theme",
        "group": "테마",
        "label": theme["label"],
        "nav_sub": theme["nav_sub"],
        "h1": theme["h1"],
        "title_head": theme["title_head"],
        "desc_tpl": theme["desc_tpl"],
        "items": matched,
        "extra": [],
        "stats": st,
        "note": theme["note"],
        "lead": theme["lead"],
        "mode": theme.get("mode", "mixed"),
    }


def build_combo_guide(slug: str, region_name: str, region_slug: str, theme_label: str,
                      theme_phrase: str, match, items: list[dict]) -> dict:
    mine = [i for i in items if plain(i.get("regionLabel")).startswith(region_name) and match(i)]
    st = guide_stats(mine)
    return {
        "slug": slug,
        "type": "combo",
        "group": "권역+테마",
        "label": f"{region_name} {theme_label}",
        "nav_sub": f"{st['n']}곳",
        "region_name": region_name,
        "region_slug": region_slug,
        "theme_label": theme_label,
        "theme_phrase": theme_phrase,
        "h1": f"{region_name} 아이랑 {theme_label} {st['n']}곳",
        "items": mine,
        "extra": [],
        "stats": st,
        "note": f"{region_name} 안에서 {theme_phrase} 곳만 골랐어요. 지역 전체 목록은 {region_name} 가이드에서 볼 수 있어요.",
        "lead": f"{region_name}에서 {theme_phrase} {st['n']}곳이에요. 아이와 반나절 안쪽으로 다녀오기 좋은 곳 위주로 골랐어요."
        if st["n"] else f"{region_name}에서 {theme_phrase} 곳은 아직 없어요. 가까운 지역 가이드를 함께 보세요.",
        "mode": "mixed",
    }


# 권역(여러 시·도) + 테마. 예: 수도권 눈썰매장, 전라·광주 겨울 나들이.
ZONES = [
    {
        "slug": "capital-sled", "label": "수도권 눈썰매장", "region_name": "수도권",
        "names": ("서울", "경기", "인천"), "region_slug": "seoul",
        "rooms": ("seoul", "서울"),
        "theme_label": "눈썰매장", "theme_phrase": "겨울에 눈썰매를 탈 수 있는",
        "h1": "수도권 눈썰매장 — 서울·경기·인천 겨울 눈썰매",
        "note": "수도권은 차로 1시간 안쪽에 눈썰매장이 모여 있어요. 올겨울은 이상고온으로 서울 뚝섬·여의도와 SLP 어린이회관이 12.24 개장으로 밀렸고 성동구는 열지 않아요. 개장일과 아이 나이 기준을 보고 오전에 출발하세요.",
        "lead": "수도권에서 겨울에 눈썰매를 탈 수 있는 {n}곳이에요. 서울·경기·인천에서 차로 1시간 안쪽으로 다녀올 수 있는 곳 위주로 골랐어요.",
        "chips": (("seoul", "서울"), ("gyeonggi", "경기"), ("incheon", "인천")),
        "match": lambda it: is_snow_sled(it),
    },
    {
        "slug": "capital-winter", "label": "수도권 겨울 나들이", "region_name": "수도권",
        "names": ("서울", "경기", "인천"), "region_slug": "seoul",
        "theme_label": "겨울 나들이", "theme_phrase": "겨울에 아이와 갈 실내·축제",
        "h1": "수도권 겨울 아이랑 나들이 — 서울·경기·인천 눈썰매·실내",
        "note": "수도권 겨울 나들이는 실내와 야외를 반나절씩 나눠 도는 편이 편해요. 한파 예보가 있으면 실내를 먼저 보세요.",
        "lead": "수도권에서 겨울에 아이와 갈 실내·축제·눈썰매 {n}곳이에요. 한파인 날은 실내, 눈이 온 날은 눈썰매로 골라 보세요.",
        "chips": (("seoul", "서울"), ("gyeonggi", "경기"), ("incheon", "인천")),
        "match": lambda it: is_winterish(it),
    },
    {
        "slug": "gangwon-winter", "label": "강원 겨울 여행", "region_name": "강원",
        "names": ("강원",), "region_slug": "gangwon",
        "theme_label": "겨울 여행", "theme_phrase": "강원에서 겨울에 갈 눈썰매·축제·실내",
        "h1": "강원 겨울 아이랑 여행 — 눈썰매·스키·빙어축제",
        "note": "강원은 1박 2일로 잡으면 눈썰매·빙어축제·온천을 함께 볼 수 있어요. 눈이 오면 대관령·진부령 구간이 느려집니다.",
        "lead": "강원에서 겨울에 아이와 갈 눈썰매·축제·실내 {n}곳이에요. 1박 2일로 묶으면 눈썰매와 빙어축제를 함께 볼 수 있어요.",
        "chips": (("gangwon", "강원"),),
        "match": lambda it: is_winterish(it),
    },
    {
        "slug": "honam-winter", "label": "전라·광주 겨울 나들이", "region_name": "광주·전라",
        "names": ("광주", "전남", "전북"), "region_slug": "gwangju",
        "theme_label": "겨울 나들이", "theme_phrase": "겨울에 아이와 갈 눈썰매·빛축제·실내",
        "h1": "전라·광주 겨울 아이랑 나들이 — 눈썰매·빛축제·실내",
        "note": "전라·광주는 눈썰매장 개장이 늦거나 미정인 곳이 있어요. 출발 전에 개장 공지를 꼭 확인하세요.",
        "lead": "광주·전라에서 겨울에 아이와 갈 눈썰매·빛축제·실내 {n}곳이에요. 개장이 늦는 곳이 있어 출발 전 공지를 확인하세요.",
        "chips": (("gwangju", "광주"), ("jeonnam", "전남"), ("jeonbuk", "전북")),
        "match": lambda it: is_winterish(it),
    },
    {
        "slug": "yeongnam-winter", "label": "경상·부산 겨울 나들이", "region_name": "부산·경상",
        "names": ("부산", "대구", "울산", "경남", "경북"), "region_slug": "busan",
        "theme_label": "겨울 나들이", "theme_phrase": "겨울에 아이와 갈 눈썰매·빛축제·실내",
        "h1": "경상·부산 겨울 아이랑 나들이 — 눈썰매·빛축제·실내",
        "note": "경상권은 바다 쪽 빛축제와 산 쪽 눈썰매장이 갈려요. 한 번에 두 곳을 묶으면 이동이 길어집니다.",
        "lead": "부산·대구·경상에서 겨울에 아이와 갈 눈썰매·빛축제·실내 {n}곳이에요. 바다 쪽과 산 쪽은 이동이 길어 한 지역씩 도는 편이 좋아요.",
        "chips": (("busan", "부산"), ("daegu", "대구"), ("gyeongnam", "경남"), ("gyeongbuk", "경북")),
        "match": lambda it: is_winterish(it),
    },
    {
        "slug": "chungcheong-winter", "label": "충청·대전 겨울 나들이", "region_name": "대전·충청",
        "names": ("대전", "세종", "충북", "충남"), "region_slug": "daejeon",
        "theme_label": "겨울 나들이", "theme_phrase": "겨울에 아이와 갈 눈썰매·온천·실내",
        "h1": "충청·대전 겨울 아이랑 나들이 — 눈썰매·온천·실내",
        "note": "충청권은 청주·천안 쪽 눈썰매장이 많아요. 온천·실내관과 함께 하루 코스로 묶기 좋습니다.",
        "lead": "대전·충청에서 겨울에 아이와 갈 눈썰매·온천·실내 {n}곳이에요. 청주·천안 쪽 눈썰매장과 실내관을 함께 골랐어요.",
        "chips": (("daejeon", "대전"), ("chungnam", "충남"), ("chungbuk", "충북"), ("sejong", "세종")),
        "match": lambda it: is_winterish(it),
    },
    {
        "slug": "jeju-winter", "label": "제주 겨울 나들이", "region_name": "제주",
        "names": ("제주",), "region_slug": "jeju",
        "theme_label": "겨울 나들이", "theme_phrase": "제주에서 겨울에 갈 실내·겨울 명소",
        "h1": "제주 겨울 아이랑 나들이 — 비 오는 날 갈 실내·겨울 명소",
        "note": "제주 겨울은 바람이 세고 비가 잦아요. 렌터카 동선으로 실내와 야외를 번갈아 넣으면 하루가 채워집니다.",
        "lead": "제주에서 겨울에 아이와 갈 실내·겨울 명소 {n}곳이에요. 바람이 센 날은 실내 위주로 도세요.",
        "chips": (("jeju", "제주"),),
        "match": lambda it: is_winterish(it),
    },
]


def build_zone_guide(zone: dict, items: list[dict]) -> dict:
    mine = [i for i in items
            if plain(i.get("regionLabel")).split(" ")[0] in zone["names"] and zone["match"](i)]
    st = guide_stats(mine)
    return {
        "slug": zone["slug"],
        "type": "combo",
        "group": "권역+테마",
        "label": zone["label"],
        "nav_sub": f"{st['n']}곳",
        "region_name": zone["region_name"],
        "region_slug": zone["region_slug"],
        "theme_label": zone["theme_label"],
        "theme_phrase": zone["theme_phrase"],
        "h1": zone["h1"],
        "items": mine,
        "extra": [],
        "stats": st,
        "note": zone["note"],
        "chip_links": list(zone["chips"]),
        "lead": zone["lead"].format(n=st["n"])
        if st["n"] else f"{zone['label']}에서 {zone['theme_phrase']} 곳은 아직 없어요. 가까운 지역 가이드를 함께 보세요.",
        "mode": "mixed",
    }


def guide_lead(guide: dict) -> str:
    st = guide["stats"]
    kind = guide["type"]
    if guide.get("benefit_count"):
        lead = (
            f"지자체 반값여행·관광주민증·가족 할인 {guide['benefit_count']}건이에요. "
            f"신청이 열려 있는 곳과 마감된 곳을 구분해 두었고, 혜택을 받을 수 있는 지역의 "
            f"아이랑 나들이 {st['n']}곳도 함께 골랐어요."
        )
    elif kind == "region":
        if st["n"] <= 3:
            near = guide.get("extra_note") or "가까운 지역"
            lead = (
                f"{guide['region_name']}에서 아이랑 갈 만한 곳은 지금 {st['n']}곳이에요. "
                f"목록이 짧아서 {near}까지 함께 골랐어요."
            )
        else:
            parts = [
                f"진행 중인 축제·특별전 {st['live']}곳" if st["live"] else "",
                f"곧 개막하는 {st['soon']}곳" if st["soon"] else "",
                f"계절 상관없이 갈 수 있는 나들이 {st['regular']}곳" if st["regular"] else "",
            ]
            parts = [p for p in parts if p]
            tail = []
            if st["indoor"]:
                tail.append(f"실내에서 볼 수 있는 곳 {st['indoor']}곳")
            if st["free"]:
                tail.append(f"입장이 무료인 곳 {st['free']}곳")
            lead = (
                f"{guide['region_name']}에서 아이랑 갈 만한 곳 {st['n']}곳을 모았어요. "
                + ", ".join(parts) + "이에요."
                + (" 그중 " + ", ".join(tail) + "." if tail else "")
            )
    elif kind == "combo":
        lead = guide["lead"]
    else:
        lead = guide["lead"].format(
            n=st["n"], live=st["live"], soon=st["soon"], regular=st["regular"],
            indoor=st["indoor"], outdoor=st["outdoor"], free=st["free"],
        )
    return lead


# ────────────────────────── AI 검색용 문서·Q&A (v71) ──────────────────────────
#
# ChatGPT·클로드·퍼플렉시티 같은 AI 검색은 사람이 쓰는 문장으로 된 질문·답을 인용하기 쉽다.
# 그래서 가이드마다 그 페이지 내용에 맞는 Q&A 2~3개를 만들어 ①본문 하단에 그대로 보이는 문단,
# ②FAQPage 구조화 데이터(JSON-LD) 두 곳에 같은 문장으로 넣는다.
# 답은 전부 지금 데이터(곳 수·기간·확인일)에서 만들어 매일 숫자가 맞는다.

_FACILITY_CACHE: dict | None = None


def load_facilities() -> dict:
    """data/facilities.js — 주요 50곳의 공식 확인 시설·휴관일을 읽는다."""
    global _FACILITY_CACHE
    if _FACILITY_CACHE is not None:
        return _FACILITY_CACHE
    try:
        with open(os.path.join(APP, "data", "facilities.js"), encoding="utf-8") as handle:
            text = handle.read()
        body = text.split("window.KIDS_FACILITY_DATA = ", 1)[1].rstrip().rstrip(";")
        _FACILITY_CACHE = json.loads(body)
    except (OSError, IndexError, ValueError):
        _FACILITY_CACHE = {"checkedAt": "", "count": 0, "items": {}}
    return _FACILITY_CACHE


def facility_counts() -> dict:
    """공식 안내에서 '있음'으로 확인된 시설 수(미확인은 빼고 센다)."""
    rows = (load_facilities().get("items") or {}).values()
    return {
        "checked": plain(load_facilities().get("checkedAt")),
        "count": len(rows),
        "nursing": sum(1 for row in rows if row.get("nursing") is True),
        "diaper": sum(1 for row in rows if row.get("diaper") is True),
        "stroller": sum(1 for row in rows if row.get("stroller") is True),
    }


def short_titles(items: list[dict], limit: int = 3) -> str:
    """답에 넣을 대표 장소 이름 3곳(길면 줄인다)."""
    names: list[str] = []
    for item in items:
        title = plain(item.get("title"))
        if not title or title in names:
            continue
        names.append(title if len(title) <= 24 else title[:23].rstrip() + "…")
        if len(names) >= limit:
            break
    return ", ".join(names)


def home_faq(items: list[dict], today: str) -> list[tuple[str, str]]:
    """첫 화면(index.html) FAQ — 앱 전체에 대한 질문 4개. 홈 JSON-LD와 llms-full.txt가 같이 쓴다."""
    n = len(items)
    free = sum(1 for i in items if is_free(i))
    indoor = sum(1 for i in items if is_indoor(i))
    sled = [i for i in items if is_snow_sled(i)]
    sled_live = sum(1 for i in sled if i.get("status") == "live")
    sled_soon = sum(1 for i in sled if i.get("status") == "soon")
    fac = facility_counts()
    return [
        (
            "아이랑 무료로 갈 만한 곳 어디 있나요?",
            f"전국에서 입장 자체가 무료인 아이 나들이 {free}곳을 모았어요. "
            f"무료 가이드({SITE}guide/free/)에서 지역별로 볼 수 있고, 박물관·도서관·공원처럼 돈을 안 내고 다녀올 곳이 많아요. "
            f"주차비·체험비는 따로 들 수 있어 장소마다 요금 표시를 함께 봐 주세요.",
        ),
        (
            "수유실·기저귀교환대 있는 실내 나들이를 찾을 수 있나요?",
            f"네. 앱의 편의시설 필터로 수유실·기저귀교환대·유모차 대여가 되는 곳만 골라 볼 수 있어요. "
            f"주요 {fac['count']}곳은 공식 안내에서 직접 확인해 수유실 {fac['nursing']}곳·기저귀교환대 {fac['diaper']}곳·유모차 대여 {fac['stroller']}곳을 표시했고, "
            f"나머지 곳은 장소 안내문에 적힌 내용을 보여 줘요. 실내 나들이는 {indoor}곳이고, 수유실 가이드는 {SITE}guide/nursing/ 에 있어요.",
        ),
        (
            "눈썰매장·크리스마스 축제 개장일이나 휴관일도 확인되나요?",
            f"장소마다 개막·마감일, 휴관일, 마지막 확인일({today})과 공식 안내 링크를 같이 보여 줘요. "
            f"지금 눈썰매장은 {len(sled)}곳이고 운영 중 {sled_live}곳·개막 예정 {sled_soon}곳이에요. "
            f"이상 고온이나 한파로 개장이 밀리는 곳이 있어 출발 전에 공식 공지를 한 번 더 확인하세요.",
        ),
        (
            "로그인이나 앱 설치가 필요한가요?",
            f"아니요. 로그인도 회원가입도 없이 무료로 열리는 웹앱이에요. 휴대폰 홈 화면에 추가하면 앱처럼 열려요. "
            f"위치정보는 서버로 보내지 않고 기기 안에서만 거리 계산에 쓰고, 방문 통계는 개인을 알아볼 수 없는 익명 숫자로만 쌓아요.",
        ),
    ]


def guide_faq(guide: dict, today: str) -> list[tuple[str, str]]:
    """가이드 한 장에 맞는 Q&A 2~3개. 제목·곳 수·무료/실내 비율로 질문을 고른다."""
    st = guide["stats"]
    label = plain(guide.get("label"))
    items = guide.get("items") or []
    n = st["n"]
    sample = short_titles(sort_items(items, "mixed"), 3)
    url = SITE + "guide/" + guide["slug"] + "/"
    faqs: list[tuple[str, str]] = []

    # 반값·지원금 가이드는 질문이 다르다.
    if guide.get("benefit_count"):
        return [
            (
                f"반값여행·지자체 지원금 {guide['benefit_count']}건은 어떻게 신청하나요?",
                f"지자체 반값여행·관광주민증·가족 할인 {guide['benefit_count']}건을 신청 기간·대상·환급 조건과 함께 정리했어요. "
                f"신청이 열려 있는 것과 마감된 것을 구분해 두었고, 혜택을 받을 수 있는 지역의 아이랑 나들이 {n}곳도 같이 볼 수 있어요. "
                f"자세한 조건과 신청 안내는 {url} 에 있어요.",
            ),
            (
                "지자체 지원금은 숙박·입장료 어디에 쓸 수 있나요?",
                "사업마다 달라요. 대부분 그 지자체 안의 숙박·식당·체험·입장료에 쓰는 지역화폐형이고, "
                "관광주민증은 신청한 사람에게 할인·무료 입장을 주는 방식이에요. 결제 전에 사용 가능 지역과 최소 결제 금액을 확인하세요.",
            ),
            (
                "혜택 정보는 언제 기준인가요?",
                f"{today} 기준으로 확인했고, 마감일·차수·환급 조건이 바뀌면 그날 바로 고쳐요. "
                "신청 전에 지자체 공식 공고에서 한 번 더 확인하세요.",
            ),
        ]

    kind = guide["type"]
    if kind == "region":
        near = guide.get("extra_note") or "가까운 지역"
        if n <= 3:
            answer = (
                f"{label}에서 지금 확인된 아이랑 갈 만한 곳은 {n}곳이에요. 목록이 짧아 {near} 나들이까지 함께 골랐어요."
                + (f" 대표로 {sample} 같은 곳이 있어요." if sample else "")
                + f" 목록은 {url} 에 있고, 가까운 지역 가이드로 바로 넘어갈 수 있어요."
            )
        else:
            bits = [f"진행 중인 축제·특별전 {st['live']}곳" if st["live"] else "",
                    f"개막 예정 {st['soon']}곳" if st["soon"] else "",
                    f"계절 상관없는 상시 나들이 {st['regular']}곳" if st["regular"] else ""]
            answer = (
                f"{label}에서 아이랑 갈 만한 곳은 지금 {n}곳이에요. "
                + ", ".join(b for b in bits if b) + "이고, "
                f"그중 실내 {st['indoor']}곳·입장 무료 {st['free']}곳이에요."
                + (f" 대표로 {sample} 같은 곳이 있어요." if sample else "")
                + f" 전체 목록은 {url} 에서 볼 수 있어요."
            )
        faqs.append((f"{label}에서 아이랑 갈 만한 곳은 어디인가요?", answer))
    else:
        where = plain(guide.get("region_name"))
        phrase = plain(guide.get("theme_phrase")) or label
        if kind == "combo" and where:
            head = f"{label}, 아이랑 가기 좋은 곳은 어디인가요?"
            answer = (
                f"{where}에서 {phrase} {n}곳을 골랐어요. "
                f"실내 {st['indoor']}곳·입장 무료 {st['free']}곳이고, 진행 중 {st['live']}곳·개막 예정 {st['soon']}곳이에요."
                + (f" 대표로 {sample} 같은 곳이 있어요." if sample else "")
                + f" 목록은 {url} 에 있어요."
            )
        else:
            head = f"{label}, 아이랑 가기 좋은 곳은 어디인가요?"
            answer = (
                f"{label} 기준으로 모은 곳은 {n}곳이에요. 실내 {st['indoor']}곳·입장 무료 {st['free']}곳이고, "
                f"진행 중 {st['live']}곳·개막 예정 {st['soon']}곳이에요."
                + (f" 대표로 {sample} 같은 곳이 있어요." if sample else "")
                + f" 목록은 {url} 에 있어요."
            )
        faqs.append((head, answer))

    # 조건 질문: 무료가 많으면 무료, 아니면 실내. 이미 전부 그 조건이면 묻지 않는다.
    if 3 <= st["free"] < n and st["free"] >= st["indoor"]:
        free_items = sort_items([i for i in items if is_free(i)], "mixed")
        head = (f"{label}에서 아이랑 무료로 갈 수 있는 곳이 있나요?" if kind == "region"
                else f"{label}, 입장이 무료인 곳도 있나요?")
        faqs.append((
            head,
            f"네, 입장 자체가 무료인 곳이 {st['free']}곳이에요. "
            + (f"{short_titles(free_items, 3)} 같은 곳은 따로 입장료를 내지 않아요. " if free_items else "")
            + f"주차비·체험비는 따로 들 수 있어 장소 카드의 요금 표시를 함께 봐 주세요. 무료 가이드 {SITE}guide/free/ 도 참고하세요.",
        ))
    elif 3 <= st["indoor"] < n:
        indoor_items = sort_items([i for i in items if is_indoor(i)], "mixed")
        head = (f"{label} 비 오는 날 아이랑 갈 실내 나들이는 어디가 좋나요?" if kind == "region"
                else f"{label}, 비 오는 날·한파에 갈 실내도 있나요?")
        faqs.append((
            head,
            f"{label} 기준으로 모은 곳 중 실내에서 볼 수 있는 곳은 {st['indoor']}곳이에요. "
            + (f"{short_titles(indoor_items, 3)} 같은 곳은 날씨와 상관없이 다녀올 수 있어요. " if indoor_items else "")
            + f"밖에서 도는 곳이 {st['outdoor']}곳이라 비·한파 예보가 있으면 실내 위주로 잡는 편이 편해요.",
        ))

    # 실무 질문(요금·주차·수유실·휴관일) — 모든 가이드 공통.
    faqs.append((
        f"{label} — 요금·주차·수유실·휴관일도 같이 볼 수 있나요?",
        "네. 장소 카드와 상세 화면에 요금(유아 무료 여부), 주차, 한 줄 팁, 최종 확인일과 공식 안내 링크를 함께 표시해요. "
        "앱의 편의시설 필터로 수유실·기저귀교환대·유모차 대여가 되는 곳만 골라 볼 수도 있어요. "
        f"요금·운영시간·휴관일은 바뀔 수 있으니 출발 전에 공식 안내를 확인하세요. 기준일은 {today}예요.",
    ))
    return faqs[:3]


def render_faq_html(faqs: list[tuple[str, str]]) -> str:
    """가이드 본문 하단 Q&A(순수 HTML — JS 없이도 검색·AI가 읽는다)."""
    if not faqs:
        return ""
    rows = "\n".join(
        '    <div class="qa-item">\n'
        f'      <p class="qa-q">Q. {html.escape(q)}</p>\n'
        f'      <p class="qa-a">A. {html.escape(a)}</p>\n'
        "    </div>"
        for q, a in faqs
    )
    return f'  <h2>자주 묻는 질문</h2>\n  <div class="qa">\n{rows}\n  </div>\n'


def faq_json_ld(faqs: list[tuple[str, str]], url: str) -> dict:
    """FAQPage 구조화 데이터. 본문 Q&A와 같은 문장을 넣는다."""
    return {
        "@type": "FAQPage",
        "@id": url + "#faq",
        "mainEntity": [
            {
                "@type": "Question",
                "name": q,
                "acceptedAnswer": {"@type": "Answer", "text": a},
            }
            for q, a in faqs
        ],
    }


def render_guide(guide: dict, details: dict, benefits: list[dict], all_guides: list[dict],
                 today: str) -> str:
    slug = guide["slug"]
    url = SITE + "guide/" + slug + "/"
    title, desc = guide_meta(guide)
    items = guide["items"]
    st = guide["stats"]
    # v86: 가이드 기본 유입 표시 — 블로그·SNS 에서 utm_source 를 달고 들어오면 guide.js 가 이 값을 바꿔 끼운다.
    guide_utm = "guide_" + slug
    sections_html, card_count = guide_sections(items, details, guide["mode"], utm=guide_utm)

    # v71 — AI 검색(GEO)용 Q&A. 본문 하단 문단과 FAQPage 구조화 데이터가 같은 문장을 쓴다.
    faqs = guide_faq(guide, today)
    faq_html = render_faq_html(faqs)

    # 대표 사진(v69): 공식 심볼 + 따뜻한 크림 톤 가로 카드(og-wide, 1200×630)로 통일한다.
    # v68까지는 '첫 번째 장소 사진'을 썼는데, 마감 순서가 매일 바뀌어 카드 얼굴이 매일 달라졌고
    # (크리스마스 가이드는 남의 마켓 세로 포스터) 가이드 61쪽 모두 크기 태그가 없어 작은 썸네일로 떨어졌다.
    # 장소 페이지(p/<id>/)는 그 장소 사진이 맞으므로 그대로 둔다.
    hero = DEFAULT_OG

    if guide.get("benefit_count"):
        stat_texts = [
            f"혜택 {guide['benefit_count']}건",
            f"혜택 지역 나들이 {st['n']}곳",
            f"실내 {st['indoor']}" if st["indoor"] else "",
            f"무료 {st['free']}" if st["free"] else "",
        ]
    else:
        stat_texts = [
            f"전체 {st['n']}곳",
            f"진행 중 {st['live']}" if st["live"] else "",
            f"개막 예정 {st['soon']}" if st["soon"] else "",
            f"상시 {st['regular']}" if st["regular"] else "",
            f"실내 {st['indoor']}" if st["indoor"] else "",
            f"무료 {st['free']}" if st["free"] else "",
        ]
    stats_html = "".join(f"<li>{html.escape(text)}</li>" for text in stat_texts if text)

    # 혜택 가이드: 지원금 카드 + 혜택 지역 장소.
    benefit_html = ""
    if slug == "benefits":
        benefit_html = render_benefits(benefits, items, details, utm=guide_utm)
        sections_html = ""

    # 가까운 지역 보충(목록이 적은 지역).
    extra_html = ""
    if guide.get("extra"):
        rows = guide_cards(guide["extra"][:6], details, utm=guide_utm)
        extra_html = (
            f'  <h2>{html.escape(guide["extra_note"])}에서 함께 볼 만한 곳 <span class="count">'
            f'{len(guide["extra"][:6])}곳</span></h2>\n'
            '  <ul class="cards">\n' + rows + "  </ul>\n"
        )

    # 지역 가이드 상단: 테마 바로가기 / 테마 가이드 상단: 지역 바로가기.
    chips = []
    if guide["type"] == "region":
        for theme_slug, text in [
            ("indoor", "실내만 보기"), ("free", "무료만 보기"),
            ("zoo", "동물원·수족관"), ("science", "과학관·박물관"),
            ("baby", "0~2세"), ("weekend", "이번 주말"),
        ]:
            chips.append((f"../{theme_slug}/", text))
    elif guide["type"] == "combo":
        if guide.get("chip_links"):
            chips += [(f"../{slug}/", text) for slug, text in guide["chip_links"]]
        else:
            chips.append((f"../{guide['region_slug']}/", f"{guide['region_name']} 전체"))
        chips.append(("../indoor/", "실내만 보기"))
        chips.append(("../free/", "무료만 보기"))
        chips.append(("../zoo/", "동물원·수족관"))
        chips.append(("../weekend/", "이번 주말"))
    else:
        for region_slug, region_name in [("seoul", "서울"), ("gyeonggi", "경기"), ("busan", "부산"), ("jeju", "제주")]:
            chips.append((f"../{region_slug}/", region_name))
        chips.append(("../all/", "전국 전체"))
        chips.append(("../indoor/", "실내"))

    chip_html = "".join(
        f'<li><a href="{html.escape(href)}">{html.escape(text)}</a></li>' for href, text in chips
    )

    # 다른 가이드(내부 링크 그물망): 지역 17 + 테마/조합.
    region_links = "".join(
        guide_nav_item(f'../{g["slug"]}/', g["label"], g["nav_sub"])
        for g in all_guides if g["group"] == "지역" and g["slug"] != slug
    )
    theme_links = "".join(
        guide_nav_item(f'../{g["slug"]}/', g["label"], g["nav_sub"])
        for g in all_guides if g["group"] != "지역" and g["slug"] != slug
    )

    item_list = {
        "@type": "ItemList",
        "numberOfItems": card_count or len(items),
        "itemListOrder": "https://schema.org/ItemListOrderDescending",
        "itemListElement": [
            {
                "@type": "ListItem",
                "position": index + 1,
                "name": plain(it.get("title")),
                "url": SITE + "p/" + plain(it.get("id")) + "/",
            }
            for index, it in enumerate(items)
        ],
    }
    ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "CollectionPage",
                "name": guide["h1"],
                "description": desc,
                "url": url,
                "inLanguage": "ko-KR",
                "isPartOf": {"@type": "WebSite", "name": BRAND, "url": SITE},
                "mainEntity": item_list,
            },
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": BRAND, "item": SITE},
                    {"@type": "ListItem", "position": 2, "name": "전국 가이드", "item": SITE + "guide/"},
                    {"@type": "ListItem", "position": 3, "name": guide["label"], "item": url},
                ],
            },
            faq_json_ld(faqs, url),
        ],
    }

    note = guide.get("note") or ""
    checked = f"목록은 {today} 기준 확인한 정보예요. 방문 전에 공식 안내에서 운영 시간·휴관일을 확인하세요."

    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}" />
<link rel="canonical" href="{url}" />
<meta name="robots" content="index,follow,max-image-preview:large" />
<meta name="theme-color" content="#1F6B4B" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="{BRAND}" />
<meta property="og:title" content="{html.escape(title)}" />
<meta property="og:description" content="{html.escape(desc)}" />
<meta property="og:image" content="{html.escape(hero)}" />
<meta property="og:image:type" content="image/png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="{html.escape(BRAND + ' — ' + guide['label'] + ' 가이드')}" />
<meta property="og:url" content="{url}" />
<meta property="og:locale" content="ko_KR" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="{html.escape(hero)}" />
<link rel="icon" href="{SITE}icons/icon.svg?v={VER}" type="image/svg+xml" />
<link rel="icon" href="{SITE}icons/favicon-32.png?v={VER}" sizes="32x32" type="image/png" />
<link rel="apple-touch-icon" sizes="180x180" href="{SITE}icons/apple-touch-icon.png?v={VER}" />
<script type="application/ld+json">
{json.dumps(ld, ensure_ascii=False, indent=1)}
</script>
<style>{GUIDE_CSS}</style>
</head>
<body>
{guide_topbar("../../", "../", "전국 가이드", f"../../icons/icon-192.png?v={VER}")}
<div class="wrap">
  <p class="crumb"><a href="../../">홈</a> · <a href="../">전국 지역·테마 가이드</a> · {html.escape(guide['label'])}</p>
  <h1>{html.escape(guide['h1'])}</h1>
  <p class="lead">{html.escape(guide_lead(guide))}</p>
  <ul class="stats">{stats_html}</ul>
  <div class="cta-row">
    <a class="cta" href="../../?utm_source={guide_utm}&amp;utm_medium=guide">아이랑폴짝 앱 열기 — 지도·거리순·한 곳 뽑기</a>
    <a class="cta ghost" href="../">다른 지역·테마 보기</a>
  </div>
  <ul class="chip-row">{chip_html}</ul>
{sections_html}{benefit_html}{extra_html}
{faq_html}  <h2>다른 지역 가이드</h2>
  <ul class="nav-grid">{region_links}</ul>
  <h2>테마·권역별 가이드</h2>
  <ul class="nav-grid">{theme_links}</ul>
  <p class="note">{html.escape(note)} {html.escape(checked)} <a href="../../?utm_source={guide_utm}&amp;utm_medium=guide">앱에서 지도로 보기</a></p>
  <div class="cta-row cta-bottom">
    <a class="cta" href="../../?utm_source={guide_utm}&amp;utm_medium=guide">가까운 곳부터 지도로 보기</a>
  </div>
  <p class="credit">사진: 한국관광공사 TourAPI·포토코리아, 각 기관·지자체 공식 안내 · 일부 장소는 Wikimedia Commons(CC0·CC BY·CC BY-SA, 저작자 표기) · 일부 장소는 Pexels 참고 사진(Pexels License, 실제 장소 사진 아님) · 일부 장소는 AI로 만든 한국형 참고 이미지(실제 장소와 다를 수 있음) · 상세 갤러리에는 아이랑폴짝이 직접 만든 운영 정보 요약 포스터(지역·종목·기간 안내)를 함께 표시</p>
</div>
<footer>
  <nav aria-label="법적 안내"><a href="../../privacy/index.html">개인정보처리방침</a> · <a href="../../terms/index.html">이용약관</a> · <a href="../../terms/index.html#sources">출처·면책</a> · <a href="../../terms/index.html#report">신고·게시중단</a></nav>
  <p>{BRAND} — 전국 아이 축제·특별전과 상시 나들이, 주차 꿀팁과 반값·혜택까지</p>
</footer>
<script src="../../assets/guide.js?v={VER}" defer></script>
<!-- v79: 검색으로 가이드에 바로 들어온 방문도 익명 통계(page_views)에 남긴다 -->
<script src="../../assets/track.js?v={VER}" defer></script>
</body>
</html>
"""


def render_benefits(benefits: list[dict], items: list[dict], details: dict, utm: str = "") -> str:
    if not benefits:
        return ""
    order = {"open": 0, "closing": 1, "closed": 2}
    rows = []
    for ben in sorted(benefits, key=lambda b: (order.get(b.get("status"), 3), plain(b.get("title")))):
        title = plain(ben.get("title"))
        summary = clamp(plain(ben.get("summary")), 120)
        badge = plain(ben.get("badge"))
        region = plain(ben.get("region"))
        limit = clamp(plain(ben.get("amount_limit")), 70)
        period = plain(ben.get("apply_period"))
        link = https_url(ben.get("official_url")) or SITE
        rows.append(
            '      <li class="card" style="grid-template-columns:minmax(0,1fr)">\n'
            '        <div class="body">\n'
            f'          <a class="name" href="{html.escape(link)}" target="_blank" rel="noopener">{html.escape(title)}</a>\n'
            f'          <p class="meta">{html.escape(region)}{" · " + html.escape(period) if period else ""}</p>\n'
            f'          <p class="tip">{html.escape(summary)}</p>\n'
            f'          <p class="meta">{html.escape(limit)}</p>\n'
            + (f'          <p class="badges"><span class="badge">{html.escape(badge)}</span></p>\n' if badge else "")
            + "        </div>\n      </li>\n"
        )
    keywords = benefit_keywords(benefits)
    places = [i for i in items if any(k in plain(i.get("regionLabel")) for k in keywords)]
    place_html = ""
    if places:
        place_html = (
            f'  <h2>혜택 지역에서 아이랑 갈 만한 곳 <span class="count">{len(places)}곳</span></h2>\n'
            '  <ul class="cards">\n' + guide_cards(places[:40], details, utm=utm) + "  </ul>\n"
        )
    return (
        f'  <h2>신청할 수 있는 혜택 <span class="count">{len(benefits)}건</span></h2>\n'
        '  <ul class="cards">\n' + "".join(rows) + "  </ul>\n" + place_html
    )


def render_hub(guides: list[dict], today: str, total_places: int) -> str:
    regions = [g for g in guides if g["group"] == "지역"]
    themes = [g for g in guides if g["group"] == "테마"]
    combos = [g for g in guides if g["group"] == "권역+테마"]

    def grid(group):
        return "".join(guide_nav_item(f'{g["slug"]}/', g["label"], g["nav_sub"]) for g in group)

    def section(anchor: str, icon: str, title: str, group: list[dict]) -> str:
        return (
            f'  <section class="gsec" aria-labelledby="{anchor}">\n'
            f'    <div class="gsec-head"><span class="gsec-ic" aria-hidden="true">{GUIDE_ICONS[icon]}</span>'
            f'<h2 id="{anchor}">{html.escape(title)}</h2><span class="count">{len(group)}개</span></div>\n'
            f'    <ul class="nav-grid">{grid(group)}</ul>\n'
            f'  </section>\n'
        )

    title = f"전국 아이랑 가이드 — 지역·테마별 나들이 {len(guides)}개"
    desc = (
        f"전국 아이랑 갈 만한 곳 {total_places}곳을 지역별 17개, 테마별 {len(themes)}개, "
        f"권역+테마 {len(combos)}개 가이드로 나눠 정리했어요. 비 오는 날 실내, 무료 나들이, 동물원·수족관까지."
    )
    desc = clamp(desc, 150)
    ld = {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "name": title,
        "description": desc,
        "url": SITE + "guide/",
        "inLanguage": "ko-KR",
        "mainEntity": {
            "@type": "ItemList",
            "numberOfItems": len(guides),
            "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "name": g["label"],
                 "url": SITE + "guide/" + g["slug"] + "/"}
                for i, g in enumerate(guides)
            ],
        },
    }
    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>{html.escape(title)} | {BRAND}</title>
<meta name="description" content="{html.escape(desc)}" />
<link rel="canonical" href="{SITE}guide/" />
<meta name="robots" content="index,follow,max-image-preview:large" />
<meta name="theme-color" content="#1F6B4B" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="{BRAND}" />
<meta property="og:title" content="{html.escape(title)} | {BRAND}" />
<meta property="og:description" content="{html.escape(desc)}" />
<meta property="og:image" content="{DEFAULT_OG}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:url" content="{SITE}guide/" />
<meta property="og:locale" content="ko_KR" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="{DEFAULT_OG}" />
<link rel="icon" href="{SITE}icons/icon.svg?v={VER}" type="image/svg+xml" />
<link rel="icon" href="{SITE}icons/favicon-32.png?v={VER}" sizes="32x32" type="image/png" />
<link rel="apple-touch-icon" sizes="180x180" href="{SITE}icons/apple-touch-icon.png?v={VER}" />
<script type="application/ld+json">
{json.dumps(ld, ensure_ascii=False, indent=1)}
</script>
<style>{GUIDE_CSS}</style>
</head>
<body>
{guide_topbar("../", "../?utm_source=guide_hub&utm_medium=guide", "앱 열기", f"../icons/icon-192.png?v={VER}")}
<div class="wrap">
  <p class="crumb"><a href="../">홈</a> · 전국 지역·테마 가이드</p>
  <h1>전국 아이랑 가이드 — 지역별·테마별로 찾기</h1>
  <p class="lead">아이랑 갈 만한 곳 {total_places}곳을 지역과 테마로 나눠 정리했어요. 비 오는 날 실내, 무료 나들이, 동물원·수족관, 0~2세처럼 조건이 분명할 때 여기서 먼저 찾으면 빨라요.</p>
  <a class="hero-cta" href="../?utm_source=guide_hub&amp;utm_medium=guide">
    <span class="hero-cta-ic" aria-hidden="true">{GUIDE_ICONS["map"]}</span>
    <span class="hero-cta-tx"><b>아이랑폴짝 앱에서 지도로 찾기</b><span>가까운 곳부터 · 지도 · 한 곳 뽑기</span></span>
    <span class="hero-cta-go" aria-hidden="true">{GUIDE_ICONS["chev"]}</span>
  </a>
{section("hub-region", "pin", "지역별 가이드", regions)}{section("hub-theme", "compass", "테마별 가이드", themes)}{section("hub-combo", "layers", "권역 + 테마", combos)}  <p class="note">목록은 {today} 기준 확인한 정보예요. 방문 전에 공식 안내에서 운영 시간·휴관일을 확인하세요.</p>
</div>
<footer>
  <nav aria-label="법적 안내"><a href="../privacy/index.html">개인정보처리방침</a> · <a href="../terms/index.html">이용약관</a> · <a href="../terms/index.html#sources">출처·면책</a> · <a href="../terms/index.html#report">신고·게시중단</a></nav>
  <p>{BRAND} — 전국 아이 축제·특별전과 상시 나들이 {total_places}곳, 주차 꿀팁과 반값·혜택까지</p>
</footer>
<script src="../assets/guide.js?v={VER}" defer></script>
<!-- v79: 검색으로 가이드 허브에 바로 들어온 방문도 익명 통계(page_views)에 남긴다 -->
<script src="../assets/track.js?v={VER}" defer></script>
</body>
</html>
"""


def benefit_keywords(benefits: list[dict]) -> list[str]:
    # '서울'처럼 시·도 전체를 가리키는 키워드는 뺀다. 그러면 서울 장소 38곳이
    # 통째로 딸려 와서 반값 가이드가 서울 가이드와 겹친다.
    province = {name for _slug, name, _near in REGIONS}
    words = []
    for ben in benefits:
        for word in ben.get("region_keywords") or []:
            word = plain(word)
            if word in province:
                continue
            words.append(word)
    return [w for w in dict.fromkeys(words) if len(w) >= 2]


def build_all_guides(items: list[dict], details: dict, benefits: list[dict]) -> list[dict]:
    guides = []
    for slug, name, neighbors in REGIONS:
        guides.append(build_region_guide(slug, name, neighbors, items, details))
    for theme in THEMES:
        guides.append(build_theme_guide(theme, items))
    for slug, region_name, region_slug, theme_label, theme_phrase, match in COMBOS:
        guides.append(build_combo_guide(slug, region_name, region_slug, theme_label, theme_phrase,
                                        match, items))
    for zone in ZONES:
        guides.append(build_zone_guide(zone, items))

    # 반값·지원금 가이드는 '혜택 목록 + 그 지역의 나들이'로 구성한다.
    words = benefit_keywords(benefits)
    benefit_places = [i for i in items if any(w in plain(i.get("regionLabel")) for w in words)]
    for g in guides:
        if g["slug"] == "benefits":
            g["items"] = benefit_places
            g["stats"] = guide_stats(benefit_places)
            g["benefit_count"] = len(benefits)
            g["nav_sub"] = f"{len(benefits)}건"

    # 빈 가이드는 만들지 않는다(검색에 도움 안 되는 빈 페이지).
    guides = [g for g in guides if g["stats"]["n"] > 0]
    return guides


# ────────────────────────── 사이트맵 ──────────────────────────

def replace_between(text: str, start: str, end: str, body: str) -> str:
    """마커 사이를 통째로 교체한다(마커가 없으면 그대로 돌려준다)."""
    a = text.find(start)
    b = text.find(end)
    if a < 0 or b < 0 or b < a:
        return text
    return text[: a + len(start)] + "\n" + body.rstrip() + "\n" + text[b:]


def korean_date(iso: str) -> str:
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", iso or "")
    if not m:
        return iso
    return f"{int(m.group(1))}년 {int(m.group(2))}월 {int(m.group(3))}일"


HOME_INTRO_LINKS = [
    ("weekend", "이번 주말 아이랑"),
    ("indoor", "비 오는 날 실내"),
    ("baby", "0~2세 아기랑"),
    ("free", "무료 나들이"),
    ("sled", "수도권 눈썰매장"),
    ("christmas", "크리스마스"),
    ("upcoming", "이번 주 개막"),
    ("all", "전국 전체"),
]


def update_home(items: list[dict], guides: list[dict], top: list[dict], today: str,
                benefits: list[dict] | None = None) -> str:
    """홈(index.html)의 정적 SEO 부분을 지금 데이터로 다시 맞춘다.

    - 메타 설명·h1의 장소 수
    - 눈에 보이는 소개·가이드 링크 블록(SEO:HOME_INTRO)
    - JS 없이 읽히는 대표 20곳 목록(SEO:NOSCRIPT_LIST)
    숨김 텍스트가 아니라 실제 화면에 그려지는 내용이다.
    """
    path = os.path.join(APP, "index.html")
    with open(path, encoding="utf-8") as handle:
        page = handle.read()
    original = page

    n = len(items)
    tour = sum(1 for i in items if plain(i.get("id")).startswith("tourapi-"))
    manual = [i for i in items if not plain(i.get("id")).startswith("tourapi-")]
    fest = sum(1 for i in manual if plain(i.get("kind")) == "festival")
    reg = sum(1 for i in manual if plain(i.get("kind")) == "regular")

    # v124: 공개 제목(h1)·소개·og:image:alt에서는 매일 바뀌는 장소 수를 뺀다(박님 12-26 원칙).
    #   제목·소개 문구는 고정하고, 실제 수치는 JSON-LD·llms.txt·가이드 통계에만 둔다.
    page = re.sub(
        r'(<h1 class="section-title" id="sectionTitle">)(.*?)(</h1>)',
        lambda m: m.group(1) + "전국 아이랑 갈 만한 곳 — 이번 주 문 연 축제·상시 나들이" + m.group(3),
        page, count=1, flags=re.S,
    )
    page = re.sub(r'(<meta property="og:image:alt" content=")[^"]*(")',
                  lambda m: m.group(1) + "아이랑폴짝 — 이번 주말 아이랑 어디 가지? 전국 아이 나들이 지도" + m.group(2),
                  page, count=1)

    links = "\n".join(
        f'        <a href="guide/{slug}/index.html">{html.escape(label)}</a>'
        for slug, label in HOME_INTRO_LINKS
    )
    intro = (
        '      <h2 class="home-intro-title" id="homeIntroTitle">아이랑폴짝은 이런 곳이에요</h2>\n'
        '      <p class="home-intro-text">전국 아이랑 갈 만한 축제·특별전과 상시 나들이를 한 화면에 모았어요. '
        '비 오는 날 실내, 0~2세 아기, 무료 나들이, 이번 주말처럼 상황으로 골라 볼 수 있고, '
        '주차 팁·유아 요금·최종 확인일까지 같이 보여 줍니다.</p>\n'
        '      <nav class="home-intro-links" aria-label="주요 가이드">\n'
        f'{links}\n'
        '      </nav>\n'
        f'      <p class="home-intro-meta">{korean_date(today)} 기준 · 로그인 없이 무료 · '
        '위치정보는 서버로 보내지 않습니다</p>'
    )
    page = replace_between(page, "<!-- SEO:HOME_INTRO start -->", "<!-- SEO:HOME_INTRO end -->", intro)

    rows = "\n".join(
        f'        <li><a href="p/{html.escape(plain(x.get("id")))}/index.html">{html.escape(plain(x.get("title")))}</a>'
        f'<span> · {html.escape(plain(x.get("region")))}</span></li>'
        for x in top[:20]
    )
    page = replace_between(page, "<!-- SEO:NOSCRIPT_LIST start -->", "<!-- SEO:NOSCRIPT_LIST end -->", rows)

    # v71 — 첫 화면 구조화 데이터(WebSite + WebApplication + FAQPage).
    # 가이드 페이지에는 있었지만 정작 첫 화면에는 없어서, AI 검색이 "무료 웹앱"인지
    # "자주 묻는 질문"이 무엇인지 표식으로 읽을 수 없었다. 순수 JSON-LD라 CSP·스크립트 동작과 무관하다.
    faqs = home_faq(items, today)
    home_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "WebSite",
                "@id": SITE + "#website",
                "name": BRAND,
                "alternateName": ["아이랑폴짝", "아이랑 폴짝"],
                "url": SITE,
                "description": f"전국 아이 축제·특별전과 상시 나들이 {n}곳, 수유실·기저귀교환대·주차·휴관일, 반값여행 혜택까지 한 화면에 모은 아이 나들이 웹앱",
                "inLanguage": "ko-KR",
                "publisher": {
                    "@type": "Organization",
                    "name": BRAND,
                    "url": SITE,
                    "email": "onepick_note0@naver.com",
                },
            },
            {
                "@type": "WebApplication",
                "@id": SITE + "#webapp",
                "name": "아이랑폴짝 - 전국 아이 나들이·축제·수유실 지도",
                "url": SITE,
                "applicationCategory": "TravelApplication",
                "applicationSubCategory": "가족·아이 나들이",
                "operatingSystem": "Web (iOS·Android 브라우저)",
                "browserRequirements": "최신 브라우저(JavaScript 필요)",
                "isAccessibleForFree": True,
                "inLanguage": "ko-KR",
                "description": (
                    f"전국 아이 축제·특별전과 상시 나들이 {n}곳, 지자체 반값여행·관광주민증 혜택 {len(benefits)}건. "
                    "요금·주차·유아 조건·휴관일·최종 확인일과 지도·거리순·한 곳 뽑기를 무료로 제공하며, 로그인과 앱 설치가 필요 없다."
                ),
                "featureList": [
                    "전국 아이 축제·특별전·상시 나들이 목록",
                    "실내·무료·0~2세·이번 주말 조건별 가이드",
                    "수유실·기저귀교환대·유모차 대여·주차 정보",
                    "오늘 휴관일·개막 예정 표시와 최종 확인일",
                    "지도·거리순·한 곳 뽑기",
                    "반값여행·관광주민증·가족 할인 혜택 정리",
                ],
                "offers": {"@type": "Offer", "price": "0", "priceCurrency": "KRW"},
                "dateModified": today,
                "publisher": {"@id": SITE + "#website"},
            },
            faq_json_ld(faqs, SITE),
        ],
    }
    home_ld_html = (
        '<script type="application/ld+json">\n'
        + json.dumps(home_ld, ensure_ascii=False, indent=1)
        + "\n</script>"
    )
    page = replace_between(page, "<!-- SEO:HOME_JSONLD start -->", "<!-- SEO:HOME_JSONLD end -->", home_ld_html)

    if page != original:
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(page)
    return f"홈 정적 SEO 블록 갱신({n}곳 · 축제 {fest} · 상시 {reg} · TourAPI {tour} · noscript {len(top[:20])}곳 · FAQ {len(faqs)}개)"


def refresh_csp() -> str:
    """index.html의 CSP meta를 지금 인라인 스크립트들의 sha256 해시로 다시 쓴다(v73 · A11).

    매일 데이터가 바뀌면 본문 인라인 스크립트도 바뀌므로 build_seo.py를 돌릴 때마다 자동으로 맞춘다.
    (tests/verify.py가 해시가 실제 스크립트와 같은지 검사한다.)
    """
    path = os.path.join(APP, "index.html")
    with open(path, encoding="utf-8") as handle:
        page = handle.read()
    blocks = []
    for m in re.finditer(r"<script([^>]*)>(.*?)</script>", page, re.S):
        attrs = m.group(1)
        if re.search(r"\bsrc\s*=", attrs):
            continue
        if re.search(r"type\s*=\s*[\"']application/ld\+json[\"']", attrs):
            continue
        blocks.append(hashlib.sha256(m.group(2).encode("utf-8")).digest())
    hashes = " ".join("'sha256-" + base64.b64encode(d).decode("ascii") + "'" for d in blocks)
    content = (
        "default-src 'self'; "
        # v112: Cloudflare가 자동 주입하는 Web Analytics beacon.min.js 차단 해소(공식 안내: script-src static.cloudflareinsights.com · connect-src cloudflareinsights.com)
        f"script-src 'self' https://www.googletagmanager.com https://static.cloudflareinsights.com {hashes}; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: https:; "
        "font-src 'self'; "
        "connect-src 'self' https://gpxcvmvhkkdyeuxyfyxm.supabase.co https://*.google-analytics.com "
        "https://*.analytics.google.com https://www.googletagmanager.com https://*.googletagmanager.com "
        "https://cloudflareinsights.com; "
        "frame-src 'none'; worker-src 'self'; manifest-src 'self'; "
        "object-src 'none'; base-uri 'self'; form-action 'self'"
    )
    pattern = re.compile(r'<meta http-equiv="Content-Security-Policy" content="[^"]*"\s*/>')
    m = pattern.search(page)
    if not m:
        raise SystemExit("index.html에서 CSP meta를 찾지 못했어요")
    new_tag = f'<meta http-equiv="Content-Security-Policy" content="{content}" />'
    new_page = page[:m.start()] + new_tag + page[m.end():]
    if new_page != page:
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(new_page)
    return f"CSP 해시 갱신(인라인 스크립트 {len(blocks)}개)"


def render_sitemap(items: list[dict], guides: list[dict], today: str) -> str:
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        "  <url>",
        f"    <loc>{SITE}</loc>",
        f"    <lastmod>{today}</lastmod>",
        "    <changefreq>daily</changefreq>",
        "    <priority>1.0</priority>",
        "  </url>",
        "  <url>",
        f"    <loc>{SITE}guide/</loc>",
        f"    <lastmod>{today}</lastmod>",
        "    <changefreq>weekly</changefreq>",
        "    <priority>0.9</priority>",
        "  </url>",
        "  <url>",
        f"    <loc>{SITE}privacy/</loc>",
        f"    <lastmod>{today}</lastmod>",
        "    <changefreq>yearly</changefreq>",
        "    <priority>0.3</priority>",
        "  </url>",
        "  <url>",
        f"    <loc>{SITE}terms/</loc>",
        f"    <lastmod>{today}</lastmod>",
        "    <changefreq>yearly</changefreq>",
        "    <priority>0.3</priority>",
        "  </url>",
    ]
    for guide in guides:
        lines += [
            "  <url>",
            f"    <loc>{SITE}guide/{guide['slug']}/</loc>",
            f"    <lastmod>{today}</lastmod>",
            "    <changefreq>weekly</changefreq>",
            "    <priority>0.8</priority>",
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

# ────────────────────────── llms.txt · llms-full.txt (AI 검색용, v71) ──────────────────────────
#
# llms.txt는 AI가 사이트를 처음 만났을 때 읽는 1장짜리 안내판이고, llms-full.txt는 실제 목록·FAQ를
# 담은 긴 문서다. 둘 다 build_seo.py가 데이터에서 만들어 숫자(곳 수·기간)가 매일 맞는다.

LLMS_MAIN_GUIDES = [
    ("free", "무료 나들이", "입장 자체가 무료인 곳만 골랐어요(유아 면제는 제외)"),
    ("indoor", "실내 나들이", "비·한파에도 갈 수 있는 실내 위주"),
    ("nursing", "수유실·기저귀교환대", "수유실·기저귀교환대가 확인된 곳"),
    ("baby", "0~2세 아기", "0~2세와 가기 좋은 곳"),
    ("toddler", "3~5세 유아", "3~5세가 즐길 수 있는 체험·놀이"),
    ("sled", "눈썰매장", "2026~2027 겨울 눈썰매장 개장일·아이 나이 기준"),
    ("christmas", "크리스마스 축제·일루미네이션", "12월 크리스마스 마켓·빛축제"),
    ("weekend", "이번 주말", "이번 주말에 열려 있는 곳"),
    ("benefits", "반값여행·지자체 지원금", "관광주민증·가족 할인·반값여행 신청 조건"),
]

LLMS_FULL_THEMES = ["sled", "christmas", "indoor", "free", "nursing", "zoo", "science", "baby", "weekend"]


def _llms_bullets(items: list[dict], limit: int = 6) -> list[str]:
    """llms-full.txt에 넣을 장소 줄 — 제목·지역·기간·무료/실내/진행 표시."""
    rows = []
    for item in sort_items(items, "mixed")[:limit]:
        pid = plain(item.get("id"))
        flags = []
        if item.get("status") == "live":
            flags.append("진행 중")
        elif item.get("status") == "soon":
            flags.append("개막 예정")
        if is_free(item):
            flags.append("무료")
        if is_indoor(item):
            flags.append("실내")
        period = plain(item.get("period"))
        line = f"- [{plain(item.get('title'))}]({SITE}p/{pid}/) — {plain(item.get('regionLabel'))}"
        if period:
            line += f" · {period}"
        if flags:
            line += " · " + ", ".join(flags)
        rows.append(line)
    return rows


def render_llms_txt(items: list[dict], guides: list[dict], benefits: list[dict], today: str) -> str:
    by_slug = {g["slug"]: g for g in guides}
    n = len(items)
    fest = sum(1 for i in items if plain(i.get("kind")) == "festival")
    reg = n - fest
    live = sum(1 for i in items if i.get("status") == "live")
    soon = sum(1 for i in items if i.get("status") == "soon")
    free = sum(1 for i in items if is_free(i))
    indoor = sum(1 for i in items if is_indoor(i))
    fac = facility_counts()

    lines = [
        f"# {BRAND} — 전국 아이 나들이·축제·수유실 정보",
        "",
        "> 전국 아이 축제·특별전과 상시 나들이를 매일 오전 10시에 공식 출처로 다시 확인해 보여 주는 무료 웹앱입니다. "
        "수유실·기저귀교환대·유모차 대여·주차·휴관일과 지자체 반값여행·관광주민증 혜택까지 한 화면에 담았고, 로그인 없이 바로 볼 수 있습니다.",
        "",
        f"- 사이트: {SITE}",
        f"- 전체 데이터·FAQ 문서: {SITE}llms-full.txt",
        f"- 사이트맵: {SITE}sitemap.xml",
        "- 운영자·문의: onepick_note0@naver.com (개인 운영)",
        "- 언어: 한국어(ko-KR) · 요금: 무료 · 로그인 없이 바로 이용",
        f"- 정보 기준일: {today}",
        "",
        "## 운영 방식",
        "",
        f"- 매일 오전 10시에 지자체·주최 기관 공식 공지, 공식 홈페이지, 한국관광공사 TourAPI를 교차 확인해 개막·마감·휴관일·요금을 고칩니다.",
        "- 제휴 링크가 있는 항목에는 그 사실과 수수료를 받을 수 있음을 화면에 표시합니다. 확인되지 않은 정보는 넣지 않습니다. 잘못된 정보는 제보를 받아 그 자리에서 고칩니다.",
        f"- 지금 상태: 진행 중 {live}곳 · 개막 예정 {soon}곳 · 입장 무료 {free}곳 · 실내 {indoor}곳.",
        f"- 주요 {fac['count']}곳은 공식 안내에서 시설을 직접 확인했습니다({fac['checked']} 기준): 수유실 {fac['nursing']}곳 · 기저귀교환대 {fac['diaper']}곳 · 유모차 대여 {fac['stroller']}곳.",
        "",
        "## 주요 가이드",
        "",
    ]
    for slug, title, note in LLMS_MAIN_GUIDES:
        guide = by_slug.get(slug)
        if not guide:
            continue
        if slug == "benefits" and guide.get("benefit_count"):
            head = f"{title} {guide['benefit_count']}건"
        else:
            head = f"{title} {guide['stats']['n']}곳"
        if slug == "nursing":
            note = (
                f"공식 안내로 수유실을 확인한 {fac['nursing']}곳과 안내문에 수유실이 적힌 곳을 합친 {guide['stats']['n']}곳"
                f"(앱 🍼 수유실 필터와 같은 기준). 주요 {fac['count']}곳 공식 확인 시설은 수유실 {fac['nursing']}·기저귀교환대 {fac['diaper']}곳이에요"
            )
        lines.append(f"- [{head}]({SITE}guide/{slug}/): {note}")
    lines += [
        f"- [전국 전체 목록 {by_slug['all']['stats']['n'] if 'all' in by_slug else n}곳]({SITE}guide/all/): 지역·테마 가이드 전체",
        f"- [가이드 허브]({SITE}guide/): 지역 17개 + 테마·권역 가이드 모음",
        "",
        "## 지역 가이드",
        "",
    ]
    for guide in guides:
        if guide["type"] != "region":
            continue
        st = guide["stats"]
        extra = f" · 실내 {st['indoor']}곳 · 무료 {st['free']}곳" if st["n"] else ""
        lines.append(f"- [{guide['label']} 아이랑 가볼만한곳 {st['n']}곳]({SITE}guide/{guide['slug']}/){extra}")
    lines += [
        "",
        "## 제휴(수수료) 안내",
        "",
        "- 일부 장소 상세 화면의 ‘아이랑 자고 갈 곳’에 네이버 여행 커넥트 제휴 링크가 있을 수 있습니다. 이 링크를 통해 예약이 이뤄지면 서비스가 수수료를 제공받습니다.",
        "- 제휴 숙소 카드에는 가격·할인율·순위·별점을 표시하지 않으며, 제휴 여부와 수수료 고지는 섹션 제목 아래 한 줄로 밝힙니다.",
        "- 제휴 링크를 눌러 이동한 네이버에서는 네이버의 개인정보처리방침이 적용되며, 서비스는 예약 정보·결제 정보를 수집하지 않습니다.",
        "",
        "## 기준",
        "",
        "",
        "- 지역: 서울·경기·인천·강원·충북·충남·대전·세종·전북·전남·광주·경북·경남·대구·울산·부산·제주 17개 시·도",
        "- 나이: 0~2세(영아)·3~5세(유아)·6~7세·초등 순으로 아이가 실제로 즐길 수 있는 곳을 나눕니다. 장소 카드에 나이 조건과 유아 요금을 표시합니다.",
        "- 무료: 입장 자체가 0원인 곳만 셉니다(36개월 미만 무료 같은 유아 면제는 무료로 세지 않음). 주차비·체험비는 따로 표시합니다.",
        "- 실내: 비·한파에도 다녀올 수 있는 실내 시설.",
        "- 개막 예정: 아직 열리지 않았지만 개막일이 공지된 행사. 6개월 넘게 먼 것은 넣지 않습니다.",
        "- 편의시설: 주차·수유실·기저귀교환대·유모차 대여·아기의자·휴관일. 공식 안내에서 확인한 값과 미확인을 구분해 표시합니다.",
        "",
        "## 인용할 때",
        "",
        f"- 출처는 '아이랑폴짝({SITE})'과 확인일을 함께 적어 주세요.",
        "- 요금·운영시간·휴관일은 바뀔 수 있어, 방문 안내에는 공식 안내를 함께 확인하라는 문장을 붙이는 게 안전합니다.",
        f"- 더 자세한 목록과 자주 묻는 질문은 {SITE}llms-full.txt 에 있습니다.",
        "",
    ]
    return "\n".join(lines)


def render_llms_full(items: list[dict], guides: list[dict], benefits: list[dict], today: str) -> str:
    by_slug = {g["slug"]: g for g in guides}
    n = len(items)
    fac = facility_counts()
    lines = [
        f"# {BRAND} 전체 데이터 — 전국 아이 나들이·축제·수유실",
        "",
        f"> {today} 기준입니다. 사이트는 {SITE} , 1장짜리 요약은 {SITE}llms.txt 입니다. "
        "이 문서는 AI 검색이 장소·기준·자주 묻는 답을 그대로 인용할 수 있게 만든 텍스트판입니다.",
        "",
        "## 요약",
        "",
        f"- 전국 아이 축제·특별전과 상시 나들이 {n}곳 (진행 중 {sum(1 for i in items if i.get('status') == 'live')}곳 · 개막 예정 {sum(1 for i in items if i.get('status') == 'soon')}곳 · 상시 {sum(1 for i in items if i.get('status') not in ('live', 'soon'))}곳)",
        f"- 입장 무료 {sum(1 for i in items if is_free(i))}곳 · 실내 {sum(1 for i in items if is_indoor(i))}곳 · 지역 17개 시·도",
        f"- 지자체 반값여행·관광주민증·가족 할인 혜택 {len(benefits)}건",
        f"- 주요 {fac['count']}곳 공식 확인 시설: 수유실 {fac['nursing']}곳 · 기저귀교환대 {fac['diaper']}곳 · 유모차 대여 {fac['stroller']}곳 ({fac['checked']} 기준)",
        "- 매일 오전 10시 갱신 · 로그인 없이 무료",
        "",
        "## 지역별 대표 장소",
        "",
    ]
    for guide in guides:
        if guide["type"] != "region":
            continue
        st = guide["stats"]
        lines.append(f"### {guide['label']} ({st['n']}곳 · 실내 {st['indoor']} · 무료 {st['free']})")
        lines.append("")
        lines.extend(_llms_bullets(guide["items"], 6))
        lines.append(f"- 전체 목록: {SITE}guide/{guide['slug']}/")
        lines.append("")

    lines += ["## 테마별 대표 장소", ""]
    for slug in LLMS_FULL_THEMES:
        guide = by_slug.get(slug)
        if not guide:
            continue
        st = guide["stats"]
        lines.append(f"### {guide['label']} ({st['n']}곳)")
        lines.append("")
        lines.extend(_llms_bullets(guide["items"], 5))
        lines.append(f"- 전체 목록: {SITE}guide/{slug}/")
        lines.append("")

    lines += ["## 자주 묻는 질문", ""]
    for q, a in home_faq(items, today):
        lines.append(f"### Q. {q}")
        lines.append("")
        lines.append(f"A. {a}")
        lines.append("")

    lines += ["## 가이드 전체 목록", ""]
    for guide in guides:
        if guide.get("benefit_count"):
            count = f"{guide['benefit_count']}건"
        else:
            count = f"{guide['stats']['n']}곳"
        lines.append(f"- [{guide['label']} — {count}]({SITE}guide/{guide['slug']}/)")
    lines += [
        "",
        "## 출처·한계",
        "",
        "- 장소 정보는 지자체·주최 기관 공식 공지, 공식 홈페이지, 한국관광공사 TourAPI에서 확인한 내용입니다.",
        "- 사진 일부는 한국관광공사 TourAPI(공공누리 제1유형)에서 받았습니다. 일부 장소는 Wikimedia Commons의 CC0·CC BY·CC BY-SA 사진을 저작자·라이선스 표기와 함께 싣습니다. 공공누리 사진이 없는 민간 시설·축제는 Pexels License 일반 분위기 사진을 저작자와 함께 ‘참고 사진 — 실제 장소 사진 아님’으로 표시합니다. 실제 장소 사진을 구하지 못한 일부 장소는 AI로 만든 한국형 참고 이미지를 ‘참고 이미지 (AI 생성 · 실제 장소와 다를 수 있음)’으로 표시하고, 같은 장소의 상세 갤러리에는 지역·종목·운영 기간만 담은 운영 정보 요약 포스터(‘아이랑폴짝 제작 · 운영 정보 요약 포스터’)를 함께 싣습니다.",
        "- 요금·운영시간·휴관일·개장일은 주최 측 사정과 날씨로 바뀔 수 있습니다. 방문 전 공식 안내를 확인하세요.",
        f"- 문의·정정 요청: onepick_note0@naver.com (또는 앱의 '💬 기타 문의' 탭)",
        "",
    ]
    return "\n".join(lines)


# v112: 합쳐진 장소의 옛 주소(p/<옛ID>/) — 이미 색인된 검색 결과가 404가 되지 않게 새 장소 페이지로 안내한다.
RETIRED_PAGE_REDIRECTS = {
    "sejong-arbor": ("national-sejong-arboretum", "국립세종수목원"),
}


def render_redirect_page(old_id: str, new_id: str, label: str) -> str:
    target = SITE + "p/" + new_id + "/"
    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>{html.escape(label)} — 새 주소로 이동 | {BRAND}</title>
<link rel="canonical" href="{html.escape(target)}" />
<meta name="robots" content="noindex,follow" />
<meta http-equiv="refresh" content="0; url={html.escape(target)}" />
</head>
<body>
<p>이 장소 페이지는 <a href="{html.escape(target)}">{html.escape(label)}</a> 새 주소로 옮겼어요.</p>
<script>location.replace({json.dumps(target)});</script>
</body>
</html>
"""


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mirror", default="", help="사이트맵·가이드 사본을 둘 배포 저장소 경로")
    parser.add_argument("--today", default=datetime.date.today().isoformat(),
                        help="sitemap lastmod·가이드 기준일 (YYYY-MM-DD, 기본: 오늘)")
    args = parser.parse_args()

    items, details, benefits, _benefits_checked, top = load_items()
    if not items:
        print("장소 데이터를 읽지 못했어요.")
        return 1

    # 가이드를 먼저 만들어야 장소 페이지가 가이드 이름으로 내부링크를 걸 수 있다.
    guides = build_all_guides(items, details, benefits)
    guide_labels = {
        g["slug"]: (f'{g.get("region_name")} 아이랑 가볼만한곳' if g.get("type") == "region" else (g.get("label") or g.get("h1") or g["slug"]))
        for g in guides
    }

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
            handle.write(render_page(item, detail, items, guide_labels))
        written += 1

    for old_id, (new_id, label) in RETIRED_PAGE_REDIRECTS.items():
        if old_id in seen or new_id not in seen:
            continue
        folder = os.path.join(out_root, old_id)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "index.html"), "w", encoding="utf-8") as handle:
            handle.write(render_redirect_page(old_id, new_id, label))

    guide_root = os.path.join(APP, "guide")
    if os.path.isdir(guide_root):
        shutil.rmtree(guide_root)
    os.makedirs(guide_root, exist_ok=True)
    for guide in guides:
        folder = os.path.join(guide_root, guide["slug"])
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "index.html"), "w", encoding="utf-8") as handle:
            handle.write(render_guide(guide, details, benefits, guides, args.today))
    with open(os.path.join(guide_root, "index.html"), "w", encoding="utf-8") as handle:
        handle.write(render_hub(guides, args.today, len(items)))

    sitemap = render_sitemap(items, guides, args.today)
    with open(os.path.join(APP, "sitemap.xml"), "w", encoding="utf-8") as handle:
        handle.write(sitemap)

    # v71 — AI 검색용 문서. 데이터에서 만들어 곳 수·기간이 매일 맞는다.
    llms_txt = render_llms_txt(items, guides, benefits, args.today)
    with open(os.path.join(APP, "llms.txt"), "w", encoding="utf-8") as handle:
        handle.write(llms_txt)
    llms_full = render_llms_full(items, guides, benefits, args.today)
    with open(os.path.join(APP, "llms-full.txt"), "w", encoding="utf-8") as handle:
        handle.write(llms_full)

    print(update_home(items, guides, top, args.today, benefits))
    print(refresh_csp())

    if args.mirror:
        # 기준 폴더는 셋이다: 웹앱 폴더(스크립트 위치) · 실행한 자리 · 작업 공간의 repos/<이름>.
        # 어느 쪽에도 없으면 조용히 넘기지 않고 알린다 — 예전엔 경로 착오가 그냥 지나가
        # 배포 저장소만 옛 페이지로 남았다.
        name = os.path.basename(args.mirror.rstrip("/\\"))
        candidates = [
            os.path.abspath(os.path.join(APP, args.mirror)),
            os.path.abspath(os.path.join(os.getcwd(), args.mirror)),
            os.path.abspath(os.path.join(APP, "..", "..", "repos", name)),
        ]
        mirror = next((c for c in candidates if os.path.isdir(c)), "")
        if mirror:
            with open(os.path.join(mirror, "sitemap.xml"), "w", encoding="utf-8") as handle:
                handle.write(sitemap)
            for name, body in (("llms.txt", llms_txt), ("llms-full.txt", llms_full)):
                with open(os.path.join(mirror, name), "w", encoding="utf-8") as handle:
                    handle.write(body)
            for rel, src in (("guide", guide_root), ("p", out_root)):
                dest = os.path.join(mirror, rel)
                if os.path.isdir(dest):
                    shutil.rmtree(dest)
                shutil.copytree(src, dest)
            print(f"배포 저장소로 복사: {mirror} (guide/ · p/ · sitemap.xml · llms.txt · llms-full.txt)")
        else:
            print(f"⚠ --mirror 경로를 찾지 못해 복사하지 않았어요: {args.mirror}")
            print(f"  확인한 자리: {', '.join(candidates)}")

    print(
        f"장소 페이지 {written}개 · 가이드 {len(guides)}개(허브 1 포함 {len(guides) + 1}) · "
        f"sitemap URL {written + len(guides) + 4}개 → {out_root} / {guide_root}"
    )
    for guide in guides:
        print(f"  guide/{guide['slug']:<16} {guide['stats']['n']:>3}곳  {guide['h1']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
