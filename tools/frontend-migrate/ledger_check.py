#!/usr/bin/env python3
"""Durable ledger synchronization entry point."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from frontend_migrate.cli import main

if __name__ == "__main__":
    raise SystemExit(main(["ledger", *sys.argv[1:]]))
