
import {
  BrainCircuit,
  Plus,
  MessageSquare,
  BookOpen,
  ChartNoAxesCombined,
  History,
  Settings,
  PanelLeftClose,
  GraduationCap,
  LogOut,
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
}

export default function Sidebar({ active, onNavigate, collapsed, onToggle, displayName, email, onSignOut, conversations, activeConversationId, onSelectConversation }: SidebarProps) {
  const items = [
    { name: 'My Learning', icon: BookOpen },
    { name: 'Practice Questions', icon: GraduationCap },
    { name: 'Assessments', icon: ChartNoAxesCombined },
    { name: 'History', icon: History }
  ]

  return (
    <aside className={`sidebar ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <div className="sidebar-brand">
        <div className="brand-icon"><BrainCircuit size={23} /></div>
        {!collapsed && <div className="brand-text"><strong>LAIT</strong></div>}
        <button className="icon-button sidebar-toggle" onClick={onToggle} aria-label="Toggle sidebar">
          {collapsed ? <PanelLeftClose size={19} /> : <PanelLeftClose size={19} />}
        </button>
      </div>

      <button className="new-chat-button" onClick={() => onNavigate('New Chat')}>
        <Plus size={19} />
        {!collapsed && <span>New Chat</span>}
      </button>

      <div className="sidebar-section">
        {!collapsed && <span className="section-label">WORKSPACE</span>}
        {items.map(({ name, icon: Icon }) => (
          <button
            key={name}
            className={`nav-item ${active === name ? 'nav-active' : ''}`}
            onClick={() => onNavigate(name)}
            title={collapsed ? name : undefined}
          >
            <Icon size={19} />
            {!collapsed && <span>{name}</span>}
          </button>
        ))}
      </div>

      {!collapsed && (
        <div className="sidebar-section recent-section">
          <span className="section-label">RECENT CONVERSATIONS</span>
          {conversations.length ? conversations.map(conversation => <button
            className={`recent-item ${conversation.id === activeConversationId ? 'recent-item-active' : ''}`}
            key={conversation.id}
            onClick={() => onSelectConversation(conversation)}
            title={conversation.title}
          >
            <MessageSquare size={16} /><span>{conversation.title}</span>
          </button>) : <span className="recent-empty">Your conversations will appear here.</span>}
        </div>
      )}

      <div className="sidebar-bottom">
        <button className="nav-item" onClick={() => onNavigate('Settings')}>
          <Settings size={19} />
          {!collapsed && <span>Settings</span>}
        </button>
        <button className="nav-item sign-out-item" onClick={onSignOut} title="Sign out">
          <LogOut size={19} />
          {!collapsed && <span>Sign out</span>}
        </button>
        <div className="profile-card">
          <div className="avatar">{displayName.charAt(0).toUpperCase()}</div>
          {!collapsed && <div className="profile-info"><strong>{displayName}</strong><span>{email}</span></div>}
        </div>
      </div>
    </aside>
  )
}
