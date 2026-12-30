import json
from pathlib import Path

import numpy as np
import pytest
from test_draw import (
    ACCEPTED,
    COMMITTED,
    Drawing,
    assert_same_picture,
    draw_in_new_clone,
    drawn,
)

PLACES = ["aosta", "chatillon", "saint-vincent", "saint-pierre", "pallusieux"]


@pytest.fixture(scope="module")
def skylines(tmp_path_factory: pytest.TempPathFactory) -> Drawing:
    drawing = draw_in_new_clone(tmp_path_factory.mktemp("skyline"), "pictures/skyline.py")
    return Drawing(drawing.result, drawing.pictures / "hours")


def heights(path: Path) -> tuple[int, np.ndarray]:
    """The angle of the upper edge in degrees, and the horizon in hundredths of a degree."""
    content = json.loads(path.read_text(encoding="utf-8"))
    assert content.keys() == {"top", "horizon"}
    return content["top"], np.array(content["horizon"])


@pytest.mark.parametrize("place", PLACES)
def test_horizon_is_the_accepted_one(skylines: Drawing, place: str) -> None:
    top, horizon = heights(drawn(skylines, f"{place}.json"))
    accepted_top, accepted = heights(ACCEPTED / f"{place}.json")

    assert skylines.result.returncode == 0, skylines.result.stderr[-2000:]
    assert top == accepted_top
    # One angle for each tenth of a degree from bearing 35 to 325.
    assert horizon.shape == accepted.shape == (2901,)
    assert np.abs(horizon - accepted).max() <= 5
    # A lower eye or no refraction moves many bearings by less than that. The right drawing differs
    # by 0.01° at a few of them.
    assert np.abs(horizon - accepted).mean() <= 0.1


@pytest.mark.parametrize("place", PLACES)
def test_committed_skyline_is_the_drawn_one(skylines: Drawing, place: str) -> None:
    assert_same_picture(drawn(skylines, f"{place}.webp"), COMMITTED / "hours" / f"{place}.webp")

    top, horizon = heights(drawn(skylines, f"{place}.json"))
    committed_top, committed_horizon = heights(COMMITTED / "hours" / f"{place}.json")
    assert top == committed_top
    # Linux and a Mac may round the last hundredth differently.
    assert np.abs(horizon - committed_horizon).max() <= 1
