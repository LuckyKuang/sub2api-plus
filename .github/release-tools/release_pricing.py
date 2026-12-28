#!/usr/bin/env python3
"""Generate and compare immutable pricing assets; only publish mode may upload."""

from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
from urllib.parse import quote

ASSETS = ("model-pricing.json", "model-pricing-manifest.json")


def capture(repository, plan, directory):
    """Host-only remote snapshot; no credentials or remote calls enter the worker."""
    existing = directory / 'existing'
    existing.mkdir(parents=True, exist_ok=True)
    (directory / 'remote.json').unlink(missing_ok=True)
    metadata = release_metadata(repository, plan['tag'], allow_missing=plan['mode'] != 'tag-rehearsal')
    names = [asset.get('name') for asset in metadata['assets']] if metadata else []
    assets = {}
    for name in ASSETS:
        if names.count(name) > 1:
            raise ValueError('duplicate immutable pricing asset')
        if name in names:
            path = existing / name
            path.unlink(missing_ok=True)
            command(['gh', 'release', 'download', plan['tag'], '--repo', repository,
                     '--pattern', name, '--dir', str(existing)])
            assets[name] = hashlib.sha256(path.read_bytes()).hexdigest()
    evidence = {'repository': repository, 'sha': plan['sha'], 'tag': plan['tag'],
                'mode': plan['mode'], 'assets': assets}
    (directory / 'remote.json').write_text(json.dumps(evidence, indent=2) + '\n')


def compare_offline(repository, plan, directory):
    evidence = json.loads((directory / 'remote.json').read_text())
    if any(evidence.get(key) != value for key, value in {
        'repository': repository, 'sha': plan['sha'], 'tag': plan['tag'], 'mode': plan['mode'],
    }.items()) or set(evidence) != {'repository', 'sha', 'tag', 'mode', 'assets'}:
        raise ValueError('pricing evidence differs from captured source')
    assets = evidence['assets']
    if not isinstance(assets, dict) or set(assets) - set(ASSETS):
        raise ValueError('invalid pricing asset evidence')
    outcomes = {}
    for name in ASSETS:
        if name in assets:
            data = (directory / 'existing' / name).read_bytes()
            if hashlib.sha256(data).hexdigest() != assets[name]:
                raise ValueError('captured pricing download changed')
            if data != (directory / name).read_bytes():
                raise ValueError('Refusing to replace immutable pricing asset: ' + name)
            outcomes[name] = 'matched'
        elif plan['mode'] == 'tag-rehearsal':
            raise ValueError('published-tag rehearsal requires both pricing assets')
        else:
            outcomes[name] = 'absent-untested' if plan['mode'] == 'branch-rehearsal' else 'new'
    (directory / 'comparison.json').write_text(json.dumps({
        'mode': plan['mode'], 'tag': plan['tag'], 'outcomes': outcomes,
    }, indent=2) + '\n')
    return outcomes


def command(argv):
    result = subprocess.run(argv, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if result.returncode:
        raise RuntimeError("pricing asset command failed")
    return result.stdout


def release_metadata(repository, tag, *, allow_missing):
    result = subprocess.run(
        ["gh", "api", f"repos/{repository}/releases/tags/{quote(tag, safe='')}"],
        text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    if result.returncode:
        if allow_missing and "HTTP 404" in result.stderr:
            # Distinguish a missing public release from inaccessible repository metadata.
            command(["gh", "api", f"repos/{repository}"])
            return None
        raise RuntimeError("cannot reliably read existing release assets")
    data = json.loads(result.stdout)
    if not isinstance(data, dict) or not isinstance(data.get("assets"), list):
        raise ValueError("invalid release asset response")
    if data.get("draft") or data.get("prerelease"):
        raise ValueError("pricing comparison requires a non-draft stable release")
    return data


def generate(repository, tag, output):
    output.mkdir(parents=True, exist_ok=True)
    shutil.copyfile("backend/resources/model-pricing/model_prices_and_context_window.json",
                    output / ASSETS[0])
    command(["go", "-C", "backend", "run", "./cmd/pricing-manifest-build",
             "--data", str(output / ASSETS[0]), "--repository", repository,
             "--tag", tag, "--manifest", str(output / ASSETS[1])])


def compare(repository, tag, mode, directory, *, upload=True):
    metadata = release_metadata(repository, tag, allow_missing=mode != "tag-rehearsal")
    names = {asset.get("name") for asset in metadata["assets"]} if metadata else set()
    outcomes = {}
    uploads = []
    existing = directory / "existing"
    existing.mkdir(exist_ok=True)
    for name in ASSETS:
        if name in names:
            # The publication preflight and final check share this workspace.
            # Remove only the disposable local download, never a remote asset.
            (existing / name).unlink(missing_ok=True)
            command(["gh", "release", "download", tag, "--repo", repository,
                     "--pattern", name, "--dir", str(existing)])
            if (existing / name).read_bytes() != (directory / name).read_bytes():
                raise ValueError("Refusing to replace immutable pricing asset: " + name)
            outcomes[name] = "matched"
        else:
            if mode == "tag-rehearsal":
                raise ValueError("published-tag rehearsal requires both pricing assets")
            outcomes[name] = "absent-untested" if mode == "branch-rehearsal" else "new"
            uploads.append(str(directory / name) + "#" + name)
    if mode == "publish" and uploads and upload:
        if os.environ.get("RELEASE_MODE") != "publish":
            raise ValueError("pricing upload requires verified publication mode")
        command(["gh", "release", "upload", tag, "--repo", repository, *uploads])
    (directory / "comparison.json").write_text(json.dumps({
        "mode": mode, "tag": tag, "outcomes": outcomes,
    }, indent=2) + "\n")
    return outcomes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("generate", "compare", "status"))
    parser.add_argument("--repository", required=True)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--mode", choices=("publish", "tag-rehearsal", "branch-rehearsal"), required=True)
    parser.add_argument("--directory", type=Path, default=Path(".release-pricing"))
    args = parser.parse_args()
    if args.action == "generate":
        generate(args.repository, args.tag, args.directory)
    elif args.action == "compare":
        compare(args.repository, args.tag, args.mode, args.directory)
    else:
        data = release_metadata(args.repository, args.tag, allow_missing=True)
        print("true" if data else "false")

if __name__ == "__main__":
    main()
