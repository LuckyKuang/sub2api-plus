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
import time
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


class FrontendBuildTests(unittest.TestCase):
    def test_builds_react_only_when_the_selected_source_contains_it(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        previous = Path.cwd()
        self.addCleanup(os.chdir, previous)
        os.chdir(temporary.name)

        with patch.object(worker, 'run') as run:
            worker.build_frontends()
            self.assertEqual([call.args for call in run.call_args_list], [
                ('pnpm', '--dir', 'frontend', 'install', '--frozen-lockfile',
                 '--config.confirmModulesPurge=false'),
                ('pnpm', '--dir', 'frontend', 'run', 'build'),
            ])

        Path('frontend-react').mkdir()
        Path('frontend-react/package.json').write_text('{}')
        with patch.object(worker, 'run') as run:
            worker.build_frontends()
            self.assertEqual([call.args for call in run.call_args_list], [
                ('pnpm', '--dir', 'frontend', 'install', '--frozen-lockfile',
                 '--config.confirmModulesPurge=false'),
                ('pnpm', '--dir', 'frontend', 'run', 'build'),
                ('pnpm', '--dir', 'frontend-react', 'install', '--frozen-lockfile',
                 '--config.confirmModulesPurge=false'),
                ('pnpm', '--dir', 'frontend-react', 'run', 'build'),
            ])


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
        self.assertNotIn('build-frontend', jobs)
        self.assertEqual(jobs['build-binaries']['needs'], 'prepare')
        frontend = next(i for i, step in enumerate(steps)
                        if step.get('name') == 'Build shared frontend once')
        self.assertGreater(frontend, branch)
        self.assertLess(upload, frontend)

    def test_prepare_timing_precedes_a_separately_gated_frontend_build(self):
        # The shared runner measures preparation through the verified plan
        # upload, then measures the frontend independently. A frontend build
        # or distribution upload failure must block every downstream job.
        jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
        steps = jobs['prepare']['steps']
        upload = next(i for i, step in enumerate(steps)
                      if step.get('with', {}).get('name') == 'version-file')
        prepare_summary = next(i for i, step in enumerate(steps)
                               if step.get('env', {}).get('SUB2API_STAGE_NAME') == 'prepare')
        frontend_start = next(i for i, step in enumerate(steps)
                              if step.get('id') == 'frontend-start')
        build = next(i for i, step in enumerate(steps)
                     if step.get('name') == 'Build shared frontend once')
        frontend_upload = next(i for i, step in enumerate(steps)
                               if step.get('with', {}).get('name') == 'frontend-dist')
        frontend_summary = next(i for i, step in enumerate(steps)
                                if step.get('env', {}).get('SUB2API_STAGE_NAME') == 'build-frontend')
        self.assertLess(upload, prepare_summary)
        self.assertLess(prepare_summary, frontend_start)
        self.assertLess(frontend_start, build)
        self.assertLess(build, frontend_upload)
        self.assertLess(frontend_upload, frontend_summary)
        self.assertEqual(steps[frontend_upload]['with']['if-no-files-found'], 'error')
        self.assertNotIn('build-frontend', jobs)
        self.assertEqual(jobs['build-binaries']['needs'], 'prepare')
        for name in ('Build shared frontend once', 'frontend-dist'):
            step = next(step for step in steps
                        if step.get('name') == name or
                        step.get('with', {}).get('name') == name)
            self.assertNotIn('continue-on-error', step)
            self.assertIn(step.get('if', ''), ('', 'success()'))
        self.assertNotIn('continue-on-error', steps[frontend_start])
        self.assertIn(steps[frontend_start].get('if', ''), ('', 'success()'))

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

        for name in ('build-binaries', 'release', 'rehearse'):
            for mode in ('publish', 'tag-rehearsal', 'branch-rehearsal'):
                with self.subTest(job=name, mode=mode):
                    for result in ('failure', 'cancelled', 'skipped', 'neutral'):
                        self.assertFalse(allowed(name, mode=mode, result=result))
                    self.assertFalse(allowed(name, mode=mode, cancelled=True))
                    self.assertFalse(allowed(name, mode=mode, failed='prepare'))
        for mode in ('publish', 'tag-rehearsal', 'branch-rehearsal'):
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
            names.index('Restore candidate dependency generation'),
        )
        self.assertLess(
            names.index('Restore candidate dependency generation'),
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
        prepare_steps = jobs['prepare']['steps']
        frontend_summary = next(step for step in prepare_steps
                                if step.get('name') == 'Record frontend stage duration')
        self.assertEqual(frontend_summary['env'], {
            'SUB2API_STAGE_NAME': 'build-frontend',
            'SUB2API_RELEASE_MODE': "${{ steps.plan.outputs.mode || 'unknown' }}",
            'SUB2API_STAGE_STARTED_AT': '${{ steps.frontend-start.outputs.started_at }}',
        })
        self.assertEqual(frontend_summary['run'],
                         'python3 "$RUNNER_TEMP/release-tooling/release-tools/release_summary.py" stage')
        prepare_summary = next(step for step in prepare_steps
                               if step.get('name') == 'Record stage duration')
        self.assertEqual(prepare_summary['env'], {
            'SUB2API_STAGE_NAME': 'prepare',
            'SUB2API_RELEASE_MODE': "${{ steps.plan.outputs.mode || 'unknown' }}",
            'SUB2API_STAGE_STARTED_AT': '${{ steps.stage-start.outputs.started_at }}',
        })
        self.assertEqual(prepare_summary['run'],
                         'python3 "$RUNNER_TEMP/release-tooling/release-tools/release_summary.py" stage')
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
                summaries = [step for step in job['steps']
                             if step.get('name') in
                             ('Record stage duration', 'Record frontend stage duration')]
                self.assertTrue(summaries)
                for summary in summaries:
                    start = ('frontend-start' if summary['name'] == 'Record frontend stage duration'
                             else 'stage-start')
                    self.assertEqual(
                        summary['if'],
                        f"always() && steps.{start}.outcome == 'success' && "
                        "steps.tooling.outcome == 'success'",
                    )
                    self.assertNotIn('||', summary['if'])
                    self.assertIs(summary['continue-on-error'], True)

    def test_release_caches_use_commit_scoped_generation_keys_and_isolated_package_lanes(self):
        # Ref visibility is controlled by GitHub. The manual default-branch warm
        # workflow can populate exact keys later restored from a tag, while the
        # same-generation restore key cannot cross an image or lock generation.
        jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
        ci = yaml.safe_load((ROOT / '.github/workflows/backend-ci.yml').read_text())['jobs']
        self.assertNotIn('build-frontend', jobs)
        prepared = next(s for s in jobs['prepare']['steps']
                        if s.get('uses', '').endswith('/actions/prepare-validation'))
        ci_prepare = next(s for s in ci['frontend']['steps']
                          if s.get('uses') == './.github/actions/prepare-validation')
        self.assertEqual(prepared['with']['lane'], 'frontend')
        self.assertEqual(prepared['with']['lane'], ci_prepare['with']['lane'])
        cache_action = yaml.safe_load((ROOT / '.github/actions/prepare-validation/action.yml').read_text())
        cache_steps = {step.get('name'): step for step in cache_action['runs']['steps']}
        prefix = ('validation-deps-${{ runner.os }}-${{ runner.arch }}-${{ inputs.lane }}-'
                  '${{ steps.identity.outputs.cache_generation }}-'
                  '${{ steps.identity.outputs.frontend_react_cache_generation }}-')
        for name, flavor in (('Restore current dependency generation', 'vue'),
                             ('Restore candidate dependency generation', 'react')):
            cache = cache_steps[name]['with']
            self.assertEqual(cache['key'], prefix + flavor + '-${{ github.sha }}')
            self.assertEqual(cache['restore-keys'].strip(), prefix + flavor + '-')
        self.assertIn("frontend_react_cache_generation != ''",
                      cache_steps['Restore candidate dependency generation']['if'])
        self.assertEqual(
            cache_action['outputs']['dependency_cache_hit']['value'],
            '${{ steps.dependency-cache.outputs.cache-hit }}',
        )
        self.assertEqual(
            cache_action['outputs']['image_cache_hit']['value'],
            '${{ steps.image-cache.outputs.cache-hit }}',
        )

    def test_release_jobs_prepare_the_exact_cache_path_after_restoring_source(self):
        # Success: every downstream release job runs prepare-validation directly
        # in the job, immediately after the separate source/context action, with
        # the lane and immutable launcher that own that job's cache path.
        # Failure: nesting prepare-validation inside release-source or forwarding
        # a lane through that action restores from a different path even when the
        # rendered cache key looks correct, so no cache entry can be reused.
        # Boundary: binary lanes retain their matrix target and publisher and
        # rehearsal retain distinct package lanes while source still pins its SHA.
        # Side effects: the source action neither invokes preparation nor accepts
        # a cache lane, and compilation or packaging cannot precede preparation.
        jobs = yaml.safe_load((ROOT / '.github/workflows/release.yml').read_text())['jobs']
        source_action = yaml.safe_load(
            (ROOT / '.github/actions/release-source/action.yml').read_text()
        )
        self.assertNotIn('lane', source_action['inputs'])
        self.assertFalse(any(
            'prepare-validation' in step.get('uses', '')
            for step in source_action['runs']['steps']
        ))

        expected_lanes = {
            'build-binaries': 'release-${{ matrix.goos }}-${{ matrix.goarch }}',
            'release': 'release-publisher',
            'rehearse': 'release-rehearsal',
        }
        for name, lane in expected_lanes.items():
            with self.subTest(job=name):
                steps = jobs[name]['steps']
                sources = [
                    index for index, step in enumerate(steps)
                    if step.get('uses', '').endswith('/actions/release-source')
                ]
                prepared = [
                    index for index, step in enumerate(steps)
                    if step.get('uses', '').endswith('/actions/prepare-validation')
                ]
                self.assertEqual(1, len(sources))
                self.assertEqual(1, len(prepared))
                source = sources[0]
                preparation = prepared[0]
                self.assertEqual(preparation, source + 1)
                self.assertEqual(
                    steps[source]['uses'],
                    './.release-tooling/actions/release-source',
                )
                self.assertEqual(
                    steps[source]['with']['sha'],
                    '${{ needs.prepare.outputs.sha }}',
                )
                self.assertNotIn('lane', steps[source].get('with', {}))
                self.assertEqual(
                    steps[preparation]['uses'],
                    './.release-tooling/actions/prepare-validation',
                )
                self.assertEqual(steps[preparation]['with'], {
                    'lane': lane,
                    'launcher': '.release-tooling/tools/ci_validation.py',
                })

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
        binary = next(s for s in jobs['build-binaries']['steps']
                      if s.get('uses', '').endswith('/actions/release-source'))
        self.assertNotIn('fetch_depth', binary.get('with', {}))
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
        self.assertEqual(jobs['build-binaries']['strategy']['fail-fast'], False)
        for name in ('build-binaries', 'release', 'rehearse'):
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


class ReleaseImagesTests(unittest.TestCase):
    SCRIPT = ROOT / '.github/release-tools/release-images.sh'

    def prepare_fixture(self, root, *, fail_arch='', dry_run=False, hold_arch=''):
        bin_dir = root / 'bin'
        stub_dir = root / 'stub'
        runner_temp = root / 'runner-temp'
        for directory in (bin_dir, stub_dir, runner_temp,
                          root / '.release-context/amd64',
                          root / '.release-context/arm64'):
            directory.mkdir(parents=True, exist_ok=True)
        log = root / 'docker.log'
        docker = bin_dir / 'docker'
        docker.write_text('''#!/usr/bin/env bash
set -euo pipefail
printf 'buildx|%s\\n' "$*" >> "$STUB_LOG"
if [[ "${1:-}" == buildx && "${2:-}" == build ]]; then
  shift 2
  platform=
  while (( $# )); do
    case "$1" in
      --platform) platform=$2; shift 2 ;;
      *) shift ;;
    esac
  done
  arch=${platform#linux/}
  printf 'start|%s\\n' "$arch" >> "$STUB_LOG"
  : > "$STUB_DIR/started-$arch"
  deadline=$((SECONDS + 10))
  until [[ -e "$STUB_DIR/started-amd64" && -e "$STUB_DIR/started-arm64" ]]; do
    (( SECONDS < deadline )) || exit 97
    sleep 0.02
  done
  if [[ "${STUB_FAIL_ARCH:-}" == "$arch" ]]; then
    printf 'fail|%s\\n' "$arch" >> "$STUB_LOG"
    exit 23
  fi
  if [[ "${STUB_HOLD_ARCH:-}" == "$arch" ]]; then
    deadline=$((SECONDS + 10))
    until [[ -e "$STUB_DIR/release-$arch" ]]; do
      (( SECONDS < deadline )) || exit 96
      sleep 0.02
    done
  fi
  printf 'end|%s\\n' "$arch" >> "$STUB_LOG"
elif [[ "${1:-}" == buildx && "${2:-}" == imagetools && "${3:-}" == create ]]; then
  printf 'index\\n' >> "$STUB_LOG"
else
  exit 98
fi
''')
        docker.chmod(0o755)
        environment = os.environ.copy()
        environment.update({
            'PATH': f'{bin_dir}:{environment["PATH"]}',
            'STUB_LOG': str(log),
            'STUB_DIR': str(stub_dir),
            'STUB_FAIL_ARCH': fail_arch,
            'STUB_HOLD_ARCH': hold_arch,
            'RELEASE_VERSION': '9.8.7+custom.009',
            'RELEASE_SHA': 'a' * 40,
            'GITHUB_REPOSITORY': 'Owner/Repo',
            'RUNNER_TEMP': str(runner_temp),
            'DRY_RUN': 'true' if dry_run else 'false',
            'RELEASE_MODE': 'publish',
        })
        return environment, runner_temp, log, stub_dir

    def run_images(self, *, fail_arch='', dry_run=False):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            environment, runner_temp, log, _ = self.prepare_fixture(
                root, fail_arch=fail_arch, dry_run=dry_run,
            )
            process = subprocess.run(
                ['/bin/bash', str(self.SCRIPT)],
                cwd=root,
                env=environment,
                capture_output=True,
                text=True,
                timeout=20,
            )
            lines = log.read_text().splitlines()
            return process, lines, runner_temp

    def test_publish_builds_both_arches_concurrently_before_indexing(self):
        process, lines, _ = self.run_images()
        self.assertEqual(process.returncode, 0, process.stderr)
        builds = [line for line in lines if line.startswith('buildx|buildx build')]
        indexes = [line for line in lines if line.startswith('buildx|buildx imagetools create')]
        self.assertEqual(len(builds), 2)
        self.assertEqual(len(indexes), 1)
        for arch in ('amd64', 'arm64'):
            build = next(line for line in builds if f'--platform linux/{arch}' in line)
            self.assertIn(f'--file .release-context/{arch}/Dockerfile', build)
            self.assertIn('--provenance=false --sbom=false', build)
            self.assertIn('--label org.opencontainers.image.version=9.8.7+custom.009', build)
            self.assertIn('--label org.opencontainers.image.revision=' + 'a' * 40, build)
            self.assertIn(
                '--label org.opencontainers.image.source=https://github.com/Owner/Repo',
                build,
            )
            self.assertIn(f'--tag ghcr.io/owner/sub2api-plus:v9.8.7-custom.009-{arch}', build)
            self.assertIn(' --push', build)
            self.assertIn(f'start|{arch}', lines)
            self.assertIn(f'end|{arch}', lines)
        index = lines.index(indexes[0])
        self.assertLess(lines.index('end|amd64'), index)
        self.assertLess(lines.index('end|arm64'), index)
        self.assertIn('--tag ghcr.io/owner/sub2api-plus:v9.8.7-custom.009', indexes[0])
        self.assertIn('--tag ghcr.io/owner/sub2api-plus:latest', indexes[0])
        self.assertIn('--tag ghcr.io/owner/sub2api-plus:v9.8', indexes[0])
        self.assertIn('--tag ghcr.io/owner/sub2api-plus:v9', indexes[0])
        self.assertIn('ghcr.io/owner/sub2api-plus:v9.8.7-custom.009-amd64', indexes[0])
        self.assertIn('ghcr.io/owner/sub2api-plus:v9.8.7-custom.009-arm64', indexes[0])

    def test_either_arch_failure_waits_for_the_other_build_and_skips_index(self):
        for failed in ('amd64', 'arm64'):
            with self.subTest(arch=failed):
                other = 'arm64' if failed == 'amd64' else 'amd64'
                with tempfile.TemporaryDirectory() as temporary:
                    root = Path(temporary)
                    environment, _, log, stub_dir = self.prepare_fixture(
                        root, fail_arch=failed, hold_arch=other,
                    )
                    process = subprocess.Popen(
                        ['/bin/bash', str(self.SCRIPT)],
                        cwd=root,
                        env=environment,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                    try:
                        deadline = time.monotonic() + 10
                        ready = False
                        while time.monotonic() < deadline:
                            lines = log.read_text().splitlines() if log.exists() else []
                            if f'fail|{failed}' in lines and f'start|{other}' in lines:
                                ready = True
                                break
                            self.assertIsNone(
                                process.poll(),
                                'release script exited without waiting for the other build',
                            )
                            time.sleep(0.02)
                        self.assertTrue(ready, 'stub builds did not reach the expected failure point')
                        time.sleep(0.05)
                        self.assertIsNone(
                            process.poll(),
                            'release script exited before the remaining architecture finished',
                        )
                        (stub_dir / f'release-{other}').touch()
                        self.assertEqual(process.wait(timeout=10), 1)
                    finally:
                        if process.poll() is None:
                            process.kill()
                            process.wait()
                    lines = log.read_text().splitlines()
                    self.assertEqual(
                        sum(line.startswith('buildx|buildx build') for line in lines),
                        2,
                    )
                    self.assertFalse(any('imagetools create' in line for line in lines))
                    self.assertIn(f'fail|{failed}', lines)
                    self.assertIn(f'end|{other}', lines)

    def test_dry_run_exports_both_archives_without_publishing_or_indexing(self):
        process, lines, runner_temp = self.run_images(dry_run=True)
        self.assertEqual(process.returncode, 0, process.stderr)
        builds = [line for line in lines if line.startswith('buildx|buildx build')]
        self.assertEqual(len(builds), 2)
        for arch in ('amd64', 'arm64'):
            build = next(line for line in builds if f'--platform linux/{arch}' in line)
            self.assertIn(
                f'--output type=oci,compression=gzip,dest={runner_temp}/sub2api-{arch}.oci.tar',
                build,
            )
            self.assertNotIn(' --push', build)
        self.assertFalse(any('imagetools create' in line for line in lines))


if __name__ == '__main__':
    unittest.main()
