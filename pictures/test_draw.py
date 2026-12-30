import hashlib
import json
import os
import shutil
import subprocess
from itertools import pairwise
from pathlib import Path
from typing import NamedTuple

import numpy as np
import pytest
from PIL import Image
from scipy.ndimage import gaussian_filter
from skimage.metrics import structural_similarity

ROOT = Path(__file__).parent.parent
COMMITTED = ROOT / "src" / "pictures"
ACCEPTED = Path(__file__).parent / "accepted"
INPUT = Path(__file__).parent / "input"
SCENES = ["day", "morning", "noon", "evening", "summits", "clouds-low", "clouds-high", "night"]
FULL = (1000, 605)
HALF = (500, 302)
PICTURES = [
    f"{name}.{kind}"
    for name in [
        *(f"{scene}-{width}" for scene in SCENES for width in (1000, 1700)),
        "relief",
        "river",
    ]
    for kind in ("avif", "webp")
]


class Drawing(NamedTuple):
    result: subprocess.CompletedProcess[str]
    pictures: Path


def output(*command: str) -> str:
    # The variables of a git hook would make `git clone` write to the index of the hook's repository.
    env = {name: value for name, value in os.environ.items() if not name.startswith("GIT_")}
    return subprocess.run(
        command, cwd=ROOT, env=env, capture_output=True, text=True, check=True
    ).stdout


def new_clone(target: Path) -> None:
    output("git", "clone", "--quiet", str(ROOT), str(target))
    # Work that is not committed yet belongs to the clone too, unless git ignores it.
    changed = output("git", "diff", "--name-only", "-z", "HEAD")
    added = output("git", "ls-files", "--others", "--exclude-standard", "-z")
    for name in filter(None, (changed + added).split("\0")):
        if (ROOT / name).is_file():
            (target / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / name, target / name)
        else:
            (target / name).unlink(missing_ok=True)


def empty_home(folder: Path) -> dict[str, str]:
    """The environment with an empty home, so that nothing outside the clone can serve as input."""
    home = folder / "home"
    home.mkdir()
    env = os.environ | {
        "HOME": str(home),
        "UV_CACHE_DIR": output("uv", "cache", "dir").strip(),
        "UV_PYTHON_INSTALL_DIR": output("uv", "python", "dir").strip(),
    }
    env.pop("VIRTUAL_ENV", None)
    return env


def draw_in_new_clone(folder: Path, script: str) -> Drawing:
    clone = folder / "clone"
    new_clone(clone)
    pictures = clone / "src" / "pictures"
    # The finished pictures are committed; without this the tests could read those.
    shutil.rmtree(pictures, ignore_errors=True)
    result = subprocess.run(
        ["uv", "run", "python", script],
        cwd=clone,
        env=empty_home(folder),
        capture_output=True,
        text=True,
        timeout=600,
    )
    return Drawing(result, pictures)


@pytest.fixture(scope="session")
def drawing(tmp_path_factory: pytest.TempPathFactory) -> Drawing:
    return draw_in_new_clone(tmp_path_factory.mktemp("drawing"), "pictures/draw.py")


def on_grey(path: Path, size: tuple[int, int] | None = None) -> np.ndarray:
    """The picture on a page that shows both a white box and a missing shadow."""
    with Image.open(path) as file:
        picture = file.convert("RGBA")
    page = Image.new("RGBA", picture.size, "gray")
    page.alpha_composite(picture)
    return np.asarray(page.convert("RGB").resize(size or page.size, Image.Resampling.LANCZOS))


def likeness(one: np.ndarray, other: np.ndarray) -> float:
    return float(structural_similarity(one, other, channel_axis=2 if one.ndim == 3 else None))


def assert_same_picture(
    now: Path, committed: Path, compared_at: tuple[int, int] | None = None
) -> None:
    """A picture drawn again and the committed one, which Linux and a Mac may encode a bit apart.

    `compared_at` is the size for the likeness: a smaller one evens out the finest grain.
    """
    one, other = on_grey(now), on_grey(committed)
    assert one.shape == other.shape
    assert likeness(on_grey(now, compared_at), on_grey(committed, compared_at)) >= 0.988
    # Likeness hardly sees a small fault, such as a change of tint.
    difference = one.astype(float) - other
    assert gaussian_filter(np.abs(difference), (4, 4, 0)).max() < 20
    assert np.abs(difference.mean((0, 1))).max() < 1.5


def drawn(drawing: Drawing, name: str) -> Path:
    path = drawing.pictures / name
    assert path.is_file(), f"{name} was not drawn: {drawing.result.stderr[-2000:]}"
    return path


