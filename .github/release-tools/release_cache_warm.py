#!/usr/bin/env python3
"""Populate trusted default-branch release caches without producing release evidence."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
if str(ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(ROOT / "tools"))

import release_matrix
import validation_checks
import validation_runtime


def architecture(machine: str | None = None) -> str:
    value = (machine or platform.machine()).lower()
    mapping = {
        "aarch64": "arm64",
        "amd64": "amd64",
        "arm64": "arm64",
        "x86_64": "amd64",
    }
    if value not in mapping:
        raise ValueError(f"unsupported cache-warm architecture: {value}")
    return mapping[value]


def binary_targets(
    machine: str | None = None,
    *,
    goos: str | None = None,
    goarch: str | None = None,
) -> list[dict[str, str]]:
    arch = architecture(machine)
    targets = release_matrix.targets()
    if (goos is None) != (goarch is None):
        raise ValueError("cache warm requires both goos and goarch")
    if goos is not None and goarch is not None:
        target = {"goos": goos, "goarch": goarch}
        if target not in targets:
            raise ValueError(f"unsupported release cache-warm target: {goos}/{goarch}")
        if goarch != arch:
            raise ValueError(
                f"release cache-warm target {goos}/{goarch} does not match runner architecture {arch}"
            )
        return [target]
    selected = [target for target in targets if target["goarch"] == arch]
    if not selected:
        raise ValueError(f"no release targets for cache-warm architecture: {arch}")
    return selected


def run(command: list[str], *, env: dict[str, str] | None = None) -> None:
    print("+ " + " ".join(command), flush=True)
    subprocess.run(command, cwd=ROOT, env=env, check=True)


def warm_frontend() -> None:
    # The warm pass only installs frozen inputs. Every release still performs
    # its own frozen install and complete production build.
    run(validation_checks.frontend_install_command('frontend-react'))


def warm_binary(
    machine: str | None = None,
    *,
    goos: str | None = None,
    goarch: str | None = None,
) -> None:
    targets = binary_targets(machine, goos=goos, goarch=goarch)
    # A clean checkout has no frontend artifact yet. Compiling with a small
    # placeholder warms unchanged Go packages for the runner architecture. The
    # release build still embeds the verified production frontend.
    dist = ROOT / "backend/internal/web/dist"
    created_dist = not dist.exists()
    placeholder = dist / "cache-warm.html"
    created_placeholder = False
    try:
        dist.mkdir(parents=True, exist_ok=True)
        if not dist.is_dir():
            raise NotADirectoryError(f"frontend embed directory is not a directory: {dist}")
        if not any(path.is_file() for path in dist.rglob("*")):
            with placeholder.open("x", encoding="utf-8") as stream:
                created_placeholder = True
                stream.write("cache warm only\n")
        with tempfile.TemporaryDirectory(prefix="sub2api-cache-warm-") as temporary:
            for target in targets:
                env = os.environ.copy()
                env.update(
                    CGO_ENABLED="0",
                    GOOS=target["goos"],
                    GOARCH=target["goarch"],
                )
                output = Path(temporary) / f"{target['goos']}-{target['goarch']}-sub2api"
                run(
                    [
                        "go",
                        "-C",
                        "backend",
                        "build",
                        "-tags=embed",
                        "-o",
                        str(output),
                        "./cmd/server",
                    ],
                    env=env,
                )
    finally:
        if created_placeholder:
            placeholder.unlink(missing_ok=True)
        if created_dist:
            try:
                dist.rmdir()
            except FileNotFoundError:
                pass
            except OSError:
                # Preserve anything unexpected that appeared during compilation.
                pass


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("frontend", "binary"))
    parser.add_argument("--goos")
    parser.add_argument("--goarch")
    args = parser.parse_args()
    validation_runtime.require_in_validation(tool="release cache warm")
    if args.kind == "frontend":
        if args.goos is not None or args.goarch is not None:
            parser.error("frontend cache warm does not accept target arguments")
        warm_frontend()
    else:
        warm_binary(goos=args.goos, goarch=args.goarch)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
