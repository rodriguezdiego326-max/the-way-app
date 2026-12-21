#!/usr/bin/env python3
"""Disposable native PostgreSQL bridge tests; never connect to hosted services."""
from pathlib import Path
import tempfile, subprocess, sys
from run_schema_lab import Lab, find_bins, clean_env
if not __debug__: raise RuntimeError("assertions required")
with tempfile.TemporaryDirectory(prefix="solapath-adapter-",dir="/tmp") as root:
    lab=Lab(find_bins("/usr/lib/postgresql/17/bin"),Path(root))
    try:
        lab.start()
        result=subprocess.run(["node",str(Path(__file__).with_name("run-adapter-lab.mjs")),str(lab.sock),lab.bins["psql"]],env=clean_env(),timeout=90)
        sys.exit(result.returncode)
    finally: lab.close()
