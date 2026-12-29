"""Writes which places have names that come from the same old word."""

import json
import re
import unicodedata
from collections import Counter, defaultdict
from collections.abc import Iterator
from difflib import SequenceMatcher
from itertools import combinations
from pathlib import Path
from typing import Any, NamedTuple

from names import shown_claims

# Too general to show that two similar spellings are one word.
GENERAL_MEANINGS = {
    "personal name",
    "roman personal name",
    "latin personal name",
    "germanic personal name",
    "family name",
    "roman family name",
    "surname",
    "summit",
}
# Two meanings that share only these are different, and "personal name" alone is no meaning.
# Not "or": the meanings of `picetum`, "place planted with firs or spruces" and "spruce or fir
# grove", share only that.
VAGUE_WORDS = set("a an and family high in name of personal place roman small the to with".split())


class OldWord(NamedTuple):
    """The word that one explanation gives for the name of a place."""

    place: str
    spelling: str
    meaning: str


def spelling_of(form: str) -> str:
    """The word without accents and marks such as `*`, but with those between several words."""
    decomposed = unicodedata.normalize("NFD", form.lower())
    without_brackets = re.sub(r"\(.*?\)|\[.*?\]", " ", decomposed)
    kept = re.sub(r"[^\w\s,;/+<>→-]", "", without_brackets)
    return " ".join(kept.split())


def whole_meanings(meaning: str) -> set[str]:
    parts = re.split(r"[;,]| or ", re.sub(r"\(.*?\)", "", meaning))
    return {part.strip() for part in parts} - GENERAL_MEANINGS - {""}


def telling_words(meaning: str) -> set[str]:
    return set(re.findall(r"\w+", meaning)) - VAGUE_WORDS


def old_words(dataset: dict[str, Any]) -> list[OldWord]:
    roots = [
        (place["id"], claim["root"])
        for place in dataset["places"]
        for claim in shown_claims(place)
        if claim["root"]
    ]
    words = [
        OldWord(place, spelling_of(root["form"] or ""), (root["meaning"] or "").lower())
        for place, root in roots
    ]
    return [word for word in words if word.spelling]


def may_mean_the_same(one: OldWord, other: OldWord) -> bool:
    """Whether the meanings share a word, or one of the two has no meaning that could differ."""
    first, second = telling_words(one.meaning), telling_words(other.meaning)
    return not first or not second or not first.isdisjoint(second)


def alike(one: OldWord, other: OldWord) -> bool:
    # The order changes the ratio.
    later, earlier = sorted([one.spelling, other.spelling], reverse=True)
    least = 0.6 if later[0] == earlier[0] else 0.8
    return SequenceMatcher(None, later, earlier).ratio() >= least


def related(words: list[OldWord]) -> Iterator[tuple[int, int]]:
    """The pairs of words, as positions in the list, that are one word."""
    groups = defaultdict(list)
    for number, word in enumerate(words):
        groups[may_mean_the_same, word.spelling].append(number)
        for meaning in whole_meanings(word.meaning):
            groups[alike, meaning].append(number)
    for (is_one_word, _), numbers in groups.items():
        for one, other in combinations(numbers, 2):
            if is_one_word(words[one], words[other]):
                yield one, other


def families(words: list[OldWord]) -> list[tuple[str, list[str]]]:
    """The most frequent spelling and the places of each family, the largest family first."""
    family_of = [[number] for number in range(len(words))]
    for one, other in related(words):
        if family_of[one] is not family_of[other]:
            family_of[one].extend(family_of[other])
            for number in family_of[other]:
                family_of[number] = family_of[one]

    # Of equally frequent spellings, the one that comes first in the dataset names the family.
    # The first within the family would be `roveunna` in the family of `ruina`.
    all_spellings = list(dict.fromkeys(word.spelling for word in words))
    found = []
    for family in dict.fromkeys(tuple(sorted(family)) for family in family_of):
        members = [words[number] for number in family]
        frequency = Counter(member.spelling for member in members)
        spelling = max(all_spellings, key=lambda spelling: frequency[spelling])
        places = list(dict.fromkeys(member.place for member in members))
        if len(places) > 1:
            found.append((spelling, places))
    return sorted(found, key=lambda family: len(family[1]), reverse=True)


def write_families(dataset: dict[str, Any], output: Path) -> None:
    text = json.dumps(families(old_words(dataset)), ensure_ascii=False, separators=(",", ":"))
    (output / "families.json").write_text(text + "\n", encoding="utf-8")
