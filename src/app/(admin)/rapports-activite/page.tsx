import { Suspense } from 'react'
import { ActivityReportsPage } from '@/domains/activity-reports/components/ActivityReportsPage'

export default function RapportsActivitePage() {
  return (
    <Suspense>
      <ActivityReportsPage />
    </Suspense>
  )
}
