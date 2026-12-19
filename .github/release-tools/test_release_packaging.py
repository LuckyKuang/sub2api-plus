"""Independent publication-boundary, immutable pricing and OCI integrity regressions."""
from contextlib import redirect_stderr
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
import release_job as worker
import release_oci as oci
import release_pricing as pricing
import release_summary as summary

ROOT = Path(__file__).resolve().parents[2]
TAG = 'v9.8.7+custom.009'
PLAN = {'version': TAG[1:], 'sha': 'a' * 40, 'mode': 'branch-rehearsal'}


class PricingTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        for name in pricing.ASSETS:
            (self.directory / name).write_bytes(b'generated pricing')

    def metadata(self, names):
        return {'draft': False, 'prerelease': False, 'assets': [{'name': name} for name in names]}

    def download(self, command):
        if command[1:3] == ['release', 'download']:
            name = command[command.index('--pattern') + 1]
            target = self.directory / 'existing' / name
            self.assertFalse(target.exists(), 'gh download refuses an existing local file')
            target.write_bytes(b'generated pricing')
        return ''

    def test_generate_uses_the_bundled_catalog_as_pricing_source(self):
        output = self.directory / 'generated'
        with patch.object(pricing, 'command', return_value='') as command:
            pricing.generate('owner/repo', TAG, output)
        self.assertEqual(
            (ROOT / 'backend/resources/model-pricing/model_prices_and_context_window.json').read_bytes(),
            (output / pricing.ASSETS[0]).read_bytes(),
        )
        args = command.call_args.args[0]
        self.assertEqual(args[:5], ['go', '-C', 'backend', 'run', './cmd/pricing-manifest-build'])
        self.assertIn(str(output / pricing.ASSETS[0]), args)
        self.assertIn(str(output / pricing.ASSETS[1]), args)

    def test_read_only_modes_compare_bytes_without_uploads(self):
        for mode in ('tag-rehearsal', 'branch-rehearsal'):
            with patch.object(pricing, 'release_metadata', return_value=self.metadata(pricing.ASSETS)), \
                 patch.object(pricing, 'command', side_effect=self.download) as command:
                outcomes = pricing.compare('owner/repo', TAG, mode, self.directory)
            self.assertEqual(set(outcomes.values()), {'matched'})
            self.assertFalse(any('upload' in call.args[0] for call in command.call_args_list))

    def test_absence_is_untested_on_branch_and_failure_for_historical_tag(self):
        with patch.object(pricing, 'release_metadata', return_value=None), \
             patch.object(pricing, 'command') as command:
            outcomes = pricing.compare('owner/repo', TAG, 'branch-rehearsal', self.directory)
            self.assertEqual(set(outcomes.values()), {'absent-untested'})
            with self.assertRaisesRegex(ValueError, 'requires both'):
                pricing.compare('owner/repo', TAG, 'tag-rehearsal', self.directory)
        command.assert_not_called()

    def test_existing_changed_pricing_fails_before_upload(self):
        def changed(command):
            name = command[command.index('--pattern') + 1]
            (self.directory / 'existing' / name).write_bytes(b'old immutable bytes')
        with patch.object(pricing, 'release_metadata', return_value=self.metadata(pricing.ASSETS)), \
             patch.object(pricing, 'command', side_effect=changed) as command:
            with self.assertRaisesRegex(ValueError, 'Refusing to replace'):
                pricing.compare('owner/repo', TAG, 'publish', self.directory)
        self.assertEqual(command.call_count, 1)

    def test_publication_preflight_never_uploads_and_final_upload_never_clobbers(self):
        with patch.object(pricing, 'release_metadata', return_value=self.metadata([])), \
             patch.object(pricing, 'command') as command, \
             patch.dict(os.environ, {'RELEASE_MODE': 'publish'}):
            pricing.compare('owner/repo', TAG, 'publish', self.directory, upload=False)
            command.assert_not_called()
            pricing.compare('owner/repo', TAG, 'publish', self.directory)
        args = command.call_args.args[0]
        self.assertEqual(args[:3], ['gh', 'release', 'upload'])
        self.assertNotIn('--clobber', args)

    def test_api_error_is_not_treated_as_absent_release(self):
        with patch.object(subprocess, 'run', return_value=subprocess.CompletedProcess([], 1, '', 'HTTP 503')), \
             patch.object(pricing, 'command') as command:
            with self.assertRaisesRegex(RuntimeError, 'reliably read'):
                pricing.release_metadata('owner/repo', TAG, allow_missing=True)
        command.assert_not_called()

    def test_inaccessible_repository_404_is_not_absence(self):
        with patch.object(subprocess, 'run', return_value=subprocess.CompletedProcess([], 1, '', 'HTTP 404')), \
             patch.object(pricing, 'command', side_effect=RuntimeError('inaccessible')):
            with self.assertRaisesRegex(RuntimeError, 'inaccessible'):
                pricing.release_metadata('owner/repo', TAG, allow_missing=True)


