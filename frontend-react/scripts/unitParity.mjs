// Compare expanded Vitest cases through a reviewed crosswalk. Titles only locate
// bootstrap candidates; they never establish scenario or assertion equivalence.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url))
const read = file => JSON.parse(readFileSync(file, 'utf8'))
const text = value => typeof value === 'string' && /\S/.test(value)
const sha256 = value => createHash('sha256').update(value).digest('hex')
const idOf = value => sha256(value).slice(0, 20)
const key = (file, title) => file + '\n' + title

function relative(file, root) {
  if (typeof file !== 'string') throw new Error('Vitest case file must be a string')
  const path = file.replaceAll('\\', '/')
  const index = path.lastIndexOf(root + '/src/')
  if (index === -1) throw new Error('Unexpected Vitest root: ' + root)
  return path.slice(index)
}

function safeFile(root, file, prefix) {
  if (typeof file !== 'string' || !file.startsWith(prefix + '/') || file.includes('\\') ||
      file.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Invalid crosswalk file: ' + file)
  }
  return resolve(root, file)
}

function fileHash(root, file, prefix, errors, label) {
  try {
    return sha256(readFileSync(safeFile(root, file, prefix)))
  } catch (error) {
    errors.push(`${label}: cannot hash ${file}: ${error.message}`)
    return null
  }
}

function inputs(root, vueList, reactResults) {
  const manifest = read(resolve(root, 'frontend-migration.json'))
  if (!Array.isArray(manifest?.entries)) throw new Error('Invalid frontend-migration.json: expected entries array')
  const mapping = new Map()
  const skipped = new Set()
  for (const entry of manifest.entries) {
    if (text(entry?.vue) && text(entry?.react)) mapping.set(entry.vue, entry.react)
    if (entry?.status === 'skipped' && text(entry?.vue)) skipped.add(entry.vue)
  }
  if (!Array.isArray(vueList)) throw new Error('Vue case list must be an array')
  if (!Array.isArray(reactResults?.testResults) || typeof reactResults.success !== 'boolean') {
    throw new Error('React results must contain testResults and success')
  }
  const occurrences = new Map()
  const allSources = vueList.map(row => {
    if (!text(row?.name)) throw new Error('Vue case is missing its title')
    const source = relative(row.file, 'frontend')
    const id = key(source, row.name)
    const occurrence = (occurrences.get(id) ?? 0) + 1
    occurrences.set(id, occurrence)
    return { caseId: idOf(id + '#' + occurrence), file: source, title: row.name }
  })
  const sources = allSources.filter(row => !skipped.has(row.file))
  const available = new Map()
  for (const suite of reactResults.testResults) {
    const file = relative(suite.name, 'frontend-react')
    if (!Array.isArray(suite.assertionResults)) throw new Error('React suite is missing assertionResults')
    for (const result of suite.assertionResults) {
      if (!text(result?.title) || !Array.isArray(result.ancestorTitles) ||
          result.ancestorTitles.some(title => typeof title !== 'string')) {
        throw new Error('React case is missing its title or ancestor titles')
      }
      const title = [...result.ancestorTitles, result.title].filter(Boolean).join(' > ')
      const id = key(file, title)
      if (!available.has(id)) available.set(id, [])
      available.get(id).push({ title, status: result.status })
    }
  }
  const targets = []
  for (const [id, results] of available) {
    results.forEach((result, index) => targets.push({
      caseId: idOf(id + '#' + (index + 1)), file: id.split('\n')[0], ...result,
    }))
  }
  return { sources, targets, mapping, skippedCases: allSources.length - sources.length }
}

function validateRef(ref, prefix, label, errors) {
  if (!ref || typeof ref !== 'object' || Array.isArray(ref) ||
      Object.keys(ref).some(key => !['caseId', 'file', 'sha256'].includes(key)) ||
      !/^[0-9a-f]{20}$/.test(ref.caseId) || !/^[0-9a-f]{64}$/.test(ref.sha256) ||
      !text(ref.file) || !ref.file.startsWith(prefix + '/') || ref.file.includes('\\') ||
      ref.file.split('/').some(part => !part || part === '.' || part === '..')) {
    errors.push(`${label}: invalid case reference`)
    return false
  }
  return true
}

