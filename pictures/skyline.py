"""Draws what one sees around each of the five places of the hours page, into src/pictures/hours/.

`<place>.webp` shows the mountains from bearing 35° to 325° with a transparent sky. `<place>.json`
holds `top`, the angle of the upper edge of the picture in degrees, and `horizon`, the angle of the
skyline in hundredths of a degree at each tenth of a degree of those bearings. Bearings go clockwise
from true north.
"""

import json
import math
from collections.abc import Iterator
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

from lines import map_point
from sightlines import EARTH_RADIUS, REFRACTION
from valley import UNIT, blur

TERRAIN = Path(__file__).parent / "input" / "heights-16m.png"
OUTPUT = Path(__file__).parent.parent / "src" / "pictures" / "hours"

PLACES = {
    "aosta": (45.7372, 7.3205),
    "chatillon": (45.748858, 7.613516),
    "saint-vincent": (45.750386, 7.647884),
    "saint-pierre": (45.708609, 7.229251),
    "pallusieux": (45.770812, 6.985784),
}

CELL = 16  # metres between two cells of the terrain
# The earth's curve, which the air bends back in part.
CURVE = (1 - REFRACTION) / (2 * EARTH_RADIUS)
WEST, EAST = 35, 325  # degrees
LOWEST = -7  # degrees, the lower edge of the picture
PPD, FINE = 24, 48  # pixels per degree: of the picture and of the drawing
COARSE = 8  # pixels per degree of the map of how open the sky is
AZIMUTHS = range(50, 311, 10)  # where that map looks for ridges
LIGHT_AZIMUTH, LIGHT_ALTITUDE = math.radians(220), math.radians(76)
HAZE = np.array([0.955, 0.965, 0.98])
HOLE = np.float32(-1e12)  # outside the region, so low that no line of sight meets it


def sample(
    grid: np.ndarray, row: np.ndarray, column: np.ndarray, how: int = cv2.INTER_LINEAR
) -> np.ndarray:
    border = cv2.BORDER_CONSTANT if how == cv2.INTER_LINEAR else cv2.BORDER_REFLECT_101
    row, column = row.astype(np.float32), column.astype(np.float32)
    return cv2.remap(grid, column, row, how, borderMode=border, borderValue=float(HOLE))


def fill(picture: np.ndarray, known: np.ndarray) -> np.ndarray:
    """Every unknown cell takes the value of the nearest known one."""
    nearest = distance_transform_edt(~known, return_distances=False, return_indices=True)
    return picture[..., nearest[0], nearest[1]]


def slope(ground: np.ndarray, x: int, y: int) -> np.ndarray:
    """The rise of the ground for each metre, to the east with x = 1 and to the south with y = 1."""
    return cv2.Sobel(ground, cv2.CV_32F, x, y, scale=1 / 8) / CELL


class Terrain:
    def __init__(self, heights: Path) -> None:
        with Image.open(heights) as file:
            stored = np.asarray(file)
        metres = stored.astype(np.float32) / 10
        self.holed = np.where(stored > 0, metres, HOLE)
        self.ground = fill(metres, stored > 0)
        near, far = blur(self.ground, 0.6), blur(self.ground, 6)
        # The slopes that the light falls on: the fine ridges and the broad shape of a mountain.
        self.east = 0.68 * 1.2 * slope(near, 1, 0) + 0.32 * 1.5 * slope(far, 1, 0)
        self.south = 0.68 * 1.2 * slope(near, 0, 1) + 0.32 * 1.5 * slope(far, 0, 1)
        self.relief = np.clip((self.ground - blur(self.ground, 16)) / 300, -1, 1)


class Eye:
    def __init__(self, heights: np.ndarray, latitude: float, longitude: float) -> None:
        """`heights` is the terrain in metres."""
        x, y = map_point(longitude, latitude)
        self.row, self.column = y * UNIT / CELL, x * UNIT / CELL
        r, c = round(self.row), round(self.column)
        self.height = float(heights[r - 1 : r + 2, c - 1 : c + 2].max()) + 3
        # From the north of the grid to true north.
        self.turn = (longitude - 9) * math.sin(math.radians(latitude))

    def azimuths(self, ppd: int) -> np.ndarray:
        """The direction of each column of pixels, in radians from the north of the grid."""
        width = (EAST - WEST) * ppd
        return np.radians(WEST - self.turn + (np.arange(width) + 0.5) / ppd)


def ray_steps() -> np.ndarray:
    """The distances in metres at which a line of sight reads the ground."""
    steps, distance = [], 40.0
    while distance < 65_000:
        steps.append(distance)
        distance += max(4, distance * 0.0006)
    return np.array(steps)


