import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Clock3, LoaderCircle, Send } from 'lucide-react'
import { fetchQuestions, fetchSubjects, submitAnswer } from '../services/api'
import type { AnswerResult, Question } from '../types/lait'
import MathText from './MathText'

type AssessmentAnswer = { index?: number; indices?: number[]; value?: string }

function optionText(option: string | { text?: string; label?: string }) {
  return typeof option === 'string' ? option : option.text ?? option.label ?? ''
}

function hasAnswer(question: Question, answer: AssessmentAnswer | undefined) {
  if (!answer) return false
  if (question.question_type === 'MCQ') return answer.index !== undefined
  if (question.question_type === 'MSQ') return Boolean(answer.indices?.length)
  return Boolean(answer.value?.trim()) && Number.isFinite(Number(answer.value))
}

export default function AssessmentPanel({ onAttempt }: { onAttempt: () => void }) {
  const [subjects, setSubjects] = useState<string[]>([])
  const [allQuestions, setAllQuestions] = useState<Question[]>([])
  const [subject, setSubject] = useState('All subjects')
  const [questionCount, setQuestionCount] = useState(10)
  const [durationMinutes, setDurationMinutes] = useState(20)
  const [questions, setQuestions] = useState<Question[]>([])
  const [answers, setAnswers] = useState<Record<number, AssessmentAnswer>>({})
  const [position, setPosition] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const [results, setResults] = useState<AnswerResult[]>([])
  const [loading, setLoading] = useState(true)
  const [started, setStarted] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const finishing = useRef(false)

  useEffect(() => {
    void Promise.all([fetchSubjects(), fetchQuestions()])
      .then(([availableSubjects, availableQuestions]) => {
        setSubjects(availableSubjects)
        setAllQuestions(availableQuestions)
      })
      .catch((cause: Error) => setError(cause.message))
      .finally(() => setLoading(false))
  }, [])

  const finishAssessment = useCallback(async () => {
    if (finishing.current || completed) return
    finishing.current = true
    const answerable = questions.filter(question => hasAnswer(question, answers[question.id]) && !results.some(item => item.question_id === question.id))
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

  const startAssessment = () => {
    const pool = allQuestions.filter(item => subject === 'All subjects' || item.subject === subject)
    const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, questionCount)
    if (!shuffled.length) {
      setError('No questions are available for this assessment yet.')
      return
    }
    setError('')
    setQuestions(shuffled)
    setAnswers({})
    setResults([])
    setPosition(0)
    setRemainingSeconds(durationMinutes * 60)
    setCompleted(false)
    setStarted(true)
    finishing.current = false
  }

  const question = questions[position]
  const answer = question ? answers[question.id] : undefined
  const score = results.reduce((total, item) => total + item.score, 0)
  const attempted = results.length
  const correct = results.filter(item => item.is_correct).length
  const setAnswer = (value: AssessmentAnswer) => {
    if (!question || completed) return
    setAnswers(current => ({ ...current, [question.id]: value }))
  }
  const timeLabel = `${Math.floor(remainingSeconds / 60).toString().padStart(2, '0')}:${(remainingSeconds % 60).toString().padStart(2, '0')}`

  return <section className="practice-page assessment-page">
    <div className="practice-heading">
      <div>
        <span className="header-eyebrow">TIMED GATE DA SESSION</span>
        <h1>Assessments</h1>
        <p>Complete a timed set; answer-key scores are saved to your learner progress.</p>
      </div>
    </div>
    {error && <div className="practice-error" role="alert">{error}</div>}
    {loading ? <div className="practice-loading"><LoaderCircle className="spin" /> Loading assessment questions…</div>
      : !started ? <article className="assessment-setup">
        <label className="subject-select-label"><span>Subject</span><select value={subject} onChange={event => setSubject(event.target.value)}>
          <option>All subjects</option>{subjects.map(item => <option key={item}>{item}</option>)}
        </select></label>
        <label className="subject-select-label"><span>Questions</span><select value={questionCount} onChange={event => setQuestionCount(Number(event.target.value))}>
          {[5, 10, 20].map(count => <option key={count} value={count}>{count} questions</option>)}
        </select></label>
        <label className="subject-select-label"><span>Time limit</span><select value={durationMinutes} onChange={event => setDurationMinutes(Number(event.target.value))}>
          {[10, 20, 40].map(minutes => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
        </select></label>
        <button className="primary-action" onClick={startAssessment}>Start assessment</button>
      </article> : completed ? <article className="assessment-result">
        <span className="header-eyebrow">ASSESSMENT COMPLETE</span>
        <h2>{score > 0 ? '+' : ''}{score} marks</h2>
        <p>{correct} correct out of {attempted} answered · {questions.length - attempted} unanswered</p>
        <button className="primary-action" onClick={() => { setStarted(false); setCompleted(false) }}>New assessment</button>
      </article> : question ? <>
        <div className="assessment-toolbar"><span><Clock3 size={16} /> {timeLabel} remaining</span><span>Question {position + 1} of {questions.length}</span><span>{attempted} submitted</span></div>
        <article className="question-card">
          <div className="question-meta"><span>{question.subject}{question.topic ? ` · ${question.topic}` : ''}</span><span>{question.question_type} · {question.marks} mark{question.marks === 1 ? '' : 's'}</span></div>
          <div className="question-text"><MathText text={question.question_text} /></div>
          {question.question_type === 'NAT' ? <label className="nat-answer"><span>Numerical answer</span><input type="number" step="any" value={answer?.value ?? ''} onChange={event => setAnswer({ value: event.target.value })} /></label>
            : <div className="answer-options">{question.options?.map((option, index) => {
              const selected = question.question_type === 'MCQ' ? answer?.index === index : answer?.indices?.includes(index) ?? false
              return <button className={`answer-option ${selected ? 'answer-option-selected' : ''}`} key={index} onClick={() => {
                if (question.question_type === 'MCQ') setAnswer({ index })
                else {
                  const current = answer?.indices ?? []
                  setAnswer({ indices: selected ? current.filter(item => item !== index) : [...current, index] })
                }
              }}><span className="option-marker">{String.fromCharCode(65 + index)}</span><span><MathText text={optionText(option)} /></span></button>
            })}</div>}
          <div className="assessment-actions">
            <button className="secondary-action" onClick={() => setPosition(current => Math.max(0, current - 1))} disabled={position === 0}><ArrowLeft size={17} /> Previous</button>
            {position < questions.length - 1 && <button className="secondary-action" onClick={() => setPosition(current => Math.min(questions.length - 1, current + 1))}>Next <ArrowRight size={17} /></button>}
            <button className="primary-action" onClick={() => void finishAssessment()} disabled={submitting}>
              {submitting ? <LoaderCircle className="spin" size={17} /> : <><Check size={16} /><Send size={15} /></>} Submit assessment
            </button>
          </div>
        </article>
      </> : <div className="practice-empty">No questions are available for this assessment.</div>}
  </section>
}
