
const STORAGE_KEYS = {
  EXERCISES: 'fitpulse_exercises_v1',
  EXERCISES_FAVORITES: 'fitpulse_favorites_v1',
  /** Last list of approved community exercises, for offline use; not synced */
  COMMUNITY_EXERCISES: 'fitpulse_community_v1',
  MY_EQUIPMENT: 'fitpulse_my_equipment_v1',
  MY_LIMITS: 'fitpulse_my_limits_v1',
  EXERCISE_NOTES: 'fitpulse_exercise_notes_v1',
  WEEKLY_GOAL: 'fitpulse_weekly_goal_v1',
  BODY_LOG: 'fitpulse_body_log_v1',
  WORKOUT_PLANS: 'fitpulse_plans_v1',
  ACTIVE_PLAN_ID: 'fitpulse_active_plan_id_v1',
  WORKOUT_HISTORY: 'fitpulse_history_v1',
  PERSONAL_RECORDS: 'fitpulse_prs_v1',
  USER_PROFILE: 'fitpulse_profile_v1',
  THEME: 'fitpulse_theme_v1',
  ACTIVE_SESSION: 'fitpulse_active_session_v1',
  ACCOUNTS: 'fitpulse_accounts_v1',
  SESSION: 'fitpulse_auth_session_v1',
  AUTH_USER: 'fitpulse_auth_user_v1',
  AVATAR: 'fitpulse_avatar_v1',
} as const

export function hasStorageKey(key: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(key) !== null
  } catch {
    return false
  }
}

export function loadFromStorage<T>(key: string, defaultValue: T): T {
  if (typeof window === 'undefined') return defaultValue
  try {
    const raw = window.localStorage.getItem(key)
    if (raw === null || raw === undefined || raw === '') return defaultValue
    return JSON.parse(raw) as T
  } catch (error) {
    console.warn(`[Storage] Помилка завантаження ключа "${key}":`, error)
    return defaultValue
  }
}

export function saveToStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch (error) {
    console.error(`[Storage] Помилка збереження ключа "${key}":`, error)
  }
}

/** Storage refused a write, usually because it is full. */
export class StorageWriteError extends Error {
  constructor(key: string, cause: unknown) {
    super(`Could not save ${key}`, { cause })
    this.name = 'StorageWriteError'
  }
}

/** Like saveToStorage, but a failed write throws: for callers that must not act as if it was saved. */
export function saveToStorageStrict<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch (error) {
    throw new StorageWriteError(key, error)
  }
}

/**
 * Writes every entry or none; `undefined` removes the key. When a write fails, the keys already
 * written get their old values back and StorageWriteError is thrown.
 */
export function saveAllOrNothing(entries: [key: string, value: unknown][]): void {
  const storage = window.localStorage
  const before = entries.map(([key]) => [key, storage.getItem(key)] as const)
  try {
    for (const [key, value] of entries) {
      if (value === undefined) storage.removeItem(key)
      else storage.setItem(key, JSON.stringify(value))
    }
  } catch (error) {
    // Free the space first: the old values fitted together before, so they fit again. Each key on its
    // own, so one that cannot be restored does not leave the rest (the sync state above all) missing
    for (const [key] of before) storage.removeItem(key)
    for (const [key, old] of before) {
      if (old === null) continue
      try {
        storage.setItem(key, old)
      } catch (restoreError) {
        console.error(`[Storage] Could not restore "${key}":`, restoreError)
      }
    }
    throw new StorageWriteError(entries.map(([key]) => key).join(', '), error)
  }
}

export function removeFromStorage(key: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(key)
  } catch (error) {
    console.error(`[Storage] Помилка видалення ключа "${key}":`, error)
  }
}

export { STORAGE_KEYS }
