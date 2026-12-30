"""Chooses the points of the ground of the flight, into work/points.npy and work/inside.raw.

The ground is a net of triangles over the region, made from the 16 m terrain. It is fine where the
eye in Aosta needs it and coarse elsewhere: in several rounds, points are added where a cell lies
farther from the triangle over it than its tolerance. The four arguments set the tolerances.
`encode.py`, `finish.ts` and `tex.ts` then make the files of the flight, in this order.
"""

import argparse
import ctypes
import math
import subprocess
from pathlib import Path

import cv2
import numpy as np
from scipy.spatial import Delaunay

import skyline
from valley import Valley

# What the scripts of the flight pass to each other.
WORK = Path(__file__).parent / "work"
# The model of the home page is drawn from this, and the flight keeps its outline and its light.
MODEL_TERRAIN = skyline.TERRAIN.with_name("heights-32m.png")

# Degrees: how far behind a ridge ground still counts as seen, and how far below the highest ground
# of a direction it still counts as the skyline.
MARGIN, BAND = 0.12, 0.06
# The times the tolerance that a triangle may be off, from one round of new points to the next.
ROUNDS = (40, 20, 10, 6, 4, 3, 2, 1.5, 1.2, 1, 1, 1, 1, 1)
# Metres, the longest side of the outline of the region.
EDGE = 260


def compile_loops() -> ctypes.CDLL:
    """The functions of tin.c."""
    library = WORK / "tin.so"
    source = Path(__file__).with_name("tin.c")
    command = ["cc", "-O3", "-shared", "-fPIC", "-o", library, source, "-lm"]
    subprocess.run(command, check=True)
    loops = ctypes.CDLL(str(library))
    floats, integers, marks = (
        np.ctypeslib.ndpointer(kind, flags="C") for kind in (np.float32, np.int32, np.uint8)
    )
    size, number = ctypes.c_int, ctypes.c_double
    loops.view.argtypes = [floats, size, size, *[number] * 7, marks, marks]
    loops.errors.argtypes = [floats, floats, size, size, integers, floats, integers, size]
    loops.errors.argtypes += [floats, integers]
    return loops


def outline(inside: np.ndarray) -> list[tuple[int, int]]:
    """Points along the edge of the region, as column and row."""
    contours, _ = cv2.findContours(
        inside.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE
    )
    corners = cv2.approxPolyDP(max(contours, key=len), 2.2, True)[:, 0]
    points = []
    for a, b in zip(corners, np.roll(corners, -1, 0)):
        count = math.ceil(np.hypot(*(b - a)) * skyline.CELL / EDGE)
        points += [tuple(np.round(a + (b - a) * i / count).astype(int)) for i in range(count)]
    return points


def rings(eye: skyline.Eye, inside: np.ndarray) -> list[tuple[int, int]]:
    """Rings of points around the eye, so that no triangle spans a wide angle of what it sees."""
    rows, columns = inside.shape
    points, radius, count = [], 60.0, 40
    while radius < 60_000:
        shift = int(math.log(radius) * 7) % 2 / 2  # turns some of the rings by half a step
        for i in range(count):
            azimuth = 2 * math.pi * (i + shift) / count
            x = round(eye.column + radius / skyline.CELL * math.sin(azimuth))
            y = round(eye.row - radius / skyline.CELL * math.cos(azimuth))
            if radius > 9000:  # on every second cell, which packs better
                x, y = x & ~1, y & ~1
            if 0 <= x < columns and 0 <= y < rows and inside[y, x]:
                points.append((x, y))
        radius *= 1.17
    return points


def main() -> None:
    arguments = argparse.ArgumentParser(description="Chooses the points of the ground.")
    for name, meaning in (
        ("skyline", "degrees, for the ground that makes the skyline"),
        ("seen", "degrees, for the rest of what the eye sees"),
        ("hidden_near", "metres, for hidden ground close to the eye"),
        ("hidden_far", "metres, the most for hidden ground far away"),
    ):
        arguments.add_argument(name, type=float, help=f"tolerance in {meaning}")
    tolerances = arguments.parse_args()

    WORK.mkdir(exist_ok=True)
    loops = compile_loops()
    terrain = skyline.Terrain(skyline.TERRAIN)
    rows, columns = terrain.ground.shape
    eye = skyline.Eye(terrain.ground, *skyline.PLACES["aosta"])

    seen, horizon = np.zeros((rows, columns), np.uint8), np.zeros((rows, columns), np.uint8)
    loops.view(
        terrain.holed, rows, columns, skyline.CELL, eye.row, eye.column, eye.height, skyline.CURVE,
        MARGIN, BAND, seen, horizon,
    )  # fmt: skip

    model = Valley(MODEL_TERRAIN).inside.astype(np.float32)
    inside = cv2.resize(model, (columns, rows), interpolation=cv2.INTER_LINEAR) > 0.5

    # The metres by which the ground may miss each cell.
    y, x = np.ogrid[0:rows, 0:columns]
    distance = np.hypot((y - eye.row).astype(np.float32), (x - eye.column).astype(np.float32))
    distance *= skyline.CELL

    def under(degrees: float) -> np.ndarray:
        return np.maximum(1.2, distance * math.tan(math.radians(degrees)))

    hidden = np.minimum(tolerances.hidden_near + distance * 0.0012, tolerances.hidden_far)
    tolerance = np.where(seen > 0, under(tolerances.seen), hidden)
    tolerance = np.where(horizon > 0, under(tolerances.skyline), tolerance).astype(np.float32)
    tolerance[~inside] = 0
    # Far from the eye and off the skyline only every second cell counts, which packs better.
    tolerance[(((y | x) & 1) > 0) & (horizon == 0) & (distance > 4000)] = 0

    nearest_cell = (round(eye.column), round(eye.row))
    first = dict.fromkeys([*outline(inside), *rings(eye, inside), nearest_cell])
    points = np.array(list(first), np.int32)
    for limit in ROUNDS:
        heights = terrain.ground[points[:, 1], points[:, 0]]
        triangles = np.ascontiguousarray(Delaunay(points).simplices, np.int32)
        error = np.zeros(len(triangles), np.float32)
        worst = np.zeros(len(triangles), np.int32)
        loops.errors(
            terrain.ground, tolerance, rows, columns, points, heights, triangles, len(triangles),
            error, worst,
        )  # fmt: skip
        new = np.unique(worst[error > limit])
        added = np.stack([new % columns, new // columns], 1).astype(np.int32)
        points = np.unique(np.vstack([points, added]), axis=0)

    np.save(WORK / "points.npy", points)
    # One byte for each cell, row after row.
    inside.tofile(WORK / "inside.raw")


if __name__ == "__main__":
    main()
