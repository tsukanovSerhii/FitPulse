import { Calendar, Dumbbell, Home, Sparkles, TrendingUp, type LucideIcon } from 'lucide-react'

export interface NavItem {
  label: string
  path: string
  icon: LucideIcon
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'Головна', path: '/', icon: Home },
  { label: 'Вправи', path: '/exercises', icon: Dumbbell },
  { label: 'Програми', path: '/plans', icon: Calendar },
  { label: 'Прогрес', path: '/progress', icon: TrendingUp },
  // The mobile tab bar shows the first four; there the coach opens from the progress tabs
  { label: 'AI-тренер', path: '/coach', icon: Sparkles },
]
