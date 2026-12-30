"""Packs the points of tin.py for finish.ts, and paints the light of the ground for tex.ts.

Writes work/points.raw, work/corners.raw and work/light.png, and src/flight/meta.json, which tells the
page where the eye stands on the ground and how the model of the home page lies over it.
"""

import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

import skyline
import valley
from tin import MODEL_TERRAIN, WORK

FLIGHT = Path(__file__).parent.parent / "src" / "flight"
LIGHT_SIZE = 2048, 1324  # pixels, over the whole map


def along_hilbert(point: tuple[int, int]) -> int:
    """The place of a point on a Hilbert curve, on which neighbours lie close together."""
    x, y = point
    side = 8192
    place, step = 0, side // 2
    while step:
        right, low = int(x & step > 0), int(y & step > 0)
        place += step * step * ((3 * right) ^ low)
        if not low:
            if right:
                x, y = side - 1 - x, side - 1 - y
            x, y = y, x
        step //= 2
    return place


def pack(points: np.ndarray, heights: np.ndarray) -> bytes:
    """The number of points in 4 bytes, then their columns, rows and metres: for each the steps from
    one point to the next, all low bytes and then all high bytes."""
    metres = np.round(heights[points[:, 1], points[:, 0]]).astype(int)
    packed = np.uint32(len(points)).tobytes()
    for values in (points[:, 0], points[:, 1], metres):
        steps = np.diff(values, prepend=0)
        # A step down takes an odd number and a step up an even one, so small ones stay small.
        steps = np.where(steps < 0, -2 * steps - 1, 2 * steps)
        assert steps.max() < 1 << 16
        packed += (steps & 255).astype(np.uint8).tobytes()
        packed += (steps >> 8).astype(np.uint8).tobytes()
    return packed


def main() -> None:
    terrain = skyline.Terrain(skyline.TERRAIN).ground
    eye = skyline.Eye(terrain, *skyline.PLACES["aosta"])
    points = np.load(WORK / "points.npy")
    points = points[np.argsort([along_hilbert(point) for point in points.tolist()])]
    (WORK / "points.raw").write_bytes(pack(points, terrain))
    # Column and row of one point after the other, as delaunator takes them.
    points.astype(np.float64).tofile(WORK / "corners.raw")

    model = valley.Valley(MODEL_TERRAIN)
    # Beyond the border, the light of the nearest place inside.
    light = skyline.fill(model.evening_light(), model.inside)
    light = cv2.resize(light, LIGHT_SIZE, interpolation=cv2.INTER_AREA)
    Image.fromarray((light * 255).round().astype(np.uint8)).save(WORK / "light.png")

    box = model.box
    meta = {
        # The eye: metres east and south of the upper left corner of the map, and above the sea.
        "e": [eye.column * skyline.CELL, eye.row * skyline.CELL],
        "z0": eye.height,
        # Degrees from the north of the grid to true north.
        "conv": eye.turn,
        # Metres between two cells of the model, and the part of its uncropped picture that the
        # home page shows: left, top, width and height.
        "cell": valley.CELL,
        "box": [box.left - valley.SIDE_MARGIN, box.top, box.right - box.left, box.bottom - box.top],
        # Cells of the terrain from west to east and from north to south.
        "grid": [terrain.shape[1], terrain.shape[0]],
    }
    FLIGHT.mkdir(parents=True, exist_ok=True)
    (FLIGHT / "meta.json").write_text(json.dumps(meta) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
