"""mini-apps/kids-outing의 Python 데이터를 정적 번들로 내보낸다.

정적 호스팅(GitHub Pages·Vercel·Cloudflare Pages)에는 Flask 백엔드가 없으므로,
TourAPI 목록과 상세 스냅샷을 `data/tourapi.js` 한 파일로 미리 구워 둔다.
아이·가족 나들이와 무관한 행사(마라톤·뷰티 박람회·성인 공연 등)는 여기서 한 번 더
`tourapi_data.filter_festivals()`로 걸러 낸다(제목 키워드·관람 연령 제한 포함).
`<script src="data/tourapi.js">`로 읽으므로 fetch/CORS/file:// 문제가 없고,
서비스워커가 이 파일을 캐시하면 오프라인에서도 상세가 그대로 열린다.

사용:
    python3 tools/export_data.py            # data/tourapi.js 생성(기본)
    python3 tools/export_data.py --json     # data/tourapi.json도 함께 생성

원본은 언제나 `mini-apps/kids-outing/tourapi_data.py`,
`mini-apps/kids-outing/tourapi_details.py`다. 미니앱 데이터를 갱신한 뒤 이 스크립트를
다시 돌리면 웹앱 번들이 같은 내용으로 맞춰진다.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP_DIR = os.path.dirname(HERE)                      # webapp/kids-outing
REPO_ROOT = os.path.abspath(os.path.join(APP_DIR, "..", ".."))
MINI_DIR = os.path.join(REPO_ROOT, "mini-apps", "kids-outing")

DATA_DIR = os.path.join(APP_DIR, "data")
JS_PATH = os.path.join(DATA_DIR, "tourapi.js")
JSON_PATH = os.path.join(DATA_DIR, "tourapi.json")

HEADER = """/* 아이랑폴짝 — TourAPI 정적 데이터 번들
 * 자동 생성 파일입니다. 직접 고치지 말고 tools/export_data.py를 다시 돌려 주세요.
 * 원본: mini-apps/kids-outing/tourapi_data.py, tourapi_details.py
 * 담긴 것: 축제 목록({count}건) · 상세 스냅샷({details}건) · 최종 확인일({checked})
 */
