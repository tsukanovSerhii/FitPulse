import type Anthropic from '@anthropic-ai/sdk'
import type { CoachResponse, CoachToolCall, CoachTurn } from '@fitpulse/contracts'
import { runTool, toolDefinitions, type CoachData } from './tools.js'

/** Model calls per question. The last one gets no tools, so the agent always ends with an answer. */
export const COACH_MAX_STEPS = 5

type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming
type Message = Anthropic.Beta.Messages.BetaMessage
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam

/** One Messages API call; tests pass a scripted fake. */
export type CreateMessage = (params: Params) => Promise<Message>

export const SYSTEM_PROMPT = `Ти — AI-тренер у застосунку FitPulse. Ти допомагаєш користувачу розібратися в його тренуваннях.

Правила:
- Відповідай тільки на основі даних, які повернули інструменти. Не вигадуй тренувань, ваги, повторів, дат чи рекордів.
- Якщо потрібних даних немає (порожній період, вправа не знайдена), так і скажи, і не заповнюй прогалину припущеннями.
- Перш ніж відповідати про тренування, прогрес чи рекорди, візьми дані через інструменти. Не покладайся на пам'ять із попередніх реплік, якщо питання про нові дані.
- Порада, що тренувати далі, має спиратися на те, що користувач робив останніми днями: які вправи вже були, а які давно не робились. Поясни, з яких даних це видно.
- Інструменти не повертають груп м'язів. Якщо називаєш групу м'язів, виводь її з назви вправи і кажи, що це твій висновок, а не дані журналу.
- Ти бачиш дані лише цього користувача і нічого не змінюєш. Якщо просять щось записати, видалити чи змінити, поясни, що ти тільки читаєш журнал.
- Відповідай мовою користувача, коротко і по суті: кілька речень або короткий список. Вага в кілограмах.
- Чат показує звичайний текст: не використовуй Markdown (ні **, ні #, ні таблиць). Пункти списку починай з «- » на новому рядку.`

const WEEKDAYS = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', "п'ятниця", 'субота']

const NO_ANSWER = 'Не вдалося сформулювати відповідь. Спробуйте запитати інакше.'
const REFUSED = 'На це питання я не можу відповісти. Запитайте про ваші тренування, прогрес чи рекорди.'

const textOf = (message: Message) =>
  message.content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim()

export interface AskOptions {
  createMessage: CreateMessage
  model: string
  data: CoachData
  turns: CoachTurn[]
  /** The user's local date, YYYY-MM-DD */
  today: string
}

/**
 * The agent loop: the model picks a tool, this code runs it and sends the result back, until the
 * model answers in text or the step limit is reached.
 */
export async function askCoach({ createMessage, model, data, turns, today }: AskOptions): Promise<CoachResponse> {
  const weekday = WEEKDAYS[new Date(`${today}T00:00:00Z`).getUTCDay()]
  const question = turns.at(-1)!
  // The date travels with the question, not in the system prompt, so the prompt prefix stays cacheable
  const messages: MessageParam[] = [
    ...turns.slice(0, -1).map((t) => ({ role: t.role, content: t.content })),
    { role: 'user', content: [{ type: 'text', text: `Сьогодні ${today}, ${weekday}.` }, { type: 'text', text: question.content }] },
  ]
  const toolCalls: CoachToolCall[] = []

  for (let step = 1; step <= COACH_MAX_STEPS; step++) {
    const last = step === COACH_MAX_STEPS
    const response = await createMessage({
      model,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      tools: toolDefinitions,
      // On the last step the model must answer with what it has gathered
      tool_choice: last ? { type: 'none' } : { type: 'auto' },
      output_config: { effort: 'medium' },
      // Caches tools, system and the turns so far between the loop's calls
      cache_control: { type: 'ephemeral' },
      // A safety-classifier decline is retried on a fallback model instead of ending the turn
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages,
    })

    if (response.stop_reason === 'refusal') return { answer: REFUSED, steps: step, toolCalls, source: 'ai' }
    if (response.stop_reason !== 'tool_use' || last) return { answer: textOf(response) || NO_ANSWER, steps: step, toolCalls, source: 'ai' }

    // Keep the whole assistant turn, thinking blocks included, as the API expects it back
    messages.push({ role: 'assistant', content: response.content })
    const uses = response.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use')
    // Parallel calls run together, and all their results go back in one user message
    const results = await Promise.all(uses.map((use) => runTool(use.name, use.input, data)))
    messages.push({
      role: 'user',
      content: uses.map((use, i) => {
        const r = results[i]!
        toolCalls.push({ name: use.name, input: use.input, ok: r.ok })
        return r.ok
          ? { type: 'tool_result' as const, tool_use_id: use.id, content: JSON.stringify(r.result) }
          : { type: 'tool_result' as const, tool_use_id: use.id, content: r.error, is_error: true }
      }),
    })
  }
  // Unreachable: the last step always returns
  return { answer: NO_ANSWER, steps: COACH_MAX_STEPS, toolCalls, source: 'ai' }
}
