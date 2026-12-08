import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Award, Check, Clock3, LoaderCircle, Send, Sparkles, TrendingUp } from 'lucide-react'
import { fetchAdaptiveQuestions, fetchSubjects, submitAnswer } from '../services/api'
import type { AnswerResult, Question, QuestionDifficulty } from '../types/lait'
import MathText from './MathText'

type AssessmentAnswer = { index?: number; indices?: number[]; value?: string }
type DifficultyMode = 'auto' | 'easy' | 'medium' | 'hard'

function optionText(option: string | { text?: string; label?: string }) {
  return typeof option === 'string' ? option : option.text ?? option.label ?? ''
}

function formatScore(value: number) {
  const rounded = Number(value.toFixed(2))
  return `${rounded > 0 ? '+' : ''}${rounded}`
}

function hasAnswer(question: Question, answer: AssessmentAnswer | undefined) {
  if (!answer) return false
  if (question.question_type === 'MCQ') return answer.index !== undefined
  if (question.question_type === 'MSQ') return Boolean(answer.indices?.length)
  return Boolean(answer.value?.trim()) && Number.isFinite(Number(answer.value))
}

export default function AssessmentPanel({
  onAttempt,
  initialSubject = 'All subjects',
}: {
  onAttempt: () => void
  initialSubject?: string
}) {
  const [subjects, setSubjects] = useState<string[]>([])
  const [subject, setSubject] = useState(initialSubject)
  const [difficultyMode, setDifficultyMode] = useState<DifficultyMode>('auto')
  const [questionCount, setQuestionCount] = useState(10)
  const [durationMinutes, setDurationMinutes] = useState(20)
  const [questions, setQuestions] = useState<Question[]>([])
  const [answers, setAnswers] = useState<Record<number, AssessmentAnswer>>({})
  const [position, setPosition] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const [results, setResults] = useState<AnswerResult[]>([])
  const [adaptationReason, setAdaptationReason] = useState('')
  const [selectedDifficulty, setSelectedDifficulty] = useState<QuestionDifficulty>('medium')
  const [loading, setLoading] = useState(true)
  const [starting, setStarting] = useState(false)
  const [started, setStarted] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const finishing = useRef(false)

  useEffect(() => {
    setSubject(initialSubject || 'All subjects')
  }, [initialSubject])

  useEffect(() => {
    void fetchSubjects()
      .then(availableSubjects => {
        setSubjects(availableSubjects)
      })
      .catch((cause: Error) => setError(cause.message))
      .finally(() => setLoading(false))
  }, [])

  const finishAssessment = useCallback(async () => {
    if (finishing.current || completed) return
    finishing.current = true
    const answerable = questions.filter(
      question => hasAnswer(question, answers[question.id]) && !results.some(item => item.question_id === question.id),
    )
    if (!answerable.length && !results.length) {
      setError('Answer at least one question before submitting the assessment.')
      finishing.current = false
      return
    }
    setSubmitting(true)
    setError('')
    const completedResults = [...results]
    try {
      for (const question of answerable) {
        const answer = answers[question.id]
        const payload: Record<string, unknown> = {}
        if (answer.index !== undefined) payload.index = answer.index
        if (answer.indices?.length) payload.indices = answer.indices
        if (answer.value?.trim()) payload.value = Number(answer.value)
        const result = await submitAnswer(question.id, payload)
        completedResults.push(result)
        setResults([...completedResults])
      }
      setCompleted(true)
      onAttempt()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Assessment results could not be saved. Retry submission.')
    } finally {
      setSubmitting(false)
      finishing.current = false
    }
  }, [answers, completed, onAttempt, questions, results])

  useEffect(() => {
    if (!started || completed) return
    const timer = window.setInterval(() => {
      setRemainingSeconds(current => {
        if (current <= 1) {
          window.clearInterval(timer)
          void finishAssessment()
          return 0
        }
        return current - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [completed, finishAssessment, started])

  const startAssessment = async (overrideDifficulty?: DifficultyMode, focusWeakOverride?: boolean) => {
    const modeToUse = overrideDifficulty ?? difficultyMode
    setStarting(true)
    setError('')
    try {
      const adaptiveSet = await fetchAdaptiveQuestions({
        subject,
        difficulty: modeToUse,
        count: questionCount,
        focusWeak: focusWeakOverride ?? (modeToUse === 'auto'),
      })
      if (!adaptiveSet.questions.length) {
        setError('No questions are available for this assessment yet.')
        return
      }
      setDifficultyMode(modeToUse)
      setSelectedDifficulty(adaptiveSet.selected_difficulty)
      setAdaptationReason(adaptiveSet.adaptation_reason)
      setQuestions(adaptiveSet.questions)
      setAnswers({})
      setResults([])
      setPosition(0)
      setRemainingSeconds(durationMinutes * 60)
      setCompleted(false)
      setStarted(true)
      finishing.current = false
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not build adaptive assessment.')
    } finally {
      setStarting(false)
    }
  }

  const question = questions[position]
  const answer = question ? answers[question.id] : undefined
  const score = results.reduce((total, item) => total + item.score, 0)
  const attempted = results.length
  const correct = results.filter(item => item.is_correct).length
  const accuracy = attempted ? Math.round((correct / attempted) * 100) : 0
  const passed = accuracy >= 60

  const setAnswer = (value: AssessmentAnswer) => {
    if (!question || completed) return
    setAnswers(current => ({ ...current, [question.id]: value }))
  }
  const timeLabel = `${Math.floor(remainingSeconds / 60).toString().padStart(2, '0')}:${(remainingSeconds % 60).toString().padStart(2, '0')}`

  return (
    <section className="practice-page assessment-page">
      <div className="practice-heading">
        <div>
          <span className="header-eyebrow">ADAPTIVE TIMED GATE DA SESSION</span>
          <h1>Assessments</h1>
          <p>Adaptive difficulty selection based on your BKT mastery and recent accuracy; scores are saved to your learner progress.</p>
        </div>
      </div>

      {error && <div className="practice-error" role="alert">{error}</div>}

      {loading ? (
        <div className="practice-loading"><LoaderCircle className="spin" /> Loading assessment options…</div>
      ) : !started ? (
        <article className="assessment-setup assessment-setup-grid">
          <label className="subject-select-label">
            <span>Subject</span>
            <select value={subject} onChange={event => setSubject(event.target.value)}>
              <option>All subjects</option>
              {subjects.map(item => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label className="subject-select-label">
            <span>Difficulty mode</span>
            <select value={difficultyMode} onChange={event => setDifficultyMode(event.target.value as DifficultyMode)}>
              <option value="auto">Adaptive (Auto)</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </label>
          <label className="subject-select-label">
            <span>Questions</span>
            <select value={questionCount} onChange={event => setQuestionCount(Number(event.target.value))}>
              {[5, 10, 20].map(count => <option key={count} value={count}>{count} questions</option>)}
            </select>
          </label>
          <label className="subject-select-label">
            <span>Time limit</span>
            <select value={durationMinutes} onChange={event => setDurationMinutes(Number(event.target.value))}>
              {[10, 20, 40].map(minutes => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
            </select>
          </label>
          <button className="primary-action" onClick={() => void startAssessment()} disabled={starting}>
            {starting ? <LoaderCircle className="spin" size={16} /> : null}
            Start adaptive assessment
          </button>
        </article>
      ) : completed ? (
        <article className="assessment-result">
          <div className={`assessment-feedback-card ${passed ? 'feedback-kudos' : 'feedback-motivate'}`}>
            <div className="feedback-icon-wrap">
              {passed ? <Award size={26} /> : <Sparkles size={26} />}
            </div>
            <div>
              <span className="header-eyebrow">{passed ? 'KUDOS · ASSESSMENT PASSED' : 'KEEP GOING · ADAPTIVE SUPPORT'}</span>
              <h2>{passed ? `Kudos! You scored ${accuracy}% (${formatScore(score)} marks)` : `You scored ${accuracy}% (${formatScore(score)} marks)`}</h2>
              <p>
                {passed
                  ? `Awesome work—${correct} out of ${attempted} correct! Your mastery is trending up, and you are ready to step up to harder GATE DA problems.`
                  : `Great effort completing ${attempted} question(s)! Scoring below 60% is a normal part of learning—let's build momentum right away with confidence-boosting Easy questions on your focus areas.`}
              </p>
              <div className="feedback-actions">
                {passed ? (
                  <button className="primary-action" onClick={() => void startAssessment('hard', false)} disabled={starting}>
                    <TrendingUp size={15} /> Challenge Harder Quiz
                  </button>
                ) : (
                  <button className="primary-action" onClick={() => void startAssessment('easy', true)} disabled={starting}>
                    <Sparkles size={15} /> Practice Easy Questions Now
                  </button>
                )}
                <button className="secondary-action" onClick={() => { setStarted(false); setCompleted(false) }}>
                  Configure new assessment
                </button>
              </div>
            </div>
          </div>

          <div className="assessment-review-list">
            <h3>Answer breakdown ({correct} / {attempted} correct)</h3>
            {results.map(item => {
              const q = questions.find(candidate => candidate.id === item.question_id)
              return (
                <div key={item.question_id} className={`review-item ${item.is_correct ? 'review-correct' : 'review-incorrect'}`}>
                  <div className="review-head">
                    <strong>{item.subject} · Q{item.question_number}</strong>
                    <span className={`diff-pill diff-${q?.effective_difficulty ?? 'medium'}`}>
                      {(q?.effective_difficulty ?? 'medium').toUpperCase()}
                    </span>
                    <b>{item.is_correct ? `Correct (${formatScore(item.score)})` : `Incorrect (${formatScore(item.score)})`}</b>
                  </div>
                  {q && <div className="review-question"><MathText text={q.question_text} /></div>}
                  {item.explanation && (
                    <div className="review-explanation"><MathText text={item.explanation} /></div>
                  )}
                </div>
              )
            })}
          </div>
        </article>
      ) : question ? (
        <>
          {adaptationReason && (
            <div className="adaptive-banner">
              <span className={`diff-pill diff-${selectedDifficulty}`}>TARGET: {selectedDifficulty.toUpperCase()}</span>
              <span>{adaptationReason}</span>
            </div>
          )}
          <div className="assessment-toolbar">
            <span><Clock3 size={16} /> {timeLabel} remaining</span>
            <span>Question {position + 1} of {questions.length}</span>
            <span>{attempted} submitted</span>
          </div>
          <article className="question-card">
            <div className="question-meta">
              <span>{question.subject}{question.topic ? ` · ${question.topic}` : ''}</span>
              <span className={`diff-pill diff-${question.effective_difficulty ?? 'medium'}`}>
                {(question.effective_difficulty ?? 'medium').toUpperCase()}
              </span>
              <span>{question.question_type} · {question.marks} mark{question.marks === 1 ? '' : 's'}</span>
            </div>
            <div className="question-text"><MathText text={question.question_text} /></div>
            {question.question_type === 'NAT' ? (
              <label className="nat-answer">
                <span>Numerical answer</span>
                <input type="number" step="any" value={answer?.value ?? ''} onChange={event => setAnswer({ value: event.target.value })} />
              </label>
            ) : (
              <div className="answer-options">
                {question.options?.map((option, index) => {
                  const selected = question.question_type === 'MCQ' ? answer?.index === index : answer?.indices?.includes(index) ?? false
                  return (
                    <button
                      className={`answer-option ${selected ? 'answer-option-selected' : ''}`}
                      key={index}
                      onClick={() => {
                        if (question.question_type === 'MCQ') setAnswer({ index })
                        else {
                          const current = answer?.indices ?? []
                          setAnswer({ indices: selected ? current.filter(item => item !== index) : [...current, index] })
                        }
                      }}
                    >
                      <span className="option-marker">{String.fromCharCode(65 + index)}</span>
                      <span><MathText text={optionText(option)} /></span>
                    </button>
                  )
                })}
              </div>
            )}
            <div className="assessment-actions">
              <button className="secondary-action" onClick={() => setPosition(current => Math.max(0, current - 1))} disabled={position === 0}>
                <ArrowLeft size={17} /> Previous
              </button>
              {position < questions.length - 1 && (
                <button className="secondary-action" onClick={() => setPosition(current => Math.min(questions.length - 1, current + 1))}>
                  Next <ArrowRight size={17} />
                </button>
              )}
              <button className="primary-action" onClick={() => void finishAssessment()} disabled={submitting}>
                {submitting ? <LoaderCircle className="spin" size={17} /> : <><Check size={16} /><Send size={15} /></>} Submit assessment
              </button>
            </div>
          </article>
        </>
      ) : (
        <div className="practice-empty">No questions are available for this assessment.</div>
      )}
    </section>
  )
}
