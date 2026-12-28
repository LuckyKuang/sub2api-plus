import test from 'node:test'
import assert from 'node:assert/strict'
import { parityCommands } from './runUnitParity.mjs'

// Contract: keep failure diagnostics on stdout and machine evidence disposable;
// preserve both package roots, all-suite execution and the comparator inputs.
test('unit parity commands run both package CLIs from their own roots and compare disposable JSON', () => {
  const root = '/repo'
  const directory = '/tmp/parity'
  const commands = parityCommands(root, directory)
  assert.equal(commands.length, 3)
  assert.deepEqual(commands[0], {
    command: process.execPath,
    args: ['/repo/frontend/node_modules/vitest/vitest.mjs', 'list', '--json=/tmp/parity/vue-cases.json', '--maxWorkers=3'],
    cwd: '/repo/frontend',
  })
  assert.deepEqual(commands[1], {
    command: process.execPath,
    args: ['/repo/frontend-react/node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=3', '--reporter=default', '--reporter=json', '--outputFile.json=/tmp/parity/react-results.json'],
    cwd: '/repo/frontend-react',
  })
  assert.deepEqual(commands[2], {
    command: process.execPath,
    args: ['/repo/frontend-react/scripts/unitParity.mjs', '/tmp/parity/vue-cases.json', '/tmp/parity/react-results.json'],
    cwd: '/repo',
  })
})
