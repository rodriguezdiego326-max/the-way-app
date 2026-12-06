#!/usr/bin/env python3
"""Inject a deliberate SQL error before COMMIT, for disposable CI only."""
from pathlib import Path
import sys

source, target = map(Path, sys.argv[1:])
sql = source.read_text(encoding="utf-8")
if not sql.endswith("COMMIT;\n"):
    raise SystemExit("Unexpected migration ending")
tag = chr(36) + "rollback_probe" + chr(36)
failure = f"DO {tag} BEGIN RAISE EXCEPTION 'build215_expected_rollback_probe'; END {tag};\n"
target.write_text(sql[:-len("COMMIT;\n")] + failure + "COMMIT;\n", encoding="utf-8")
