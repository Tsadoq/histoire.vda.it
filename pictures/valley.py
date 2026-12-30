"""A white model of the Aosta Valley, seen at a slant from the south, in eight kinds of light."""

import math
from collections.abc import Iterator
from pathlib import Path
from typing import NamedTuple

import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

WIDTH, HEIGHT = 3000, 1940
UNIT = 88.352  # metres; the map is 1,000 units wide
CELL = 1000 * UNIT / WIDTH  # metres

# How the slanted view is laid out, in pixels of the uncropped picture.
ROW_STEP = 0.80
HEIGHT_SCALE = 0.046  # pixels per metre
LOWEST_GROUND = 280  # metres
TOP = 250
WALL = 72
VIEW_HEIGHT = int(TOP + HEIGHT * ROW_STEP + WALL + 20)
SIDE_MARGIN = 110
BOTTOM_MARGIN = 150

type Color = tuple[float, float, float]

PAPER: Color = (0.990, 1.002, 1.012)
CLOUD: Color = (0.975, 1.0, 1.02)
SUMMIT_RED = np.array([0.785, 0.063, 0.18], np.float32)
NIGHT_DARK = np.array([0.108, 0.13, 0.17], np.float32)
NIGHT_LIGHT = np.array([0.60, 0.65, 0.72], np.float32)
NIGHT_WALL: Color = (0.185, 0.215, 0.27)


class Light(NamedTuple):
    azimuth: float  # degrees
    altitude: float  # degrees
    weight: float


class View(NamedTuple):
    """What each pixel of the slanted picture shows; -1 where it shows nothing of the kind."""

    row: np.ndarray  # the row of the map
    wall: np.ndarray  # the depth on the side wall, from 0 at its top to 1


class Box(NamedTuple):
    top: int
    bottom: int
    left: int
    right: int


def picture_row(row: float, height: np.ndarray) -> np.ndarray:
    """Where ground of this height, on this row of the map, lies in the uncropped picture."""
    return TOP + row * ROW_STEP - (height - LOWEST_GROUND) * HEIGHT_SCALE


def blur(picture: np.ndarray, sigma: float) -> np.ndarray:
    return cv2.GaussianBlur(picture, (0, 0), sigma)


def tinted(brightness: np.ndarray, color: Color = PAPER) -> np.ndarray:
    return np.stack([brightness * part for part in color], -1)


def soft_light(azimuth: float, altitude: float) -> tuple[Light, ...]:
    return (
        Light(azimuth, altitude, 0.62),
        Light(azimuth - 45, 55, 0.20),
        Light(azimuth + 65, 60, 0.18),
    )


def shade(ground: np.ndarray, exaggeration: float, lights: tuple[Light, ...]) -> np.ndarray:
    east = cv2.Sobel(ground, cv2.CV_32F, 1, 0, scale=1 / 8) / CELL * exaggeration
    south = cv2.Sobel(ground, cv2.CV_32F, 0, 1, scale=1 / 8) / CELL * exaggeration
    steepness = 1 / np.sqrt(1 + east * east + south * south)
    total = np.zeros_like(ground)
    for light in lights:
        azimuth, altitude = np.radians(light.azimuth), np.radians(light.altitude)
        facing = (
            -east * np.sin(azimuth) * np.cos(altitude)
            + south * np.cos(azimuth) * np.cos(altitude)
            + np.sin(altitude)
        )
        total += light.weight * np.clip(facing * steepness, 0, 1)
    return total


