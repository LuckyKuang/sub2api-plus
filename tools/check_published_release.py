#!/usr/bin/env python3
"""Read-only CI verification for an already published immutable release."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
RELEASE_CLI = ROOT / "skills" / "release-cli" / "scripts"
if str(RELEASE_CLI) not in sys.path:
    sys.path.insert(0, str(RELEASE_CLI))

import release_cli


def verify(repository: str, tag: str) -> str:
    release_cli.validate_tag(tag)
    published = release_cli.require_published_remote_tag(repository, tag)
    release_cli.require_release_workflow_success(repository, tag, published.target)
    release_cli.verify_release(repository, tag)
    return published.target


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Verify a published release without requesting mutation rights."
    )
    parser.add_argument("--repository", required=True)
    parser.add_argument("--tag", required=True)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--output', type=Path, help='host capture of verified remote metadata')
    mode.add_argument('--evidence', type=Path, help='offline verification of captured metadata')
    args = parser.parse_args()

    if args.repository != release_cli.EXPECTED_REPOSITORY:
        parser.error(
            f"--repository must be {release_cli.EXPECTED_REPOSITORY}"
        )
    try:
        if args.evidence:
            target = release_cli.capture(['git', 'rev-parse', 'refs/tags/' + args.tag + '^{}'], cwd=Path.cwd())
            expected = {'repository': args.repository, 'tag': args.tag, 'target': target}
            if json.loads(args.evidence.read_text()) != expected:
                raise release_cli.ReleaseCliError('published evidence differs from local immutable tag')
        else:
            target = verify(args.repository, args.tag)
            if args.output:
                args.output.write_text(json.dumps({
                    'repository': args.repository, 'tag': args.tag, 'target': target,
                }) + '\n')
    except release_cli.ReleaseCliError as error:
        print(f"Published release verification failed: {error}", file=sys.stderr)
        return 1

    print(
        f"Published release verified: {args.tag} at {target}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
