import { useState, type FormEvent } from 'react'
import { BrainCircuit, LoaderCircle } from 'lucide-react'
import type { LearnerProfile } from '../types/lait'
import { saveLearnerProfile } from '../services/api'

const subjects = [
  'Probability and Statistics',
  'Linear Algebra',
  'Calculus and Optimization',
  'Programming, Data Structures and Algorithms',
  'Database Management and Warehousing',
  'Machine Learning and Artificial Intelligence',
]

type OnboardingProps = {
  profile?: LearnerProfile | null
  email?: string
  onSaved: (profile: LearnerProfile) => void
  onCancel?: () => void
}

export default function Onboarding({ profile, email, onSaved, onCancel }: OnboardingProps) {
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '')
  const [strongestSubject, setStrongestSubject] = useState(profile?.strongest_subject ?? subjects[1])
  const [focusSubject, setFocusSubject] = useState(profile?.focus_subject ?? subjects[0])
  const [weeklyHours, setWeeklyHours] = useState(profile?.weekly_study_hours ?? 5)
  const [style, setStyle] = useState(profile?.preferred_learning_style ?? 'balanced')
  const [examDate, setExamDate] = useState(profile?.target_exam_date ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const result = await saveLearnerProfile({
        display_name: displayName.trim(),
        strongest_subject: strongestSubject,
        focus_subject: focusSubject,
        weekly_study_hours: weeklyHours,
        preferred_learning_style: style,
        target_exam_date: examDate || null,
      })
      onSaved(result.profile)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your learner profile could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return <main className="onboarding-page">
    <form className="onboarding-card" onSubmit={submit}>
      <div className="onboarding-brand"><span><BrainCircuit size={24} /></span><div><strong>Build your learning profile</strong><small>LAIT will use this to adapt your practice plan.</small></div></div>
      <div className="onboarding-fields">
        <label>Your name<input required maxLength={100} value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder={email?.split('@')[0] ?? 'Learner'} /></label>
        <label>Which subject feels strongest?
          <select value={strongestSubject} onChange={event => setStrongestSubject(event.target.value)}>{subjects.map(subject => <option key={subject}>{subject}</option>)}</select>
        </label>
        <label>Which subject should LAIT focus on first?
          <select value={focusSubject} onChange={event => setFocusSubject(event.target.value)}>{subjects.map(subject => <option key={subject}>{subject}</option>)}</select>
        </label>
        <label>Study time each week
          <select value={weeklyHours} onChange={event => setWeeklyHours(Number(event.target.value))}>
            {[2, 3, 5, 7, 10, 14, 20, 30].map(hours => <option key={hours} value={hours}>{hours} hours</option>)}
          </select>
        </label>
        <label>How do you prefer to study?
          <select value={style} onChange={event => setStyle(event.target.value as typeof style)}>
            <option value="balanced">A mix of concepts and practice</option>
            <option value="concepts">Concepts and worked examples first</option>
            <option value="practice">Practice questions and review first</option>
          </select>
        </label>
        <label>Target GATE DA exam date <span className="optional-label">Optional</span>
          <input type="date" value={examDate} onChange={event => setExamDate(event.target.value)} />
        </label>
      </div>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <div className="onboarding-actions">
        {onCancel && <button className="secondary-action" type="button" onClick={onCancel}>Cancel</button>}
        <button className="primary-action" type="submit" disabled={saving}>
          {saving ? <LoaderCircle className="spin" size={17} /> : null} Save and create my plan
        </button>
      </div>
    </form>
  </main>
}
