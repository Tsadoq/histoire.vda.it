import contextlib
import copy
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import build
import pytest

ACCEPTED = Path(__file__).parent / "accepted-families.json"

GENERAL_MEANINGS = [
    "personal name",
    "Roman personal name",
    "Latin personal name",
    "Germanic personal name",
    "family name",
    "Roman family name",
    "surname",
    "summit",
]
VAGUE_WORDS = "a an and family high in name of personal place roman small the to with"

type Family = tuple[str, list[str]]


def families_of(dataset: dict[str, Any], folder: Path) -> list[Family]:
    """What the build writes: the word of each family and the ids of its places."""
    steps = [step for step in build.STEPS if step.__module__ == "families"]
    assert len(steps) == 1, "data/families.py has no step in build.STEPS"
    # From another folder, since nothing says where the build is started.
    with contextlib.chdir(folder):
        steps[0](dataset, folder)
    # Looked up in the list of files, since macOS also opens `FAMILIES.JSON`.
    [file] = folder.iterdir()
    assert file.name == "families.json"
    return [(word, ids) for word, ids in json.loads(file.read_text(encoding="utf-8"))]


@pytest.fixture(scope="module")
def dataset(released: Callable[[str], Path]) -> dict[str, Any]:
    return json.loads(released("v1.0.0").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def families(dataset: dict[str, Any], tmp_path_factory: pytest.TempPathFactory) -> list[Family]:
    return families_of(copy.deepcopy(dataset), tmp_path_factory.mktemp("families"))


@pytest.fixture
def grouped(dataset: dict[str, Any], tmp_path: Path) -> Callable[..., list[list[str]]]:
    """Gives the families of a few places, each with its old words and their meanings."""
    [real] = [place for place in dataset["places"] if place["id"] == "vda-01131"]

    def ids_of(places: dict[str, list[tuple[str | None, str | None]]]) -> list[list[str]]:
        made = []
        for id, words in places.items():
            place = copy.deepcopy(real)
            place["id"] = id
            place["claims"] = [copy.deepcopy(real["claims"][0]) for _ in words]
            for claim, (form, meaning) in zip(place["claims"], words, strict=True):
                claim["root"].update(form=form, meaning=meaning)
            made.append(place)
        written = families_of({**dataset, "places": made}, tmp_path)
        return sorted(sorted(ids) for _, ids in written)

    return ids_of


def test_families_equal_the_accepted_ones(families: list[Family], dataset: dict[str, Any]) -> None:
    accepted = json.loads(ACCEPTED.read_text(encoding="utf-8"))["families"]
    assert len(accepted) == 315
    assert len({id for _, ids in accepted for id in ids}) == 1157

    placed = {place["id"] for place in dataset["places"] if place["coordinates"]}
    # Taken out of the result, since a place without a position can join two words.
    with_position = [(word, sorted(placed & set(ids))) for word, ids in families]
    assert sorted(family for family in with_position if len(family[1]) > 1) == sorted(
        (word, sorted(ids)) for word, ids in accepted
    )


def test_a_place_without_a_position_belongs_too(
    families: list[Family], dataset: dict[str, Any]
) -> None:
    [peuterey] = [place for place in dataset["places"] if place["id"] == "vda-02235"]
    assert peuterey["coordinates"] is None
    # Aiguille Blanche de Peuterey
    [family] = [ids for _, ids in families if "vda-00006" in ids]
    assert "vda-02235" in family


def test_an_unsupported_explanation_joins_no_names(families: list[Family]) -> None:
    # Arvier and Arolley share the Swiss pine only in an explanation that the site does not show.
    assert not [word for word, ids in families if {"vda-00054", "vda-02311"} <= set(ids)]


def test_what_the_build_writes_for_the_release_with_english_texts(
    released: Callable[[str], Path], tmp_path: Path
) -> None:
    dataset = json.loads(released("v1.1.0").read_text(encoding="utf-8"))
    written = families_of(dataset, tmp_path)

    assert len(written) == 354
    assert len({id for _, ids in written for id in ids}) == 1354
    assert {id for _, ids in written for id in ids} <= {place["id"] for place in dataset["places"]}
    for word, ids in written:
        assert word
        assert len(ids) >= 2, word
        # The order of the dataset, so that two builds write the same file.
        assert ids == sorted(set(ids)), word
    # So the first family of a name with several is its largest.
    sizes = [len(ids) for _, ids in written]
    assert sizes == sorted(sizes, reverse=True)


@pytest.mark.parametrize(
    ("island", "wing"),
    [
        pytest.param("island", "wing", id="no word in common"),
        pytest.param(f"island {VAGUE_WORDS}", f"wing {VAGUE_WORDS}", id="only vague words"),
        pytest.param("Rhône", "Rhêmes", id="only the letters before an accent"),
    ],
)
def test_equal_spelling_with_another_meaning_is_split(
    grouped: Callable[..., list[list[str]]], island: str, wing: str
) -> None:
    assert grouped(
        {
            "vda-1": [("ala", island)],
            "vda-2": [("ala", wing)],
            "vda-3": [("ala", island)],
            "vda-4": [("ala", wing)],
        }
    ) == [["vda-1", "vda-3"], ["vda-2", "vda-4"]]


@pytest.mark.parametrize("meaning", [None, ""])
def test_equal_spelling_without_a_meaning_is_joined(
    grouped: Callable[..., list[list[str]]], meaning: str | None
) -> None:
    places = {"vda-1": [("ala", "island")], "vda-2": [("ala", meaning)]}
    assert grouped(places) == [["vda-1", "vda-2"]]


@pytest.mark.parametrize(
    ("one", "other"),
    [
        pytest.param("Fenêtre", "fenetre", id="accents and capitals"),
        pytest.param("*fenetre", "fenetre", id="the mark of a reconstructed word"),
        pytest.param("nona (hora)", "nona", id="round brackets"),
        pytest.param("nona [hora]", "nona", id="square brackets"),
    ],
)
def test_a_word_counts_without_its_marks(
    grouped: Callable[..., list[list[str]]], one: str, other: str
) -> None:
    # The meanings share a word but are not the same, which is enough for equal spellings only.
    places = {"vda-1": [(one, "window")], "vda-2": [(other, "window of a house")]}
    assert grouped(places) == [["vda-1", "vda-2"]]


@pytest.mark.parametrize(
    ("one", "other", "joined"),
    [
        pytest.param("casa", "cabane", True, id="0.6 with one first letter"),
        pytest.param("tor", "tura", False, id="0.57 with one first letter"),
        pytest.param("camba", "gamba", True, id="0.8 with two first letters"),
        pytest.param("camp", "kamp", False, id="0.75 with two first letters"),
    ],
)
def test_similar_spellings_with_one_meaning_are_joined(
    grouped: Callable[..., list[list[str]]], one: str, other: str, joined: bool
) -> None:
    places = {"vda-1": [(one, "shelter")], "vda-2": [(other, "shelter")]}
    assert grouped(places) == ([["vda-1", "vda-2"]] if joined else [])


@pytest.mark.parametrize(
    ("one", "other", "joined"),
    [
        pytest.param(
            "heap of stones, scree", "stony ground; heap of stones", True, id="one of two"
        ),
        pytest.param("scree or gravel", "gravel (of a river)", True, id="after an or"),
        pytest.param("heap of stones", "heap of hay", False, id="only a word"),
    ],
)
def test_similar_spellings_need_a_meaning_in_common(
    grouped: Callable[..., list[list[str]]], one: str, other: str, joined: bool
) -> None:
    places = {"vda-1": [("clapier", one)], "vda-2": [("clapey", other)]}
    assert grouped(places) == ([["vda-1", "vda-2"]] if joined else [])


@pytest.mark.parametrize("general", GENERAL_MEANINGS)
def test_a_general_meaning_joins_no_similar_spellings(
    grouped: Callable[..., list[list[str]]], general: str
) -> None:
    places = {"vda-1": [("martinus", general)], "vda-2": [("martius", general)]}
    assert grouped(places) == []


def test_a_place_alone_is_no_family(grouped: Callable[..., list[list[str]]]) -> None:
    assert grouped({"vda-1": [("ala", "island"), ("ala", "island")]}) == []


@pytest.mark.parametrize("form", [None, "", "(island)"])
def test_places_without_an_old_word_are_no_family(
    grouped: Callable[..., list[list[str]]], form: str | None
) -> None:
    assert grouped({"vda-1": [(form, "island")], "vda-2": [(form, "island")]}) == []
