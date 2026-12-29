import time
import zlib
from pathlib import Path

import build
import heights
import numpy as np
import pytest
from PIL import Image

EXPECTED = Path(__file__).parents[2] / "tests" / "component" / "heights.png"


def write_heights(output: Path) -> bytes:
    [step] = [step for step in build.STEPS if step.__module__ == "heights"]
    step({}, output)
    return (output / "heights.bin").read_bytes()


def test_the_file_is_small_and_the_same_in_each_build(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = write_heights(tmp_path)
    tomorrow = time.time() + 86_400
    monkeypatch.setattr(time, "time", lambda: tomorrow)
    assert len(first) < 170_000
    assert write_heights(tmp_path) == first


def test_the_heights_are_those_of_the_reference_picture(tmp_path: Path) -> None:
    red, green, _ = np.moveaxis(np.asarray(Image.open(EXPECTED)).astype(int), 2, 0)
    assert write_heights(tmp_path) == heights.packed(red * 256 + green)


def test_packing_follows_the_format_that_the_browser_reads() -> None:
    grid = np.array([[1, 300, 299, 0, 4000], [2000, 1990, 0, 310, 320]], np.uint16)
    # `tests/unit/heights.test.ts` reads the same bytes.
    content = bytes.fromhex(
        "0500 0200"  # columns, rows
        "eec0"  # inside the region
        "02560100ea 9e69001dd5"  # low bytes
        "000200001c 0f02000d1c"  # high bytes
    )
    assert zlib.decompress(heights.packed(grid), wbits=zlib.MAX_WBITS + 16) == content


def test_a_difference_too_large_for_the_format_stops_the_build() -> None:
    with pytest.raises(ValueError, match="16 bits"):
        heights.packed(np.array([[32_768]], np.uint16))
