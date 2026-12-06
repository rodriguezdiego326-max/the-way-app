#!/usr/bin/env python3
"""Assemble tested Build 217 analytics candidates in one explicit transaction."""
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
parts = []
for name in ("overview", "insights"):
    path = root / "docs" / "security" / f"owner-{name}-candidate.sql"
    lines = path.read_text(encoding="utf-8").splitlines()
    starts = [i for i, line in enumerate(lines) if line.strip().lower() == "begin;"]
    ends = [i for i, line in enumerate(lines) if line.strip().lower() == "commit;"]
    if len(starts) != 1 or len(ends) != 1 or starts[0] >= ends[0]:
        raise SystemExit(f"Unexpected outer transaction in {path.name}")
    if any(line.strip() and not line.lstrip().startswith("--") for line in lines[:starts[0]] + lines[ends[0]+1:]):
        raise SystemExit(f"Unexpected SQL outside transaction in {path.name}")
    parts.append(f"-- Source: {path.name}\n" + "\n".join(lines[starts[0]+1:ends[0]]))
sys.stdout.write("-- Build 217 combined candidate; explicit atomic schema transaction.\nBEGIN;\n\n" + "\n\n".join(parts) + "\n\nCOMMIT;\n")
