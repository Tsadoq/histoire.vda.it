"""Writes what the page of the sea of clouds needs: the heights of the 3D map, raised or lowered to
the known height at each place, and the places with the share of the land above each cloud top."""

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

import heights
import names

# The names that the map of the names page writes before all others.
WELL_KNOWN = Path(__file__).resolve().parent.parent / "src" / "texts" / "well-known.json"
ACROSS, DOWN = 1000, 646.505  # the size of the map in its units, as `src/map/ground.ts` has it
TOPS = range(300, 4801, 10)  # the cloud tops that the page offers, in metres
RADIUS = 3  # how many cells around a place its height moves
MARGIN = 30  # metres past the height of a place by which a cell may go
ROUNDS = 200  # at most; places close to each other pull at the same cells
OFF = 3  # metres; a place that stays farther from its height is printed

type Place = dict[str, Any]
# The cells whose heights make the ground at a point, each with its share.
type Corners = list[tuple[int, float]]


def kind_of(place: Place) -> int | None:
    """0 for a peak, 1 for a municipality, 2 for another town or village, none for the rest."""
    if place["subtype"] == "peak":
        return 0
    if place["type"] == "settlement":
        return 1 if place["subtype"] == "municipality" else 2
    return None


def cell_of(x: float, y: float) -> tuple[float, float]:
    """A point of the map as column and row, between the cells."""
    return x / ACROSS * (heights.COLUMNS - 1), y / DOWN * (heights.ROWS - 1)


