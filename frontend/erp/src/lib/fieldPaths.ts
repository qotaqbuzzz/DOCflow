const ARRAY_FILTER = /^(.+)\[(\w+)=([^\]]+)\](?:\.(.+))?$/

export function getFieldValue(fields: Record<string, unknown>, path: string): unknown {
  const m = path.match(ARRAY_FILTER)
  if (m) {
    const [, baseKey, attr, attrVal, rest] = m
    const items = fields[baseKey]
    if (!Array.isArray(items)) return undefined
    const item = items.find(
      (i) =>
        typeof i === 'object' &&
        i !== null &&
        String((i as Record<string, unknown>)[attr]).toLowerCase() === attrVal.toLowerCase(),
    )
    if (!item || typeof item !== 'object') return undefined
    if (rest) return getFieldValue(item as Record<string, unknown>, rest)
    return (item as Record<string, unknown>)[attr]
  }

  const parts = path.split('.')
  let current: unknown = fields
  for (const part of parts) {
    if (typeof current !== 'object' || current === null) return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return current
}

export function setFieldValue(
  fields: Record<string, unknown>,
  path: string,
  value: unknown,
): Record<string, unknown> {
  const next = structuredClone(fields)
  const m = path.match(ARRAY_FILTER)
  if (m) {
    const [, baseKey, attr, attrVal, rest] = m
    let items = next[baseKey]
    if (!Array.isArray(items)) items = []
    const list = [...(items as Record<string, unknown>[])]
    let idx = list.findIndex(
      (i) => String(i[attr] ?? '').toLowerCase() === attrVal.toLowerCase(),
    )
    if (idx < 0) {
      list.push({ [attr]: attrVal })
      idx = list.length - 1
    }
    const item = { ...list[idx] }
    if (rest) {
      if (rest.includes('.')) {
        const [head, ...tail] = rest.split('.')
        const child = (item[head] ?? {}) as Record<string, unknown>
        item[head] = setFieldValue(child, tail.join('.'), value)
      } else {
        item[rest] = value
      }
    }
    list[idx] = item
    next[baseKey] = list
    return next
  }

  const parts = path.split('.')
  let current: Record<string, unknown> = next
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]
    const child = current[part]
    if (typeof child !== 'object' || child === null || Array.isArray(child)) {
      current[part] = {}
    }
    current = current[part] as Record<string, unknown>
  }
  current[parts[parts.length - 1]] = value
  return next
}

export function fieldDisplayValue(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}
