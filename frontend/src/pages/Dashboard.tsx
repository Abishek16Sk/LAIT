
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import Sidebar from '../components/Sidebar'
import AnalyticsPanel from '../components/AnalyticsPanel'
import Onboarding from './Onboarding'
import { fetchProgress } from '../services/api'
import { fetchConversations } from '../services/api'
import type { ConversationSummary, LearnerProfile, LearnerProgress } from '../types/lait'

const ChatWindow = lazy(() => import('../components/ChatWindow'))
const PracticePanel = lazy(() => import('../components/PracticePanel'))
const AssessmentPanel = lazy(() => import('../components/AssessmentPanel'))
const HistoryPanel = lazy(() => import('../components/HistoryPanel'))
const LearningPlanPanel = lazy(() => import('./LearningPlanPanel'))
const DataStructuresLesson = lazy(() => import('./DataStructuresLesson'))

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
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null)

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

  useEffect(() => {
    void fetchConversations().then(result => setConversations(result.conversations)).catch(() => setConversations([]))
  }, [])

  const handleNavigate = (page: string) => {
    setActive(page)
    setActiveConversationId(null)
  }

  const handleConversationUpdate = (conversation: ConversationSummary) => {
    setConversations(previous => [conversation, ...previous.filter(item => item.id !== conversation.id)]
      .sort((left, right) => right.updated_at.localeCompare(left.updated_at)))
    setActiveConversationId(conversation.id)
    setActive(conversation.title)
  }

  return (
    <div className="dashboard-layout">
      <Sidebar
        active={active}
        onNavigate={handleNavigate}
        collapsed={collapsed}
        onToggle={() => setCollapsed(!collapsed)}
        displayName={profile.display_name}
        email={email}
        onSignOut={onSignOut}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={conversation => {
          setActive(conversation.title)
          setActiveConversationId(conversation.id)
        }}
      />
      <Suspense fallback={<div className="practice-loading">Loading LAIT…</div>}>
        {activeConversationId !== null || active === 'New Chat'
          ? <ChatWindow
            page={active}
            onNavigate={handleNavigate}
            profile={profile}
            conversationId={activeConversationId}
            onConversationUpdate={handleConversationUpdate}
          />
          : active === 'My Learning' && editingProfile
          ? <Onboarding profile={profile} email={email} onSaved={saved => { onProfileChange(saved); setEditingProfile(false) }} onCancel={() => setEditingProfile(false)} />
          : active === 'My Learning'
            ? <LearningPlanPanel profile={profile} onEdit={() => setEditingProfile(true)} onProfileChange={onProfileChange} />
            : active === 'Practice Questions'
          ? <PracticePanel onAttempt={() => void loadProgress()} />
          : active === 'Assessments'
            ? <AssessmentPanel onAttempt={() => void loadProgress()} />
          : active === 'History'
            ? <HistoryPanel progress={progress} />
            : active === 'Data Structures Visual Lesson'
              ? <DataStructuresLesson onBack={() => handleNavigate('New Chat')} />
            : <ChatWindow page={active} onNavigate={handleNavigate} profile={profile} conversationId={null} onConversationUpdate={handleConversationUpdate} />}
      </Suspense>
      <AnalyticsPanel progress={progress} />
    </div>
  )
}
