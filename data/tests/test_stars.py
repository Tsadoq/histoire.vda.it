import json
import math
from pathlib import Path

from stars import chosen

STARS = Path(__file__).parents[2] / "src" / "hours" / "stars.json"

Star = tuple[float, float, float]


def in_threes(numbers: list[float]) -> list[Star]:
    """The star file holds right ascension, declination and magnitude in a row, in degrees."""
    assert len(numbers) % 3 == 0
    return list(zip(numbers[::3], numbers[1::3], numbers[2::3]))


def magnitudes_near(stars: list[Star], ascension: float, declination: float) -> list[float]:
    """Of the stars within half a degree of a place in the sky."""
    narrowing = math.cos(math.radians(declination))
    return [
        magnitude
        for right, up, magnitude in stars
        if math.hypot((right - ascension) * narrowing, up - declination) < 0.5
    ]


def test_the_sky_is_complete_and_has_no_doubles() -> None:
    stars = in_threes(json.loads(STARS.read_text(encoding="utf-8")))
    assert len(stars) == 832
    # Each has a companion of its own in the catalogue, bright enough to be drawn.
    assert magnitudes_near(stars, 79.2, 46.0) == [0.08], "Capella"
    assert magnitudes_near(stars, 113.6, 31.9) == [1.58], "Castor"
    # Sirius, at -1.44, is the brightest star of the night.
    assert min(magnitude for _, _, magnitude in stars) > -2, "the Sun"
    # A nova that some catalogues list at its brightest, which the eye sees once in a lifetime.
    assert magnitudes_near(stars, 239.9, 25.9) == [], "T Coronae Borealis"


def row(id: int, hip: str, ra: str, dec: str, mag: str, comp_primary: int) -> dict[str, str]:
    """A row of HYG as `csv.DictReader` gives it, with the columns that count: `ra` is in hours."""
    return {
        "id": str(id),
        "hip": hip,
        "ra": ra,
        "dec": dec,
        "mag": mag,
        "comp_primary": str(comp_primary),
    }


def test_the_rules_do_what_they_say() -> None:
    rows = [
        # The Sun. It has no `hip` in HYG; with one here, only the rule on row 0 drops it.
        row(0, "1", "0.0", "0.0", "-26.7", 0),
        # Just bright enough, and north of -46 only before rounding.
        row(1, "27989", "5.919529", "-45.96", "4.60", 1),
        # Just too faint.
        row(2, "2", "6.0", "20.0", "4.61", 2),
        # Not above -46.
        row(3, "3", "7.0", "-46.0", "2.00", 3),
        # No `hip`, and alone.
        row(4, "", "8.0", "10.0", "2.00", 4),
        # Castor: the `hip` row already holds the light of the group.
        row(36744, "36850", "7.576634", "31.888276", "1.58", 36744),
        row(118485, "", "7.576827", "31.890520", "2.85", 36744),
        row(118486, "", "7.577060", "31.870335", "9.07", 36744),
        # A pair without `hip`, each too faint and together bright enough; the second is brighter.
        row(5, "", "11.303118", "31.528783", "5.20", 5),
        row(6, "", "11.321700", "31.724800", "5.00", 5),
    ]

    # Degrees to 0.1 and magnitudes to 0.01, as the licence note says.
    assert sorted(in_threes(chosen(rows))) == [
        (88.8, -46.0, 4.6),
        (113.6, 31.9, 1.58),
        (169.8, 31.7, 4.34),
    ]
