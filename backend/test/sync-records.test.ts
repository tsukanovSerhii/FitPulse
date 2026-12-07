import { SYNC_LIMITS } from '@fitpulse/contracts'
import { describe, expect, it } from 'vitest'
import { checkRecord } from '../src/sync/records.js'

describe('checkRecord', () => {
  it('accepts ordinary data and rejects what Postgres cannot store', () => {
    expect(checkRecord({ name: 'Push', days: [1, 'a', null, true, { k: [] }] })).toBe('ok')
    expect(checkRecord(null)).toBe('ok')
    expect(checkRecord({ note: 'x\u0000' })).toBe('invalid')
    expect(checkRecord({ ['\ud800']: 1 })).toBe('invalid')
    expect(checkRecord(['ok', '\udc00'])).toBe('invalid')
    // Only a real NUL counts, not text that spells the escape
    expect(checkRecord({ note: '\\u0000' })).toBe('ok')
  })

  it('refuses deep nesting without recursion', () => {
    let deep: unknown = 1
    for (let i = 0; i < 100_000; i++) deep = { a: deep }
    expect(checkRecord(deep)).toBe('invalid')
  })

  it('finds a record too large without reading all of it', () => {
    // A request may carry megabytes in one record; reading it all first costs hundreds of MB
    const flat: number[] = Array.from({ length: 1_000_000 }, () => 0)
    Object.defineProperty(flat, flat.length - 1, {
      get() {
        throw new Error('read past the size limit')
      },
    })
    expect(checkRecord(flat)).toBe('too_large')
    expect(checkRecord({ note: 'x'.repeat(SYNC_LIMITS.recordBytes) })).toBe('too_large')
  })

  it('never calls too large what fits exactly', () => {
    const fits = { note: 'x'.repeat(SYNC_LIMITS.recordBytes - '{"note":""}'.length) }
    expect(JSON.stringify(fits).length).toBe(SYNC_LIMITS.recordBytes)
    expect(checkRecord(fits)).toBe('ok')
    const many = Array.from({ length: 10_000 }, () => [0, {}, ''])
    expect(checkRecord(many)).toBe(JSON.stringify(many).length > SYNC_LIMITS.recordBytes ? 'too_large' : 'ok')
  })
})
