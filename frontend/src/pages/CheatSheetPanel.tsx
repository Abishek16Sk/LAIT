import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  Lightbulb,
  LoaderCircle,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import {
  deleteCheatSheet,
  downloadCheatSheetPdf,
  fetchCheatSheets,
  fetchSubjects,
  generateCheatSheet,
} from '../services/api'
import type { CheatSheetItem, CheatSheetTier, LearnerProgress } from '../types/lait'
import { KATEX_OPTIONS, sanitizeMathMarkdown } from '../utils/math'

type SectionTone = 'trap' | 'roadmap' | 'table' | 'blueprint' | 'qa'
type FilterMode = 'all' | 'traps' | 'tables' | 'qa'

type ParsedSection = {
  id: string
  title: string
  tone: SectionTone
  body: string
}

type FlashcardItem = {
  id: string
  question: string
  answer: string
}

function detectSectionTone(title: string, body: string): SectionTone {
  const lower = title.toLowerCase()
  if (/q&a|viva|self-check|rapid|test yourself/.test(lower)) return 'qa'
  if (/trap|bug|mistake|checklist|pitfall|alert|saver|error/.test(lower)) return 'trap'
  if (/matrix|table|comparison|spot|reference/.test(lower) || (/^\|.+\|/m.test(body) && !/roadmap|memory/.test(lower))) {
    return 'table'
  }
  if (/skeleton|blueprint|code|worked|syntax|formula/.test(lower) || /```/.test(body)) return 'blueprint'
  return 'roadmap'
}

function parseCheatSheetSections(markdown: string): ParsedSection[] {
  const normalized = markdown.replace(/\r\n/g, '\n').trim()
  if (!normalized) return []
  const lines = normalized.split('\n')
  const sections: ParsedSection[] = []
  let currentTitle = ''
  let buffer: string[] = []

  const pushCurrent = () => {
    const body = buffer.join('\n').trim()
    if (!currentTitle && !body) return
    const title = currentTitle || 'Personalized Revision Summary'
    sections.push({
      id: `sec-${sections.length}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}`,
      title,
      tone: detectSectionTone(title, body),
      body,
    })
  }

  for (const line of lines) {
    if (line.startsWith('## ')) {
      pushCurrent()
      currentTitle = line.slice(3).trim()
      buffer = []
    } else {
      buffer.push(line)
    }
  }
  pushCurrent()
  return sections
}

function parseFlashcards(body: string): { cards: FlashcardItem[]; remainder: string } {
  const cards: FlashcardItem[] = []
  const otherLines: string[] = []
  for (const rawLine of body.split('\n')) {
    const line = rawLine.trim()
    const match = line.match(
      /^(?:[-*]|\d+\.)?\s*(?:\*\*)?(Q\d+[.:]?)\s*(?:\*\*)?\s*(.+?)\s*(?:\*\*)?(?:Answer|Ans)\s*:?\s*(?:\*\*)?:?\s+(.+)$/i,
    )
    if (match) {
      cards.push({
        id: `qa-${cards.length}`,
        question: `${match[1]} ${match[2].replace(/\*\*/g, '').trim()}`,
        answer: match[3].trim(),
      })
    } else {
      otherLines.push(rawLine)
    }
  }
  return { cards, remainder: otherLines.join('\n').trim() }
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    return extractText((node as { props?: { children?: ReactNode } }).props?.children)
  }
  return ''
}

function CodeBlockWithCopy({ children }: { children: ReactNode }) {
  const [copiedCode, setCopiedCode] = useState(false)
  const rawCode = extractText(children).replace(/\n$/, '')
  return (
    <div className="cheat-code-box">
      <div className="cheat-code-bar">
        <span>Blueprint / Syntax</span>
        <button
          type="button"
          className="cheat-code-copy"
          onClick={() => {
            void navigator.clipboard.writeText(rawCode)
            setCopiedCode(true)
            window.setTimeout(() => setCopiedCode(false), 1600)
          }}
        >
          {copiedCode ? <Check size={13} /> : <Copy size={13} />}
          {copiedCode ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  )
}

function SectionBadge({ tone }: { tone: SectionTone }) {
  if (tone === 'trap') {
    return <span className="cheat-tone-tag cheat-tag-trap"><AlertTriangle size={13} /> Trap Alert</span>
  }
  if (tone === 'table') {
    return <span className="cheat-tone-tag cheat-tag-table"><Table2 size={13} /> Contrast Matrix</span>
  }
  if (tone === 'blueprint') {
    return <span className="cheat-tone-tag cheat-tag-blueprint"><Code2 size={13} /> Blueprint</span>
  }
  if (tone === 'qa') {
    return <span className="cheat-tone-tag cheat-tag-qa"><HelpCircle size={13} /> Self-Check Q&amp;A</span>
  }
  return <span className="cheat-tone-tag cheat-tag-roadmap"><Lightbulb size={13} /> Core &amp; Memory</span>
}

export default function CheatSheetPanel({ progress }: { progress: LearnerProgress | null }) {
  const [subjects, setSubjects] = useState<string[]>([])
  const [subject, setSubject] = useState('All Weak Topics')
  const [tier, setTier] = useState<CheatSheetTier>('auto')
  const [focusNote, setFocusNote] = useState('')
  const [sheets, setSheets] = useState<CheatSheetItem[]>([])
  const [activeSheet, setActiveSheet] = useState<CheatSheetItem | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  const [filterMode, setFilterMode] = useState<FilterMode>('all')
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({})
  const [revealedCards, setRevealedCards] = useState<Record<string, boolean>>({})
  const [reviewedIds, setReviewedIds] = useState<Record<string, boolean>>({})

  useEffect(() => {
    void Promise.all([fetchSubjects(), fetchCheatSheets()])
      .then(([availSubjects, saved]) => {
        setSubjects(availSubjects)
        setSheets(saved.cheat_sheets)
        if (saved.cheat_sheets.length > 0) {
          setActiveSheet(saved.cheat_sheets[0])
        }
      })
      .catch((cause: Error) => setError(cause.message))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!activeSheet) {
      setReviewedIds({})
      return
    }
    try {
      const saved = window.localStorage.getItem(`lait_cheat_reviewed_${activeSheet.id}`)
      setReviewedIds(saved ? (JSON.parse(saved) as Record<string, boolean>) : {})
    } catch {
      setReviewedIds({})
    }
    setCollapsedSections({})
    setRevealedCards({})
    setFilterMode('all')
  }, [activeSheet?.id])

  const sections = useMemo(
    () => (activeSheet ? parseCheatSheetSections(activeSheet.content_markdown) : []),
    [activeSheet],
  )

  const visibleSections = useMemo(() => {
    if (filterMode === 'all') return sections
    if (filterMode === 'traps') return sections.filter(sec => sec.tone === 'trap')
    if (filterMode === 'tables') return sections.filter(sec => sec.tone === 'table' || sec.tone === 'blueprint')
    return sections.filter(sec => sec.tone === 'qa')
  }, [sections, filterMode])

  const reviewedCount = sections.filter(sec => reviewedIds[sec.id]).length
  const reviewPct = sections.length ? Math.round((reviewedCount / sections.length) * 100) : 0

  const toggleReviewed = (secId: string) => {
    if (!activeSheet) return
    setReviewedIds(prev => {
      const next = { ...prev, [secId]: !prev[secId] }
      try {
        window.localStorage.setItem(`lait_cheat_reviewed_${activeSheet.id}`, JSON.stringify(next))
      } catch {
        // Ignore storage quota errors
      }
      return next
    })
  }

  const toggleAllCollapsed = (collapse: boolean) => {
    const next: Record<string, boolean> = {}
    sections.forEach(sec => { next[sec.id] = collapse })
    setCollapsedSections(next)
  }

  const toggleAllAnswers = (reveal: boolean) => {
    const next: Record<string, boolean> = {}
    sections.forEach(sec => {
      if (sec.tone === 'qa') {
        const { cards } = parseFlashcards(sec.body)
        cards.forEach(card => { next[`${sec.id}-${card.id}`] = reveal })
      }
    })
    setRevealedCards(next)
  }

  const handleGenerate = async () => {
    if (generating) return
    setGenerating(true)
    setError('')
    try {
      const res = await generateCheatSheet({
        subject,
        learnerTier: tier,
        focusNote,
      })
      const created = res.cheat_sheet
      setSheets(prev => [created, ...prev.filter(item => item.id !== created.id)])
      setActiveSheet(created)
      setFocusNote('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not generate personalized cheat sheet.')
    } finally {
      setGenerating(false)
    }
  }

  const handleDownloadPdf = async () => {
    if (!activeSheet || downloading) return
    setDownloading(true)
    setError('')
    try {
      const cleanName = activeSheet.subject.replace(/[^a-zA-Z0-9_-]+/g, '_')
      await downloadCheatSheetPdf(activeSheet.id, `${cleanName}_cheat_sheet.pdf`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'PDF download failed.')
    } finally {
      setDownloading(false)
    }
  }

  const handleCopy = async () => {
    if (!activeSheet) return
    await navigator.clipboard.writeText(activeSheet.content_markdown)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  const handleDelete = async (sheetId: number) => {
    try {
      await deleteCheatSheet(sheetId)
      setSheets(prev => {
        const remaining = prev.filter(item => item.id !== sheetId)
        if (activeSheet?.id === sheetId) {
          setActiveSheet(remaining[0] ?? null)
        }
        return remaining
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete cheat sheet.')
    }
  }

  const readiness = progress?.learner_model.exam_readiness

  return (
    <section className="practice-page cheat-sheet-page">
      <div className="practice-heading">
        <div>
          <span className="header-eyebrow">BKT + RASCH IRT PERSONALIZED SURVIVAL SHEETS</span>
          <h1>Cheat Sheet Studio</h1>
          <p>Color-coded, boxed revision blueprints adapted to your BKT weak topics, Rasch IRT ability, and exam tier—with interactive Q&amp;A flashcards and styled PDF export.</p>
        </div>
      </div>

      {readiness && (
        <div className="adaptive-banner">
          <span className="diff-pill diff-medium">{readiness.archetype_label.toUpperCase()}</span>
          <span>
            Exam readiness: <strong>{readiness.score}/100</strong> ({readiness.band}) ·{' '}
            {progress?.learner_model.irt.learner_status === 'ready'
              ? `Rasch IRT θ = ${progress.learner_model.irt.theta}`
              : 'BKT topic mastery active'}
          </span>
        </div>
      )}

      <article className="cheat-builder-card">
        <div className="cheat-builder-grid">
          <label className="subject-select-label">
            <span>Target Subject</span>
            <select value={subject} onChange={e => setSubject(e.target.value)}>
              <option value="All Weak Topics">All Weak Topics (BKT Auto-Focus)</option>
              {subjects.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="subject-select-label">
            <span>Student Adaptation Tier</span>
            <select value={tier} onChange={e => setTier(e.target.value as CheatSheetTier)}>
              <option value="auto">Auto (Adapt via BKT + IRT)</option>
              <option value="foundation_builder">Foundation Builder (Intuition + Steps)</option>
              <option value="balanced_consolidator">Balanced Consolidator (Formulas + Patterns)</option>
              <option value="gate_sprinter">GATE Sprinter (Rapid Shortcuts + Traps)</option>
            </select>
          </label>
          <label className="subject-select-label cheat-note-field">
            <span>Custom Focus (optional)</span>
            <input
              type="text"
              value={focusNote}
              onChange={e => setFocusNote(e.target.value)}
              placeholder="e.g., Normal distribution intervals & Bayes theorem traps"
              maxLength={400}
            />
          </label>
        </div>
        <button className="primary-action" onClick={() => void handleGenerate()} disabled={generating}>
          {generating ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
          {generating ? 'Building Interactive Cheat Sheet…' : 'Generate Personalized Cheat Sheet'}
        </button>
      </article>

      {error && <div className="practice-error" role="alert">{error}</div>}

      {loading ? (
        <div className="practice-loading"><LoaderCircle className="spin" /> Loading saved cheat sheets…</div>
      ) : (
        <div className="cheat-workspace-grid">
          <aside className="cheat-history-card">
            <span className="header-eyebrow">SAVED SHEETS ({sheets.length})</span>
            {sheets.length === 0 ? (
              <p className="cheat-empty-note">Generate your first boxed BKT + IRT survival sheet above.</p>
            ) : (
              <div className="cheat-history-list">
                {sheets.map(item => (
                  <div
                    key={item.id}
                    className={`cheat-history-item ${activeSheet?.id === item.id ? 'cheat-history-active' : ''}`}
                  >
                    <button
                      type="button"
                      className="cheat-history-select"
                      onClick={() => setActiveSheet(item)}
                    >
                      <FileText size={15} />
                      <div>
                        <strong>{item.title}</strong>
                        <span>{new Date(item.created_at).toLocaleDateString()}</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="icon-button cheat-delete-btn"
                      onClick={() => void handleDelete(item.id)}
                      aria-label={`Delete ${item.title}`}
                      title="Delete cheat sheet"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </aside>

          <article className="cheat-viewer-card">
            {activeSheet ? (
              <>
                <div className="cheat-hero-banner">
                  <div className="cheat-hero-copy">
                    <div className="cheat-hero-pills">
                      <span className="cheat-tier-pill">{activeSheet.metadata?.tier_label || activeSheet.learner_tier}</span>
                      <span className="cheat-subject-pill">{activeSheet.subject}</span>
                    </div>
                    <h2>{activeSheet.title}</h2>
                    <p className="cheat-hero-subtitle">
                      Adaptive Blueprint • Trap Checklist • Contrast Matrix • Memory Hacks • Self-Check Q&amp;A
                    </p>
                    {activeSheet.metadata?.tier_reason && (
                      <p className="cheat-reason">{activeSheet.metadata.tier_reason}</p>
                    )}
                  </div>
                  <div className="cheat-viewer-actions">
                    <button type="button" className="secondary-action" onClick={() => void handleCopy()}>
                      <Copy size={15} /> {copied ? 'Copied!' : 'Copy'}
                    </button>
                    <button type="button" className="primary-action" onClick={() => void handleDownloadPdf()} disabled={downloading}>
                      {downloading ? <LoaderCircle className="spin" size={15} /> : <Download size={15} />}
                      Download PDF
                    </button>
                  </div>
                </div>

                {sections.length > 0 && (
                  <div className="cheat-interactive-bar">
                    <div className="cheat-review-progress">
                      <span>{reviewedCount} / {sections.length} boxes reviewed ({reviewPct}%)</span>
                      <div className="cheat-review-track"><i style={{ width: `${reviewPct}%` }} /></div>
                    </div>
                    <div className="cheat-filter-pills">
                      {(
                        [
                          ['all', 'All Boxes'],
                          ['traps', 'Traps & Alerts'],
                          ['tables', 'Tables & Blueprints'],
                          ['qa', 'Flashcard Q&A'],
                        ] as Array<[FilterMode, string]>
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={`cheat-filter-btn ${filterMode === key ? 'cheat-filter-active' : ''}`}
                          onClick={() => setFilterMode(key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="cheat-quick-controls">
                      <button type="button" className="cheat-mini-btn" onClick={() => toggleAllCollapsed(false)}>
                        Expand All
                      </button>
                      <button type="button" className="cheat-mini-btn" onClick={() => toggleAllCollapsed(true)}>
                        Collapse All
                      </button>
                      {sections.some(sec => sec.tone === 'qa') && (
                        <>
                          <button type="button" className="cheat-mini-btn" onClick={() => toggleAllAnswers(true)}>
                            <Eye size={13} /> Reveal Q&amp;As
                          </button>
                          <button type="button" className="cheat-mini-btn" onClick={() => toggleAllAnswers(false)}>
                            <EyeOff size={13} /> Hide Q&amp;As
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                <div className="cheat-sections-stack">
                  {(visibleSections.length > 0 ? visibleSections : sections).map(section => {
                    const isCollapsed = Boolean(collapsedSections[section.id])
                    const isReviewed = Boolean(reviewedIds[section.id])
                    const qaData = section.tone === 'qa' ? parseFlashcards(section.body) : null

                    return (
                      <section
                        key={section.id}
                        className={`cheat-box cheat-box-${section.tone} ${isReviewed ? 'cheat-box-reviewed' : ''}`}
                      >
                        <header className="cheat-box-header">
                          <div className="cheat-box-title-wrap">
                            <SectionBadge tone={section.tone} />
                            <h3>{section.title}</h3>
                          </div>
                          <div className="cheat-box-controls">
                            <button
                              type="button"
                              className={`cheat-review-toggle ${isReviewed ? 'cheat-review-done' : ''}`}
                              onClick={() => toggleReviewed(section.id)}
                              aria-pressed={isReviewed}
                            >
                              <CheckCircle2 size={15} />
                              {isReviewed ? 'Reviewed' : 'Mark done'}
                            </button>
                            <button
                              type="button"
                              className="cheat-collapse-btn"
                              onClick={() => setCollapsedSections(prev => ({ ...prev, [section.id]: !prev[section.id] }))}
                              aria-label={isCollapsed ? `Expand ${section.title}` : `Collapse ${section.title}`}
                            >
                              {isCollapsed ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
                            </button>
                          </div>
                        </header>

                        {!isCollapsed && (
                          <div className="cheat-box-body markdown-body cheat-markdown-body">
                            {qaData && qaData.cards.length > 0 && (
                              <div className="cheat-qa-grid">
                                {qaData.cards.map(card => {
                                  const key = `${section.id}-${card.id}`
                                  const open = Boolean(revealedCards[key])
                                  return (
                                    <div key={card.id} className={`cheat-qa-card ${open ? 'cheat-qa-open' : ''}`}>
                                      <button
                                        type="button"
                                        className="cheat-qa-trigger"
                                        onClick={() => setRevealedCards(prev => ({ ...prev, [key]: !prev[key] }))}
                                        aria-expanded={open}
                                      >
                                        <span className="cheat-qa-question">
                                          <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}>
                                            {sanitizeMathMarkdown(card.question)}
                                          </ReactMarkdown>
                                        </span>
                                        <span className="cheat-qa-pill">
                                          {open ? 'Hide Answer' : 'Tap to Reveal'}
                                        </span>
                                      </button>
                                      {open && (
                                        <div className="cheat-qa-answer">
                                          <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}>
                                            {sanitizeMathMarkdown(card.answer)}
                                          </ReactMarkdown>
                                        </div>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            )}

                            {(qaData ? qaData.remainder : section.body) && (
                              <ReactMarkdown
                                remarkPlugins={[remarkGfm, remarkMath]}
                                rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}
                                components={{
                                  pre: ({ children }) => <CodeBlockWithCopy>{children}</CodeBlockWithCopy>,
                                  table: ({ children }) => (
                                    <div className="cheat-table-wrap">
                                      <table className="cheat-contrast-table">{children}</table>
                                    </div>
                                  ),
                                  blockquote: ({ children }) => (
                                    <div className="cheat-memory-callout">{children}</div>
                                  ),
                                }}
                              >
                                {sanitizeMathMarkdown(qaData ? qaData.remainder : section.body)}
                              </ReactMarkdown>
                            )}
                          </div>
                        )}
                      </section>
                    )
                  })}
                </div>

                {activeSheet.sources && activeSheet.sources.length > 0 && (
                  <div className="retrieved-sources">
                    <span>Grounded references</span>
                    {activeSheet.sources.map((src, i) => (
                      <a key={`${src.label}-${i}`} href={src.url || undefined} target={src.url ? '_blank' : undefined} rel="noreferrer">
                        {src.label}
                      </a>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="practice-empty">
                Select a saved cheat sheet or click <strong>Generate Personalized Cheat Sheet</strong> to build one from your BKT &amp; Rasch IRT history.
              </div>
            )}
          </article>
        </div>
      )}
    </section>
  )
}
