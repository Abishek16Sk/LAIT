import { useEffect, useRef, useState } from 'react'
import { BrainCircuit, BookOpen, Target, GraduationCap, LoaderCircle, Square, Volume2, ChartNoAxesCombined } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import ChatInput from './ChatInput'
import { askTutor, createConversation, fetchConversationMessages } from '../services/api'
import { speakLaitText, stopLaitVoice } from '../services/speech'
import type { ConversationSummary, LearnerProfile } from '../types/lait'
import { KATEX_OPTIONS, sanitizeMathMarkdown } from '../utils/math'

type ChatMessage = {
  role: 'user' | 'assistant'
  text: string
  teachingMode?: string
  teachingReason?: string
  sources?: Array<{ label: string; url: string | null }>
  id?: number
}

type ChatWindowProps = {
  page: string
  onNavigate: (page: string) => void
  profile: LearnerProfile
  conversationId: number | null
  onConversationUpdate: (conversation: ConversationSummary) => void
}

function renderableMath(text: string) {
  return sanitizeMathMarkdown(text)
}

export default function ChatWindow({ page, onNavigate, profile, conversationId, onConversationUpdate }: ChatWindowProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [sending, setSending] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [error, setError] = useState('')
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null)
  const [speechState, setSpeechState] = useState<'idle' | 'loading' | 'playing'>('idle')
  const skipLoadId = useRef<number | null>(null)
  const conversationIdRef = useRef<number | null>(conversationId)
  const requestSeqRef = useRef(0)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    conversationIdRef.current = conversationId
  }, [conversationId])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  useEffect(() => () => {
    stopLaitVoice()
  }, [])

  useEffect(() => {
    stopLaitVoice()
    setSpeakingIndex(null)
    setSpeechState('idle')
    setError('')
    if (conversationId === null) {
      setMessages([])
      setLoadingHistory(false)
      return
    }
    if (skipLoadId.current === conversationId) {
      skipLoadId.current = null
      return
    }
    let active = true
    setLoadingHistory(true)
    void fetchConversationMessages(conversationId)
      .then(result => {
        if (!active) return
        setMessages(result.messages.map(item => ({ id: item.id, role: item.role, text: item.content, sources: item.sources })))
        onConversationUpdate(result.conversation)
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : 'Chat history could not be loaded.')
      })
      .finally(() => { if (active) setLoadingHistory(false) })
    return () => { active = false }
  }, [conversationId])

  const sendMessage = async (
    message: string,
    options?: { liveVoice?: boolean },
  ): Promise<{ text: string; spoken?: string } | undefined> => {
    const isLiveVoice = Boolean(options?.liveVoice)
    if (sending && !isLiveVoice) return undefined
    const reqSeq = ++requestSeqRef.current
    setMessages((previous) => [...previous, { role: 'user', text: message }])
    setSending(true)
    setError('')
    try {
      let targetConversationId = conversationIdRef.current
      let userMessageId: number | undefined
      if (targetConversationId === null) {
        const created = await createConversation(message)
        targetConversationId = created.conversation.id
        conversationIdRef.current = targetConversationId
        userMessageId = created.user_message_id
        skipLoadId.current = targetConversationId
        onConversationUpdate(created.conversation)
      }
      const learnerContext = `Learner's strongest subject: ${profile.strongest_subject}. Current focus: ${profile.focus_subject}. Preferred style: ${profile.preferred_learning_style}. Weekly study target: ${profile.weekly_study_hours} hours.`
      const response = await askTutor(
        message,
        undefined,
        learnerContext,
        targetConversationId,
        userMessageId,
        undefined,
        isLiveVoice,
      )
      setMessages((previous) => [...previous, {
        role: 'assistant',
        text: response.response,
        teachingMode: response.teaching_mode,
        teachingReason: response.teaching_reason,
        sources: response.sources,
      }])
      onConversationUpdate(response.conversation)
      if (reqSeq !== requestSeqRef.current) return undefined
      return { text: response.response, spoken: response.spoken_response }
    } catch (cause) {
      if (reqSeq === requestSeqRef.current) {
        setError(cause instanceof Error ? cause.message : 'LAIT tutor is unavailable.')
      }
      return undefined
    } finally {
      if (reqSeq === requestSeqRef.current) {
        setSending(false)
      }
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
      <div className="chat-header-actions">
        <button className="secondary-action visualizer-launch" onClick={() => onNavigate('Visual Lab')}><ChartNoAxesCombined size={15} /> Visual Lab</button>
        <div className="online-status"><span /> LAIT tutor</div>
      </div>
    </header>

    <div className="conversation-area">
      {loadingHistory ? <div className="practice-loading"><LoaderCircle className="spin" /> Loading conversation…</div> : messages.length === 0 ? <div className="welcome-content">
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
          <div className="message-avatar">{message.role === 'assistant' ? <BrainCircuit size={18} /> : (profile.display_name.charAt(0).toUpperCase() || 'L')}</div>
          <div className="message-content">
            <div className="message-author-row">
              <strong>{message.role === 'assistant' ? 'LAIT' : 'You'}</strong>
              {message.teachingMode && <span className="explain-badge">Mode: {message.teachingMode}</span>}
            </div>
            <div className="markdown-body">
              <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}>{renderableMath(message.text)}</ReactMarkdown>
            </div>
            {message.teachingReason && <p className="explain-rationale">Why this response: {message.teachingReason}</p>}
            {message.role === 'assistant' && (() => {
              const isThisSpeaking = speakingIndex === index && speechState !== 'idle'
              const isLoading = speakingIndex === index && speechState === 'loading'
              const isPlaying = speakingIndex === index && speechState === 'playing'
              return (
                <button
                  type="button"
                  className={`speak-response ${isThisSpeaking ? 'speak-response-active' : ''}`}
                  onClick={() => {
                    if (isThisSpeaking) {
                      stopLaitVoice()
                      setSpeakingIndex(null)
                      setSpeechState('idle')
                      return
                    }
                    setError('')
                    setSpeakingIndex(index)
                    setSpeechState('loading')
                    void speakLaitText(message.text, {
                      onStart: () => {
                        setSpeakingIndex(index)
                        setSpeechState('playing')
                      },
                      onEnd: () => {
                        setSpeakingIndex(prev => (prev === index ? null : prev))
                        setSpeechState('idle')
                      },
                      onError: (msg) => {
                        setSpeakingIndex(prev => (prev === index ? null : prev))
                        setSpeechState('idle')
                        setError(msg)
                      },
                    })
                  }}
                  aria-label={isPlaying ? 'Stop LAIT voice' : 'Read response aloud with LAIT voice'}
                >
                  {isLoading
                    ? <><LoaderCircle className="spin" size={15} /> Loading LAIT voice…</>
                    : isPlaying
                      ? <><Square size={14} /> Stop audio</>
                      : <><Volume2 size={15} /> Read aloud</>}
                </button>
              )
            })()}
            {message.sources && message.sources.length > 0 && <div className="retrieved-sources">
              <span>Study references</span>
              {message.sources.map((source, sourceIndex) => <a key={`${source.label}-${sourceIndex}`} href={source.url || undefined} target={source.url ? '_blank' : undefined} rel="noreferrer">
                {source.label}
              </a>)}
            </div>}
          </div>
        </div>)}
        {sending && <div className="assistant-placeholder" role="status" aria-label="LAIT is responding"><LoaderCircle className="spin" size={19} /></div>}
        <div ref={messagesEndRef} />
      </div>}
      {error && <div className="chat-error" role="alert">{error}</div>}
    </div>

    <ChatInput onSend={sendMessage} disabled={sending} />
  </main>
}
