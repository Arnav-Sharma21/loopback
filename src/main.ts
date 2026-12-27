import './style.css'
import { basicSetup } from 'codemirror'
import { EditorView, keymap } from '@codemirror/view'
import { Compartment, Prec } from '@codemirror/state'
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import { completeAnyWord, snippet, snippetCompletion, type CompletionContext } from '@codemirror/autocomplete'
import { lintGutter, setDiagnostics } from '@codemirror/lint'
import { EditorState } from '@codemirror/state'
import { cpp } from '@codemirror/lang-cpp'
import { java } from '@codemirror/lang-java'
import { python } from '@codemirror/lang-python'
import { go } from '@codemirror/lang-go'
import { javascript } from '@codemirror/lang-javascript'
import { php } from '@codemirror/lang-php'
import { StreamLanguage, type LanguageSupport } from '@codemirror/language'
import { ruby } from '@codemirror/legacy-modes/mode/ruby'
import { canStop, prepare, stop, type Lang, type Prepared, type RunResult } from './run.ts'
import { onCompilerDownload } from './runners/cpp.ts'
import { decodeShare, encodeShare, normalize, sameOutput, type Verdict } from './judge.ts'
import { SNIPPET_PREFIX_RE, SNIPPETS, snippetTemplate, type CustomSnippet } from './snippets.ts'
import { parseCompileErrors, toCodeMirrorDiagnostics, type ParsedDiagnostic } from './diagnostics.ts'
import { parseBulkSamples } from './samples.ts'
import { inject } from '@vercel/analytics'

type Test = { input: string; expected: string }
type Outcome = { verdict: Verdict | 'ran' | 'running' | 'stopped'; result?: RunResult; expected?: string }

const NAMES: Record<Lang, string> = {
  cpp: 'C++', c: 'C', java: 'Java', python: 'Python', js: 'JavaScript', ts: 'TypeScript', go: 'Go', ruby: 'Ruby', php: 'PHP',
}
const TIME_LIMIT: Record<Lang, number> = { c: 2000, cpp: 2000, java: 5000, python: 5000, js: 5000, ts: 5000, go: 5000, ruby: 5000, php: 5000 }
const TEMPLATES: Record<Lang, string> = {
  cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    long long a, b;
    cin >> a >> b;
    cout << a + b << "\\n";
}
`,
  java: `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        StringTokenizer st = new StringTokenizer(br.readLine());
        long a = Long.parseLong(st.nextToken());
        long b = Long.parseLong(st.nextToken());
        System.out.println(a + b);
    }
}
`,
  python: `import sys
input = sys.stdin.readline

a, b = map(int, input().split())
print(a + b)
`,
  c: `#include <stdio.h>

int main(void) {
    long long a, b;
    scanf("%lld %lld", &a, &b);
    printf("%lld\\n", a + b);
    return 0;
}
`,
  js: `// input() returns the next line, or null at the end. print() writes a line.
const [a, b] = input().split(' ').map(Number);
print(a + b);
`,
  ts: `// input() returns the next line, or null at the end. print() writes a line.
const [a, b]: number[] = input()!.split(' ').map(Number);
print(a + b);
`,
  go: `package main

import (
	"bufio"
	"fmt"
	"os"
)

func main() {
	reader := bufio.NewReader(os.Stdin)
	var a, b int64
	fmt.Fscan(reader, &a, &b)
	fmt.Println(a + b)
}
`,
  ruby: `a, b = gets.split.map(&:to_i)
puts a + b
`,
  php: `<?php
