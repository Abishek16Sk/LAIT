import { BlockMath, InlineMath } from 'react-katex'

type MathPart = { kind: 'text' | 'inline' | 'block'; value: string }

function splitMath(text: string): MathPart[] {
  const cleaned = text.replace(/<br\s*\/?>/gi, '\n')
  const parts: MathPart[] = []
  const pattern = /\[latex\]([\s\S]+?)\[\/latex\]|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/gi
  let cursor = 0
  for (const match of cleaned.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > cursor) parts.push({ kind: 'text', value: cleaned.slice(cursor, index) })
    if (match[1] !== undefined) parts.push({ kind: 'inline', value: match[1] })
    else if (match[2] !== undefined) parts.push({ kind: 'block', value: match[2] })
    else if (match[3] !== undefined) parts.push({ kind: 'block', value: match[3] })
    else parts.push({ kind: 'inline', value: match[4] ?? match[5] ?? match[6] })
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
