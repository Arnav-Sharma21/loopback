import test from 'node:test'
import assert from 'node:assert/strict'
import { transform } from 'sucrase'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { snippet } from '@codemirror/autocomplete'
import { escapeSnippetText, SNIPPET_PREFIX_RE, SNIPPETS } from './snippets.ts'
import type { Lang } from './run.ts'

const ALL_LANGS: Lang[] = ['cpp', 'c', 'java', 'python', 'js', 'ts', 'go', 'ruby', 'php']
const expandDefault = (tpl: string) => tpl.replace(/\$\{\d+(?::([^}]*))?\}/g, (_, def) => def ?? '')

test('every built-in snippet provides valid code with cursor/tab stops for every language', () => {
  assert.equal(SNIPPETS.length, 5)
  for (const snip of SNIPPETS) {
    assert.ok(snip.id.trim().length > 0, 'snippet id missing')
    assert.ok(SNIPPET_PREFIX_RE.test(snip.prefix), `invalid snippet prefix: ${snip.prefix}`)
    assert.ok(snip.title.trim().length > 0, 'snippet title missing')
    for (const lang of ALL_LANGS) {
      const body = snip.code[lang]
      assert.equal(typeof body, 'string', `${snip.id} missing ${lang}`)
      assert.ok(body.trim().length > 10, `${snip.id} for ${lang} is empty or too short`)
      assert.ok(/\$\{\d+/.test(body), `${snip.id} for ${lang} should place cursor inside/after snippet`)
    }
  }
})

test('C and Java built-in snippets work without missing FastScanner or malloc headers', () => {
  assert.ok(!SNIPPETS.some((s) => /\bFastScanner\b/.test(s.code.java)))
  const cDsu = SNIPPETS.find((s) => s.id === 'dsu')!.code.c
  assert.match(cDsu, /#include <stdlib\.h>/)
  const cBfs = SNIPPETS.find((s) => s.id === 'bfs')!.code.c
  assert.ok(!/\bmalloc\b/.test(cBfs))
})

test('js and ts snippets expand to valid JavaScript/TypeScript', () => {
  for (const snip of SNIPPETS) {
    assert.doesNotThrow(() => new Function(expandDefault(snip.code.js)), `JS syntax error in ${snip.id}`)
    const jsOut = transform(expandDefault(snip.code.ts), { transforms: ['typescript'], disableESTransforms: true }).code
    assert.doesNotThrow(() => new Function(jsOut), `TS syntax error in ${snip.id}`)
  }
})

test('escapeSnippetText preserves Ruby #{...} and JS ${...} literals through CodeMirror snippet()', () => {
  const rubyLine = 'puts "x=#{x}, y=${y}"'
  const escaped = escapeSnippetText(rubyLine)
  assert.equal(escaped, 'puts "x=#\\{x}, y=$\\{y}"')
  const state = EditorState.create({ doc: '' })
  let rendered = ''
  const fakeView = {
    state,
    dispatch(tr: { changes?: { from: number; to: number; insert: string } }) {
      rendered = state.update({ changes: tr.changes }).state.doc.toString()
    },
  } as unknown as EditorView
  snippet(escaped)(fakeView, null, 0, 0)
  assert.equal(rendered, rubyLine)
})

test('SNIPPET_PREFIX_RE rejects non-completable prefixes like 123', () => {
  assert.equal(SNIPPET_PREFIX_RE.test('123'), false)
  assert.equal(SNIPPET_PREFIX_RE.test('my sum'), false)
  assert.equal(SNIPPET_PREFIX_RE.test('dbg_1'), true)
})
