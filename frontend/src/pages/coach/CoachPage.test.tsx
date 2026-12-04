// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { setTransport } from '@/shared/api/http'

const { store } = await import('@/app/store/store')
const { CoachChat } = await import('@/features/coach')

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const coach = vi.fn<(body: { messages: { role: string; content: string }[]; today: string }) => Response>()

beforeAll(() => {
  // jsdom has no scrolling
  Element.prototype.scrollIntoView = () => undefined
  setTransport(async (path, init) => {
    if (path === '/api/coach') return coach(JSON.parse(String(init.body)))
    return json(404, { error: { code: 'NOT_FOUND', message: 'not found' } })
  })
})
afterEach(() => {
  coach.mockReset()
  sessionStorage.clear()
})

const renderChat = () =>
  render(
    <Provider store={store}>
      <CoachChat />
    </Provider>,
  )

describe('CoachChat', () => {
  it('asks a suggested question and shows the answer with the data it rests on', async () => {
    coach.mockReturnValue(json(200, { answer: 'У середу: присідання 90 кг.', steps: 0, toolCalls: [{ name: 'getWorkouts', input: {}, ok: true }], source: 'quick' }))
    renderChat()
    await userEvent.click(screen.getByRole('button', { name: 'Що я тренував цього тижня?' }))

    await screen.findByText(/У середу: присідання 90 кг\./)
    screen.getByText(/Готова відповідь · без AI · Дані: тренування за період/)
    const body = coach.mock.calls[0]![0]
    expect(body.messages).toEqual([{ role: 'user', content: 'Що я тренував цього тижня?' }])
    expect(body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('sends the conversation so far with a follow-up, typed and sent with Enter', async () => {
    coach.mockReturnValueOnce(json(200, { answer: 'Рекорд у жимі — 60 кг.', steps: 2, toolCalls: [], source: 'ai' }))
    coach.mockReturnValueOnce(json(200, { answer: 'Минулого тижня було 55 кг.', steps: 2, toolCalls: [], source: 'ai' }))
    renderChat()
    const input = screen.getByLabelText('Питання тренеру')
    await userEvent.type(input, 'Мій рекорд у жимі?{Enter}')
    await screen.findByText('Рекорд у жимі — 60 кг.')
    await userEvent.type(input, 'А тиждень тому?{Enter}')
    await screen.findByText('Минулого тижня було 55 кг.')

    expect(coach.mock.calls[1]![0].messages).toEqual([
      { role: 'user', content: 'Мій рекорд у жимі?' },
      { role: 'assistant', content: 'Рекорд у жимі — 60 кг.' },
      { role: 'user', content: 'А тиждень тому?' },
    ])
  })

  it('shows a server error in the conversation and leaves it out of the next request', async () => {
    coach.mockReturnValueOnce(json(503, { error: { code: 'SERVICE_UNAVAILABLE', message: 'AI-тренер зараз недоступний' } }))
    coach.mockReturnValueOnce(json(200, { answer: 'Готово', steps: 1, toolCalls: [], source: 'ai' }))
    renderChat()
    const input = screen.getByLabelText('Питання тренеру')
    await userEvent.type(input, 'Привіт{Enter}')
    await screen.findByText('AI-тренер зараз недоступний')
    await userEvent.type(input, 'Ще раз{Enter}')
    await screen.findByText('Готово')

    expect(coach.mock.calls[1]![0].messages).toEqual([
      { role: 'user', content: 'Привіт' },
      { role: 'user', content: 'Ще раз' },
    ])
  })
})
