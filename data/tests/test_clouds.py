import gzip
import json
import math
import struct
from collections.abc import Callable
from pathlib import Path
from typing import Any

import build
import heights
import names
import numpy as np
import pytest
from PIL import Image

# The size of the map in its units, to the east and to the south.
ACROSS, DOWN = 1000, 646.505

# Places of the release: summits side by side first, then Les Jumeaux, where the ground of the map
# stands above the known height, then more summits, towns and villages.
THIRTY = [
    *["vda-00858", "vda-01431", "vda-01443", "vda-01445", "vda-01551", "vda-01554"],
    *["vda-00671", "vda-02228", "vda-00871", "vda-01184"],
    "vda-00943",
    *["vda-00306", "vda-00028", "vda-01119", "vda-00174", "vda-01160", "vda-00861", "vda-00894"],
    "vda-00156",
    *["vda-00048", "vda-00620", "vda-00455", "vda-00385", "vda-00763"],
    *["vda-00397", "vda-00404", "vda-00405", "vda-00780", "vda-00149", "vda-00220"],
]
# The names that the map of the names page writes before all others.
WELL_KNOWN = set(
    json.loads(
        (Path(__file__).parents[2] / "src" / "texts" / "well-known.json").read_text(encoding="utf-8")
    )
)
# Two spots about 1 m apart on a cliff of the Cervino, whose known heights differ by over 100 m.
ON_A_CLIFF = {"lat": 45.97375, "lon": 7.655912}
BESIDE_IT = {"lat": 45.97375, "lon": 7.655924}
# The farthest north, south, west and east of the region, where the grid of the heights ends.
AT_THE_EDGES = {
    "North Spot": {"lat": 45.987816, "lon": 7.569066},
    "South Spot": {"lat": 45.466906, "lon": 7.10332},
    "West Spot": {"lat": 45.78036, "lon": 6.800745},
    "East Spot": {"lat": 45.642953, "lon": 7.939884},
}

type Place = dict[str, Any]


