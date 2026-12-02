
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import Sidebar from '../components/Sidebar'
import AnalyticsPanel from '../components/AnalyticsPanel'
import Onboarding from './Onboarding'
import { fetchProgress } from '../services/api'
import type { LearnerProfile, LearnerProgress } from '../types/lait'

const ChatWindow = lazy(() => import('../components/ChatWindow'))
const PracticePanel = lazy(() => import('../components/PracticePanel'))
const HistoryPanel = lazy(() => import('../components/HistoryPanel'))
const LearningPlanPanel = lazy(() => import('./LearningPlanPanel'))

type DashboardProps = {
  profile: LearnerProfile
  email: string
  onProfileChange: (profile: LearnerProfile) => void
  onSignOut: () => void
}

export default function Dashboard({ profile, email, onProfileChange, onSignOut }: DashboardProps) {
  const [active, setActive] = useState('My Learning')
  const [collapsed, setCollapsed] = useState(false)
  const [editingProfile, setEditingProfile] = useState(false)
  const [progress, setProgress] = useState<LearnerProgress | null>(null)

  const loadProgress = useCallback(async () => {
    try {
      setProgress(await fetchProgress())
    } catch {
      setProgress(null)
    }
  }, [])

  useEffect(() => {
    void loadProgress()
  }, [loadProgress])

  return (
    <div className="dashboard-layout">
      <Sidebar
        active={active}
        onNavigate={setActive}
        collapsed={collapsed}
        onToggle={() => setCollapsed(!collapsed)}
        displayName={profile.display_name}
        email={email}
        onSignOut={onSignOut}
      />
      <Suspense fallback={<div className="practice-loading">Loading LAIT…</div>}>
        {active === 'My Learning' && editingProfile
          ? <Onboarding profile={profile} email={email} onSaved={saved => { onProfileChange(saved); setEditingProfile(false) }} onCancel={() => setEditingProfile(false)} />
          : active === 'My Learning'
            ? <LearningPlanPanel profile={profile} onEdit={() => setEditingProfile(true)} onProfileChange={onProfileChange} />
            : active === 'Practice Questions' || active === 'Assessments'
          ? <PracticePanel onAttempt={() => void loadProgress()} />
          : active === 'History'
            ? <HistoryPanel progress={progress} />
            : <ChatWindow page={active} onNavigate={setActive} profile={profile} />}
      </Suspense>
      <AnalyticsPanel progress={progress} />
    </div>
  )
}
