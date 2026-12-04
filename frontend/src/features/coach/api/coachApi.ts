import type { CoachRequest, CoachResponse } from '@fitpulse/contracts'
import { apiRequest } from '@/shared/api/http'

export const coachApi = {
  /** One question with the conversation so far; the server runs the agent and returns its answer. */
  ask: (body: CoachRequest) => apiRequest<CoachResponse>('/api/coach', { method: 'POST', body, auth: true }),
}
