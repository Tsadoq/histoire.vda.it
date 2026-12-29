import threading
import time
from collections.abc import Callable, Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import urlopen

import pytest

DOWNLOADS = "https://github.com/Tsadoq/aosta-valley-toponyms/releases/download"


@pytest.fixture(scope="session")
def released(pytestconfig: pytest.Config) -> Callable[[str], Path]:
    """Gives the `toponyms.json` of a release by its tag, such as `v1.0.0`.

    The file is downloaded once and stays in pytest's cache for later runs.
    """

    def file_of(tag: str) -> Path:
        kept = pytestconfig.cache.mkdir("releases") / f"{tag}.json"
        if not kept.exists():
            # Renamed at the end, so that a broken download is never kept.
            partial = kept.with_suffix(".partial")
            with urlopen(f"{DOWNLOADS}/{tag}/toponyms.json", timeout=60) as answer:
                partial.write_bytes(answer.read())
            partial.rename(kept)
        return kept

    return file_of


class LocalServer:
    """Stands in for GitHub and for the live site."""

    def __init__(self) -> None:
        self.answers: dict[str, tuple[int, bytes]] = {}
        self.redirects: dict[str, str] = {}
        self.delays: dict[str, float] = {}
        self.asked: list[str] = []
        local = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                local.asked.append(self.path)
                time.sleep(local.delays.get(self.path, 0))
                if self.path in local.redirects:
                    self.send_response(302)
                    self.send_header("Location", local.url + local.redirects[self.path])
                    self.end_headers()
                    return
                status, body = local.answers.get(self.path, (404, b"Not found"))
                # Cloudflare, in front of the live site, refuses Python's own user agent.
                if self.headers.get("User-Agent", "").startswith("Python-urllib"):
                    status, body = 403, b"error code: 1010"
                self.send_response(status)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, format: str, *args: object) -> None:
                pass

        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.http.server_port}"


@pytest.fixture
def server() -> Iterator[LocalServer]:
    local = LocalServer()
    thread = threading.Thread(target=local.http.serve_forever, kwargs={"poll_interval": 0.01})
    thread.start()
    yield local
    local.http.shutdown()
    local.http.server_close()
    thread.join()
