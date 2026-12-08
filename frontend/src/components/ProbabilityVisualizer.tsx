import { useMemo, useState } from 'react'
import MathText from './MathText'
import VisualizerTutorPanel from './VisualizerTutorPanel'
import type { ConversationSummary, LearnerProfile } from '../types/lait'

type DistributionKind = 'normal' | 'binomial' | 'poisson' | 'exponential'

type ProbabilityVisualizerProps = {
  profile: LearnerProfile
  onConversationUpdate: (conversation: ConversationSummary) => void
  onStartQuiz: (subject: string) => void
}

// Abramowitz & Stegun erf approximation (max error ~1.5e-7)
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1
  const ax = Math.abs(x)
  const t = 1 / (1 + 0.3275911 * ax)
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax)
  return sign * y
}

function normalPdf(x: number, mu: number, sigma: number): number {
  const z = (x - mu) / sigma
  return Math.exp(-0.5 * z * z) / (sigma * Math.sqrt(2 * Math.PI))
}

function normalCdf(x: number, mu: number, sigma: number): number {
  return 0.5 * (1 + erf((x - mu) / (sigma * Math.SQRT2)))
}

function logFactorial(n: number): number {
  let sum = 0
  for (let i = 2; i <= n; i += 1) sum += Math.log(i)
  return sum
}

function binomialPmf(k: number, n: number, p: number): number {
  if (k < 0 || k > n) return 0
  if (p <= 0) return k === 0 ? 1 : 0
  if (p >= 1) return k === n ? 1 : 0
  const logC = logFactorial(n) - logFactorial(k) - logFactorial(n - k)
  return Math.exp(logC + k * Math.log(p) + (n - k) * Math.log(1 - p))
}

function poissonPmf(k: number, lambda: number): number {
  if (k < 0) return 0
  return Math.exp(-lambda + k * Math.log(lambda) - logFactorial(k))
}

