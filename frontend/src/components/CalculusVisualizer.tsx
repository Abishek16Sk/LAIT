import { useMemo, useState, type ReactNode } from 'react'
import MathText from './MathText'
import VisualizerTutorPanel from './VisualizerTutorPanel'
import type { ConversationSummary, LearnerProfile } from '../types/lait'

type CalculusMode = 'derivative' | 'integral' | 'gradient_descent'
type FnKey = 'quad' | 'cubic' | 'sine' | 'exp'

type CalculusVisualizerProps = {
  profile: LearnerProfile
  onConversationUpdate: (conversation: ConversationSummary) => void
  onStartQuiz: (subject: string) => void
}

const FUNCTIONS: Record<FnKey, {
  label: string
  latex: string
  f: (x: number) => number
  df: (x: number) => number
  d2f: (x: number) => number
}> = {
  quad: {
    label: 'f(x) = 0.25x² − 0.5x + 1',
    latex: '$f(x) = 0.25x^2 - 0.5x + 1$',
    f: x => 0.25 * x * x - 0.5 * x + 1,
    df: x => 0.5 * x - 0.5,
    d2f: () => 0.5,
  },
  cubic: {
    label: 'f(x) = 0.15x³ − 1.2x + 1',
    latex: '$f(x) = 0.15x^3 - 1.2x + 1$',
    f: x => 0.15 * x * x * x - 1.2 * x + 1,
    df: x => 0.45 * x * x - 1.2,
    d2f: x => 0.9 * x,
  },
  sine: {
    label: 'f(x) = sin(x) + 0.25x + 1.5',
    latex: '$f(x) = \\sin(x) + 0.25x + 1.5$',
    f: x => Math.sin(x) + 0.25 * x + 1.5,
    df: x => Math.cos(x) + 0.25,
    d2f: x => -Math.sin(x),
  },
  exp: {
    label: 'f(x) = e^(0.35x)',
    latex: '$f(x) = e^{0.35x}$',
    f: x => Math.exp(0.35 * x),
    df: x => 0.35 * Math.exp(0.35 * x),
    d2f: x => 0.1225 * Math.exp(0.35 * x),
  },
}

function simpsonIntegral(fn: (x: number) => number, a: number, b: number, n = 80): number {
  if (Math.abs(b - a) < 1e-9) return 0
  const h = (b - a) / n
  let sum = fn(a) + fn(b)
  for (let i = 1; i < n; i += 1) {
    sum += (i % 2 === 0 ? 2 : 4) * fn(a + i * h)
  }
  return (h / 3) * sum
}

