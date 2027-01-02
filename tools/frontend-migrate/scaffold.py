#!/usr/bin/env python3
"""Playbook scaffold entry point; defaults to an unverified dry run."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from frontend_migrate.cli import wrapper_main

if __name__ == "__main__":
    argv = sys.argv[1:]
    if "--write" not in argv and "--help" not in argv and "-h" not in argv:
        argv.append("--write")
    raise SystemExit(wrapper_main("scaffold", argv))
