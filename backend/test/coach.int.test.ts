import { afterEach, describe, expect, it } from 'vitest'
import type { CreateMessage } from '../src/coach/agent.js'
import { bearer, buildTestApp, register, type TestApp } from './helpers.js'

let t: TestApp
afterEach(() => t.close())

const workout = (id: string, date: string, exerciseName: string) => ({
  id,
  planName: 'Full body',
  date,
  durationSeconds: 3000,
  totalSets: 3,
  totalReps: 24,
  totalVolumeKg: 1920,
  caloriesBurned: 200,
  exercises: [{ exerciseId: `ex-${id}`, exerciseName, setsCompleted: 3, totalReps: 24, maxWeightKg: 80, repsAtMaxWeight: 8 }],
})

/** A model that asks for this week's workouts, then echoes what the tool returned. */
const echoModel: CreateMessage = async (params) => {
  const last = params.messages.at(-1)!
  const result = Array.isArray(last.content) ? last.content.find((b) => b.type === 'tool_result') : undefined
  if (!result) {
    return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'getWorkouts', input: { from: '2026-11-30', to: '2026-12-06' } }] } as never
  }
  return { stop_reason: 'end_turn', content: [{ type: 'text', text: String((result as { content: unknown }).content) }] } as never
}

const ask = (token: string, question = 'Розкажи, як пройшли мої тренування') =>
  t.app.inject({ method: 'POST', url: '/api/coach', headers: bearer(token), payload: { messages: [{ role: 'user', content: question }], today: '2026-12-04' } })

describe('POST /api/coach', () => {
  it("answers from the user's own synced workouts, never another account's", async () => {
    t = await buildTestApp({}, echoModel)
    const ira = (await register(t)).json().accessToken
    const max = (await register(t, { email: 'max@mail.com', name: 'Max' })).json().accessToken
    const sync = (token: string, changes: unknown[]) => t.app.inject({ method: 'POST', url: '/api/sync', headers: bearer(token), payload: { cursor: '0', changes } })
    await sync(ira, [{ kind: 'workout', id: 'w1', data: workout('w1', '2026-12-02T10:00:00.000Z', 'Присідання'), updatedAt: '2026-12-02T11:00:00.000Z' }])
    await sync(max, [{ kind: 'workout', id: 'w2', data: workout('w2', '2026-12-03T10:00:00.000Z', 'Станова тяга'), updatedAt: '2026-12-03T11:00:00.000Z' }])

    const res = await ask(ira)
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body).toMatchObject({ steps: 2, toolCalls: [{ name: 'getWorkouts', ok: true }] })
    expect(JSON.parse(body.answer)).toMatchObject({ count: 1, workouts: [{ exercises: [{ name: 'Присідання' }] }] })
    expect(body.answer).not.toContain('Станова')
  })

  it('answers a common question from the log without the model, even with no key', async () => {
    t = await buildTestApp({ ANTHROPIC_API_KEY: '' })
    const token = (await register(t)).json().accessToken
    await t.app.inject({ method: 'POST', url: '/api/sync', headers: bearer(token), payload: { cursor: '0', changes: [{ kind: 'workout', id: 'w1', data: workout('w1', '2026-12-02T10:00:00.000Z', 'Присідання'), updatedAt: '2026-12-02T11:00:00.000Z' }] } })
    const res = await ask(token, 'Що я тренував цього тижня?')
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ source: 'quick', steps: 0, toolCalls: [{ name: 'getWorkouts', input: { from: '2026-11-30', to: '2026-12-04' } }] })
    expect(res.json().answer).toContain('Присідання')
  })

  it('answers 503 when no model is configured', async () => {
    t = await buildTestApp({ ANTHROPIC_API_KEY: '' })
    const token = (await register(t)).json().accessToken
    const res = await ask(token)
    expect(res.statusCode).toBe(503)
    expect(res.json().error.code).toBe('SERVICE_UNAVAILABLE')
  })

  it('caps model questions per user per day; ready answers stay free', async () => {
    t = await buildTestApp({ COACH_DAILY_LIMIT: '2' }, echoModel)
    const token = (await register(t)).json().accessToken
    expect((await ask(token)).statusCode).toBe(200)
    expect((await ask(token)).statusCode).toBe(200)
    expect((await ask(token, 'Що я тренував цього тижня?')).statusCode).toBe(200)
    const over = await ask(token)
    expect(over.statusCode).toBe(429)
    expect(over.json().error.code).toBe('RATE_LIMITED')
  })

  it('caps model questions for everyone together', async () => {
    t = await buildTestApp({ COACH_GLOBAL_DAILY_LIMIT: '1' }, echoModel)
    const ira = (await register(t)).json().accessToken
    const max = (await register(t, { email: 'max@mail.com', name: 'Max' })).json().accessToken
    expect((await ask(ira)).statusCode).toBe(200)
    // Max went over nothing: the coach is unavailable for now, not "too many attempts"
    const res = await ask(max)
    expect(res.statusCode).toBe(503)
    expect(res.json().error.code).toBe('SERVICE_UNAVAILABLE')
  })

  it('refuses a conversation that does not end with a question', async () => {
    t = await buildTestApp({}, echoModel)
    const token = (await register(t)).json().accessToken
    const res = await t.app.inject({ method: 'POST', url: '/api/coach', headers: bearer(token), payload: { messages: [{ role: 'assistant', content: 'Привіт' }] } })
    expect(res.statusCode).toBe(400)
  })
})
