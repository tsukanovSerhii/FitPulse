import type { CoachResponse } from '@fitpulse/contracts'
import { personalRecords, type CoachData, type Workout } from './tools.js'

/**
 * Common questions answered straight from the log, without the model: instant, free, and available
 * when no API key is set. Anything that needs judgement ("what should I train tomorrow") goes to the agent.
 */

const dayFormat = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const weekdayFormat = new Intl.DateTimeFormat('uk-UA', { weekday: 'long', timeZone: 'UTC' })
const monthFormat = new Intl.DateTimeFormat('uk-UA', { month: 'long', timeZone: 'UTC' })

const dayOf = (iso: string) => iso.slice(0, 10)
const asDate = (day: string) => new Date(`${day}T00:00:00Z`)
const addDays = (day: string, n: number) => new Date(asDate(day).getTime() + n * 86_400_000).toISOString().slice(0, 10)
const formatDay = (iso: string) => `${weekdayFormat.format(asDate(dayOf(iso)))}, ${dayFormat.format(asDate(dayOf(iso)))}`
const kg = (n: number) => `${Math.round(n * 10) / 10} кг`

/** 1 тренування, 2 тренування, 5 тренувань */
export function workoutsWord(n: number) {
  const mod10 = n % 10
  const mod100 = n % 100
  return mod10 >= 1 && mod10 <= 4 && !(mod100 >= 11 && mod100 <= 14) ? 'тренування' : 'тренувань'
}

const describeWorkout = (w: Workout) => {
  const head = [formatDay(w.date), w.planName || null, w.durationSeconds > 0 ? `${Math.round(w.durationSeconds / 60)} хв` : null].filter(Boolean).join(' · ')
  const exercises = w.exercises.map((e) => (e.maxWeightKg ? `${e.exerciseName} (${e.setsCompleted} підх., до ${kg(e.maxWeightKg)})` : `${e.exerciseName} (${e.setsCompleted} підх.)`))
  return exercises.length > 0 ? `- ${head}: ${exercises.join(', ')}` : `- ${head}`
}

interface Intent {
  name: string
  /** The tool whose data the answer uses, shown in the chat like the agent's calls */
  tool: 'getWorkouts' | 'getPersonalRecords'
  match: RegExp
  answer: (workouts: Workout[], today: string) => { text: string; input: Record<string, string> }
}

const thisWeek: Intent = {
  name: 'thisWeek',
  tool: 'getWorkouts',
  match: /(цього|цей|за)\s+тиждень|цього\s+тижня|this\s+week/,
  answer: (workouts, today) => {
    // Weeks start on Monday
    const from = addDays(today, -((asDate(today).getUTCDay() + 6) % 7))
    const week = workouts.filter((w) => dayOf(w.date) >= from && dayOf(w.date) <= today)
    if (week.length === 0) return { text: `Цього тижня (з ${dayFormat.format(asDate(from))}) тренувань у журналі ще немає.`, input: { from, to: today } }
    const volume = week.reduce((sum, w) => sum + w.totalVolumeKg, 0)
    return {
      text: [`Цього тижня ${week.length} ${workoutsWord(week.length)}${volume > 0 ? `, тоннаж ${kg(volume)}` : ''}:`, ...week.map(describeWorkout)].join('\n'),
      input: { from, to: today },
    }
  },
}

const records: Intent = {
  name: 'records',
  tool: 'getPersonalRecords',
  match: /рекорд|personal\s+record|\bpr\b/,
  answer: (workouts) => {
    const prs = personalRecords(workouts)
    if (prs.length === 0) return { text: 'Особистих рекордів поки немає: у журналі ще немає вправ із вагою.', input: {} }
    const shown = prs.slice(0, 10)
    const lines = shown.map((p) => `- ${p.name}: ${kg(p.maxWeightKg)} × ${p.reps} (${dayFormat.format(asDate(dayOf(p.achievedAt)))})`)
    if (prs.length > shown.length) lines.push(`…і ще ${prs.length - shown.length}`)
    return { text: ['Ваші особисті рекорди, найновіші першими:', ...lines].join('\n'), input: {} }
  },
}

const lastWorkout: Intent = {
  name: 'lastWorkout',
  tool: 'getWorkouts',
  match: /останн\S*\s+тренуван|last\s+workout/,
  answer: (workouts, today) => {
    const past = workouts.filter((w) => dayOf(w.date) <= today)
    const last = past.at(-1)
    const input = { from: past[0] ? dayOf(past[0].date) : today, to: today }
    if (!last) return { text: 'У журналі ще немає жодного тренування.', input }
    return { text: `Останнє тренування:\n${describeWorkout(last)}`, input }
  },
}

const thisMonth: Intent = {
  name: 'thisMonth',
  tool: 'getWorkouts',
  match: /(цього|цей|за)\s+місяц|this\s+month/,
  answer: (workouts, today) => {
    const from = `${today.slice(0, 7)}-01`
    const month = workouts.filter((w) => dayOf(w.date) >= from && dayOf(w.date) <= today)
    const name = monthFormat.format(asDate(today))
    if (month.length === 0) return { text: `У ${name} тренувань у журналі ще немає.`, input: { from, to: today } }
    const volume = month.reduce((sum, w) => sum + w.totalVolumeKg, 0)
    const minutes = Math.round(month.reduce((sum, w) => sum + w.durationSeconds, 0) / 60)
    return {
      text: `Цього місяця ${month.length} ${workoutsWord(month.length)}: ${minutes} хв у залі${volume > 0 ? `, тоннаж ${kg(volume)}` : ''}.`,
      input: { from, to: today },
    }
  },
}

// Order matters: "рекорд цього тижня" is about records, "останнє тренування" is not about the week
const INTENTS = [records, lastWorkout, thisWeek, thisMonth]

/** Words that mean the question asks for judgement, not a lookup. */
const NEEDS_JUDGEMENT = /чому|порад|що\s+(мені\s+)?(потренувати|робити|тренувати\s+(завтра|далі|наступн))|як\s+(покращ|збільш|прогрес)|прогрес|should|why|advice/

export function matchIntent(question: string): Intent | undefined {
  const q = question.toLowerCase().replaceAll('’', "'")
  if (NEEDS_JUDGEMENT.test(q)) return undefined
  return INTENTS.find((intent) => intent.match.test(q))
}

/** A ready answer for a common question, or undefined when the agent should answer. */
export async function quickAnswer(question: string, data: CoachData, today: string): Promise<CoachResponse | undefined> {
  const intent = matchIntent(question)
  if (!intent) return undefined
  const { text, input } = intent.answer(await data.workouts(), today)
  return { answer: text, steps: 0, toolCalls: [{ name: intent.tool, input, ok: true }], source: 'quick' }
}
