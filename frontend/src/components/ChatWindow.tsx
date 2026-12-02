import { useState } from 'react'
import { BrainCircuit, BookOpen, Target, GraduationCap, LoaderCircle, Volume2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import ChatInput from './ChatInput'
import { askTutor } from '../services/api'
import type { LearnerProfile } from '../types/lait'

type ChatMessage = {
  role: 'user' | 'assistant'
  text: string
  sources?: Array<{ label: string; url: string | null }>
}

type ChatWindowProps = {
  page: string
  onNavigate: (page: string) => void
  profile: LearnerProfile
}

function renderableMath(text: string) {
  return text.replace(/\[latex\]([\s\S]*?)\[\/latex\]/gi, (_match, formula: string) => `$${formula}$`)
}

export default function ChatWindow({ page, onNavigate, profile }: ChatWindowProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  const sendMessage = async (message: string) => {
    if (sending) return
    setMessages((previous) => [...previous, { role: 'user', text: message }])
    setSending(true)
    setError('')
    try {
      const learnerContext = `Learner's strongest subject: ${profile.strongest_subject}. Current focus: ${profile.focus_subject}. Preferred style: ${profile.preferred_learning_style}. Weekly study target: ${profile.weekly_study_hours} hours.`
      const response = await askTutor(message, profile.focus_subject, learnerContext)
      setMessages((previous) => [...previous, { role: 'assistant', text: response.response, sources: response.sources }])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'LAIT could not reach Gemini.')
    } finally {
      setSending(false)
    }
  }

  const suggestions: Array<{ icon: LucideIcon; title: string; description: string; prompt?: string; action?: string }> = [
    { icon: BookOpen, title: 'Study a concept', description: 'Understand difficult topics step by step', prompt: 'Help me understand a difficult GATE DA concept.' },
    { icon: Target, title: 'Practice GATE DA', description: 'Test your knowledge with questions', action: 'Practice Questions' },
    { icon: GraduationCap, title: 'Revise a topic', description: 'Strengthen your understanding', prompt: 'Help me revise Linear Algebra.' },
  ]

  return <main className="chat-main">
    <header className="chat-header">
      <div>
        <span className="header-eyebrow">YOUR PERSONAL LEARNING SPACE</span>
        <h2>{page === 'New Chat' ? 'New conversation' : page}</h2>
      </div>
      <div className="online-status"><span /> Gemini · LAIT question retrieval</div>
    </header>

    <div className="conversation-area">
      {messages.length === 0 ? <div className="welcome-content">
        <div className="welcome-icon"><BrainCircuit size={36} /></div>
        <div className="welcome-heading">
          <span className="welcome-greeting">HELLO, LEARNER</span>
          <h1>What shall we <span>learn today?</span></h1>
          <p>Your learning companion for GATE DA.</p>
        </div>
        <div className="suggestion-grid">
          {suggestions.map(({ icon: Icon, title, description, prompt, action }) => (
            <button className="suggestion-card" key={title} onClick={() => action ? onNavigate(action) : prompt && void sendMessage(prompt)}>
              <div className="suggestion-icon"><Icon size={20} /></div>
              <strong>{title}</strong>
              <span>{description}</span>
            </button>
          ))}
        </div>
      </div> : <div className="message-list">
        {messages.map((message, index) => <div className={`message-row ${message.role === 'assistant' ? 'assistant-message' : ''}`} key={`${message.role}-${index}`}>
          <div className="message-avatar">{message.role === 'assistant' ? <BrainCircuit size={18} /> : 'A'}</div>
          <div className="message-content">
            <strong>{message.role === 'assistant' ? 'LAIT · Gemini' : 'You'}</strong>
            <div className="markdown-body">
              <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>{renderableMath(message.text)}</ReactMarkdown>
            </div>
            {message.role === 'assistant' && <button className="speak-response" onClick={() => {
              window.speechSynthesis?.cancel()
              if ('speechSynthesis' in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(message.text))
            }} aria-label="Read response aloud"><Volume2 size={15} /> Read aloud</button>}
            {message.sources && message.sources.length > 0 && <div className="retrieved-sources">
              <span>Study references</span>
              {message.sources.map((source, sourceIndex) => <a key={`${source.label}-${sourceIndex}`} href={source.url || undefined} target={source.url ? '_blank' : undefined} rel="noreferrer">
                {source.label}
              </a>)}
            </div>}
          </div>
        </div>)}
        {sending && <div className="assistant-placeholder"><LoaderCircle className="spin" size={19} /><span>Gemini is thinking…</span></div>}
      </div>}
      {error && <div className="chat-error" role="alert">{error}</div>}
    </div>

    <ChatInput onSend={(message) => void sendMessage(message)} disabled={sending} />
  </main>
}
