"""Writes what the map, the filters and the search need to know of every place."""

import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PICTURES = ROOT / "pictures"

# The pictures and the map share their coordinates.
sys.path.append(str(PICTURES))
from lines import map_point
from valley import UNIT

TERRAIN = PICTURES / "input" / "heights-32m.png"
TERRAIN_CELL = 32  # metres
GROUPS = ROOT / "src" / "texts" / "language-groups.json"

type Place = dict[str, Any]


def height_at(terrain: np.ndarray, x: float, y: float, cell: int = TERRAIN_CELL) -> float:
    """The highest ground around a point of the map in metres, or 0 outside the terrain."""
    row, column = round(y * UNIT / cell), round(x * UNIT / cell)
    # A negative end would count from the opposite edge.
    rows = slice(max(row - 1, 0), max(row + 2, 0))
    columns = slice(max(column - 1, 0), max(column + 2, 0))
    return terrain[rows, columns].max(initial=0) / 10


def position(place: Place, terrain: np.ndarray) -> Place:
    if not place["coordinates"]:
        return {"x": None, "y": None, "height": None}
    x, y = map_point(place["coordinates"]["lon"], place["coordinates"]["lat"])
    return {"x": round(x, 1), "y": round(y, 1), "height": round(height_at(terrain, x, y))}


def group_of_each_language() -> dict[str, str]:
    groups = json.loads(GROUPS.read_text(encoding="utf-8"))
    return {language: group for group, languages in groups.items() for language in languages}


def shown_claims(place: Place) -> list[dict[str, Any]]:
    """The explanations that the site shows: all but those that their source does not support."""
    return [
        claim for claim in place["claims"] if claim["verification"]["verdict"] != "not_supported"
    ]


def origins(place: Place, group_of: dict[str, str]) -> dict[str, list[str]]:
    """The themes and language groups of the explanations that the site shows."""
    shown = shown_claims(place)
    languages = {language for claim in shown for language in claim["origin_languages"]}
    if lacking := sorted(languages - group_of.keys()):
        raise SystemExit(
            f"{place['id']} has languages without a group in {GROUPS.name}: {', '.join(lacking)}"
        )
    return {
        "themes": sorted({claim["origin_category"] for claim in shown}),
        "languages": sorted({group_of[language] for language in languages}),
    }


def with_words(column: list[Any]) -> tuple[list[Any], list[str]]:
    """The column with positions in a list of its words, and that list."""
    number: dict[str, int] = {}

    def numbered(word: str) -> int:
        return number.setdefault(word, len(number))

    cells = [
        [numbered(word) for word in cell] if isinstance(cell, list) else numbered(cell)
        for cell in column
    ]
    return cells, list(number)


def write_names(dataset: dict[str, Any], output: Path) -> None:
    with Image.open(TERRAIN) as picture:
        terrain = np.array(picture)
    group_of = group_of_each_language()
    places = [
        {
            "id": place["id"],
            "name": place["toponym"],
            "otherNames": place["other_names"],
            **position(place, terrain),
            "kind": place["type"],
            "exactKind": place["subtype"],
            **origins(place, group_of),
            "communes": place["communes"],
            "agreement": place["agreement"],
            "status": place["location"]["status"],
        }
        for place in dataset["places"]
    ]
    columns: dict[str, Any] = {key: [place[key] for place in places] for key in places[0]}
    words = {}
    for key in ["kind", "exactKind", "themes", "languages", "communes", "agreement", "status"]:
        columns[key], words[key] = with_words(columns[key])
    text = json.dumps({**columns, "words": words}, ensure_ascii=False, separators=(",", ":"))
    (output / "names.json").write_text(text + "\n", encoding="utf-8")
