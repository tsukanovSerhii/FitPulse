import { describe, expect, it } from 'vitest'
import { askCoach, COACH_MAX_STEPS, type CreateMessage } from '../src/coach/agent.js'
import { COACH_MAX_LOADED, coachData, personalRecords, runTool, toolDefinitions, type CoachData, type Workout } from '../src/coach/tools.js'

const workout = (date: string, exercises: Partial<Workout['exercises'][number]>[]): Workout => ({
  id: `w-${date}`,
  planName: 'Full body',
  dayLabel: null,
  date: `${date}T10:00:00.000Z`,
  durationSeconds: 3600,
  totalSets: 9,
  totalReps: 60,
  totalVolumeKg: 3000,
  exercises: exercises.map((e) => ({ exerciseId: 'x', exerciseName: 'X', setsCompleted: 3, totalReps: 24, ...e })),
})

const squat = { exerciseId: 'ex-squat', exerciseName: 'Присідання зі штангою' }
const bench = { exerciseId: 'ex-bench', exerciseName: 'Жим лежачи' }
const frontSquat = { exerciseId: 'ex-front-squat', exerciseName: 'Фронтальні присідання' }

const history: Workout[] = [
  workout('2026-11-20', [{ ...squat, maxWeightKg: 80, repsAtMaxWeight: 8, sets: [{ reps: 8, weight: 80 }] }]),
  workout('2026-11-27', [{ ...squat, maxWeightKg: 90, repsAtMaxWeight: 5 }, { ...bench, maxWeightKg: 60, repsAtMaxWeight: 8 }]),
  workout('2026-12-02', [{ ...squat, maxWeightKg: 90, repsAtMaxWeight: 6 }, { ...frontSquat, maxWeightKg: 50 }]),
]

const data = (workouts = history): CoachData & { loads: number } => {
  const d = { loads: 0, workouts: async () => (d.loads++, workouts) }
  return d
}

describe('coach tools', () => {
  it('describes three tools with object schemas and no $schema key', () => {
    expect(toolDefinitions.map((t) => t.name)).toEqual(['getWorkouts', 'getExerciseHistory', 'getPersonalRecords'])
    for (const t of toolDefinitions) {
      expect(t.input_schema.type).toBe('object')
      expect(t.input_schema).not.toHaveProperty('$schema')
    }
    expect(toolDefinitions[0]!.input_schema).toMatchObject({ required: ['from', 'to'] })
  })

  it('getWorkouts returns the workouts in the range, ends inclusive', async () => {
    const r = await runTool('getWorkouts', { from: '2026-11-27', to: '2026-12-02' }, data())
    expect(r.ok).toBe(true)
    const result = (r as { result: { count: number; workouts: { date: string }[] } }).result
    expect(result.count).toBe(2)
    expect(result.workouts.map((w) => w.date.slice(0, 10))).toEqual(['2026-11-27', '2026-12-02'])
  })

  it('rejects bad input instead of running', async () => {
    expect(await runTool('getWorkouts', { from: 'yesterday', to: '2026-12-02' }, data())).toMatchObject({ ok: false })
    expect(await runTool('getWorkouts', { from: '2026-12-02', to: '2026-11-01' }, data())).toMatchObject({ ok: false })
    expect(await runTool('deleteWorkout', { id: 'w-1' }, data())).toEqual({ ok: false, error: 'Unknown tool deleteWorkout' })
  })

  it('getExerciseHistory finds an exercise by id or by a unique name', async () => {
    const byId = await runTool('getExerciseHistory', { exerciseId: 'ex-squat' }, data())
    expect(byId).toMatchObject({ ok: true, result: { found: true, count: 3 } })
    const byName = await runTool('getExerciseHistory', { exerciseId: 'жим' }, data())
    expect(byName).toMatchObject({ ok: true, result: { found: true, exerciseId: 'ex-bench' } })
  })

  it('getExerciseHistory lists the candidates when a name is ambiguous, and says when nothing matches', async () => {
    const ambiguous = await runTool('getExerciseHistory', { exerciseId: 'присідання' }, data())
    expect(ambiguous).toMatchObject({ ok: true, result: { found: false, matches: [{ exerciseId: 'ex-squat' }, { exerciseId: 'ex-front-squat' }] } })
    expect(await runTool('getExerciseHistory', { exerciseId: 'тяга' }, data())).toMatchObject({ ok: true, result: { found: false } })
  })

  it('personal records follow the app: heaviest weight, then most reps at it', () => {
    const prs = personalRecords(history)
    expect(prs.find((p) => p.exerciseId === 'ex-squat')).toMatchObject({ maxWeightKg: 90, reps: 6, achievedAt: '2026-12-02T10:00:00.000Z' })
    // No repsAtMaxWeight: average reps per set
    expect(prs.find((p) => p.exerciseId === 'ex-front-squat')).toMatchObject({ maxWeightKg: 50, reps: 8 })
  })
})

type Script = Parameters<CreateMessage>[0]
const reply = (stop_reason: string, content: unknown[]) => ({ stop_reason, content }) as unknown as Awaited<ReturnType<CreateMessage>>
const text = (t: string) => ({ type: 'text', text: t })
const use = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input })