def corners_at(ground: list[int], x: float, y: float) -> Corners:
    """The corners of the triangle that `buildGround` in `src/map/ground.ts` draws at a point, or
    beside the region the two ends of the closest side."""
    u, v = cell_of(x, y)

    def cell(corner: tuple[int, int]) -> int:
        return corner[1] * heights.COLUMNS + corner[0]

    def inside(corner: tuple[int, int]) -> bool:
        column, row = corner
        is_on_map = 0 <= column < heights.COLUMNS and 0 <= row < heights.ROWS
        return is_on_map and ground[cell(corner)] > 0

    def triangles(column: int, row: int) -> list[tuple[tuple[int, int], ...]]:
        """Those drawn in the square south-east of a cell."""
        north_west, north_east = (column, row), (column + 1, row)
        south_west, south_east = (column, row + 1), (column + 1, row + 1)
        if inside(north_west) and inside(south_east):
            both = [(north_west, south_west, south_east), (north_west, south_east, north_east)]
        else:
            both = [(north_west, south_west, north_east), (north_east, south_west, south_east)]
        return [triangle for triangle in both if all(map(inside, triangle))]

    column, row = math.floor(u), math.floor(v)
    for a, b, c in triangles(column, row):
        area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        to_b = ((u - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (v - a[1])) / area
        to_c = ((b[0] - a[0]) * (v - a[1]) - (u - a[0]) * (b[1] - a[1])) / area
        shares = (1 - to_b - to_c, to_b, to_c)
        if min(shares) >= -1e-9:
            return list(zip(map(cell, (a, b, c)), shares))

    closest, ends = math.inf, []
    for reach in range(1, 13):
        for r in range(row - reach, row + reach + 1):
            for c in range(column - reach, column + reach + 1):
                for triangle in triangles(c, r):
                    for start, end in zip(triangle, triangle[1:] + triangle[:1]):
                        east, south = end[0] - start[0], end[1] - start[1]
                        part = (u - start[0]) * east + (v - start[1]) * south
                        part = max(0, min(1, part / (east**2 + south**2)))
                        way = math.hypot(start[0] + part * east - u, start[1] + part * south - v)
                        if way < closest:
                            closest = way
                            ends = [(cell(start), 1 - part), (cell(end), part)]
        # No square farther out comes closer than this.
        if closest <= reach:
            break
    return ends


def height_of(ground: list[int] | list[float], corners: Corners) -> float:
    return sum(share * ground[cell] for cell, share in corners)


def raised(ground: list[int], places: list[Place]) -> list[int]:
    """The ground with a bump at each place where it is too low and a dent where it is too high."""
    # How far down and up each cell may go.
    low, high = ground.copy(), ground.copy()
    jobs = []
    for place in places:
        u, v = cell_of(place["x"], place["y"])
        height = place["height"]
        corners = corners_at(ground, place["x"], place["y"])
        is_too_low = height > height_of(ground, corners)
        # How much of what is missing each cell around the place takes.
        sizes = {}
        for row in range(
            max(0, math.ceil(v - RADIUS)), min(heights.ROWS - 1, math.floor(v + RADIUS)) + 1
        ):
            for column in range(
                max(0, math.ceil(u - RADIUS)), min(heights.COLUMNS - 1, math.floor(u + RADIUS)) + 1
            ):
                cell = row * heights.COLUMNS + column
                far = math.hypot(column - u, row - v)
                if far < RADIUS and ground[cell]:
                    sizes[cell] = (1 + math.cos(math.pi * far / RADIUS)) / 2
        # Beside the region the corners can be farther from the place than the radius.
        for cell, _ in corners:
            sizes.setdefault(cell, 1)
        for cell, size in sizes.items():
            # A corner may go all the way to the height of its place, other cells less.
            part = 1 if any(cell == corner for corner, _ in corners) else size
            old = ground[cell]
            if is_too_low:
                high[cell] = max(high[cell], old + (height + MARGIN - old) * part)
            else:
                low[cell] = min(low[cell], old + (height - MARGIN - old) * part)
        jobs.append((height, corners, list(sizes.items())))

    new: list[float] = list(ground)
    for _ in range(ROUNDS):
        worst = 0.0
        for height, corners, sizes_of_cells in jobs:
            missing = height - height_of(new, corners)
            worst = max(worst, abs(missing))
            if abs(missing) < 0.02:
                continue
            for cell, size in sizes_of_cells:
                new[cell] = max(low[cell], min(high[cell], new[cell] + missing * size))
        if worst < 0.1:
            break
    return [math.floor(metres + 0.5) for metres in new]


def shares_of_land(terrain: np.ndarray) -> list[int]:
    """The percent of the region above each cloud top, from the terrain in decimetres."""
    ground = np.sort(terrain[terrain > 0])
    above = ground.size - ground.searchsorted([top * 10 for top in TOPS], side="right")
    return np.round(100 * above / ground.size).astype(int).tolist()


def write_clouds(dataset: dict[str, Any], output: Path) -> None:
    with Image.open(names.TERRAIN) as picture:
        terrain = np.array(picture)
    places = []
    for place in dataset["places"]:
        kind = kind_of(place)
        if kind is None:
            continue
        position = names.position(place, terrain)
        # None without a position, 0 outside the region.
        if position["height"]:
            places.append({"id": place["id"], "name": place["toponym"], **position, "kind": kind})

    ground = heights.averaged(terrain).ravel().tolist()
    # In the order of the dataset: the order changes where places close to each other end.
    new = raised(ground, places)
    for place in places:
        off = abs(height_of(new, corners_at(ground, place["x"], place["y"])) - place["height"])
        if off > OFF:
            print(f"{place['name']} ({place['id']}) stays {off:.1f} m off its height.")
    metres = np.array(new, np.uint16).reshape(heights.ROWS, heights.COLUMNS)
    (output / "raised-heights.bin").write_bytes(heights.packed(metres))

    # The first are written first on the map: the best known, municipalities, the highest peaks.
    first = set(json.loads(WELL_KNOWN.read_text(encoding="utf-8")))
    places.sort(
        key=lambda place: (
            (20_000 if place["name"] in first else 0)
            + (10_000 if place["kind"] == 1 else place["height"] if place["kind"] == 0 else 0)
        ),
        reverse=True,
    )
    columns: dict[str, Any] = {
        key: [place[key] for place in places] for key in ["id", "name", "x", "y", "height", "kind"]
    }
    columns["land"] = shares_of_land(terrain)
    text = json.dumps(columns, ensure_ascii=False, separators=(",", ":"))
    (output / "above.json").write_text(text + "\n", encoding="utf-8")
