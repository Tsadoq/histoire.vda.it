import hashlib
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

TERRAIN = Path(__file__).parent / "input" / "heights-16m.png"

# Row and column on the grid of 16 m, which starts at the upper left corner of the map.
PIAZZA_CHANOUX = (1717, 2519)  # in Aosta, 45.7372° N 7.3205° E
MONT_EMILIUS = (2128, 2824)  # the highest cell of the summit

# SHA-256 of all cells of the archive, row after row, each in 2 bytes, the low byte first.
ARCHIVE = "a9f372da2b7d230a3a2ecd4794c3917423c76462e6327bada87ac8ecea6011e3"


def test_the_picture_is_the_terrain() -> None:
    with Image.open(TERRAIN) as file:
        stored = np.asarray(file)

    assert stored.shape == (3570, 5522)
    metres = stored / 10
    assert metres.min() == pytest.approx(0, abs=0.1)  # outside the region
    assert metres.max() == pytest.approx(4809.6, abs=0.1)
    assert metres[PIAZZA_CHANOUX] == pytest.approx(581.9, abs=0.1)
    assert metres[MONT_EMILIUS] == pytest.approx(3557.6, abs=0.1)
    # The lines above look at few cells; a lossy copy can differ in any other one.
    assert hashlib.sha256(stored.tobytes()).hexdigest() == ARCHIVE
