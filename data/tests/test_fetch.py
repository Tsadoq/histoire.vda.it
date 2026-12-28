import json
import re
import socket
import subprocess
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import build
import pytest
from conftest import LocalServer

SCRIPT = Path(__file__).parent.parent / "build.py"
RELEASES = "/Tsadoq/aosta-valley-toponyms/releases"
NEWEST = f"{RELEASES}/latest/download/toponyms.json"
NEW = "99.0.0"
LARGE_LOSS = 3


def dataset(places: int, release: str = NEW) -> dict[str, Any]:
    return {
        # A stale number, since a loss must show in the places themselves.
        "metadata": {"version": release, "places": places + 100},
        "places": [{"id": f"vda-{number:05}"} for number in range(1, places + 1)],
    }


@dataclass
class Build:
    """Runs `data/build.py` with one later step, which notes what it was given."""

    server: LocalServer
    monkeypatch: pytest.MonkeyPatch
    capsys: pytest.CaptureFixture[str]
    folder: Path
    site: str
    code: int | None = None
    output: str = ""
    passed_on: list[dict[str, Any]] = field(default_factory=list)

    def publish(self, places: int, release: str = NEW) -> None:
        # GitHub sends the address of the newest file on to that of its release.
        named = f"{RELEASES}/download/v{release}/toponyms.json"
        self.server.redirects[NEWEST] = named
        self.server.answers[named] = (200, json.dumps(dataset(places, release)).encode())

    def put_online(self, places: int) -> None:
        live = {"release": "98.0.0", "places": places}
        self.server.answers["/data/release.json"] = (200, json.dumps(live).encode())

    def accept(self, root: Path, *releases: str) -> None:
        self.monkeypatch.setattr(build, "ROOT", root)
        (root / "data").mkdir()
        (root / "data" / "accepted-drops.txt").write_text("\n".join(releases) + "\n")

    def run(self, *options: str) -> None:
        self.run_exactly(
            *["--github", self.server.url, "--site", self.site],
            *["--output", str(self.folder), *options],
        )

    def run_exactly(self, *options: str) -> None:
        def later_step(names: dict[str, Any], folder: Path) -> None:
            self.passed_on.append(names)
            (folder / "later.txt").write_text("done")

        self.monkeypatch.setattr(build, "STEPS", [later_step])
        try:
            result = build.main(options)
        except SystemExit as stop:
            result = stop.code
        printed = self.capsys.readouterr()
        self.output = printed.out + printed.err
        if isinstance(result, str):
            # Python prints a text given to `sys.exit` and ends with 1.
            self.output += result
            result = 1
        self.code = result or 0

    def written(self) -> Any:
        # Looked up in the list of files, since macOS also opens `RELEASE.JSON`.
        files = {file.name: file for file in self.folder.iterdir()}
        return json.loads(files["release.json"].read_text())

    def wrote_nothing(self) -> bool:
        return not self.folder.exists() or not list(self.folder.iterdir())


@pytest.fixture
def build_run(
    server: LocalServer,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
) -> Build:
    return Build(server, monkeypatch, capsys, tmp_path / "public" / "data", server.url)


def test_large_loss_stops_the_build(build_run: Build) -> None:
    build_run.put_online(2365)
    build_run.publish(2317)
    build_run.run()
    assert build_run.code == LARGE_LOSS
    assert {"2365", "2317"} <= set(re.findall(r"\d+", build_run.output.replace(",", "")))
    assert "accepted-drops.txt" in build_run.output
    assert build_run.wrote_nothing()
    assert build_run.passed_on == []


def run_command(build_run: Build) -> subprocess.CompletedProcess[str]:
    command = [sys.executable, str(SCRIPT), "--github", build_run.server.url]
    command += ["--site", build_run.site, "--output", str(build_run.folder)]
    # From another folder, since nothing says where the command is started.
    return subprocess.run(
        command, cwd=build_run.folder.anchor, capture_output=True, text=True, check=False
    )


