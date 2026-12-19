#!/usr/bin/env python3
"""Summarize release timings and validation cache outputs for GitHub jobs."""

from __future__ import annotations

import os
from pathlib import Path
import re
import sys
import time

_STAGE_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._()/-]{0,79}")
_MODE_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,39}")
_GENERATION_RE = re.compile(r"[0-9a-f]{8,64}")
_EPOCH_RE = re.compile(r"[0-9]{1,12}")


def _env(name: str) -> str:
    return os.environ.get(name, "").strip()


def classify_cache_hit(cache_hit: str | None, outcome: str = "success") -> str:
    """Label the pinned actions/cache step output without overstating a hit.

    An exact primary-key hit sets ``true`` and a miss leaves the output empty.
    ``false`` distinguishes a non-primary restore from an exact hit, but does
    not establish whether the entry was available.
    """
    state = (outcome or "").strip().lower()
    if state == "skipped":
        return "not-run"
    if state in {"failure", "cancelled", "timed_out"}:
        return "failed"
    if state != "success":
        return "unknown"
    hit = (cache_hit or "").strip().lower()
    if hit == "true":
        return "exact"
    if hit == "false":
        return "fallback-or-unavailable"
    if not hit:
        return "miss"
    return "unknown"


def format_duration(seconds: int) -> str:
    if seconds < 0:
        raise ValueError("elapsed time cannot be negative")
    hours, remainder = divmod(seconds, 3600)
    minutes, seconds = divmod(remainder, 60)
    parts = []
    if hours:
        parts.append(f"{hours}h")
    if hours or minutes:
        parts.append(f"{minutes}m")
    parts.append(f"{seconds}s")
    return " ".join(parts)


def _parse_epoch(value: str, label: str, *, required: bool = True) -> int | None:
    if not value:
        if required:
            raise ValueError(f"{label} is missing")
        return None
    if _EPOCH_RE.fullmatch(value) is None:
        raise ValueError(f"{label} must be a Unix timestamp")
    return int(value)


def _generation(value: str) -> str:
    if not value:
        return "-"
    return f"`{value}`" if _GENERATION_RE.fullmatch(value) else "unrecorded"


def render_cache_summary(
    *,
    image_result: str,
    dependency_result: str,
    image_generation: str = "",
    dependency_generation: str = "",
) -> str:
    return (
        "\n### Validation cache outcomes\n\n"
        "| Cache | Result | Generation |\n"
        "| --- | --- | --- |\n"
        f"| Validation image | `{image_result}` | {_generation(image_generation)} |\n"
        f"| Dependency generation | `{dependency_result}` | {_generation(dependency_generation)} |\n"
    )


def render_stage_summary(
    *,
    stage: str,
    mode: str,
    started_at: int,
    ended_at: int,
    workflow_started_at: int | None = None,
) -> str:
    if _STAGE_RE.fullmatch(stage) is None:
        raise ValueError("invalid release stage name")
    if _MODE_RE.fullmatch(mode) is None:
        raise ValueError("invalid release mode")
    if ended_at < started_at:
        raise ValueError("stage end time precedes its start time")
    lines = [
        "",
        "### Release stage duration",
        "",
        "| Stage | Mode | Observed |",
        "| --- | --- | --- |",
        f"| `{stage}` | `{mode}` | {format_duration(ended_at - started_at)} |",
    ]
    if workflow_started_at is not None:
        if ended_at < workflow_started_at:
            lines.extend([
                "",
                "Observed workflow time from the prepare stage start is unavailable "
                "because runner clocks disagree.",
            ])
        else:
            lines.extend([
                "",
                "Observed workflow time from the prepare stage start to this summary: "
                f"**{format_duration(ended_at - workflow_started_at)}**.",
            ])
    lines.extend([
        "",
        "Publication and rehearsal durations are reported separately by run mode. "
        "The 9-minute Release target remains a budget. "
        "This table reports observed elapsed time for the current run only.",
        "",
    ])
    return "\n".join(lines)


def _append_summary(markdown: str) -> None:
    summary = _env("GITHUB_STEP_SUMMARY")
    if not summary:
        sys.stdout.write(markdown)
        return
    path = Path(summary)
    prefix = "\n" if path.exists() and path.stat().st_size else ""
    with path.open("a", encoding="utf-8", newline="\n") as stream:
        stream.write(prefix + markdown)


def _cache_summary() -> None:
    _append_summary(render_cache_summary(
        image_result=classify_cache_hit(
            _env("SUB2API_IMAGE_CACHE_HIT"), _env("SUB2API_IMAGE_CACHE_OUTCOME")),
        dependency_result=classify_cache_hit(
            _env("SUB2API_DEPENDENCY_CACHE_HIT"), _env("SUB2API_DEPENDENCY_CACHE_OUTCOME")),
        image_generation=_env("SUB2API_IMAGE_GENERATION"),
        dependency_generation=_env("SUB2API_DEPENDENCY_GENERATION"),
    ))


def _stage_summary() -> None:
    started_at = _parse_epoch(_env("SUB2API_STAGE_STARTED_AT"), "stage start time")
    assert started_at is not None
    _append_summary(render_stage_summary(
        stage=_env("SUB2API_STAGE_NAME"),
        mode=_env("SUB2API_RELEASE_MODE"),
        started_at=started_at,
        ended_at=int(time.time()),
        workflow_started_at=_parse_epoch(
            _env("SUB2API_WORKFLOW_STARTED_AT"), "workflow start time", required=False),
    ))


def main(argv: list[str] | None = None) -> int:
    command = list(sys.argv[1:] if argv is None else argv)
    try:
        if command == ["cache"]:
            _cache_summary()
        elif command == ["stage"]:
            _stage_summary()
        else:
            raise ValueError("expected a single mode: cache or stage")
    except ValueError as error:
        print(f"release summary error: {error}", file=sys.stderr)
        return 2
    except OSError:
        print("release summary error: summary output is unavailable", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
