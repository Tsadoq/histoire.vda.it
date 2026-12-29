"""Writes the explanations of every place, which the site loads when a card opens."""

import json
import re
import unicodedata
from pathlib import Path
from typing import Any

from names import group_of_each_language, shown_claims

LANGUAGES = ["it", "fr", "en"]

# A place stands in the file of its number modulo this, so that a card loads a small file.
FILES = 64

FIRMEST_FIRST = ["supported", "book_owned", "partly_supported", "source_unreachable"]
DOUBTFUL = {"partly_supported", "source_unreachable"}

type Claim = dict[str, Any]
type Explanation = dict[str, Any]


def text_of(claim: Claim, field: str, language: str) -> str:
    text = claim[field].get(language)
    if not text:
        raise SystemExit(f"{claim['id']} has no {field} in the language {language}")
    if language == "fr":
        # Keeps the signs that French parts from a word by a space on the line of that word.
        text = re.sub(r" (?=[:;!?»])|(?<=«) ", "\N{NO-BREAK SPACE}", text)
    # WebKit would part the hyphen of an ending such as "-acum" from its letters.
    return re.sub(r"(?<!\w)-(?=\w)", "-\N{WORD JOINER}", text)


def letters(name: str) -> str:
    """The letters of a name without accents, and without what stands in brackets."""
    decomposed = unicodedata.normalize("NFD", re.sub(r"\(.*?\)", "", name))
    return re.sub(r"[^a-z]", "", decomposed.lower())


def is_another_name(given: str, toponym: str) -> bool:
    """Whether the letters of neither name stand in the other.

    Breuil is not another name of Breuil-Cervinia, whose letters contain it.
    """
    return letters(given) not in letters(toponym) and letters(toponym) not in letters(given)


def in_order(claims: list[Claim], toponym: str) -> list[Claim]:
    """Explanations of the toponym itself come before those of another name of the place.

    Within each of the two, the firmest verdict comes first.
    """
    return sorted(
        claims,
        key=lambda claim: (
            is_another_name(claim["toponym_as_given"], toponym),
            FIRMEST_FIRST.index(claim["verification"]["verdict"]),
        ),
    )


def explanation(
    claim: Claim, toponym: str, language: str, group_of: dict[str, str], group: int | None
) -> Explanation:
    root, source = claim["root"], claim["source"]
    given, verdict = claim["toponym_as_given"], claim["verification"]["verdict"]
    when_known = {
        "word": root and root["form"],
        # The links hold the same addresses.
        "source": re.sub(r" — https?://\S+", "", source["citation"] or ""),
        "given": given if is_another_name(given, toponym) else None,
        "note": verdict if verdict in DOUBTFUL else None,
        "group": group,
    }
    return {
        "text": text_of(claim, "explanation", language),
        "details": text_of(claim, "details", language),
        # A dict has each group once and keeps the order.
        "languages": list(dict.fromkeys(group_of[origin] for origin in claim["origin_languages"])),
        "theme": claim["origin_category"],
        "links": source["urls"],
        **{key: value for key, value in when_known.items() if value},
    }


def write_explanations(dataset: dict[str, Any], output: Path) -> None:
    group_of = group_of_each_language()
    for language in LANGUAGES:
        files: list[dict[str, list[Explanation]]] = [{} for _ in range(FILES)]
        for place in dataset["places"]:
            number = int(place["id"].removeprefix("vda-"))
            claims = in_order(shown_claims(place), place["toponym"])
            # Counted from 1. A place may have no groups.
            groups = {
                id: group_number
                for group_number, group in enumerate(place["explanation_groups"], 1)
                for id in group["claim_ids"]
            }
            files[number % FILES][place["id"]] = [
                explanation(claim, place["toponym"], language, group_of, groups.get(claim["id"]))
                for claim in claims
            ]
        folder = output / "explanations" / language
        folder.mkdir(parents=True, exist_ok=True)
        for number, places in enumerate(files):
            text = json.dumps(places, ensure_ascii=False, separators=(",", ":"))
            (folder / f"{number:02}.json").write_text(text + "\n", encoding="utf-8")
