"""Calculates which castles see each other, into input/sightlines.json."""

import json
from itertools import combinations
from pathlib import Path

import numpy as np
from PIL import Image

from lines import Point, map_point
from valley import UNIT

INPUT = Path(__file__).parent / "input"
TOWER = 12  # metres
EARTH_RADIUS = 6_371_000  # metres
REFRACTION = 0.13  # the part of the earth's curve that the air bends the view around


def visible_pairs(castles: dict[str, Point], heights: Path) -> list[tuple[str, str]]:
    with Image.open(heights) as file:
        ground = np.asarray(file).astype(np.float32) / 10
    cells_per_unit = ground.shape[1] / 1000
    cell = UNIT / cells_per_unit  # metres

    spots = {}
    for name, position in castles.items():
        x, y = map_point(*position)
        column, row = x * cells_per_unit, y * cells_per_unit
        i, j = round(row), round(column)
        # A castle stands on the top of its rock, which can lie in the cell beside its position.
        spots[name] = np.array([row, column, ground[i - 1 : i + 2, j - 1 : j + 2].max()])

    def sees(one: str, other: str) -> bool:
        start, end = spots[one], spots[other]
        cells = np.hypot(*(end - start)[:2])
        # Without the ground at both ends, which is the rock of the castles themselves.
        part = np.linspace(0, 1, int(cells * 1.5))[4:-4, None]
        row, column, sight = (start + (end - start) * part).T
        way = part[:, 0] * cells * cell
        bulge = way * (cells * cell - way) / (2 * EARTH_RADIUS) * (1 - REFRACTION)
        below = ground[row.round().astype(int), column.round().astype(int)]
        return bool(np.all(below + bulge < sight + TOWER))

    return [pair for pair in combinations(castles, 2) if sees(*pair)]


def main() -> None:
    features = json.loads((INPUT / "castles.geojson").read_text(encoding="utf-8"))["features"]
    castles = {each["properties"]["name"]: each["geometry"]["coordinates"] for each in features}
    pairs = visible_pairs(castles, INPUT / "heights-32m.png")
    rows = ",\n".join(
        json.dumps(pair, ensure_ascii=False, separators=(",", ":")) for pair in pairs
    )
    (INPUT / "sightlines.json").write_text(f"[\n{rows}\n]\n", encoding="utf-8")


if __name__ == "__main__":
    main()
