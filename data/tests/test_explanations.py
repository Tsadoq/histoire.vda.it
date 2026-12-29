import contextlib
import copy
import json
import re
from collections import Counter
from collections.abc import Callable
from pathlib import Path
from typing import Any

import brotli
import build
import pytest

ROOT = Path(__file__).resolve().parent.parent.parent
GROUPS = json.loads((ROOT / "src" / "texts" / "language-groups.json").read_text(encoding="utf-8"))
LANGUAGES = ["it", "fr", "en"]
FILES = [f"{number:02}.json" for number in range(64)]

ALWAYS = {"text", "details", "languages", "theme", "links"}
WHEN_KNOWN = {"word", "source", "given", "note", "group"}

type Explanation = dict[str, Any]
type Explanations = dict[str, list[Explanation]]


def write_explanations(dataset: dict[str, Any], folder: Path) -> Path:
    steps = [step for step in build.STEPS if step.__module__ == "explanations"]
    assert len(steps) == 1, "data/explanations.py has no step in build.STEPS"
    # From another folder, since nothing says where the build is started.
    with contextlib.chdir(folder):
        steps[0](dataset, folder)
    # Looked up in the list of files, since macOS also opens `EXPLANATIONS`.
    [written] = folder.iterdir()
    assert written.name == "explanations"
    return written


def read_explanations(folder: Path, language: str) -> Explanations:
    """The explanations of every place by its id, from all files of a language."""
    files = sorted((folder / language).iterdir())
    assert [file.name for file in files] == FILES
    places: Explanations = {}
    for file in files:
        for id, explanations in json.loads(file.read_text(encoding="utf-8")).items():
            assert int(id.removeprefix("vda-")) % 64 == int(file.stem), id
            assert id not in places, f"{id} appears twice"
            places[id] = explanations
    return places