"""


def load_source():
    """미니앱 모듈에서 목록·상세를 읽는다(파이썬 패키지 설치 불필요)."""
    if not os.path.isdir(MINI_DIR):
        raise SystemExit(f"미니앱 폴더를 찾을 수 없어요: {MINI_DIR}")
    sys.path.insert(0, MINI_DIR)
    import tourapi_data  # noqa: E402
    import tourapi_details  # noqa: E402

    rows = []
    for row in tourapi_data.TOURAPI_FESTIVALS:
        if not isinstance(row, dict) or not row.get("id"):
            continue
        rows.append(dict(row))

    details = {}
    for key, value in (tourapi_details.TOURAPI_DETAILS or {}).items():
        if isinstance(value, dict) and value:
            details[str(key)] = dict(value)

    items = tourapi_data.filter_festivals(rows, details)
    excluded = [
        (row.get("title") or "", tourapi_data.irrelevant_reason(row, details.get(_cid(row))))
        for row in rows
        if not tourapi_data.is_kid_friendly(row, details.get(_cid(row)))
    ]
    too_far = [
        (row.get("title") or "", tourapi_data.beyond_horizon_reason(row, details.get(_cid(row))))
        for row in rows
        if tourapi_data.is_kid_friendly(row, details.get(_cid(row)))
        and tourapi_data.beyond_horizon_reason(row, details.get(_cid(row)))
    ]
    kept_ids = {_cid(row) for row in items}
    details = {key: value for key, value in details.items() if key in kept_ids}

    # 공식 안내로 확인한 요금·관람시간 보강(tourapi_enrich.py). 원문은 feeRaw 등에 남는다.
    import tourapi_enrich  # noqa: E402  (MINI_DIR를 sys.path에 넣은 뒤)
    for detail in details.values():
        tourapi_enrich.apply_detail(detail)

    checked_at = str(getattr(tourapi_details, "CHECKED_AT", "") or "")
    return items, details, checked_at, excluded + too_far


def _cid(row):
    return str(row.get("id", "")).replace("tourapi-", "")


TONG_CREDIT = "한국관광공사 포토코리아 (공공누리 제1유형)"


def build_bundle():
    items, details, checked_at, excluded = load_source()
    # v112: TourAPI 사진은 한국관광공사 포토코리아(공공누리 제1유형) — 항목마다 출처·확인일을 남긴다.
    for row in items:
        det = details.get(_cid(row)) or {}
        img = str(det.get("image") or "")
        if "tong.visitkorea.or.kr" in img and not row.get("image_credit"):
            row["image_credit"] = TONG_CREDIT
        if checked_at and not row.get("checkedAt"):
            row["checkedAt"] = checked_at
    # v145: TourAPI detailImage2 실제 라이선스가 제3유형(Type3·변경금지)인 2건을 바르게 표시한다.
    #   (해운대 빛축제 2048902 · 광복로 겨울빛 트리축제 3576410 — 2027-01-02 cpyrhtDivCd 확인)
    TYPE3_OVERRIDE_IDS = {"2048902", "3576410"}
    TYPE3_CREDIT = "출처: ⓒ한국관광공사 · 공공데이터포털 (공공누리 제3유형 · 변경금지)"
    TYPE3_URL = "https://www.data.go.kr/data/15101578/openapi.do"
    for row in items:
        if _cid(row) in TYPE3_OVERRIDE_IDS:
            row["image_credit"] = TYPE3_CREDIT
            row["imageLicense"] = "type3"
            row["image_credit_url"] = TYPE3_URL
    missing = [
        str(row.get("id", "")).replace("tourapi-", "")
        for row in items
        if str(row.get("id", "")).replace("tourapi-", "") not in details
    ]
    bundle = {
        "checkedAt": checked_at,
        "source": "한국관광공사 TourAPI (KorService2 searchFestival2·detailCommon2·detailIntro2)",
        "count": len(items),
        "detailsCount": len(details),
        "items": items,
        "details": details,
    }
    return bundle, missing, excluded


def main(argv=None):
    parser = argparse.ArgumentParser(description="TourAPI 정적 번들 생성")
    parser.add_argument("--json", action="store_true", help="data/tourapi.json도 함께 만든다")
    args = parser.parse_args(argv)

    bundle, missing, excluded = build_bundle()
    if not bundle["items"]:
        raise SystemExit("TourAPI 목록이 비어 있어요. tourapi_data.py를 확인해 주세요.")

    os.makedirs(DATA_DIR, exist_ok=True)
    payload = json.dumps(bundle, ensure_ascii=False, separators=(",", ":"))
    header = HEADER.format(
        count=bundle["count"], details=bundle["detailsCount"], checked=bundle["checkedAt"] or "-"
    )
    with open(JS_PATH, "w", encoding="utf-8") as handle:
        handle.write(header)
        handle.write("window.KIDS_TOURAPI = ")
        handle.write(payload)
        handle.write(";\n")
    print(f"· {JS_PATH} ({os.path.getsize(JS_PATH):,} bytes)")

    if args.json:
        with open(JSON_PATH, "w", encoding="utf-8") as handle:
            json.dump(bundle, handle, ensure_ascii=False, indent=1)
        print(f"· {JSON_PATH} ({os.path.getsize(JSON_PATH):,} bytes)")

    print(f"  목록 {bundle['count']}건 · 상세 {bundle['detailsCount']}건 · 최종 확인일 {bundle['checkedAt']}")
    if excluded:
        print(f"  목록에서 제외 {len(excluded)}건:")
        for title, reason in excluded:
            print(f"    - {title} ({reason})")
    if missing:
        print(f"  상세가 없는 항목 {len(missing)}건: {', '.join(missing[:5])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
