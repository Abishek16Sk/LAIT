import { Activity, Target, Clock3, BookOpen, TrendingUp } from 'lucide-react'
import type { LearnerProgress } from '../types/lait'

export default function AnalyticsPanel({ progress }: { progress: LearnerProgress | null }) {
  const studyMinutes = Math.round((progress?.study_seconds ?? 0) / 60)
  const stats = [
    { label: 'Accuracy', icon: Target, value: progress?.attempts ? `${progress.accuracy}%` : '--' },
    { label: 'Questions solved', icon: BookOpen, value: progress ? String(progress.attempts) : '--' },
    { label: 'Study time', icon: Clock3, value: progress ? `${studyMinutes} min` : '--' },
    { label: 'Score', icon: TrendingUp, value: progress ? String(progress.score) : '--' },
  ]

  return <aside className="analytics-panel">
    <div className="analytics-header">
      <div>
        <span className="header-eyebrow">YOUR PERFORMANCE</span>
        <h3>Learning overview</h3>
      </div>
      <Activity size={20} />
    </div>

    <div className="analytics-stats">
      {stats.map(({ label, icon: Icon, value }) => <div className="stat-card" key={label}>
        <div className="stat-icon"><Icon size={18} /></div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{progress?.attempts ? 'From saved attempts' : 'Complete a practice question'}</small>
      </div>)}
    </div>

    <div className="mastery-card">
      <span className="header-eyebrow">SUBJECT PERFORMANCE</span>
      <h4>Subject mastery</h4>
      {progress?.subjects.length ? <div className="subject-progress-list">
        {progress.subjects.map((item) => <div className="subject-progress" key={item.subject}>
          <div><span>{item.subject}</span><b>{item.accuracy}%</b></div>
          <div className="progress-track"><i style={{ width: `${item.accuracy}%` }} /></div>
        </div>)}
      </div> : <div className="empty-chart">
        <TrendingUp size={29} />
        <p>Your learning progress will appear here.</p>
      </div>}
    </div>

    <div className="mastery-card">
      <span className="header-eyebrow">TOPIC ADAPTIVITY</span>
      <h4>BKT mastery</h4>
      {progress?.learner_model.topics.length ? <div className="subject-progress-list">
        {progress.learner_model.topics.slice().sort((left, right) => left.mastery_estimate - right.mastery_estimate).slice(0, 4).map(item => <div className="subject-progress" key={`${item.subject}-${item.topic}`}>
          <div><span>{item.topic}</span><b>{item.mastery_estimate}%</b></div>
          <div className="progress-track"><i style={{ width: `${item.mastery_estimate}%` }} /></div>
        </div>)}
      </div> : <div className="empty-chart"><p>Topic-tagged practice answers will build mastery estimates.</p></div>}
    </div>

    <div className="insight-card">
      <div className="insight-heading"><Activity size={17} /><strong>Rasch IRT calibration</strong></div>
      {progress?.learner_model.irt.learner_status === 'ready'
        ? <p>Starting level: {progress.learner_model.irt.ability_band}. Estimated ability θ = {progress.learner_model.irt.theta} from saved first responses.</p>
        : progress?.learner_model.irt.status === 'calibrated'
          ? <p>Question calibration is ready. LAIT needs at least {progress.learner_model.irt.minimums.responses_per_learner} distinct first responses from you before estimating an IRT starting level. Topic-level BKT is active now.</p>
          : <p>Collecting {progress?.learner_model.irt.responses ?? 0}/{progress?.learner_model.irt.minimums.responses ?? 100} first responses across {progress?.learner_model.irt.learners ?? 0}/{progress?.learner_model.irt.minimums.learners ?? 20} learners and {progress?.learner_model.irt.items ?? 0}/{progress?.learner_model.irt.minimums.items ?? 10} questions. Topic-level BKT is active now; IRT also needs adequate coverage per learner and question.</p>}
    </div>

    <div className="insight-card">
      <div className="insight-heading"><Activity size={17} /><strong>Next recommendation</strong></div>
      <p>{progress?.recommendation.reason ?? 'Complete practice questions to build your personalized learning profile.'}</p>
      {progress?.recommendation.subject && <strong className="recommendation-subject">{progress.recommendation.subject}</strong>}
    </div>
  </aside>
}
