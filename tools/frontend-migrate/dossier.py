#!/usr/bin/env python3
"""Compatibility entry point documented by the migration playbook."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from frontend_migrate.cli import wrapper_main

if __name__ == "__main__":
    raise SystemExit(wrapper_main("dossier", sys.argv[1:]))
