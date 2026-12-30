"""Writes the stars of the night sky on the hours page, from the HYG star database.

The file is kept in the repository, so `npm run data` does not run this: `uv run data/stars.py`.
"""

import csv
import gzip
import json
import math
from collections import defaultdict
from collections.abc import Iterable
from pathlib import Path
from urllib.request import urlopen

# HYG 4.4 by David Nash (astronexus), CC BY-SA 4.0: see `src/hours/stars.LICENSE.md`.
CATALOGUE = (
    "https://codeberg.org/astronexus/hyg/media/commit/"
    "53e3df311869e813ace5f1ad2ec4ce909f13256c/data/hyg/CURRENT/hyg_v44.csv.gz"
)
STARS = Path(__file__).resolve().parent.parent / "src" / "hours" / "stars.json"
FAINTEST = 4.6
# From the Aosta Valley, what is farther south never rises.
SOUTHERNMOST = -46


def chosen(rows: Iterable[dict[str, str]]) -> list[float]:
    """Right ascension, declination and magnitude of each star to draw, in a row and in degrees."""
    groups = defaultdict(list)
    for row in rows:
        # Row 0 is the Sun.
        if row["id"] != "0":
            groups[row["comp_primary"]].append(row)

    stars = []
    for group in groups.values():
        # A row with a Hipparcos number holds the light of its companions without one.
        numbered = [row for row in group if row["hip"]]
        if numbered:
            stars += [(row, float(row["mag"])) for row in numbered]
        elif len(group) > 1:
            light = sum(10 ** (-0.4 * float(row["mag"])) for row in group)
            brightest = min(group, key=lambda row: float(row["mag"]))
            stars.append((brightest, -2.5 * math.log10(light)))

    return [
        number
        for row, magnitude in stars
        if magnitude <= FAINTEST and float(row["dec"]) > SOUTHERNMOST
        # The catalogue gives right ascension in hours.
        for number in (
            round(float(row["ra"]) * 15, 1),
            round(float(row["dec"]), 1),
            round(magnitude, 2),
        )
    ]


def main() -> None:
    with urlopen(CATALOGUE, timeout=60) as answer:
        with gzip.open(answer, "rt", encoding="utf-8", newline="") as rows:
            stars = chosen(csv.DictReader(rows))
    STARS.write_text(json.dumps(stars, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(stars) // 3} stars written to {STARS}")


if __name__ == "__main__":
    main()
