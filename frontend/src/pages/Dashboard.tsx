
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import Sidebar from '../components/Sidebar'
import AnalyticsPanel from '../components/AnalyticsPanel'
import { fetchProgress } from '../services/api'
import type { LearnerProgress } from '../types/lait'

const ChatWindow = lazy(() => import('../components/ChatWindow'))
const PracticePanel = lazy(() => import('../components/PracticePanel'))
const HistoryPanel = lazy(() => import('../components/HistoryPanel'))

export default function Dashboard() {
  const [active, setActive] = useState('New Chat')
  const [collapsed, setCollapsed] = useState(false)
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
      />
      <Suspense fallback={<div className="practice-loading">Loading LAIT…</div>}>
        {active === 'Practice Questions' || active === 'Assessments'
          ? <PracticePanel onAttempt={() => void loadProgress()} />
          : active === 'History'
            ? <HistoryPanel progress={progress} />
            : <ChatWindow page={active} onNavigate={setActive} />}
      </Suspense>
      <AnalyticsPanel progress={progress} />
    </div>
  )
}