export default function CalculusVisualizer({
  profile,
  onConversationUpdate,
  onStartQuiz,
}: CalculusVisualizerProps) {
  const [mode, setMode] = useState<CalculusMode>('derivative')
  const [fnKey, setFnKey] = useState<FnKey>('quad')
  const [x0, setX0] = useState(1.5)
  const [boundA, setBoundA] = useState(-1)
  const [boundB, setBoundB] = useState(2.5)
  const [curvatureK, setCurvatureK] = useState(1.2)
  const [alpha, setAlpha] = useState(0.35)
  const [w0, setW0] = useState(3.2)
  const [steps, setSteps] = useState(10)

  const activeFn = FUNCTIONS[fnKey]
  const low = Math.min(boundA, boundB)
  const high = Math.max(boundA, boundB)

  const gdTrace = useMemo(() => {
    const loss = (w: number) => 0.5 * curvatureK * w * w + 0.3
    const grad = (w: number) => curvatureK * w
    const points: Array<{ step: number; w: number; j: number }> = [{ step: 0, w: w0, j: loss(w0) }]
    let w = w0
    for (let t = 1; t <= steps; t += 1) {
      w = w - alpha * grad(w)
      if (!Number.isFinite(w) || Math.abs(w) > 50) {
        points.push({ step: t, w: Math.sign(w || 1) * 50, j: loss(Math.sign(w || 1) * 50) })
        break
      }
      points.push({ step: t, w, j: loss(w) })
    }
    const stabilityLimit = 2 / curvatureK
    const regime =
      alpha < 1 / curvatureK
        ? 'Monotonic convergence (0 < α < 1/k)'
        : alpha < stabilityLimit
          ? 'Oscillating convergence (1/k ≤ α < 2/k)'
          : 'Diverging / Overshooting (α ≥ 2/k)'
    return { points, stabilityLimit, regime, loss }
  }, [alpha, curvatureK, steps, w0])

  const metrics = useMemo(() => {
    if (mode === 'derivative') {
      const fx = activeFn.f(x0)
      const dfx = activeFn.df(x0)
      const d2fx = activeFn.d2f(x0)
      const trend = Math.abs(dfx) < 0.03 ? 'Stationary point' : dfx > 0 ? 'Increasing' : 'Decreasing'
      const curvature = Math.abs(d2fx) < 0.03 ? 'Inflection / linear' : d2fx > 0 ? 'Convex (curving up)' : 'Concave (curving down)'
      return { fx, dfx, d2fx, trend, curvature }
    }
    if (mode === 'integral') {
      const area = simpsonIntegral(activeFn.f, low, high)
      return { area }
    }
    const last = gdTrace.points[gdTrace.points.length - 1]
    return { finalW: last.w, finalJ: last.j, regime: gdTrace.regime }
  }, [activeFn, gdTrace, high, low, mode, x0])

  const W = 680
  const H = 290
  const pad = { left: 48, right: 20, top: 22, bottom: 36 }
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom

  const chart = useMemo(() => {
    const xMin = -4
    const xMax = 4
    const samples = 160
    const fn = mode === 'gradient_descent' ? gdTrace.loss : activeFn.f
    const curvePts: Array<{ x: number; y: number }> = []
    for (let i = 0; i <= samples; i += 1) {
      const x = xMin + (i / samples) * (xMax - xMin)
      curvePts.push({ x, y: fn(x) })
    }
    const ys = curvePts.map(p => p.y)
    const yMin = Math.min(0, ...ys) - 0.5
    const yMax = Math.max(2, ...ys) + 0.5
    const toX = (x: number) => pad.left + ((x - xMin) / (xMax - xMin)) * plotW
    const toY = (y: number) => pad.top + plotH - ((y - yMin) / Math.max(yMax - yMin, 1e-6)) * plotH

    const linePath = curvePts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(p.x).toFixed(2)} ${toY(p.y).toFixed(2)}`)
      .join(' ')

    const zeroY = toY(0)
    const zeroX = toX(0)

    let overlay: ReactNode = null
    if (mode === 'derivative') {
      const y0 = activeFn.f(x0)
      const slope = activeFn.df(x0)
      const tx1 = Math.max(xMin, x0 - 1.5)
      const tx2 = Math.min(xMax, x0 + 1.5)
      overlay = (
        <>
          <line
            x1={toX(tx1)}
            y1={toY(y0 + slope * (tx1 - x0))}
            x2={toX(tx2)}
            y2={toY(y0 + slope * (tx2 - x0))}
            stroke="#67d4a7"
            strokeWidth={2.2}
            strokeDasharray="6 4"
          />
          <circle cx={toX(x0)} cy={toY(y0)} r={5.5} fill="#8cb7ff" stroke="#0c111a" strokeWidth={2} />
        </>
      )
    } else if (mode === 'integral') {
      const shadePts: Array<{ x: number; y: number }> = []
      const count = 80
      for (let i = 0; i <= count; i += 1) {
        const x = low + (i / count) * (high - low)
        shadePts.push({ x, y: activeFn.f(x) })
      }
      const shadePath = [
        `M ${toX(low).toFixed(2)} ${zeroY.toFixed(2)}`,
        ...shadePts.map(p => `L ${toX(p.x).toFixed(2)} ${toY(p.y).toFixed(2)}`),
        `L ${toX(high).toFixed(2)} ${zeroY.toFixed(2)}`,
        'Z',
      ].join(' ')
      overlay = <path d={shadePath} fill="rgba(92, 147, 245, 0.34)" />
    } else {
      const clampedPts = gdTrace.points.filter(pt => pt.w >= xMin - 0.5 && pt.w <= xMax + 0.5)
      const tracePath = clampedPts
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(pt.w).toFixed(2)} ${toY(pt.j).toFixed(2)}`)
        .join(' ')
      overlay = (
        <>
          {clampedPts.length > 1 && <path d={tracePath} fill="none" stroke="#f5a962" strokeWidth={2} strokeDasharray="4 3" />}
          {clampedPts.map((pt, idx) => (
            <circle
              key={pt.step}
              cx={toX(pt.w)}
              cy={toY(pt.j)}
              r={idx === 0 || idx === clampedPts.length - 1 ? 5 : 3.5}
              fill={idx === clampedPts.length - 1 ? '#67d4a7' : '#f5a962'}
              stroke="#0c111a"
              strokeWidth={1.5}
            />
          ))}
        </>
      )
    }

    return {
      yTicks: [0, 0.25, 0.5, 0.75, 1].map(frac => ({
        val: yMin + frac * (yMax - yMin),
        y: pad.top + plotH * (1 - frac),
      })),
      xTicks: [-4, -2, 0, 2, 4].map(val => ({ val, x: toX(val) })),
      zeroX,
      zeroY,
      linePath,
      overlay,
    }
  }, [activeFn, gdTrace, high, low, mode, plotH, plotW, x0])

  const visualizationContext = useMemo(() => {
    if (mode === 'derivative') {
      return `Calculus Derivative & Tangent: ${activeFn.label} at x0=${x0.toFixed(2)} | f(x0)=${(metrics.fx ?? 0).toFixed(3)}, slope f'(x0)=${(metrics.dfx ?? 0).toFixed(3)}, curvature f''(x0)=${(metrics.d2fx ?? 0).toFixed(3)} (${metrics.trend}, ${metrics.curvature})`
    }
    if (mode === 'integral') {
      return `Calculus Definite Integral: ${activeFn.label} over [${low.toFixed(2)}, ${high.toFixed(2)}] | Integral = ${(metrics.area ?? 0).toFixed(4)}`
    }
    return `Optimization Gradient Descent: J(w) = 0.5*${curvatureK.toFixed(2)}*w^2 + 0.3 | alpha=${alpha.toFixed(2)}, w0=${w0.toFixed(2)}, steps=${steps} | final w=${(metrics.finalW ?? 0).toFixed(4)}, J(w)=${(metrics.finalJ ?? 0).toFixed(4)} | ${gdTrace.regime}`
  }, [activeFn, alpha, curvatureK, gdTrace.regime, high, low, metrics, mode, steps, w0, x0])

  return (
    <div className="viz-workspace">
      <div className="viz-grid">
        <section className="viz-controls-card">
          <span className="header-eyebrow">CALCULUS &amp; OPTIMIZATION LAB</span>
          <label className="viz-field">
            <span>Concept Mode</span>
            <select value={mode} onChange={e => setMode(e.target.value as CalculusMode)}>
              <option value="derivative">Derivatives &amp; Tangent Line</option>
              <option value="integral">Definite Integral (Area)</option>
              <option value="gradient_descent">Gradient Descent Optimization</option>
            </select>
          </label>

          {mode !== 'gradient_descent' ? (
            <label className="viz-field">
              <span>Function f(x)</span>
              <select value={fnKey} onChange={e => setFnKey(e.target.value as FnKey)}>
                {(Object.keys(FUNCTIONS) as FnKey[]).map(key => (
                  <option key={key} value={key}>{FUNCTIONS[key].label}</option>
                ))}
              </select>
            </label>
          ) : null}

          {mode === 'derivative' && (
            <label className="viz-slider">
              <div><span>Evaluation Point (x₀)</span><b>{x0.toFixed(2)}</b></div>
              <input type="range" min={-3.5} max={3.5} step={0.1} value={x0} onChange={e => setX0(Number(e.target.value))} />
            </label>
          )}

          {mode === 'integral' && (
            <>
              <label className="viz-slider">
                <div><span>Lower Bound (a)</span><b>{boundA.toFixed(2)}</b></div>
                <input type="range" min={-3.5} max={3.5} step={0.25} value={boundA} onChange={e => setBoundA(Number(e.target.value))} />
              </label>
              <label className="viz-slider">
                <div><span>Upper Bound (b)</span><b>{boundB.toFixed(2)}</b></div>
                <input type="range" min={-3.5} max={3.5} step={0.25} value={boundB} onChange={e => setBoundB(Number(e.target.value))} />
              </label>
            </>
          )}

          {mode === 'gradient_descent' && (
            <>
              <label className="viz-slider">
                <div><span>Learning Rate (α)</span><b>{alpha.toFixed(2)}</b></div>
                <input type="range" min={0.05} max={2.2} step={0.05} value={alpha} onChange={e => setAlpha(Number(e.target.value))} />
              </label>
              <label className="viz-slider">
                <div><span>Curvature (k)</span><b>{curvatureK.toFixed(2)}</b></div>
                <input type="range" min={0.5} max={2.5} step={0.1} value={curvatureK} onChange={e => setCurvatureK(Number(e.target.value))} />
              </label>
              <label className="viz-slider">
                <div><span>Starting Point (w₀)</span><b>{w0.toFixed(2)}</b></div>
                <input type="range" min={-3.5} max={3.5} step={0.2} value={w0} onChange={e => setW0(Number(e.target.value))} />
              </label>
              <label className="viz-slider">
                <div><span>Iterations (T)</span><b>{steps}</b></div>
                <input type="range" min={1} max={20} step={1} value={steps} onChange={e => setSteps(Number(e.target.value))} />
              </label>
            </>
          )}
        </section>

        <section className="viz-chart-card">
          <div className="viz-chart-head">
            <div>
              <h2>
                {mode === 'derivative'
                  ? 'Tangent Line & Curvature'
                  : mode === 'integral'
                    ? 'Definite Integral & Signed Area'
                    : 'Gradient Descent Trajectory'}
              </h2>
              <div className="viz-formula">
                <MathText
                  text={
                    mode === 'gradient_descent'
                      ? `$J(w) = \\frac{1}{2}(${curvatureK.toFixed(1)})w^2 + 0.3,\\quad w_{t+1} = w_t - \\alpha \\nabla J(w_t)$`
                      : activeFn.latex
                  }
                />
              </div>
            </div>
            <div className="viz-prob-badge">
              <span>{mode === 'derivative' ? 'Slope f\'(x₀)' : mode === 'integral' ? 'Integral Value' : 'Stability Regime'}</span>
              <strong>
                {mode === 'derivative'
                  ? `f'(${x0.toFixed(1)}) = ${(metrics.dfx ?? 0).toFixed(3)}`
                  : mode === 'integral'
                    ? `∫ = ${(metrics.area ?? 0).toFixed(4)}`
                    : gdTrace.regime}
              </strong>
            </div>
          </div>

          <svg className="viz-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Calculus visualization">
            {chart.yTicks.map((t, i) => (
              <g key={i}>
                <line x1={pad.left} x2={W - pad.right} y1={t.y} y2={t.y} stroke="#1f2736" strokeDasharray="3 3" />
                <text x={pad.left - 8} y={t.y + 3} fill="#7d8ba3" fontSize={10} textAnchor="end">{t.val.toFixed(1)}</text>
              </g>
            ))}
            <line x1={pad.left} x2={W - pad.right} y1={chart.zeroY} y2={chart.zeroY} stroke="#36445d" />
            <line x1={chart.zeroX} x2={chart.zeroX} y1={pad.top} y2={pad.top + plotH} stroke="#36445d" />
            {chart.overlay}
            <path d={chart.linePath} fill="none" stroke="#8cb7ff" strokeWidth={2.5} />
            {chart.xTicks.map(t => (
              <text key={t.val} x={t.x} y={H - 12} fill="#8a97ae" fontSize={10} textAnchor="middle">{t.val}</text>
            ))}
          </svg>

          {mode === 'derivative' && (
            <div className="viz-stats-row">
              <div><span>Value f(x₀)</span><strong>{(metrics.fx ?? 0).toFixed(3)}</strong></div>
              <div><span>Slope f'(x₀)</span><strong>{(metrics.dfx ?? 0).toFixed(3)}</strong></div>
              <div><span>Second Deriv f''(x₀)</span><strong>{(metrics.d2fx ?? 0).toFixed(3)}</strong></div>
              <div><span>Behavior</span><strong>{metrics.curvature}</strong></div>
            </div>
          )}
          {mode === 'integral' && (
            <div className="viz-stats-row">
              <div><span>Bounds</span><strong>[{low.toFixed(2)}, {high.toFixed(2)}]</strong></div>
              <div><span>Signed Area</span><strong>{(metrics.area ?? 0).toFixed(4)}</strong></div>
              <div><span>Width</span><strong>{(high - low).toFixed(2)}</strong></div>
              <div><span>Mean Height</span><strong>{((metrics.area ?? 0) / Math.max(high - low, 1e-6)).toFixed(3)}</strong></div>
            </div>
          )}
          {mode === 'gradient_descent' && (
            <div className="viz-stats-row">
              <div><span>Final w</span><strong>{(metrics.finalW ?? 0).toFixed(4)}</strong></div>
              <div><span>Final Loss J(w)</span><strong>{(metrics.finalJ ?? 0).toFixed(4)}</strong></div>
              <div><span>Stability Limit 2/k</span><strong>{gdTrace.stabilityLimit.toFixed(2)}</strong></div>
              <div><span>Steps Plotted</span><strong>{gdTrace.points.length - 1}</strong></div>
            </div>
          )}
        </section>
      </div>

      <VisualizerTutorPanel
        subject="Calculus and Optimization"
        visualizationContext={visualizationContext}
        quickPrompts={[
          {
            label: 'Explain current graph state',
            prompt: 'Explain the calculus or optimization behavior shown in my current graph state step by step.',
          },
          {
            label: 'Why does α / x₀ / [a,b] behave this way?',
            prompt: 'Explain the sensitivity of the current parameter setting and what happens if I increase or decrease it.',
          },
          {
            label: 'GATE DA optimization takeaway',
            prompt: 'Give me the key GATE Data Science & AI exam takeaway from this visualization and ask one short check question.',
          },
        ]}
        profile={profile}
        onConversationUpdate={onConversationUpdate}
        onStartQuiz={onStartQuiz}
      />
    </div>
  )
}