def test_large_loss_gives_the_command_its_own_exit_code(build_run: Build) -> None:
    build_run.put_online(2365)
    build_run.publish(2317)
    ended = run_command(build_run)
    assert ended.returncode == LARGE_LOSS, ended.stderr
    assert "2317" in ended.stderr.replace(",", "")
    assert "Traceback" not in ended.stderr
    assert build_run.wrote_nothing()


def test_other_failure_gives_the_command_another_exit_code(build_run: Build) -> None:
    build_run.put_online(2365)
    ended = run_command(build_run)
    assert ended.returncode not in (0, LARGE_LOSS)
    assert build_run.server.url + NEWEST in ended.stderr


@pytest.mark.parametrize(
    ("online", "new"),
    [
        pytest.param(2365, 2318, id="just under 2%"),
        pytest.param(100, 98, id="exactly 2%"),
        pytest.param(2365, 2500, id="more places than before"),
    ],
)
def test_small_loss_passes(build_run: Build, online: int, new: int) -> None:
    build_run.put_online(online)
    build_run.publish(new)
    build_run.run()
    assert build_run.code == 0, build_run.output
    assert build_run.written() == {"release": NEW, "places": new}


def test_accepted_loss_passes(build_run: Build, tmp_path: Path) -> None:
    build_run.accept(tmp_path, "1.4.0", NEW)
    build_run.put_online(2365)
    build_run.publish(2317)
    build_run.run()
    assert build_run.code == 0, build_run.output
    assert build_run.written() == {"release": NEW, "places": 2317}
    assert {"2365", "2317"} <= set(re.findall(r"\d+", build_run.output.replace(",", "")))


def test_loss_accepted_for_another_release_stops_the_build(
    build_run: Build, tmp_path: Path
) -> None:
    build_run.accept(tmp_path, "1.1.10")
    build_run.put_online(2365)
    build_run.publish(2317, release="1.1.1")
    build_run.run()
    assert build_run.code == LARGE_LOSS
    assert build_run.wrote_nothing()


def test_first_build_goes_on_with_no_file_online(build_run: Build) -> None:
    build_run.publish(2317)
    build_run.run()
    assert "/data/release.json" in build_run.server.asked
    assert build_run.code == 0, build_run.output
    # Says that the loss was not checked.
    assert f"{build_run.site}/data/release.json" in build_run.output
    assert build_run.written() == {"release": NEW, "places": 2317}


def refuse_name(monkeypatch: pytest.MonkeyPatch, host: str, reason: int) -> None:
    look_up = socket.getaddrinfo

    def getaddrinfo(name: Any, *args: Any, **options: Any) -> Any:
        if name == host:
            raise socket.gaierror(reason, "refused by the test")
        return look_up(name, *args, **options)

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)


# Linux has a second answer for a name without an address, which not every system knows.
@pytest.mark.parametrize(
    "reason", [name for name in ("EAI_NONAME", "EAI_NODATA") if hasattr(socket, name)]
)
def test_first_build_goes_on_before_the_site_has_an_address(
    build_run: Build, monkeypatch: pytest.MonkeyPatch, reason: str
) -> None:
    refuse_name(monkeypatch, "site.invalid", getattr(socket, reason))
    build_run.site = "http://site.invalid"
    build_run.publish(2317)
    build_run.run()
    assert build_run.code == 0, build_run.output
    assert "http://site.invalid/data/release.json" in build_run.output
    assert build_run.written() == {"release": NEW, "places": 2317}


@pytest.mark.parametrize(
    "answer",
    [
        pytest.param((503, b"Unavailable"), id="server error"),
        pytest.param((403, b"error code: 1010"), id="refused by Cloudflare"),
        pytest.param((200, b"<!doctype html>"), id="not JSON"),
        pytest.param((200, b"{}"), id="no number of places"),
        pytest.param((200, b'{"places": null}'), id="empty number of places"),
        pytest.param((200, b"[]"), id="another shape"),
    ],
)
def test_unreadable_live_file_stops_the_build(build_run: Build, answer: tuple[int, bytes]) -> None:
    build_run.server.answers["/data/release.json"] = answer
    stops_without_the_live_number(build_run)


