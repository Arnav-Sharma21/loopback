export type SamplePair = { input: string; expected: string }

const HEADER_RE = /^(?:sample\s+)?(input|output)(?:\s*#?\d+)?\s*:?\s*$/i

// Parses pasted Codeforces / AtCoder sample blocks without stripping leading spaces or blank lines inside samples.
export function parseBulkSamples(raw: string): SamplePair[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!normalized.trim()) return []

  const lines = normalized.split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()

  const blocks: { kind: 'input' | 'output'; lines: string[] }[] = []
  for (const line of lines) {
    const match = line.trim().match(HEADER_RE)
    if (match) {
      blocks.push({ kind: match[1].toLowerCase() as 'input' | 'output', lines: [] })
      continue
    }
    if (blocks.length) blocks[blocks.length - 1].lines.push(line)
  }

  const toText = (blockLines: string[]) => {
    const out = [...blockLines]
    while (out.length && out[out.length - 1] === '') out.pop()
    return out.length ? out.join('\n') + '\n' : ''
  }

  const pairs: SamplePair[] = []
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].kind !== 'input') continue
    const input = toText(blocks[i].lines)
    let expected = ''
    if (blocks[i + 1]?.kind === 'output') {
      expected = toText(blocks[i + 1].lines)
      i++
    }
    if (input.length > 0 || expected.length > 0) pairs.push({ input, expected })
  }
  return pairs
}
