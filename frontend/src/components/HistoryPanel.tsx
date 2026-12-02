import type { LearnerProgress } from '../types/lait'

export default function HistoryPanel({ progress }: { progress: LearnerProgress | null }) {
  return <section className="history-page">
    <span className="header-eyebrow">LEARNER EVIDENCE</span>
    <h1>Practice history</h1>
    <p>Your recent question attempts and answer-key scores.</p>
    {progress?.recent_attempts.length ? <div className="history-list">
      {progress.recent_attempts.map((attempt, index) => <article className="history-row" key={`${attempt.question_id}-${attempt.created_at}-${index}`}>
        <div className={`history-status ${attempt.is_correct ? 'history-correct' : 'history-incorrect'}`}>{attempt.is_correct ? '✓' : '×'}</div>
        <div className="history-detail">
          <strong>{attempt.subject} · Question {attempt.question_number}</strong>
          <span>{new Date(attempt.created_at).toLocaleString()}</span>
        </div>
        <b className={attempt.score < 0 ? 'negative-score' : ''}>{attempt.score > 0 ? '+' : ''}{attempt.score}</b>
      </article>)}
    </div> : <div className="practice-empty">Your submitted answers will appear here.</div>}
  </section>
}
