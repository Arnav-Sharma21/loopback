import test from 'node:test'
import assert from 'node:assert/strict'
import { transform } from 'sucrase'
import { EditorState } from '@codemirror/state'
import { indentUnit } from '@codemirror/language'
import { snippet } from '@codemirror/autocomplete'
import { SNIPPET_PREFIX_RE, SNIPPETS, snippetTemplate } from './snippets.ts'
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

// Runs the template through CodeMirror's own snippet() on an empty document.
function insert(body: string) {
  let state = EditorState.create({ doc: '', extensions: indentUnit.of('\t') })
  const view = { get state() { return state }, dispatch: (tr: { state: EditorState }) => { state = tr.state } }
  snippet(snippetTemplate(body))(view as never, null, 0, 0)
  const { from, to } = state.selection.main
  return { text: state.doc.toString(), from, to }
}

test('snippet bodies keep Ruby #{x} and JS ${x} interpolation, with the caret after the text', () => {
  const ruby = 'puts "x=#{x}, y=${y}"\n'
  assert.deepEqual(insert(ruby), { text: ruby, from: ruby.length, to: ruby.length })
  const js = 'print(`${a} + ${b}`.replace(/\\{/g, ""));'
  assert.deepEqual(insert(js), { text: js, from: js.length, to: js.length })
})

test('numbered tab stops still work, and the braces around them stay', () => {
  assert.deepEqual(insert('long long ${1:val} = ${2:42};'), { text: 'long long val = 42;', from: 10, to: 13 })
  assert.deepEqual(insert('puts "#{${1:x}}"'), { text: 'puts "#{x}"', from: 8, to: 9 })
  for (const snip of SNIPPETS) {
    for (const lang of ALL_LANGS) assert.equal(insert(snip.code[lang]).text, expandDefault(snip.code[lang]), `${snip.id} for ${lang}`)
  }
})

test('SNIPPET_PREFIX_RE rejects non-completable prefixes like 123', () => {
  assert.equal(SNIPPET_PREFIX_RE.test('123'), false)
  assert.equal(SNIPPET_PREFIX_RE.test('my sum'), false)
  assert.equal(SNIPPET_PREFIX_RE.test('dbg_1'), true)
})
