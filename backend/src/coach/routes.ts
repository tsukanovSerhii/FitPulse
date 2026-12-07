import Anthropic from '@anthropic-ai/sdk'
import { coachRequestSchema, coachResponseSchema, ErrorCode, errorResponseSchema } from '@fitpulse/contracts'
import { AuthError, authenticate, rateLimit } from '@fitpulse/server-core'
import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { requireActiveUser } from '../auth/active-user.js'
import type { AccessTokens, ApiConfig, PrismaClient, Redis } from '../deps.js'
import { askCoach, type CreateMessage } from './agent.js'
import { quickAnswer } from './quick.js'
import { coachData } from './tools.js'

/** The error handler answers 503 with this message. */
class CoachUnavailableError extends Error {
  readonly statusCode = 503
  readonly code = ErrorCode.ServiceUnavailable
  constructor(message = 'AI-тренер зараз недоступний. Спробуйте трохи пізніше') {
    super(message)
  }
}

/** The Messages API with the server's key; undefined when no key is set. */
export function anthropicCreateMessage(config: ApiConfig): CreateMessage | undefined {
  if (!config.ANTHROPIC_API_KEY) return undefined
  const client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY })
  return (params) => client.beta.messages.create(params)
}

export async function coachRoutes(
  app: FastifyInstance,
  { config, prisma, redis, tokens, createMessage }: { config: ApiConfig; prisma: PrismaClient; redis: Redis; tokens: AccessTokens; createMessage?: CreateMessage },
) {
  const api = app.withTypeProvider<ZodTypeProvider>()
  api.addHook('onRequest', authenticate(tokens, redis, app.log))
  api.addHook('onRequest', requireActiveUser(prisma))

  api.post(
    '/',
    { schema: { body: coachRequestSchema, response: { 200: coachResponseSchema, 503: errorResponseSchema } } },
    async (request) => {
      const userId = request.auth!.accountId
      // Each question costs up to five model calls
      await rateLimit(redis, { key: `coach:${userId}`, limit: 10, windowSeconds: 60, enabled: config.RATE_LIMIT_ENABLED, log: app.log })
      const data = coachData(prisma, userId)
      const today = request.body.today ?? new Date().toISOString().slice(0, 10)
      // Common questions get a ready answer from the log: no model call, and no key needed
      const quick = await quickAnswer(request.body.messages.at(-1)!.content, data, today)
      if (quick) return quick
      if (!createMessage) throw new CoachUnavailableError('AI-тренер не налаштований: на сервері немає ANTHROPIC_API_KEY')

      // A daily budget for the paid path, per user and for everyone. Unlike sign-in limits it fails
      // closed: with Redis down nothing would stop a loop of model calls
      const day = { windowSeconds: 24 * 60 * 60, enabled: config.RATE_LIMIT_ENABLED, log: app.log, failClosed: true }
      try {
        await rateLimit(redis, { ...day, key: `coach-day:${userId}`, limit: config.COACH_DAILY_LIMIT })
      } catch (error) {
        if (error instanceof AuthError) throw error
        throw new CoachUnavailableError()
      }
      try {
        await rateLimit(redis, { ...day, key: 'coach-day', limit: config.COACH_GLOBAL_DAILY_LIMIT })
      } catch (error) {
        // This user went over nothing: "too many attempts" would be wrong, the coach is out for today
        if (error instanceof AuthError) request.log.warn({ limit: config.COACH_GLOBAL_DAILY_LIMIT }, 'coach global daily budget reached')
        throw new CoachUnavailableError()
      }

      try {
        const answer = await askCoach({
          createMessage,
          model: config.COACH_MODEL,
          data,
          turns: request.body.messages,
          today,
        })
        request.log.info({ steps: answer.steps, tools: answer.toolCalls.map((c) => c.name) }, 'coach answered')
        return answer
      } catch (error) {
        if (error instanceof Anthropic.APIError) {
          request.log.error({ err: error, status: error.status }, 'coach model call failed')
          throw new CoachUnavailableError()
        }
        throw error
      }
    },
  )
}
