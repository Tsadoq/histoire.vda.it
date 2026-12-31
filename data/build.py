"""Prepares the data of the site, before Astro builds it."""

import argparse
import json
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

import clouds
import explanations
import families
import fetch
import font
import heights
import hours
import names

ROOT = Path(__file__).resolve().parent.parent

# Each step gets the dataset and the folder to write to.
STEPS: list[Callable[[dict[str, Any], Path], None]] = [
    font.write_font,
    heights.write_heights,
    names.write_names,
    explanations.write_explanations,
    families.write_families,
    hours.write_hours,
    clouds.write_clouds,
]


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--github", default="https://github.com")
    parser.add_argument("--site", default="https://histoire.vda.it")
    parser.add_argument("--dataset", type=Path, help="a local file in place of the newest release")
    parser.add_argument("--output", type=Path, default=ROOT / "public" / "data")
    options = parser.parse_args(argv)

    if options.dataset:
        dataset = json.loads(options.dataset.read_text(encoding="utf-8"))
    else:
        dataset = fetch.newest_dataset(options.github)
    release = {"release": dataset["metadata"]["version"], "places": len(dataset["places"])}
    # The releases that may lose many places, one per line.
    accepted = (ROOT / "data" / "accepted-drops.txt").read_text(encoding="utf-8").split()
    fetch.stop_on_large_loss(release, options.site, accepted)

    options.output.mkdir(parents=True, exist_ok=True)
    (options.output / "release.json").write_text(json.dumps(release) + "\n", encoding="utf-8")
    print(f"Release {release['release']} with {release['places']} places.")
    for step in STEPS:
        step(dataset, options.output)


if __name__ == "__main__":
    main()