/** A fake model that answers each call from a script and records what it was sent. */
function scripted(...replies: ((params: Script) => Awaited<ReturnType<CreateMessage>>)[]) {
  const calls: Script[] = []
  const createMessage: CreateMessage = async (params) => {
    calls.push(structuredClone(params))
    const next = replies[calls.length - 1]
    if (!next) throw new Error('script ran out')
    return next(params)
  }
  return { createMessage, calls }
}

const ask = (createMessage: CreateMessage, d = data()) =>
  askCoach({ createMessage, model: 'test-model', data: d, turns: [{ role: 'user', content: 'Що я тренував цього тижня?' }], today: '2026-12-04' })

describe('coach data', () => {
  it("reads only the user's live workouts, once per request, and skips broken records", async () => {
    const queries: unknown[] = []
    const prisma = {
      syncRecord: {
        findMany: async (args: unknown) => {
          queries.push(args)
          return [{ data: history[1] }, { data: { broken: true } }, { data: history[0] }]
        },
      },
    } as unknown as Parameters<typeof coachData>[0]
    const d = coachData(prisma, 'user-1')
    const [a, b] = await Promise.all([d.workouts(), d.workouts()])

    // Bounded: the most recently synced workouts, so a huge log cannot exhaust the server's memory
    expect(queries).toEqual([{ where: { userId: 'user-1', kind: 'workout', deletedAt: null }, select: { data: true }, orderBy: { updatedAt: 'desc' }, take: COACH_MAX_LOADED }])
    expect(a).toBe(b)
    expect(a.map((w) => w.id)).toEqual(['w-2026-11-20', 'w-2026-11-27'])
  })
})

describe('coach agent loop', () => {
  it('runs the tool the model picks and answers from its result', async () => {
    const d = data()
    const { createMessage, calls } = scripted(
      () => reply('tool_use', [use('t1', 'getWorkouts', { from: '2026-11-30', to: '2026-12-04' })]),
      () => reply('end_turn', [text('У середу ви робили присідання 90 кг.')]),
    )
    const res = await ask(createMessage, d)

    expect(res).toEqual({ answer: 'У середу ви робили присідання 90 кг.', steps: 2, toolCalls: [{ name: 'getWorkouts', input: { from: '2026-11-30', to: '2026-12-04' }, ok: true }], source: 'ai' })
    // The date goes with the question
    expect(JSON.stringify(calls[0]!.messages[0])).toContain('Сьогодні 2026-12-04, п\'ятниця.')
    // The tool result goes back to the model as a tool_result for that call
    const results = calls[1]!.messages.at(-1)!.content as { type: string; tool_use_id: string; content: string }[]
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ type: 'tool_result', tool_use_id: 't1' })
    expect(JSON.parse(results[0]!.content)).toMatchObject({ count: 1 })
  })

  it('answers parallel calls in one message', async () => {
    const d = data()
    const { createMessage, calls } = scripted(
      () => reply('tool_use', [use('a', 'getPersonalRecords', {}), use('b', 'getExerciseHistory', { exerciseId: 'ex-squat' })]),
      () => reply('end_turn', [text('Готово')]),
    )
    await ask(createMessage, d)
    const results = calls[1]!.messages.at(-1)!.content as { tool_use_id: string }[]
    expect(results.map((r) => r.tool_use_id)).toEqual(['a', 'b'])
  })

  it('sends invalid input back as an error result so the model can correct it', async () => {
    const { createMessage, calls } = scripted(
      () => reply('tool_use', [use('t1', 'getWorkouts', { from: 'last week' })]),
      () => reply('end_turn', [text('Ок')]),
    )
    const res = await ask(createMessage)
    expect(res.toolCalls).toEqual([{ name: 'getWorkouts', input: { from: 'last week' }, ok: false }])
    expect((calls[1]!.messages.at(-1)!.content as { is_error?: boolean }[])[0]).toMatchObject({ is_error: true })
  })

  it(`stops after ${COACH_MAX_STEPS} model calls, the last one without tools`, async () => {
    const loop = () => reply('tool_use', [text('Ще перевірю'), use(`t${Math.random()}`, 'getPersonalRecords', {})])
    const { createMessage, calls } = scripted(loop, loop, loop, loop, () => reply('end_turn', [text('Ось що я знайшов.')]))
    const res = await ask(createMessage)

    expect(calls).toHaveLength(COACH_MAX_STEPS)
    expect(calls.slice(0, -1).every((c) => c.tool_choice?.type === 'auto')).toBe(true)
    expect(calls.at(-1)!.tool_choice).toEqual({ type: 'none' })
    expect(res).toMatchObject({ answer: 'Ось що я знайшов.', steps: COACH_MAX_STEPS })
    expect(res.toolCalls).toHaveLength(COACH_MAX_STEPS - 1)
  })

  it('answers plainly on a refusal', async () => {
    const { createMessage } = scripted(() => reply('refusal', []))
    expect((await ask(createMessage)).answer).toMatch(/не можу відповісти/)
  })
})
