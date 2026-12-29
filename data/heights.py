"""Packs the ground heights that the 3D map draws; `src/map/heights.ts` reads them."""

import struct
import zlib
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

TERRAIN = Path(__file__).resolve().parent.parent / "pictures" / "input" / "heights-32m.png"
COLUMNS, ROWS = 690, 446


def write_heights(dataset: dict[str, Any], output: Path) -> None:
    with Image.open(TERRAIN) as file:
        metres = averaged(np.asarray(file))
    (output / "heights.bin").write_bytes(packed(metres))


def averaged(terrain: np.ndarray) -> np.ndarray:
    """The mean height around each cell in whole metres, from decimetres; 0 is outside the region."""
    height, width = terrain.shape
    metres = np.zeros((ROWS, COLUMNS), np.uint16)
    for row in range(ROWS):
        y = row * (height - 1) // (ROWS - 1)
        for column in range(COLUMNS):
            x = column * (width - 1) // (COLUMNS - 1)
            window = terrain[max(0, y - 2) : y + 3, max(0, x - 2) : x + 3]
            inside = window[window > 0]
            if inside.size > 0.34 * window.size:
                metres[row, column] = np.round((inside / np.float32(10)).mean())
    return metres


def packed(metres: np.ndarray) -> bytes:
    """Gzip of columns and rows (16 bits, little-endian), a bit for each cell that is 1 inside the
    region, the low bytes of all differences and then the high bytes of all differences. A cell's
    difference is from left + upper - upper-left, with the sign in the lowest bit."""
    rows, columns = metres.shape
    inside = metres > 0
    # An outside cell takes the predicted height, so that its difference is 0 and packs well.
    filled = np.zeros((rows + 1, columns + 1), np.int64)
    differences = np.zeros((rows, columns), np.int64)
    for row, column in np.ndindex(rows, columns):
        predicted = filled[row + 1, column] + filled[row, column + 1] - filled[row, column]
        if inside[row, column]:
            differences[row, column] = metres[row, column] - predicted
        filled[row + 1, column + 1] = predicted + differences[row, column]
    signed = np.where(differences < 0, -2 * differences - 1, 2 * differences)
    if signed.max() > 0xFFFF:
        raise ValueError("A difference between two heights does not fit into 16 bits.")

    content = b"".join(
        [
            struct.pack("<HH", columns, rows),
            np.packbits(inside).tobytes(),
            (signed & 0xFF).astype(np.uint8).tobytes(),
            (signed >> 8).astype(np.uint8).tobytes(),
        ]
    )
    # 16 + the window size asks zlib for gzip, without the time of the build.
    # The strategy for filtered data saves about 2,000 bytes here.
    gzip = zlib.compressobj(9, zlib.DEFLATED, 16 + zlib.MAX_WBITS, 9, zlib.Z_FILTERED)
    return gzip.compress(content) + gzip.flush()
