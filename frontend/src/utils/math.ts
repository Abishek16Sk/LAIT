export const KATEX_OPTIONS = {
  strict: false,
  throwOnError: false,
  errorColor: '#c9d7f0',
}

function fixLatexBody(expr: string): string {
  let fixed = expr
    // Unsupported \bm{x} -> \boldsymbol{x}
    .replace(/\\bm\s*\{([^{}]+)\}/g, '\\boldsymbol{$1}')
    .replace(/\\mathbbm\s*\{([^{}]+)\}/g, '\\mathbf{$1}')
    // Brace unbraced subscript/superscript font macros like h_\boldsymbol{\theta} -> h_{\boldsymbol{\theta}}
    .replace(/([_^])\\(boldsymbol|mathbf|mathrm|mathit|mathcal|mathbb|text)\s*\{([^{}]+)\}/g, '$1{\\$2{$3}}')
    // Brace multi-letter commands attached directly after _ or ^ without braces
    .replace(/([_^])(\\[a-zA-Z]+)(?![a-zA-Z{])/g, '$1{$2}')
  return fixed
}

export function sanitizeMathMarkdown(text: string): string {
  if (!text) return ''
  let normalized = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\[latex\]([\s\S]*?)\[\/latex\]/gi, (_m, f: string) => `$${fixLatexBody(f.trim())}$`)
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, f: string) => `\n$$\n${fixLatexBody(f.trim())}\n$$\n`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, f: string) => `$${fixLatexBody(f.trim())}$`)
    .replace(/\\begin\{equation\*?\}([\s\S]*?)\\end\{equation\*?\}/gi, (_m, f: string) => `\n$$\n${fixLatexBody(f.trim())}\n$$\n`)
    .replace(/\\begin\{align\*?\}([\s\S]*?)\\end\{align\*?\}/gi, (_m, f: string) => `\n$$\n\\begin{aligned}\n${fixLatexBody(f.trim())}\n\\end{aligned}\n$$\n`)

  // Fix existing $$...$$ blocks
  normalized = normalized.replace(/\$\$([\s\S]+?)\$\$/g, (_m, f: string) => `$$${fixLatexBody(f)}$$`)

  // Fix inline $...$ blocks and trim accidental spaces right inside $ ... $ so remark-math parses them
  normalized = normalized.replace(/(?<!\$)\$(?!\$)([^\n$]+?)(?<!\$)\$(?!\$)/g, (_m, f: string) => `$${fixLatexBody(f.trim())}$`)

  // Inside Markdown table lines, unescaped '|' inside inline $...$ splits GFM table cells.
  // Replace paired |...| with \lvert...\rvert and single | (conditional probability) with \mid.
  normalized = normalized
    .split('\n')
    .map(line => {
      if (!line.trimStart().startsWith('|')) return line
      return line.replace(/(?<!\$)\$(?!\$)([^\n$]+?)(?<!\$)\$(?!\$)/g, (_m, expr: string) => {
        const safe = expr
          .replace(/(?<!\\)\|([^|\n]+?)(?<!\\)\|/g, '\\lvert $1 \\rvert')
          .replace(/(?<!\\)\|/g, '\\mid ')
        return `$${safe}$`
      })
    })
    .join('\n')

  return normalized
}