def test_command_runs_in_a_new_clone(drawing: Drawing) -> None:
    assert drawing.result.returncode == 0, drawing.result.stderr[-2000:]


# Two lossy files of one drawing differ in their finest grain, which half the size evens out.
@pytest.mark.parametrize(
    ("kind", "size", "compared_at"),
    [
        ("webp", FULL, FULL),
        ("avif", FULL, HALF),
        ("webp", (1700, 1028), HALF),
        ("avif", (1700, 1028), HALF),
    ],
    ids=["1000.webp", "1000.avif", "1700.webp", "1700.avif"],
)
@pytest.mark.parametrize("scene", SCENES)
def test_valley_picture_is_the_accepted_one(
    drawing: Drawing, scene: str, kind: str, size: tuple[int, int], compared_at: tuple[int, int]
) -> None:
    path = drawn(drawing, f"{scene}-{size[0]}.{kind}")
    with Image.open(path) as picture:
        assert (picture.format, picture.size) == (kind.upper(), size)

    now = on_grey(path, compared_at)
    alike = {
        name: likeness(now, on_grey(ACCEPTED / f"{name}.webp", compared_at)) for name in SCENES
    }
    # Day and summits are 0.98 alike, so the limit alone would let one pass for the other.
    assert max(alike, key=alike.__getitem__) == scene, alike
    assert alike[scene] >= 0.97

    # Likeness hardly sees a small fault, such as a summit without its red, or a change of tint.
    difference = on_grey(path, FULL).astype(float) - on_grey(ACCEPTED / f"{scene}.webp")
    assert gaussian_filter(np.abs(difference), (4, 4, 0)).max() < 20
    assert np.abs(difference.mean((0, 1))).max() < 1.5


def test_lines_and_points_are_the_accepted_ones(drawing: Drawing) -> None:
    # The hash of src/pictures/lines.json; it changes only when the lines are meant to change.
    accepted = "1972309151c08776e4f842ea9d2a988b6aa792693deffe1c9effa3f5baa03449"

    assert hashlib.sha256(drawn(drawing, "lines.json").read_bytes()).hexdigest() == accepted


@pytest.mark.parametrize(("kind", "limit"), [("avif", 0.98), ("webp", 0.977)])
def test_relief_is_sharp(drawing: Drawing, kind: str, limit: float) -> None:
    with Image.open(drawn(drawing, f"relief.{kind}")) as picture:
        relief = picture.convert("L")
    with Image.open(INPUT / "relief.jpg") as picture:
        source = picture.convert("L").resize((2560, 1722), Image.Resampling.LANCZOS)

    assert relief.size == source.size
    assert likeness(np.asarray(relief), np.asarray(source)) >= limit


def test_relief_for_the_map_is_small_and_grey(drawing: Drawing) -> None:
    path = drawn(drawing, "relief.avif")

    assert path.stat().st_size <= 90_000
    with Image.open(path) as picture:
        assert picture.mode == "L"


@pytest.mark.parametrize("kind", ["avif", "webp"])
def test_river_picture_is_bright_along_the_river(drawing: Drawing, kind: str) -> None:
    with Image.open(drawn(drawing, f"river.{kind}")) as picture:
        river = np.asarray(picture.convert("L"))

    assert river.shape == (1453, 2160)
    course = json.loads((INPUT / "river.json").read_text(encoding="utf-8"))
    course += [((x0 + x1) / 2, (y0 + y1) / 2) for (x0, y0), (x1, y1) in pairwise(course)]
    # The picture has two pixels for each map unit and a margin of 40 units.
    assert min(river[int((y + 40) * 2), int((x + 40) * 2)] for x, y in course) >= 230
    # The share of the picture that the river covers, so neither thinner nor wider.
    assert (river > 30).mean() == pytest.approx(0.0131, rel=0.1)


@pytest.mark.parametrize("name", PICTURES)
def test_committed_picture_is_the_drawn_one(drawing: Drawing, name: str) -> None:
    now, committed = on_grey(drawn(drawing, name)), on_grey(COMMITTED / name)

    assert now.shape == committed.shape
    # Encoders round differently on Linux and on a Mac: 0.991. Day and summits reach 0.986.
    assert likeness(now, committed) >= 0.988


def test_committed_lines_are_the_drawn_ones(drawing: Drawing) -> None:
    assert (COMMITTED / "lines.json").read_bytes() == drawn(drawing, "lines.json").read_bytes()
