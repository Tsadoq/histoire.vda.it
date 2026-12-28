"""Draws the pictures of the valley, and what lies on them, into src/pictures/."""

import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

import map_textures
from lines import Lines
from valley import Valley

INPUT = Path(__file__).parent / "input"
OUTPUT = Path(__file__).parent.parent / "src" / "pictures"
WIDTHS = (1000, 1700)
SMALL_AVIF = {"speed": 3, "autotiling": False}


def scaled(picture: np.ndarray, width: int) -> Image.Image:
    height = round(picture.shape[0] * width / picture.shape[1])
    small = cv2.resize(picture, (width, height), interpolation=cv2.INTER_AREA)
    alpha = small[..., 3:]
    small = np.concatenate([small[..., :3] / np.maximum(alpha, 1e-4), alpha], -1)
    return Image.fromarray((np.clip(small, 0, 1) * 255).round().astype(np.uint8), "RGBA")


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    valley = Valley(INPUT / "heights-32m.png")
    for name, scene in valley.scenes():
        for width in WIDTHS:
            picture = scaled(scene, width)
            picture.save(OUTPUT / f"{name}-{width}.webp", quality=80)
            picture.save(OUTPUT / f"{name}-{width}.avif", quality=60)

    relief = map_textures.relief(INPUT)
    relief.save(OUTPUT / "relief.webp", quality=78, method=6)
    relief.save(OUTPUT / "relief.avif", quality=50, **SMALL_AVIF)
    river = map_textures.river(INPUT)
    river.save(OUTPUT / "river.webp", lossless=True)
    river.save(OUTPUT / "river.avif", quality=80, **SMALL_AVIF)

    lines = json.dumps(Lines(valley, INPUT).all(), ensure_ascii=False, indent=1)
    (OUTPUT / "lines.json").write_text(lines + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
