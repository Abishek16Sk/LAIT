import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Activity, BookOpen, BrainCircuit, ChartNoAxesCombined, FlaskConical, GraduationCap, Menu, MessageSquarePlus } from 'lucide-react'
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
const VisualLab = lazy(() => import('./VisualLab'))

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
  const [quizSubject, setQuizSubject] = useState<string>('All subjects')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [mobileStatsOpen, setMobileStatsOpen] = useState(false)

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
    setMobileNavOpen(false)
    setMobileStatsOpen(false)
    if (page === 'Settings') {
      setActive('My Learning')
      setEditingProfile(true)
      setActiveConversationId(null)
      return
    }
    setEditingProfile(false)
    setActive(page)
    setActiveConversationId(null)
  }

  const handleConversationUpdate = (conversation: ConversationSummary) => {
    setConversations(previous => [conversation, ...previous.filter(item => item.id !== conversation.id)]
      .sort((left, right) => right.updated_at.localeCompare(left.updated_at)))
    setActiveConversationId(conversation.id)
    setActive(conversation.title)
  }

  const handleBackgroundConversationUpdate = (conversation: ConversationSummary) => {
    setConversations(previous => [conversation, ...previous.filter(item => item.id !== conversation.id)]
      .sort((left, right) => right.updated_at.localeCompare(left.updated_at)))
  }

  const handleStartQuizFromLab = (subject: string) => {
    setQuizSubject(subject)
    setActive('Assessments')
    setActiveConversationId(null)
    setMobileNavOpen(false)
    setMobileStatsOpen(false)
  }

  const mobileTabs = [
    { id: 'My Learning', label: 'Plan', icon: BookOpen },
    { id: 'Visual Lab', label: 'Visual Lab', icon: FlaskConical },
    { id: 'Practice Questions', label: 'Practice', icon: GraduationCap },
    { id: 'Assessments', label: 'Quiz', icon: ChartNoAxesCombined },
    { id: 'New Chat', label: 'Chat', icon: MessageSquarePlus },
  ]

  return (
    <div className="dashboard-layout">
      <header className="mobile-topbar">
        <button
          type="button"
          className="icon-button mobile-topbar-btn"
          onClick={() => { setMobileNavOpen(true); setMobileStatsOpen(false) }}
          aria-label="Open navigation menu"
        >
          <Menu size={20} />
        </button>
        <div className="mobile-topbar-title">
          <BrainCircuit size={18} />
          <strong>LAIT</strong>
          <span>{activeConversationId !== null ? 'Chat' : active}</span>
        </div>
        <button
          type="button"
          className="icon-button mobile-topbar-btn"
          onClick={() => { setMobileStatsOpen(true); setMobileNavOpen(false) }}
          aria-label="Open learning overview"
        >
          <Activity size={20} />
        </button>
      </header>

      {(mobileNavOpen || mobileStatsOpen) && (
        <div
          className="mobile-backdrop"
          onClick={() => { setMobileNavOpen(false); setMobileStatsOpen(false) }}
          aria-hidden="true"
        />
      )}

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
          setEditingProfile(false)
          setActive(conversation.title)
          setActiveConversationId(conversation.id)
          setMobileNavOpen(false)
        }}
        mobileOpen={mobileNavOpen}
        onMobileClose={() => setMobileNavOpen(false)}
      />

      <div className="dashboard-main-slot">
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
              : active === 'Visual Lab' || active === 'Data Structures Visual Lesson'
                ? <VisualLab
                  profile={profile}
                  onBack={() => handleNavigate('New Chat')}
                  onConversationUpdate={handleBackgroundConversationUpdate}
                  onStartQuiz={handleStartQuizFromLab}
                />
              : active === 'Practice Questions'
                ? <PracticePanel onAttempt={() => void loadProgress()} />
                : active === 'Assessments'
                  ? <AssessmentPanel onAttempt={() => void loadProgress()} initialSubject={quizSubject} />
                  : active === 'History'
                    ? <HistoryPanel progress={progress} />
                    : <ChatWindow page={active} onNavigate={handleNavigate} profile={profile} conversationId={null} onConversationUpdate={handleConversationUpdate} />}
        </Suspense>
      </div>

      <AnalyticsPanel
        progress={progress}
        mobileOpen={mobileStatsOpen}
        onMobileClose={() => setMobileStatsOpen(false)}
      />

      <nav className="mobile-bottom-nav" aria-label="Mobile quick navigation">
        {mobileTabs.map(({ id, label, icon: Icon }) => {
          const isCurrent = (id === 'New Chat' && activeConversationId !== null) || (active === id && activeConversationId === null)
          return (
            <button
              key={id}
              type="button"
              className={`mobile-bottom-btn ${isCurrent ? 'mobile-bottom-btn-active' : ''}`}
              onClick={() => handleNavigate(id)}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}
