import { useState } from 'react'
import { ArrowLeft, BarChart3, Binary, Sigma } from 'lucide-react'
import ProbabilityVisualizer from '../components/ProbabilityVisualizer'
import CalculusVisualizer from '../components/CalculusVisualizer'
import DataStructuresLesson from './DataStructuresLesson'
import type { ConversationSummary, LearnerProfile } from '../types/lait'

type VisualTab = 'probability' | 'calculus' | 'dsa'

type VisualLabProps = {
  profile: LearnerProfile
  onBack: () => void
  onConversationUpdate: (conversation: ConversationSummary) => void
  onStartQuiz: (subject: string) => void
}

export default function VisualLab({
  profile,
  onBack,
  onConversationUpdate,
  onStartQuiz,
}: VisualLabProps) {
  const [tab, setTab] = useState<VisualTab>('probability')

  return (
    <main className="visualizer-page">
      <header className="visualizer-heading">
        <div>
          <span className="header-eyebrow">LAIT · INTERACTIVE VISUAL LEARNING</span>
          <h1>Interactive Concept &amp; Optimization Lab</h1>
          <p>Explore Probability, Calculus, and Algorithms interactively—every parameter change updates the live context shared with LAIT.</p>
        </div>
        <button className="secondary-action" onClick={onBack}>
          <ArrowLeft size={15} /> Back to Chat
        </button>
      </header>

      <div className="viz-tab-bar" role="tablist" aria-label="Visual Lab Topics">
        <button
          role="tab"
          aria-selected={tab === 'probability'}
          className={`viz-tab ${tab === 'probability' ? 'viz-tab-active' : ''}`}
          onClick={() => setTab('probability')}
        >
          <BarChart3 size={15} /> Probability Distributions
        </button>
        <button
          role="tab"
          aria-selected={tab === 'calculus'}
          className={`viz-tab ${tab === 'calculus' ? 'viz-tab-active' : ''}`}
          onClick={() => setTab('calculus')}
        >
          <Sigma size={15} /> Calculus &amp; Gradient Descent
        </button>
        <button
          role="tab"
          aria-selected={tab === 'dsa'}
          className={`viz-tab ${tab === 'dsa' ? 'viz-tab-active' : ''}`}
          onClick={() => setTab('dsa')}
        >
          <Binary size={15} /> Binary Search Lesson
        </button>
      </div>

      {tab === 'probability' ? (
        <ProbabilityVisualizer
          profile={profile}
          onConversationUpdate={onConversationUpdate}
          onStartQuiz={onStartQuiz}
        />
      ) : tab === 'calculus' ? (
        <CalculusVisualizer
          profile={profile}
          onConversationUpdate={onConversationUpdate}
          onStartQuiz={onStartQuiz}
        />
      ) : (
        <div className="viz-embedded-dsa">
          <DataStructuresLesson onBack={() => setTab('probability')} />
        </div>
      )}
    </main>
  )
}
