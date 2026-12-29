"""The relief and the river that the 3D map lays over its ground, in greys.

Both show the 1,000 map units of the region with a margin of 40 units on every side.
"""

import json
from pathlib import Path

from PIL import Image, ImageDraw

RELIEF_SIZE = (2560, 1722)
RIVER_SIZE = (2160, 1453)
MARGIN = 40


def relief(inputs: Path) -> Image.Image:
    with Image.open(inputs / "relief.jpg") as picture:
        return picture.convert("L").resize(RELIEF_SIZE, Image.Resampling.LANCZOS)


def river(inputs: Path) -> Image.Image:
    """Brightest in the middle and darker to both sides, so that the map can choose the width."""
    course = json.loads((inputs / "river.json").read_text(encoding="utf-8"))
    width, height = RIVER_SIZE
    scale = 2 * width / (1000 + 2 * MARGIN)
    line = [((x + MARGIN) * scale, (y + MARGIN) * scale) for x, y in course]
    picture = Image.new("L", (2 * width, 2 * height), 0)
    pen = ImageDraw.Draw(picture)
    for step in range(1, 15):
        pen.line(line, fill=int(255 * step / 14), width=(15 - step) * 3, joint="curve")
    return picture.resize(RIVER_SIZE, Image.Resampling.LANCZOS)
