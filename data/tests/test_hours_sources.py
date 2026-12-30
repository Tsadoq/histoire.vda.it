"""Compares the hour tables of `docs/hours-sources.md` with the dataset.

A row of explanations is `| id | source | hour |`, under a heading that ends in the id of its peak.
"""

import json
import re
from collections.abc import Callable
from pathlib import Path

DOCUMENT = Path(__file__).resolve().parents[2] / "docs" / "hours-sources.md"

# Each peak by its id, and where the page looks from. Barbeston's hours name the place themselves.
PEAKS = {
    "vda-01160": ("Mont Emilius", "Aosta"),
    "vda-00156": ("Becca di Nona", "Aosta"),
    "vda-00124": ("Barbeston", None),
    "vda-00174": ("Grivola", "Saint-Pierre"),
    "vda-01152": ("Mont de Nona", "Pallusieux"),
}
AUTHORS = "Bétemps,Cason Angelini,Giacosa,Henry,Navillod,Perrin,Suter,Vescoz,Wikipedia".split(",")

# The hour of the page, and the sources of each hour. The hour of the page has the most sources,
# except at the Becca di Nona: two give 11, from its old name, and two give each other hour.
EMILIUS = {10: {"Suter", "Wikipedia", "Henry", "Navillod"}, 11: {"Bétemps"}}
NONA = {11: {"Suter", "Wikipedia"}, 12: {"Bétemps", "Henry"}, 15: {"Suter", "Cason Angelini"}}
BARBESTON = {"Bétemps", "Vescoz", "Henry"}
HOURS = {
    ("Mont Emilius", "Aosta"): (10, EMILIUS),
    ("Becca di Nona", "Aosta"): (11, NONA),
    ("Barbeston", "Châtillon"): (12, {12: BARBESTON}),
    ("Barbeston", "Saint-Vincent"): (14, {14: BARBESTON}),
    ("Grivola", "Saint-Pierre"): (12, {12: {"Henry"}}),
    ("Mont de Nona", "Pallusieux"): (15, {15: {"Suter"}}),
}


def authors_of(citation: str) -> list[str]:
    """The authors outside the brackets, else those inside. Of "..., via X", only X."""
    cited = citation.split(", via ")[-1]
    outside = re.sub(r"\(.*?\)", "", cited)
    return [a for a in AUTHORS if a in outside] or [a for a in AUTHORS if a in cited]


def rows() -> list[tuple[str, str, str, str]]:
    """The peak in the heading, the id, the source and the hours of each explanation."""
    found = []
    for section in re.split(r"^#+ ", DOCUMENT.read_text(encoding="utf-8"), flags=re.M):
        peak = section.split("\n")[0].partition(" (")[2].rstrip(")")
        for cells in re.findall(r"^\| ([A-Z]\d{4}) \| (.+?) \| (.+?) \|", section, flags=re.M):
            found.append((peak, *cells))
    return found


def test_each_explanation_and_author_is_listed_under_its_peak_and_nothing_else(
    released: Callable[[str], Path],
) -> None:
    dataset = json.loads(released("v1.1.0").read_text(encoding="utf-8"))
    expected = [
        (place["id"], claim["id"], author)
        for place in dataset["places"]
        if place["id"] in PEAKS
        for claim in place["claims"]
        for author in authors_of(claim["source"]["citation"])
    ]
    # Two authors in one row, or none, match no author of the dataset.
    listed = [(peak, id, ", ".join(authors_of(source))) for peak, id, source, _ in rows()]
    assert sorted(listed) == sorted(expected)


def test_each_hour_has_these_sources() -> None:
    sources: dict[tuple[str, str], dict[int, set[str]]] = {}
    for peak, _, source, hours in rows():
        name, seen_from = PEAKS[peak]
        for part in [] if hours == "none" else hours.split(", "):
            hour, _, named = part.partition(" from ")
            by_hour = sources.setdefault((name, named or seen_from), {})
            by_hour.setdefault(int(hour), set()).update(authors_of(source))
    assert sources == {key: by_hour for key, (_, by_hour) in HOURS.items()}


def test_the_table_of_the_hours_of_the_page_gives_the_same_hours_counts_and_names() -> None:
    table = DOCUMENT.read_text(encoding="utf-8").split("### Hour of the page")[1].split("\n###")[0]
    lines = re.findall(r"^\| (.+?) \| (.+?) \| (\d+) \| (.+?) \|$", table, flags=re.M)
    listed = {}
    for name, seen_from, page, counts in lines:
        found = re.findall(r"(\d+): (\d+) \((.+?)\)", counts)
        assert all(int(count) == len(set(names.split(", "))) for _, count, names in found), counts
        by_hour = {int(hour): set(names.split(", ")) for hour, _, names in found}
        listed[name, seen_from] = (int(page), by_hour)
    assert len(lines) == len(HOURS)
    assert listed == HOURS
