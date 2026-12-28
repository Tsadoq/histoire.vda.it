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
