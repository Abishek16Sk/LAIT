import { useState } from 'react'
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react'

type DataStructuresLessonProps = { onBack: () => void }

const steps = [
  { title: 'Start with a sorted list', explanation: 'Binary search needs the values to be sorted. We will look for 23 in this list and keep track of the part that can still contain it.', values: [3, 7, 11, 15, 20, 23, 35, 42], low: 0, high: 7, mid: -1, status: 'The search range is the whole list: positions 1 through 8.' },
  { title: 'Check the middle value', explanation: 'The middle position is 4, whose value is 15. Since 23 is greater than 15, every value at position 4 or earlier can be ruled out.', values: [3, 7, 11, 15, 20, 23, 35, 42], low: 0, high: 7, mid: 3, status: '23 > 15, so discard positions 1 through 4.' },
  { title: 'Keep only the right half', explanation: 'The remaining candidates are 20, 23, 35 and 42. Their middle is 23, so we have found the target.', values: [3, 7, 11, 15, 20, 23, 35, 42], low: 4, high: 7, mid: 5, status: '23 = 23, so the target is at position 6.' },
  { title: 'Understand the repeated halving', explanation: 'Each comparison removes about half of the remaining list. For 8 sorted values, binary search needed only 2 comparisons here; its worst-case growth is O(log n).', values: [3, 7, 11, 15, 20, 23, 35, 42], low: 4, high: 5, mid: -1, status: 'The first comparison removed 4 values; the second found 23 at the midpoint.' },
]

export default function DataStructuresLesson({ onBack }: DataStructuresLessonProps) {
  const [stepIndex, setStepIndex] = useState(0)
  const step = steps[stepIndex]
  return <main className="visualizer-page">
    <header className="visualizer-heading">
      <div><span className="header-eyebrow">DATA STRUCTURES · GUIDED VISUAL LESSON</span><h1>Binary search, step by step</h1><p>A curated interactive example inspired by visual algorithm lessons.</p></div>
      <button className="secondary-action" onClick={onBack}><ArrowLeft size={15} /> Back to LAIT</button>
    </header>
    <section className="lesson-card" aria-live="polite">
      <div className="lesson-progress"><span>STEP {stepIndex + 1} OF {steps.length}</span><div>{steps.map((item, index) => <i key={item.title} className={index <= stepIndex ? 'lesson-progress-active' : ''} />)}</div></div>
      <h2>{step.title}</h2>
      <p>{step.explanation}</p>
      <div className="array-visual" role="img" aria-label={`Sorted array ${step.values.join(', ')}. ${step.status}`}>
        {step.values.map((value, index) => {
          const inRange = step.low <= index && index <= step.high
          const isMiddle = index === step.mid
          return <div className={`array-cell ${inRange ? 'array-cell-active' : 'array-cell-muted'} ${isMiddle ? 'array-cell-middle' : ''}`} key={value}>
            <span>{value}</span>
            <small>{index + 1}</small>
          </div>
        })}
      </div>
      <div className="array-labels"><span>Value</span><span>Position</span></div>
      <div className="lesson-status">{step.status}</div>
      <div className="lesson-actions">
        <button className="secondary-action" onClick={() => setStepIndex(0)} disabled={stepIndex === 0}><RotateCcw size={14} /> Start over</button>
        <div><button className="secondary-action" onClick={() => setStepIndex(index => Math.max(0, index - 1))} disabled={stepIndex === 0}><ArrowLeft size={14} /> Previous</button><button className="primary-action" onClick={() => setStepIndex(index => Math.min(steps.length - 1, index + 1))} disabled={stepIndex === steps.length - 1}>Next step <ArrowRight size={14} /></button></div>
      </div>
    </section>
    <p className="lesson-footnote">This visual lesson currently covers binary search only. Other topics should be added as reviewed lessons with their own diagrams.</p>
  </main>
}