@pytest.mark.parametrize("reason", ["EAI_AGAIN", "EAI_FAIL"])
def test_failed_name_lookup_stops_the_build(
    build_run: Build, monkeypatch: pytest.MonkeyPatch, reason: str
) -> None:
    refuse_name(monkeypatch, "site.invalid", getattr(socket, reason))
    build_run.site = "http://site.invalid"
    stops_without_the_live_number(build_run)


def test_refused_connection_stops_the_build(build_run: Build) -> None:
    with socket.socket() as unused:
        unused.bind(("127.0.0.1", 0))
        build_run.site = f"http://127.0.0.1:{unused.getsockname()[1]}"
    stops_without_the_live_number(build_run)


def test_late_answer_stops_the_build(build_run: Build, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("fetch.TIMEOUT_SECONDS", 0.2)
    build_run.put_online(2365)
    build_run.server.delays["/data/release.json"] = 1
    stops_without_the_live_number(build_run)


def stops_without_the_live_number(build_run: Build) -> None:
    # A loss could go online unseen if the build went on without the number to compare with.
    build_run.publish(2365)
    build_run.run()
    assert build_run.code not in (0, LARGE_LOSS)
    assert f"{build_run.site}/data/release.json" in build_run.output
    assert build_run.wrote_nothing()


@pytest.mark.parametrize("answer", [(404, b"Not found"), (200, b'{"metadata": {')])
def test_failed_download_stops_the_build(build_run: Build, answer: tuple[int, bytes]) -> None:
    build_run.server.answers[NEWEST] = answer
    build_run.run()
    assert build_run.code not in (0, LARGE_LOSS)
    assert build_run.server.url + NEWEST in build_run.output
    assert build_run.wrote_nothing()


def test_asks_github_and_the_live_site_unless_told_otherwise(
    build_run: Build, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    # A wrong address of the live site would switch the check off, as if nothing were online yet.
    refuse_name(monkeypatch, "github.com", socket.EAI_AGAIN)
    refuse_name(monkeypatch, "histoire.vda.it", socket.EAI_AGAIN)
    build_run.run_exactly("--output", str(build_run.folder))
    assert f"https://github.com{NEWEST}" in build_run.output

    local = tmp_path / "toponyms.json"
    local.write_text(json.dumps(dataset(2365)))
    build_run.run_exactly("--output", str(build_run.folder), "--dataset", str(local))
    assert build_run.code not in (0, LARGE_LOSS)
    assert "https://histoire.vda.it/data/release.json" in build_run.output


def test_writes_to_public_data_unless_told_otherwise(build_run: Build, tmp_path: Path) -> None:
    build_run.accept(tmp_path)
    build_run.put_online(2365)
    build_run.publish(2365)
    build_run.run_exactly("--github", build_run.server.url, "--site", build_run.site)
    assert build_run.code == 0, build_run.output
    written = [file.relative_to(tmp_path).as_posix() for file in tmp_path.rglob("*.json")]
    assert written == ["public/data/release.json"]


def test_local_file_takes_the_place_of_the_download(
    build_run: Build, released: Callable[[str], Path]
) -> None:
    build_run.run("--dataset", str(released("v1.0.0")))
    assert build_run.code == 0, build_run.output
    assert build_run.server.asked == ["/data/release.json"]
    assert build_run.written() == {"release": "1.0.0", "places": 2365}


def test_second_build_replaces_the_first(build_run: Build) -> None:
    build_run.put_online(2365)
    build_run.publish(2365)
    build_run.run()
    build_run.publish(2370, release="99.1.0")
    build_run.run()
    assert build_run.code == 0, build_run.output
    assert build_run.written() == {"release": "99.1.0", "places": 2370}


def test_later_steps_get_the_dataset_and_the_folder(build_run: Build) -> None:
    build_run.put_online(2365)
    build_run.publish(2365)
    build_run.run()
    assert build_run.passed_on == [dataset(2365)]
    assert (build_run.folder / "later.txt").read_text() == "done"
