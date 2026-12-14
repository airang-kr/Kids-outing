#!/usr/bin/env python3
"""(legacy) 예전 도형 카드(og.png)를 지금 장소 수로 다시 그리던 스크립트.

v59부터 실제 공유 카드는 `icons/og-wide.png`(따뜻한 일러스트 + 로고 카드)이고,
`icons/og.png`도 그 카드 사본을 쓴다. 이 스크립트는 옛 디자인이 필요할 때만 돌린다.

실행:
    python3 tools/make_og.py
"""
from __future__ import annotations

import json
import os
import re

from PIL import Image, ImageDraw, ImageFont, ImageFilter

try:
    import quickjs
except ImportError:  # pragma: no cover
    raise SystemExit("이 스크립트는 quickjs 파이썬 패키지가 필요해요:  pip install quickjs")

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
OUT = os.path.join(APP, "icons", "og.png")
FONT = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"

W, H = 1200, 630
LEFT = (30, 106, 76)
RIGHT = (48, 126, 96)


def item_count() -> int:
    with open(os.path.join(APP, "index.html"), encoding="utf-8") as handle:
        page = handle.read()
    script = re.findall(r"<script(?:\s[^>]*)?>(.*?)</script>", page, re.S)[-1]
    ctx = quickjs.Context()
    ctx.eval(open(os.path.join(APP, "tests", "dom_stub.js"), encoding="utf-8").read())
    ctx.eval("globalThis.window = globalThis;")
    ctx.eval(open(os.path.join(APP, "assets", "core.js"), encoding="utf-8").read())
    ctx.eval(open(os.path.join(APP, "data", "tourapi.js"), encoding="utf-8").read())
    ctx.eval(open(os.path.join(APP, "data", "benefits.js"), encoding="utf-8").read())
    ctx.eval(script)
    return int(ctx.eval("ALL_ITEMS.length"))


def gradient(size, left, right) -> Image.Image:
    img = Image.new("RGB", size, left)
    px = img.load()
    w, h = size
    for x in range(w):
        t = x / max(1, w - 1)
        color = tuple(round(left[i] + (right[i] - left[i]) * t) for i in range(3))
        for y in range(h):
            px[x, y] = color
    return img


def circle(layer, xy, fill):
    draw = ImageDraw.Draw(layer)
    draw.ellipse(xy, fill=fill)


def main() -> int:
    n = item_count()
    base = gradient((W, H), LEFT, RIGHT).convert("RGBA")

    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    circle(overlay, (820, -230, 1370, 320), (86, 170, 136, 120))     # 오른쪽 위 밝은 원
    circle(overlay, (-240, 390, 300, 930), (18, 84, 60, 90))         # 왼쪽 아래 어두운 원
    overlay = overlay.filter(ImageFilter.GaussianBlur(2))
    base = Image.alpha_composite(base, overlay)

    draw = ImageDraw.Draw(base)
    title = ImageFont.truetype(FONT, 92)
    sub = ImageFont.truetype(FONT, 34)
    note = ImageFont.truetype(FONT, 25)
    btn = ImageFont.truetype(FONT, 25)

    draw.text((92, 218), "아이랑폴짝", font=title, fill=(255, 255, 255, 255))
    draw.text((92, 340), f"전국 아이 축제·나들이 {n}곳", font=sub, fill=(240, 250, 244, 255))
    draw.text((92, 398), "주차 꿀팁 · 월령 배지 · 반값여행까지 한눈에", font=note, fill=(219, 238, 228, 255))

    box = (92, 462, 470, 544)
    draw.rounded_rectangle(box, radius=18, fill=(255, 255, 255, 255))
    text = "지금 갈 만한 곳 보기"
    tw = draw.textlength(text, font=btn)
    draw.text(((box[0] + box[2]) / 2 - tw / 2, box[1] + 17), text, font=btn, fill=(27, 107, 74, 255))

    base.convert("RGB").save(OUT, "PNG", optimize=True)
    print(f"아이랑폴짝 OG 이미지 갱신({n}곳) → {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
