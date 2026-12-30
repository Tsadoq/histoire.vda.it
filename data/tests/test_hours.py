import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import build
import names
import numpy as np
import pytest

PLACES = {
    "aosta": (45.7372, 7.3205),
    "chatillon": (45.748858, 7.613516),
    "saint-vincent": (45.750386, 7.647884),
    "saint-pierre": (45.708609, 7.229251),
    "pallusieux": (45.770812, 6.985784),
}
TESTA_DEL_RUTOR = "vda-01645"  # listed for Aosta and for Saint-Pierre

# A summit that stands 1° below the ridge as seen from Aosta, with ground
# between them, and at least as well hidden from the other four places.
BEHIND_THE_RIDGE = {"lat": 45.655, "lon": 7.3365}
# A knoll that Saint-Pierre sees 2.4° below its horizon, with nothing between them.
IN_FRONT_OF_THE_RIDGE = {"lat": 45.6896, "lon": 7.1678}
# Below the horizon and in full view, so that the angle is the one of the terrain. On a steep slope,
# 2.5 km from Saint-Pierre, where the highest of more cells would be 1° higher; and 42 km from
# Saint-Vincent, where the curve of the Earth counts.
ON_A_STEEP_SLOPE = {"lat": 45.7032, "lon": 7.2604}
FAR_AWAY = {"lat": 45.692, "lon": 7.1131}
# 64 m north of the terrain, where the terrain reaches its edge.
OFF_THE_MAP = {"lat": 45.9884, "lon": 7.56992}
# Hidden from Pallusieux, 1.41° and 0.83° below its horizon.
FAR_BELOW_THE_HORIZON = {"lat": 45.760465, "lon": 6.965128}
JUST_BELOW_THE_HORIZON = {"lat": 45.760749, "lon": 6.965299}
# At the bearing 31.8 from Aosta, outside the picture, and 0.03° below the horizon at its edge.
BESIDE_THE_PICTURE = {"lat": 45.792, "lon": 7.369}
# A slope in full view of Aosta at the bearing 17, outside the picture, which starts at 35.
NORTH_OF_THE_PICTURE = {"lat": 45.77, "lon": 7.335}
# Four spots at the edges of what counts as hidden from Aosta. Ground counts if it lies more than
# 100 m in front of the peak and rises more than 0.1° above it.
RISES_02_DEGREES = {"lat": 45.6813, "lon": 7.2712}
RISES_007_DEGREES = {"lat": 45.7127, "lon": 7.3519}
RISES_WITHIN_90_M_ONLY = {"lat": 45.7187, "lon": 7.3152}
RISES_AT_105_TO_140_M = {"lat": 45.681, "lon": 7.3889}


