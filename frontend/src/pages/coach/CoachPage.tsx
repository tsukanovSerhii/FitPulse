import { CoachChat } from '@/features/coach'
import { ProgressTabs } from '@/features/progress'
import { SEO } from '@/shared/seo/SEO'
import { PageHeader } from '@/shared/ui'
import { PAGE_META } from '../meta'

export function CoachPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <SEO {...PAGE_META.coach} />
      <PageHeader compact title="AI-тренер" description="Відповідає за даними вашого журналу тренувань" />
      <ProgressTabs />
      <CoachChat />
    </div>
  )
}
