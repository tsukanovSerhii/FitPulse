import { describe, expect, it } from 'vitest'
import { beginLoading, getLoadingSnapshot, trackLoading } from './loadingProgress'

describe('loading progress', () => {
  it('counts settled tasks and starts over once all of them are done', () => {
    const first = beginLoading()
    const second = beginLoading()
    expect(getLoadingSnapshot()).toEqual({ total: 2, done: 0 })
    first()
    first()
    expect(getLoadingSnapshot()).toEqual({ total: 2, done: 1 })
    second()
    expect(getLoadingSnapshot()).toEqual({ total: 0, done: 0 })
  })

  it('tracks a promise until it settles, rejected ones too', async () => {
    const failing = Promise.reject(new Error('offline'))
    expect(trackLoading(failing)).toBe(failing)
    expect(getLoadingSnapshot().total).toBe(1)
    await failing.catch(() => {})
    await Promise.resolve()
    expect(getLoadingSnapshot()).toEqual({ total: 0, done: 0 })
  })
})
