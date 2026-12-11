import { Activity, Target, Clock3, BookOpen, TrendingUp, PanelRightClose, PanelRightOpen, X } from 'lucide-react'
import type { LearnerProgress } from '../types/lait'

type AnalyticsPanelProps = {
  progress: LearnerProgress | null
  collapsed?: boolean
  onToggle?: () => void
  mobileOpen?: boolean
  onMobileClose?: () => void
}

export default function AnalyticsPanel({
  progress,
  collapsed = false,
  onToggle,
  mobileOpen = false,
  onMobileClose,
}: AnalyticsPanelProps) {
  const studyMinutes = Math.round((progress?.study_seconds ?? 0) / 60)
  const formattedScore = progress ? String(Number(progress.score.toFixed(2))) : '--'
  const adaptiveTarget = !progress?.attempts
    ? 'Medium (baseline)'
    : progress.accuracy < 55
      ? 'Easy (confidence builder)'
      : progress.accuracy >= 75
        ? 'Hard (challenge mode)'
        : 'Medium (balanced)'
  const readiness = progress?.learner_model.exam_readiness
  const isCollapsed = collapsed && !mobileOpen

  const stats = [
    { label: 'Accuracy', icon: Target, value: progress?.attempts ? `${progress.accuracy}%` : '--' },
    { label: 'Questions solved', icon: BookOpen, value: progress ? String(progress.attempts) : '--' },
    { label: 'Study time', icon: Clock3, value: progress ? `${studyMinutes} min` : '--' },
    { label: 'Score', icon: TrendingUp, value: formattedScore },
  ]

  return (
    <aside
      className={`analytics-panel ${isCollapsed ? 'analytics-collapsed' : ''} ${mobileOpen ? 'analytics-mobile-open' : ''}`}
      aria-label="Learning overview"
    >
      {isCollapsed ? (
        <div className="analytics-collapsed-rail">
          {onToggle && (
            <button
              type="button"
              className="icon-button analytics-toggle"
              onClick={onToggle}
              aria-label="Expand learning overview"
              title="Expand learning overview"
            >
              <PanelRightOpen size={19} />
            </button>
          )}
          {stats.map(({ label, icon: Icon, value }) => (
            <div className="analytics-mini-stat" key={label} title={`${label}: ${value}`}>
              <Icon size={16} />
              <span>{value}</span>
            </div>
          ))}
          {readiness && (
            <div
              className="analytics-mini-stat analytics-mini-readiness"
              title={`Exam readiness: ${readiness.score}/100 (${readiness.band})`}
            >
              <Activity size={16} />
              <span>{readiness.score}</span>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="analytics-header">
            <div>
              <span className="header-eyebrow">YOUR PERFORMANCE</span>
              <h3>Learning overview</h3>
            </div>
            <div className="analytics-header-actions">
              {onToggle && (
                <button
                  type="button"
                  className="icon-button analytics-toggle"
                  onClick={onToggle}
                  aria-label="Collapse learning overview"
                  title="Minimize learning overview"
                >
                  <PanelRightClose size={19} />
                </button>
              )}
              {!onToggle && <Activity size={20} />}
              {onMobileClose && (
                <button type="button" className="icon-button mobile-drawer-close" onClick={onMobileClose} aria-label="Close learning overview">
                  <X size={19} />
                </button>
              )}
            </div>
          </div>

      <div className="analytics-stats">
        {stats.map(({ label, icon: Icon, value }) => (
          <div className="stat-card" key={label}>
            <div className="stat-icon"><Icon size={18} /></div>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{label === 'Study time' ? 'Active + practice' : progress?.attempts ? 'From saved attempts' : 'Complete a question'}</small>
          </div>
        ))}
      </div>

      <div className="insight-card">
        <div className="insight-heading"><Activity size={17} /><strong>System adaptivity</strong></div>
        <p>Adaptive quiz target: <b>{adaptiveTarget}</b></p>
        {readiness && (
          <p className="adaptivity-engine-note">
            Readiness: <b>{readiness.score}/100</b> ({readiness.band})
          </p>
        )}
        <p className="adaptivity-engine-note">
          Engine: {progress?.learner_model.irt.learner_status === 'ready'
            ? 'Rasch IRT + BKT active'
            : 'BKT active (fast path)'}
        </p>
      </div>

      <div className="mastery-card">
        <span className="header-eyebrow">SUBJECT PERFORMANCE</span>
        <h4>Subject mastery</h4>
        {progress?.subjects.length ? (
          <div className="subject-progress-list">
            {progress.subjects.map((item) => (
              <div className="subject-progress" key={item.subject}>
                <div><span>{item.subject}</span><b>{item.accuracy}%</b></div>
                <div className="progress-track"><i style={{ width: `${item.accuracy}%` }} /></div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-chart">
            <TrendingUp size={29} />
            <p>Your learning progress will appear here.</p>
          </div>
        )}
      </div>

      <div className="mastery-card">
        <span className="header-eyebrow">TOPIC ADAPTIVITY</span>
        <h4>BKT mastery</h4>
        {progress?.learner_model.topics.length ? (
          <div className="subject-progress-list">
            {progress.learner_model.topics
              .slice()
              .sort((left, right) => left.mastery_estimate - right.mastery_estimate)
              .slice(0, 4)
              .map(item => (
                <div className="subject-progress" key={`${item.subject}-${item.topic}`}>
                  <div><span>{item.topic}</span><b>{item.mastery_estimate}%</b></div>
                  <div className="progress-track"><i style={{ width: `${item.mastery_estimate}%` }} /></div>
                </div>
              ))}
          </div>
        ) : (
          <div className="empty-chart"><p>Topic-tagged practice answers will build mastery estimates.</p></div>
        )}
      </div>

      <div className="insight-card">
        <div className="insight-heading"><Activity size={17} /><strong>Rasch IRT calibration</strong></div>
        {progress?.learner_model.irt.learner_status === 'ready' ? (
          <p>Starting level: {progress.learner_model.irt.ability_band}. Estimated ability θ = {progress.learner_model.irt.theta} from saved first responses.</p>
        ) : progress?.learner_model.irt.status === 'calibrated' ? (
          <p>Question calibration is ready. LAIT needs at least {progress.learner_model.irt.minimums.responses_per_learner} distinct first responses from you before estimating an IRT starting level. Topic-level BKT is active now.</p>
        ) : (
          <p>Collecting {progress?.learner_model.irt.responses ?? 0}/{progress?.learner_model.irt.minimums.responses ?? 100} first responses. Topic-level BKT is active now for fast topic adaptivity.</p>
        )}
      </div>

      <div className="insight-card">
        <div className="insight-heading"><Activity size={17} /><strong>Next recommendation</strong></div>
        <p>{progress?.recommendation.reason ?? 'Complete practice questions to build your personalized learning profile.'}</p>
        {progress?.recommendation.subject && <strong className="recommendation-subject">{progress.recommendation.subject}</strong>}
      </div>
        </>
      )}
    </aside>
  )
}
