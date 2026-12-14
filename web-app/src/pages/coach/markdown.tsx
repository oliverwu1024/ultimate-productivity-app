import type { ReactNode } from 'react'

/** The coach's replies use a small inline subset: **bold**, *italic*,
 *  `code`. Rendered as React nodes (never innerHTML). */
export function renderInlineMarkdown(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*([^*]+)\*\*|(?<!\*)\*([^*\n]+)\*(?!\*)|`([^`]+)`/g
  let last = 0
  let m: RegExpExecArray | null
  let k = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1] !== undefined) out.push(<strong key={k++}>{m[1]}</strong>)
    else if (m[2] !== undefined) out.push(<em key={k++}>{m[2]}</em>)
    else out.push(<code key={k++} className="rounded-md bg-bg px-1.5 py-0.5 text-[0.9em]">{m[3]}</code>)
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
