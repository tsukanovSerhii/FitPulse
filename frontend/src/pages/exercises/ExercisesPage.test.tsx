// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, describe, expect, it } from 'vitest'
import { installFakeAuthServer } from '@/shared/testing/fakeAuthServer'

installFakeAuthServer()
const { store } = await import('@/app/store/store')
const { registerUser } = await import('@/features/auth/model')
const { fetchExercises } = await import('@/features/exercises/model')
const { ExercisesPage } = await import('./ExercisesPage')

describe('ExercisesPage', () => {
  beforeAll(async () => {
    await store.dispatch(registerUser({ name: 'Ira', email: 'ira@exercises.ua', password: 'secret123' }))
    await store.dispatch(fetchExercises())
  })

  it('switching the variant replaces the demo instead of adding one below', async () => {
    const user = userEvent.setup()
    render(
      <Provider store={store}>
        <MemoryRouter>
          <ExercisesPage />
        </MemoryRouter>
      </Provider>,
    )
    await user.click(await screen.findByRole('button', { name: /^Груди ?Жим лежачи/ }))
    const dialog = screen.getByRole('dialog')
    for (const name of ['Гантелі', 'Тренажер']) await user.click(within(dialog).getByRole('radio', { name }))

    expect(screen.getByRole('heading', { name: 'Жим від грудей у тренажері' })).toBeInTheDocument()
    const photos = within(dialog).getAllByRole('img', { name: /початкове положення/ })
    expect(photos.map((img) => img.getAttribute('src'))).toEqual(['/exercises/ex-machine-chest-press/0.webp'])
  })
})
