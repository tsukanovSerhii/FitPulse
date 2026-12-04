import { Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { MainLayout } from '../layout/MainLayout'
import { PendingLoad } from '@/shared/ui'
import { GuestOnly, RequireAuth, RequireOnboarding } from './guards'
import {
  LandingPage,
  LoginPage,
  RegisterPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  PrivacyPage,
  TermsPage,
  CatalogPage,
  PublicExercisePage,
  PublicProgramPage,
  DashboardPage,
  ExercisesPage,
  WorkoutPlansPage,
  ActiveWorkoutPage,
  ProgressPage,
  JournalPage,
  BodyPage,
  CoachPage,
  ExerciseHistoryPage,
  OnboardingPage,
  ProfilePage,
  NotFoundPage,
  UiPreviewPage,
} from './pages'

export function AppRoutes() {
  return (
    <Suspense fallback={<PendingLoad />}>
      <Routes>
        <Route path="welcome" element={<LandingPage />} />
        <Route path="privacy" element={<PrivacyPage />} />
        <Route path="terms" element={<TermsPage />} />
        <Route path="catalog" element={<CatalogPage />} />
        <Route path="exercise/:slug" element={<PublicExercisePage />} />
        <Route path="program/:slug" element={<PublicProgramPage />} />
        <Route
          path="login"
          element={
            <GuestOnly>
              <LoginPage />
            </GuestOnly>
          }
        />
        <Route
          path="forgot-password"
          element={
            <GuestOnly>
              <ForgotPasswordPage />
            </GuestOnly>
          }
        />
        {/* Open from the email link also when signed in on this device */}
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route
          path="register"
          element={
            <GuestOnly>
              <RegisterPage />
            </GuestOnly>
          }
        />

        <Route
          path="onboarding"
          element={
            <RequireAuth>
              <OnboardingPage />
            </RequireAuth>
          }
        />
        <Route
          path="/"
          element={
            <RequireAuth>
              <RequireOnboarding>
                <MainLayout />
              </RequireOnboarding>
            </RequireAuth>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="exercises" element={<ExercisesPage />} />
          <Route path="plans" element={<WorkoutPlansPage />} />
          <Route path="workout" element={<ActiveWorkoutPage />} />
          <Route path="progress" element={<ProgressPage />} />
          <Route path="progress/journal" element={<JournalPage />} />
          <Route path="progress/exercise/:exerciseId" element={<ExerciseHistoryPage />} />
          <Route path="progress/body" element={<BodyPage />} />
          <Route path="coach" element={<CoachPage />} />
          <Route path="profile" element={<ProfilePage />} />
          {import.meta.env.DEV && <Route path="dev/ui" element={<UiPreviewPage />} />}
          <Route path="404" element={<NotFoundPage />} />
          <Route path="*" element={<Navigate to="/404" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
