"""The lines and points that lie on top of the valley pictures."""

import json
from itertools import pairwise
from pathlib import Path
from typing import Any, NamedTuple

import numpy as np
from pyproj import Transformer

from valley import HEIGHT, SIDE_MARGIN, UNIT, WIDTH, Valley, picture_row

# The upper left corner of the map in metres, zone 32 of ED50.
WEST, NORTH = 329117, 5093888
TO_ED50 = Transformer.from_crs(
    "EPSG:4326", "+proj=utm +zone=32 +ellps=intl +towgs84=-87,-98,-121", always_xy=True
)

PICTURE_WIDTH = 1000
TOWNS = [
    "Courmayeur",
    "Aosta",
    "Cogne",
    "Valtournenche",
    "Gressoney-Saint-Jean",
    "Châtillon",
    "Bard",
    "Valgrisenche",
    "Bionaz",
]

type Point = tuple[float, float]


class Spot(NamedTuple):
    x: float
    y: float
    visible: bool

    @property
    def at(self) -> list[float]:
        return [round(float(self.x), 1), round(float(self.y), 1)]


def map_point(longitude: float, latitude: float) -> Point:
    east, north = TO_ED50.transform(longitude, latitude)
    return (east - WEST) / UNIT, (NORTH - north) / UNIT


def dense(line: list[Point], step: float) -> list[Point]:
    """The line with more points, so that it follows the ground between its own."""
    points = []
    for (x0, y0), (x1, y1) in pairwise(line):
        count = max(1, int(np.hypot(x1 - x0, y1 - y0) / step))
        points += [(x0 + (x1 - x0) * i / count, y0 + (y1 - y0) * i / count) for i in range(count)]
    return [*points, line[-1]]


def path(spots: list[Spot], *, only_visible: bool = False, closed: bool = False) -> str:
    drawn, pen_down = "", False
    for spot in spots:
        if only_visible and not spot.visible:
            pen_down = False
            continue
        drawn += f"{'L' if pen_down else 'M'}{spot.x:.1f} {spot.y:.1f}"
        pen_down = True
    return drawn + ("Z" if closed else "")


class Lines:
    def __init__(self, valley: Valley, inputs: Path) -> None:
        self.valley = valley
        self.inputs = inputs
        self.scale = PICTURE_WIDTH / (valley.box.right - valley.box.left)

    def _spot(self, point: Point) -> Spot:
        """Where a point of the map lies in the picture, and whether no ridge hides it."""
        column = min(max(point[0] * WIDTH / 1000, 0), WIDTH - 1)
        row = min(max(point[1] * WIDTH / 1000, 0), HEIGHT - 1)
        y = picture_row(row, self.valley.ground[int(row), int(column)])
        seen = self.valley.view.row[int(y), int(column)]
        return Spot(
            (column + SIDE_MARGIN - self.valley.box.left) * self.scale,
            (y - self.valley.box.top) * self.scale,
            bool(0 <= seen < row + 9),
        )

    def _spots(self, line: list[Point], step: float) -> list[Spot]:
        return [self._spot(point) for point in dense(line, step)]

    def _json(self, name: str) -> Any:
        return json.loads((self.inputs / name).read_text(encoding="utf-8"))

    def _features(self, name: str) -> list[tuple[dict[str, Any], Any]]:
        features = self._json(f"{name}.geojson")["features"]
        return [(each["properties"], each["geometry"]["coordinates"]) for each in features]

    def _named_points(self, name: str) -> dict[str, list[float]]:
        return {
            properties["name"]: self._spot(map_point(*position)).at
            for properties, position in self._features(name)
        }

    def _valleys(self) -> dict[str, dict[str, Any]]:
        valleys = {}
        for properties, rings in self._features("valleys"):
            spots = self._spots([map_point(*position) for position in rings[0]], 3)
            valleys[properties["name"]] = {
                "visible": path(spots, only_visible=True),
                "area": path(spots, closed=True),
                "center": Spot(
                    sum(spot.x for spot in spots) / len(spots),
                    sum(spot.y for spot in spots) / len(spots),
                    True,
                ).at,
            }
        return valleys

    def _road(self) -> list[dict[str, Any]]:
        road = []
        for _, positions in self._features("road"):
            spots = self._spots([map_point(*position) for position in positions], 2)
            road.append(
                {
                    "line": path(spots),
                    "visible": path(spots, only_visible=True),
                    "start": spots[0].at,
                    "end": spots[-1].at,
                }
            )
        return road

    def all(self) -> dict[str, Any]:
        """Positions and SVG paths, in units of a thousandth of the picture's width."""
        names = [(name, self._spot((x, y))) for name, x, y in self._json("names.json")]
        first = {name: spot for name, spot in reversed(names)}
        castles = self._named_points("castles")
        return {
            "river": path(self._spots(self._json("river.json"), 3), only_visible=True),
            "names": "".join(f"M{s.x:.1f} {s.y:.1f}h0" for _, s in names if s.visible),
            "towns": {name: first[name].at for name in TOWNS},
            "valleys": self._valleys(),
            "summits": {
                properties["name"]: {
                    "at": self._spot(map_point(*position)).at,
                    "height": properties["height"],
                }
                for properties, position in self._features("summits")
            },
            "legends": self._named_points("legends"),
            "road": self._road(),
            "castles": castles,
            "sightlines": [[*castles[a], *castles[b]] for a, b in self._json("sightlines.json")],
        }
