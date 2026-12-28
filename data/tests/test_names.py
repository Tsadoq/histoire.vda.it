import contextlib
import copy
import json
from collections import Counter
from collections.abc import Callable
from pathlib import Path
from typing import Any

import brotli
import build
import pytest

ROOT = Path(__file__).resolve().parent.parent.parent
GROUPS = json.loads((ROOT / "src" / "texts" / "language-groups.json").read_text(encoding="utf-8"))
ACCEPTED = Path(__file__).parent / "accepted-positions.json"

# These lie north of the terrain. The accepted file has heights for them, 3025 m for Martigny,
# that were read at the opposite edge of the terrain.
NORTH_OF_THE_TERRAIN = {
    "vda-00465",  # Col d'Hérens
    "vda-00495",  # Col de la Tête Blanche
    "vda-00675",  # Dent Blanche
    "vda-02060",  # Saint-Maurice
    "vda-02064",  # Martigny
    "vda-02148",  # Zermatt
}

COLUMNS = {
    *["id", "name", "otherNames", "x", "y", "height", "kind", "exactKind"],
    *["themes", "languages", "communes", "agreement", "status"],
}
WITH_WORDS = {"kind", "exactKind", "themes", "languages", "communes", "agreement", "status"}

type Place = dict[str, Any]


def write_names(dataset: dict[str, Any], folder: Path) -> Path:
    steps = [step for step in build.STEPS if step.__module__ == "names"]
    assert len(steps) == 1, "data/names.py has no step in build.STEPS"
    # From another folder, since nothing says where the build is started.
    with contextlib.chdir(folder):
        steps[0](dataset, folder)
    # Looked up in the list of files, since macOS also opens `NAMES.JSON`.
    [file] = folder.iterdir()
    assert file.name == "names.json"
    return file


def read_names(file: Path) -> dict[str, Place]:
    """The places by their id, with the words in place of their numbers."""
    columns = json.loads(file.read_text(encoding="utf-8"))
    words = columns.pop("words")
    assert set(columns) == COLUMNS
    assert set(words) == WITH_WORDS
    for column, known in words.items():
        columns[column] = [
            [known[number] for number in cell] if isinstance(cell, list) else known[cell]
            for cell in columns[column]
        ]
    rows = zip(*columns.values(), strict=True)
    places = [dict(zip(columns, row, strict=True)) for row in rows]
    by_id = {place["id"]: place for place in places}
    assert len(by_id) == len(places), "an id appears twice"
    return by_id


