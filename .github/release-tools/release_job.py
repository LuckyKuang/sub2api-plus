#!/usr/bin/env python3
"""Container worker for the shared publication/rehearsal build graph."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

import yaml

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent / 'tools'
if not TOOLS.is_dir():
    TOOLS = HERE.parents[1] / 'tools'
sys.path.insert(0, str(TOOLS))
import validation_runtime
import validation_checks
import release_matrix as matrix
import release_pricing as pricing


def run(*command):
    subprocess.run(command, check=True)


def configure():
    plan = json.loads(Path('.release-plan/metadata.json').read_text())
    matrix.require_head(plan['sha'])
    if Path('backend/cmd/server/VERSION').read_text().strip() != plan['version']:
        raise ValueError('source VERSION differs from the prepared version')
    repository = os.environ['GITHUB_REPOSITORY']
    owner, name = repository.split('/')
    os.environ.update(RELEASE_VERSION=plan['version'], RELEASE_SHA=plan['sha'],
                      RELEASE_DATE=plan['date'], RELEASE_TAG=plan['tag'],
                      RELEASE_MODE=plan['mode'], GORELEASER_CURRENT_TAG=plan['tag'],
                      GITHUB_REPO_OWNER=owner, GITHUB_REPO_OWNER_LOWER=owner.lower(),
                      GITHUB_REPO_NAME=name,
                      DOCKER_TAG_VERSION=plan['tag'].replace('+', '-'),
                      DRY_RUN=plan['dry_run'], RUNNER_TEMP=str(Path('.release-output').resolve()))
    Path('.release-output').mkdir(exist_ok=True)
    return plan


def verify(plan, strict):
    if strict != (plan['mode'] != 'branch-rehearsal'):
        raise ValueError('incorrect verification gate for release mode')
    command = [sys.executable, str(TOOLS / 'check_release.py'), '--repo-root', str(Path.cwd())]
    if strict:
        tag = plan['tag']
        ref = 'refs/tags/' + tag
        if matrix.git('cat-file', '-t', ref) != 'tag':
            raise ValueError('release tag must be annotated')
        if matrix.git('rev-parse', ref + '^{}') != plan['sha']:
            raise ValueError('annotated tag does not match captured source')
        if matrix.git('for-each-ref', '--format=%(contents:subject)', ref) != 'Sub2API Plus ' + tag:
            raise ValueError('unexpected release tag subject')
        branch = os.environ['DEFAULT_BRANCH']
        evidence = json.loads(Path('.release-plan/provenance.json').read_text())
        historical_main_ci = plan['mode'] == 'tag-rehearsal' and all(
            'push' in yaml.safe_load(Path('.github/workflows', name).read_text())[True]
            for name in ('backend-ci.yml', 'security-scan.yml'))
        for key, value in {'repository': os.environ['GITHUB_REPOSITORY'],
                           'sha': plan['sha'], 'tag': tag, 'mode': plan['mode'],
                           'branch': branch, 'historical_main_ci': historical_main_ci}.items():
            if evidence.get(key) != value:
                raise ValueError('host provenance differs from captured source')
        if matrix.SHA_RE.fullmatch(evidence.get('main_sha', '')) is None:
            raise ValueError('invalid host main containment evidence')
        run('git', 'merge-base', '--is-ancestor', plan['sha'], evidence['main_sha'])
        if not historical_main_ci:
            candidate = evidence.get('candidate')
            if not isinstance(candidate, dict) or candidate.get('merge') != plan['sha']:
                raise ValueError('missing exact release-candidate provenance')
            if (matrix.git('rev-list', '--parents', '-n', '1', plan['sha']).split()
                    != [plan['sha'], candidate['base'], candidate['head']]
                    or matrix.git('rev-parse', plan['sha'] + '^{tree}')
                    != matrix.git('rev-parse', candidate['head'] + '^{tree}')):
                raise ValueError('host release-candidate parents/tree differ from source')
        notes = Path('.release-plan/notes.md')
        notes.write_text(matrix.git('for-each-ref', '--format=%(contents)', ref) + '\n')
        command += ['--tag', tag, '--notes-file', str(notes), '--require-status', 'planned']
    run(*command)


def require_clean_build_source(sha):
    matrix.require_head(sha)
    if matrix.git('status', '--porcelain=v1', '--untracked-files=all'):
        raise ValueError('release build requires a clean captured source checkout')


def build_binary(plan, args):
    matrix.generate_config(argparse.Namespace(mode='build', goos=args.goos,
                           goarch=args.goarch, output='.release-build.yaml'))
    require_clean_build_source(plan['sha'])
    run('goreleaser', 'release', '--snapshot', '--clean', '--config', '.release-build.yaml',
        '--skip=validate,before,publish,announce,docker')
    require_clean_build_source(plan['sha'])
    matrix.collect(argparse.Namespace(version=plan['version'], sha=plan['sha'],
                   date=plan['date'], goos=args.goos, goarch=args.goarch, output='release-leaf'))


def verify_checksums():
    expected = {p.name: matrix.sha256(p) for p in Path('release-input').glob('sub2api_*')}
    actual = {}
    for line in Path('dist/checksums.txt').read_text().splitlines():
        digest, name = line.split(maxsplit=1)
        name = Path(name.lstrip('*')).name
        if name in actual:
            raise ValueError('duplicate publisher checksum')
        actual[name] = digest
    if actual != expected:
        raise ValueError('publisher checksums do not match the verified complete artifact set')
    return expected


def package(plan, dry_run):
    if dry_run != (plan['mode'] != 'publish'):
        raise ValueError('publication job cannot consume rehearsal evidence')
    args = argparse.Namespace(input='release-input', version=plan['version'],
                              sha=plan['sha'], date=plan['date'], output='.release-context')
    matrix.contexts(args)
    if plan['mode'] == 'branch-rehearsal':
        os.environ['TAG_MESSAGE'] = 'Branch packaging rehearsal; no publication provenance.'
    else:
        os.environ['TAG_MESSAGE'] = matrix.git(
            'for-each-ref', '--format=%(contents:body)', 'refs/tags/' + plan['tag'])
    repository = os.environ['GITHUB_REPOSITORY']
    directory = Path('.release-pricing').resolve()
    pricing.generate(repository, plan['tag'], directory)
    pricing.compare_offline(repository, plan, directory)
    matrix.generate_config(argparse.Namespace(mode='publish', output='.release-publish.yaml'))
    # Materialize and verify the upload checksums before registry or Release writes.
    run('goreleaser', 'release', '--snapshot', '--clean', '--config', '.release-publish.yaml',
        '--skip=validate,before,docker,publish,announce')
    expected = verify_checksums()
    # Only credential-free builder instance metadata and the client plugin are staged.
    os.environ['DOCKER_CONFIG'] = str(Path('.release-docker-config').resolve())
    if Path('.release-docker-config/config.json').exists():
        raise ValueError('validation must not consume host Docker credentials')
    run('bash', str(HERE / 'release-images.sh'))
    from release_oci import inspect_images
    oci = inspect_images(plan, Path('.release-output'), Path('.release-context'), repository)
    render_publication(plan)
    files = [*Path('release-input').glob('sub2api_*'), Path('dist/checksums.txt'),
             *[directory / name for name in pricing.ASSETS],
             Path('.release-output/publication.json'), Path('.release-output/notes.md'),
             *Path('.release-output').glob('sub2api-*.oci.tar')]
    report = {**plan, 'tooling_sha': Path('.release-tooling/revision').read_text().strip(),
              'oci': oci, 'pricing': json.loads((directory / 'comparison.json').read_text()),
              'archives': expected, 'verified_files': {str(p.relative_to(Path.cwd()) if p.is_absolute() else p):
                    matrix.sha256(p) for p in files}, 'publication_permissions_tested': False}
    Path('.release-output/report.json').write_text(json.dumps(report, indent=2) + '\n')


def render_publication(plan):
    release = matrix.config()['release']
    data = {'Templates': {'name': release['name_template'],
                          'body': release['header'] + '\n' + release['footer']},
            'Env': dict(os.environ), 'Tag': plan['tag'], 'Version': plan['version']}
    # Use Go's template engine for the existing GoReleaser templates, without its API publisher.
    result = subprocess.run(['go', 'run', str(HERE / 'render_notes.go')],
                            input=json.dumps(data), text=True, capture_output=True, check=True)
    publication = json.loads(result.stdout)
    Path('.release-output/publication.json').write_text(json.dumps(publication) + '\n')
    Path('.release-output/notes.md').write_text(publication['body'])


def build_frontends():
    run(*validation_checks.frontend_install_command())
    run('pnpm', '--dir', 'frontend', 'run', 'build')
    if Path('frontend-react/package.json').is_file():
        run(*validation_checks.frontend_install_command('frontend-react'))
        run('pnpm', '--dir', 'frontend-react', 'run', 'build')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('verify', 'frontend', 'binary', 'package'))
    parser.add_argument('--strict', action='store_true')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--goos')
    parser.add_argument('--goarch')
    args = parser.parse_args()
    validation_runtime.require_in_validation(tool='release worker')
    plan = configure()
    if args.action == 'verify':
        verify(plan, args.strict)
    elif args.action == 'frontend':
        build_frontends()
    elif args.action == 'binary':
        build_binary(plan, args)
    else:
        package(plan, args.dry_run)


if __name__ == '__main__':
    main()
