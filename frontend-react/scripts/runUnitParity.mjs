import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url))

export function parityCommands(root, directory) {
  const vueVitest = resolve(root, 'frontend/node_modules/vitest/vitest.mjs')
  const reactVitest = resolve(root, 'frontend-react/node_modules/vitest/vitest.mjs')
  const parity = resolve(root, 'frontend-react/scripts/unitParity.mjs')
  const vueCases = join(directory, 'vue-cases.json')
  const reactResults = join(directory, 'react-results.json')
  return [
    { command: process.execPath, args: [vueVitest, 'list', `--json=${vueCases}`, '--maxWorkers=3'], cwd: resolve(root, 'frontend') },
    { command: process.execPath, args: [reactVitest, 'run', '--maxWorkers=3', '--reporter=default', '--reporter=json', `--outputFile.json=${reactResults}`], cwd: resolve(root, 'frontend-react') },
    { command: process.execPath, args: [parity, vueCases, reactResults], cwd: root },
  ]
}

function run(command) {
  const result = spawnSync(command.command, command.args, { cwd: command.cwd, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command.command} ${command.args.join(' ')} failed with exit code ${result.status}`)
}

export function runUnitParity(root = repositoryRoot) {
  const directory = mkdtempSync(join(tmpdir(), 'sub2api-unit-parity-'))
  try {
    for (const command of parityCommands(root, directory)) run(command)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    runUnitParity()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