@pytest.fixture(scope="module")
def dataset(released: Callable[[str], Path]) -> dict[str, Any]:
    return json.loads(released("v1.0.0").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def file(dataset: dict[str, Any], tmp_path_factory: pytest.TempPathFactory) -> Path:
    return write_names(copy.deepcopy(dataset), tmp_path_factory.mktemp("names"))


@pytest.fixture(scope="module")
def places(file: Path) -> dict[str, Place]:
    return read_names(file)


@pytest.fixture
def eboulement(dataset: dict[str, Any]) -> dict[str, Any]:
    """The dataset with one place, which has two explanations.

    The first is about the landform and from French, the second about an event and from no
    language.
    """
    [place] = [place for place in dataset["places"] if place["id"] == "vda-00014"]
    return copy.deepcopy({**dataset, "places": [place]})


def test_positions_equal_the_accepted_ones(places: dict[str, Place]) -> None:
    accepted = {
        id: (x, y, 0 if id in NORTH_OF_THE_TERRAIN else height)
        for id, x, y, height in json.loads(ACCEPTED.read_text(encoding="utf-8"))["places"]
    }
    assert len(accepted) == 2020
    placed = {
        id: (place["x"], place["y"], place["height"])
        for id, place in places.items()
        if place["x"] is not None
    }
    assert placed == accepted


def test_a_place_west_of_the_terrain_has_no_height(
    eboulement: dict[str, Any], tmp_path: Path
) -> None:
    eboulement["places"][0]["coordinates"] = {"lat": 45.6186, "lon": 6.7697}
    [written] = read_names(write_names(eboulement, tmp_path)).values()
    assert written["x"] < 0
    assert written["height"] == 0


def test_nobody_is_lost(places: dict[str, Place]) -> None:
    assert len(places) == 2365
    unplaced = [place for place in places.values() if place["x"] is None]
    assert len(unplaced) == 345
    assert {(place["y"], place["height"]) for place in unplaced} == {(None, None)}
    assert Counter(place["status"] for place in unplaced) == {
        "not_found": 233,
        "several_places": 53,
        "not_a_place": 45,
        "several_candidates": 8,
        "too_large": 6,
    }
    placed = [place["status"] for place in places.values() if place["x"] is not None]
    assert Counter(placed) == {"located": 1830, "approximate": 190}


def test_facts_equal_those_of_the_dataset(
    places: dict[str, Place], dataset: dict[str, Any]
) -> None:
    facts = ["name", "otherNames", "kind", "exactKind", "communes", "agreement", "status"]
    assert {id: [place[fact] for fact in facts] for id, place in places.items()} == {
        place["id"]: [
            place["toponym"],
            place["other_names"],
            place["type"],
            place["subtype"],
            place["communes"],
            place["agreement"],
            place["location"]["status"],
        ]
        for place in dataset["places"]
    }


def test_themes_and_languages_are_counted_right(places: dict[str, Place]) -> None:
    def count(matches: Callable[[Place], Any]) -> int:
        return sum(bool(matches(place)) for place in places.values())

    assert count(lambda place: "animal" in place["themes"]) == 59
    assert count(lambda place: {"animal", "plant"} & set(place["themes"])) == 284
    assert count(lambda place: "animal" in place["themes"] and place["kind"] == "mountain") == 13
    assert count(lambda place: not place["languages"]) == 493
    assert len({theme for place in places.values() for theme in place["themes"]}) == 21


def test_themes_and_languages_equal_those_of_the_dataset(
    places: dict[str, Place], dataset: dict[str, Any]
) -> None:
    group_of = {language: group for group, members in GROUPS.items() for language in members}
    assert {id: set(place["themes"]) for id, place in places.items()} == {
        place["id"]: set(place["origin_categories"]) for place in dataset["places"]
    }
    # The dataset also counts the languages of their unsupported explanations.
    differing = {"vda-00054", "vda-01653"}
    assert {id: set(place["languages"]) for id, place in places.items() if id not in differing} == {
        place["id"]: {group_of[language] for language in place["origin_languages"]}
        for place in dataset["places"]
        if place["id"] not in differing
    }


def test_a_theme_or_group_stands_once_for_each_place(places: dict[str, Place]) -> None:
    # Its explanation names Latin, Late Latin, Franco-Provençal and French.
    assert sorted(places["vda-00006"]["languages"]) == ["franco_provencal", "french", "latin"]
    for place in places.values():
        assert len(set(place["themes"])) == len(place["themes"]), place["name"]
        assert len(set(place["languages"])) == len(place["languages"]), place["name"]


def test_unsupported_explanations_do_not_count_in_the_release(places: dict[str, Place]) -> None:
    # Only the unsupported explanation of Arvier names Latin and pre-Latin, and only that of
    # Saint-Marcel names French.
    assert places["vda-00054"]["languages"] == ["celtic"]
    assert places["vda-01653"]["languages"] == ["latin"]


@pytest.mark.parametrize(
    ("unsupported", "themes", "languages"),
    [
        pytest.param(0, ["event_or_legend"], [], id="the one from French"),
        pytest.param(1, ["landform"], ["french"], id="the one about an event"),
    ],
)
def test_an_unsupported_explanation_gives_no_theme_and_no_language(
    eboulement: dict[str, Any],
    tmp_path: Path,
    unsupported: int,
    themes: list[str],
    languages: list[str],
) -> None:
    [place] = eboulement["places"]
    place["claims"][unsupported]["verification"]["verdict"] = "not_supported"
    [written] = read_names(write_names(eboulement, tmp_path)).values()
    assert (written["themes"], written["languages"]) == (themes, languages)


def test_every_language_counts_for_its_group(eboulement: dict[str, Any], tmp_path: Path) -> None:
    [place] = eboulement["places"]
    languages = {language: group for group, members in GROUPS.items() for language in members}
    eboulement["places"] = [with_language(place, language) for language in languages]
    written = read_names(write_names(eboulement, tmp_path))
    assert {id: place["languages"] for id, place in written.items()} == {
        language: [group] for language, group in languages.items()
    }


def test_a_language_outside_the_groups_stops_the_build(
    eboulement: dict[str, Any], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    [place] = eboulement["places"]
    # Under its own id, so that only the language can bring the word into the message.
    eboulement["places"] = [{**with_language(place, "Valdorian"), "id": place["id"]}]
    with pytest.raises(SystemExit) as stop:
        write_names(eboulement, tmp_path)
    assert stop.value.code not in (None, 0)
    # Python prints a text given to `sys.exit`.
    assert "Valdorian" in f"{stop.value.code}{capsys.readouterr().err}"


def with_language(place: dict[str, Any], language: str) -> dict[str, Any]:
    """The place under the language's name as its id, with the first explanation from it."""
    changed = copy.deepcopy(place)
    changed["id"] = language
    changed["origin_languages"] = [language]
    changed["claims"][0]["origin_languages"] = [language]
    changed["claims"][0]["root"]["languages"] = [language]
    return changed


def test_english_texts_change_nothing(file: Path, dataset: dict[str, Any], tmp_path: Path) -> None:
    later = copy.deepcopy(dataset)
    later["metadata"]["version"] = "1.1.0"
    for place in later["places"]:
        for claim in place["claims"]:
            claim["explanation"]["en"] = "The name comes from an old word."
            claim["details"]["en"] = "The old word is known from several villages."
    assert write_names(later, tmp_path).read_bytes() == file.read_bytes()


def test_the_file_is_small(file: Path) -> None:
    assert len(brotli.compress(file.read_bytes())) < 50_000
