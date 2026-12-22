import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { bootstrapCandidates, compareUnitParity } from './unitParity.mjs'

const digest = value => createHash('sha256').update(value).digest('hex')
const caseId = (file, title, occurrence = 1) => digest(`${file}\n${title}#${occurrence}`).slice(0, 20)

function fixture(t, { sources = [['frontend/src/a.spec.ts', 'old name']], targets = [['frontend-react/src/a.spec.tsx', 'new name', 'passed']], extraTargets = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'unit-parity-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const file of new Set([...sources, ...targets, ...extraTargets].map(row => row[0]))) {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `// ${file}\n`)
  }
  const mappings = [...new Set(sources.map(([file]) => file))].map(vue => ({
    vue, react: vue.replace('frontend/', 'frontend-react/').replace(/\.ts$/, '.tsx'),
  }))
  writeFileSync(join(root, 'frontend-migration.json'), JSON.stringify({ entries: mappings }))
  const vueList = sources.map(([file, name]) => ({ file: join(root, file).replaceAll('/', '\\'), name }))
  const suites = new Map()
  for (const [file, title, status] of [...targets, ...extraTargets]) {
    if (!suites.has(file)) suites.set(file, [])
    suites.get(file).push({ title, ancestorTitles: [], status })
  }
  const reactResults = {
    success: true,
    testResults: [...suites].map(([name, assertionResults]) => ({ name: join(root, name), assertionResults })),
  }
  const sourceRefs = sources.map(([file, name], index) => ({
    caseId: caseId(file, name, sources.slice(0, index + 1).filter(row => row[0] === file && row[1] === name).length),
    file, sha256: digest(readFileSync(join(root, file))),
  }))
  const targetRefs = [...targets, ...extraTargets].map(([file, title], index) => ({
    caseId: caseId(file, title, [...targets, ...extraTargets].slice(0, index + 1).filter(row => row[0] === file && row[1] === title).length),
    file, sha256: digest(readFileSync(join(root, file))),
  }))
  const approved = (source, targetIndexes, changes = {}) => ({
    source, targets: targetIndexes.map(index => targetRefs[index]), scenario: 'Preserve the documented behavior and side effects.',
    reviewer: 'Reviewer', evidence: ['docs/reviewed-unit-parity.md'], status: 'approved', ...changes,
  })
  return { root, vueList, reactResults, sourceRefs, targetRefs, approved }
}

function compare(context, cases, changes = {}) {
  return compareUnitParity({ ...context, crosswalk: { version: 1, cases }, ...changes })
}

// Success: explicit relationships pass without requiring equal titles.
test('renamed one-to-one case passes with title equality diagnostic only', t => {
  const context = fixture(t)
  const result = compare(context, [context.approved(context.sourceRefs[0], [0])])
  assert.equal(result.status, 'pass')
  assert.equal(result.cases[0].relationship, 'one-to-one')
  assert.equal(result.summary.titleMatches, 0)
  assert.equal(result.cases[0].targets[0].titleMatches, false)
})

