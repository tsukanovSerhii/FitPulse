import { SYNC_LIMITS } from '@fitpulse/contracts'

const MAX_DEPTH = 64

export const storableText = (s: string) => s.isWellFormed() && !s.includes('\u0000')

/**
 * Can this record go into the jsonb column? Postgres rejects the whole value for a NUL character,
 * half of a surrogate pair or deep nesting, and one such record would fail every batch of the
 * device. Strings are checked themselves, keys included, so text that only spells an escape is fine.
 *
 * A loop, not recursion, so deep input cannot overflow the stack. It counts a lower bound of the
 * JSON length as it goes and stops at the limit: a request may carry megabytes in one record, and
 * walking all of it first costs hundreds of MB. JSON.stringify then measures what is left exactly.
 */
export function checkRecord(data: unknown): 'ok' | 'invalid' | 'too_large' {
  let size = 0
  // Only containers wait on the stack; strings and numbers are counted where they are found
  const stack: { value: object; depth: number }[] = []

  // Each value is at least one character plus a comma or bracket, so the count never overshoots
  const visit = (value: unknown, depth: number): boolean => {
    size += 1
    if (typeof value === 'string') {
      size += value.length + 1
      return storableText(value)
    }
    if (value !== null && typeof value === 'object') {
      if (depth >= MAX_DEPTH) return false
      stack.push({ value, depth })
    }
    return true
  }

  if (!visit(data, 0)) return 'invalid'
  while (stack.length > 0) {
    if (size > SYNC_LIMITS.recordBytes) return 'too_large'
    const { value, depth } = stack.pop()!
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        if (!visit(value[i], depth + 1)) return 'invalid'
        if (size > SYNC_LIMITS.recordBytes) return 'too_large'
      }
    } else {
      for (const k in value) {
        if (!Object.hasOwn(value, k)) continue
        if (!storableText(k)) return 'invalid'
        size += k.length + 3
        if (!visit((value as Record<string, unknown>)[k], depth + 1)) return 'invalid'
        if (size > SYNC_LIMITS.recordBytes) return 'too_large'
      }
    }
  }
  return JSON.stringify(data ?? null).length > SYNC_LIMITS.recordBytes ? 'too_large' : 'ok'
}
