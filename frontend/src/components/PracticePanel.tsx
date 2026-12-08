import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Award, Check, LoaderCircle, Send, Sparkles } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { fetchAdaptiveQuestions, fetchQuestions, fetchSubjects, requestQuestionExplanation, requestReasoningFeedback, submitAnswer } from '../services/api'
import type { AnswerResult, Question, QuestionDifficulty } from '../types/lait'
import MathText from './MathText'

type PracticeDifficultyMode = 'adaptive' | 'all' | 'easy' | 'medium' | 'hard'

function optionText(option: string | { text?: string; label?: string }) {
  return typeof option === 'string' ? option : option.text ?? option.label ?? ''
}

function normalizeMath(text: string) {
  return text
    .replace(/\[latex\]([\s\S]*?)\[\/latex\]/gi, (_m, f: string) => `$${f}$`)
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, f: string) => `$$${f}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, f: string) => `$${f}$`)
}

export default function PracticePanel({ onAttempt }: { onAttempt: () => void }) {
  const [subjects, setSubjects] = useState<string[]>([])
  const [subject, setSubject] = useState('')
  const [difficultyMode, setDifficultyMode] = useState<PracticeDifficultyMode>('adaptive')
  const [adaptiveTarget, setAdaptiveTarget] = useState<QuestionDifficulty>('medium')
  const [streak, setStreak] = useState(0)
  const [adaptiveNotice, setAdaptiveNotice] = useState('')
  const [allSubjectQuestions, setAllSubjectQuestions] = useState<Question[]>([])
  const [position, setPosition] = useState(0)
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [selectedIndices, setSelectedIndices] = useState<number[]>([])
  const [numericValue, setNumericValue] = useState('')
  const [reasoning, setReasoning] = useState('')
  const [result, setResult] = useState<AnswerResult | null>(null)
  const [feedback, setFeedback] = useState('')
  const [generatedExplanation, setGeneratedExplanation] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [feedbackLoading, setFeedbackLoading] = useState(false)
  const [error, setError] = useState('')
  const [attemptedIds, setAttemptedIds] = useState<number[]>([])
  const questionStartedAt = useRef(Date.now())

  useEffect(() => {
    questionStartedAt.current = Date.now()
    fetchSubjects()
      .then((items) => {
        setSubjects(items)
        setSubject(items[0] ?? '')
        if (!items.length) setLoading(false)
      })
      .catch((cause: Error) => setError(cause.message))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!subject) return
    setLoading(true)
    setError('')
    setAllSubjectQuestions([])
    setStreak(0)
    setAdaptiveNotice('')
    Promise.all([
      fetchQuestions(subject),
      fetchAdaptiveQuestions({ subject, difficulty: 'auto', count: 10, focusWeak: true }).catch(() => null),
    ])
      .then(([items, adaptiveMeta]) => {
        setAllSubjectQuestions(items)
        if (adaptiveMeta) {
          setAdaptiveTarget(adaptiveMeta.recommended_difficulty)
          setAdaptiveNotice(adaptiveMeta.adaptation_reason)
        }
        setPosition(0)
      })
      .catch((cause: Error) => setError(cause.message))
      .finally(() => setLoading(false))
  }, [subject])

  const questions = useMemo(() => {
    if (difficultyMode === 'all') return allSubjectQuestions
    const target = difficultyMode === 'adaptive' ? adaptiveTarget : difficultyMode
    const matching = allSubjectQuestions.filter(q => (q.effective_difficulty ?? 'medium') === target)
    return matching.length ? matching : allSubjectQuestions
  }, [adaptiveTarget, allSubjectQuestions, difficultyMode])

  useEffect(() => {
    if (position >= questions.length && questions.length > 0) {
      setPosition(0)
    }
  }, [position, questions.length])

  const question = questions[position]
  const selection = useMemo(() => (question ? `${question.subject}:${question.id}` : ''), [question])

  useEffect(() => {
    questionStartedAt.current = Date.now()
    setSelectedIndex(null)
    setSelectedIndices([])
    setNumericValue('')
    setReasoning('')
    setResult(null)
    setFeedback('')
    setGeneratedExplanation('')
  }, [selection])

  const changeQuestion = (next: number) => {
    setPosition(Math.max(0, Math.min(next, questions.length - 1)))
  }

  const jumpToDifficulty = (target: QuestionDifficulty, message: string) => {
    setDifficultyMode('adaptive')
    setAdaptiveTarget(target)
    setAdaptiveNotice(message)
    const pool = allSubjectQuestions.filter(q => (q.effective_difficulty ?? 'medium') === target)
    const list = pool.length ? pool : allSubjectQuestions
    const nextIdx = list.findIndex(q => !attemptedIds.includes(q.id))
    setPosition(nextIdx >= 0 ? nextIdx : 0)
  }

  const handleSubmit = async () => {
    if (!question) return
    const answer: Record<string, unknown> = {}
    if (question.question_type === 'MCQ' && selectedIndex !== null) answer.index = selectedIndex
    if (question.question_type === 'MSQ' && selectedIndices.length) answer.indices = selectedIndices
    if (question.question_type === 'NAT' && numericValue.trim()) answer.value = Number(numericValue)
    if (Object.keys(answer).length === 0 || (question.question_type === 'NAT' && !Number.isFinite(Number(numericValue)))) {
      setError('Enter or select an answer before submitting.')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const answerResult = await submitAnswer(question.id, answer, Math.round((Date.now() - questionStartedAt.current) / 1000))
      setResult(answerResult)
      setAttemptedIds(prev => (prev.includes(question.id) ? prev : [...prev, question.id]))
      if (difficultyMode === 'adaptive') {
        if (answerResult.is_correct) {
          const nextStreak = streak + 1
          setStreak(nextStreak)
          if (nextStreak >= 2 && adaptiveTarget !== 'hard') {
            const nextDiff: QuestionDifficulty = adaptiveTarget === 'easy' ? 'medium' : 'hard'
            setAdaptiveTarget(nextDiff)
            setAdaptiveNotice(`Kudos! ${nextStreak} correct in a row — stepping up to ${nextDiff.toUpperCase()} difficulty.`)
          } else {
            setAdaptiveNotice(`Nice job! Current adaptive streak: ${nextStreak} (${adaptiveTarget.toUpperCase()}).`)
          }
        } else {
          setStreak(0)
          const nextDiff: QuestionDifficulty = adaptiveTarget === 'hard' ? 'medium' : 'easy'
          setAdaptiveTarget(nextDiff)
          setAdaptiveNotice(`Keep going! Adapting down to ${nextDiff.toUpperCase()} questions to strengthen this concept.`)
        }
      }
      onAttempt()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Answer submission failed.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleFeedback = async () => {
    if (!question || !reasoning.trim()) return
    setFeedbackLoading(true)
    setError('')
    try {
      const response = await requestReasoningFeedback(question.id, reasoning.trim())
      setFeedback(response.feedback)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'LAIT could not prepare feedback.')
    } finally {
      setFeedbackLoading(false)
    }
  }

  const handleGeneratedExplanation = async () => {
    if (!question) return
    setFeedbackLoading(true)
    setError('')
    try {
      const response = await requestQuestionExplanation(question.id)
      setGeneratedExplanation(response.explanation)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not generate an explanation.')
    } finally {
      setFeedbackLoading(false)
    }
  }

  const correctAnswer = () => {
    if (!question || !result) return ''
    if (result.correct_answer.index !== undefined) return optionText(question.options?.[result.correct_answer.index] ?? '')
    if (result.correct_answer.indices) return result.correct_answer.indices.map((index) => optionText(question.options?.[index] ?? '')).join(', ')
    if (result.correct_answer.min !== undefined) return result.correct_answer.min === result.correct_answer.max
      ? String(result.correct_answer.min)
      : `${result.correct_answer.min} to ${result.correct_answer.max}`
    return ''
  }

  return (
    <section className="practice-page">
      <div className="practice-heading">
        <div>
          <span className="header-eyebrow">GATE DA ADAPTIVE PRACTICE</span>
          <h1>Practice questions</h1>
          <p>Answer-key scoring with adaptive difficulty and saved learner progress.</p>
        </div>
        <div className="practice-filters">
          <label className="subject-select-label">
            <span>Subject</span>
            <select value={subject} onChange={(event) => setSubject(event.target.value)} disabled={!subjects.length}>
              {subjects.map((item) => <option value={item} key={item}>{item}</option>)}
            </select>
          </label>
          <label className="subject-select-label">
            <span>Difficulty</span>
            <select value={difficultyMode} onChange={(event) => setDifficultyMode(event.target.value as PracticeDifficultyMode)}>
              <option value="adaptive">Adaptive ({adaptiveTarget})</option>
              <option value="all">All difficulties</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </label>
        </div>
      </div>

      {difficultyMode === 'adaptive' && adaptiveNotice && (
        <div className="adaptive-banner">
          <span className={`diff-pill diff-${adaptiveTarget}`}>{adaptiveTarget.toUpperCase()}</span>
          <span>{adaptiveNotice}</span>
        </div>
      )}

      {error && <div className="practice-error" role="alert">{error}</div>}
      {loading ? (
        <div className="practice-loading"><LoaderCircle className="spin" /> Loading questions…</div>
      ) : question ? (
        <article className="question-card">
          <div className="question-meta">
            <span>{question.subject}{question.topic ? ` · ${question.topic}` : ''}</span>
            <span className={`diff-pill diff-${question.effective_difficulty ?? 'medium'}`}>
              {(question.effective_difficulty ?? 'medium').toUpperCase()}
            </span>
            <span>{question.question_type} · {question.marks} mark{question.marks === 1 ? '' : 's'}</span>
            <span>{position + 1} / {questions.length}</span>
          </div>
          <div className="question-text"><MathText text={question.question_text} /></div>

          {question.question_type === 'NAT' ? (
            <label className="nat-answer">
              <span>Numerical answer</span>
              <input type="number" value={numericValue} onChange={(event) => setNumericValue(event.target.value)} disabled={!!result} step="any" />
            </label>
          ) : (
            <div className="answer-options">
              {question.options?.map((option, index) => {
                const checked = question.question_type === 'MCQ' ? selectedIndex === index : selectedIndices.includes(index)
                const update = () => {
                  if (result) return
                  if (question.question_type === 'MCQ') setSelectedIndex(index)
                  else setSelectedIndices((current) => checked ? current.filter((item) => item !== index) : [...current, index])
                }
                return (
                  <button className={`answer-option ${checked ? 'answer-option-selected' : ''}`} key={index} onClick={update} disabled={!!result}>
                    <span className="option-marker">{String.fromCharCode(65 + index)}</span>
                    <span><MathText text={optionText(option)} /></span>
                  </button>
                )
              })}
            </div>
          )}

          <label className="reasoning-input">
            <span>Your reasoning <small>(optional; LAIT can give learning feedback)</small></span>
            <textarea value={reasoning} onChange={(event) => setReasoning(event.target.value)} maxLength={4000} placeholder="Write a few steps or explain how you approached it…" disabled={!!result} />
          </label>

          {result && (
            <div className={`answer-result ${result.is_correct ? 'answer-correct' : 'answer-incorrect'}`}>
              <div className="result-headline">
                {result.is_correct ? <Award size={18} /> : <Sparkles size={18} />}
                <strong>
                  {result.is_correct ? 'Kudos — Correct!' : 'Not quite — keep going!'} · Score {result.score > 0 ? '+' : ''}{result.score}
                </strong>
              </div>
              <p><b>Answer:</b> <MathText text={correctAnswer()} /></p>
              {result.explanation && <div className="answer-explanation"><MathText text={result.explanation} /></div>}
              {!result.explanation && (
                <button className="secondary-action" onClick={handleGeneratedExplanation} disabled={feedbackLoading}>
                  {feedbackLoading ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}
                  Generate an explanation with LAIT
                </button>
              )}
              {generatedExplanation && (
                <div className="answer-explanation markdown-body">
                  <strong>LAIT explanation:</strong>
                  <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
                    {normalizeMath(generatedExplanation)}
                  </ReactMarkdown>
                </div>
              )}
              {reasoning.trim() && (
                <button className="secondary-action" onClick={handleFeedback} disabled={feedbackLoading}>
                  {feedbackLoading ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}
                  Ask LAIT for reasoning feedback
                </button>
              )}
              {feedback && (
                <div className="gemini-feedback markdown-body">
                  <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
                    {normalizeMath(feedback)}
                  </ReactMarkdown>
                </div>
              )}
              {!result.is_correct && (
                <div className="adaptive-nudge-row">
                  <button
                    className="secondary-action"
                    onClick={() => jumpToDifficulty('easy', 'Switched to an Easy question to build confidence.')}
                  >
                    <Sparkles size={14} /> Try an Easy question
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="practice-actions">
            <button className="secondary-action" onClick={() => changeQuestion(position - 1)} disabled={position === 0}><ArrowLeft size={17} /> Previous</button>
            {!result && (
              <button className="primary-action" onClick={handleSubmit} disabled={submitting}>
                {submitting ? <LoaderCircle className="spin" size={17} /> : <Send size={16} />} Submit answer
              </button>
            )}
            <button className="secondary-action" onClick={() => changeQuestion(position + 1)} disabled={position === questions.length - 1}><ArrowRight size={17} /> Next</button>
          </div>
        </article>
      ) : (
        <div className="practice-empty">No questions have been imported for this subject yet.</div>
      )}
    </section>
  )
}
