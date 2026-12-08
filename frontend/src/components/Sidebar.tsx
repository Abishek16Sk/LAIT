import {
  BrainCircuit,
  Plus,
  MessageSquare,
  BookOpen,
  ChartNoAxesCombined,
  History,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  GraduationCap,
  LogOut,
  FlaskConical,
  X,
} from 'lucide-react'
import type { ConversationSummary } from '../types/lait'

type SidebarProps = {
  active: string
  onNavigate: (page: string) => void
  collapsed: boolean
  onToggle: () => void
  displayName: string
  email: string
  onSignOut: () => void
  conversations: ConversationSummary[]
  activeConversationId: number | null
  onSelectConversation: (conversation: ConversationSummary) => void
  mobileOpen?: boolean
  onMobileClose?: () => void
}

export default function Sidebar({
  active,
  onNavigate,
  collapsed,
  onToggle,
  displayName,
  email,
  onSignOut,
  conversations,
  activeConversationId,
  onSelectConversation,
  mobileOpen = false,
  onMobileClose,
}: SidebarProps) {
  const items = [
    { name: 'My Learning', icon: BookOpen },
    { name: 'Visual Lab', icon: FlaskConical },
    { name: 'Practice Questions', icon: GraduationCap },
    { name: 'Assessments', icon: ChartNoAxesCombined },
    { name: 'History', icon: History }
  ]

  const isCollapsed = collapsed && !mobileOpen

  return (
    <aside className={`sidebar ${isCollapsed ? 'sidebar-collapsed' : ''} ${mobileOpen ? 'sidebar-mobile-open' : ''}`}>
      <div className="sidebar-brand">
        <div className="brand-icon"><BrainCircuit size={23} /></div>
        {!isCollapsed && <div className="brand-text"><strong>LAIT</strong></div>}
        <button className="icon-button sidebar-toggle" onClick={onToggle} aria-label="Toggle sidebar">
          {isCollapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
        </button>
        {onMobileClose && (
          <button type="button" className="icon-button mobile-drawer-close" onClick={onMobileClose} aria-label="Close navigation menu">
            <X size={19} />
          </button>
        )}
      </div>

      <button className="new-chat-button" onClick={() => onNavigate('New Chat')}>
        <Plus size={19} />
        {!isCollapsed && <span>New Chat</span>}
      </button>

      <div className="sidebar-section">
        {!isCollapsed && <span className="section-label">WORKSPACE</span>}
        {items.map(({ name, icon: Icon }) => (
          <button
            key={name}
            className={`nav-item ${active === name ? 'nav-active' : ''}`}
            onClick={() => onNavigate(name)}
            title={isCollapsed ? name : undefined}
          >
            <Icon size={19} />
            {!isCollapsed && <span>{name}</span>}
          </button>
        ))}
      </div>

      {!isCollapsed && (
        <div className="sidebar-section recent-section">
          <span className="section-label">RECENT CONVERSATIONS</span>
          {conversations.length ? conversations.map(conversation => (
            <button
              className={`recent-item ${conversation.id === activeConversationId ? 'recent-item-active' : ''}`}
              key={conversation.id}
              onClick={() => onSelectConversation(conversation)}
              title={conversation.title}
            >
              <MessageSquare size={16} /><span>{conversation.title}</span>
            </button>
          )) : <span className="recent-empty">Your conversations will appear here.</span>}
        </div>
      )}

      <div className="sidebar-bottom">
        <button className="nav-item" onClick={() => onNavigate('Settings')}>
          <Settings size={19} />
          {!isCollapsed && <span>Settings</span>}
        </button>
        <button className="nav-item sign-out-item" onClick={onSignOut} title="Sign out">
          <LogOut size={19} />
          {!isCollapsed && <span>Sign out</span>}
        </button>
        <div className="profile-card">
          <div className="avatar">{displayName.charAt(0).toUpperCase()}</div>
          {!isCollapsed && <div className="profile-info"><strong>{displayName}</strong><span>{email}</span></div>}
        </div>
      </div>
    </aside>
  )
}
