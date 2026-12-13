"""앱 아이콘을 만든다(외부 이미지 파일 없이 코드로 그린다).

앱 상단 로고와 같은 초록 바탕 + 흰 별 모양이라, 홈 화면에 추가했을 때
앱 안에서 보던 것과 같은 아이콘이 된다. 필요하면 이 스크립트만 다시 돌리면 된다.

사용:
    python3 tools/make_icons.py
"""
from __future__ import annotations

import math
import os

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
APP_DIR = os.path.dirname(HERE)
ICON_DIR = os.path.join(APP_DIR, "icons")

GREEN = (27, 107, 74, 255)      # --accent (#1b6b4a)
GREEN_DARK = (20, 82, 57, 255)
WHITE = (255, 255, 255, 255)
SCALE = 4                        # 4배로 그린 뒤 줄여서 가장자리를 부드럽게


def star_points(cx: float, cy: float, outer: float, inner: float, points: int = 5):
    """꼭짓점 5개짜리 별 좌표. 위쪽 꼭짓점이 12시를 향한다."""
    step = math.pi / points
    start = -math.pi / 2
    return [
        (
            cx + (outer if i % 2 == 0 else inner) * math.cos(start + i * step),
            cy + (outer if i % 2 == 0 else inner) * math.sin(start + i * step),
        )
        for i in range(points * 2)
    ]


def draw_icon(size: int, *, rounded: bool, star_ratio: float, bleed: bool) -> Image.Image:
    big = size * SCALE
    base = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(base)

    radius = int(big * 0.22) if rounded else 0
    if rounded:
        draw.rounded_rectangle([0, 0, big - 1, big - 1], radius=radius, fill=GREEN)
    else:
        draw.rectangle([0, 0, big - 1, big - 1], fill=GREEN)

    # 살짝 어두운 원을 깔아 단조로운 느낌을 줄인다(마스커블에서도 잘 보이게).
    if not bleed:
        pad = int(big * 0.13)
        draw.ellipse([pad, pad, big - pad, big - pad], fill=GREEN_DARK)

    cx = cy = big / 2
    outer = big * 0.5 * star_ratio
    inner = outer * 0.44
    pts = star_points(cx, cy * 1.02, outer, inner)
    draw.polygon(pts, fill=WHITE)

    return base.resize((size, size), Image.LANCZOS)


def save(img: Image.Image, name: str) -> None:
    path = os.path.join(ICON_DIR, name)
    img.save(path, "PNG", optimize=True)
    print(f"· icons/{name} ({os.path.getsize(path):,} bytes)")


def svg_markup() -> str:
    """PNG와 같은 별 모양을 SVG로도 그린다(같은 star_points 계산을 쓴다)."""
    pts = star_points(256, 256 * 1.02, 256 * 0.86, 256 * 0.86 * 0.44)
    path = " ".join(("M" if i == 0 else "L") + f"{x:.1f} {y:.1f}" for i, (x, y) in enumerate(pts)) + " Z"
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="아이랑폴짝">
  <rect width="512" height="512" rx="112" fill="#1b6b4a"/>
  <circle cx="256" cy="256" r="154" fill="#145239"/>
  <path d="{path}" fill="#ffffff"/>
</svg>
'''


def main() -> int:
    os.makedirs(ICON_DIR, exist_ok=True)
    save(draw_icon(192, rounded=True, star_ratio=0.86, bleed=False), "icon-192.png")
    save(draw_icon(512, rounded=True, star_ratio=0.86, bleed=False), "icon-512.png")
    # 마스커블: 모서리를 깎지 않고(마스크가 알아서 깎는다) 별을 안전 영역 안에 둔다.
    save(draw_icon(512, rounded=False, star_ratio=0.62, bleed=True), "icon-maskable-512.png")
    # iOS 홈 화면 아이콘: 알파가 있으면 검게 나오므로 불투명 사각형 + iOS가 모서리를 깎는다.
    save(draw_icon(180, rounded=False, star_ratio=0.72, bleed=True), "apple-touch-icon.png")
    save(draw_icon(32, rounded=True, star_ratio=0.9, bleed=False), "favicon-32.png")

    svg_path = os.path.join(ICON_DIR, "icon.svg")
    with open(svg_path, "w", encoding="utf-8") as handle:
        handle.write(svg_markup())
    print(f"· icons/icon.svg ({os.path.getsize(svg_path):,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