test('manifest-skipped Vue inputs do not require fake React equivalents', t => {
  const context = fixture(t)
  const manifestPath = join(context.root, 'frontend-migration.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  manifest.entries[0].status = 'skipped'
  writeFileSync(manifestPath, JSON.stringify(manifest))
  const result = compare(context, [context.approved(null, [0])])
  assert.equal(result.status, 'pass', JSON.stringify(result.errors))
  assert.equal(result.summary.source, 0)
  assert.equal(result.summary.reactOnly, 1)
})

test('one-to-many split covers every target', t => {
  const context = fixture(t, { targets: [
    ['frontend-react/src/a.spec.tsx', 'first half', 'passed'],
    ['frontend-react/src/a.spec.tsx', 'second half', 'passed'],
  ] })
  const result = compare(context, [context.approved(context.sourceRefs[0], [0, 1])])
  assert.equal(result.status, 'pass')
  assert.equal(result.cases[0].relationship, 'one-to-many')
  assert.equal(result.summary.target, 2)
})

test('many-to-one merge permits a reviewed target to cover two sources', t => {
  const context = fixture(t, { sources: [
    ['frontend/src/a.spec.ts', 'first source'], ['frontend/src/a.spec.ts', 'second source'],
  ] })
  const result = compare(context, [context.approved(context.sourceRefs[0], [0]), context.approved(context.sourceRefs[1], [0])])
  assert.equal(result.status, 'pass')
  assert.deepEqual(result.cases.map(row => row.relationship), ['many-to-one', 'many-to-one'])
})

test('additional React-only case is approved and counted', t => {
  const context = fixture(t, { extraTargets: [['frontend-react/src/extra.spec.tsx', 'React boundary', 'passed']] })
  const result = compare(context, [context.approved(context.sourceRefs[0], [0]), context.approved(null, [1])])
  assert.equal(result.status, 'pass')
  assert.equal(result.summary.reactOnly, 1)
  assert.equal(result.cases[1].relationship, 'react-only')
})

test('React-only additional cases cannot reuse source-backed or duplicate targets', t => {
  const context = fixture(t, { extraTargets: [
    ['frontend-react/src/extra.spec.tsx', 'additional one', 'passed'],
    ['frontend-react/src/extra.spec.tsx', 'additional two', 'passed'],
  ] })
  const overlap = compare(context, [context.approved(context.sourceRefs[0], [0]), context.approved(null, [0])])
  assert.equal(overlap.status, 'fail')
  assert.ok(overlap.errors.some(error => error.includes('both source-backed and React-only')))

  const duplicate = compare(context, [context.approved(context.sourceRefs[0], [0]), context.approved(null, [1]), context.approved(null, [1])])
  assert.equal(duplicate.status, 'fail')
  assert.ok(duplicate.errors.some(error => error.includes('duplicate React-only target')))
})

// Failure/boundary: missing, duplicate, orphan, stale and unsupported relationships fail closed.
test('missing source and target cases fail closed', t => {
  const context = fixture(t, { extraTargets: [['frontend-react/src/extra.spec.tsx', 'unclaimed', 'passed']] })
  const result = compare(context, [])
  assert.equal(result.status, 'fail')
  assert.ok(result.errors.some(error => error.startsWith('Missing source case')))
  assert.ok(result.errors.some(error => error.startsWith('Missing target case')))
})

test('stale source and target SHA256 values fail closed', t => {
  const context = fixture(t)
  for (const side of ['source', 'targets']) {
    const row = context.approved(context.sourceRefs[0], [0])
    row[side] = side === 'source' ? { ...row.source, sha256: '0'.repeat(64) } : [{ ...row.targets[0], sha256: '0'.repeat(64) }]
    const result = compare(context, [row])
    assert.equal(result.status, 'fail')
    assert.ok(result.errors.some(error => error.includes(`stale ${side === 'source' ? 'source' : 'target'} SHA256`)))
  }
})

test('duplicate source IDs and duplicate IDs inside a target list fail closed', t => {
  const context = fixture(t)
  const row = context.approved(context.sourceRefs[0], [0])
  let result = compare(context, [row, row])
  assert.equal(result.status, 'fail')
  assert.ok(result.errors.some(error => error.includes('duplicate source case ID')))
  result = compare(context, [context.approved(context.sourceRefs[0], [0, 0])])
  assert.equal(result.status, 'fail')
  assert.ok(result.errors.some(error => error.includes('duplicate target case ID')))
})

test('orphan source and target IDs fail closed', t => {
  const context = fixture(t)
  const row = context.approved(context.sourceRefs[0], [0])
  const missing = { caseId: 'f'.repeat(20), file: row.source.file, sha256: row.source.sha256 }
  let result = compare(context, [{ ...row, source: missing }])
  assert.equal(result.status, 'fail')
  assert.ok(result.errors.some(error => error.includes('orphan source case ID')))
  result = compare(context, [{ ...row, targets: [{ ...missing, file: row.targets[0].file }] }])
  assert.equal(result.status, 'fail')
  assert.ok(result.errors.some(error => error.includes('orphan target case ID')))
})

test('many-to-many relationships are rejected rather than guessed', t => {
  const context = fixture(t, {
    sources: [['frontend/src/a.spec.ts', 'one'], ['frontend/src/a.spec.ts', 'two']],
    targets: [['frontend-react/src/a.spec.tsx', 'a', 'passed'], ['frontend-react/src/a.spec.tsx', 'b', 'passed']],
  })
  const result = compare(context, [context.approved(context.sourceRefs[0], [0, 1]), context.approved(context.sourceRefs[1], [0, 1])])
  assert.equal(result.status, 'fail')
  assert.ok(result.errors.some(error => error.includes('Many-to-many')))
})

test('failed and skipped target results fail closed', t => {
  for (const status of ['failed', 'skipped', 'pending', 'todo']) {
    const context = fixture(t, { targets: [['frontend-react/src/a.spec.tsx', 'new name', status]] })
    const result = compare(context, [context.approved(context.sourceRefs[0], [0])])
    assert.equal(result.status, 'fail')
    assert.ok(result.errors.some(error => error.includes(`is ${status}`)))
  }
})

test('a failed React run cannot pass even when all referenced cases passed', t => {
  const context = fixture(t)
  const result = compare(context, [context.approved(context.sourceRefs[0], [0])], { reactResults: { ...context.reactResults, success: false } })
  assert.equal(result.status, 'fail')
  assert.ok(result.errors.includes('React test run failed'))
})

test('unapproved, missing review metadata and corrupt crosswalk input fail closed', t => {
  const context = fixture(t)
  const row = context.approved(context.sourceRefs[0], [0])
  for (const changes of [{ status: 'unreviewed', scenario: null, reviewer: null, evidence: [] },
    { scenario: '' }, { reviewer: null }, { evidence: [] }]) {
    assert.equal(compare(context, [{ ...row, ...changes }]).status, 'fail')
  }
  for (const corrupt of [null, [], {}, { version: 2, cases: [] }, { version: 1, cases: {} },
    { version: 1, cases: [null] }, { version: 1, cases: [{ ...row, targets: [null] }] },
    { version: 1, cases: [{ ...row, unexpected: true }] }, { version: 1, cases: [{ ...row, targets: [] }] }]) {
    assert.equal(compare(context, null, { crosswalk: corrupt }).status, 'fail')
  }
  assert.throws(() => compareUnitParity({ ...context, vueList: {}, crosswalk: { version: 1, cases: [] } }), /Vue case list/)
  assert.throws(() => compareUnitParity({ ...context, reactResults: {}, crosswalk: { version: 1, cases: [] } }), /React results/)
})

test('checked-in schema enforces review metadata, hashes, paths and candidate state', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const schema = join(root, 'tools/frontend-migrate/schemas/frontend-unit-crosswalk.schema.json')
  const source = { caseId: 'a'.repeat(20), file: 'frontend/src/a.spec.ts', sha256: 'b'.repeat(64) }
  const target = { caseId: 'c'.repeat(20), file: 'frontend-react/src/a.spec.tsx', sha256: 'd'.repeat(64) }
  const approved = { source, targets: [target], scenario: 'Preserve the scenario contract.', reviewer: 'Reviewer',
    evidence: ['docs/review.md'], status: 'approved' }
  const candidate = { ...approved, scenario: null, reviewer: null, evidence: [], status: 'unreviewed' }
  const documents = [
    { version: 1, cases: [approved] }, { version: 1, cases: [candidate] },
    { version: 1, cases: [{ ...candidate, reviewer: 'Reviewer' }] },
    { version: 1, cases: [{ ...approved, evidence: [] }] },
    { version: 1, cases: [{ ...approved, source: { ...source, file: '../escape' } }] },
    { version: 1, cases: [{ ...approved, source: { ...source, sha256: '' } }] },
    { version: 1, cases: [{ ...approved, targets: [target, target] }] },
    { version: 1, cases: [{ ...approved, source: null, targets: [] }] },
  ]
  const script = `import json, sys
from pathlib import Path
from frontend_migrate.schema import Validator
validator = Validator(Path(sys.argv[1]))
print(json.dumps([validator.check(document) for document in json.load(sys.stdin)]))`
  const result = spawnSync('python3', ['-c', script, schema], {
    cwd: root, encoding: 'utf8', input: JSON.stringify(documents),
    env: { ...process.env, PYTHONPATH: join(root, 'tools/frontend-migrate') },
  })
  assert.equal(result.status, 0, result.stderr)
  const errors = JSON.parse(result.stdout)
  assert.deepEqual(errors[0], [])
  assert.deepEqual(errors[1], [])
  for (const error of errors.slice(2)) assert.ok(error.length > 0)
})

