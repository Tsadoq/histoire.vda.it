import copy
import json
import re
import string
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import build
import pytest
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent.parent


def strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from strings(item)


def characters(value: Any) -> set[str]:
    return set("".join(strings(value)))


def in_font(font: TTFont) -> set[str]:
    return {chr(code) for code in font.getBestCmap()}


def codes(found: set[str]) -> set[str]:
    return {f"U+{ord(character):04X}" for character in found}


def shapes(font: TTFont, characters: set[str], weight: int) -> dict[str, tuple[float, ...]]:
    """The width and the box of each character, with the other axes at their defaults."""
    names = font.getBestCmap()
    glyphs = font.getGlyphSet(location={"wght": weight})
    found = {}
    for character in characters:
        glyph = glyphs[names[ord(character)]]
        pen = BoundsPen(glyphs)
        glyph.draw(pen)
        # A space has no box.
        found[character] = (glyph.width, *(pen.bounds or ()))
    return found


def features(font: TTFont, table: str) -> set[str]:
    return {record.FeatureTag for record in font[table].table.FeatureList.FeatureRecord}


@dataclass
class Cut:
    file: Path
    font: TTFont
    printed: str


@pytest.fixture
def cut(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> Callable[[dict[str, Any]], Cut]:
    def run(dataset: dict[str, Any]) -> Cut:
        steps = [step for step in build.STEPS if step.__module__ == "font"]
        assert len(steps) == 1, "data/font.py has no step in build.STEPS"
        steps[0](dataset, tmp_path)
        [file] = tmp_path.rglob("*.woff2")
        return Cut(file, TTFont(file), capsys.readouterr().out)

    return run


@pytest.fixture
def dataset(released: Callable[[str], Path]) -> dict[str, Any]:
    return json.loads(released("v1.0.0").read_text(encoding="utf-8"))


@pytest.fixture
def full_font() -> TTFont:
    """The font as its makers publish it."""
    files = list((ROOT / "src" / "fonts").glob("*.ttf"))
    assert len(files) == 1, "src/fonts/ does not have the full font as one .ttf file"
    return TTFont(files[0])


@pytest.fixture
def geologica(full_font: TTFont) -> set[str]:
    return in_font(full_font)


@pytest.fixture
def needed(dataset: dict[str, Any]) -> set[str]:
    texts = [
        json.loads(file.read_text(encoding="utf-8"))
        for file in (ROOT / "src" / "texts").glob("*.json")
    ]
    assert texts
    return characters(texts) | characters(dataset)


def test_every_needed_character_is_in_the_font(
    cut: Callable[[dict[str, Any]], Cut],
    dataset: dict[str, Any],
    needed: set[str],
    geologica: set[str],
) -> None:
    assert codes((needed & geologica) - in_font(cut(dataset).font)) == set()


def test_characters_of_a_later_release_are_in_the_font(
    cut: Callable[[dict[str, Any]], Cut],
    dataset: dict[str, Any],
    needed: set[str],
    geologica: set[str],
) -> None:
    new = sorted(character for character in geologica - needed if character.isalpha())[:4]
    assert len(new) == 4
    later = copy.deepcopy(dataset)
    place = later["places"][0]
    place["toponym"] += new[0]
    place["other_names"].append(new[1])
    # Release 1.0.0 has no English yet.
    place["claims"][0]["explanation"]["en"] = new[2]
    place["claims"][0]["details"]["en"] = new[3]

    assert codes(set(new) - in_font(cut(later).font)) == set()


def test_what_a_visitor_can_type_is_in_the_font(
    cut: Callable[[dict[str, Any]], Cut], dataset: dict[str, Any]
) -> None:
    dataset["places"] = []
    keyboard = set(string.printable) - set(string.whitespace) | {" "}
    assert codes(keyboard - in_font(cut(dataset).font)) == set()


def test_the_signs_in_the_credit_lines_of_publishers_are_in_the_font(
    cut: Callable[[dict[str, Any]], Cut], dataset: dict[str, Any]
) -> None:
    dataset["places"] = []
    assert codes(set("©®") - in_font(cut(dataset).font)) == set()


def test_the_same_dataset_gives_the_same_file(
    cut: Callable[[dict[str, Any]], Cut],
    dataset: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Stands for the clock where fontTools writes the time of the build into a font.
    monkeypatch.setenv("SOURCE_DATE_EPOCH", "1700000000")
    first = cut(dataset).file.read_bytes()
    monkeypatch.setenv("SOURCE_DATE_EPOCH", "1800000000")
    assert cut(dataset).file.read_bytes() == first


def test_characters_that_geologica_lacks_are_listed(
    cut: Callable[[dict[str, Any]], Cut],
    dataset: dict[str, Any],
    needed: set[str],
    geologica: set[str],
) -> None:
    lacking = "\u4e00"
    assert lacking not in geologica
    dataset["places"][0]["toponym"] += lacking

    listed = set(re.findall(r"U\+[0-9A-F]{4,6}", cut(dataset).printed))

    assert listed == codes((needed | {lacking}) - geologica)


def test_the_font_is_one_small_file_with_the_weights_400_to_600(
    cut: Callable[[dict[str, Any]], Cut], dataset: dict[str, Any]
) -> None:
    result = cut(dataset)

    assert result.font.flavor == "woff2"
    weights = {
        axis.axisTag: (axis.minValue, axis.maxValue) for axis in result.font["fvar"].axes
    }["wght"]
    assert weights == (400, 600)
    assert result.file.stat().st_size < 20_000


@pytest.mark.parametrize("weight", [400, 600])
def test_each_character_keeps_its_shape(
    cut: Callable[[dict[str, Any]], Cut],
    dataset: dict[str, Any],
    full_font: TTFont,
    weight: int,
) -> None:
    small = cut(dataset).font
    characters = in_font(small)
    actual = shapes(small, characters, weight)
    expected = shapes(full_font, characters, weight)

    # Cutting the axes rounds each point to a whole unit, of which 2,000 make the font size.
    changed = {
        character
        for character in characters
        if len(actual[character]) != len(expected[character])
        or any(abs(a - b) > 2 for a, b in zip(actual[character], expected[character]))
    }
    assert codes(changed) == set()


def test_the_font_keeps_its_kerning_and_accent_positions(
    cut: Callable[[dict[str, Any]], Cut], dataset: dict[str, Any]
) -> None:
    assert {"kern", "mark"} <= features(cut(dataset).font, "GPOS")


def test_the_letters_are_not_cursive(
    cut: Callable[[dict[str, Any]], Cut], dataset: dict[str, Any]
) -> None:
    # The cursive axis leaves the letters alone and swaps them for others through this feature.
    assert "rvrn" not in features(cut(dataset).font, "GSUB")
