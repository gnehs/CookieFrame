import { join } from 'node:path'

/**
 * Minimal OpenAPI 3.0 schema checker for ImmichFrame's swagger.json. Stricter than JSON Schema on
 * purpose (§15 "no extra or missing fields"): unknown properties fail, nullable properties must be
 * present, required properties must be present. The literal `additionalProperties` property that
 * NSwag emits for [JsonExtensionData] is ignored.
 */
type Schema = Record<string, any>

export const swagger = (await Bun.file(join(import.meta.dir, '../../test-fixtures/immichframe-swagger.json')).json()) as Schema

export function responseSchema(path: string, method: string, status = '200', contentType = 'application/json'): Schema {
  const s = swagger.paths[path]?.[method]?.responses?.[status]?.content?.[contentType]?.schema
  if (!s) throw new Error(`no swagger schema for ${method.toUpperCase()} ${path} ${status} ${contentType}`)
  return s
}

function resolve(s: Schema): Schema {
  if (!s.$ref) return s
  return swagger.components.schemas[s.$ref.split('/').pop()]
}

export function validate(value: unknown, schema: Schema, at = '$'): string[] {
  const s = resolve(schema)
  if (value === null) return s.nullable ? [] : [`${at}: null but schema is not nullable`]
  if (value === undefined) return [`${at}: missing`]
  const errors: string[] = []
  if (s.enum) {
    if (!s.enum.includes(value)) errors.push(`${at}: '${String(value)}' not in enum ${JSON.stringify(s.enum)}`)
    return errors
  }
  switch (s.type) {
    case 'string':
      if (typeof value !== 'string') return [`${at}: expected string, got ${typeof value}`]
      if (s.format === 'date-time' && Number.isNaN(Date.parse(value))) errors.push(`${at}: invalid date-time '${value}'`)
      if (s.format === 'date-span' && !/^-?(\d+\.)?\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(value)) errors.push(`${at}: invalid TimeSpan '${value}'`)
      if (s.pattern && !new RegExp(s.pattern, 'u').test(value)) errors.push(`${at}: '${value}' does not match ${s.pattern}`)
      return errors
    case 'integer':
      if (!Number.isInteger(value)) return [`${at}: expected integer, got ${JSON.stringify(value)}`]
      break
    case 'number':
      if (typeof value !== 'number') return [`${at}: expected number, got ${typeof value}`]
      break
    case 'boolean':
      return typeof value === 'boolean' ? [] : [`${at}: expected boolean, got ${typeof value}`]
    case 'array':
      if (!Array.isArray(value)) return [`${at}: expected array`]
      if (s.minItems && value.length < s.minItems) errors.push(`${at}: fewer than ${s.minItems} items`)
      value.forEach((v, i) => errors.push(...validate(v, s.items, `${at}[${i}]`)))
      return errors
  }
  if (typeof value === 'number') {
    if (s.minimum !== undefined && value < s.minimum) errors.push(`${at}: ${value} < ${s.minimum}`)
    if (s.maximum !== undefined && value > s.maximum) errors.push(`${at}: ${value} > ${s.maximum}`)
    return errors
  }
  if (s.properties || s.type === 'object') {
    if (typeof value !== 'object' || Array.isArray(value)) return [`${at}: expected object`]
    const props: Record<string, Schema> = { ...s.properties }
    delete props.additionalProperties
    const obj = value as Record<string, unknown>
    for (const k of Object.keys(obj)) {
      if (!(k in props) && s.additionalProperties === false) errors.push(`${at}.${k}: extra field not in swagger`)
    }
    for (const [k, ps] of Object.entries(props)) {
      const required = (s.required ?? []).includes(k)
      const nullable = !!resolve(ps).nullable || !!ps.nullable
      if (!(k in obj)) {
        // Closed DTOs serialise every nullable property; open ones (ProblemDetails) omit nulls.
        if (required || (nullable && s.additionalProperties === false)) errors.push(`${at}.${k}: missing field`)
        continue
      }
      errors.push(...validate(obj[k], ps, `${at}.${k}`))
    }
  }
  return errors
}
