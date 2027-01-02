export function cls(...args: unknown[]): string {
  const out: string[] = []
  const visit = (value: unknown) => {
    if (!value) return
    if (typeof value === 'string') { out.push(value); return }
    if (Array.isArray(value)) { value.forEach(visit); return }
    if (typeof value === 'object') {
      for (const [key, enabled] of Object.entries(value as Record<string, unknown>)) if (enabled) out.push(key)
    }
  }
  args.forEach(visit)
  return out.join(' ')
}

export function sty(...values: unknown[]): any {
  const out: Record<string, unknown> = {}
  const visit = (value: unknown) => {
    if (value == null || value === false) return
    if (typeof value === 'string') {
      for (const part of value.split(';')) {
        const index = part.indexOf(':')
        if (index <= 0) continue
        const key = part.slice(0, index).trim()
        const raw = part.slice(index + 1).trim().replace(/\s*!important\s*$/, '')
        if (!key) continue
        if (key.startsWith('--')) out[key] = raw
        else out[key.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase())] = raw
      }
      return
    }
    if (Array.isArray(value)) { value.forEach(visit); return }
    if (typeof value === 'object') Object.assign(out, value)
  }
  values.forEach(visit)
  return Object.keys(out).length ? out : undefined
}
