import { z } from 'zod'
import type { PrismaClient } from '../deps.js'

/**
 * A logged workout as the app syncs it (`sync_records`, kind `workout`): the client's
 * `WorkoutHistoryLog`. Parsed leniently, so a record from an older app version still counts.
 */
const loggedSetSchema = z.object({ reps: z.number(), weight: z.number().optional() })
const workoutSchema = z.object({
  id: z.string(),
  planName: z.string().default(''),
  dayLabel: z.string().nullish(),
  date: z.string(),
  durationSeconds: z.number().default(0),
  totalSets: z.number().default(0),
  totalReps: z.number().default(0),
  totalVolumeKg: z.number().default(0),
  exercises: z
    .array(
      z.object({
        exerciseId: z.string(),
        exerciseName: z.string(),
        setsCompleted: z.number().default(0),
        totalReps: z.number().default(0),
        maxWeightKg: z.number().optional(),
        repsAtMaxWeight: z.number().optional(),
        sets: z.array(loggedSetSchema).optional(),
      }),
    )
    .default([]),
})

export type Workout = z.infer<typeof workoutSchema>

/** What the tools may read: the signed-in user's own workouts, and nothing else. */
export interface CoachData {
  workouts: () => Promise<Workout[]>
}

/** Workouts read per request: years of training at four a week, and a ceiling on the memory one request can take. */
export const COACH_MAX_LOADED = 1000

/**
 * Reads one account's workouts once per request and hands them to the tools oldest first. The
 * query is the only way the tools reach the database, and it is a SELECT scoped to `userId`: the
 * agent cannot change data or see another account. Only the COACH_MAX_LOADED most recently
 * synced are read, so an old workout not touched since can drop out of all-time answers.
 */
export function coachData(prisma: PrismaClient, userId: string): CoachData {
  let cached: Promise<Workout[]> | undefined
  const load = async () => {
    const rows = await prisma.syncRecord.findMany({
      where: { userId, kind: 'workout', deletedAt: null },
      select: { data: true },
      orderBy: { updatedAt: 'desc' },
      take: COACH_MAX_LOADED,
    })
    return rows
      .map((row) => workoutSchema.safeParse(row.data))
      .flatMap((parsed) => (parsed.success ? [parsed.data] : []))
      .sort((a, b) => a.date.localeCompare(b.date))
  }
  return { workouts: () => (cached ??= load()) }
}

// Results go back into the model's context: cap them so one call cannot flood it
const MAX_WORKOUTS = 60
const MAX_SESSIONS = 40

const round = (n: number) => Math.round(n * 10) / 10
/** The workout's calendar day; logs keep ISO timestamps */
const dayOf = (iso: string) => iso.slice(0, 10)

const summarize = (w: Workout) => ({
  date: w.date,
  plan: w.planName || null,
  day: w.dayLabel ?? null,
  durationMin: Math.round(w.durationSeconds / 60),
  totalSets: w.totalSets,
  totalReps: w.totalReps,
  totalVolumeKg: round(w.totalVolumeKg),
  exercises: w.exercises.map((e) => ({
    exerciseId: e.exerciseId,
    name: e.exerciseName,
    sets: e.setsCompleted,
    reps: e.totalReps,
    maxWeightKg: e.maxWeightKg ?? null,
  })),
})

/** Same rules as the app's `recalculatePersonalRecords`: heaviest weight, then most reps at it. */
export function personalRecords(workouts: Workout[]) {
  const prs = new Map<string, { exerciseId: string; name: string; maxWeightKg: number; reps: number; achievedAt: string }>()
  for (const w of workouts) {
    for (const e of w.exercises) {
      if (!e.maxWeightKg || e.maxWeightKg <= 0) continue
      const reps = e.repsAtMaxWeight || (e.totalReps > 0 ? Math.round(e.totalReps / (e.setsCompleted || 1)) : 1)
      const best = prs.get(e.exerciseId)
      if (!best || e.maxWeightKg > best.maxWeightKg || (e.maxWeightKg === best.maxWeightKg && reps > best.reps)) {
        prs.set(e.exerciseId, { exerciseId: e.exerciseId, name: e.exerciseName, maxWeightKg: e.maxWeightKg, reps, achievedAt: w.date })
      }
    }
  }
  return [...prs.values()].sort((a, b) => b.achievedAt.localeCompare(a.achievedAt))
}

interface CoachTool<S extends z.ZodType> {
  name: string
  description: string
  input: S
  run: (input: z.infer<S>, data: CoachData) => Promise<unknown>
}

