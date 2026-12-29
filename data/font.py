"""Cuts Geologica down to the weights and the characters that the site needs."""

import json
import string
from pathlib import Path
from typing import Any

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

SOURCE = Path(__file__).resolve().parent.parent / "src"
FULL_FONT = SOURCE / "fonts" / "Geologica[CRSV,SHRP,slnt,wght].ttf"

# None fixes an axis at its default.
AXES = {"wght": (400, 600), "CRSV": None, "SHRP": None, "slnt": None}

# The mail address and what a visitor types in the search are in none of the texts.
KEYBOARD = string.ascii_letters + string.digits + string.punctuation + " "

# In the credit lines of the publishers, which stand in the pages as they are and not in the texts.
CREDIT_SIGNS = "©®"


def write_font(dataset: dict[str, Any], output: Path) -> None:
    texts = [
        json.loads(file.read_text(encoding="utf-8")) for file in (SOURCE / "texts").glob("*.json")
    ]
    needed = {ord(character) for character in json.dumps([texts, dataset], ensure_ascii=False)}

    # The time of the build in the file would give the same font a new address each time.
    font = TTFont(FULL_FONT, recalcTimestamp=False)
    lacking = sorted(needed - font.getBestCmap().keys())
    if lacking:
        names = ", ".join(f"U+{code:04X}" for code in lacking)
        print(f"Geologica lacks {names}: the system font shows them.")

    options = subset.Options(hinting=False)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=needed, text=KEYBOARD + CREDIT_SIGNS)
    subsetter.subset(font)
    font = instancer.instantiateVariableFont(font, AXES)
    font.flavor = "woff2"
    font.save(output / "geologica.woff2")
