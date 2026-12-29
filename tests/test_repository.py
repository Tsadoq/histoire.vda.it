import hashlib
import subprocess
from pathlib import Path

ROOT = Path(__file__).parent.parent


def test_prototype_stays_out_of_git() -> None:
    # Without the personal ignore file, which could hide that the repository's rule is missing.
    result = subprocess.run(
        ["git", "-c", "core.excludesFile=/dev/null", "check-ignore", "prototype/index.html"],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr or "prototype/ is not ignored"


def test_licence_is_the_official_text() -> None:
    # A changed text may not carry the name PolyForm.
    text = (ROOT / "LICENSE").read_bytes()
    official = "c0ea4a896d2c8c394b29f9427589996db826cd501c512279ff0ed3ef48fabbe5"
    assert hashlib.sha256(text).hexdigest() == official


def test_readme_has_the_notice_that_every_copy_must_carry() -> None:
    lines = (ROOT / "README.md").read_text(encoding="utf-8").splitlines()
    notice = "Required Notice: Copyright Matteo Villosio"
    assert any(line.startswith(notice) for line in lines)