const tool = <S extends z.ZodType>(t: CoachTool<S>) => t

const getWorkouts = tool({
  name: 'getWorkouts',
  description:
    'Workouts the user logged between two dates, inclusive, oldest first: date, plan, duration, sets, reps, volume and each exercise with its id, sets, reps and top weight. Use it for questions about what was trained in a period.',
  input: z
    .object({
      from: z.iso.date().describe('First day, YYYY-MM-DD'),
      to: z.iso.date().describe('Last day, YYYY-MM-DD, inclusive'),
    })
    .refine((r) => r.from <= r.to, { message: 'from must not be after to' }),
  run: async ({ from, to }, data) => {
    const inRange = (await data.workouts()).filter((w) => dayOf(w.date) >= from && dayOf(w.date) <= to)
    const shown = inRange.slice(-MAX_WORKOUTS)
    return {
      from,
      to,
      count: inRange.length,
      ...(shown.length < inRange.length && { note: `Only the last ${MAX_WORKOUTS} workouts are listed` }),
      workouts: shown.map(summarize),
    }
  },
})

const getExerciseHistory = tool({
  name: 'getExerciseHistory',
  description:
    "One exercise's history, oldest first: each workout's date, sets with weight and reps, top weight. Pass an exerciseId from getWorkouts or getPersonalRecords; a name or part of one also works, and several matching exercises come back as a list to choose from.",
  input: z.object({
    exerciseId: z.string().trim().min(1).max(200).describe('Exercise id, or its name'),
  }),
  run: async ({ exerciseId }, data) => {
    const workouts = await data.workouts()
    const all = workouts.flatMap((w) => w.exercises)
    let id = all.some((e) => e.exerciseId === exerciseId) ? exerciseId : undefined
    if (!id) {
      const query = exerciseId.toLowerCase()
      const matches = new Map(all.filter((e) => e.exerciseName.toLowerCase().includes(query)).map((e) => [e.exerciseId, e.exerciseName]))
      if (matches.size === 0) return { found: false, message: `The user has not logged an exercise matching "${exerciseId}"` }
      if (matches.size > 1) return { found: false, message: 'Several exercises match; call again with one exerciseId', matches: [...matches].map(([exerciseId, name]) => ({ exerciseId, name })) }
      id = [...matches.keys()][0]!
    }
    const sessions = workouts.flatMap((w) =>
      w.exercises
        .filter((e) => e.exerciseId === id)
        .map((e) => ({
          date: w.date,
          sets: e.sets?.map((s) => ({ reps: s.reps, weightKg: s.weight ?? null })) ?? null,
          setsCompleted: e.setsCompleted,
          totalReps: e.totalReps,
          maxWeightKg: e.maxWeightKg ?? null,
          repsAtMaxWeight: e.repsAtMaxWeight ?? null,
        })),
    )
    const shown = sessions.slice(-MAX_SESSIONS)
    return {
      found: true,
      exerciseId: id,
      name: all.find((e) => e.exerciseId === id)!.exerciseName,
      count: sessions.length,
      ...(shown.length < sessions.length && { note: `Only the last ${MAX_SESSIONS} workouts are listed` }),
      sessions: shown,
    }
  },
})

const getPersonalRecords = tool({
  name: 'getPersonalRecords',
  description: "The user's personal records: for each weighted exercise the heaviest weight, the reps at it and the date, newest first.",
  input: z.object({}),
  run: async (_input, data) => {
    const records = personalRecords(await data.workouts())
    return { count: records.length, records }
  },
})

export const coachTools = [getWorkouts, getExerciseHistory, getPersonalRecords] as const

export type CoachToolName = (typeof coachTools)[number]['name']

/** Tool definitions for the Messages API, generated from the same Zod schemas that check the input. */
export const toolDefinitions = coachTools.map((t) => {
  const { $schema: _, ...schema } = z.toJSONSchema(t.input, { io: 'input' }) as Record<string, unknown>
  return { name: t.name, description: t.description, input_schema: { ...schema, type: 'object' as const } }
})

/** Validates the model's input against the tool's schema, then runs it. */
export async function runTool(name: string, input: unknown, data: CoachData): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const t = coachTools.find((c) => c.name === name)
  if (!t) return { ok: false, error: `Unknown tool ${name}` }
  const parsed = t.input.safeParse(input)
  if (!parsed.success) return { ok: false, error: `Invalid input: ${z.prettifyError(parsed.error)}` }
  return { ok: true, result: await (t.run as (input: unknown, data: CoachData) => Promise<unknown>)(parsed.data, data) }
}
