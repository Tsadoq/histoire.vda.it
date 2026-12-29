import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

PICTURES = Path(__file__).parent
INPUT = PICTURES / "input"

# Longitude and latitude from other sources, and the pairs that see each other from there. They
# lie so close to the limit that towers 1 m higher or lower, or a flat earth, change the pairs.
# 16 are from Wikivoyage, "Castelli in Valle d'Aosta", CC BY-SA 4.0:
# https://it.wikivoyage.org/wiki/Castelli_in_Valle_d%27Aosta
# Quart and Montmayeur are probably from the trail network of the Regione Autonoma Valle d'Aosta,
# CC BY 4.0: https://geoportale.regione.vda.it/download/rete-sentieristica/
OTHER_POSITIONS = {
    "Pont-Saint-Martin": (7.80099, 45.60098),
    "Bard": (7.74464, 45.60809),
    "Issogne": (7.68509, 45.65442),
    "Verrès": (7.69551, 45.66973),
    "Ussel": (7.62853, 45.74155),
    "Passerin d’Entrèves": (7.61175, 45.74938),
    "Cly": (7.56041, 45.74922),
    "Fénis": (7.48918, 45.73693),
    "Nus": (7.46444, 45.74455),
    "Quart": (7.39744, 45.75214),
    "Tour de Villa": (7.28363, 45.7147),
    "Sarre": (7.25258, 45.7128),
    "Aymavilles": (7.24046, 45.70116),
    "Sarriod de la Tour": (7.22462, 45.70688),
    "Saint-Pierre": (7.22632, 45.71049),
    "Châtel-Argent": (7.21127, 45.70206),
    "Introd": (7.18642, 45.69141),
    "Montmayeur": (7.14169, 45.68854),
}
OTHER_PAIRS = [
    ["Issogne", "Verrès"],
    ["Ussel", "Passerin d’Entrèves"],
    ["Ussel", "Cly"],
    ["Ussel", "Nus"],
    ["Passerin d’Entrèves", "Fénis"],
    ["Cly", "Fénis"],
    ["Cly", "Nus"],
    ["Fénis", "Nus"],
    ["Quart", "Sarre"],
    ["Quart", "Châtel-Argent"],
    ["Tour de Villa", "Sarre"],
    ["Tour de Villa", "Sarriod de la Tour"],
    ["Tour de Villa", "Châtel-Argent"],
    ["Sarre", "Sarriod de la Tour"],
    ["Sarre", "Châtel-Argent"],
    ["Aymavilles", "Sarriod de la Tour"],
    ["Aymavilles", "Saint-Pierre"],
    ["Sarriod de la Tour", "Saint-Pierre"],
    ["Sarriod de la Tour", "Châtel-Argent"],
    ["Saint-Pierre", "Châtel-Argent"],
    ["Saint-Pierre", "Introd"],
    ["Châtel-Argent", "Introd"],
]

# The object of each castle in OpenStreetMap, and a point inside it.
OPENSTREETMAP = {
    "Pont-Saint-Martin": ("way/358385043", 7.801108, 45.601323),
    "Bard": ("relation/21114886", 7.745011, 45.608062),
    "Issogne": ("node/1316237658", 7.685492, 45.654424),
    "Verrès": ("way/118079558", 7.696039, 45.670044),
    "Ussel": ("node/1351498175", 7.62834, 45.741638),
    "Passerin d’Entrèves": ("way/194265521", 7.612621, 45.750434),
    "Cly": ("way/164765085", 7.560301, 45.749229),
    "Fénis": ("relation/11976193", 7.488789, 45.736954),
    "Nus": ("way/194212658", 7.461762, 45.744849),
    "Quart": ("way/194212660", 7.396739, 45.751506),
    "Tour de Villa": ("node/1737747920", 7.282965, 45.714668),
    "Sarre": ("way/161681506", 7.252388, 45.712818),
    "Aymavilles": ("way/180736202", 7.24812, 45.702385),
    "Sarriod de la Tour": ("way/194247920", 7.225192, 45.70611),
    "Saint-Pierre": ("way/194247923", 7.226965, 45.710281),
    "Châtel-Argent": ("way/365395705", 7.211236, 45.702066),
    "Introd": ("way/194247919", 7.186237, 45.691328),
    "Montmayeur": ("node/437246298", 7.140401, 45.688426),
}


def calculated(folder: Path, castles: dict[str, tuple[float, float]] | None = None) -> Path:
    """The file that the program writes in a copy, for the committed castles or for these."""
    copy = folder / "copy" / "pictures"
    shutil.copytree(PICTURES, copy, ignore=shutil.ignore_patterns("accepted", "__pycache__"))
    pairs = copy / "input" / "sightlines.json"
    # The pairs are committed; without this the tests could read those.
    pairs.unlink()
    if castles:
        features = [
            {
                "type": "Feature",
                "properties": {"name": name},
                "geometry": {"type": "Point", "coordinates": position},
            }
            for name, position in castles.items()
        ]
        (copy / "input" / "castles.geojson").write_text(
            json.dumps({"type": "FeatureCollection", "features": features}), encoding="utf-8"
        )

    result = subprocess.run(
        [sys.executable, copy / "sightlines.py"], cwd=folder, capture_output=True, text=True
    )
    assert result.returncode == 0, result.stderr[-2000:]
    return pairs


def test_pairs_are_known_ones_for_other_positions(tmp_path: Path) -> None:
    pairs = json.loads(calculated(tmp_path, OTHER_POSITIONS).read_text(encoding="utf-8"))

    assert pairs == OTHER_PAIRS


# The castles lie too close together for these. Each pair is some metres from the limit, so that
# an eighth more or less of the earth's curve, or a wider search for the top, turns the answer.
# The last one is 17 m clear, and closes when the search leaves out the southern row of cells.
@pytest.mark.parametrize(
    ("one", "other", "seen"),
    [
        ((7.7635, 45.8397), (6.8574, 45.7094), True),
        ((6.8977, 45.7534), (7.7832, 45.6706), False),
        ((7.8667, 45.7109), (7.8334, 45.6896), False),
        ((7.257, 45.8091), (7.3591, 45.7996), True),
    ],
    ids=[
        "72 km, over the curve",
        "70 km, behind the curve",
        "higher ground two cells away",
        "higher ground in the cell to the south",
    ],
)
def test_view_between_two_points_near_the_limit(
    tmp_path: Path, one: tuple[float, float], other: tuple[float, float], seen: bool
) -> None:
    pairs = calculated(tmp_path, {"one": one, "other": other}).read_text(encoding="utf-8")

    assert json.loads(pairs) == ([["one", "other"]] if seen else [])


def test_committed_pairs_are_the_calculated_ones(tmp_path: Path) -> None:
    assert (INPUT / "sightlines.json").read_bytes() == calculated(tmp_path).read_bytes()


@pytest.mark.parametrize("name", OPENSTREETMAP)
def test_castle_stands_where_openstreetmap_has_it(name: str) -> None:
    features = json.loads((INPUT / "castles.geojson").read_text(encoding="utf-8"))["features"]
    castle = next(each for each in features if each["properties"]["name"] == name)
    known_as, longitude, latitude = OPENSTREETMAP[name]

    # Five decimals, about a metre.
    assert castle["geometry"]["coordinates"] == pytest.approx([longitude, latitude], abs=6e-6)
    assert castle["properties"]["openstreetmap"] == known_as
