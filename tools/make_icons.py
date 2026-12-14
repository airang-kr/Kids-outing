"""앱 아이콘·파비콘을 새 로고(icons/logo-1024.png)에서 만든다.

예전에는 코드로 초록 바탕 + 흰 별을 그렸는데, 2026-12-14 로고(빨간 풍선 든 아이)로
브랜드가 바뀌어 그림 원본을 기준으로 크기별 파일을 만든다.

- icons/logo-1024.png 가 기준 원본이다(저장소에 함께 둔다).
- 새 원본 PNG가 생기면 --source로 기준 원본을 다시 깔고, 이 스크립트를 돌리면 된다.

사용:
    python3 tools/make_icons.py                                  # 기준 원본으로 전부 다시 만들기
    python3 tools/make_icons.py --source ../어딘가/logo-1x1.png   # 기준 원본 교체 후 다시 만들기

만드는 파일
    icons/icon-512.png          매니페스트 'any' 512 (꽉 찬 사각 — 안드로이드가 알아서 깎는다)
    icons/icon-192.png          매니페스트 'any' 192
    icons/icon-maskable-512.png 'maskable' 512 (안전 영역 안에 들어오게 90%로 줄여 초록 여백)
    icons/apple-touch-icon.png  iOS 홈 화면 180 (알파 없이 불투명 — 투명하면 검게 나온다)
    icons/favicon-32.png        브라우저 탭 32 (작은 크기라 살짝 선명하게)
    icons/icon.svg              같은 그림을 담은 SVG (264쪽 정적 페이지가 이 파일만 가리킨다)
"""
from __future__ import annotations

import argparse
import base64
import io
import os

from PIL import Image, ImageEnhance, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
APP_DIR = os.path.dirname(HERE)
ICON_DIR = os.path.join(APP_DIR, "icons")
MASTER_PATH = os.path.join(ICON_DIR, "logo-1024.png")
MASTER_SIZE = 1024          # 기준 원본 크기
BACKGROUND = (27, 104, 72)  # 로고 초록 (#1b6848) — 마스커블 여백을 메우는 색


def load_master() -> Image.Image:
    if not os.path.isfile(MASTER_PATH):
        raise SystemExit(f"기준 원본이 없어요: {MASTER_PATH}\n  --source <로고 PNG> 로 먼저 만들어 주세요.")
    return Image.open(MASTER_PATH).convert("RGB")


def make_master(source_path: str) -> Image.Image:
    """큰 원본 PNG를 1024 정사각 기준 원본으로 줄여 icons/logo-1024.png에 둔다."""
    image = Image.open(source_path).convert("RGB")
    width, height = image.size
    if width != height:  # 정사각이 아니면 가운데를 정사각으로 잘라 낸다
        side = min(width, height)
        left = (width - side) // 2
        top = (height - side) // 2
        image = image.crop((left, top, left + side, top + side))
    master = image.resize((MASTER_SIZE, MASTER_SIZE), Image.LANCZOS)
    master.save(MASTER_PATH, "PNG", optimize=True)
    print(f"· icons/logo-1024.png ({os.path.getsize(MASTER_PATH):,} bytes) ← {source_path}")
    return master


def resize(image: Image.Image, size: int, *, sharp: bool = False) -> Image.Image:
    """LANCZOS로 줄인다. 작은 크기는 줄이면서 뭉개지므로 살짝만 선명하게 한다."""
    out = image.resize((size, size), Image.LANCZOS)
    if sharp:
        out = out.filter(ImageFilter.UnsharpMask(radius=0.6, percent=55, threshold=2))
        out = ImageEnhance.Color(out).enhance(1.08)
    return out


def maskable(master: Image.Image, size: int = 512, scale: float = 0.90) -> Image.Image:
    """마스커블: 어떤 모양으로 잘려도 그림이 안 잘리게 안전 영역(지름 80%) 안으로 줄인다.

    로고 그림은 초록 바탕이 꽉 차 있어, 줄인 그림의 가장자리 초록과 여백 초록이 같아 이음새가 없다.
    """
    canvas = Image.new("RGB", (size, size), BACKGROUND)
    inner = master.resize((round(size * scale), round(size * scale)), Image.LANCZOS)
    offset = (size - inner.width) // 2
    canvas.paste(inner, (offset, offset))
    return canvas


def save(image: Image.Image, name: str) -> None:
    path = os.path.join(ICON_DIR, name)
    image.save(path, "PNG", optimize=True)
    print(f"· icons/{name} ({os.path.getsize(path):,} bytes)")


def svg_markup(master: Image.Image, embed: int = 256) -> str:
    """같은 그림을 담은 SVG. 그림을 벡터로 다시 그릴 수 없어 PNG를 안에 심는다(외부 참조 없음)."""
    buffer = io.BytesIO()
    resize(master, embed).save(buffer, "PNG", optimize=True)
    data = base64.b64encode(buffer.getvalue()).decode("ascii")
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {embed} {embed}" '
        'role="img" aria-label="아이랑폴짝">\n'
        f'  <image width="{embed}" height="{embed}" href="data:image/png;base64,{data}"/>\n'
        "</svg>\n"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="새 로고로 앱 아이콘·파비콘 만들기")
    parser.add_argument("--source", default="", help="기준 원본으로 쓸 로고 PNG(정사각 권장)")
    args = parser.parse_args()

    os.makedirs(ICON_DIR, exist_ok=True)
    master = make_master(args.source) if args.source else load_master()

    # 'any': 꽉 찬 사각 그대로 — 안드로이드·브라우저가 자기 모양으로 깎아 쓴다.
    save(resize(master, 512), "icon-512.png")
    save(resize(master, 192), "icon-192.png")
    save(maskable(master), "icon-maskable-512.png")
    # iOS: 알파가 있으면 검게 나오므로 불투명 RGB 그대로, 모서리는 iOS가 깎는다.
    save(resize(master, 180), "apple-touch-icon.png")
    save(resize(master, 32, sharp=True), "favicon-32.png")

    svg_path = os.path.join(ICON_DIR, "icon.svg")
    with open(svg_path, "w", encoding="utf-8") as handle:
        handle.write(svg_markup(master))
    print(f"· icons/icon.svg ({os.path.getsize(svg_path):,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