class OciTests(unittest.TestCase):
    def fixture(self, root, *, arch='arm64', corrupt=False, binary=b'binary', executable=True, delete=False):
        context = root / 'context'
        files = {
            'app/sub2api': ('linux/arm64/sub2api', b'binary', 0o755),
            'app/docker-entrypoint.sh': ('deploy/docker-entrypoint.sh', b'#!/bin/sh\n', 0o755),
            'app/resources/model-pricing/model_prices_and_context_window.json': (
                'backend/resources/model-pricing/model_prices_and_context_window.json', b'{"model":{}}', 0o644),
        }
        layer = io.BytesIO()
        with tarfile.open(fileobj=layer, mode='w:gz') as archive:
            for name, (relative, data, mode) in files.items():
                source = context / relative
                source.parent.mkdir(parents=True, exist_ok=True)
                source.write_bytes(data)
                if name == 'app/sub2api':
                    data = binary
                    mode = mode if executable else 0o644
                member = tarfile.TarInfo(name)
                member.size, member.mode = len(data), mode
                archive.addfile(member, io.BytesIO(data))
            if delete:
                archive.addfile(tarfile.TarInfo('app/.wh.sub2api'))
        blobs = {}
        def add(data):
            digest = hashlib.sha256(data).hexdigest()
            blobs['blobs/sha256/' + digest] = data
            return {'digest': 'sha256:' + digest, 'size': len(data)}
        config = {'architecture': arch, 'os': 'linux', 'config': {
            'Entrypoint': ['/app/docker-entrypoint.sh'], 'Cmd': ['/app/sub2api'], 'Labels': {
                'org.opencontainers.image.version': PLAN['version'],
                'org.opencontainers.image.revision': PLAN['sha'],
                'org.opencontainers.image.source': 'https://github.com/owner/repo',
            }}}
        layer_desc = add(layer.getvalue())
        if corrupt:
            blobs['blobs/sha256/' + layer_desc['digest'].split(':')[1]] = b'corruption'
        manifest = {'config': add(json.dumps(config).encode()), 'layers': [layer_desc]}
        index = {'manifests': [add(json.dumps(manifest).encode())]}
        blobs['index.json'] = json.dumps(index).encode()
        path = root / 'image.tar'
        with tarfile.open(path, mode='w') as archive:
            for name, data in blobs.items():
                member = tarfile.TarInfo(name)
                member.size = len(data)
                archive.addfile(member, io.BytesIO(data))
        return path, context

    def test_actual_layer_bytes_platform_labels_and_executable_files(self):
        with tempfile.TemporaryDirectory() as temp:
            path, context = self.fixture(Path(temp))
            result = oci.inspect_image(path, context, 'arm64', PLAN, 'owner/repo')
            self.assertEqual(result['runtime_files'], ['app/docker-entrypoint.sh',
                             'app/resources/model-pricing/model_prices_and_context_window.json', 'app/sub2api'])

    def test_corrupt_blob_wrong_arch_binary_mode_and_whiteout_are_rejected(self):
        for options in ({'corrupt': True}, {'arch': 'amd64'}, {'binary': b'wrong binary'},
                        {'executable': False}, {'delete': True}):
            with self.subTest(options=options), tempfile.TemporaryDirectory() as temp:
                path, context = self.fixture(Path(temp), **options)
                with self.assertRaises(ValueError):
                    oci.inspect_image(path, context, 'arm64', PLAN, 'owner/repo')