export default function ProbabilityVisualizer({
  profile,
  onConversationUpdate,
  onStartQuiz,
}: ProbabilityVisualizerProps) {
  const [dist, setDist] = useState<DistributionKind>('normal')
  const [mu, setMu] = useState(0)
  const [sigma, setSigma] = useState(1)
  const [nTrials, setNTrials] = useState(12)
  const [probP, setProbP] = useState(0.5)
  const [lambda, setLambda] = useState(4)
  const [expRate, setExpRate] = useState(1)
  const [intervalA, setIntervalA] = useState(-1)
  const [intervalB, setIntervalB] = useState(1)

  const selectDist = (next: DistributionKind) => {
    setDist(next)
    if (next === 'normal') {
      setIntervalA(-1)
      setIntervalB(1)
    } else if (next === 'binomial') {
      setIntervalA(4)
      setIntervalB(8)
    } else if (next === 'poisson') {
      setIntervalA(2)
      setIntervalB(6)
    } else {
      setIntervalA(0.5)
      setIntervalB(2.5)
    }
  }

  const low = Math.min(intervalA, intervalB)
  const high = Math.max(intervalA, intervalB)

  const computed = useMemo(() => {
    if (dist === 'normal') {
      const prob = Math.max(0, Math.min(1, normalCdf(high, mu, sigma) - normalCdf(low, mu, sigma)))
      return {
        title: `Normal Distribution N(${mu.toFixed(1)}, ${sigma.toFixed(1)}²)`,
        formula: '$f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}$',
        mean: mu,
        variance: sigma * sigma,
        prob,
        domain: [-6, 6] as [number, number],
        isDiscrete: false,
      }
    }
    if (dist === 'binomial') {
      const aInt = Math.ceil(low)
      const bInt = Math.floor(high)
      let prob = 0
      const bars: Array<{ k: number; p: number; inRange: boolean }> = []
      for (let k = 0; k <= nTrials; k += 1) {
        const pk = binomialPmf(k, nTrials, probP)
        const inRange = k >= aInt && k <= bInt
        if (inRange) prob += pk
        bars.push({ k, p: pk, inRange })
      }
      return {
        title: `Binomial Distribution B(${nTrials}, ${probP.toFixed(2)})`,
        formula: '$P(X=k) = \\binom{n}{k} p^k (1-p)^{n-k}$',
        mean: nTrials * probP,
        variance: nTrials * probP * (1 - probP),
        prob: Math.min(1, prob),
        domain: [0, nTrials] as [number, number],
        isDiscrete: true,
        bars,
      }
    }
    if (dist === 'poisson') {
      const maxK = Math.max(18, Math.ceil(lambda + 4 * Math.sqrt(lambda) + 3))
      const aInt = Math.ceil(low)
      const bInt = Math.floor(high)
      let prob = 0
      const bars: Array<{ k: number; p: number; inRange: boolean }> = []
      for (let k = 0; k <= maxK; k += 1) {
        const pk = poissonPmf(k, lambda)
        const inRange = k >= aInt && k <= bInt
        if (inRange) prob += pk
        bars.push({ k, p: pk, inRange })
      }
      return {
        title: `Poisson Distribution Pois(${lambda.toFixed(1)})`,
        formula: '$P(X=k) = \\frac{e^{-\\lambda} \\lambda^k}{k!}$',
        mean: lambda,
        variance: lambda,
        prob: Math.min(1, prob),
        domain: [0, maxK] as [number, number],
        isDiscrete: true,
        bars,
      }
    }
    const aClamp = Math.max(0, low)
    const bClamp = Math.max(0, high)
    const prob = bClamp <= aClamp ? 0 : Math.exp(-expRate * aClamp) - Math.exp(-expRate * bClamp)
    return {
      title: `Exponential Distribution Exp(${expRate.toFixed(1)})`,
      formula: '$f(x) = \\lambda e^{-\\lambda x},\\; x \\ge 0$',
      mean: 1 / expRate,
      variance: 1 / (expRate * expRate),
      prob: Math.max(0, Math.min(1, prob)),
      domain: [0, 8] as [number, number],
      isDiscrete: false,
    }
  }, [dist, expRate, high, lambda, low, mu, nTrials, probP, sigma])

  // SVG plot geometry
  const W = 680
  const H = 290
  const pad = { left: 48, right: 20, top: 22, bottom: 36 }
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom

  const svgContent = useMemo(() => {
    const [xMin, xMax] = computed.domain
    const toX = (x: number) => pad.left + ((x - xMin) / Math.max(xMax - xMin, 1e-6)) * plotW

    if (computed.isDiscrete && computed.bars) {
      const maxY = Math.max(...computed.bars.map(b => b.p), 0.05) * 1.15
      const toY = (y: number) => pad.top + plotH - (y / maxY) * plotH
      const barStep = plotW / (computed.bars.length || 1)
      const barW = Math.max(6, Math.min(28, barStep * 0.72))
      const stepLabel = computed.bars.length > 16 ? 2 : 1
      return {
        maxY,
        ticksX: computed.bars.filter(b => b.k % stepLabel === 0).map(b => ({
          label: String(b.k),
          x: pad.left + (b.k + 0.5) * barStep,
        })),
        elements: (
          <>
            {computed.bars.map(b => {
              const cx = pad.left + (b.k + 0.5) * barStep
              const yTop = toY(b.p)
              const h = pad.top + plotH - yTop
              return (
                <rect
                  key={b.k}
                  x={cx - barW / 2}
                  y={yTop}
                  width={barW}
                  height={Math.max(1, h)}
                  rx={3}
                  fill={b.inRange ? '#5c93f5' : '#26344a'}
                  stroke={b.inRange ? '#9bc0ff' : '#35455f'}
                  strokeWidth={1}
                />
              )
            })}
            <line
              x1={pad.left + ((computed.mean - xMin) / Math.max(xMax - xMin, 1)) * plotW}
              x2={pad.left + ((computed.mean - xMin) / Math.max(xMax - xMin, 1)) * plotW}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="#67d4a7"
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />
          </>
        ),
      }
    }

    const samples = 160
    const pts: Array<{ x: number; y: number }> = []
    for (let i = 0; i <= samples; i += 1) {
      const x = xMin + (i / samples) * (xMax - xMin)
      const y = dist === 'normal' ? normalPdf(x, mu, sigma) : expRate * Math.exp(-expRate * x)
      pts.push({ x, y })
    }
    const maxY = Math.max(...pts.map(p => p.y), 0.1) * 1.15
    const toY = (y: number) => pad.top + plotH - (y / maxY) * plotH

    const linePath = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(p.x).toFixed(2)} ${toY(p.y).toFixed(2)}`)
      .join(' ')

    const clampLow = Math.max(xMin, low)
    const clampHigh = Math.min(xMax, high)
    let shadePath = ''
    if (clampHigh > clampLow) {
      const shadePts: Array<{ x: number; y: number }> = []
      const sCount = 80
      for (let i = 0; i <= sCount; i += 1) {
        const x = clampLow + (i / sCount) * (clampHigh - clampLow)
        const y = dist === 'normal' ? normalPdf(x, mu, sigma) : expRate * Math.exp(-expRate * x)
        shadePts.push({ x, y })
      }
      shadePath = [
        `M ${toX(clampLow).toFixed(2)} ${toY(0).toFixed(2)}`,
        ...shadePts.map(p => `L ${toX(p.x).toFixed(2)} ${toY(p.y).toFixed(2)}`),
        `L ${toX(clampHigh).toFixed(2)} ${toY(0).toFixed(2)}`,
        'Z',
      ].join(' ')
    }

    const tickCount = 6
    const ticksX = Array.from({ length: tickCount + 1 }, (_, i) => {
      const val = xMin + (i / tickCount) * (xMax - xMin)
      return { label: val.toFixed(1), x: toX(val) }
    })

    return {
      maxY,
      ticksX,
      elements: (
        <>
          {shadePath && <path d={shadePath} fill="rgba(92, 147, 245, 0.34)" />}
          <path d={linePath} fill="none" stroke="#8cb7ff" strokeWidth={2.5} />
          {computed.mean >= xMin && computed.mean <= xMax && (
            <line
              x1={toX(computed.mean)}
              x2={toX(computed.mean)}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="#67d4a7"
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />
          )}
        </>
      ),
    }
  }, [computed, dist, expRate, high, low, mu, plotH, plotW, sigma])

  const visualizationContext = useMemo(() => {
    if (dist === 'normal') {
      return `Probability Distribution: Normal(mu=${mu.toFixed(2)}, sigma=${sigma.toFixed(2)}) | Interval [${low.toFixed(2)}, ${high.toFixed(2)}] | P(a<=X<=b)=${computed.prob.toFixed(4)} | E[X]=${computed.mean.toFixed(2)}, Var(X)=${computed.variance.toFixed(2)}`
    }
    if (dist === 'binomial') {
      return `Probability Distribution: Binomial(n=${nTrials}, p=${probP.toFixed(2)}) | Interval [${Math.ceil(low)}, ${Math.floor(high)}] | P(a<=X<=b)=${computed.prob.toFixed(4)} | E[X]=${computed.mean.toFixed(2)}, Var(X)=${computed.variance.toFixed(2)}`
    }
    if (dist === 'poisson') {
      return `Probability Distribution: Poisson(lambda=${lambda.toFixed(2)}) | Interval [${Math.ceil(low)}, ${Math.floor(high)}] | P(a<=X<=b)=${computed.prob.toFixed(4)} | E[X]=${computed.mean.toFixed(2)}, Var(X)=${computed.variance.toFixed(2)}`
    }
    return `Probability Distribution: Exponential(lambda=${expRate.toFixed(2)}) | Interval [${Math.max(0, low).toFixed(2)}, ${Math.max(0, high).toFixed(2)}] | P(a<=X<=b)=${computed.prob.toFixed(4)} | E[X]=${computed.mean.toFixed(2)}, Var(X)=${computed.variance.toFixed(2)}`
  }, [computed, dist, expRate, high, lambda, low, mu, nTrials, probP, sigma])

  const [xMin, xMax] = computed.domain

  return (
    <div className="viz-workspace">
      <div className="viz-grid">
        <section className="viz-controls-card">
          <span className="header-eyebrow">PARAMETERS &amp; INTERVAL</span>
          <label className="viz-field">
            <span>Distribution</span>
            <select value={dist} onChange={e => selectDist(e.target.value as DistributionKind)}>
              <option value="normal">Normal (Gaussian)</option>
              <option value="binomial">Binomial</option>
              <option value="poisson">Poisson</option>
              <option value="exponential">Exponential</option>
            </select>
          </label>

          {dist === 'normal' && (
            <>
              <label className="viz-slider">
                <div><span>Mean (μ)</span><b>{mu.toFixed(2)}</b></div>
                <input type="range" min={-4} max={4} step={0.25} value={mu} onChange={e => setMu(Number(e.target.value))} />
              </label>
              <label className="viz-slider">
                <div><span>Std Deviation (σ)</span><b>{sigma.toFixed(2)}</b></div>
                <input type="range" min={0.4} max={2.5} step={0.1} value={sigma} onChange={e => setSigma(Number(e.target.value))} />
              </label>
            </>
          )}

          {dist === 'binomial' && (
            <>
              <label className="viz-slider">
                <div><span>Trials (n)</span><b>{nTrials}</b></div>
                <input type="range" min={2} max={25} step={1} value={nTrials} onChange={e => setNTrials(Number(e.target.value))} />
              </label>
              <label className="viz-slider">
                <div><span>Success Prob (p)</span><b>{probP.toFixed(2)}</b></div>
                <input type="range" min={0.05} max={0.95} step={0.05} value={probP} onChange={e => setProbP(Number(e.target.value))} />
              </label>
            </>
          )}

          {dist === 'poisson' && (
            <label className="viz-slider">
              <div><span>Rate (λ)</span><b>{lambda.toFixed(1)}</b></div>
              <input type="range" min={0.5} max={15} step={0.5} value={lambda} onChange={e => setLambda(Number(e.target.value))} />
            </label>
          )}

          {dist === 'exponential' && (
            <label className="viz-slider">
              <div><span>Rate (λ)</span><b>{expRate.toFixed(1)}</b></div>
              <input type="range" min={0.2} max={3} step={0.1} value={expRate} onChange={e => setExpRate(Number(e.target.value))} />
            </label>
          )}

          <div className="viz-divider" />
          <label className="viz-slider">
            <div><span>Interval Lower Bound (a)</span><b>{intervalA.toFixed(1)}</b></div>
            <input
              type="range"
              min={xMin}
              max={xMax}
              step={computed.isDiscrete ? 1 : 0.25}
              value={intervalA}
              onChange={e => setIntervalA(Number(e.target.value))}
            />
          </label>
          <label className="viz-slider">
            <div><span>Interval Upper Bound (b)</span><b>{intervalB.toFixed(1)}</b></div>
            <input
              type="range"
              min={xMin}
              max={xMax}
              step={computed.isDiscrete ? 1 : 0.25}
              value={intervalB}
              onChange={e => setIntervalB(Number(e.target.value))}
            />
          </label>
        </section>

        <section className="viz-chart-card">
          <div className="viz-chart-head">
            <div>
              <h2>{computed.title}</h2>
              <div className="viz-formula"><MathText text={computed.formula} /></div>
            </div>
            <div className="viz-prob-badge">
              <span>Interval Probability</span>
              <strong>P({low.toFixed(1)} ≤ X ≤ {high.toFixed(1)}) = {computed.prob.toFixed(4)}</strong>
            </div>
          </div>

          <svg className="viz-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={computed.title}>
            {[0.25, 0.5, 0.75, 1].map(frac => {
              const y = pad.top + plotH * (1 - frac)
              return (
                <g key={frac}>
                  <line x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="#1f2736" strokeDasharray="3 3" />
                  <text x={pad.left - 8} y={y + 3} fill="#7d8ba3" fontSize={10} textAnchor="end">
                    {(svgContent.maxY * frac).toFixed(2)}
                  </text>
                </g>
              )
            })}
            <line x1={pad.left} x2={W - pad.right} y1={pad.top + plotH} y2={pad.top + plotH} stroke="#36445d" />
            <line x1={pad.left} x2={pad.left} y1={pad.top} y2={pad.top + plotH} stroke="#36445d" />
            {svgContent.elements}
            {svgContent.ticksX.map((tick, idx) => (
              <text key={idx} x={tick.x} y={H - 12} fill="#8a97ae" fontSize={10} textAnchor="middle">
                {tick.label}
              </text>
            ))}
          </svg>

          <div className="viz-stats-row">
            <div><span>Mean E[X]</span><strong>{computed.mean.toFixed(3)}</strong></div>
            <div><span>Variance Var(X)</span><strong>{computed.variance.toFixed(3)}</strong></div>
            <div><span>Std Dev σ</span><strong>{Math.sqrt(computed.variance).toFixed(3)}</strong></div>
            <div><span>Shaded Region</span><strong>{(computed.prob * 100).toFixed(1)}%</strong></div>
          </div>
        </section>
      </div>

      <VisualizerTutorPanel
        subject="Probability and Statistics"
        visualizationContext={visualizationContext}
        quickPrompts={[
          {
            label: 'Explain this distribution & parameters',
            prompt: 'Explain the shape, spread, and interval probability shown in my current probability distribution graph.',
          },
          {
            label: 'How do μ / σ / λ affect the curve?',
            prompt: 'Explain how changing these exact parameters changes the mean, variance, and probability mass in this distribution.',
          },
          {
            label: 'GATE DA intuition & example',
            prompt: 'Connect this distribution state to a concise GATE Data Science & AI intuition and check-for-understanding question.',
          },
        ]}
        profile={profile}
        onConversationUpdate={onConversationUpdate}
        onStartQuiz={onStartQuiz}
      />
    </div>
  )
}