def spans(start: np.ndarray, stop: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The columns and rows of the pixels from start to stop in every column."""
    length = np.maximum(stop - start, 0)
    column = np.repeat(np.arange(len(start)), length)
    first = np.repeat(np.cumsum(length) - length, length)
    return column, np.arange(len(column)) - first + start[column]


def cloud_waves() -> np.ndarray:
    """Metres above and below the mean level of the clouds, the same in every run."""
    random = np.random.default_rng(4)
    waves = np.zeros((HEIGHT, WIDTH), np.float32)
    for length, height in ((170, 70), (80, 38), (38, 18), (18, 8)):
        size = (int(HEIGHT / length) + 2, int(WIDTH / length) + 2)
        wave = random.normal(size=size).astype(np.float32)
        waves += height * cv2.resize(wave, (WIDTH, HEIGHT), interpolation=cv2.INTER_CUBIC)
    return waves


class Valley:
    def __init__(self, heights: Path) -> None:
        with Image.open(heights) as file:
            measured = np.asarray(file).astype(np.float32) / 10
        # Every cell outside the region takes the height of the nearest one inside.
        nearest = distance_transform_edt(
            measured == 0, return_distances=False, return_indices=True
        )
        self.raw = cv2.resize(
            measured[tuple(nearest)], (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA
        )
        self.ground = blur(self.raw, 1.5)
        self.broad = blur(self.ground, 9)
        self.ridges = np.clip((self.ground - blur(self.ground, 25)) / 900, -1, 1)
        self.inside = self._outline(measured)
        self.view = self.seen_from_south(self.ground)

        front = HEIGHT - 1 - np.argmax(self.inside[::-1], 0)
        front = np.where(self.inside.any(0), front, 0).astype(np.float32)
        self.wall_turn = np.tanh(np.gradient(blur(front[None], 5)[0]) * 0.9)

        self.day = np.clip(0.56 + 0.52 * self._soft(315, 42, 1.05, 1.9) + 0.10 * self.ridges, 0, 1)
        self.box = self._box(self.render(tinted(self.day)))

    @staticmethod
    def _outline(measured: np.ndarray) -> np.ndarray:
        region = (measured > 0).astype(np.uint8)
        _, label, stats, _ = cv2.connectedComponentsWithStats(region)
        largest = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
        region = (label == largest).astype(np.uint8)
        region = cv2.morphologyEx(region, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
        region = cv2.resize(
            region.astype(np.float32), (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA
        )
        return blur(region, 2.5) > 0.5

    @staticmethod
    def _box(picture: np.ndarray) -> Box:
        visible = picture[..., 3] > 0.012
        rows, columns = np.where(visible.any(1))[0], np.where(visible.any(0))[0]
        return Box(int(rows[0]), int(rows[-1]) + 1, int(columns[0]), int(columns[-1]) + 1)

    def _soft(self, azimuth: float, altitude: float, fine: float, broad: float) -> np.ndarray:
        lights = soft_light(azimuth, altitude)
        return 0.55 * shade(self.ground, fine, lights) + 0.45 * shade(self.broad, broad, lights)

    def seen_from_south(self, ground: np.ndarray) -> View:
        row = np.full((VIEW_HEIGHT, WIDTH), -1, np.float32)
        wall = np.full((VIEW_HEIGHT, WIDTH), -1, np.float32)
        # From the front row to the back one, each row shows only what rises above those before it.
        horizon = np.full(WIDTH, VIEW_HEIGHT)
        was_inside = np.zeros(WIDTH, bool)
        previous = np.zeros(WIDTH, np.float32)
        for index in range(HEIGHT - 1, -1, -1):
            inside = self.inside[index]
            top = picture_row(index, ground[index])
            start = np.ceil(top).astype(int)

            foot = TOP + index * ROW_STEP + WALL
            edge = inside & ~was_inside
            stop = np.minimum(horizon, math.floor(foot) + 1)
            x, y = spans(start, np.where(edge, stop, start))
            wall[y, x] = (y - top[x]) / (foot - top[x])

            x, y = spans(start, np.where(inside & was_inside, horizon, start))
            row[y, x] = index + (y - top[x]) / (previous[x] - top[x])

            horizon = np.where(inside, np.minimum(horizon, start), horizon)
            previous = np.where(inside, top, previous)
            was_inside = inside
        return View(row, wall)

    def render(
        self,
        texture: np.ndarray,
        view: View | None = None,
        *,
        wall_top: float = 0.93,
        wall_foot: float = 0.80,
        wall_color: Color = PAPER,
        shadow: bool = True,
    ) -> np.ndarray:
        """The uncropped picture as RGBA, its colours multiplied by the alpha."""
        view = view or self.view
        columns = np.tile(np.arange(WIDTH, dtype=np.float32), (VIEW_HEIGHT, 1))
        picture = cv2.remap(texture, columns, np.maximum(view.row, 0), cv2.INTER_LINEAR)
        wall = (
            wall_top
            + (wall_foot - wall_top) * np.clip(view.wall, 0, 1) ** 0.8
            + 0.05 * self.wall_turn[None]
        )
        picture = np.where((view.wall >= 0)[..., None], tinted(wall, wall_color), picture)
        solid = ((view.row >= 0) | (view.wall >= 0)).astype(np.float32)

        margins = (0, BOTTOM_MARGIN, SIDE_MARGIN, SIDE_MARGIN)
        picture = cv2.copyMakeBorder(picture, *margins, cv2.BORDER_CONSTANT, value=0)
        solid = cv2.copyMakeBorder(solid, *margins, cv2.BORDER_CONSTANT, value=0)
        alpha = solid
        if shadow:
            wide = blur(np.roll(solid, 60, 0), 45) * 0.24
            close = blur(np.roll(solid, 14, 0), 10) * 0.20
            alpha = solid + np.clip((wide + close) * (1 - solid), 0, 1)
        return np.concatenate([picture * solid[..., None], alpha[..., None]], -1)

    def _cast_shadow(self, azimuth: float, altitude: float) -> np.ndarray:
        """1 where a ridge hides the sun."""
        east, south = np.sin(np.radians(azimuth)), -np.cos(np.radians(azimuth))
        ground = cv2.resize(self.ground, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
        size = (ground.shape[1], ground.shape[0])
        fall = np.tan(np.radians(altitude)) * 2 * CELL
        ray = np.full_like(ground, -1e9)
        for distance in range(3, 690, 3):
            move = np.array([[1, 0, -east * distance], [0, 1, -south * distance]], np.float32)
            ridge = cv2.warpAffine(ground, move, size, borderValue=-1e9)
            ray = np.maximum(ray, ridge - distance * fall)
        hidden = np.clip((ray - ground) / 60, 0, 1).astype(np.float32)
        return blur(cv2.resize(hidden, (WIDTH, HEIGHT), interpolation=cv2.INTER_LINEAR), 2)

    def _sunlit(self, azimuth: float, altitude: float, strength: float) -> np.ndarray:
        shadow = self._cast_shadow(azimuth, altitude)
        lights = (Light(azimuth, altitude + 6, 0.86), Light(azimuth + 90, 70, 0.14))
        light = 0.6 * shade(self.ground, 1.15, lights) + 0.4 * shade(self.broad, 1.8, lights)
        return np.clip(
            0.50 + strength * light * (1 - 0.66 * shadow) - 0.08 * shadow + 0.06 * self.ridges,
            0,
            1,
        )

    def evening_light(self) -> np.ndarray:
        """The brightness of each cell of the map under the low sun of the evening."""
        return self._sunlit(262, 13, 0.78)

    def _summits(self) -> np.ndarray:
        """Everything above 4,000 metres in red."""
        high = np.clip((blur(self.raw, 0.8) - 3990) / 25, 0, 1)[..., None]
        red = SUMMIT_RED * (0.72 + 0.42 * self.day[..., None])
        return self.render(tinted(np.clip(self.day * 0.92 + 0.08, 0, 1)) * (1 - high) + high * red)

    def _night(self) -> np.ndarray:
        light = np.clip((self._soft(300, 30, 1.05, 1.8) - 0.12) * 1.15, 0, 1) ** 1.7
        texture = NIGHT_DARK + (NIGHT_LIGHT - NIGHT_DARK) * light[..., None]
        return self.render(
            texture,
            wall_top=1.0,
            wall_foot=0.62,
            wall_color=NIGHT_WALL,
            shadow=False,
        )

    def _clouds(self, level: float, waves: np.ndarray) -> np.ndarray:
        surface = level + waves
        above = self.ground - surface
        land = np.clip(above / 90, 0, 1)
        light = shade(blur(surface, 3), 2.6, soft_light(315, 42))
        shore = blur((above > 0).astype(np.float32), 7)
        cloud = np.clip(0.90 + 0.20 * (light - 0.66), 0, 1) - 0.05 * shore * (1 - land)
        texture = (
            tinted(np.clip(self.day * 0.86 - 0.02, 0, 1)) * land[..., None]
            + tinted(cloud, CLOUD) * (1 - land[..., None])
        )
        view = self.seen_from_south(np.maximum(self.ground, surface))
        return self.render(texture, view, wall_top=0.955, wall_foot=0.86, wall_color=CLOUD)

    def scenes(self) -> Iterator[tuple[str, np.ndarray]]:
        for name, picture in self._uncropped_scenes():
            yield name, picture[self.box.top : self.box.bottom, self.box.left : self.box.right]

    def _uncropped_scenes(self) -> Iterator[tuple[str, np.ndarray]]:
        yield "day", self.render(tinted(self.day))
        yield "morning", self.render(tinted(self._sunlit(98, 13, 0.78)))
        yield "noon", self.render(tinted(self._sunlit(180, 38, 0.50)))
        yield "evening", self.render(tinted(self.evening_light()))
        yield "summits", self._summits()
        waves = cloud_waves()
        yield "clouds-low", self._clouds(1500, waves)
        yield "clouds-high", self._clouds(2700, waves)
        yield "night", self._night()
