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

    <div className="insight-card">
      <div className="insight-heading"><Activity size={17} /><strong>Next recommendation</strong></div>
      <p>{progress?.recommendation.reason ?? 'Complete practice questions to build your personalized learning profile.'}</p>
      {progress?.recommendation.subject && <strong className="recommendation-subject">{progress.recommendation.subject}</strong>}
    </div>
  </aside>
}
