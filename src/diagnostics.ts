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
    const file = lang === 'c' ? 'main\\.c' : 'main\\.cpp'
    const re = new RegExp(`^${file}:(\\d+):(?:(\\d+):)?\\s*(fatal error|error|warning):\\s*(.+)$`, 'gm')
    for (const m of raw.matchAll(re)) {
      push({ line: Number(m[1]), col: m[2] ? Number(m[2]) : undefined, severity: m[3] === 'warning' ? 'warning' : 'error', message: m[4].trim() })
    }
    return out
  }

  if (lang === 'java') {
    for (const m of raw.matchAll(/^Main\.java:(\d+):\s*(error|warning):\s*(.+)$/gm)) {
      push({ line: Number(m[1]), severity: m[2] === 'warning' ? 'warning' : 'error', message: m[3].trim() })
    }
    return out
  }

  if (lang === 'python') {
    const lines = raw.replace(/\r\n/g, '\n').split('\n')
    let errLine = ''
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i]
      if (!line || /^\s/.test(line) || line.startsWith('Traceback (')) continue
      if (/^[A-Za-z_][\w.]*(?::\s*.+)?$/.test(line)) {
        errLine = line.trim()
        break
      }
    }
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^\s*File "main\.py", line (\d+)/)
      if (!m) continue
      const caretLine = lines[i + 1]?.startsWith('    ') && /^\s+[~^]+\s*$/.test(lines[i + 2] ?? '') ? lines[i + 2] : ''
      const caretPos = caretLine ? caretLine.indexOf('^') : -1
      push({
        line: Number(m[1]),
        col: caretPos >= 4 ? caretPos - 3 : undefined,
        severity: 'error',
        message: errLine || 'Error',
      })
    }
    return out
  }

  if (lang === 'ts' || lang === 'js') {
    const loc = raw.match(/\((\d+):(\d+)\)\s*$/) ?? raw.match(/\bline\s+(\d+)(?::(\d+))?/i)
    if (loc) {
      const message = raw.replace(/^(?:main\.ts|SyntaxError):\s*/, '').replace(/\s*\(\d+:\d+\)\s*$/, '').trim()
      push({ line: Number(loc[1]), col: loc[2] ? Number(loc[2]) : undefined, severity: 'error', message: message || raw.trim() })
    }
    return out
  }

  if (lang === 'go') {
    for (const m of raw.matchAll(/^(?:\/?(?:main|_)\.go:(\d+):(?:(\d+):)?|(\d+):(\d+):)\s*(.+)$/gm)) {
      const line = Number(m[1] ?? m[3])
      const colRaw = m[2] ?? m[4]
      push({ line, col: colRaw ? Number(colRaw) : undefined, severity: 'error', message: m[5].trim() })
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
