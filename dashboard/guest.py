"""Run dashboard contracts against both emulated ARM64 release CLIs."""
from pathlib import Path
import unittest
from unittest.mock import patch

import server


if __name__ == "__main__":
    folder = Path(__file__).resolve().parents[1] / "target/emulated"
    binaries = {name: str(folder / name) for name in ("blood", "rust")}
    if not all(Path(path).is_file() for path in binaries.values()):
        raise SystemExit("Build both ARM64 wrappers with comparison/emulate.sh build first.")
    with patch.dict(server.BINARIES, binaries):
        tests = unittest.defaultTestLoader.loadTestsFromNames([
            "test_evaluation", "test_recovery", "test_v02", "test_v021", "test_workspace.WorkspaceTests."
            "test_conditional_display_rechecks_workspace_inputs",
        ])
        result = unittest.TextTestRunner(verbosity=2).run(tests)
        if not result.wasSuccessful():
            raise SystemExit(1)
