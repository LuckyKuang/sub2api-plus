#!/usr/bin/env python3
"""Manifest schema and mapping gate entry point."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from frontend_migrate.cli import wrapper_main

if __name__ == "__main__":
    raise SystemExit(wrapper_main("manifest", sys.argv[1:]))