@pytest.fixture(scope="module")
def release(released: Callable[[str], Path]) -> dict[str, Any]:
    return json.loads(released("v1.1.0").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def peaks(release: dict[str, Any]) -> dict[str, Any]:
    """The release cut down to its peaks, and to the chapel that is listed for Saint-Vincent."""
    places = [
        place
        for place in release["places"]
        if (place["type"], place["subtype"]) == ("mountain", "peak") or place["id"] == "vda-01559"
    ]
    return {**release, "places": places}


def without(dataset: dict[str, Any], *ids: str) -> dict[str, Any]:
    places = [place for place in dataset["places"] if place["id"] not in ids]
    assert len(places) == len(dataset["places"]) - len(ids)
    return {**dataset, "places": places}


def moved(
    dataset: dict[str, Any], id: str, coordinates: dict[str, float] | None
) -> dict[str, Any]:
    places = [
        {**place, "coordinates": coordinates} if place["id"] == id else place
        for place in dataset["places"]
    ]
    return {**dataset, "places": places}


def of_subtype(dataset: dict[str, Any], id: str, subtype: str) -> dict[str, Any]:
    places = [
        {**place, "subtype": subtype} if place["id"] == id else place for place in dataset["places"]
    ]
    return {**dataset, "places": places}


def written(dataset: dict[str, Any], folder: Path) -> dict[str, dict[str, Any]]:
    """What the build writes for each of the five places."""
    steps = [step for step in build.STEPS if step.__module__ == "hours"]
    assert len(steps) == 1, "data/hours.py has no step in build.STEPS"
    folder.mkdir(exist_ok=True)
    steps[0](dataset, folder)
    # Looked up in the list of files, since macOS also opens `HOURS`.
    assert "hours" in [entry.name for entry in folder.iterdir()]
    return {
        name: json.loads((folder / "hours" / f"{name}.json").read_text(encoding="utf-8"))
        for name in PLACES
    }


def horizon_at(place: dict[str, Any], bearing: float) -> float:
    """In degrees; the list has its values at even steps from the bearing 35 to 325."""
    horizon = place["horizon"]
    return float(np.interp(bearing, np.linspace(35, 325, len(horizon)), horizon)) / 100


def by_id(peaks: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    return {peak["id"]: peak for peak in peaks}


def test_the_bearings_are_right(peaks: dict[str, Any], tmp_path: Path) -> None:
    # Without two of the listed peaks, so that Saint-Vincent has to take others to have three.
    cut = without(peaks, "vda-00189", "vda-01559")
    places = written(cut, tmp_path)

    for name, place in places.items():
        assert set(place) == {
            "id",
            "latitude",
            "longitude",
            "hourPeaks",
            "others",
            "horizon",
            "top",
        }
        assert (place["id"], place["latitude"], place["longitude"]) == (name, *PLACES[name])
    hours = {
        name: [(p["id"], p["hour"]) for p in place["hourPeaks"]] for name, place in places.items()
    }
    assert hours == {
        "aosta": [("vda-01160", 10), ("vda-00156", 11)],
        "chatillon": [("vda-00124", 12)],
        "saint-vincent": [("vda-00124", 14)],
        "saint-pierre": [("vda-00174", 12)],
        "pallusieux": [("vda-01152", 15)],
    }
    aosta = by_id(places["aosta"]["hourPeaks"])
    emilius, becca = aosta["vda-01160"], aosta["vda-00156"]
    nona = by_id(places["pallusieux"]["hourPeaks"])["vda-01152"]
    assert emilius["bearing"] == pytest.approx(142.3, abs=0.1)
    assert becca["bearing"] == pytest.approx(147.7, abs=0.1)
    assert nona["bearing"] == pytest.approx(234.8, abs=0.1)
    assert emilius["angle"] == pytest.approx(19.9, abs=0.1)
    assert becca["angle"] == pytest.approx(21.2, abs=0.1)
    for name, id, bearing, angle in [
        ("chatillon", "vda-00124", 193.2, 20.1),
        ("saint-vincent", "vda-00124", 216.1, 16.1),
        ("saint-pierre", "vda-00174", 170.2, 14.4),
    ]:
        peak = by_id(places[name]["hourPeaks"])[id]
        assert peak["bearing"] == pytest.approx(bearing, abs=0.1), name
        assert peak["angle"] == pytest.approx(angle, abs=0.1), name

    # The names of the dataset, and the heights on the cards of the names page.
    toponyms = {place["id"]: place["toponym"] for place in cut["places"]}
    names.write_names(cut, tmp_path)
    cards = json.loads((tmp_path / "names.json").read_text(encoding="utf-8"))
    heights = dict(zip(cards["id"], cards["height"], strict=True))
    for name, place in places.items():
        named = place["hourPeaks"] + place["others"]
        assert len(named) == len(by_id(named)), f"{name} names a peak twice"
        assert len(place["others"]) >= 3, name
        for peak in named:
            assert peak["name"] == toponyms[peak["id"]], name
            assert peak["height"] == heights[peak["id"]], (name, peak["id"])
            # No name floats above the horizon of the picture.
            assert peak["angle"] <= horizon_at(place, peak["bearing"]) + 0.03, (name, peak["id"])
    # The terrain has this summit 0.16° above that horizon, so it takes the angle of the horizon.
    pallusieux = by_id(places["pallusieux"]["others"])
    # From the 32 m terrain, Mont Chétif would be 0.2° lower.
    assert pallusieux["vda-01130"]["angle"] == pytest.approx(15.6, abs=0.1)
    maudit = pallusieux["vda-01173"]
    horizon = horizon_at(places["pallusieux"], maudit["bearing"])
    assert maudit["angle"] == pytest.approx(horizon, abs=0.03)
    # The one listed peak that is left, then the two highest that the picture shows.
    assert set(by_id(places["saint-vincent"]["others"])) == {"vda-01160", "vda-00880", "vda-01340"}

    # The whole cut, written over the first files as a later build does.
    spots = moved(moved(peaks, "vda-01459", ON_A_STEEP_SLOPE), "vda-01559", FAR_AWAY)
    later = written(spots, tmp_path)
    saint_vincent = by_id(later["saint-vincent"]["others"])
    # With three listed peaks, no other one joins them.
    assert set(saint_vincent) == {"vda-01160", "vda-00189", "vda-01559"}
    assert saint_vincent["vda-01559"]["angle"] == pytest.approx(1.68, abs=0.02)
    saint_pierre = by_id(later["saint-pierre"]["others"])
    assert saint_pierre["vda-01459"]["angle"] == pytest.approx(3.88, abs=0.02)

    # Grande Roise as a pass: Saint-Vincent takes the next highest peak in its place.
    places = written(of_subtype(cut, "vda-00880", "pass"), tmp_path / "pass")
    assert set(by_id(places["saint-vincent"]["others"])) == {"vda-01160", "vda-01340", "vda-01132"}


def test_a_hidden_peak_gets_no_name(peaks: dict[str, Any], tmp_path: Path) -> None:
    hidden = written(moved(peaks, TESTA_DEL_RUTOR, BEHIND_THE_RIDGE), tmp_path / "behind")

    for name, place in hidden.items():
        named = place["hourPeaks"] + place["others"]
        assert TESTA_DEL_RUTOR not in [peak["id"] for peak in named], name
        assert all(35 <= peak["bearing"] <= 325 for peak in named), name

    # The same peak below the horizon but in front of it is seen, where its new position is.
    seen = written(moved(peaks, TESTA_DEL_RUTOR, IN_FRONT_OF_THE_RIDGE), tmp_path / "in-front")
    [peak] = [peak for peak in seen["saint-pierre"]["others"] if peak["id"] == TESTA_DEL_RUTOR]
    assert peak["bearing"] == pytest.approx(246.2, abs=0.1)
    assert peak["angle"] == pytest.approx(6.5, abs=0.2)

    edges = moved(peaks, "vda-01435", RISES_02_DEGREES)
    edges = moved(edges, "vda-01206", RISES_007_DEGREES)
    edges = moved(edges, "vda-01177", RISES_WITHIN_90_M_ONLY)
    edges = moved(edges, "vda-01441", RISES_AT_105_TO_140_M)
    edges = moved(edges, TESTA_DEL_RUTOR, NORTH_OF_THE_PICTURE)
    aosta = by_id(written(edges, tmp_path / "edges")["aosta"]["others"])
    assert "vda-01435" not in aosta
    assert "vda-01206" in aosta
    assert "vda-01177" in aosta
    assert "vda-01441" not in aosta
    assert TESTA_DEL_RUTOR not in aosta


def test_a_missing_hour_peak_stops_the_build(peaks: dict[str, Any], tmp_path: Path) -> None:
    with pytest.raises(SystemExit, match="vda-00174"):
        written(without(peaks, "vda-00174"), tmp_path / "absent")
    # A peak that the dataset has nowhere on the map is missing too.
    with pytest.raises(SystemExit, match="vda-00174"):
        written(moved(peaks, "vda-00174", None), tmp_path / "without-position")
    with pytest.raises(SystemExit, match="vda-00174"):
        written(moved(peaks, "vda-00174", OFF_THE_MAP), tmp_path / "off-the-map")


def test_an_hour_peak_out_of_view_stops_the_build(
    release: dict[str, Any], peaks: dict[str, Any], tmp_path: Path
) -> None:
    written(release, tmp_path / "release")

    with pytest.raises(SystemExit, match="vda-01152"):
        written(moved(peaks, "vda-01152", FAR_BELOW_THE_HORIZON), tmp_path / "far-below")

    places = written(moved(peaks, "vda-01152", JUST_BELOW_THE_HORIZON), tmp_path / "just-below")
    nona = by_id(places["pallusieux"]["hourPeaks"])["vda-01152"]
    assert nona["bearing"] == pytest.approx(234.94, abs=0.02)
    assert nona["angle"] == pytest.approx(25.85, abs=0.05)

    with pytest.raises(SystemExit, match="vda-01160"):
        written(moved(peaks, "vda-01160", BESIDE_THE_PICTURE), tmp_path / "beside")
