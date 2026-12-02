import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, ChartNoAxesCombined, Clock3, LoaderCircle, Pencil, Sparkles } from 'lucide-react'
import { fetchLearningPlan, selectLearningPlan } from '../services/api'
import type { LearnerProfile, LearningPlan, StudyPlanScenario } from '../types/lait'

type LearningPlanPanelProps = {
  profile: LearnerProfile
  onEdit: () => void
  onProfileChange: (profile: LearnerProfile) => void
}

export default function LearningPlanPanel({ profile, onEdit, onProfileChange }: LearningPlanPanelProps) {
  const [plan, setPlan] = useState<LearningPlan | null>(null)
  const [scenarioId, setScenarioId] = useState<StudyPlanScenario['id']>(profile.selected_plan_scenario)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const loadPlan = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await fetchLearningPlan()
      setPlan(result)
      setScenarioId(result.selected_scenario as StudyPlanScenario['id'])
      onProfileChange(result.profile)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your plan could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [onProfileChange])

  useEffect(() => { void loadPlan() }, [loadPlan])

  const selectedScenario = useMemo(
    () => plan?.scenarios.find(item => item.id === scenarioId) ?? null,
    [plan, scenarioId],
  )

  const choosePlan = async (scenario: StudyPlanScenario['id']) => {
    setSaving(true)
    setError('')
    try {
      const result = await selectLearningPlan(scenario)
      onProfileChange(result.profile)
      setScenarioId(result.selected_plan.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your plan could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return <main className="plan-page">
    <header className="plan-heading">
      <div><span className="header-eyebrow">LAIT · LEARNER ADAPTIVE AI TUTOR</span><h1>My learning</h1><p>Personalized study plans for GATE Data Science and AI.</p></div>
      <button className="secondary-action" onClick={onEdit}><Pencil size={15} /> Edit preferences</button>
    </header>
    {error && <div className="practice-error" role="alert">{error}</div>}
    {loading ? <div className="practice-loading"><LoaderCircle className="spin" /> Building your plan from saved progress…</div> : plan && <>
      <section className="learner-summary-card">
        <div><span className="header-eyebrow">LEARNER PROFILE</span><h2>{plan.profile.display_name}</h2><p>Strongest: <b>{plan.profile.strongest_subject}</b> <span>·</span> Focus first: <b>{plan.profile.focus_subject}</b></p></div>
        <div className="summary-detail"><Clock3 size={18} /><span>{plan.profile.weekly_study_hours} hours per week</span></div>
        {plan.profile.target_exam_date && <div className="summary-detail"><CalendarDays size={18} /><span>Target: {plan.profile.target_exam_date}</span></div>}
      </section>

      <section className="progress-chart-card">
        <div className="plan-section-heading"><div><span className="header-eyebrow">PERFORMANCE GRAPH</span><h2>Accuracy by subject</h2></div><ChartNoAxesCombined size={21} /></div>
        <div className="accuracy-chart">
          {plan.subjects.map(subject => <div className="accuracy-row" key={subject.subject}>
            <div className="accuracy-label"><span>{subject.subject}</span><b>{subject.accuracy === null ? 'Not practiced' : `${subject.accuracy}%`}</b></div>
            <div className={`accuracy-track ${subject.accuracy === null ? 'accuracy-unstarted' : ''}`}><i style={{ width: `${subject.accuracy ?? 0}%` }} /></div>
            <small>{subject.attempts} saved {subject.attempts === 1 ? 'attempt' : 'attempts'}</small>
          </div>)}
        </div>
      </section>

      <section className="scenario-section">
        <div className="plan-section-heading"><div><span className="header-eyebrow">COMPARE WEEKLY ROUTINES</span><h2>Choose a study pace</h2></div><Sparkles size={21} /></div>
        <div className="scenario-grid">
          {plan.scenarios.map(scenario => <article className={`scenario-card ${scenario.id === scenarioId ? 'scenario-selected' : ''}`} key={scenario.id}>
            <span className="scenario-title">{scenario.title}</span><strong>{scenario.weekly_hours}<small> hrs/week</small></strong>
            <span className="scenario-session-count">{scenario.sessions.length} focused sessions</span>
            <p>{scenario.id === 'light' ? 'A lighter routine to build consistency.' : scenario.id === 'intensive' ? 'More weekly practice for an accelerated pace.' : 'A steady mix based on your current goals.'}</p>
            <button className={scenario.id === scenarioId ? 'secondary-action' : 'primary-action'} disabled={saving} onClick={() => void choosePlan(scenario.id)}>
              {scenario.id === scenarioId ? 'Selected plan' : 'Choose this plan'}
            </button>
          </article>)}
        </div>
      </section>

      {selectedScenario && <section className="weekly-plan-card">
        <div className="plan-section-heading"><div><span className="header-eyebrow">YOUR SELECTED ROUTINE</span><h2>{selectedScenario.title} · {selectedScenario.weekly_hours} hours a week</h2></div></div>
        <div className="weekly-session-list">
          {selectedScenario.sessions.map((session, index) => <div className="weekly-session" key={`${session.day}-${index}`}>
            <div className="session-day">{session.day}</div>
            <div><strong>{session.subject}</strong><p>{session.activity}</p><small>{session.duration_minutes} min · {session.why}</small></div>
          </div>)}
        </div>
      </section>}
      <p className="plan-method-note">These are study-time scenarios, not predicted scores. LAIT updates subject priorities from your saved answer accuracy.</p>
    </>}
  </main>
}
