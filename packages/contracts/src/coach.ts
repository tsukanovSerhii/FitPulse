import { z } from 'zod'

export const COACH_LIMITS = {
  /** Characters in one message */
  message: 2000,
  /** Earlier turns sent back with the question */
  turns: 20,
} as const

export const coachTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(COACH_LIMITS.message),
})

/** The conversation so far, ending with the user's new question. */
export const coachRequestSchema = z.object({
  messages: z
    .array(coachTurnSchema)
    .min(1)
    .max(COACH_LIMITS.turns)
    .refine((turns) => turns.at(-1)?.role === 'user', { message: 'The last turn must be the user question' }),
  /** The user's local date (YYYY-MM-DD), so "this week" and "tomorrow" mean their days */
  today: z.iso.date().optional(),
})

export const coachToolCallSchema = z.object({
  name: z.string(),
  input: z.unknown(),
  ok: z.boolean(),
})

export const coachResponseSchema = z.object({
  answer: z.string(),
  /** Model calls the agent made, at most COACH_MAX_STEPS */
  steps: z.number().int(),
  /** Tools it ran, in order: shows which data the answer rests on */
  toolCalls: z.array(coachToolCallSchema),
  /** quick: a ready answer to a common question, built from the log without the model */
  source: z.enum(['quick', 'ai']),
})

export type CoachTurn = z.infer<typeof coachTurnSchema>
export type CoachRequest = z.infer<typeof coachRequestSchema>
export type CoachToolCall = z.infer<typeof coachToolCallSchema>
export type CoachResponse = z.infer<typeof coachResponseSchema>
