"""The ground of the flight, `src/flight/ground.bin`, made by the scripts of this folder."""

import gzip
import json
import math
import shutil
import subprocess
from collections.abc import Iterator
from pathlib import Path
from typing import NamedTuple

import numpy as np
import pytest
from PIL import Image
from test_draw import COMMITTED, ROOT, assert_same_picture, empty_home, new_clone

import skyline

# What makes the files of the flight again, in this order, from the root of the repository.
COMMANDS = [
    ["uv", "run", "python", "pictures/tin.py", "0.03", "0.3", "70", "130"],
    ["uv", "run", "python", "pictures/encode.py"],
    ["node", "pictures/finish.ts"],
    ["node", "pictures/tex.ts"],
]
FILES = ["ground.bin", "light.avif", "meta.json"]
FLIGHT = ROOT / "src" / "flight"

# The triangles as the page builds them: from the columns and rows of the points, with delaunator.
TRIANGULATE = """
import Delaunator from 'delaunator';
import { readFileSync } from 'node:fs';
const points = new Float64Array(new Uint8Array(readFileSync(0)).buffer);
const { triangles } = new Delaunator(points);
process.stdout.write(new Uint8Array(triangles.buffer, triangles.byteOffset, triangles.byteLength));
"""


class Run(NamedTuple):
    result: subprocess.CompletedProcess[str]
    files: Path


@pytest.fixture(scope="module")
def new_run(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Run]:
    """One run of all the commands in a new clone, which stops at the first one that fails."""
    folder = tmp_path_factory.mktemp("ground")
    clone = folder / "clone"
    new_clone(clone)
    files = clone / "src" / "flight"
    # The finished files are committed; without this the test could read those.
    for name in FILES:
        (files / name).unlink(missing_ok=True)
    (clone / "node_modules").symlink_to(ROOT / "node_modules")

    env = empty_home(folder)
    for command in COMMANDS:
        result = subprocess.run(
            command, cwd=clone, env=env, capture_output=True, text=True, timeout=600
        )
        if result.returncode != 0:
            break
    yield Run(result, files)
    shutil.rmtree(folder)


def made(run: Run, name: str) -> Path:
    assert run.result.returncode == 0, f"{run.result.args}: {run.result.stderr[-2000:]}"
    path = run.files / name
    assert path.is_file(), f"the run did not make {name}"
    return path