def rays(
    terrain: Terrain, eye: Eye, steps: np.ndarray, ppd: int
) -> Iterator[tuple[int, np.ndarray, np.ndarray]]:
    """For a block of columns: the first one, where each step of each ray finds ground, and the
    steepest slope from the eye up to there."""
    azimuths = eye.azimuths(ppd)
    drop = (steps**2 * CURVE + eye.height)[:, None].astype(np.float32)
    inverse = (1 / steps)[:, None].astype(np.float32)
    for start in range(0, len(azimuths), 512):
        a = azimuths[start : start + 512]
        ground = sample(
            terrain.holed,
            eye.row - steps[:, None] * np.cos(a) / CELL,
            eye.column + steps[:, None] * np.sin(a) / CELL,
        )
        seen = ground > -1000
        slope = np.where(seen, (ground - drop) * inverse, -np.inf)
        yield start, seen, np.maximum.accumulate(slope, axis=0)


def view(terrain: Terrain, eye: Eye, top: int) -> tuple[np.ndarray, np.ndarray]:
    """The distance that each pixel of the drawing shows, 0 for the sky, and the angle of the
    skyline in each column, in degrees."""
    steps = ray_steps()
    width, height = (EAST - WEST) * FINE, (top - LOWEST) * FINE
    angles = top - (np.arange(height) + 0.5) / FINE
    wanted = np.tan(np.radians(angles[::-1])).astype(np.float32)
    distance = np.zeros((height, width), np.float32)
    skyline = np.empty(width)
    for start, seen, highest in rays(terrain, eye, steps, FINE):
        skyline[start : start + highest.shape[1]] = np.degrees(np.arctan(highest[-1]))
        last = np.maximum.accumulate(np.where(seen, np.arange(len(steps))[:, None], -1), axis=0)
        columns = np.ascontiguousarray(highest.T)
        for x, column in enumerate(columns):
            hit = np.searchsorted(column, wanted)
            hit = hit[hit < len(steps)]
            before = np.maximum(hit - 1, 0)
            known = (hit > 0) & (last[before, x] >= 0)
            e0 = np.degrees(np.arctan(column[before]))
            e1 = np.degrees(np.arctan(column[hit]))
            with np.errstate(invalid="ignore", divide="ignore"):
                part = np.clip((angles[::-1][: len(hit)] - e0) / (e1 - e0), 0, 1)
            d1, d0 = steps[hit], steps[np.maximum(last[before, x], 0)]
            # Between two steps on one slope the distance changes evenly; behind a ridge it jumps.
            near = known & (d1 - d0 < d1 * 0.0007 + 5)
            distance[height - len(hit) :, start + x] = np.where(
                near, d0 + (d1 - d0) * np.where(near, part, 0), d1
            )[::-1]
    return distance, skyline


