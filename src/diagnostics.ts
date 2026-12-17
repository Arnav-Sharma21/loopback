import type { Diagnostic } from '@codemirror/lint'
import type { Text } from '@codemirror/state'
import type { Lang } from './run.ts'

export type ParsedDiagnostic = {
  line: number
  col?: number
  message: string
  severity: 'error' | 'warning'
}

export function parseCompileErrors(lang: Lang, raw: string): ParsedDiagnostic[] {
  if (!raw.trim()) return []
  const out: ParsedDiagnostic[] = []
  const seen = new Set<string>()
  const push = (d: ParsedDiagnostic) => {
    if (!Number.isFinite(d.line) || d.line < 1) return
    const key = `${d.line}:${d.col ?? 0}:${d.message}`
    if (seen.has(key)) return
    seen.add(key)
    out.push(d)
  }

  if (lang === 'c' || lang === 'cpp') {
    for (const m of raw.matchAll(/^(?:main\.(?:c|cpp)|[^:\s]+):(\d+):(?:(\d+):)?\s*(fatal error|error|warning):\s*(.+)$/gm)) {
      push({ line: Number(m[1]), col: m[2] ? Number(m[2]) : undefined, severity: m[3] === 'warning' ? 'warning' : 'error', message: m[4].trim() })
    }
    return out
  }

  if (lang === 'java') {
    for (const m of raw.matchAll(/^(?:Main\.java|[^:\s]+\.java):(\d+):\s*(error|warning):\s*(.+)$/gm)) {
      push({ line: Number(m[1]), severity: m[2] === 'warning' ? 'warning' : 'error', message: m[3].trim() })
    }
    return out
  }

  if (lang === 'python') {
    const fileRe = /File "[^"]+", line (\d+)/g
    let match: RegExpExecArray | null
    while ((match = fileRe.exec(raw)) !== null) {
      const rest = raw.slice(match.index + match[0].length)
      const errMatch = rest.match(/\n([A-Za-z_]*Error|SyntaxError|IndentationError|TabError):\s*(.+)/)
      const caretMatch = rest.match(/\n\s+(\^+)\s*\n/)
      push({
        line: Number(match[1]),
        col: caretMatch ? caretMatch[0].indexOf('^') : undefined,
        severity: 'error',
        message: errMatch ? `${errMatch[1]}: ${errMatch[2].trim()}` : 'SyntaxError',
      })
    }
    return out
  }

  if (lang === 'ts' || lang === 'js') {
    const loc = raw.match(/\((\d+):(\d+)\)\s*$/) ?? raw.match(/\bline\s+(\d+)(?::(\d+))?/i)
    if (loc) {
      const message = raw.replace(/^(?:main\.ts|SyntaxError):\s*/, '').replace(/\s*\(\d+:\d+\)\s*$/, '').trim()
      push({ line: Number(loc[1]), col: loc[2] ? Number(loc[2]) + 1 : undefined, severity: 'error', message: message || raw.trim() })
    }
    return out
  }

  if (lang === 'go') {
    for (const m of raw.matchAll(/(?:\/?main\.go):(\d+):(?:(\d+):)?\s*(.+)$/gm)) {
      push({ line: Number(m[1]), col: m[2] ? Number(m[2]) : undefined, severity: 'error', message: m[3].trim() })
    }
    return out
  }

  if (lang === 'ruby') {
    for (const m of raw.matchAll(/(?:\/?main\.rb):(\d+):\s*(.+)$/gm)) {
      push({ line: Number(m[1]), severity: 'error', message: m[2].trim() })
    }
    return out
  }

  if (lang === 'php') {
    for (const m of raw.matchAll(/^(.+?)\s+in\s+\/?main\.php\s+on\s+line\s+(\d+)/gm)) {
      push({ line: Number(m[2]), severity: 'error', message: m[1].replace(/^(?:Parse|Fatal)\s+error:\s*/i, '').trim() })
    }
    return out
  }

  return out
}

export function toCodeMirrorDiagnostics(doc: Text, items: ParsedDiagnostic[]): Diagnostic[] {
  return items.map((d) => {
    const lineNum = Math.max(1, Math.min(doc.lines, d.line))
    const lineInfo = doc.line(lineNum)
    let from = lineInfo.from
    let to = lineInfo.to
    if (d.col && d.col >= 1) {
      const colPos = Math.min(lineInfo.to, lineInfo.from + d.col - 1)
      from = colPos
      to = Math.min(lineInfo.to, colPos + 1)
      if (from === to && from > lineInfo.from) from = from - 1
    } else {
      const lead = lineInfo.text.search(/\S/)
      if (lead >= 0) from = lineInfo.from + lead
    }
    if (from === to && lineInfo.to > lineInfo.from) {
      from = lineInfo.from
      to = lineInfo.to
    }
    return { from, to, severity: d.severity, message: d.message }
  })
}
