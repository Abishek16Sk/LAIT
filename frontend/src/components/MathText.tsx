import { BlockMath, InlineMath } from 'react-katex'

type MathPart = { kind: 'text' | 'inline' | 'block'; value: string }

function splitMath(text: string): MathPart[] {
  const parts: MathPart[] = []
  const pattern = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g
  let cursor = 0
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > cursor) parts.push({ kind: 'text', value: text.slice(cursor, index) })
    if (match[1] !== undefined) parts.push({ kind: 'block', value: match[1] })
    else if (match[2] !== undefined) parts.push({ kind: 'block', value: match[2] })
    else parts.push({ kind: 'inline', value: match[3] ?? match[4] })
    cursor = index + match[0].length
  }
  if (cursor < text.length) parts.push({ kind: 'text', value: text.slice(cursor) })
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