class ReleaseSummaryTests(unittest.TestCase):
    def test_cache_outcomes_distinguish_exact_ambiguous_and_miss(self):
        cases = (
            ("true", "success", "exact"),
            ("false", "success", "fallback-or-unavailable"),
            ("", "success", "miss"),
            ("true", "skipped", "not-run"),
            ("", "skipped", "not-run"),
            ("true", "failure", "failed"),
            ("unexpected", "success", "unknown"),
            ("", "", "unknown"),
        )
        for hit, outcome, expected in cases:
            with self.subTest(hit=hit, outcome=outcome):
                self.assertEqual(
                    summary.classify_cache_hit(hit, outcome),
                    expected,
                )

    def test_cache_summary_appends_bounded_results_without_secrets(self):
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'summary.md'
            report.write_text('# Existing summary\n', encoding='utf-8')
            first = {
                'GH_TOKEN': 'secret-token',
                'GITHUB_STEP_SUMMARY': str(report),
                'SUB2API_IMAGE_CACHE_HIT': 'true',
                'SUB2API_IMAGE_CACHE_OUTCOME': 'success',
                'SUB2API_IMAGE_GENERATION': 'a' * 16,
                'SUB2API_DEPENDENCY_CACHE_HIT': 'false',
                'SUB2API_DEPENDENCY_CACHE_OUTCOME': 'success',
                'SUB2API_DEPENDENCY_GENERATION': 'b' * 16,
            }
            with patch.dict(os.environ, first, clear=True):
                self.assertEqual(summary.main(['cache']), 0)
            second = {
                'GH_TOKEN': 'secret-token',
                'GITHUB_STEP_SUMMARY': str(report),
                'SUB2API_IMAGE_CACHE_HIT': '',
                'SUB2API_IMAGE_CACHE_OUTCOME': 'success',
                'SUB2API_DEPENDENCY_CACHE_HIT': '',
                'SUB2API_DEPENDENCY_CACHE_OUTCOME': 'success',
            }
            with patch.dict(os.environ, second, clear=True):
                self.assertEqual(summary.main(['cache']), 0)
            rendered = report.read_text(encoding='utf-8')
            self.assertTrue(rendered.startswith('# Existing summary\n'))
            self.assertIn('| Validation image | `exact` | `' + 'a' * 16 + '` |', rendered)
            self.assertIn(
                '| Dependency generation | `fallback-or-unavailable` | `' + 'b' * 16 + '` |',
                rendered,
            )
            self.assertIn('| Validation image | `miss` | - |', rendered)
            self.assertIn('| Dependency generation | `miss` | - |', rendered)
            self.assertNotIn('secret-token', rendered)
            self.assertNotIn('GH_TOKEN', rendered)

    def test_cache_summary_keeps_failed_and_unrun_steps_out_of_miss_counts(self):
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'summary.md'
            environment = {
                'GITHUB_STEP_SUMMARY': str(report),
                'SUB2API_IMAGE_CACHE_HIT': '',
                'SUB2API_IMAGE_CACHE_OUTCOME': 'failure',
                'SUB2API_DEPENDENCY_CACHE_HIT': 'true',
                'SUB2API_DEPENDENCY_CACHE_OUTCOME': 'skipped',
            }
            with patch.dict(os.environ, environment, clear=True):
                self.assertEqual(summary.main(['cache']), 0)
            rendered = report.read_text(encoding='utf-8')
            self.assertIn('| Validation image | `failed` | - |', rendered)
            self.assertIn('| Dependency generation | `not-run` | - |', rendered)
            self.assertNotIn('`miss`', rendered)

    def test_cache_summary_does_not_echo_untrusted_generation_values(self):
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'summary.md'
            environment = {
                'GITHUB_STEP_SUMMARY': str(report),
                'SUB2API_IMAGE_CACHE_HIT': 'true',
                'SUB2API_IMAGE_CACHE_OUTCOME': 'success',
                'SUB2API_IMAGE_GENERATION': 'secret-generation',
                'SUB2API_DEPENDENCY_CACHE_HIT': '',
                'SUB2API_DEPENDENCY_CACHE_OUTCOME': 'success',
                'SUB2API_DEPENDENCY_GENERATION': '../../../other',
            }
            with patch.dict(os.environ, environment, clear=True):
                self.assertEqual(summary.main(['cache']), 0)
            rendered = report.read_text(encoding='utf-8')
            self.assertIn('| Validation image | `exact` | unrecorded |', rendered)
            self.assertIn('| Dependency generation | `miss` | unrecorded |', rendered)
            self.assertNotIn('secret-generation', rendered)
            self.assertNotIn('../other', rendered)

    def test_stage_summary_uses_observed_duration_and_separates_modes(self):
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'summary.md'
            report.write_text('# Existing summary\n', encoding='utf-8')
            first = {
                'SUB2API_STAGE_NAME': 'Build and publish',
                'SUB2API_RELEASE_MODE': 'publish',
                'SUB2API_STAGE_STARTED_AT': '1000',
                'SUB2API_WORKFLOW_STARTED_AT': '200',
                'GH_TOKEN': 'secret-token',
                'GITHUB_STEP_SUMMARY': str(report),
            }
            with patch.dict(os.environ, first, clear=True), \
                 patch.object(summary.time, 'time', return_value=1180):
                self.assertEqual(summary.main(['stage']), 0)
            second = {
                'SUB2API_STAGE_NAME': 'Read-only packaging rehearsal',
                'SUB2API_RELEASE_MODE': 'branch-rehearsal',
                'SUB2API_STAGE_STARTED_AT': '2000',
                'GH_TOKEN': 'secret-token',
                'GITHUB_STEP_SUMMARY': str(report),
            }
            with patch.dict(os.environ, second, clear=True), \
                 patch.object(summary.time, 'time', return_value=2060):
                self.assertEqual(summary.main(['stage']), 0)
            rendered = report.read_text(encoding='utf-8')
            self.assertIn('| `Build and publish` | `publish` | 3m 0s |', rendered)
            self.assertIn('| `Read-only packaging rehearsal` | `branch-rehearsal` | 1m 0s |', rendered)
            self.assertIn('16m 20s', rendered)
            self.assertIn('9-minute Release target remains a budget', rendered)
            self.assertNotIn('secret-token', rendered)

    def test_stage_summary_tolerates_cross_runner_clock_skew(self):
        markdown = summary.render_stage_summary(
            stage='Build and publish',
            mode='publish',
            started_at=990,
            ended_at=1000,
            workflow_started_at=1005,
        )
        self.assertIn('10s', markdown)
        self.assertIn('runner clocks disagree', markdown)
        self.assertIn('9-minute Release target remains a budget', markdown)

    def test_stage_summary_rejects_invalid_fields_without_echoing_them(self):
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'summary.md'
            environment = {
                'SUB2API_STAGE_NAME': 'prepare|secret-value',
                'SUB2API_RELEASE_MODE': 'publish',
                'SUB2API_STAGE_STARTED_AT': '10',
                'GITHUB_STEP_SUMMARY': str(report),
            }
            errors = io.StringIO()
            with patch.dict(os.environ, environment, clear=True), \
                 patch.object(summary.time, 'time', return_value=20), \
                 redirect_stderr(errors):
                code = summary.main(['stage'])
            self.assertEqual(code, 2)
            self.assertFalse(report.exists())
            self.assertNotIn('secret-value', errors.getvalue())
            with self.assertRaisesRegex(ValueError, 'precedes its start'):
                summary.render_stage_summary(
                    stage='prepare',
                    mode='publish',
                    started_at=20,
                    ended_at=10,
                )

    def test_summary_accepts_only_its_single_mode_and_bounded_environment_inputs(self):
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'summary.md'
            errors = io.StringIO()
            with patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': str(report)}, clear=True), \
                 redirect_stderr(errors):
                code = summary.main(['cache', '--image-hit', 'true'])
            self.assertEqual(code, 2)
            self.assertFalse(report.exists())
            self.assertNotIn('--image-hit', errors.getvalue())


