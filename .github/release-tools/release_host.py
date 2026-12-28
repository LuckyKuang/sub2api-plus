#!/usr/bin/env python3
"""Authenticated host metadata gates and transport of container-verified bytes."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent / 'tools'
if not TOOLS.is_dir():
    TOOLS = HERE.parents[1] / 'tools'
sys.path.insert(0, str(TOOLS))
import workflow_provenance as provenance
import check_published_release as published
import release_pricing as pricing


def run(*command):
    result = subprocess.run(command, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if result.returncode:
        raise RuntimeError('host release command failed: ' + command[0])
    return result.stdout.strip()


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def attest(repository, plan):
    Path('.release-plan/provenance.json').unlink(missing_ok=True)
    branch = os.environ['DEFAULT_BRANCH']
    main = provenance.github_json(repository, 'git/ref/heads/' + quote(branch, safe=''))
    main_object = main.get('object') if isinstance(main, dict) else None
    main_sha = main_object.get('sha') if isinstance(main_object, dict) else None
    if not isinstance(main_sha, str) or provenance.SHA_RE.fullmatch(main_sha) is None:
        raise ValueError('invalid remote main SHA')
    run('git', 'merge-base', '--is-ancestor', plan['sha'], main_sha)
    historical = plan['mode'] == 'tag-rehearsal' and plan['historical_main_ci']
    if plan['mode'] == 'tag-rehearsal':
        if published.verify(repository, plan['tag']) != plan['sha']:
            raise ValueError('published tag differs from captured source')
    if historical:
        provenance.require_successful_workflows(
            provenance.list_branch_runs(repository, branch, plan['sha']),
            branch=branch, sha=plan['sha'])
        candidate = None
    else:
        candidate = provenance.verify_release_candidate(repository, branch, plan['sha'], root=Path.cwd())
    evidence = {'repository': repository, 'sha': plan['sha'], 'tag': plan['tag'],
                'mode': plan['mode'], 'branch': branch, 'main_sha': main_sha,
                'historical_main_ci': historical, 'candidate': candidate}
    Path('.release-plan/provenance.json').write_text(json.dumps(evidence, indent=2) + '\n')


def publish(repository, plan):
    if (plan['mode'] != 'publish' or plan['dry_run'] != 'false'
            or os.environ.get('GITHUB_REF') != 'refs/tags/' + plan['tag']):
        raise ValueError('host publication requires the verified eligible tag')
    report_path = Path('.release-output/report.json')
    report = json.loads(report_path.read_text())
    if any(report.get(key) != value for key, value in plan.items()):
        raise ValueError('publication report differs from the captured source')
    if report.get('tooling_sha') != Path('.release-tooling/revision').read_text().strip():
        raise ValueError('publication tooling differs from verified tooling')
    if len(report.get('oci', [])) != 2 or not report.get('verified_files'):
        raise ValueError('missing container publication evidence')
    for name, expected in report['verified_files'].items():
        path = Path(name)
        if path.is_absolute() or '..' in path.parts or path.is_symlink() or digest(path) != expected:
            raise ValueError('verified publication bytes changed')
    paths = [*sorted(Path('release-input').glob('sub2api_*')), Path('dist/checksums.txt')]
    required = {str(p) for p in paths} | {
        '.release-pricing/' + name for name in pricing.ASSETS
    } | {'.release-output/' + name for name in
         ('notes.md', 'publication.json', 'sub2api-amd64.oci.tar', 'sub2api-arm64.oci.tar')}
    if len(paths) != 6 or set(report['verified_files']) != required:
        raise ValueError('incomplete verified publication file set')
    # Recheck immutable remote bytes immediately before the first external write.
    pricing.compare(repository, plan['tag'], 'publish', Path('.release-pricing'), upload=False)
    metadata = pricing.release_metadata(repository, plan['tag'], allow_missing=True)
    names = [asset.get('name') for asset in metadata['assets']] if metadata else []
    uploads = []
    for path in paths:
        if names.count(path.name) > 1:
            raise ValueError('duplicate immutable release asset')
        if path.name in names:
            existing = Path('.release-output/existing')
            existing.mkdir(exist_ok=True)
            (existing / path.name).unlink(missing_ok=True)
            run('gh', 'release', 'download', plan['tag'], '--repo', repository,
                '--pattern', path.name, '--dir', str(existing))
            if digest(existing / path.name) != digest(path):
                raise ValueError('Refusing to replace immutable release asset')
        else:
            uploads.append(path)
    registry = 'ghcr.io/' + repository.split('/')[0].lower() + '/sub2api-plus'
    tag = plan['tag'].replace('+', '-')
    images = []
    if {item['architecture'] for item in report['oci']} != {'amd64', 'arm64'}:
        raise ValueError('publication requires both verified image architectures')
    for item in report['oci']:
        image = f"{registry}:{tag}-{item['architecture']}"
        if run('docker', 'image', 'inspect', '--format={{.Id}}', image) != item['config']:
            raise ValueError('loaded image differs from the verified OCI config')
        images.append(image)
    for image in images:
        run('docker', 'push', image)
    major, minor = plan['version'].split('.')[:2]
    run('docker', 'buildx', 'imagetools', 'create', '--tag', registry + ':' + tag,
        '--tag', registry + ':latest', '--tag', registry + ':' + major + '.' + minor,
        '--tag', registry + ':' + major, *images)
    publication = json.loads(Path('.release-output/publication.json').read_text())
    if metadata is None:
        run('gh', 'release', 'create', plan['tag'], '--repo', repository, '--verify-tag',
            '--title', publication['name'], '--notes-file', '.release-output/notes.md')
    for path in uploads:
        run('gh', 'release', 'upload', plan['tag'], '--repo', repository, str(path))
    os.environ['RELEASE_MODE'] = 'publish'
    pricing.compare(repository, plan['tag'], 'publish', Path('.release-pricing'))
    report['publication_permissions_tested'] = True
    report_path.write_text(json.dumps(report, indent=2) + '\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('attest', 'capture-pricing', 'publish'))
    args = parser.parse_args()
    if os.environ.get('SUB2API_IN_VALIDATION') == '1':
        raise ValueError('GitHub release operations are host-only')
    run('gh', 'auth', 'status')
    plan = json.loads(Path('.release-plan/metadata.json').read_text())
    repository = os.environ['GITHUB_REPOSITORY']
    if run('git', 'rev-parse', 'HEAD') != plan['sha']:
        raise ValueError('host source differs from captured source')
    if args.action == 'attest':
        attest(repository, plan)
    elif args.action == 'capture-pricing':
        pricing.capture(repository, plan, Path('.release-pricing'))
    else:
        publish(repository, plan)


if __name__ == '__main__':
    main()