def unpack(path: Path) -> tuple[np.ndarray, np.ndarray]:
    """The column, row and metres of each point, and the triangles that the page draws."""
    packed = gzip.decompress(path.read_bytes())
    count = int.from_bytes(packed[:4], "little")
    # Three columns, each the steps from one point to the next: all low bytes, then all high bytes.
    low_high = np.frombuffer(packed, np.uint8, 6 * count, 4).reshape(3, 2, count).astype(np.int64)
    steps = low_high[:, 0] | low_high[:, 1] << 8
    points = np.where(steps & 1, -(steps + 1) // 2, steps // 2).cumsum(axis=1)

    result = subprocess.run(
        ["node", "--input-type=module", "-e", TRIANGULATE],
        cwd=ROOT,
        input=points[:2].T.astype(np.float64).tobytes(),
        capture_output=True,
    )
    assert result.returncode == 0, result.stderr.decode()[-2000:]
    triangles = np.frombuffer(result.stdout, np.uint32).reshape(-1, 3)
    # One bit for each triangle, the lowest first: whether it lies inside the region.
    bits = np.frombuffer(packed, np.uint8, offset=4 + 6 * count)
    assert len(bits) == (len(triangles) + 7) // 8
    inside = np.unpackbits(bits, count=len(triangles), bitorder="little")
    return points, triangles[inside == 1]


@pytest.fixture(scope="module")
def eye() -> skyline.Eye:
    """The eye in Aosta, as the skyline pictures have it."""
    with Image.open(skyline.TERRAIN) as file:
        metres = np.asarray(file).astype(np.float32) / 10
    return skyline.Eye(metres, *skyline.PLACES["aosta"])


def horizon_of(
    points: np.ndarray, triangles: np.ndarray, eye: skyline.Eye, bearings: np.ndarray
) -> np.ndarray:
    """The angle in degrees of the highest ground at each bearing from true north."""
    column, row, metres = points
    east = (column - eye.column) * skyline.CELL
    north = (eye.row - row) * skyline.CELL
    up = metres - eye.height - (east**2 + north**2) * skyline.CURVE
    # A triangle is flat, so it reaches its highest angle on one of its sides.
    sides = triangles[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2)
    first, second = np.unique(np.sort(sides, axis=1), axis=0).T

    horizon = np.empty(len(bearings))
    for i, azimuth in enumerate(np.radians(bearings - eye.turn)):
        # How far each point lies to one side of the line of sight, and how far along it.
        aside = east * math.cos(azimuth) - north * math.sin(azimuth)
        along = east * math.sin(azimuth) + north * math.cos(azimuth)
        crossed = (aside[first] < 0) != (aside[second] < 0)
        a, b = first[crossed], second[crossed]
        share = aside[a] / (aside[a] - aside[b])
        distance = along[a] + share * (along[b] - along[a])
        height = up[a] + share * (up[b] - up[a])
        ahead = distance > 0
        horizon[i] = np.degrees(np.arctan2(height[ahead], distance[ahead])).max()
    return horizon


def test_ground_can_be_made_again(new_run: Run) -> None:
    ground, light, meta = (made(new_run, name) for name in FILES)
    points, triangles = unpack(ground)

    assert 40_000 <= points.shape[1] <= 42_000

    # The files in the repository are the ones that the scripts make now.
    committed_points, committed_triangles = unpack(FLIGHT / "ground.bin")
    now, committed = (set(zip(*each.tolist())) for each in (points, committed_points))
    # Linux and a Mac may choose a few points differently; a tenth more tolerance moves a tenth.
    assert len(now & committed) >= 0.97 * max(len(now), len(committed))
    assert len(triangles) == pytest.approx(len(committed_triangles), rel=0.01)

    # At half its size: at full size, rounding in the last digits of the light can cost 0.012.
    assert_same_picture(light, FLIGHT / "light.avif", compared_at=(1024, 662))

    values, committed_values = (
        json.loads(path.read_text(encoding="utf-8")) for path in (meta, FLIGHT / "meta.json")
    )
    assert values.keys() == committed_values.keys()
    for key, value in committed_values.items():
        assert values[key] == pytest.approx(value), key

    # What the page downloads for the flight stays small.
    for folder in (new_run.files, FLIGHT):
        assert sum((folder / name).stat().st_size for name in FILES[:2]) <= 200_000


@pytest.mark.parametrize("source", ["repository", "new run"])
def test_ground_is_true_where_it_matters(
    request: pytest.FixtureRequest, eye: skyline.Eye, source: str
) -> None:
    if source == "repository":
        ground = FLIGHT / "ground.bin"
        meta_file = ground.with_name("meta.json")
        assert ground.is_file(), "src/flight/ground.bin is not in the repository"
    else:
        run = request.getfixturevalue("new_run")
        ground, meta_file = made(run, "ground.bin"), made(run, "meta.json")

    # The page looks at the ground from where `meta.json` says.
    meta = json.loads(meta_file.read_text(encoding="utf-8"))
    assert meta["e"] == pytest.approx([eye.column * skyline.CELL, eye.row * skyline.CELL], abs=1)
    assert meta["z0"] == pytest.approx(eye.height, abs=0.1)
    assert meta["conv"] == pytest.approx(eye.turn, abs=0.01)

    content = json.loads((COMMITTED / "hours" / "aosta.json").read_text(encoding="utf-8"))
    # `horizon` holds hundredths of a degree at each tenth of a degree from the western edge.
    tenths = np.arange((75 - skyline.WEST) * 10, (220 - skyline.WEST) * 10 + 1)
    bearings = skyline.WEST + tenths / 10
    expected = np.array(content["horizon"])[tenths] / 100

    off = np.abs(horizon_of(*unpack(ground), eye, bearings) - expected)

    worst = off.argmax()
    assert off[worst] <= 0.1, f"{off[worst]:.3f}° at bearing {bearings[worst]}"