@pytest.fixture(scope="module")
def dataset(released: Callable[[str], Path]) -> dict[str, Any]:
    return json.loads(released("v1.1.0").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def folder(dataset: dict[str, Any], tmp_path_factory: pytest.TempPathFactory) -> Path:
    return write_explanations(copy.deepcopy(dataset), tmp_path_factory.mktemp("data"))


@pytest.fixture(scope="module")
def written(folder: Path) -> dict[str, Explanations]:
    """The places and their explanations by language."""
    return {language: read_explanations(folder, language) for language in LANGUAGES}


@pytest.fixture(scope="module")
def supported(dataset: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    """The claims of the dataset by place, without those that their source does not support."""
    return {
        place["id"]: [
            claim
            for claim in place["claims"]
            if claim["verification"]["verdict"] != "not_supported"
        ]
        for place in dataset["places"]
    }


def plain(text: str) -> str:
    """A text as the dataset has it, with ordinary spaces and without joiners."""
    return text.replace("\N{NO-BREAK SPACE}", " ").replace("\N{WORD JOINER}", "")


def only(dataset: dict[str, Any], id: str) -> dict[str, Any]:
    """The dataset with one of its places."""
    [place] = [place for place in dataset["places"] if place["id"] == id]
    return copy.deepcopy({**dataset, "places": [place]})


@pytest.mark.parametrize("language", LANGUAGES)
def test_unsupported_explanations_are_gone(
    written: dict[str, Explanations], dataset: dict[str, Any], language: str
) -> None:
    claims = {claim["id"]: claim for place in dataset["places"] for claim in place["claims"]}
    texts = {
        plain(text)
        for explanations in written[language].values()
        for explanation in explanations
        for text in [explanation["text"], explanation["details"]]
    }
    for id in ["G0005", "G0060"]:
        assert claims[id]["explanation"][language] not in texts, id
        assert claims[id]["details"][language] not in texts, id
    assert len(written[language]["vda-00054"]) == 4
    assert len(written[language]["vda-01653"]) == 2


@pytest.mark.parametrize("language", LANGUAGES)
def test_doubtful_explanations_are_marked(written: dict[str, Explanations], language: str) -> None:
    assert Counter(
        explanation.get("note")
        for explanations in written[language].values()
        for explanation in explanations
    ) == {
        None: 2297,
        "partly_supported": 406,
        "source_unreachable": 204,
    }


@pytest.mark.parametrize("field", ["explanation", "details"])
@pytest.mark.parametrize("language", LANGUAGES)
def test_a_missing_text_stops_the_build(
    dataset: dict[str, Any],
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    field: str,
    language: str,
) -> None:
    eboulement = only(dataset, "vda-00014")
    # The second explanation, so that a message about the place alone is not enough.
    claim = eboulement["places"][0]["claims"][1]
    assert claim["id"] == "H0208"
    del claim[field][language]
    assert "H0208" in message_of_the_stopped_build(eboulement, tmp_path, capsys)


@pytest.mark.parametrize("empty", ["", None])
def test_an_empty_text_stops_the_build(
    dataset: dict[str, Any], tmp_path: Path, capsys: pytest.CaptureFixture[str], empty: str | None
) -> None:
    eboulement = only(dataset, "vda-00014")
    eboulement["places"][0]["claims"][1]["details"]["en"] = empty
    assert "H0208" in message_of_the_stopped_build(eboulement, tmp_path, capsys)


def test_one_missing_text_in_the_whole_release_stops_the_build(
    dataset: dict[str, Any], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    lacking = copy.deepcopy(dataset)
    [claim] = [
        claim for place in lacking["places"] for claim in place["claims"] if claim["id"] == "D1855"
    ]
    del claim["details"]["en"]
    assert "D1855" in message_of_the_stopped_build(lacking, tmp_path, capsys)


def message_of_the_stopped_build(
    dataset: dict[str, Any], folder: Path, capsys: pytest.CaptureFixture[str]
) -> str:
    with pytest.raises(SystemExit) as stop:
        write_explanations(dataset, folder)
    assert stop.value.code not in (None, 0)
    # Python prints a text given to `sys.exit`.
    return f"{stop.value.code}{capsys.readouterr().err}"


def test_an_explanation_has_what_the_card_shows(written: dict[str, Explanations]) -> None:
    assert written["en"]["vda-00014"] == [
        {
            "text": "The name comes from French éboulement, “landslide, collapse of the ground”.",
            "details": "French éboulement denotes the collapse of a piece of ground. The Aiguille"
            " de l'Eboulement is a summit of the Mont Blanc massif (3599 m).",
            "word": "éboulement",
            "languages": ["french"],
            "theme": "landform",
            "source": "Suter, Noms de lieux de Suisse romande, Savoie et environs (cita: Boyer)",
            "links": ["http://www.henrysuter.ch/glossaires/topoE0.html"],
            "group": 1,
        },
        {
            "text": "The name recalls the collapse of the peak that destroyed the alpine pastures"
            " of Triolet and Ameyron in 1717.",
            "details": "The collapse took place on 12 September 1717. The name Aiguille de"
            " l'Éboulement (3609 m), borne by a higher peak, is the only present reminder of the"
            " disaster.",
            "languages": [],
            "theme": "event_or_legend",
            "source": "Abbé Henry, Histoire de la Vallée d'Aoste",
            "links": [],
            "group": 1,
        },
    ]


def test_the_place_itself_and_the_firmest_come_first(
    written: dict[str, Explanations], dataset: dict[str, Any]
) -> None:
    details = {
        claim["id"]: claim["details"] for place in dataset["places"] for claim in place["claims"]
    }
    # The last two explain other names of Saint-Rhémy-en-Bosses.
    saint_rhemy = ["D1866", "D1867", "D1865", "H0230", "G0064", "G0201", "H0229"]
    # Supported, from the book, supported in part, source not reached.
    la_salle = ["D1879", "H0012", "D1878", "G0040"]
    for language, places in written.items():
        for id, order in {"vda-01657": saint_rhemy, "vda-01667": la_salle}.items():
            shown = [plain(explanation["details"]) for explanation in places[id]]
            assert shown == [details[claim][language] for claim in order]


def groups_of(explanations: list[Explanation]) -> list[int | None]:
    return [explanation.get("group") for explanation in explanations]


@pytest.mark.parametrize("language", LANGUAGES)
def test_explanations_that_say_the_same_have_one_group(
    written: dict[str, Explanations], dataset: dict[str, Any], language: str
) -> None:
    places = written[language]
    # Sources that say the same do not always follow each other.
    assert groups_of(places["vda-00107"]) == [1, 2, 1, 3, 3, 3, 2]
    assert groups_of(places["vda-00174"]) == [3, 2, 4, 2, 1]
    # They may be compatible too, or all the same.
    assert groups_of(places["vda-01657"]) == [1, 1, 1, 3, 1, 2, 3]
    assert groups_of(places["vda-00380"]) == [1, 1, 1]
    # One of the second group is not shown.
    assert groups_of(places["vda-00054"]) == [1, 2, 1, 3]

    for place in dataset["places"]:
        # Where two claims of a place have the same texts, they are in one group.
        group_of = {
            (claim["explanation"][language], claim["details"][language]): number
            for number, group in enumerate(place["explanation_groups"], 1)
            for claim in place["claims"]
            if claim["id"] in group["claim_ids"]
        }
        shown = places[place["id"]]
        assert groups_of(shown) == [
            group_of.get((plain(each["text"]), plain(each["details"]))) for each in shown
        ], place["id"]


def test_a_place_with_one_explanation_has_no_group(written: dict[str, Explanations]) -> None:
    for places in written.values():
        assert Counter(
            len(explanations) for explanations in places.values() if "group" not in explanations[0]
        ) == {1: 2097}


def test_only_another_name_is_given(written: dict[str, Explanations]) -> None:
    for places in written.values():
        given = {
            id: [explanation["given"] for explanation in explanations if "given" in explanation]
            for id, explanations in places.items()
        }
        assert sum(map(len, given.values())) == 130
        assert given["vda-00306"] == [
            "Gran Becca (Cervino)",
            "Matterhorn (Cervino)",
            "Mont Cervin (Cervino)",
        ]
        assert given["vda-00269"] == []  # Breuil and Cervinia, for Breuil-Cervinia
        assert given["vda-01650"] == []  # Saint-Jacques des Allemands, for Saint-Jacques


def test_the_addresses_stand_only_in_the_links(written: dict[str, Explanations]) -> None:
    # The dataset writes the address behind each of the three sources.
    [explanation] = written["fr"]["vda-02235"]
    assert explanation["source"] == (
        "Henry Suter, Glossaire ; Jules Guex, Les Alpes (SAC) ; Vous voyez le topo (secondary blog)"
    )
    assert explanation["links"] == [
        "http://henrysuter.ch/glossaires/topoP1.html",
        "https://www.sac-cas.ch/fr/les-alpes/noms-de-lieux-alpins-fin-5649/",
        "https://vousvoyezletopo.home.blog/2023/08/13/de-quelques-montagnes-ii/",
    ]
    for explanations in written["fr"].values():
        for explanation in explanations:
            assert "://" not in explanation.get("source", "")


def citation_without_addresses(source: dict[str, Any]) -> str | None:
    citation = source["citation"]
    for address in source["urls"]:
        citation = citation and citation.replace(f" — {address}", "")
    return citation


@pytest.mark.parametrize("language", LANGUAGES)
def test_facts_equal_those_of_the_dataset(
    written: dict[str, Explanations],
    supported: dict[str, list[dict[str, Any]]],
    language: str,
) -> None:
    group_of = {member: group for group, members in GROUPS.items() for member in members}
    doubtful = {"partly_supported", "source_unreachable"}
    # Sorted, since the order of the explanations has its own test.
    assert {
        id: sorted(
            (
                [
                    plain(explanation["text"]),
                    plain(explanation["details"]),
                    explanation.get("word"),
                    explanation["languages"],
                    explanation["theme"],
                    explanation["links"],
                    explanation.get("source"),
                    explanation.get("note"),
                ]
                for explanation in explanations
            ),
            key=str,
        )
        for id, explanations in written[language].items()
    } == {
        id: sorted(
            (
                [
                    claim["explanation"][language],
                    claim["details"][language],
                    claim["root"] and claim["root"]["form"],
                    list(dict.fromkeys(group_of[member] for member in claim["origin_languages"])),
                    claim["origin_category"],
                    claim["source"]["urls"],
                    citation_without_addresses(claim["source"]),
                    verdict if (verdict := claim["verification"]["verdict"]) in doubtful else None,
                ]
                for claim in claims
            ),
            key=str,
        )
        for id, claims in supported.items()
    }


def test_french_signs_stay_on_the_line_of_their_word(written: dict[str, Explanations]) -> None:
    assert written["fr"]["vda-01935"][0]["text"] == (
        "Arpetta est un diminutif de arp\N{NO-BREAK SPACE}:"
        " «\N{NO-BREAK SPACE}petit alpage\N{NO-BREAK SPACE}»."
    )
    for language, places in written.items():
        texts = [
            explanation[field]
            for explanations in places.values()
            for explanation in explanations
            for field in ["text", "details"]
        ]
        if language == "fr":
            assert [text for text in texts if re.search(" [:;!?»]|« ", text)] == []
        else:
            assert [text for text in texts if "\N{NO-BREAK SPACE}" in text] == []


def test_an_ending_stays_with_its_hyphen(written: dict[str, Explanations]) -> None:
    assert written["it"]["vda-01025"][0]["text"] == (
        "Il nome viene da un nome di dominio gallo-romano derivato dal gentilizio Linius,"
        " con il suffisso valdostano -\N{WORD JOINER}od."
    )
    for places in written.values():
        for id, explanations in places.items():
            for explanation in explanations:
                for field in ["text", "details"]:
                    assert not re.search(r"(?<!\w)-\w", explanation[field]), id


def test_a_missing_value_is_left_out(written: dict[str, Explanations]) -> None:
    for places in written.values():
        for id, explanations in places.items():
            for explanation in explanations:
                assert explanation.keys() >= ALWAYS, id
                assert explanation.keys() <= ALWAYS | WHEN_KNOWN, id
                assert all(explanation[key] for key in explanation.keys() & WHEN_KNOWN), id


def test_a_second_build_replaces_the_first(dataset: dict[str, Any], tmp_path: Path) -> None:
    write_explanations(only(dataset, "vda-00014"), tmp_path)
    folder = write_explanations(only(dataset, "vda-00054"), tmp_path)
    for language in LANGUAGES:
        assert list(read_explanations(folder, language)) == ["vda-00054"]


def test_the_files_are_small(folder: Path) -> None:
    sizes = {
        f"{file.parent.name}/{file.name}": len(brotli.compress(file.read_bytes(), quality=9))
        for file in folder.glob("*/*.json")
    }
    assert len(sizes) == 192
    assert {name: size for name, size in sizes.items() if size >= 15_000} == {}
