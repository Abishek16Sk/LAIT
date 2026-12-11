import { BlockMath, InlineMath } from 'react-katex'
import { sanitizeMathMarkdown } from '../utils/math'

type MathPart = { kind: 'text' | 'inline' | 'block'; value: string }

function splitMath(text: string): MathPart[] {
  const cleaned = sanitizeMathMarkdown(text)
  const parts: MathPart[] = []
  const pattern = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g
  let cursor = 0
  for (const match of cleaned.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > cursor) parts.push({ kind: 'text', value: cleaned.slice(cursor, index) })
    if (match[1] !== undefined) parts.push({ kind: 'block', value: match[1] })
    else if (match[2] !== undefined) parts.push({ kind: 'inline', value: match[2] })
    cursor = index + match[0].length
  }
  if (cursor < cleaned.length) parts.push({ kind: 'text', value: cleaned.slice(cursor) })
  return parts
}

export default function MathText({ text }: { text: string }) {
  const renderError = (error: Error) => <span className="math-error">{error.message}</span>
  return <>
    {splitMath(text).map((part, index) => part.kind === 'block'
      ? <BlockMath key={index} math={part.value} renderError={renderError} />
      : part.kind === 'inline'
        ? <InlineMath key={index} math={part.value} renderError={renderError} />
        : <span key={index} style={{ whiteSpace: 'pre-wrap' }}>{part.value}</span>)}
  </>
}
