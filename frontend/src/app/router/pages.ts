import { lazy, type ComponentType } from 'react'
import { matchPath } from 'react-router-dom'
import { trackLoading } from '@/shared/lib/loadingProgress'

/** A page in its own chunk, so the entry holds only the shell and the user downloads what they open. */
export type Page = ComponentType & { preload: (options?: { background?: boolean }) => Promise<unknown> }

function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K): Page {
  let loaded: ComponentType | undefined
  let loading: Promise<unknown> | undefined
  // A download someone waits for counts for the progress bar (navigation runs in a transition, which
  // keeps the old page on screen instead of the Suspense fallback); one in the background does not
  const preload = ({ background = false } = {}) =>
    (loading ??= (background ? load() : trackLoading(load())).then((m) => {
      loaded = m[name]
    })).catch((error: unknown) => {
      // A failed download (offline, a new deploy) is tried again next time
      loading = undefined
      throw error
    })
  // A page loaded in advance renders without suspending: no fallback, and none of React's
  // 300 ms delay before content replaces a fallback
  const Lazy = lazy(() =>
    loaded
      ? ({ then: (resolve: (m: { default: ComponentType }) => void) => resolve({ default: loaded! }) } as Promise<{ default: ComponentType }>)
      : preload().then(() => ({ default: loaded! })),
  )
  return Object.assign(Lazy, { preload }) as unknown as Page
}

export const LandingPage = page(() => import('@/pages/landing/LandingPage'), 'LandingPage')
export const LoginPage = page(() => import('@/pages/login/LoginPage'), 'LoginPage')
export const RegisterPage = page(() => import('@/pages/register/RegisterPage'), 'RegisterPage')
export const ForgotPasswordPage = page(() => import('@/pages/forgot-password/ForgotPasswordPage'), 'ForgotPasswordPage')
export const ResetPasswordPage = page(() => import('@/pages/reset-password/ResetPasswordPage'), 'ResetPasswordPage')
export const PrivacyPage = page(() => import('@/pages/legal/PrivacyPage'), 'PrivacyPage')
export const TermsPage = page(() => import('@/pages/legal/TermsPage'), 'TermsPage')
export const CatalogPage = page(() => import('@/pages/public/CatalogPage'), 'CatalogPage')
export const PublicExercisePage = page(() => import('@/pages/public/PublicExercisePage'), 'PublicExercisePage')
export const PublicProgramPage = page(() => import('@/pages/public/PublicProgramPage'), 'PublicProgramPage')
export const DashboardPage = page(() => import('@/pages/dashboard/DashboardPage'), 'DashboardPage')
export const ExercisesPage = page(() => import('@/pages/exercises/ExercisesPage'), 'ExercisesPage')
export const WorkoutPlansPage = page(() => import('@/pages/plans/WorkoutPlansPage'), 'WorkoutPlansPage')
export const ActiveWorkoutPage = page(() => import('@/pages/workout/ActiveWorkoutPage'), 'ActiveWorkoutPage')
export const ProgressPage = page(() => import('@/pages/progress/ProgressPage'), 'ProgressPage')
export const JournalPage = page(() => import('@/pages/progress/JournalPage'), 'JournalPage')
export const BodyPage = page(() => import('@/pages/progress/BodyPage'), 'BodyPage')
export const ExerciseHistoryPage = page(() => import('@/pages/progress/ExerciseHistoryPage'), 'ExerciseHistoryPage')
export const CoachPage = page(() => import('@/pages/coach/CoachPage'), 'CoachPage')
export const OnboardingPage = page(() => import('@/pages/onboarding/OnboardingPage'), 'OnboardingPage')
export const ProfilePage = page(() => import('@/pages/profile/ProfilePage'), 'ProfilePage')
export const NotFoundPage = page(() => import('@/pages/not-found/NotFoundPage'), 'NotFoundPage')
export const UiPreviewPage = page(() => import('@/pages/ui-kit/UiPreviewPage'), 'UiPreviewPage')

/** The page each address opens, as AppRoutes declares it; `/` depends on whether someone is signed in. */
const ROUTE_PAGES: [string, Page][] = [
  ['/welcome', LandingPage],
  ['/privacy', PrivacyPage],
  ['/terms', TermsPage],
  ['/catalog', CatalogPage],
  ['/exercise/:slug', PublicExercisePage],
  ['/program/:slug', PublicProgramPage],
  ['/login', LoginPage],
  ['/register', RegisterPage],
  ['/forgot-password', ForgotPasswordPage],
  ['/reset-password', ResetPasswordPage],
  ['/onboarding', OnboardingPage],
  ['/exercises', ExercisesPage],
  ['/plans', WorkoutPlansPage],
  ['/workout', ActiveWorkoutPage],
  ['/progress', ProgressPage],
  ['/progress/journal', JournalPage],
  ['/progress/exercise/:exerciseId', ExerciseHistoryPage],
  ['/progress/body', BodyPage],
  ['/coach', CoachPage],
  ['/profile', ProfilePage],
]

/** Where a signed-in user goes next from any page, and a guest from the landing page. */
const SIGNED_IN_NEXT = [DashboardPage, ExercisesPage, WorkoutPlansPage, ActiveWorkoutPage, ProgressPage, ProfilePage]
const GUEST_NEXT = [LoginPage, RegisterPage, CatalogPage]

/** Starts downloading the page at this address; resolves once it can render without suspending. */
export function preloadRoute(pathname: string, signedIn: boolean): Promise<unknown> {
  if (pathname === '/') return (signedIn ? DashboardPage : LandingPage).preload()
  const match = ROUTE_PAGES.find(([pattern]) => matchPath(pattern, pathname))
  return match ? match[1].preload() : Promise.resolve()
}

/** Downloads the pages the user is likely to open next while the browser is idle, so they open at once. */
export function preloadLikelyPages(signedIn: boolean) {
  const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1500))
  idle(() => {
    for (const next of signedIn ? SIGNED_IN_NEXT : GUEST_NEXT) next.preload({ background: true }).catch(() => {})
  })
}
