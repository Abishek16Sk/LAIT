import { useEffect, useState } from 'react'
import { BrainCircuit, Compass, LoaderCircle, Send, Sparkles, GraduationCap } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { askTutor, createConversation } from '../services/api'
import type { ConversationSummary, LearnerProfile } from '../types/lait'

type VizTurn = {
  role: 'user' | 'assistant'
  text: string
  provider?: string
  teachingMode?: string
  teachingReason?: string
  sources?: Array<{ label: string; url: string | null }>
}

type VisualizerTutorPanelProps = {
  subject: string
  visualizationContext: string
  quickPrompts: Array<{ label: string; prompt: string }>
  profile: LearnerProfile
  onConversationUpdate: (conversation: ConversationSummary) => void
  onStartQuiz: (subject: string) => void
}

function normalizeMath(text: string) {
  return text
    .replace(/\[latex\]([\s\S]*?)\[\/latex\]/gi, (_m, f: string) => `$${f}$`)
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, f: string) => `$$${f}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, f: string) => `$${f}$`)
}

export default function VisualizerTutorPanel({
  subject,
  visualizationContext,
  quickPrompts,
  profile,
  onConversationUpdate,
  onStartQuiz,
}: VisualizerTutorPanelProps) {
  const [turns, setTurns] = useState<VizTurn[]>([])
  const [question, setQuestion] = useState('')
  const [conversationId, setConversationId] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setTurns([])
    setConversationId(null)
    setError('')
  }, [subject])

  const sendToTutor = async (promptText: string) => {
    const trimmed = promptText.trim()
    if (!trimmed || loading) return
    setTurns(prev => [...prev, { role: 'user', text: trimmed }])
    setQuestion('')
    setLoading(true)
    setError('')
    try {
      let targetConversationId = conversationId
      let userMessageId: number | undefined
      if (targetConversationId === null) {
        const created = await createConversation(trimmed)
        targetConversationId = created.conversation.id
        userMessageId = created.user_message_id
        setConversationId(targetConversationId)
        onConversationUpdate(created.conversation)
      }
      const learnerContext = `Learner profile: strongest=${profile.strongest_subject}, focus=${profile.focus_subject}, style=${profile.preferred_learning_style}.`
      const result = await askTutor(
        trimmed,
        subject,
        learnerContext,
        targetConversationId,
        userMessageId,
        visualizationContext,
      )
      setTurns(prev => [
        ...prev,
        {
          role: 'assistant',
          text: result.response,
          provider: result.provider,
          teachingMode: result.teaching_mode,
          teachingReason: result.teaching_reason,
          sources: result.sources,
        },
      ])
      onConversationUpdate(result.conversation)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not reach LAIT tutor.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="viz-tutor-card" aria-label="LAIT">
      <div className="viz-tutor-header">
        <div>
          <span className="header-eyebrow">LAIT</span>
          <h3>Ask LAIT about this live graph</h3>
        </div>
        <button className="secondary-action" onClick={() => onStartQuiz(subject)}>
          <GraduationCap size={15} /> Adaptive {subject.split(' ')[0]} Quiz
        </button>
      </div>

      <div className="viz-context-pill">
        <Compass size={14} />
        <span><strong>Live Graph Context:</strong> {visualizationContext}</span>
      </div>

      <div className="viz-quick-prompts">
        {quickPrompts.map(item => (
          <button
            key={item.label}
            className="secondary-action viz-prompt-chip"
            onClick={() => void sendToTutor(item.prompt)}
            disabled={loading}
          >
            <Sparkles size={13} /> {item.label}
          </button>
        ))}
      </div>

      {turns.length > 0 && (
        <div className="viz-tutor-thread">
          {turns.map((turn, idx) => (
            <div key={idx} className={`viz-turn ${turn.role === 'assistant' ? 'viz-turn-assistant' : 'viz-turn-user'}`}>
              <div className="viz-turn-head">
                {turn.role === 'assistant' ? <BrainCircuit size={15} /> : null}
                <strong>{turn.role === 'assistant' ? 'LAIT' : 'You'}</strong>
                {turn.teachingMode && (
                  <span className="explain-badge">Mode: {turn.teachingMode}</span>
                )}
              </div>
              <div className="markdown-body">
                <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
                  {normalizeMath(turn.text)}
                </ReactMarkdown>
              </div>
              {turn.teachingReason && (
                <p className="explain-rationale">Why this response: {turn.teachingReason}</p>
              )}
              {turn.sources && turn.sources.length > 0 && (
                <div className="retrieved-sources">
                  <span>Study references</span>
                  {turn.sources.map((src, i) => (
                    <a key={`${src.label}-${i}`} href={src.url || undefined} target={src.url ? '_blank' : undefined} rel="noreferrer">
                      {src.label}
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {loading && (
        <div className="assistant-placeholder" role="status">
          <LoaderCircle className="spin" size={16} /> LAIT is preparing your grounded explanation…
        </div>
      )}
      {error && <div className="chat-error" role="alert">{error}</div>}

      <form
        className="viz-tutor-form"
        onSubmit={event => {
          event.preventDefault()
          void sendToTutor(question)
        }}
      >
        <input
          type="text"
          value={question}
          onChange={event => setQuestion(event.target.value)}
          placeholder="Ask about this graph, parameter sensitivity, or a GATE DA intuition…"
          disabled={loading}
          aria-label="Ask AI tutor about this visualization"
        />
        <button type="submit" className="primary-action" disabled={loading || !question.trim()}>
          <Send size={14} /> Ask
        </button>
      </form>
    </section>
  )
}