function validateCrosswalk(crosswalk) {
  const errors = []
  if (!crosswalk || typeof crosswalk !== 'object' || Array.isArray(crosswalk) ||
      Object.keys(crosswalk).some(key => !['version', 'cases'].includes(key)) ||
      crosswalk.version !== 1 || !Array.isArray(crosswalk.cases)) {
    return { errors: ['Crosswalk must be an object with version 1 and a cases array'], cases: [] }
  }
  const validRows = []
  for (const [index, row] of crosswalk.cases.entries()) {
    const label = `Crosswalk case ${index + 1}`
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        Object.keys(row).some(key => !['source', 'targets', 'scenario', 'reviewer', 'evidence', 'status'].includes(key)) ||
        !Array.isArray(row.targets) || row.targets.length === 0) {
      errors.push(`${label}: invalid row or missing targets`)
      continue
    }
    const sourceValid = row.source === null || validateRef(row.source, 'frontend', `${label} source`, errors)
    const targetValid = row.targets.every((ref, i) => validateRef(ref, 'frontend-react', `${label} target ${i + 1}`, errors))
    const ids = row.targets.map(ref => ref?.caseId)
    if (new Set(ids).size !== ids.length) errors.push(`${label}: duplicate target case ID`)
    if (row.status === 'approved') {
      if (!text(row.scenario)) errors.push(`${label}: scenario/contract is required`)
      if (!text(row.reviewer)) errors.push(`${label}: reviewer is required`)
      if (!Array.isArray(row.evidence) || !row.evidence.length || row.evidence.some(item => !text(item))) {
        errors.push(`${label}: evidence is required`)
      }
    } else if (row.status === 'unreviewed') {
      if (row.scenario !== null || row.reviewer !== null || !Array.isArray(row.evidence) || row.evidence.length) {
        errors.push(`${label}: unreviewed candidates must have null scenario/reviewer and empty evidence`)
      }
    } else {
      errors.push(`${label}: status must be approved or unreviewed`)
    }
    if (!sourceValid || !targetValid) continue
    validRows.push(row)
  }
  return { errors, cases: validRows }
}

export function bootstrapCandidates({ root = repositoryRoot, vueList, reactResults }) {
  const { sources, targets, mapping } = inputs(root, vueList, reactResults)
  const errors = []
  const sourceHashes = new Map()
  const targetHashes = new Map()
  const hash = (map, file, prefix, label) => {
    if (!map.has(file)) map.set(file, fileHash(root, file, prefix, errors, label))
    return map.get(file)
  }
  const targetTitles = new Map()
  for (const target of targets) {
    const id = key(target.file, target.title)
    if (!targetTitles.has(id)) targetTitles.set(id, [])
    targetTitles.get(id).push(target)
  }
  const cases = []
  for (const source of sources) {
    const target = targetTitles.get(key(mapping.get(source.file), source.title))?.shift()
    if (!target) continue
    cases.push({
      source: { caseId: source.caseId, file: source.file, sha256: hash(sourceHashes, source.file, 'frontend', source.caseId) },
      targets: [{ caseId: target.caseId, file: target.file, sha256: hash(targetHashes, target.file, 'frontend-react', target.caseId) }],
      scenario: null,
      reviewer: null,
      evidence: [],
      status: 'unreviewed',
    })
  }
  if (errors.length) throw new Error(errors.join('\n'))
  return { version: 1, cases }
}

