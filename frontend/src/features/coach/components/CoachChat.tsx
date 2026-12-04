import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowUp, Database, RotateCcw, Sparkles } from 'lucide-react'
import type { CoachToolCall } from '@fitpulse/contracts'
import { useAppDispatch } from '@/app/store/hooks'
import { runSync } from '@/features/sync/model'
import { ApiError } from '@/shared/api/http'
import { cn } from '@/shared/lib/cn'
import { loadFromSession, saveToSession, SESSION_KEYS } from '@/shared/storage/sessionStorage'
import { currentUserId } from '@/shared/storage/userStorage'
import { Button, Spinner } from '@/shared/ui'
import { coachApi } from '../api/coachApi'

interface Turn {
  role: 'user' | 'assistant'
  content: string
  toolCalls?: CoachToolCall[]
  /** quick: a ready answer built from the log without the model */
  source?: 'quick' | 'ai'
  /** An error shown in the conversation; never sent back to the server */
  failed?: boolean
}

interface SavedChat {
  userId: string | null
  turns: Turn[]
}

const SUGGESTIONS = ['Що я тренував цього тижня?', 'Де в мене прогрес у присіданнях?', 'Що потренувати завтра?', 'Які мої особисті рекорди?']

const TOOL_LABELS: Record<string, string> = {
  getWorkouts: 'тренування за період',
  getExerciseHistory: 'історія вправи',
  getPersonalRecords: 'особисті рекорди',
}

// The server keeps at most 20 turns of history and 2000 characters per message
const MAX_TURNS = 20
const MAX_LENGTH = 2000

/** The user's calendar day, so "this week" and "tomorrow" are counted in their time zone. */
const localDate = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function loadChat(): Turn[] {
  const saved = loadFromSession<SavedChat | null>(SESSION_KEYS.COACH_CHAT, null)
  return saved && saved.userId === currentUserId() ? saved.turns : []
}

const errorText = (error: unknown) =>
  error instanceof ApiError
    ? error.code === 'RATE_LIMITED'
      ? 'Забагато питань поспіль. Зачекайте хвилину.'
      : error.message
    : "Немає з'єднання з сервером. Перевірте мережу й спробуйте ще раз."

/** Distinct tools the agent used for one answer, in the order it first used them. */
const usedTools = (calls: CoachToolCall[]) => [...new Set(calls.filter((c) => c.ok).map((c) => c.name))]

export function CoachChat() {
  const dispatch = useAppDispatch()
  const [turns, setTurns] = useState<Turn[]>(loadChat)
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    saveToSession<SavedChat>(SESSION_KEYS.COACH_CHAT, { userId: currentUserId(), turns })
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [turns, pending])

  const ask = async (text: string) => {
    const question = text.trim().slice(0, MAX_LENGTH)
    if (!question || pending) return
    const history = turns.filter((t) => !t.failed)
    setTurns((prev) => [...prev, { role: 'user', content: question }])
    setDraft('')
    setPending(true)
    try {
      // The coach reads what the server has: send the workouts logged on this device first
      await dispatch(runSync()).catch(() => undefined)
      const messages = [...history, { role: 'user' as const, content: question }].slice(-MAX_TURNS).map(({ role, content }) => ({ role, content }))
      // The server wants the conversation to start with the user
      while (messages[0]?.role === 'assistant') messages.shift()
      const res = await coachApi.ask({ messages, today: localDate() })
      setTurns((prev) => [...prev, { role: 'assistant', content: res.answer, toolCalls: res.toolCalls, source: res.source }])
    } catch (error) {
      setTurns((prev) => [...prev, { role: 'assistant', content: errorText(error), failed: true }])
    } finally {
      setPending(false)
      inputRef.current?.focus()
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void ask(draft)
  }

  // Enter sends, Shift+Enter starts a new line
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void ask(draft)
    }
  }

  return (
    <div className="flex min-h-[60dvh] flex-col rounded-lg border border-line bg-surface">
      <div className="flex-1 space-y-4 p-4 sm:p-6" aria-live="polite">
        {turns.length === 0 && !pending ? (
          <div className="flex flex-col items-center py-10 text-center">
            <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-surface-2 text-accent">
              <Sparkles className="size-6" aria-hidden="true" />
            </span>
            <h2 className="text-lg text-fg">Запитайте про свої тренування</h2>
            <p className="mt-2 max-w-md text-sm text-fg-muted">
              Тренер сам знайде потрібне у вашому журналі й відповість лише за справжніми даними. Він нічого не змінює.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void ask(s)}
                  className="cursor-pointer rounded-full border border-line px-3 py-1.5 text-sm text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn, i) => (
            <div key={i} className={cn('flex', turn.role === 'user' ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[85%] rounded-lg px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap wrap-break-word',
                  turn.role === 'user' && 'bg-accent text-on-accent',
                  turn.role === 'assistant' && !turn.failed && 'bg-surface-2 text-fg',
                  turn.failed && 'border border-danger/40 bg-danger/10 text-fg',
                )}
              >
                {turn.content}
                {turn.toolCalls && usedTools(turn.toolCalls).length > 0 && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-fg-subtle">
                    <Database className="size-3.5 shrink-0" aria-hidden="true" />
                    {turn.source === 'quick' ? 'Готова відповідь · без AI · ' : ''}
                    Дані: {usedTools(turn.toolCalls).map((name) => TOOL_LABELS[name] ?? name).join(', ')}
                  </p>
                )}
              </div>
            </div>
          ))
        )}
        {pending && (
          <div className="flex items-center gap-2 text-sm text-fg-muted">
            <Spinner />
            Тренер переглядає ваш журнал…
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={submit} className="flex items-end gap-2 border-t border-line p-3 sm:p-4">
        {turns.length > 0 && (
          <Button
            variant="ghost"
            aria-label="Почати нову розмову"
            title="Почати нову розмову"
            disabled={pending}
            onClick={() => setTurns([])}
            icon={<RotateCcw />}
          />
        )}
        <label htmlFor="coach-question" className="sr-only">
          Питання тренеру
        </label>
        <textarea
          id="coach-question"
          ref={inputRef}
          rows={1}
          value={draft}
          maxLength={MAX_LENGTH}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Наприклад: як змінилась моя вага в жимі?"
          className="max-h-40 min-h-11 flex-1 resize-none rounded-md border border-line bg-bg px-3 py-2.5 text-sm text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none"
        />
        <Button type="submit" aria-label="Надіслати" disabled={!draft.trim() || pending} icon={<ArrowUp />} className="h-11" />
      </form>
    </div>
  )
}
