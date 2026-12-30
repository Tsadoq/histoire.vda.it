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


def test_each_family_has_several_places_and_the_largest_comes_first(
    released: Callable[[str], Path], tmp_path: Path
) -> None:
    dataset = json.loads(released("v1.1.0").read_text(encoding="utf-8"))
    written = families_of(dataset, tmp_path)

    for word, ids in written:
        assert word
        assert len(ids) >= 2, word
        # The order of the dataset, so that two builds write the same file.
        assert ids == sorted(set(ids)), word
    # So the first family of a name with several is its largest.
    sizes = [len(ids) for _, ids in written]
    assert sizes == sorted(sizes, reverse=True)


def test_equal_spelling_is_split_when_the_meanings_share_only_the_letters_before_an_accent(
    grouped: Callable[..., list[list[str]]],
) -> None:
    assert grouped({"vda-1": [("ala", "Rhône")], "vda-2": [("ala", "Rhêmes")]}) == []


@pytest.mark.parametrize(
    ("one", "other", "joined"),
    [
        pytest.param("camba", "gamba", True, id="0.8 with two first letters"),
        pytest.param("camp", "kamp", False, id="0.75 with two first letters"),
    ],
)
def test_similar_spellings_with_one_meaning_are_joined(
    grouped: Callable[..., list[list[str]]], one: str, other: str, joined: bool
) -> None:
    places = {"vda-1": [(one, "shelter")], "vda-2": [(other, "shelter")]}
    assert grouped(places) == ([["vda-1", "vda-2"]] if joined else [])


def test_a_general_meaning_joins_no_similar_spellings(
    grouped: Callable[..., list[list[str]]],
) -> None:
    for general in GENERAL_MEANINGS:
        places = {"vda-1": [("martinus", general)], "vda-2": [("martius", general)]}
        assert grouped(places) == [], general


def test_places_without_an_old_word_are_no_family(
    grouped: Callable[..., list[list[str]]],
) -> None:
    assert grouped({"vda-1": [("(island)", "island")], "vda-2": [("(island)", "island")]}) == []