test('CLI fails closed with a JSON error for corrupt input', t => {
  const context = fixture(t)
  const vue = join(context.root, 'vue.json')
  const react = join(context.root, 'react.json')
  const crosswalk = join(context.root, 'crosswalk.json')
  writeFileSync(vue, JSON.stringify(context.vueList))
  writeFileSync(react, JSON.stringify(context.reactResults))
  writeFileSync(crosswalk, '{')
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./unitParity.mjs', import.meta.url)), vue, react, crosswalk], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  const output = JSON.parse(result.stdout)
  assert.equal(output.status, 'fail')
  assert.equal(output.errors.length, 1)
})

test('title equality never approves a case', t => {
  const context = fixture(t, { sources: [['frontend/src/a.spec.ts', 'same']], targets: [['frontend-react/src/a.spec.tsx', 'same', 'passed']] })
  const candidate = { source: context.sourceRefs[0], targets: [context.targetRefs[0]], scenario: null, reviewer: null, evidence: [], status: 'unreviewed' }
  const result = compare(context, [candidate])
  assert.equal(result.status, 'fail')
  assert.equal(result.summary.titleMatches, 1)
  assert.ok(result.errors.some(error => error.includes('not approved')))
})

test('empty Vue or React inventories fail closed', t => {
  const context = fixture(t)
  assert.equal(compare(context, [], { vueList: [] }).status, 'fail')
  assert.equal(compare(context, [], { reactResults: { success: true, testResults: [] } }).status, 'fail')
})