class WorkflowTests(unittest.TestCase):
    def test_preparation_verifies_the_selected_mode_before_exposing_the_plan(self):
        # Contract: preparation owns provenance; a failed gate cannot leave a
        # successful preparation job or a source-plan artifact for consumers.
        jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
        steps = jobs['prepare']['steps']
        prepared = [i for i, step in enumerate(steps)
                    if step.get('uses', '').endswith('/actions/prepare-validation')]
        self.assertEqual(len(prepared), 1, 'verification must reuse the prepared environment')
        plan = next(i for i, step in enumerate(steps) if step.get('id') == 'plan')
        strict = next(i for i, step in enumerate(steps)
                      if 'release_job.py verify --strict' in step.get('run', ''))
        branch = next(i for i, step in enumerate(steps)
                      if 'release_job.py verify' in step.get('run', '') and i != strict)
        upload = next(i for i, step in enumerate(steps)
                      if step.get('with', {}).get('name') == 'version-file')
        self.assertLess(prepared[0], plan)
        self.assertLess(plan, strict)
        self.assertLess(plan, branch)
        self.assertLess(strict, upload)
        self.assertLess(branch, upload)
        self.assertEqual(steps[strict]['if'], "steps.plan.outputs.mode != 'branch-rehearsal'")
        self.assertEqual(steps[branch]['if'], "steps.plan.outputs.mode == 'branch-rehearsal'")
        for step in (steps[plan], steps[strict], steps[branch], steps[upload]):
            self.assertFalse(step.get('continue-on-error', False))
            self.assertNotIn('always()', step.get('if', ''))
        for i in (strict, branch):
            self.assertIn('ci_validation.py exec', steps[i]['run'])
        self.assertEqual(jobs['prepare']['permissions'], {'actions': 'read', 'contents': 'read'})
        self.assertEqual(jobs['build-frontend']['needs'], 'prepare')

    def test_job_conditions_preserve_failure_cancellation_and_mode_boundaries(self):
        # Independent acceptance table: no failed/skipped/neutral upstream
        # result or cancellation can authorize a build or an external write.
        jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']

        def allowed(name, *, mode='publish', result='success', cancelled=False, failed=None):
            expression = jobs[name]['if'].strip().removeprefix('${{').removesuffix('}}')
            def status(match):
                return repr('failure' if match[1] == failed else result)
            expression = re.sub(r'needs\.([\w-]+)\.result', status, expression)
            expression = expression.replace('needs.prepare.outputs.mode', repr(mode))
            expression = expression.replace('always()', 'True').replace('cancelled()', str(cancelled))
            expression = expression.replace('&&', ' and ').replace('||', ' or ')
            expression = re.sub(r'!(?!=)', ' not ', expression)
            return eval(expression, {'__builtins__': {}}, {})

        for name in ('build-frontend', 'build-binaries', 'release', 'rehearse'):
            for mode in ('publish', 'tag-rehearsal', 'branch-rehearsal'):
                with self.subTest(job=name, mode=mode):
                    for result in ('failure', 'cancelled', 'skipped', 'neutral'):
                        self.assertFalse(allowed(name, mode=mode, result=result))
                    self.assertFalse(allowed(name, mode=mode, cancelled=True))
                    self.assertFalse(allowed(name, mode=mode, failed='prepare'))
        self.assertFalse(allowed('build-binaries', failed='build-frontend'))
        for mode in ('publish', 'tag-rehearsal', 'branch-rehearsal'):
            self.assertTrue(allowed('build-frontend', mode=mode))
            self.assertTrue(allowed('build-binaries', mode=mode))
            self.assertEqual(allowed('release', mode=mode), mode == 'publish')
            self.assertEqual(allowed('rehearse', mode=mode), mode != 'publish')
            for name in ('release', 'rehearse'):
                self.assertFalse(allowed(name, mode=mode, failed='build-binaries'))

    def test_prepare_validation_reports_actual_cache_outcomes(self):
        action = yaml.safe_load(
            (ROOT / '.github/actions/prepare-validation/action.yml').read_text()
        )
        steps = action['runs']['steps']
        by_name = {step.get('name'): step for step in steps}
        dependency = by_name['Restore current dependency generation']
        self.assertEqual(dependency['id'], 'dependency-cache')
        report = by_name['Record validation cache outcomes']
        self.assertEqual(report['if'], 'always()')
        self.assertIs(report['continue-on-error'], True)
        self.assertEqual(
            report['run'],
            'python3 "$ACTION_PATH/../../release-tools/release_summary.py" cache',
        )
        self.assertEqual(report['env'], {
            'ACTION_PATH': '${{ github.action_path }}',
            'SUB2API_IMAGE_CACHE_HIT': '${{ steps.image-cache.outputs.cache-hit }}',
            'SUB2API_IMAGE_CACHE_OUTCOME': '${{ steps.image-cache.outcome }}',
            'SUB2API_IMAGE_GENERATION': '${{ steps.identity.outputs.image_generation }}',
            'SUB2API_DEPENDENCY_CACHE_HIT': '${{ steps.dependency-cache.outputs.cache-hit }}',
            'SUB2API_DEPENDENCY_CACHE_OUTCOME': '${{ steps.dependency-cache.outcome }}',
            'SUB2API_DEPENDENCY_GENERATION': '${{ steps.identity.outputs.cache_generation }}',
        })
        self.assertNotIn('--image-hit', report['run'])
        self.assertNotIn('.github/release-tools', report['run'])
        names = [step.get('name') for step in steps]
        self.assertLess(
            names.index('Restore current dependency generation'),
            names.index('Record validation cache outcomes'),
        )
        self.assertLess(
            names.index('Record validation cache outcomes'),
            names.index('Ensure current toolchain and scoped cleanup'),
        )

    def test_release_jobs_record_observed_stage_durations(self):
        jobs = yaml.safe_load(
            (ROOT / '.github/workflows/release.yml').read_text()
        )['jobs']
        expected = {
            'prepare': (
                'prepare',
                "${{ steps.plan.outputs.mode || 'unknown' }}",
                None,
                'python3 "$RUNNER_TEMP/release-tooling/release-tools/release_summary.py" stage',
            ),
            'build-frontend': (
                'build-frontend',
                '${{ needs.prepare.outputs.mode }}',
                None,
                'python3 .release-tooling/release-tools/release_summary.py stage',
            ),
            'build-binaries': (
                'build-binaries (${{ matrix.goos }}/${{ matrix.goarch }})',
                '${{ needs.prepare.outputs.mode }}',
                None,
                'python3 .release-tooling/release-tools/release_summary.py stage',
            ),
            'release': (
                'Build and publish',
                '${{ needs.prepare.outputs.mode }}',
                '${{ needs.prepare.outputs.started_at }}',
                'python3 .release-tooling/release-tools/release_summary.py stage',
            ),
            'rehearse': (
                'Read-only packaging rehearsal',
                '${{ needs.prepare.outputs.mode }}',
                '${{ needs.prepare.outputs.started_at }}',
                'python3 .release-tooling/release-tools/release_summary.py stage',
            ),
        }
        for name, (stage, mode, workflow_started, run) in expected.items():
            with self.subTest(job=name):
                steps = jobs[name]['steps']
                self.assertEqual(steps[0]['name'], 'Record stage start')
                self.assertEqual(steps[0]['id'], 'stage-start')
                self.assertEqual(
                    steps[0]['run'],
                    'printf \'started_at=%s\\n\' "$(date -u +%s)" >> "$GITHUB_OUTPUT"',
                )
                tooling = [index for index, step in enumerate(steps)
                           if step.get('id') == 'tooling']
                self.assertEqual(len(tooling), 1)
                setup = steps[tooling[0]]
                if name == 'prepare':
                    self.assertEqual(setup['name'], 'Stage immutable workflow tooling')
                else:
                    self.assertTrue(setup['uses'].startswith('actions/download-artifact@'))
                    self.assertEqual(setup['with']['name'], 'release-tooling')
                self.assertLess(tooling[0], len(steps) - 1)
                summary = steps[-1]
                self.assertEqual(summary['name'], 'Record stage duration')
                self.assertEqual(
                    summary['if'],
                    "always() && steps.stage-start.outcome == 'success' && "
                    "steps.tooling.outcome == 'success'",
                )
                self.assertIs(summary['continue-on-error'], True)
                self.assertEqual(summary['run'], run)
                self.assertEqual(
                    [index for index, step in enumerate(steps)
                     if 'release_summary.py' in step.get('run', '')],
                    [len(steps) - 1],
                )
                self.assertNotIn('.github/release-tools/release_summary.py', summary['run'])
                expected_environment = {
                    'SUB2API_STAGE_NAME': stage,
                    'SUB2API_RELEASE_MODE': mode,
                    'SUB2API_STAGE_STARTED_AT': '${{ steps.stage-start.outputs.started_at }}',
                }
                if workflow_started is not None:
                    expected_environment['SUB2API_WORKFLOW_STARTED_AT'] = workflow_started
                self.assertEqual(summary['env'], expected_environment)
        self.assertEqual(
            jobs['prepare']['outputs']['started_at'],
            '${{ steps.stage-start.outputs.started_at }}',
        )

    def test_failed_tooling_setup_cannot_start_summary_helper(self):
        jobs = yaml.safe_load(
            (ROOT / '.github/workflows/release.yml').read_text()
        )['jobs']
        workflow = (ROOT / '.github/workflows/release.yml').read_text()
        self.assertNotIn('.github/release-tools/release_summary.py', workflow)
        for name, job in jobs.items():
            with self.subTest(job=name):
                summary = job['steps'][-1]
                self.assertIn(
                    "steps.stage-start.outcome == 'success'",
                    summary['if'],
                )
                self.assertIn("steps.tooling.outcome == 'success'", summary['if'])
                self.assertNotIn('||', summary['if'])
                self.assertIs(summary['continue-on-error'], True)

    def test_release_frontend_uses_ci_cache_keys_without_cross_generation_fallback(self):
        # Ref visibility is controlled by GitHub. Both use the same lane and
        # require matching architecture and lock/toolchain inputs.
        jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
        ci = yaml.safe_load((ROOT / '.github/workflows/backend-ci.yml').read_text())['jobs']
        source = next(s for s in jobs['build-frontend']['steps']
                      if s.get('uses', '').endswith('/actions/release-source'))
        ci_source = next(s for s in ci['frontend']['steps']
                         if s.get('uses', '').endswith('/actions/run-validation-lane'))
        self.assertEqual(source['with']['lane'], 'frontend')
        self.assertEqual(source['with']['lane'], ci_source['with']['lane'])
        lane_action = yaml.safe_load((ROOT / '.github/actions/run-validation-lane/action.yml').read_text())
        prepared = next(s for s in lane_action['runs']['steps']
                        if s.get('uses', '').endswith('/actions/prepare-validation'))
        self.assertEqual(prepared['with']['lane'], '${{ inputs.lane }}')
        action = yaml.safe_load((ROOT / '.github/actions/release-source/action.yml').read_text())
        self.assertEqual(action['runs']['steps'][-1]['with']['lane'], '${{ inputs.lane }}')
        for name in ('build-binaries', 'release', 'rehearse'):
            step = next(s for s in jobs[name]['steps']
                        if s.get('uses', '').endswith('/actions/release-source'))
            self.assertTrue(step['with']['lane'].startswith('release-'))
        cache_action = yaml.safe_load((ROOT / '.github/actions/prepare-validation/action.yml').read_text())
        cache = next(s for s in cache_action['runs']['steps']
                     if s.get('name') == 'Restore current dependency generation')['with']
        prefix = ('validation-deps-${{ runner.os }}-${{ runner.arch }}-${{ inputs.lane }}-'
                  '${{ steps.identity.outputs.cache_generation }}-')
        self.assertEqual(cache['key'], prefix + '${{ github.sha }}')
        self.assertEqual(cache['restore-keys'].strip(), prefix)

    def test_historical_checkout_preserves_the_executing_action_and_post_hooks(self):
        # Git checkout removes tracked actions absent from older tags. Execute
        # the immutable artifact copy and preserve untracked tooling instead.
        jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
        for name, job in jobs.items():
            if name == 'prepare':
                continue
            steps = job['steps']
            source = next(i for i, step in enumerate(steps)
                          if step.get('uses', '').endswith('/actions/release-source'))
            self.assertEqual(steps[source]['uses'], './.release-tooling/actions/release-source')
            self.assertEqual(steps[source - 1]['with']['name'], 'release-tooling')
        action = yaml.safe_load((ROOT / '.github/actions/release-source/action.yml').read_text())
        self.assertFalse(action['runs']['steps'][0]['with']['clean'])

    def test_build_jobs_do_not_fetch_unneeded_release_history(self):
        action = yaml.safe_load((ROOT / '.github/actions/release-source/action.yml').read_text())
        checkout = action['runs']['steps'][0]
        self.assertEqual(checkout['with']['fetch-depth'], '${{ inputs.fetch_depth }}')
        self.assertEqual(action['inputs']['fetch_depth']['default'], '1')
        jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
        prepare_checkout = next(s for s in jobs['prepare']['steps']
                                if s.get('uses', '').startswith('actions/checkout@')
                                and s.get('with', {}).get('ref') == '${{ inputs.tag || github.sha }}')
        self.assertEqual(prepare_checkout['with']['fetch-depth'], 0)
        for name in ('build-frontend', 'build-binaries'):
            step = next(s for s in jobs[name]['steps']
                        if s.get('uses', '').endswith('/actions/release-source'))
            self.assertNotIn('fetch_depth', step.get('with', {}))
        for name in ('release', 'rehearse'):
            step = next(s for s in jobs[name]['steps']
                        if s.get('uses', '').endswith('/actions/release-source'))
            self.assertEqual(step['with']['fetch_depth'], '0')

    def test_buildx_staging_uses_the_client_reported_plugin_location(self):
        action = yaml.safe_load((ROOT / '.github/actions/release-package/action.yml').read_text())
        stage = next(s['run'] for s in action['runs']['steps']
                     if s.get('name') == 'Stage Docker client configuration')
        self.assertIn('docker info --format', stage)
        self.assertIn('.ClientInfo.Plugins', stage)
        self.assertNotIn('$HOME/.docker/cli-plugins/docker-buildx', stage)

    def test_materialized_checksums_match_actual_bytes_and_reject_duplicates(self):
        previous = Path.cwd()
        with tempfile.TemporaryDirectory() as temporary:
            try:
                os.chdir(temporary)
                Path('release-input').mkdir()
                Path('dist').mkdir()
                name = 'sub2api_9.8.7+custom.009_linux_arm64.tar.gz'
                Path('release-input', name).write_bytes(b'archive fixture')
                expected = hashlib.sha256(b'archive fixture').hexdigest()
                line = expected + '  ' + name + '\n'
                Path('dist/checksums.txt').write_text(line)
                self.assertEqual(worker.verify_checksums(), {name: expected})
                Path('dist/checksums.txt').write_text(line + line)
                with self.assertRaisesRegex(ValueError, 'duplicate'):
                    worker.verify_checksums()
                Path('dist/checksums.txt').write_text('0' * 64 + '  ' + name + '\n')
                with self.assertRaisesRegex(ValueError, 'do not match'):
                    worker.verify_checksums()
            finally:
                os.chdir(previous)

    def test_only_real_publisher_has_write_permissions_and_environment(self):
        jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
        for name, job in jobs.items():
            if name == 'release':
                self.assertEqual(job['environment']['name'], 'release')
                self.assertEqual(job['permissions'], {'contents': 'write', 'packages': 'write'})
                self.assertIn('prepare', job['needs'])
                self.assertIn("needs.prepare.result == 'success'", job['if'])
                self.assertIn("needs.build-binaries.result == 'success'", job['if'])
                self.assertIn("needs.prepare.outputs.mode == 'publish'", job['if'])
            else:
                self.assertNotIn('environment', job)
                self.assertNotIn('write', job.get('permissions', {}).values())
                self.assertFalse(any('login-action' in step.get('uses', '') for step in job['steps']))
        self.assertIn("needs.prepare.result == 'success'", jobs['build-frontend']['if'])
        self.assertEqual(jobs['build-binaries']['strategy']['fail-fast'], False)
        for name in ('build-frontend', 'build-binaries', 'release', 'rehearse'):
            self.assertIn('!cancelled()', jobs[name]['if'], 'cancelled runs must not start builds/publication')

    def test_failed_pricing_preflight_cannot_build_or_publish_images(self):
        plan = {**PLAN, 'mode': 'publish', 'date': '2026-10-09T01:02:03Z', 'tag': TAG}
        with patch.object(worker.matrix, 'contexts'), patch.object(worker.matrix, 'git', return_value='notes'), \
             patch.object(worker.pricing, 'generate'), \
             patch.object(worker.pricing, 'compare', side_effect=ValueError('immutable mismatch')), \
             patch.object(worker, 'run') as run, patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/repo'}):
            with self.assertRaisesRegex(ValueError, 'immutable mismatch'):
                worker.package(plan, False)
        run.assert_not_called()

    def test_branch_gate_cannot_authorize_publisher_or_strict_tag_verifier(self):
        with patch.object(worker, 'run') as run:
            with self.assertRaisesRegex(ValueError, 'cannot consume rehearsal'):
                worker.package(PLAN, False)
            with self.assertRaisesRegex(ValueError, 'incorrect verification gate'):
                worker.verify(PLAN, True)
        run.assert_not_called()

    def test_bad_materialized_checksums_stop_before_any_image_or_release_write(self):
        plan = {**PLAN, 'mode': 'publish', 'date': '2026-10-09T01:02:03Z', 'tag': TAG}
        with patch.object(worker.matrix, 'contexts'), patch.object(worker.matrix, 'git', return_value='notes'), \
             patch.object(worker.pricing, 'generate'), patch.object(worker.pricing, 'compare'), \
             patch.object(worker.matrix, 'generate_config'), \
             patch.object(worker, 'verify_checksums', side_effect=ValueError('bad checksums')), \
             patch.object(worker, 'run') as run, patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/repo'}):
            with self.assertRaisesRegex(ValueError, 'bad checksums'):
                worker.package(plan, False)
        self.assertEqual(run.call_count, 1)
        args = run.call_args.args
        self.assertEqual(args[:2], ('goreleaser', 'release'))
        self.assertIn('--snapshot', args)
        self.assertIn('--skip=validate,before,docker,publish,announce', args)


if __name__ == '__main__':
    unittest.main()
