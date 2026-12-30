"""Writes the five places from which the hours page shows the mountains, and the peaks on their skylines."""

import json
import math
from pathlib import Path
from typing import Any, NamedTuple

import numpy as np
from PIL import Image

import names
from lines import map_point
from skyline import CELL, CURVE, EAST, OUTPUT, PLACES, TERRAIN, WEST, Eye
from valley import UNIT

SUMMIT = 100  # metres; ground this close to a peak is part of it and does not hide it
TOLERANCE = 0.1  # degrees by which the ground may rise above a peak that still counts as seen
OTHERS = 3  # at least so many other peaks for each place
# Degrees below the horizon of its picture at which an hour peak may still lie. Beyond it the name
# leaves the ridge, and the page can say "above" while the sun is behind the mountains.
BELOW_THE_RIDGE = 1


class Viewpoint(NamedTuple):
    # Each with the hour in its name, in sun time, and in the order in which the sun passes them.
    hour_peaks: list[tuple[int, str]]
    # Named first, in this order; the highest visible peaks fill up to three.
    others: list[str]


VIEWPOINTS = {
    "aosta": Viewpoint(
        [(10, "vda-01160"), (11, "vda-00156")],
        ["vda-01435", "vda-01645", "vda-01206", "vda-01177", "vda-01441"],
    ),
    "chatillon": Viewpoint(
        [(12, "vda-00124")],
        ["vda-01160", "vda-01206", "vda-00189", "vda-01177", "vda-00880"],
    ),
    "saint-vincent": Viewpoint(
        [(14, "vda-00124")],
        ["vda-01160", "vda-00189", "vda-01559"],
    ),
    "saint-pierre": Viewpoint(
        [(12, "vda-00174")],
        ["vda-01160", "vda-01645", "vda-01459", "vda-01206"],
    ),
    "pallusieux": Viewpoint(
        [(15, "vda-01152")],
        ["vda-01119", "vda-01173", "vda-01130", "vda-01753", "vda-01157"],
    ),
}


class Sight(NamedTuple):
    """Where a peak lies from a standpoint, in degrees; the bearing goes clockwise from true north."""

    bearing: float
    angle: float
    hidden: bool  # by ground in front of it


def sight(terrain: np.ndarray, eye: Eye, place: names.Place) -> Sight | None:
    """The peak as the eye has it, or None for a peak outside the terrain."""
    if not place["coordinates"]:
        return None
    x, y = map_point(place["coordinates"]["lon"], place["coordinates"]["lat"])
    top = names.height_at(terrain, x, y, CELL)
    if not top:
        return None
    south, east = y * UNIT / CELL - eye.row, x * UNIT / CELL - eye.column
    distance = math.hypot(south, east) * CELL

    def angle(ground: Any, way: Any) -> Any:
        return np.degrees(np.arctan((ground - eye.height - way**2 * CURVE) / way))

    way = np.arange(CELL, distance - SUMMIT, CELL)
    ground = terrain[
        (eye.row + south * way / distance).round().astype(int),
        (eye.column + east * way / distance).round().astype(int),
    ]
    seen = float(angle(top, distance))
    return Sight(
        (math.degrees(math.atan2(east, -south)) + eye.turn) % 360,
        seen,
        bool(np.any(angle(ground / 10, way) > seen + TOLERANCE)),
    )


def horizon_at(horizon: list[int], bearing: float) -> float:
    """The angle of the skyline of a picture at a bearing, in degrees."""
    return float(np.interp(bearing, np.linspace(WEST, EAST, len(horizon)), horizon)) / 100


def write_hours(dataset: dict[str, Any], output: Path) -> None:
    with Image.open(names.TERRAIN) as picture:
        coarse = np.array(picture)
    with Image.open(TERRAIN) as picture:
        terrain = np.array(picture)
    metres = terrain.astype(np.float32) / 10
    places = {place["id"]: place for place in dataset["places"]}

    def height(place: names.Place) -> int:
        """The one on the card of the names page."""
        return names.position(place, coarse)["height"]

    def peak(place: names.Place, seen: Sight, horizon: list[int]) -> dict[str, Any]:
        return {
            "id": place["id"],
            "name": place["toponym"],
            "height": height(place),
            "bearing": round(seen.bearing, 2),
            # The highest cells around a peak can reach just above the horizon that the picture has.
            "angle": round(min(seen.angle, horizon_at(horizon, seen.bearing)), 2),
        }

    def shown(eye: Eye, place: names.Place) -> Sight | None:
        """The sight of a peak that the picture shows."""
        seen = sight(terrain, eye, place)
        if seen and not seen.hidden and WEST <= seen.bearing <= EAST:
            return seen
        return None

    def hour_peak(name: str, eye: Eye, id: str, horizon: list[int]) -> dict[str, Any]:
        place = places.get(id)
        seen = place and sight(terrain, eye, place)
        if (
            not seen
            or not WEST <= seen.bearing <= EAST
            or seen.angle < horizon_at(horizon, seen.bearing) - BELOW_THE_RIDGE
        ):
            raise SystemExit(
                f"The hours page needs the peak {id}, with its position, on the skyline of {name}."
            )
        return peak(place, seen, horizon)

    def others(viewpoint: Viewpoint, eye: Eye, horizon: list[int]) -> list[dict[str, Any]]:
        chosen = []
        for id in viewpoint.others:
            if id in places and (seen := shown(eye, places[id])):
                chosen.append(peak(places[id], seen, horizon))
        if len(chosen) >= OTHERS:
            return chosen

        # Then the highest that the picture shows.
        named = {*viewpoint.others, *(id for _, id in viewpoint.hour_peaks)}
        rest = [
            place
            for place in dataset["places"]
            if (place["type"], place["subtype"]) == ("mountain", "peak")
            and place["coordinates"]
            and place["id"] not in named
        ]
        for place in sorted(rest, key=height, reverse=True):
            if seen := shown(eye, place):
                chosen.append(peak(place, seen, horizon))
                if len(chosen) == OTHERS:
                    break
        return chosen

    folder = output / "hours"
    folder.mkdir(exist_ok=True)
    for name, viewpoint in VIEWPOINTS.items():
        skyline = json.loads((OUTPUT / f"{name}.json").read_text(encoding="utf-8"))
        horizon = skyline["horizon"]
        latitude, longitude = PLACES[name]
        eye = Eye(metres, latitude, longitude)
        content = {
            "id": name,
            "latitude": latitude,
            "longitude": longitude,
            "hourPeaks": [
                {**hour_peak(name, eye, id, horizon), "hour": hour}
                for hour, id in viewpoint.hour_peaks
            ],
            "others": others(viewpoint, eye, horizon),
            **skyline,
        }
        text = json.dumps(content, ensure_ascii=False, separators=(",", ":"))
        (folder / f"{name}.json").write_text(text + "\n", encoding="utf-8")