// Bootstrap: exact-title candidates remain unreviewed and scoped to the manifest target.
test('bootstrap emits only mapped exact-title candidates with hashes and no approval', t => {
  const context = fixture(t, { sources: [['frontend/src/a.spec.ts', 'same']],
    targets: [['frontend-react/src/a.spec.tsx', 'same', 'passed']],
    extraTargets: [['frontend-react/src/extra.spec.tsx', 'same', 'passed']] })
  const result = bootstrapCandidates(context)
  assert.equal(result.version, 1)
  assert.equal(result.cases.length, 1)
  assert.equal(result.cases[0].status, 'unreviewed')
  assert.equal(result.cases[0].scenario, null)
  assert.equal(result.cases[0].reviewer, null)
  assert.deepEqual(result.cases[0].evidence, [])
  assert.equal(result.cases[0].source.sha256, digest(readFileSync(join(context.root, 'frontend/src/a.spec.ts'))))
  assert.equal(result.cases[0].targets[0].file, 'frontend-react/src/a.spec.tsx')
  assert.equal(compare(context, result.cases).status, 'fail')
})

test('bootstrap does not pair equal titles from an unrelated React file', t => {
  const context = fixture(t, { sources: [['frontend/src/a.spec.ts', 'same']],
    targets: [['frontend-react/src/a.spec.tsx', 'different', 'passed']],
    extraTargets: [['frontend-react/src/extra.spec.tsx', 'same', 'passed']] })
  assert.deepEqual(bootstrapCandidates(context).cases, [])
})

test('case IDs retain the existing file-title-occurrence algorithm', () => {
  assert.equal(caseId('frontend/src/a.spec.ts', 'suite > test'), 'cff34fae48d53273ba09')
  assert.equal(caseId('frontend/src/a.spec.ts', 'suite > test', 2), 'f146dfe203faab74500a')
})