[$a, $b] = array_map('intval', explode(' ', trim(fgets(STDIN))));
echo $a + $b, "\\n";
`,
}
const VERDICT_TEXT: Record<Outcome['verdict'], string> = {
  AC: 'Accepted', WA: 'Wrong answer', TLE: 'Time limit exceeded', RE: 'Runtime error', CE: 'Compile error', ran: 'Finished', running: 'Running', stopped: 'Stopped',
}

// ---- state (persisted per browser) ----
const load = <T>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem('loopback:' + key) ?? 'null') ?? fallback } catch { return fallback }
}
// Returns false when storage is full (a very large input), so the caller can say it won't survive a reload.
const save = (key: string, value: unknown) => {
  try { localStorage.setItem('loopback:' + key, JSON.stringify(value)); return true } catch { return false }
}

let lang: Lang = load('lang', 'cpp')
const LANGS = Object.keys(NAMES) as Lang[]
const code = Object.fromEntries(LANGS.map((l) => [l, load('code:' + l, TEMPLATES[l])])) as Record<Lang, string>
let stdin: string = load('stdin', '2 3\n')
let tests: Test[] = load('tests', [])
let outcomes: (Outcome | undefined)[] = []
let cache: { key: string; prepared: Prepared } | undefined
let lastRun: { input: string; stdout: string } | null = null
let busy = false
let activeRunLang: Lang | undefined
let runSeq = 0
let stopRequested = false
let cancelWait: (() => void) | undefined
const started = new Set<Lang>()

// Registered early, and awaited before the first run so the toolchains are cached for offline use.
const serviceWorkerReady: Promise<unknown> =
  import.meta.env.PROD && 'serviceWorker' in navigator
    ? Promise.race([
        navigator.serviceWorker.register('sw.js')
          .then(() => navigator.serviceWorker.ready)
          .then(() => navigator.serviceWorker.controller ?? new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }))),
        new Promise((r) => setTimeout(r, 4000)), // never let a stuck worker block running code
      ])
    : Promise.resolve()

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T
const statusEl = $('#status')
const compileErrorEl = $('#compile-error')
const jumpErrorBtn = $<HTMLButtonElement>('#jump-error')
let errorTargetPos: number | null = null
const listEl = $('#test-list')
const runnerEl = $('#runner')
const stdinEl = $<HTMLTextAreaElement>('#stdin')
const setStatus = (text: string) => { statusEl.textContent = text }

// ---- editor ----
// Colors come from CSS variables in style.css, so the light and dark themes need no code here.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.modifier, t.operatorKeyword], color: 'var(--syn-keyword)' },
  { tag: [t.string, t.character], color: 'var(--syn-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--syn-number)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.namespace], color: 'var(--syn-type)' },
  { tag: [t.processingInstruction, t.macroName], color: 'var(--syn-macro)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: 'var(--syn-function)' },
])
const theme = EditorView.theme({
  '&': { color: 'var(--paper)', backgroundColor: 'transparent', fontSize: 'var(--code-size)' },
  '.cm-content': { fontFamily: 'var(--font-code)', caretColor: 'var(--caret)', padding: '12px 0' },
  '.cm-scroller': { fontFamily: 'var(--font-code)', lineHeight: '1.55' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--gutter)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--active-line)' },
  '.cm-cursor': { borderLeftColor: 'var(--caret)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--selection) !important' },
  '.cm-matchingBracket': { backgroundColor: 'var(--selection)', outline: 'none' },
  '.cm-tooltip': { backgroundColor: 'var(--ink-2)', border: '1px solid var(--line)' },
})
// CodeMirror's own defaults (search panel, autocomplete) follow this flag.
const darkness = new Compartment()

const language = new Compartment()
const EDITOR_LANGS: Record<Lang, () => LanguageSupport | ReturnType<typeof StreamLanguage.define>> = {
  c: cpp,
  cpp,
  java,
  python,
  js: javascript,
  ts: () => javascript({ typescript: true }),
  go,
  ruby: () => StreamLanguage.define(ruby),
  php,
}
// The C, C++, Java, PHP and Ruby modes bring no completions of their own, so suggest the words already in the file.
const words = EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }])
let customSnippets: CustomSnippet[] = load('custom-snippets', [])

function snippetsForLang(targetLang: Lang) {
  const custom = customSnippets
    .filter((s) => s.lang === targetLang)
    .map((s) => ({ id: s.id, prefix: s.prefix, title: s.title, desc: `Custom ${NAMES[targetLang]} snippet`, code: s.code, custom: true }))
  const builtins = SNIPPETS.map((s) => ({ id: s.id, prefix: s.prefix, title: s.title, desc: s.desc, code: s.code[targetLang], custom: false }))
  return [...custom, ...builtins]
}

function completeSnippets(ctx: CompletionContext) {
  const word = ctx.matchBefore(/[A-Za-z_][A-Za-z0-9_-]*/)
  if (!word || (word.from === word.to && !ctx.explicit)) return null
  return {
    from: word.from,
    options: snippetsForLang(lang).map((s) =>
      snippetCompletion(snippetTemplate(s.code), { label: s.prefix, detail: s.title, type: 'snippet' }),
    ),
    validFor: /^[A-Za-z0-9_-]*$/,
  }
}

const snippetSource = EditorState.languageData.of(() => [{ autocomplete: completeSnippets }])

const languageFor = (l: Lang) => ['c', 'cpp', 'java', 'php', 'ruby'].includes(l)
  ? [EDITOR_LANGS[l](), words, snippetSource]
  : [EDITOR_LANGS[l](), snippetSource]

const view = new EditorView({
  doc: code[lang],
  parent: $('#editor'),
  extensions: [
    Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => { runCode(); return true }, shift: () => { runTests(); return true } }])),
    basicSetup,
    lintGutter(),
    indentUnit.of('    '),
    language.of(languageFor(lang)),
    theme,
    darkness.of(EditorView.darkTheme.of(true)),
    syntaxHighlighting(highlight),
    EditorView.contentAttributes.of({ 'aria-label': 'Code' }),
    EditorView.updateListener.of((u) => {
      if (!u.docChanged) return
      code[lang] = u.state.doc.toString()
      save('code:' + lang, code[lang])
      if (errorTargetPos !== null) {
        errorTargetPos = u.changes.mapPos(errorTargetPos, 1)
        jumpErrorBtn.textContent = `Jump to line ${u.state.doc.lineAt(errorTargetPos).number}`
      }
    }),
  ],
})

function setLang(next: Lang) {
  lang = next
  save('lang', lang)
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code[lang] }, effects: language.reconfigure(languageFor(lang)) })
  langSelect.value = lang
  outcomes = []
  lastRun = null
  clearCompileDiagnostics()
  showRun()
  renderTests()
  renderSnippets()
  setStatus('')
}

// ---- tests ----
function firstDifference(expected: string, actual: string): string {
  const e = normalize(expected).split('\n')
  const a = normalize(actual).split('\n')
  const clip = (s = '') => (s.length > 60 ? s.slice(0, 57) + '...' : s)
  for (let i = 0; i < Math.max(e.length, a.length); i++) {
    if (e[i] === undefined) return `Extra output from line ${i + 1}: "${clip(a[i])}"`
    if (a[i] === undefined) return `Output ends early. Line ${i + 1} should be "${clip(e[i])}"`
    if (e[i] !== a[i]) return `Line ${i + 1}: expected "${clip(e[i])}", got "${clip(a[i])}"`
  }
  return ''
}

function renderTests() {
  listEl.replaceChildren(...tests.map((test, i) => {
    const li = document.createElement('li')
    li.className = 'test'
    li.innerHTML = `
      <div class="test-head">
        <span class="test-name">Test ${i + 1}</span>
        <span class="verdict"></span>
        <span class="time"></span>
        <button type="button" class="run-one" aria-label="Run test ${i + 1}">Run</button>
        <button type="button" class="remove" aria-label="Remove test ${i + 1}">Remove</button>
      </div>
      <div class="io">
        <label>Input<textarea class="input" spellcheck="false"></textarea></label>
        <label>Expected output<textarea class="expected" spellcheck="false" placeholder="Leave empty to just see the output"></textarea></label>
      </div>
      <div class="out" hidden>
        <div class="out-label">Output</div>
        <pre class="stdout"></pre>
        <pre class="stderr"></pre>
        <p class="diff" hidden></p>
      </div>`
    const input = li.querySelector<HTMLTextAreaElement>('.input')!
    const expected = li.querySelector<HTMLTextAreaElement>('.expected')!
    input.value = test.input
    expected.value = test.expected
    input.oninput = () => { test.input = input.value; save('tests', tests) }
    expected.oninput = () => { test.expected = expected.value; save('tests', tests) }
    li.querySelector<HTMLButtonElement>('.run-one')!.onclick = () => runTests([i])
    li.querySelector<HTMLButtonElement>('.remove')!.onclick = () => {
      tests.splice(i, 1)
      outcomes.splice(i, 1)
      save('tests', tests)
      renderTests()
    }
    return li
  }))
  $('#no-tests').hidden = tests.length > 0
  outcomes.forEach((o, i) => o && showOutcome(i, o))
  setBusy(busy)
}

const timeText = (o: Outcome) => o.result && o.verdict !== 'TLE' && o.verdict !== 'stopped' ? `${Math.max(1, Math.round(o.result.ms))} ms` : ''

function showRun(o?: Outcome) {
  runnerEl.dataset.verdict = o?.verdict ?? ''
  $('#run-verdict').textContent = o ? VERDICT_TEXT[o.verdict] : ''
  $('#run-time').textContent = o ? timeText(o) : ''
  $('#stdout').textContent = o?.result?.stdout ?? ''
  $('#download-output').hidden = !o?.result?.stdout
  $('#save-to-tests').hidden = !lastRun
  $('#stderr').textContent = o?.result?.stderr ?? ''
}

function showOutcome(i: number, o: Outcome) {
  outcomes[i] = o
  const li = listEl.children[i] as HTMLElement | undefined
  if (!li) return
  li.dataset.verdict = o.verdict
  li.querySelector('.verdict')!.textContent = VERDICT_TEXT[o.verdict]
  li.querySelector('.time')!.textContent = timeText(o)
  const out = li.querySelector<HTMLElement>('.out')!
  out.hidden = !o.result
  if (!o.result) return
  li.querySelector('.stdout')!.textContent = o.result.stdout
  li.querySelector('.stderr')!.textContent = o.result.stderr
  const diff = li.querySelector<HTMLElement>('.diff')!
  diff.hidden = o.verdict !== 'WA'
  if (o.verdict === 'WA') diff.textContent = firstDifference(o.expected ?? tests[i].expected, o.result.stdout)
}

function verdictOf(r: RunResult, expected: string): Outcome['verdict'] {
  if (r.status === 'stopped') return 'stopped'
  if (r.status === 'timeout') return 'TLE'
  if (r.status === 'runtime_error') return 'RE'
  if (!expected.trim()) return 'ran'
  return sameOutput(expected, r.stdout) ? 'AC' : 'WA'
}

function setBusy(on: boolean, runningLang?: Lang) {
  busy = on
  activeRunLang = on ? runningLang : undefined
  const runBtn = $<HTMLButtonElement>('#run')
  runBtn.textContent = on ? 'Stop' : 'Run'
  runBtn.classList.toggle('primary', !on)
  runBtn.classList.toggle('stop', on)
  runBtn.disabled = on ? !runningLang || !canStop(runningLang) : false
  for (const b of document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('#run-all, #add-test, .run-one, .remove, #lang')) b.disabled = on
}

function stopActiveRun() {
  if (!busy || !activeRunLang || !canStop(activeRunLang)) return
  stopRequested = true
  runSeq++
  cancelWait?.()
  stop(activeRunLang)
  setStatus('Stopped.')
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

function clearCompileDiagnostics() {
  compileErrorEl.hidden = true
  jumpErrorBtn.hidden = true
  errorTargetPos = null
  view.dispatch(setDiagnostics(view.state, []))
}

function applyDiagnostics(parsed: ParsedDiagnostic[]) {
  const diagnostics = toCodeMirrorDiagnostics(view.state.doc, parsed)
  view.dispatch(setDiagnostics(view.state, diagnostics))
  if (diagnostics.length) {
    const errIdx = parsed.findIndex((d) => d.severity === 'error')
    const target = diagnostics[errIdx >= 0 ? errIdx : 0]
    errorTargetPos = target.from
    jumpErrorBtn.textContent = `Jump to line ${view.state.doc.lineAt(errorTargetPos).number}`
    jumpErrorBtn.hidden = false
  } else {
    errorTargetPos = null
    jumpErrorBtn.hidden = true
  }
}

function applyRunDiagnostics(runLang: Lang, r: RunResult) {
  const fromErr = parseCompileErrors(runLang, r.stderr)
  applyDiagnostics(fromErr.length ? fromErr : parseCompileErrors(runLang, r.stdout))
}

jumpErrorBtn.onclick = () => {
  if (errorTargetPos === null) return
  const pos = Math.max(0, Math.min(view.state.doc.length, errorTargetPos))
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: 'center' }),
  })
  view.focus()
}

// Compiles once per language and source, and reuses the result for every run after that.
async function compile(runLang: Lang, source: string, seq: number): Promise<Prepared> {
  const key = runLang + '\0' + source
  if (cache?.key === key) {
    if ('compileError' in cache.prepared) applyDiagnostics(parseCompileErrors(runLang, cache.prepared.compileError))
    return cache.prepared
  }
  // On a first visit the service worker may not control the page yet; toolchains fetched before it does
  // never reach the cache, and offline would then be broken until the next visit.
  await Promise.race([
    serviceWorkerReady,
    new Promise<void>((resolve) => {
      if (seq !== runSeq || stopRequested) return resolve()
      cancelWait = resolve
    }),
  ]).finally(() => { cancelWait = undefined })
  if (seq !== runSeq || stopRequested) return { stopped: true }
  setStatus(started.has(runLang) || runLang === 'js' ? `Compiling ${NAMES[runLang]}...`
    : `Starting ${NAMES[runLang]} for the first time. This downloads its toolchain once.`)
  const t0 = performance.now()
  const prepared = await prepare(runLang, source)
  if (seq !== runSeq || stopRequested || 'stopped' in prepared) return { stopped: true }
  started.add(runLang)
  cache = { key, prepared }
  if ('compileError' in prepared) {
    compileErrorEl.textContent = prepared.compileError
    compileErrorEl.hidden = false
    applyDiagnostics(parseCompileErrors(runLang, prepared.compileError))
    setStatus('Compile error. Fix the code and run again.')
  } else setStatus(`Compiled in ${seconds(performance.now() - t0)} on this device.`)
  return prepared
}

const crashed = (runLang: Lang, e: unknown) =>
  setStatus(`The ${NAMES[runLang]} runner stopped unexpectedly: ${e instanceof Error ? e.message : e}. Reload the page to restart it.`)

// Run once with the Input box: the main action.
async function runCode() {
  if (busy) return
  stopRequested = false
  const seq = ++runSeq
  const runLang = lang
  setBusy(true, runLang)
  setStatus('')
  clearCompileDiagnostics()
  lastRun = null
  showRun({ verdict: 'running' })
  const runStdin = stdin
  try {
    const prepared = await compile(runLang, code[runLang], seq)
    if ('stopped' in prepared || seq !== runSeq || stopRequested) {
      setStatus('Stopped.')
      return showRun({ verdict: 'stopped' })
    }
    if ('compileError' in prepared) {
      compileErrorEl.hidden = false
      return showRun({ verdict: 'CE' })
    }
    const r = await prepared.run(runStdin, TIME_LIMIT[runLang])
    if (r.status === 'stopped' || seq !== runSeq || stopRequested) {
      setStatus('Stopped.')
      return showRun({ verdict: 'stopped' })
    }
    if (r.status === 'runtime_error') applyRunDiagnostics(runLang, r)
    if (r.status === 'ok') lastRun = { input: runStdin, stdout: r.stdout }
    showRun({ verdict: verdictOf(r, ''), result: r })
  } catch (e) {
    lastRun = null
    showRun()
    crashed(runLang, e)
  } finally {
    setBusy(false)
  }
}

async function runTests(indices = tests.map((_, i) => i)) {
  if (busy || !indices.length) return
  stopRequested = false
  const seq = ++runSeq
  const runLang = lang
  setBusy(true, runLang)
  setStatus('')
  clearCompileDiagnostics()
  const snapshot = indices.map((i) => ({ i, input: tests[i].input, expected: tests[i].expected }))
  for (const tc of snapshot) showOutcome(tc.i, { verdict: 'running' })
  try {
    const prepared = await compile(runLang, code[runLang], seq)
    if ('stopped' in prepared || seq !== runSeq || stopRequested) {
      for (const i of indices) showOutcome(i, { verdict: 'stopped' })
      setStatus('Stopped.')
      return
    }
    if ('compileError' in prepared) {
      compileErrorEl.hidden = false
      for (const tc of snapshot) showOutcome(tc.i, { verdict: 'CE' })
      return
    }
    for (const tc of snapshot) {
      const r = await prepared.run(tc.input, TIME_LIMIT[runLang])
      if (r.status === 'stopped' || seq !== runSeq || stopRequested) {
        showOutcome(tc.i, { verdict: 'stopped' })
        for (const t of snapshot) if (outcomes[t.i]?.verdict === 'running') outcomes[t.i] = undefined
        renderTests()
        setStatus('Stopped.')
        return
      }
      if (r.status === 'runtime_error') applyRunDiagnostics(runLang, r)
      showOutcome(tc.i, { verdict: verdictOf(r, tc.expected), result: r, expected: tc.expected })
    }
    const judged = snapshot.filter((tc) => tc.expected.trim())
    const accepted = judged.filter((tc) => outcomes[tc.i]?.verdict === 'AC').length
    const ran = snapshot.length === 1 ? 'Ran 1 test' : `Ran ${snapshot.length} tests`
    setStatus(judged.length ? `${ran}. ${accepted} of ${judged.length} accepted.` : `${ran}. Add expected output to check answers.`)
  } catch (e) {
    for (const tc of snapshot) if (outcomes[tc.i]?.verdict === 'running') outcomes[tc.i] = undefined
    renderTests()
    crashed(runLang, e)
  } finally {
    setBusy(false)
  }
}

onCompilerDownload(({ doneLength, totalLength }) => {
  if (doneLength < totalLength) setStatus(`Downloading the C and C++ compiler: ${Math.round((100 * doneLength) / totalLength)}% of ${Math.round(totalLength / 1e6)} MB. This happens once.`)
  else setStatus('Compiling...')
})

// ---- wiring ----
// ---- display: theme and code font size ----
type Theme = 'auto' | 'dark' | 'light'
const systemLight = matchMedia('(prefers-color-scheme: light)')
const themeSelect = $<HTMLSelectElement>('#theme')
const fontSelect = $<HTMLSelectElement>('#font-size')
function applyDisplay(nextTheme: Theme, size: number) {
  if (nextTheme === 'auto') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = nextTheme
  const dark = nextTheme === 'auto' ? !systemLight.matches : nextTheme === 'dark'
  view.dispatch({ effects: darkness.reconfigure(EditorView.darkTheme.of(dark)) })
  document.documentElement.style.setProperty('--code-size', size + 'px')
  themeSelect.value = nextTheme
  fontSelect.value = String(size)
}
fontSelect.replaceChildren(...[12, 13, 14, 15, 16, 18, 20, 22, 24].map((n) => new Option(n + ' px', String(n))))
const display = () => applyDisplay(load<Theme>('theme', 'auto'), load('fontSize', 14))
themeSelect.onchange = () => { save('theme', themeSelect.value); display() }
fontSelect.onchange = () => { save('fontSize', Number(fontSelect.value)); display() }
systemLight.addEventListener('change', display)
display()

// ---- input from a file, output to a file ----
const inputFile = $<HTMLInputElement>('#input-file')
$('#open-input').onclick = () => inputFile.click()
inputFile.onchange = async () => {
  const file = inputFile.files?.[0]
  inputFile.value = ''
  if (!file) return
  stdin = await file.text()
  stdinEl.value = stdin
  setStatus(save('stdin', stdin)
    ? `Loaded ${file.name} as input.`
    : `Loaded ${file.name} as input. It is too large to keep after a reload.`)
}
$('#download-output').onclick = () => {
  const url = URL.createObjectURL(new Blob([$('#stdout').textContent ?? ''], { type: 'text/plain' }))
  Object.assign(document.createElement('a'), { href: url, download: 'output.txt' }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
$('#save-to-tests').onclick = () => {
  if (!lastRun) return
  tests.push({ input: lastRun.input, expected: lastRun.stdout })
  const saved = save('tests', tests)
  renderTests()
  setStatus(saved
    ? `Saved run as Test ${tests.length}.`
    : `Saved run as Test ${tests.length}. Too large to keep after a reload.`)
}

const bulkPanelEl = $('#bulk-panel')
const bulkInputEl = $<HTMLTextAreaElement>('#bulk-input')
$('#toggle-bulk').onclick = () => {
  bulkPanelEl.hidden = !bulkPanelEl.hidden
  if (!bulkPanelEl.hidden) bulkInputEl.focus()
}
$('#cancel-bulk').onclick = () => { bulkPanelEl.hidden = true }
$('#apply-bulk').onclick = () => {
  const parsed = parseBulkSamples(bulkInputEl.value)
  if (!parsed.length) return setStatus('Could not detect Input / Output blocks.')
  tests.push(...parsed)
  const saved = save('tests', tests)
  bulkInputEl.value = ''
  bulkPanelEl.hidden = true
  renderTests()
  const count = `${parsed.length} ${parsed.length === 1 ? 'test' : 'tests'}`
  setStatus(saved
    ? `Imported ${count}.`
    : `Imported ${count}. Too large to keep after a reload.`)
}

$('#run').onclick = () => { if (busy) stopActiveRun(); else runCode() }
$('#run-all').onclick = () => runTests()
stdinEl.value = stdin
stdinEl.oninput = () => { stdin = stdinEl.value; save('stdin', stdin) }
$('#add-test').onclick = () => {
  tests.push({ input: '', expected: '' })
  save('tests', tests)
  renderTests()
  listEl.lastElementChild?.querySelector('textarea')?.focus()
}
const langSelect = $<HTMLSelectElement>('#lang')
langSelect.replaceChildren(...LANGS.map((l) => new Option(NAMES[l], l)))
langSelect.onchange = () => setLang(langSelect.value as Lang)
// A modal dialog (the scratchpad) owns the keyboard, so Ctrl+Enter typed there must not run the code behind it.
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.defaultPrevented && !document.querySelector(':modal')) { e.preventDefault(); if (e.shiftKey) runTests(); else runCode() }
})
if (/Mac|iPhone|iPad/.test(navigator.platform)) for (const k of document.querySelectorAll('kbd')) k.textContent = k.textContent!.replace('Ctrl', '⌘')

$<HTMLButtonElement>('#share').onclick = async (e) => {
  const button = e.currentTarget as HTMLButtonElement
  const hash = await encodeShare({ lang, code: code[lang], tests })
  history.replaceState(null, '', '#' + hash)
  try {
    await navigator.clipboard.writeText(location.href)
    button.textContent = 'Link copied'
  } catch {
    button.textContent = 'Link is in the address bar'
  }
  setTimeout(() => { button.textContent = 'Copy share link' }, 2000)
}

const snippetsDialog = $<HTMLDialogElement>('#snippets-dialog')
const snippetSearch = $<HTMLInputElement>('#snippet-search')
const snippetForm = $<HTMLFormElement>('#custom-snippet-form')
const snippetPrefixInput = $<HTMLInputElement>('#custom-snippet-prefix')
const snippetTitleInput = $<HTMLInputElement>('#custom-snippet-title')
const snippetCodeInput = $<HTMLTextAreaElement>('#custom-snippet-code')
const expandedSnippets = new Set<string>()

function insertSnippetTemplate(template: string, title: string) {
  const sel = view.state.selection.main
  snippet(snippetTemplate(template))(view, null, sel.from, sel.to)
  snippetsDialog.close()
  view.focus()
  setStatus(`Inserted "${title}" snippet.`)
}

function renderSnippets() {
  $('#snippets-lang').textContent = NAMES[lang]
  const q = snippetSearch.value.trim().toLowerCase()
  const items = snippetsForLang(lang).filter(
    (s) => !q || s.title.toLowerCase().includes(q) || s.prefix.toLowerCase().includes(q) || s.desc.toLowerCase().includes(q),
  )
  const list = $('#snippet-list')
  if (!items.length) {
    const empty = document.createElement('li')
    empty.className = 'snippet-empty'
    empty.textContent = 'No snippets match your search.'
    list.replaceChildren(empty)
    return
  }
  list.replaceChildren(...items.map((item) => {
    const li = document.createElement('li')
    li.className = 'snippet-item'
    const row = document.createElement('div')
    row.className = 'snippet-row'

    const meta = document.createElement('div')
    meta.className = 'snippet-meta'
    const title = document.createElement('span')
    title.className = 'snippet-title'
    title.textContent = item.title
    const prefix = document.createElement('code')
    prefix.className = 'snippet-prefix'
    prefix.textContent = item.prefix
    const desc = document.createElement('span')
    desc.className = 'snippet-desc'
    desc.textContent = item.desc
    const head = document.createElement('div')
    head.className = 'snippet-head'
    head.append(title, prefix)
    meta.append(head, desc)

    const actions = document.createElement('div')
    actions.className = 'snippet-actions'
    const insertBtn = document.createElement('button')
    insertBtn.type = 'button'
    insertBtn.className = 'small'
    insertBtn.textContent = 'Insert'
    insertBtn.onclick = () => insertSnippetTemplate(item.code, item.title)

    const previewBtn = document.createElement('button')
    previewBtn.type = 'button'
    previewBtn.className = 'small'
    const open = expandedSnippets.has(item.id)
    previewBtn.textContent = open ? 'Hide' : 'Preview'
    previewBtn.onclick = () => {
      if (expandedSnippets.has(item.id)) expandedSnippets.delete(item.id)
      else expandedSnippets.add(item.id)
      renderSnippets()
    }
    actions.append(insertBtn, previewBtn)

    if (item.custom) {
      const delBtn = document.createElement('button')
      delBtn.type = 'button'
      delBtn.className = 'small'
      delBtn.textContent = 'Delete'
      delBtn.onclick = () => {
        customSnippets = customSnippets.filter((s) => s.id !== item.id)
        const saved = save('custom-snippets', customSnippets)
        expandedSnippets.delete(item.id)
        renderSnippets()
        if (!saved) setStatus('Deleted snippet, but browser storage is full.')
      }
      actions.append(delBtn)
    }

    row.append(meta, actions)
    li.append(row)
    if (open) {
      const pre = document.createElement('pre')
      pre.className = 'snippet-preview'
      pre.textContent = item.code.trimEnd()
      li.append(pre)
    }
    return li
  }))
}

$('#snippets-button').onclick = () => {
  snippetSearch.value = ''
  snippetForm.hidden = true
  renderSnippets()
  snippetsDialog.showModal()
}
$('#close-snippets').onclick = () => snippetsDialog.close()
snippetsDialog.onclick = (e) => {
  if (e.target !== snippetsDialog || e.detail === 0) return
  const r = snippetsDialog.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) snippetsDialog.close()
}
snippetSearch.oninput = renderSnippets
snippetPrefixInput.oninput = () => snippetPrefixInput.setCustomValidity('')

$('#new-snippet').onclick = () => {
  const sel = view.state.selection.main
  snippetCodeInput.value = sel.empty ? '' : view.state.doc.sliceString(sel.from, sel.to)
  snippetPrefixInput.value = ''
  snippetPrefixInput.setCustomValidity('')
  snippetTitleInput.value = ''
  snippetForm.hidden = false
  snippetPrefixInput.focus()
}
$('#cancel-custom-snippet').onclick = () => { snippetForm.hidden = true }
snippetForm.onsubmit = (e) => {
  e.preventDefault()
  const prefix = snippetPrefixInput.value.trim()
  const title = snippetTitleInput.value.trim()
  const body = snippetCodeInput.value
  if (!SNIPPET_PREFIX_RE.test(prefix)) {
    snippetPrefixInput.setCustomValidity('Prefix must start with a letter or _, followed by letters, digits, _ or -.')
    snippetPrefixInput.reportValidity()
    snippetPrefixInput.focus()
    return
  }
  if (!title || !body.trim()) return
  customSnippets.unshift({ id: `custom-${Date.now()}`, prefix, title, lang, code: body })
  const saved = save('custom-snippets', customSnippets)
  snippetForm.hidden = true
  renderSnippets()
  setStatus(saved
    ? `Saved snippet "${prefix}" for ${NAMES[lang]}.`
    : `Saved snippet "${prefix}" for ${NAMES[lang]}. Too large to keep after a reload.`)
}

const scratchpadDialog = $<HTMLDialogElement>('#scratchpad-dialog')
const scratchpadEl = $<HTMLTextAreaElement>('#scratchpad')
const stopwatchDisplay = $('#stopwatch-display')
const stopwatchToggleBtn = $<HTMLButtonElement>('#stopwatch-toggle')
let swElapsedMs = 0
let swStartedAt: number | null = null
let swTimer: number | undefined

function renderStopwatch() {
  const totalSec = Math.floor((swElapsedMs + (swStartedAt !== null ? performance.now() - swStartedAt : 0)) / 1000)
  const hrs = Math.floor(totalSec / 3600)
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0')
  const secs = String(totalSec % 60).padStart(2, '0')
  stopwatchDisplay.textContent = hrs > 0 ? `${hrs}:${mins}:${secs}` : `${mins}:${secs}`
  stopwatchToggleBtn.textContent = swStartedAt !== null ? 'Pause' : swElapsedMs > 0 ? 'Resume' : 'Start'
}

stopwatchToggleBtn.onclick = () => {
  if (swStartedAt !== null) {
    swElapsedMs += performance.now() - swStartedAt
    swStartedAt = null
    clearInterval(swTimer)
  } else {
    swStartedAt = performance.now()
    swTimer = window.setInterval(renderStopwatch, 250)
  }
  renderStopwatch()
}

$('#stopwatch-reset').onclick = () => {
  swStartedAt = null
  swElapsedMs = 0
  clearInterval(swTimer)
  renderStopwatch()
}

scratchpadEl.value = load<string>('scratchpad', '')
scratchpadEl.oninput = () => { $('#scratchpad-unsaved').hidden = save('scratchpad', scratchpadEl.value) }
renderStopwatch()

$('#scratchpad-button').onclick = () => {
  scratchpadDialog.showModal()
  scratchpadEl.focus()
}
$('#close-scratchpad').onclick = () => scratchpadDialog.close()
// Close on a backdrop click only. Clicks on the dialog's padding also target the dialog, so check the position.
scratchpadDialog.onclick = (e) => {
  const r = scratchpadDialog.getBoundingClientRect()
  if (e.target === scratchpadDialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) scratchpadDialog.close()
}

// A share link overrides what this browser had saved.
const shared = location.hash.length > 1 ? await decodeShare(location.hash.slice(1)) : null
if (shared && Object.hasOwn(NAMES, shared.lang)) {
  code[shared.lang as Lang] = shared.code
  save('code:' + shared.lang, shared.code)
  tests = shared.tests
  save('tests', tests)
  lang = shared.lang as Lang
}
setLang(lang)

// Page views only; no code or test data leaves the tab. Enable Web Analytics on the Vercel project to collect it.
inject()
