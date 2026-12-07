import { describe, expect, it } from 'vitest'
import { matchIntent, quickAnswer, workoutsWord } from '../src/coach/quick.js'
import type { CoachData, Workout } from '../src/coach/tools.js'

const workout = (date: string, exercises: { name: string; kg?: number; reps?: number }[]): Workout => ({
  id: `w-${date}`,
  planName: 'Full body',
  dayLabel: null,
  date: `${date}T10:00:00.000Z`,
  durationSeconds: 3000,
  totalSets: 6,
  totalReps: 48,
  totalVolumeKg: 1000,
  exercises: exercises.map((e) => ({ exerciseId: e.name, exerciseName: e.name, setsCompleted: 3, totalReps: 24, maxWeightKg: e.kg, repsAtMaxWeight: e.reps })),
})

const data = (workouts: Workout[]): CoachData => ({ workouts: async () => workouts })
// Friday, 4 December 2026; the week started on Monday 30 November
const TODAY = '2026-12-04'
const log = [
  workout('2026-11-26', [{ name: 'Жим лежачи', kg: 60, reps: 8 }]),
  workout('2026-11-30', [{ name: 'Присідання', kg: 80, reps: 8 }]),
  workout('2026-12-02', [{ name: 'Присідання', kg: 90, reps: 5 }, { name: 'Планка' }]),
]

describe('matchIntent', () => {
  it.each([
    ['Що я тренував цього тижня?', 'thisWeek'],
    ['Які мої особисті рекорди?', 'records'],
    ['Яке було моє останнє тренування?', 'lastWorkout'],
    ['Скільки тренувань цього місяця?', 'thisMonth'],
    ['Що я робив на цьому тижні?', 'thisWeek'],
    ['Скільки тренувань у цьому місяці?', 'thisMonth'],
    ['Скільки разів я тренувався цього тижня?', 'thisWeek'],
    ['Скільки я займалась цього місяця?', 'thisMonth'],
    ['Коли я востаннє тренувався?', 'lastWorkout'],
    ['Привіт! Мої рекорди?', 'records'],
  ])('%s → %s', (question, intent) => {
    expect(matchIntent(question)?.name).toBe(intent)
  })

  it.each([
    'Що потренувати завтра?',
    'Де в мене прогрес у присіданнях?',
    'Чому я не росту в жимі цього тижня?',
    'Привіт',
    // Asks for judgement, not a list
    'Чи достатньо я тренувався цього тижня?',
    'Оціни мої тренування цього місяця',
    'Як побити рекорд у жимі?',
    // Narrows the question to something the ready answer ignores
    'Коли було моє останнє тренування спини?',
    'Який мій рекорд у присіданнях?',
    'Скільки разів я присідав за місяць?',
    'Покажи останні тренування за тиждень',
    // Records for a period: the ready answer lists all-time records
    'Які мої рекорди цього місяця?',
    'Скільки рекордів цього тижня?',
    // A number narrows the period
    'Рекорди 2025?',
    'Мої рекорди за 3 місяці',
    // The agent answers in the user's language; ready answers are Ukrainian only
    'What did I do this week?',
    'Show my personal records',
  ])('leaves "%s" to the agent', (question) => {
    expect(matchIntent(question)).toBeUndefined()
  })
})

describe('quickAnswer', () => {
  it("lists this week's workouts from Monday on, with the tool and range it used", async () => {
    const res = await quickAnswer('Що я тренував цього тижня?', data(log), TODAY)
    expect(res).toMatchObject({ source: 'quick', steps: 0, toolCalls: [{ name: 'getWorkouts', input: { from: '2026-11-30', to: TODAY }, ok: true }] })
    expect(res!.answer).toMatch(/^Цього тижня 2 тренування, тоннаж 2000 кг:/)
    expect(res!.answer).toContain('Присідання (3 підх., до 90 кг)')
    expect(res!.answer).toContain('Планка (3 підх.)')
    expect(res!.answer).not.toContain('Жим лежачи')
  })

  it('says plainly when the week is empty', async () => {
    const res = await quickAnswer('Що я тренував цього тижня?', data(log.slice(0, 1)), TODAY)
    expect(res!.answer).toMatch(/тренувань у журналі ще немає/)
  })

  it('lists personal records, newest first', async () => {
    const res = await quickAnswer('Мої рекорди', data(log), TODAY)
    expect(res!.answer.split('\n').slice(1)).toEqual(['- Присідання: 90 кг × 5 (2 грудня)', '- Жим лежачи: 60 кг × 8 (26 листопада)'])
  })

  it('describes the last workout', async () => {
    const res = await quickAnswer('Останнє тренування?', data(log), TODAY)
    expect(res!.answer).toMatch(/^Останнє тренування:\n- середа, 2 грудня · Full body · 50 хв:/)
  })

  it('counts this month', async () => {
    const res = await quickAnswer('Скільки я тренувався цього місяця?', data(log), TODAY)
    expect(res!.answer).toBe('Цього місяця 1 тренування: 50 хв у залі, тоннаж 1000 кг.')
  })

  it('names an empty month in the locative case', async () => {
    const res = await quickAnswer('Скільки я тренувався цього місяця?', data(log.slice(0, 2)), TODAY)
    expect(res!.answer).toBe('У грудні тренувань у журналі ще немає.')
  })

  it('returns nothing for a question that needs the agent', async () => {
    expect(await quickAnswer('Що потренувати завтра?', data(log), TODAY)).toBeUndefined()
  })

  it('declines the word for workouts', () => {
    expect([1, 2, 5, 11, 21, 22, 25].map((n) => `${n} ${workoutsWord(n)}`)).toEqual([
      '1 тренування',
      '2 тренування',
      '5 тренувань',
      '11 тренувань',
      '21 тренування',
      '22 тренування',
      '25 тренувань',
    ])
  })
})