export function compareUnitParity({ root = repositoryRoot, vueList, reactResults, crosswalk }) {
  const { sources, targets, skippedCases } = inputs(root, vueList, reactResults)
  const { errors, cases: rows } = validateCrosswalk(crosswalk)
  if (!reactResults.success) errors.push('React test run failed')
  if (!sources.length && !skippedCases) errors.push('Vue case list is empty')
  if (!targets.length) errors.push('React test results contain no cases')
  const sourceCases = new Map(sources.map(row => [row.caseId, row]))
  const targetCases = new Map(targets.map(row => [row.caseId, row]))
  const hashes = new Map()
  const hash = (file, prefix, label) => {
    const id = prefix + '\n' + file
    if (!hashes.has(id)) hashes.set(id, fileHash(root, file, prefix, errors, label))
    return hashes.get(id)
  }
  const sourceRows = new Map()
  const targetUse = new Map()
  const sourceTargetUse = new Set()
  const additionalTargetUse = new Set()
  for (const [index, row] of rows.entries()) {
    const label = `Crosswalk case ${index + 1}`
    if (row.source !== null) {
      if (sourceRows.has(row.source.caseId)) errors.push(`${label}: duplicate source case ID ${row.source.caseId}`)
      else sourceRows.set(row.source.caseId, row)
      const actual = sourceCases.get(row.source.caseId)
      if (!actual) errors.push(`${label}: orphan source case ID ${row.source.caseId}`)
      else {
        if (actual.file !== row.source.file) errors.push(`${label}: source file does not match case ID`)
        if (hash(row.source.file, 'frontend', label) !== row.source.sha256) {
          errors.push(`${label}: stale source SHA256 for ${row.source.file}`)
        }
      }
    }
    for (const ref of row.targets) {
      targetUse.set(ref.caseId, (targetUse.get(ref.caseId) ?? 0) + 1)
      if (row.source === null) {
        if (sourceTargetUse.has(ref.caseId)) errors.push(`${label}: target ${ref.caseId} is both source-backed and React-only`)
        if (additionalTargetUse.has(ref.caseId)) errors.push(`${label}: duplicate React-only target case ID ${ref.caseId}`)
        additionalTargetUse.add(ref.caseId)
      } else {
        if (additionalTargetUse.has(ref.caseId)) errors.push(`${label}: target ${ref.caseId} is both source-backed and React-only`)
        sourceTargetUse.add(ref.caseId)
      }
      const actual = targetCases.get(ref.caseId)
      if (!actual) errors.push(`${label}: orphan target case ID ${ref.caseId}`)
      else {
        if (actual.file !== ref.file) errors.push(`${label}: target file does not match case ID`)
        if (hash(ref.file, 'frontend-react', label) !== ref.sha256) {
          errors.push(`${label}: stale target SHA256 for ${ref.file}`)
        }
        if (actual.status !== 'passed') errors.push(`${label}: target ${ref.caseId} is ${actual.status}`)
      }
    }
    if (row.status !== 'approved') errors.push(`${label}: case is not approved`)
  }
  for (const source of sources) {
    if (!sourceRows.has(source.caseId)) errors.push(`Missing source case ${source.caseId}`)
  }
  for (const target of targets) {
    if (!targetUse.has(target.caseId)) errors.push(`Missing target case ${target.caseId}`)
  }
  const cases = rows.map(row => {
    const source = row.source ? sourceCases.get(row.source.caseId) : null
    const mappedTargets = row.targets.map(ref => {
      const target = targetCases.get(ref.caseId)
      return { ...ref, title: target?.title ?? null, status: target?.status ?? 'missing',
        titleMatches: Boolean(source && target && source.title === target.title) }
    })
    const shared = row.targets.some(ref => targetUse.get(ref.caseId) > 1)
    if (row.targets.length > 1 && shared) errors.push('Many-to-many relationships are unsupported')
    const relationship = !source ? 'react-only' : row.targets.length > 1 ? 'one-to-many' : shared ? 'many-to-one' : 'one-to-one'
    return { source: source ? { caseId: source.caseId, file: source.file, title: source.title, sha256: row.source.sha256 } : null,
      targets: mappedTargets, relationship, scenario: row.scenario, reviewer: row.reviewer,
      evidence: row.evidence, status: row.status }
  })
  const uniqueErrors = [...new Set(errors)]
  return {
    summary: {
      source: sources.length, target: targets.length, cases: cases.length,
      titleMatches: cases.reduce((sum, row) => sum + row.targets.filter(target => target.titleMatches).length, 0),
      reactOnly: cases.filter(row => row.relationship === 'react-only').length,
      relationships: Object.fromEntries(['one-to-one', 'one-to-many', 'many-to-one', 'react-only']
        .map(kind => [kind, cases.filter(row => row.relationship === kind).length])),
      errors: uniqueErrors.length,
    },
    status: uniqueErrors.length ? 'fail' : 'pass', errors: uniqueErrors, cases,
  }
}

function main(args) {
  if (args[0] === '--bootstrap-candidates') {
    if (args.length !== 3) throw new Error('Usage: unitParity.mjs --bootstrap-candidates <vue-cases.json> <react-results.json>')
    console.log(JSON.stringify(bootstrapCandidates({ vueList: read(args[1]), reactResults: read(args[2]) }), null, 2))
    return
  }
  if (args.length !== 2 && args.length !== 3) {
    throw new Error('Usage: unitParity.mjs <vue-cases.json> <react-results.json> [crosswalk.json]')
  }
  const result = compareUnitParity({
    vueList: read(args[0]), reactResults: read(args[1]),
    crosswalk: read(args[2] ?? fileURLToPath(new URL('../../frontend-unit-crosswalk.json', import.meta.url))),
  })
  console.log(JSON.stringify(result, null, 2))
  if (result.status !== 'pass') process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.log(JSON.stringify({ status: 'fail', errors: [error.message] }, null, 2))
    process.exitCode = 1
  }
}
