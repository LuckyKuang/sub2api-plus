// Compare expanded Vitest cases, not the number of it() declarations.
// Matching titles locate candidates for review. They never prove equal assertions.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const [vueList, reactResults] = process.argv.slice(2)
const read = file => JSON.parse(readFileSync(file, 'utf8'))
const manifest = read(new URL('../../frontend-migration.json', import.meta.url))
const mapping = new Map(manifest.entries.map(entry => [entry.vue, entry.react]))
const vue = read(vueList)
const react = read(reactResults)
function relative(file, root) {
  const path = file.replaceAll('\\', '/')
  const index = path.lastIndexOf(root + '/src/')
  if (index === -1) throw new Error('Unexpected Vitest root: ' + root)
  return path.slice(index)
}
const key = (file, title) => file + '\n' + title
const available = new Map()
for (const suite of react.testResults) {
  const file = relative(suite.name, 'frontend-react')
  for (const result of suite.assertionResults) {
    const title = [...result.ancestorTitles, result.title].filter(Boolean).join(' > ')
    const id = key(file, title)
    if (!available.has(id)) available.set(id, [])
    available.get(id).push(result.status)
  }
}
const idOf = text => createHash('sha256').update(text).digest('hex').slice(0, 20)
const occurrences = new Map()
const cases = vue.map(({ file, name }) => {
  const source = relative(file, 'frontend')
  const target = mapping.get(source)
  const id = key(source, name)
  const occurrence = (occurrences.get(id) ?? 0) + 1
  occurrences.set(id, occurrence)
  const result = available.get(key(target, name))?.shift()
  return { source, caseId: idOf(id + '#' + occurrence), target: result ? target : null, result: result ?? 'unmapped' }
})
const extras = []
for (const [id, results] of available) {
  results.forEach((result, i) => extras.push({ target: id.split('\n')[0], caseId: idOf(id + '#' + (i + 1)), result }))
}
const summary = {
  source: cases.length, passedByTitle: cases.filter(row => row.result === 'passed').length,
  unmapped: cases.filter(row => row.result === 'unmapped').length, targetOnly: extras.length,
}
console.log(JSON.stringify({ summary, cases, extras }, null, 2))
if (!vue.length || !react.success || cases.some(row => row.result !== 'passed') || extras.length) process.exitCode = 1
