import json
import socket
import sys
from collections.abc import Collection
from http.client import HTTPException
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

NEWEST = "Tsadoq/aosta-valley-toponyms/releases/latest/download/toponyms.json"
LARGEST_LOSS_PERCENT = 2
TIMEOUT_SECONDS = 60

# Tells a large loss from every other failure: Python itself ends with 1, argparse with 2.
LARGE_LOSS_EXIT_CODE = 3

# Not every system has EAI_NODATA.
NO_ADDRESS = {socket.EAI_NONAME, getattr(socket, "EAI_NODATA", socket.EAI_NONAME)}


def read_json(url: str) -> Any:
    # Cloudflare, in front of the live site, refuses Python's own user agent.
    request = Request(url, headers={"User-Agent": "static-site-build"})
    with urlopen(request, timeout=TIMEOUT_SECONDS) as answer:
        return json.load(answer)


def newest_dataset(github: str) -> dict[str, Any]:
    url = f"{github}/{NEWEST}"
    try:
        return read_json(url)
    except (OSError, HTTPException, ValueError) as error:
        raise SystemExit(f"Could not read the newest dataset from {url}: {error}") from error


def places_online(url: str) -> int | None:
    """The number of places on the live site, or None when it has no such file yet."""
    try:
        return int(read_json(url)["places"])
    except (OSError, HTTPException, ValueError, KeyError, TypeError) as error:
        if is_missing(error):
            return None
        raise SystemExit(
            f"Could not read the number of places online from {url}: {error!r}"
        ) from error


def is_missing(error: Exception) -> bool:
    if isinstance(error, HTTPError):
        return error.code == 404
    # Any other failure to look up the name says nothing about whether the site exists.
    return (
        isinstance(error, URLError)
        and isinstance(error.reason, socket.gaierror)
        and error.reason.errno in NO_ADDRESS
    )


def stop_on_large_loss(release: dict[str, Any], site: str, accepted: Collection[str]) -> None:
    url = f"{site}/data/release.json"
    online = places_online(url)
    if online is None:
        print(f"Nothing to compare the number of places with: {url} does not exist yet.")
        return
    places = release["places"]
    if (online - places) * 100 <= online * LARGEST_LOSS_PERCENT:
        return
    change = f"Release {release['release']} has {places} places, and the live site has {online}"
    if release["release"] in accepted:
        print(f"{change}. This loss is accepted.")
        return
    print(
        f"{change}: a loss of more than {LARGEST_LOSS_PERCENT}%. "
        "If it is right, add the release to data/accepted-drops.txt.",
        file=sys.stderr,
    )
    raise SystemExit(LARGE_LOSS_EXIT_CODE)