@pytest.fixture(scope="module")
def release(released: Callable[[str], Path]) -> dict[str, Any]:
    return json.loads(released("v1.1.0").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def terrain() -> np.ndarray:
    """The 32 m terrain in decimetres, 0 outside the region."""
    with Image.open(names.TERRAIN) as picture:
        return np.array(picture)


@pytest.fixture(scope="module")
def old() -> np.ndarray:
    """The heights of the map before any place is raised, in metres."""
    with Image.open(heights.TERRAIN) as picture:
        return heights.averaged(np.asarray(picture)).astype(int)


def written(dataset: dict[str, Any], folder: Path) -> tuple[np.ndarray, dict[str, Any]]:
    """The raised heights and the columns of the places that the build writes."""
    steps = [step for step in build.STEPS if step.__module__ == "clouds"]
    assert len(steps) == 1, "data/clouds.py has no step in build.STEPS"
    folder.mkdir(exist_ok=True)
    steps[0](dataset, folder)
    # The names as written, since macOS would also open them in capitals.
    assert sorted(file.name for file in folder.iterdir()) == ["above.json", "raised-heights.bin"]
    columns = json.loads((folder / "above.json").read_text(encoding="utf-8"))
    return unpacked((folder / "raised-heights.bin").read_bytes()), columns


def unpacked(file: bytes) -> np.ndarray:
    """The reverse of `heights.packed`."""
    content = gzip.decompress(file)
    columns, rows = struct.unpack("<HH", content[:4])
    cells = columns * rows
    inside, low, high = np.split(
        np.frombuffer(content, np.uint8, offset=4), [(cells + 7) // 8, (cells + 7) // 8 + cells]
    )
    signed = low.astype(int) | high.astype(int) << 8
    differences = np.where(signed & 1, -(signed + 1) // 2, signed // 2).reshape(rows, columns)
    metres = differences.cumsum(axis=0).cumsum(axis=1)
    return np.where(np.unpackbits(inside, count=cells).reshape(rows, columns), metres, 0)


def cell_of(metres: np.ndarray, x: float, y: float) -> tuple[float, float]:
    """A point of the map as column and row, between the cells."""
    rows, columns = metres.shape
    return x / ACROSS * (columns - 1), y / DOWN * (rows - 1)


def triangles(metres: np.ndarray, column: int, row: int) -> list[tuple[tuple[int, int], ...]]:
    """The triangles of a square of four cells, as `buildGround` in `src/map/ground.ts` draws it."""
    rows, columns = metres.shape

    def inside(corner: tuple[int, int]) -> bool:
        c, r = corner
        return 0 <= c < columns and 0 <= r < rows and metres[r, c] > 0

    north_west, north_east = (column, row), (column + 1, row)
    south_west, south_east = (column, row + 1), (column + 1, row + 1)
    if inside(north_west) and inside(south_east):
        both = [(north_west, south_west, south_east), (north_west, south_east, north_east)]
    else:
        both = [(north_west, south_west, north_east), (north_east, south_west, south_east)]
    return [triangle for triangle in both if all(map(inside, triangle))]


def ground_at(metres: np.ndarray, x: float, y: float) -> float:
    """The height of the drawn ground at a point, or at the closest side of it beside the region."""
    u, v = cell_of(metres, x, y)
    for a, b, c in triangles(metres, math.floor(u), math.floor(v)):
        area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        to_b = ((u - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (v - a[1])) / area
        to_c = ((b[0] - a[0]) * (v - a[1]) - (u - a[0]) * (b[1] - a[1])) / area
        shares = (1 - to_b - to_c, to_b, to_c)
        if min(shares) >= -1e-9:
            return float(sum(share * metres[r, c] for share, (c, r) in zip(shares, (a, b, c))))

    closest, height = math.inf, 0.0
    for row in range(math.floor(v) - 12, math.floor(v) + 13):
        for column in range(math.floor(u) - 12, math.floor(u) + 13):
            for a, b, c in triangles(metres, column, row):
                for start, end in ((a, b), (b, c), (c, a)):
                    east, south = end[0] - start[0], end[1] - start[1]
                    part = ((u - start[0]) * east + (v - start[1]) * south) / (east**2 + south**2)
                    part = max(0, min(1, part))
                    way = math.hypot(start[0] + part * east - u, start[1] + part * south - v)
                    if way < closest:
                        closest = way
                        height = (1 - part) * metres[start[1], start[0]]
                        height += part * metres[end[1], end[0]]
    return float(height)


def rank(name: str, kind: int, height: int) -> int:
    """By which the names page orders its names: the best known, municipalities, highest peaks."""
    return (20_000 if name in WELL_KNOWN else 0) + {0: height, 1: 10_000, 2: 0}[kind]


def assert_held(raised: np.ndarray, old: np.ndarray, places: list[tuple[float, ...]]) -> None:
    """The ground only changes around the places, given as x, y and height: within 3 cells, by no
    more than 30 m past their heights, and by less the farther a cell lies beyond their corners."""
    highest, lowest = old.astype(float), old.astype(float)
    for x, y, height in places:
        u, v = cell_of(old, x, y)
        for row in range(max(0, math.floor(v) - 3), min(old.shape[0], math.floor(v) + 5)):
            for column in range(max(0, math.floor(u) - 3), min(old.shape[1], math.floor(u) + 5)):
                far = math.hypot(column - u, row - v)
                # No corner of the triangle under a place is farther than 1.6 cells from it.
                part = 1 if far <= 1.6 else (1 + math.cos(math.pi * min(far, 3) / 3)) / 2
                at, before = (row, column), old[row, column]
                highest[at] = max(highest[at], before + (height + 30 - before) * part)
                lowest[at] = min(lowest[at], before + (height - 30 - before) * part)
    # Half a metre for the rounding to whole metres.
    assert np.argwhere((raised > highest + 0.5) | (raised < lowest - 0.5)).tolist() == []


def kind_of(place: Place) -> int | None:
    """0 for a peak, 1 for a municipality, 2 for another town or village, none for the rest."""
    if place["subtype"] == "peak":
        return 0
    if place["type"] == "settlement":
        return 1 if place["subtype"] == "municipality" else 2
    return None


def test_the_ground_meets_the_known_heights(
    release: dict[str, Any],
    terrain: np.ndarray,
    old: np.ndarray,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    thirty = [place for place in release["places"] if place["id"] in THIRTY]
    assert len(thirty) == 30

    raised, columns = written({**release, "places": thirty}, tmp_path / "thirty")

    printed = "".join(capsys.readouterr())
    rows = {
        id: {key: columns[key][at] for key in ["name", "x", "y", "height", "kind"]}
        for at, id in enumerate(columns["id"])
    }
    assert sorted(columns["id"]) == sorted(THIRTY)
    for place in thirty:
        row, position = rows[place["id"]], names.position(place, terrain)
        assert row == {"name": place["toponym"], "kind": kind_of(place), **position}
        assert ground_at(raised, row["x"], row["y"]) == pytest.approx(row["height"], abs=3), row
        assert place["id"] not in printed and place["toponym"] not in printed
    ranks = [rank(row["name"], row["kind"], row["height"]) for row in rows.values()]
    assert ranks == sorted(ranks, reverse=True)

    far_off = [
        row for row in rows.values() if abs(ground_at(old, row["x"], row["y"]) - row["height"]) > 3
    ]
    assert len(far_off) > 15
    jumeaux = rows["vda-00943"]
    assert ground_at(old, jumeaux["x"], jumeaux["y"]) > jumeaux["height"] + 30

    # The region keeps its outline, and the ground only changes around the places.
    assert raised.shape == old.shape
    np.testing.assert_array_equal(raised > 0, old > 0)
    assert_held(raised, old, [(row["x"], row["y"], row["height"]) for row in rows.values()])
    # A summit on its own, far too low before, rises as a whole around its place.
    for id in ["vda-00174", "vda-01160"]:
        u, v = cell_of(old, rows[id]["x"], rows[id]["y"])
        for row, column in np.argwhere(old > 0):
            if math.hypot(column - u, row - v) < 2.5:
                assert raised[row, column] > old[row, column], (id, column, row)

    # A later release may hold places that no ground can meet: the build names them and goes on.
    cervino = next(place for place in thirty if place["id"] == "vda-00306")
    cliff = [
        {**cervino, "id": "vda-90001", "toponym": "First Spot", "coordinates": ON_A_CLIFF},
        {**cervino, "id": "vda-90002", "toponym": "Second Spot", "coordinates": BESIDE_IT},
    ]
    # And places where the grid of the heights ends.
    edges = [
        {**cervino, "id": f"vda-9001{at}", "toponym": name, "coordinates": coordinates}
        for at, (name, coordinates) in enumerate(AT_THE_EDGES.items())
    ]
    spots = cliff + edges
    raised, columns = written({**release, "places": spots}, tmp_path / "cliff")

    printed = "".join(capsys.readouterr())
    off = {
        name: abs(ground_at(raised, x, y) - height) > 3
        for name, x, y, height in zip(*(columns[key] for key in ["name", "x", "y", "height"]))
    }
    assert sorted(off) == sorted(place["toponym"] for place in spots)
    assert any(off.values())
    for place in spots:
        named = place["id"] in printed or place["toponym"] in printed
        assert named == off[place["toponym"]], (place["toponym"], printed)
    # On the outermost rows and columns of the grid too, the ground rises around these places.
    rows_of_grid, columns_of_grid = old.shape
    for name, x, y in zip(columns["name"], columns["x"], columns["y"]):
        u, v = cell_of(old, x, y)
        for row, column in np.argwhere(old > 0):
            is_outermost = row in (0, rows_of_grid - 1) or column in (0, columns_of_grid - 1)
            if name in AT_THE_EDGES and is_outermost and math.hypot(column - u, row - v) < 2.5:
                assert raised[row, column] > old[row, column], (name, column, row)


def test_the_share_of_land_is_right(
    release: dict[str, Any],
    terrain: np.ndarray,
    old: np.ndarray,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    raised, columns = written(release, tmp_path)
    printed = "".join(capsys.readouterr())

    assert set(columns) == {"id", "name", "x", "y", "height", "kind", "land"}
    land = columns["land"]
    tops = range(300, 4801, 10)
    assert len(land) == len(tops) == 451
    share = dict(zip(tops, land))
    assert round(share[1500]) == 80
    assert round(share[3000]) == 8
    assert share[4800] == 0
    assert all(lower >= higher for lower, higher in zip(land, land[1:]))
    # Each is the share of the 32 m terrain, rounded as finely as the file writes it.
    ground = terrain[terrain > 0]
    digits = next(digits for digits in range(10) if all(v == round(v, digits) for v in land))
    for top, value in share.items():
        exact = 100 * np.count_nonzero(ground > top * 10) / ground.size
        assert value == pytest.approx(exact, abs=0.5 * 10**-digits + 1e-9), top

    # Every peak, town and village of the release with a position and a height above 0.
    listed = {
        place["id"]
        for place in release["places"]
        if kind_of(place) is not None and names.position(place, terrain)["height"]
    }
    assert len(listed) < len([place for place in release["places"] if kind_of(place) is not None])
    assert sorted(columns["id"]) == sorted(listed)
    assert {len(columns[key]) for key in ["id", "name", "x", "y", "height", "kind"]} == {
        len(listed)
    }

    # In this release the ground meets every place, some with little to spare, and none is named.
    for id, x, y, height in zip(*(columns[key] for key in ["id", "x", "y", "height"])):
        assert ground_at(raised, x, y) == pytest.approx(height, abs=3), id
        assert id not in printed
    places = list(zip(*(columns[key] for key in ["x", "y", "height"])))
    assert_held(raised, old, places)
    ranks = [rank(*row) for row in zip(*(columns[key] for key in ["name", "kind", "height"]))]
    assert ranks == sorted(ranks, reverse=True)
