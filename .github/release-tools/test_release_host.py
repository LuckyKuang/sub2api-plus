"""Identity boundary scenarios: success, rejection, immutable bytes and write ordering."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
import release_host as host
import release_job as worker
import release_pricing as pricing

ROOT = Path(__file__).resolve().parents[2]
TAG = 'v9.8.7+custom.009'
SHA = 'a' * 40
PLAN = {'sha': SHA, 'tag': TAG, 'version': TAG[1:], 'date': '2026-10-09T01:02:03Z',
        'mode': 'publish', 'dry_run': 'false', 'historical_main_ci': False}


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        before = Path.cwd()
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.addCleanup(os.chdir, before)
        os.chdir(temporary.name)
        for name in ('.release-output', '.release-pricing', '.release-plan', '.release-tooling',
                     'release-input', 'dist'):
            Path(name).mkdir()


class OfflinePricingTests(WorkspaceTests):
    # Existing immutable bytes must match; absence is untested for branches and
    # forbidden for published tags. A source swap or download tamper fails closed.
    # Comparison itself must never invoke gh, generate Go output, or upload.
    def test_capture_is_bound_and_comparison_is_network_free(self):
        for name in pricing.ASSETS:
            Path('.release-pricing', name).write_bytes(b'catalog')
        metadata = {'assets': [{'name': n} for n in pricing.ASSETS]}
        def download(argv):
            Path(argv[-1], argv[argv.index('--pattern') + 1]).write_bytes(b'catalog')
        with patch.object(pricing, 'release_metadata', return_value=metadata), \
             patch.object(pricing, 'command', side_effect=download):
            pricing.capture('owner/repo', PLAN, Path('.release-pricing'))
        with patch.object(pricing, 'command', side_effect=AssertionError('remote operation')):
            self.assertEqual(set(pricing.compare_offline('owner/repo', PLAN,
                Path('.release-pricing')).values()), {'matched'})
            with self.assertRaisesRegex(ValueError, 'captured source'):
                pricing.compare_offline('owner/repo', {**PLAN, 'sha': 'b' * 40}, Path('.release-pricing'))
            Path('.release-pricing/existing', pricing.ASSETS[0]).write_bytes(b'tamper')
            with self.assertRaisesRegex(ValueError, 'download changed'):
                pricing.compare_offline('owner/repo', PLAN, Path('.release-pricing'))

    def test_absence_and_changed_generated_bytes_have_distinct_outcomes(self):
        for name in pricing.ASSETS:
            Path('.release-pricing', name).write_bytes(b'catalog')
        with patch.object(pricing, 'release_metadata', return_value=None):
            for mode in ('branch-rehearsal', 'tag-rehearsal', 'publish'):
                plan = {**PLAN, 'mode': mode}
                pricing.capture('owner/repo', plan, Path('.release-pricing'))
                if mode == 'tag-rehearsal':
                    with self.assertRaisesRegex(ValueError, 'requires both'):
                        pricing.compare_offline('owner/repo', plan, Path('.release-pricing'))
                else:
                    expected = 'new' if mode == 'publish' else 'absent-untested'
                    self.assertEqual(set(pricing.compare_offline('owner/repo', plan,
                        Path('.release-pricing')).values()), {expected})


class HostPublicationTests(WorkspaceTests):
    # Success: all checked local image configs transfer before any index update;
    # archives upload through host gh, pricing last, never clobber.
    # Failure/boundary: rehearsal, missing evidence, changed bytes, wrong local
    # image, immutable mismatch or either push failure prevents later writes.
    def fixture(self):
        Path('.release-tooling/revision').write_text('b' * 40)
        paths = [Path('release-input', f'sub2api_fixture_{n}.tar.gz') for n in range(5)]
        paths += [Path('dist/checksums.txt'), *[Path('.release-pricing', n) for n in pricing.ASSETS],
                  *[Path('.release-output', n) for n in
                    ('notes.md', 'publication.json', 'sub2api-amd64.oci.tar', 'sub2api-arm64.oci.tar')]]
        for path in paths:
            path.write_bytes(b'verified bytes')
        Path('.release-output/publication.json').write_text(json.dumps({'name': 'Fixture', 'body': 'Notes'}))
        report = {**PLAN, 'tooling_sha': 'b' * 40, 'publication_permissions_tested': False,
                  'oci': [{'architecture': a, 'config': 'sha256:' + a} for a in ('amd64', 'arm64')],
                  'verified_files': {str(p): host.digest(p) for p in paths}}
        Path('.release-output/report.json').write_text(json.dumps(report))
        return report

    def invoke(self, *, failure=None, metadata=None):
        calls = []
        def run(*argv):
            calls.append(argv)
            if argv[:3] == ('docker', 'image', 'inspect'):
                return 'sha256:' + argv[-1].rsplit('-', 1)[-1]
            if failure and argv[:2] == ('docker', 'push') and argv[-1].endswith(failure):
                raise RuntimeError('transport failure')
            return ''
        with patch.dict(os.environ, {'GITHUB_REF': 'refs/tags/' + TAG}), \
             patch.object(host, 'run', side_effect=run), \
             patch.object(pricing, 'compare') as compare, \
             patch.object(pricing, 'release_metadata', return_value=metadata):
            if failure:
                with self.assertRaisesRegex(RuntimeError, 'transport failure'):
                    host.publish('Owner/Repo', PLAN)
            else:
                host.publish('Owner/Repo', PLAN)
        return calls, compare

    def test_verified_publication_uses_host_transport_and_pricing_last(self):
        self.fixture()
        calls, compare = self.invoke()
        pushes = [i for i, c in enumerate(calls) if c[:2] == ('docker', 'push')]
        index = next(i for i, c in enumerate(calls) if c[:4] == ('docker', 'buildx', 'imagetools', 'create'))
        self.assertEqual(len(pushes), 2)
        self.assertLess(max(pushes), index)
        for tag in ('v9.8.7-custom.009', 'latest', '9.8', '9'):
            self.assertIn('ghcr.io/owner/sub2api-plus:' + tag, calls[index])
        self.assertEqual(sum(c[:3] == ('gh', 'release', 'upload') for c in calls), 6)
        self.assertEqual(compare.call_count, 2)
        self.assertEqual(compare.call_args_list[0].kwargs, {'upload': False})
        self.assertEqual(compare.call_args_list[-1].kwargs, {})
        self.assertFalse(any('--clobber' in c for c in calls))

    def test_either_transport_failure_forbids_index_and_release_writes(self):
        for arch in ('amd64', 'arm64'):
            with self.subTest(arch=arch):
                self.fixture()
                calls, compare = self.invoke(failure=arch)
                self.assertFalse(any('imagetools' in c or c[0] == 'gh' for c in calls))
                self.assertEqual(compare.call_count, 1)

    def test_changed_bytes_and_rehearsal_cannot_authorize_publication(self):
        self.fixture()
        Path('release-input/sub2api_fixture_0.tar.gz').write_bytes(b'changed')
        with patch.dict(os.environ, {'GITHUB_REF': 'refs/tags/' + TAG}), patch.object(host, 'run') as run:
            with self.assertRaisesRegex(ValueError, 'bytes changed'):
                host.publish('Owner/Repo', PLAN)
            with self.assertRaisesRegex(ValueError, 'eligible tag'):
                host.publish('Owner/Repo', {**PLAN, 'mode': 'branch-rehearsal'})
        run.assert_not_called()


class ProvenanceTests(WorkspaceTests):
    # Exact PR-head/job gates remain the host authority, and historical tags
    # retain only their originally applicable push evidence. Missing/failed
    # gates must not leave an attestation; offline source/parent/tree swaps fail.
    def test_candidate_attestation_keeps_full_gate_and_main_containment(self):
        candidate = {'merge': PLAN['sha'], 'base': 'b' * 40, 'head': 'c' * 40}
        with patch.dict(os.environ, {'DEFAULT_BRANCH': 'main'}), \
             patch.object(host.provenance, 'github_json', return_value={'object': {'sha': 'd' * 40}}), \
             patch.object(host.provenance, 'verify_release_candidate', return_value=candidate) as gate, \
             patch.object(host, 'run') as run:
            host.attest('owner/repo', PLAN)
        gate.assert_called_once_with('owner/repo', 'main', PLAN['sha'], root=Path.cwd())
        run.assert_called_once_with('git', 'merge-base', '--is-ancestor', PLAN['sha'], 'd' * 40)
        evidence = json.loads(Path('.release-plan/provenance.json').read_text())
        self.assertEqual(evidence['candidate'], candidate)
        self.assertEqual(evidence['repository'], 'owner/repo')

    def test_failed_provenance_never_writes_evidence(self):
        with patch.dict(os.environ, {'DEFAULT_BRANCH': 'main'}), \
             patch.object(host.provenance, 'github_json', return_value={'object': {'sha': 'd' * 40}}), \
             patch.object(host.provenance, 'verify_release_candidate', side_effect=ValueError('failed PR job')), \
             patch.object(host, 'run'):
            with self.assertRaisesRegex(ValueError, 'failed PR job'):
                host.attest('owner/repo', PLAN)
        self.assertFalse(Path('.release-plan/provenance.json').exists())

    def test_offline_gate_rechecks_source_parents_and_tree_without_remote_calls(self):
        candidate = {'merge': PLAN['sha'], 'base': 'b' * 40, 'head': 'c' * 40}
        evidence = {'repository': 'owner/repo', 'sha': PLAN['sha'], 'tag': TAG, 'mode': 'publish',
                    'branch': 'main', 'main_sha': 'd' * 40, 'historical_main_ci': False,
                    'candidate': candidate}
        def git(*args):
            if args[0] == 'cat-file':
                return 'tag'
            if args[0] == 'rev-parse':
                return 'tree' if args[1].endswith('^{tree}') else PLAN['sha']
            if args[0] == 'rev-list':
                return ' '.join((SHA, 'b' * 40, 'c' * 40))
            if args[1] == '--format=%(contents:subject)':
                return 'Sub2API Plus ' + TAG
            return 'Sub2API Plus ' + TAG + '\nReviewed notes'
        with patch.dict(os.environ, {'DEFAULT_BRANCH': 'main', 'GITHUB_REPOSITORY': 'owner/repo'}), \
             patch.object(worker.matrix, 'git', side_effect=git), patch.object(worker, 'run') as run:
            Path('.release-plan/provenance.json').write_text(json.dumps(evidence))
            worker.verify(PLAN, True)
            self.assertFalse(any(c.args[0] == 'gh' or 'fetch' in c.args for c in run.call_args_list))
            evidence['candidate']['head'] = 'e' * 40
            Path('.release-plan/provenance.json').write_text(json.dumps(evidence))
            with self.assertRaisesRegex(ValueError, 'parents/tree'):
                worker.verify(PLAN, True)
            evidence['sha'] = 'f' * 40
            Path('.release-plan/provenance.json').write_text(json.dumps(evidence))
            with self.assertRaisesRegex(ValueError, 'captured source'):
                worker.verify(PLAN, True)


class IdentityWiringTests(unittest.TestCase):
    # Both CI finalization and tag provenance retain authenticated host gates.
    # Worker commands never forward credentials, copied registry stores or SDK
    # publishers; rehearsal retains the same offline package and OCI validators.
    def test_workflow_and_action_never_forward_identity_to_validation(self):
        workflow = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())
        for job in workflow['jobs'].values():
            for step in job['steps']:
                command = step.get('run', '')
                if 'ci_validation.py' in command:
                    self.assertNotIn('--env GH_TOKEN', command)
                    self.assertNotIn('--env GITHUB_TOKEN', command)
        action = yaml.safe_load((ROOT / '.github/actions/release-package/action.yml').read_text())
        steps = action['runs']['steps']
        stage = next(s['run'] for s in steps if s.get('name') == 'Stage Docker client configuration')
        self.assertNotIn('cp -R "$HOME/.docker', stage)
        package = next(s['run'] for s in steps if s.get('name') == 'Package and verify archives, images and pricing')
        for forbidden in ('--env GH_TOKEN', '--env GITHUB_TOKEN', '--env DOCKER_CONFIG'):
            self.assertNotIn(forbidden, package)
        publisher = next(s for s in steps if s.get('name') == 'Publish verified bytes from host')
        self.assertEqual(publisher['if'], "inputs.dry_run == 'false'")
        self.assertNotIn('ci_validation.py', publisher['run'])
        self.assertNotIn('release_metadata(', (ROOT / '.github/release-tools/release_job.py').read_text())
        self.assertNotIn('workflow_provenance.py', (ROOT / '.github/release-tools/release_job.py').read_text())
        ci = (ROOT / '.github/workflows/backend-ci.yml').read_text()
        self.assertNotIn('exec --env GH_TOKEN', ci)

    def test_actual_go_templates_retain_release_notes_and_install_links(self):
        templates = yaml.safe_load((ROOT / '.goreleaser.yaml').read_text())['release']
        data = {'Templates': {'name': templates['name_template'],
                              'body': templates['header'] + '\n' + templates['footer']},
                'Env': {'TAG_MESSAGE': 'Reviewed notes', 'GITHUB_REPO_OWNER_LOWER': 'owner',
                        'GITHUB_REPO_OWNER': 'Owner', 'GITHUB_REPO_NAME': 'Repo',
                        'DOCKER_TAG_VERSION': 'v9.8.7-custom.009'}, 'Tag': TAG, 'Version': TAG[1:]}
        result = subprocess.run(['go', 'run', str(ROOT / '.github/release-tools/render_notes.go')],
                                input=json.dumps(data), text=True, capture_output=True, check=True)
        output = json.loads(result.stdout)
        self.assertEqual(output['name'], 'Sub2API Plus 9.8.7+custom.009')
        self.assertIn('Reviewed notes', output['body'])
        self.assertIn('ghcr.io/owner/sub2api-plus:v9.8.7-custom.009', output['body'])
        self.assertIn('/Owner/Repo/' + TAG + '/deploy/install.sh', output['body'])


if __name__ == '__main__':
    unittest.main()