def openness(terrain: Terrain, eye: Eye, distance: np.ndarray) -> np.ndarray:
    """How much of the sky each shown point sees: the mean over the ridges around it."""
    each = FINE // COARSE
    distance = distance[each // 2 :: each, each // 2 :: each]
    shown = distance > 0
    a = eye.azimuths(COARSE)
    row = (eye.row - np.cos(a) * distance / CELL)[shown].astype(np.float32)
    column = (eye.column + np.sin(a) * distance / CELL)[shown].astype(np.float32)

    def at(grid: np.ndarray, r: np.ndarray, c: np.ndarray) -> np.ndarray:
        # OpenCV wants less than 32,767 rows and columns.
        size = len(r)
        wide = -(-size // 1024) * 1024
        r, c = (np.pad(v, (0, wide - size)).reshape(-1, 1024) for v in (r, c))
        return sample(grid, r, c).ravel()[:size]

    base = at(terrain.ground, row, column) + np.float32(1.5)
    total = np.zeros(len(row))
    for azimuth in AZIMUTHS:
        turn = math.radians(azimuth - eye.turn)
        north, east = -math.cos(turn) / CELL, math.sin(turn) / CELL
        best = np.full(len(row), -1, np.float32)
        alive = np.arange(len(row))
        r, c, z, m = row, column, base, best
        step, d = 0, 30.0
        while d < 45_000 and len(alive):
            ground = at(terrain.holed, r + np.float32(d * north), c + np.float32(d * east))
            m = np.maximum(m, (ground - z - np.float32(d * d * CURVE)) / np.float32(d))
            if step % 8 == 7:
                # Drops the points whose ray has left the map, or has no ridge left to meet.
                rr, cc = r + d * north, c + d * east
                rows, columns = terrain.holed.shape
                keep = (rr >= 0) & (cc >= 0) & (rr < rows) & (cc < columns)
                if d > 2000:
                    keep &= z + d * m <= 4900
                best[alive] = m
                alive, r, c, z, m = (v[keep] for v in (alive, r, c, z, m))
            step += 1
            d = d * 1.035 + 6
        best[alive] = m
        total += np.sin(np.clip(np.arctan(best), 0, None))
    free = np.zeros(distance.shape, np.float32)
    free[shown] = 1 - total / len(AZIMUTHS)
    return fill(free, shown)


def draw(terrain: Terrain, eye: Eye) -> tuple[Image.Image, int, np.ndarray]:
    """The picture, the angle of its upper edge, and the horizon in hundredths of a degree."""
    rough = max(highest[-1].max() for _, _, highest in rays(terrain, eye, ray_steps(), 12))
    top = math.ceil(np.degrees(np.arctan(rough)) + 1.2)
    far, skyline = view(terrain, eye, top)
    height, width = far.shape
    a = eye.azimuths(FINE)
    row, column = eye.row - np.cos(a) * far / CELL, eye.column + np.sin(a) * far / CELL
    ground = (far > 0).astype(np.float32)
    x, y, relief = (
        sample(grid, row, column, cv2.INTER_CUBIC)
        for grid in (terrain.east, terrain.south, terrain.relief)
    )
    # The normal of the ground, turned to true north.
    up = 1 / np.sqrt(1 + x * x + y * y)
    turn = math.radians(eye.turn)
    east, north = -x * up, y * up
    east, north = (
        east * math.cos(turn) + north * math.sin(turn),
        -east * math.sin(turn) + north * math.cos(turn),
    )

    # A line where a ridge stands before ground that lies much farther, and haze with the distance.
    above = np.vstack([np.full((1, width), 1e6, np.float32), np.where(far[:-1] > 0, far[:-1], 1e6)])
    edge = np.clip((above / np.maximum(far, 1) - 1.03) / 0.25, 0, 1) * ground
    edge = cv2.dilate(edge.astype(np.float32), np.ones((2, 1)))
    ink = edge * np.clip(1 - (far - 3000) / 40_000, 0.35, 1) * np.clip((far - 2200) / 3500, 0, 1)
    haze = np.clip((far - 4000) / 38_000, 0, 1) ** 0.6 * 0.72

    size = width * PPD // FINE, height * PPD // FINE

    def small(picture: np.ndarray) -> np.ndarray:
        return cv2.resize(picture.astype(np.float32), size, interpolation=cv2.INTER_AREA)

    alpha = small(ground)
    east, north, up, ink, haze, relief, shown = (
        small(part * ground) / np.maximum(alpha, 1e-4)
        for part in (east, north, up, ink, haze, relief, far)
    )
    free = cv2.resize(openness(terrain, eye, far), size, interpolation=cv2.INTER_LINEAR)

    lit = np.clip(
        east * math.sin(LIGHT_AZIMUTH) * math.cos(LIGHT_ALTITUDE)
        + north * math.cos(LIGHT_AZIMUTH) * math.cos(LIGHT_ALTITUDE)
        + up * math.sin(LIGHT_ALTITUDE),
        0,
        1,
    )
    light = 0.6 * ((0.62 + 0.38 * up) * (0.55 + 0.45 * free) + 0.05 * relief) + 0.52 * lit
    # The contrast is set by the ground above the horizontal, apart from its extremes.
    level = top - (np.arange(size[1]) + 0.5) / PPD
    mountains = (alpha > 0.9) & (level[:, None] > 0.5) & (shown > 0)
    dark, bright = np.quantile(light[mountains], [0.03, 0.98])
    light = np.clip((light - dark) / (bright - dark), -0.25, 1.15)
    light = np.clip(0.55 + 0.42 * np.where(light > 0, np.maximum(light, 0) ** 0.9, light), 0, 1)
    color = np.stack([light * 0.985, light * 0.995, np.clip(light * 1.015, 0, 1)])
    color = color * (1 - haze) + HAZE[:, None, None] * haze
    # The clear pixels take the colour of the ground next to them, so that no rim shows.
    color = fill(np.clip(color * (1 - 0.5 * ink), 0, 1), alpha > 0.5)
    rgba = (np.clip(np.concatenate([color, alpha[None]]), 0, 1) * 255).round().astype(np.uint8)
    picture = Image.fromarray(np.ascontiguousarray(np.moveaxis(rgba, 0, -1)), "RGBA")

    bearings = WEST + np.arange((EAST - WEST) * 10 + 1) / 10
    horizon = np.interp(bearings, WEST + (np.arange(width) + 0.5) / FINE, skyline)
    return picture, top, np.round(horizon * 100).astype(int)


def write(terrain: Terrain, place: str, eye: Eye) -> None:
    picture, top, horizon = draw(terrain, eye)
    picture.save(OUTPUT / f"{place}.webp", quality=80, alpha_quality=100, method=6)
    content = json.dumps({"top": top, "horizon": horizon.tolist()}, separators=(",", ":"))
    (OUTPUT / f"{place}.json").write_text(content + "\n", encoding="utf-8")


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    terrain = Terrain(TERRAIN)
    for place, position in PLACES.items():
        write(terrain, place, Eye(terrain.holed, *position))


if __name__ == "__main__":
    main()
