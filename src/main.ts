import './style.css'
import { basicSetup } from 'codemirror'
import { EditorView, keymap } from '@codemirror/view'
import { Compartment, Prec, EditorState } from '@codemirror/state'
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import { completeAnyWord, snippet, snippetCompletion, type CompletionContext } from '@codemirror/autocomplete'
import { lintGutter, setDiagnostics } from '@codemirror/lint'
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
type RightTab = 'all' | 'io' | 'tests'
type MobileView = 'editor' | 'io' | 'tests'
type Theme = 'auto' | 'dark' | 'light'
type BoxSurface = 'glass' | 'editorial' | 'hairline' | 'frameless'
type BoxFont = 'mono' | 'editorial' | 'clean'
type LayoutMode = 'split-left' | 'split-right'

type StudioPrefs = {
  theme: Theme
  fontSize: number
  surface: BoxSurface
  font: BoxFont
  leading: string
  radius: string
  padding: string
  lines: boolean
  wrap: boolean
  ghost: boolean
  dim: boolean
  layout: LayoutMode
}

const DEFAULT_STUDIO: StudioPrefs = {
  theme: 'auto',
  fontSize: 14,
  surface: 'frameless',
  font: 'mono',
  leading: '1.65',
  radius: '12px',
  padding: '18px',
  lines: true,
  wrap: false,
  ghost: false,
  dim: false,
  layout: 'split-left',
}

const NAMES: Record<Lang, string> = {
  cpp: 'C++', c: 'C', java: 'Java', python: 'Python', js: 'JavaScript', ts: 'TypeScript', go: 'Go', ruby: 'Ruby', php: 'PHP',
}
const LANG_TAGS: Record<Lang, string> = {
  c: 'C', cpp: 'C++', java: 'JAVA', python: 'PY', js: 'JS', ts: 'TS', go: 'GO', ruby: 'RB', php: 'PHP',
}
const FILE_NAMES: Record<Lang, string> = {
  cpp: 'solution.cpp', c: 'solution.c', java: 'Main.java', python: 'solution.py', js: 'solution.js', ts: 'solution.ts', go: 'main.go', ruby: 'solution.rb', php: 'solution.php',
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
const FONT_SIZES = [13, 14, 16, 20]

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
let starting = true // the startup setLang() below replaces the document; that is not an edit, so keep a share link's hash
const started = new Set<Lang>()
let previousWorkspace: {
  prevLang: Lang
  prevCode: string
  targetLang: Lang
  targetPrevCode: string
  prevTests: Test[]
} | null = null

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
const progressStripEl = $('#progress-strip')
const progressFillEl = $('#progress-fill')
const listEl = $('#test-list')
const runnerEl = $('#runner')
const stdinEl = $<HTMLTextAreaElement>('#stdin')
const clearInputBtn = $<HTMLButtonElement>('#clear-input')
const workbenchEl = $('.workbench')
const editorWellEl = $('.editor-well')
const rightWorkbenchEl = $('.right-workbench')
const resizerEl = $('#pane-resizer')
const textboxShellEl = $('#textbox-shell')
const testsTabPillEl = $('#tests-tab-pill')
const mobileTestCountEl = $('#mobile-test-count')
const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const setStatus = (text: string) => { statusEl.textContent = text }
const persist = (key: string, value: unknown, label = 'changes') => {
  if (!save(key, value)) setStatus(`Storage is full; ${label} may not survive a page reload.`)
}
const clearUrlHashIfShared = () => {
  if (location.hash.length > 1) history.replaceState(null, '', location.pathname + location.search)
}
const jumpButton = (btn: HTMLElement) => {
  btn.classList.remove('pressed')
  void btn.offsetWidth
  btn.classList.add('pressed')
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// ---- CSS Sliding Bubble Helper ----
function moveBubble(bubble: HTMLElement, target: HTMLElement | null, animated: boolean) {
  if (!target) {
    bubble.style.opacity = '0'
    return
  }
  const x = target.offsetLeft
  const y = target.offsetTop
  const w = target.offsetWidth
  const h = target.offsetHeight
  if (!animated || prefersReducedMotion()) {
    bubble.style.transition = 'none'
    bubble.style.opacity = '1'
    bubble.style.transform = `translate3d(${x}px, ${y}px, 0)`
    bubble.style.width = `${w}px`
    bubble.style.height = `${h}px`
    void bubble.offsetWidth
    bubble.style.transition = ''
    return
  }
  bubble.style.opacity = '1'
  bubble.style.transform = `translate3d(${x}px, ${y}px, 0)`
  bubble.style.width = `${w}px`
  bubble.style.height = `${h}px`
}

// ---- editor ----
// Colors come from CSS variables in style.css, so the light and dark themes need no code here.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.modifier, t.operatorKeyword], color: 'var(--syn-keyword)' },
  { tag: [t.string, t.character, t.special(t.string)], color: 'var(--syn-string)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--syn-number)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: 'var(--syn-type)' },
  { tag: [t.processingInstruction, t.macroName, t.meta], color: 'var(--syn-macro)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: 'var(--syn-function)' },
  { tag: [t.variableName, t.propertyName], color: 'var(--syn-variable)' },
  { tag: [t.operator, t.punctuation], color: 'var(--syn-operator)' },
])
const theme = EditorView.theme({
  '&': { color: 'var(--paper)', backgroundColor: 'transparent', fontSize: 'var(--code-size)' },
  '.cm-content': { fontFamily: 'var(--box-font)', caretColor: 'var(--caret)', padding: '4px 0' },
  '.cm-scroller': { fontFamily: 'var(--box-font)', lineHeight: 'var(--box-leading)' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--gutter)', border: 'none', paddingRight: '10px' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--active-line)' },
  '.cm-cursor': { borderLeftColor: 'var(--caret)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--selection) !important' },
  '.cm-matchingBracket': { backgroundColor: 'var(--selection)', outline: 'none' },
  '.cm-tooltip': { backgroundColor: 'var(--glass-pop)', backdropFilter: 'blur(16px)', border: '1px solid var(--glass-border)', borderRadius: '12px' },
})
// CodeMirror's own defaults (search panel, autocomplete) follow this flag.
const darkness = new Compartment()
const language = new Compartment()
const wrapCompartment = new Compartment()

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
    Prec.highest(keymap.of([
      { key: 'Mod-Enter', run: () => { jumpButton($('#run')); runCode(); return true }, shift: () => { jumpButton($('#run-all')); runTests(); return true } },
    ])),
    basicSetup,
    lintGutter(),
    indentUnit.of('    '),
    language.of(languageFor(lang)),
    wrapCompartment.of([]),
    theme,
    darkness.of(EditorView.darkTheme.of(true)),
    syntaxHighlighting(highlight),
    EditorView.contentAttributes.of({ 'aria-label': 'Code' }),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) {
        code[lang] = u.state.doc.toString()
        if (!starting) clearUrlHashIfShared()
        persist('code:' + lang, code[lang], 'code')
        if (errorTargetPos !== null) {
          errorTargetPos = u.changes.mapPos(errorTargetPos, 1)
          jumpErrorBtn.textContent = `Jump to line ${u.state.doc.lineAt(errorTargetPos).number}`
        }
      }
    }),
  ],
})

const setCompileError = (message?: string) => {
  if (!message) {
    compileErrorEl.textContent = ''
    compileErrorEl.hidden = true
  } else {
    compileErrorEl.textContent = message
    compileErrorEl.hidden = false
  }
}

function setLang(next: Lang, clearStatus = true) {
  lang = next
  save('lang', lang)
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code[lang] }, effects: language.reconfigure(languageFor(lang)) })
  langSelect.value = lang
  $('#file-name').textContent = FILE_NAMES[lang]
  outcomes = []
  lastRun = null
  clearCompileDiagnostics()
  showRun()
  renderTests()
  renderSnippets()
  if (clearStatus) setStatus('')
}

// ---- tests & character-level diffs ----
function firstDifference(expected: string, actual: string): string {
  const e = normalize(expected).split('\n')
  const a = normalize(actual).split('\n')
  const clip = (s = '') => (s.length > 60 ? s.slice(0, 57) + '...' : s)
  for (let i = 0; i < Math.max(e.length, a.length); i++) {
    if (e[i] === undefined) return `Extra output from line ${i + 1}: "${clip(a[i])}"`
    if (a[i] === undefined) return `Missing output from line ${i + 1}: expected "${clip(e[i])}"`
    if (e[i] !== a[i]) return `Line ${i + 1}: expected "${clip(e[i])}", got "${clip(a[i])}"`
  }
  return ''
}

function renderCharDiffHtml(expectedLine: string, actualLine: string): { expHtml: string; actHtml: string } {
  const exp = expectedLine ?? ''
  const act = actualLine ?? ''
  let prefix = 0
  while (prefix < exp.length && prefix < act.length && exp[prefix] === act[prefix]) prefix++
  let expEnd = exp.length
  let actEnd = act.length
  while (expEnd > prefix && actEnd > prefix && exp[expEnd - 1] === act[actEnd - 1]) { expEnd--; actEnd-- }
  return {
    expHtml: `${escapeHtml(exp.slice(0, prefix))}<mark class="diff-add">${escapeHtml(exp.slice(prefix, expEnd)) || '␣'}</mark>${escapeHtml(exp.slice(expEnd))}`,
    actHtml: `${escapeHtml(act.slice(0, prefix))}<mark class="diff-del">${escapeHtml(act.slice(prefix, actEnd)) || '␣'}</mark>${escapeHtml(act.slice(actEnd))}`,
  }
}

function buildDiffHtml(expected: string, actual: string): string {
  const e = normalize(expected).split('\n')
  const a = normalize(actual).split('\n')
  for (let i = 0; i < Math.max(e.length, a.length); i++) {
    if ((e[i] ?? '') !== (a[i] ?? '')) {
      const { expHtml, actHtml } = renderCharDiffHtml(e[i] ?? '', a[i] ?? '')
      return `<div class="char-diff-box"><div class="char-diff-row"><span class="char-diff-tag">Expected L${i + 1}</span><code class="char-diff-content">${expHtml}</code></div>`
        + `<div class="char-diff-row"><span class="char-diff-tag">Actual L${i + 1}</span><code class="char-diff-content">${actHtml}</code></div></div>`
    }
  }
  return ''
}

const syncTestCounts = () => {
  const total = tests.length
  testsTabPillEl.textContent = String(total)
  mobileTestCountEl.textContent = String(total)
}

function renderTests() {
  syncTestCounts()
  listEl.replaceChildren(...tests.map((test, i) => {
    const li = document.createElement('li')
    li.className = 'test'
    li.innerHTML = `
      <div class="test-head">
        <span class="test-index tabular">#${String(i + 1).padStart(2, '0')}</span>
        <span class="test-name">Test ${i + 1}</span>
        <span class="verdict"></span>
        <span class="time tabular"></span>
        <button type="button" class="run-one glass-pill small" aria-label="Run test ${i + 1}">Run</button>
        <button type="button" class="remove ghost-btn small" aria-label="Remove test ${i + 1}">Remove</button>
      </div>
      <div class="io-diff-grid">
        <label>Input<textarea class="input" spellcheck="false"></textarea></label>
        <label>Expected output<textarea class="expected" spellcheck="false" placeholder="Leave empty to check stdout"></textarea></label>
      </div>
      <div class="out" hidden>
        <div class="out-label">Actual output</div>
        <pre class="stdout"></pre>
        <pre class="stderr"></pre>
        <p class="diff" hidden></p>
        <div class="diff-visual" hidden></div>
      </div>`
    const input = li.querySelector<HTMLTextAreaElement>('.input')!
    const expected = li.querySelector<HTMLTextAreaElement>('.expected')!
    input.value = test.input
    expected.value = test.expected
    input.oninput = () => { test.input = input.value; clearUrlHashIfShared(); persist('tests', tests, 'test edits') }
    expected.oninput = () => { test.expected = expected.value; clearUrlHashIfShared(); persist('tests', tests, 'test edits') }
    li.querySelector<HTMLButtonElement>('.run-one')!.onclick = () => runTests([i])
    li.querySelector<HTMLButtonElement>('.remove')!.onclick = () => {
      tests.splice(i, 1)
      outcomes.splice(i, 1)
      clearUrlHashIfShared()
      persist('tests', tests, 'test changes')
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
  const verdictEl = $('#run-verdict')
  verdictEl.textContent = o ? VERDICT_TEXT[o.verdict] : ''
  verdictEl.dataset.verdict = o?.verdict ?? ''
  $('#run-time').textContent = o ? timeText(o) : ''

  const out = o?.result?.stdout ?? ''
  const err = o?.result?.stderr ?? ''
  const stdoutEl = $('#stdout')
  const stderrEl = $('#stderr')
  const emptyEl = $('#output-empty')

  stdoutEl.textContent = out
  stdoutEl.hidden = !out
  emptyEl.hidden = Boolean(out || err || o?.verdict === 'running')
  stderrEl.textContent = err
  stderrEl.hidden = !err
  $('#copy-output').hidden = !out
  $('#download-output').hidden = !out
  $('#save-to-tests').hidden = !lastRun
}

function showOutcome(i: number, o: Outcome) {
  outcomes[i] = o
  const li = listEl.children[i] as HTMLElement | undefined
  if (!li) return
  li.dataset.verdict = o.verdict
  const verdictEl = li.querySelector<HTMLElement>('.verdict')!
  verdictEl.textContent = VERDICT_TEXT[o.verdict]
  verdictEl.dataset.verdict = o.verdict
  li.querySelector('.time')!.textContent = timeText(o)
  const out = li.querySelector<HTMLElement>('.out')!
  out.hidden = !o.result
  if (!o.result) return
  li.querySelector('.stdout')!.textContent = o.result.stdout
  li.querySelector('.stderr')!.textContent = o.result.stderr
  const diff = li.querySelector<HTMLElement>('.diff')!
  const diffVis = li.querySelector<HTMLElement>('.diff-visual')!
  const expectedText = o.expected ?? tests[i].expected
  diff.hidden = o.verdict !== 'WA'
  diffVis.hidden = o.verdict !== 'WA'
  if (o.verdict === 'WA') {
    diff.textContent = firstDifference(expectedText, o.result.stdout)
    diffVis.innerHTML = buildDiffHtml(expectedText, o.result.stdout)
  }
}

function verdictOf(r: RunResult, expected: string): Outcome['verdict'] {
  if (r.status === 'stopped') return 'stopped'
  if (r.status === 'timeout') return 'TLE'
  if (r.status === 'runtime_error') return 'RE'
  if (!expected.trim()) return 'ran'
  return sameOutput(expected, r.stdout) ? 'AC' : 'WA'
}

// While busy, Run (and the mobile Run) turns into Stop; Java can't be stopped, so it stays disabled then.
function setBusy(on: boolean, runningLang = activeRunLang) {
  const changed = busy !== on
  busy = on
  activeRunLang = on ? runningLang : undefined
  if (!on) progressStripEl.hidden = true
  for (const b of document.querySelectorAll<HTMLButtonElement>('#run, #mobile-run')) {
    b.querySelector('.run-label')!.textContent = on ? 'Stop' : 'Run'
    b.setAttribute('aria-label', on ? 'Stop' : 'Run')
    b.classList.toggle('primary', !on)
    b.classList.toggle('stop', on)
    b.disabled = on && (!runningLang || !canStop(runningLang))
  }
  for (const b of document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('#run-all, #mobile-run-tests, #add-test, .run-one, .remove, #lang, #restore-workspace')) {
    b.disabled = on
  }
  // An open command palette shows language commands as disabled while busy; redraw it when that changes.
  if (changed && cmdDialog.open) {
    const scrollTop = cmdList.scrollTop
    renderCommands(cmdSearch.value)
    cmdList.scrollTop = scrollTop
  }
}

// Switch to where a run's results appear (I/O for Run, the tests for Run tests), on mobile and on the desktop tabs.
function showResults(panel: 'io' | 'tests') {
  setMobileView(panel)
  if (workbenchEl.dataset.rightTab !== 'all' && workbenchEl.dataset.rightTab !== panel) setRightTab(panel)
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
  setCompileError()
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
  setMobileView('editor') // on phones the editor is a separate view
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
    setCompileError(prepared.compileError)
    applyDiagnostics(parseCompileErrors(runLang, prepared.compileError))
    setStatus('Compile error. Fix the code and run again.')
  } else {
    setCompileError()
    setStatus(`Compiled in ${seconds(performance.now() - t0)} on this device.`)
  }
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
  showResults('io')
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
      setCompileError(prepared.compileError)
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
  showResults('tests')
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
      setCompileError(prepared.compileError)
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
  progressStripEl.hidden = false
  if (doneLength < totalLength) {
    const pct = Math.min(100, Math.round((100 * doneLength) / totalLength))
    progressFillEl.style.width = `${pct}%`
    setStatus(`Downloading C/C++ compiler: ${pct}% of ${Math.round(totalLength / 1e6)} MB (cached once).`)
  } else {
    progressFillEl.style.width = '100%'
    setStatus('Compiling...')
  }
})

// ---- Zen Mode (CSS Transition) ----
const zenBtn = $<HTMLButtonElement>('#zen-toggle')

function setZenMode(on: boolean) {
  zenBtn.setAttribute('aria-pressed', String(on))
  workbenchEl.dataset.zen = String(on)
  save('zen', on)
  if (on) view.focus()
}

zenBtn.onclick = () => setZenMode(workbenchEl.dataset.zen !== 'true')

// ---- Tab Switching with Single Bouncy Sliding Bubble ----
const tabBubbleEl = $('#tab-bubble')
let tabBubbleInited = false

function syncTabBubble(animated = true) {
  const activeTab = document.querySelector<HTMLButtonElement>('.wb-tab.active')
  moveBubble(tabBubbleEl, activeTab, animated && tabBubbleInited)
  tabBubbleInited = true
}

function setRightTab(tab: RightTab) {
  workbenchEl.dataset.rightTab = tab
  save('rightTab', tab)
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.wb-tab')) {
    const active = btn.dataset.rightTab === tab
    btn.classList.toggle('active', active)
    btn.setAttribute('aria-selected', String(active))
  }
  syncTabBubble(true)
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('.wb-tab')) {
  btn.onclick = () => setRightTab(btn.dataset.rightTab as RightTab)
}
setRightTab(load<RightTab>('rightTab', 'all'))

function setMobileView(mv: MobileView) {
  workbenchEl.dataset.mobileView = mv
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.mobile-seg-btn')) {
    btn.classList.toggle('active', btn.dataset.mobileView === mv)
  }
}
for (const btn of document.querySelectorAll<HTMLButtonElement>('.mobile-seg-btn')) {
  btn.onclick = () => setMobileView(btn.dataset.mobileView as MobileView)
}

// ---- Resizable Center Splitter ----
let splitPct = load<number>('splitPct', 58)
const applySplit = (pct: number) => {
  splitPct = Math.max(35, Math.min(75, Math.round(pct)))
  document.documentElement.style.setProperty('--split-left', `${splitPct}%`)
  resizerEl.setAttribute('aria-valuenow', String(splitPct))
}
applySplit(splitPct)

let dragging = false
resizerEl.addEventListener('pointerdown', (e) => {
  dragging = true
  resizerEl.classList.add('dragging')
  resizerEl.setPointerCapture(e.pointerId)
  e.preventDefault()
})
resizerEl.addEventListener('pointermove', (e) => {
  if (!dragging) return
  const rect = workbenchEl.getBoundingClientRect()
  if (!rect.width) return
  const rawPct = ((e.clientX - rect.left) / rect.width) * 100
  applySplit(studio.layout === 'split-right' ? 100 - rawPct : rawPct)
})
const endDrag = () => {
  if (!dragging) return
  dragging = false
  resizerEl.classList.remove('dragging')
  save('splitPct', splitPct)
}
resizerEl.addEventListener('pointerup', endDrag)
resizerEl.addEventListener('pointercancel', endDrag)
resizerEl.addEventListener('keydown', (e) => {
  const dir = studio.layout === 'split-right' ? -1 : 1
  if (e.key === 'ArrowLeft') { e.preventDefault(); applySplit(splitPct - 2 * dir); save('splitPct', splitPct) }
  if (e.key === 'ArrowRight') { e.preventDefault(); applySplit(splitPct + 2 * dir); save('splitPct', splitPct) }
})

// ---- display: theme, font size, and appearance ----
const studio: StudioPrefs = {
  ...DEFAULT_STUDIO,
  ...load<Partial<StudioPrefs>>('studio:v2', {}),
  theme: load<Theme>('theme', DEFAULT_STUDIO.theme),
  fontSize: load<number>('fontSize', DEFAULT_STUDIO.fontSize),
}

const FONT_STACKS: Record<BoxFont, string> = {
  mono: '"JetBrains Mono", "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace',
  editorial: '"Instrument Serif", Georgia, "Times New Roman", serif',
  clean: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
}

const systemDark = matchMedia('(prefers-color-scheme: dark)')
const themeBubbleEl = $('#theme-bubble')
let themeBubbleInited = false

function applyStudio(next: StudioPrefs) {
  Object.assign(studio, next)
  if (next.theme === 'auto') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = next.theme

  const dark = next.theme === 'auto' ? systemDark.matches : next.theme === 'dark'
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', dark ? '#09090a' : '#d9d6ce')

  view.dispatch({
    effects: [
      darkness.reconfigure(EditorView.darkTheme.of(dark)),
      wrapCompartment.reconfigure(next.wrap ? EditorView.lineWrapping : []),
    ],
  })

  const root = document.documentElement.style
  root.setProperty('--code-size', `${next.fontSize}px`)
  root.setProperty('--box-font', FONT_STACKS[next.font])
  root.setProperty('--box-leading', next.leading)
  root.setProperty('--box-radius', next.radius)
  root.setProperty('--box-padding', next.padding)

  textboxShellEl.dataset.surface = next.surface
  workbenchEl.dataset.layout = next.layout
  document.body.dataset.lines = String(next.lines)
  document.body.dataset.ghost = String(next.ghost)
  document.body.dataset.dim = String(next.dim)

  let activeThemeBtn: HTMLButtonElement | null = null
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.theme-seg')) {
    const active = btn.dataset.themeVal === next.theme
    btn.classList.toggle('active', active)
    btn.setAttribute('aria-pressed', String(active))
    if (active) activeThemeBtn = btn
  }
  moveBubble(themeBubbleEl, activeThemeBtn, themeBubbleInited)
  themeBubbleInited = true
}

const saveStudio = (patch: Partial<StudioPrefs>) => {
  const updated = { ...studio, ...patch }
  if ('theme' in patch) save('theme', updated.theme)
  if ('fontSize' in patch) save('fontSize', updated.fontSize)
  save('studio:v2', updated)
  applyStudio(updated)
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('.theme-seg')) {
  btn.onclick = () => saveStudio({ theme: btn.dataset.themeVal as Theme })
}
window.addEventListener('resize', () => {
  moveBubble(themeBubbleEl, document.querySelector<HTMLButtonElement>('.theme-seg.active'), false)
  syncTabBubble(false)
})

systemDark.addEventListener('change', () => applyStudio(studio))
applyStudio(studio)
setZenMode(load('zen', false))

// ---- Multi-Select Command Palette (Ctrl + K · Esc to close) ----
type Command = {
  id: string
  label: string
  category: string
  pinned?: boolean
  isActive?: () => boolean
  disabled?: () => boolean
  run: () => void
}
const cmdDialog = $<HTMLDialogElement>('#command-palette')
const cmdSearch = $<HTMLInputElement>('#cmd-search')
const cmdList = $('#cmd-list')
let cmdSelected = 0
let filteredCmds: Command[] = []
const sessionSelectedCmds = new Set<string>()

const getCommands = (): Command[] => [
  // Most Used & Important
  { id: 'run', label: 'Run with Standard Input (Ctrl + Enter)', category: 'Execute', pinned: true, run: () => runCode() },
  { id: 'run-all', label: 'Run All Sample Tests (Ctrl + Shift + Enter)', category: 'Execute', pinned: true, run: () => runTests() },
  { id: 'stop', label: 'Stop the Running Program', category: 'Execute', pinned: true, disabled: () => !busy || !activeRunLang || !canStop(activeRunLang), run: () => stopActiveRun() },
  { id: 'zen', label: 'Toggle Zen Focus Mode (Ctrl + B)', category: 'Layout', pinned: true, isActive: () => workbenchEl.dataset.zen === 'true', run: () => setZenMode(workbenchEl.dataset.zen !== 'true') },
  { id: 'share', label: 'Copy Share Link', category: 'Share', pinned: true, run: () => $('#share').click() },
  { id: 'snippets', label: 'Open Snippets', category: 'Editor', run: () => { cmdDialog.close(); $('#snippets-button').click() } },
  { id: 'scratchpad', label: 'Open Scratchpad & Problem Timer', category: 'Tools', run: () => { cmdDialog.close(); $('#scratchpad-button').click() } },
  { id: 'paste-samples', label: 'Paste Sample Tests', category: 'Tests', run: () => { cmdDialog.close(); openBulkPanel() } },
  { id: 'wrap', label: 'Toggle Word Wrap', category: 'Appearance', pinned: true, isActive: () => studio.wrap, run: () => saveStudio({ wrap: !studio.wrap }) },
  { id: 'lines', label: 'Toggle Line Numbers', category: 'Appearance', pinned: true, isActive: () => studio.lines, run: () => saveStudio({ lines: !studio.lines }) },
  // Appearance & Editor Surface
  { id: 'ghost', label: 'Toggle Ghost Mode (Fade panels until hover)', category: 'Appearance', isActive: () => studio.ghost, run: () => saveStudio({ ghost: !studio.ghost }) },
  { id: 'dim', label: 'Toggle Focus Spotlight (Dim inactive lines)', category: 'Appearance', isActive: () => studio.dim, run: () => saveStudio({ dim: !studio.dim }) },
  { id: 'surf-frameless', label: 'Canvas: Borderless', category: 'Appearance', isActive: () => studio.surface === 'frameless', run: () => saveStudio({ surface: 'frameless' }) },
  { id: 'surf-glass', label: 'Canvas: Framed Glass Box', category: 'Appearance', isActive: () => studio.surface === 'glass', run: () => saveStudio({ surface: 'glass' }) },
  { id: 'swap-split', label: 'Swap Editor Left / Right', category: 'Layout', isActive: () => studio.layout === 'split-right', run: () => saveStudio({ layout: studio.layout === 'split-right' ? 'split-left' : 'split-right' }) },
  // Streamlined Theme & Typography
  { id: 'theme-auto', label: 'Theme: Same as System', category: 'Theme', isActive: () => studio.theme === 'auto', run: () => saveStudio({ theme: 'auto' }) },
  { id: 'theme-dark', label: 'Theme: Obsidian Dark', category: 'Theme', isActive: () => studio.theme === 'dark', run: () => saveStudio({ theme: 'dark' }) },
  { id: 'theme-light', label: 'Theme: Soft Stone Light', category: 'Theme', isActive: () => studio.theme === 'light', run: () => saveStudio({ theme: 'light' }) },
  ...FONT_SIZES.map((sz) => ({ id: `size-${sz}`, label: `Code Font Size: ${sz} px`, category: 'Appearance', isActive: () => studio.fontSize === sz, run: () => saveStudio({ fontSize: sz }) })),
  { id: 'toggle-serif', label: 'Toggle Editorial Serif Code Font', category: 'Appearance', isActive: () => studio.font === 'editorial', run: () => saveStudio({ font: studio.font === 'editorial' ? 'mono' : 'editorial' }) },
  { id: 'toggle-leading', label: 'Toggle Relaxed Line Spacing', category: 'Appearance', isActive: () => studio.leading === '1.85', run: () => saveStudio({ leading: studio.leading === '1.85' ? '1.65' : '1.85' }) },
  { id: 'toggle-radius', label: 'Toggle Sharp Corners (0px)', category: 'Appearance', isActive: () => studio.radius === '0px', run: () => saveStudio({ radius: studio.radius === '0px' ? '12px' : '0px' }) },
  { id: 'reset-studio', label: 'Reset Appearance to Defaults', category: 'Appearance', run: () => saveStudio({ ...DEFAULT_STUDIO }) },
  ...LANGS.map((l) => ({
    id: `lang-${l}`,
    label: `Switch language to ${NAMES[l]}`,
    category: 'Language',
    isActive: () => lang === l,
    disabled: () => busy,
    run: () => { if (!busy) setLang(l) },
  })),
]

function executePaletteCommand(cmd: Command) {
  if (cmd.disabled?.()) return
  cmd.run()
  if (!cmd.isActive) sessionSelectedCmds.add(cmd.id)
  const scrollTop = cmdList.scrollTop
  renderCommands(cmdSearch.value)
  cmdList.scrollTop = scrollTop
  cmdSearch.focus()
}

function makeSectionHeader(text: string, isRest = false): HTMLLIElement {
  const li = document.createElement('li')
  li.className = `cmd-section${isRest ? ' cmd-section--rest' : ''}`
  li.setAttribute('role', 'presentation')
  li.textContent = text
  return li
}

function renderCommands(q: string) {
  const query = q.trim().toLowerCase()
  const matched = getCommands().filter((c) => !query || c.label.toLowerCase().includes(query) || c.category.toLowerCase().includes(query))
  const pinnedCmds = matched.filter((c) => c.pinned)
  const otherCmds = matched.filter((c) => !c.pinned)
  filteredCmds = [...pinnedCmds, ...otherCmds]
  cmdSelected = Math.min(cmdSelected, Math.max(0, filteredCmds.length - 1))

  const nodes: HTMLLIElement[] = []
  let idx = 0
  const appendCmd = (cmd: Command) => {
    const i = idx++
    const li = document.createElement('li')
    const btn = document.createElement('button')
    const checked = cmd.isActive ? cmd.isActive() : sessionSelectedCmds.has(cmd.id)
    const isDisabled = cmd.disabled?.() ?? false
    btn.type = 'button'
    btn.disabled = isDisabled
    btn.className = `cmd-item${i === cmdSelected ? ' selected' : ''}${checked ? ' is-checked' : ''}`
    btn.setAttribute('role', 'option')
    btn.setAttribute('aria-selected', String(i === cmdSelected))

    const left = document.createElement('span')
    left.className = 'cmd-left'
    const check = document.createElement('span')
    check.className = 'cmd-check'
    check.setAttribute('aria-hidden', 'true')
    if (checked) {
      check.innerHTML = '<svg width="13" height="13" viewBox="0 0 7 7" shape-rendering="crispEdges"><rect x="5" y="1" width="1" height="1" fill="currentColor"/><rect x="4" y="2" width="1" height="1" fill="currentColor"/><rect x="3" y="3" width="1" height="1" fill="currentColor"/><rect x="0" y="3" width="1" height="1" fill="currentColor"/><rect x="2" y="4" width="1" height="1" fill="currentColor"/><rect x="1" y="4" width="1" height="1" fill="currentColor"/></svg>'
    }
    const label = document.createElement('span')
    label.textContent = cmd.label
    left.append(check, label)

    const cat = document.createElement('span')
    cat.className = 'cmd-cat'
    cat.textContent = cmd.category
    btn.append(left, cat)
    btn.onclick = () => {
      cmdSelected = i
      executePaletteCommand(cmd)
    }
    li.appendChild(btn)
    nodes.push(li)
  }

  if (pinnedCmds.length) {
    nodes.push(makeSectionHeader('Most Used'))
    pinnedCmds.forEach(appendCmd)
  }
  if (otherCmds.length) {
    nodes.push(makeSectionHeader('All Commands', pinnedCmds.length > 0))
    otherCmds.forEach(appendCmd)
  }

  cmdList.replaceChildren(...nodes)
  cmdList.querySelector('.cmd-item.selected')?.scrollIntoView({ block: 'nearest' })
}

function openPalette() {
  cmdSearch.value = ''
  cmdSelected = 0
  sessionSelectedCmds.clear()
  renderCommands('')
  cmdDialog.showModal()
  cmdSearch.focus()
}

$('#cmd-trigger').onclick = openPalette
cmdSearch.oninput = () => { cmdSelected = 0; renderCommands(cmdSearch.value) }
cmdSearch.onkeydown = (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); cmdSelected = (cmdSelected + 1) % Math.max(1, filteredCmds.length); renderCommands(cmdSearch.value) }
  if (e.key === 'ArrowUp') { e.preventDefault(); cmdSelected = (cmdSelected - 1 + Math.max(1, filteredCmds.length)) % Math.max(1, filteredCmds.length); renderCommands(cmdSearch.value) }
  if (e.key === 'Enter' && filteredCmds[cmdSelected]) {
    e.preventDefault()
    executePaletteCommand(filteredCmds[cmdSelected])
  }
}
cmdDialog.onclick = (e) => {
  if (e.target === cmdDialog) cmdDialog.close()
}

// ---- Actions & Shortcuts ----
const syncClearBtn = () => { clearInputBtn.hidden = !stdin }
const inputFile = $<HTMLInputElement>('#input-file')
$('#open-input').onclick = () => inputFile.click()
inputFile.onchange = async () => {
  const file = inputFile.files?.[0]
  inputFile.value = ''
  if (!file) return
  stdin = await file.text()
  stdinEl.value = stdin
  syncClearBtn()
  setStatus(save('stdin', stdin)
    ? `Loaded ${file.name} as input.`
    : `Loaded ${file.name} as input. It is too large to keep after a reload.`)
}
clearInputBtn.onclick = () => {
  stdin = ''
  stdinEl.value = ''
  syncClearBtn()
  save('stdin', stdin)
  setStatus('Cleared input.')
}
$('#copy-output').onclick = async () => {
  const out = $('#stdout').textContent ?? ''
  if (!out) return
  try {
    await navigator.clipboard.writeText(out)
    setStatus('Copied output.')
  } catch {
    setStatus('Select and copy from output box.')
  }
}
$('#download-output').onclick = () => {
  const url = URL.createObjectURL(new Blob([$('#stdout').textContent ?? ''], { type: 'text/plain' }))
  Object.assign(document.createElement('a'), { href: url, download: 'output.txt' }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
$('#copy-code').onclick = async () => {
  try {
    await navigator.clipboard.writeText(code[lang])
    setStatus(`Copied ${FILE_NAMES[lang]}.`)
  } catch {
    setStatus('Copy blocked by browser permissions.')
  }
}
$('#download-code').onclick = () => {
  const url = URL.createObjectURL(new Blob([code[lang]], { type: 'text/plain' }))
  Object.assign(document.createElement('a'), { href: url, download: FILE_NAMES[lang] }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  setStatus(`Downloaded ${FILE_NAMES[lang]}.`)
}
$('#reset-template').onclick = () => {
  code[lang] = TEMPLATES[lang]
  save('code:' + lang, code[lang])
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code[lang] } })
  setStatus(`Reset ${NAMES[lang]} starter template.`)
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
function openBulkPanel() {
  showResults('tests')
  bulkPanelEl.hidden = false
  bulkInputEl.focus()
}
$('#toggle-bulk').onclick = () => { if (bulkPanelEl.hidden) openBulkPanel(); else bulkPanelEl.hidden = true }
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

$('#run').onclick = (e) => { if (busy) return stopActiveRun(); jumpButton(e.currentTarget as HTMLElement); runCode() }
$('#mobile-run').onclick = () => { if (busy) stopActiveRun(); else runCode() }
$('#run-all').onclick = (e) => { jumpButton(e.currentTarget as HTMLElement); runTests() }
$('#mobile-run-tests').onclick = () => runTests()

stdinEl.value = stdin
syncClearBtn()
stdinEl.oninput = () => {
  stdin = stdinEl.value
  syncClearBtn()
  persist('stdin', stdin, 'input edits')
}

$('#add-test').onclick = () => {
  tests.push({ input: '', expected: '' })
  persist('tests', tests, 'new test')
  renderTests()
  listEl.lastElementChild?.querySelector('textarea')?.focus()
}

const langSelect = $<HTMLSelectElement>('#lang')
langSelect.replaceChildren(...LANGS.map((l) => new Option(LANG_TAGS[l], l)))
langSelect.onchange = () => setLang(langSelect.value as Lang)

window.addEventListener('pointerdown', () => {
  document.documentElement.classList.remove('kb-nav')
}, { capture: true })
window.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') document.documentElement.classList.add('kb-nav')
}, { capture: true })

document.addEventListener('keydown', (e) => {
  const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  if (mod && !e.shiftKey && !e.altKey && !e.defaultPrevented && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    if (cmdDialog.open) cmdDialog.close()
    else openPalette()
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b' && !e.shiftKey) {
    e.preventDefault()
    setZenMode(workbenchEl.dataset.zen !== 'true')
    return
  }
  // A modal dialog (the scratchpad) owns the keyboard, so Ctrl+Enter typed there must not run the code behind it.
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.defaultPrevented && !document.querySelector(':modal')) {
    e.preventDefault()
    if (e.shiftKey) { jumpButton($('#run-all')); runTests() }
    else { jumpButton($('#run')); runCode() }
  }
})

const platformHint = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.userAgent
const isMac = /Mac|iPhone|iPad/i.test(platformHint)
if (isMac) for (const k of document.querySelectorAll('kbd')) k.textContent = k.textContent!.replace('Ctrl', '⌘')

const SHARE_ICON_LINK = '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'
const SHARE_ICON_OK = '<polyline points="20 6 9 17 4 12"/>'
let shareResetTimer = 0

$<HTMLButtonElement>('#share').onclick = async (e) => {
  const btn = e.currentTarget as HTMLButtonElement
  const icon = $('#share-icon')
  jumpButton(btn)
  const hash = await encodeShare({ lang, code: code[lang], tests })
  history.replaceState(null, '', '#' + hash)
  try {
    await navigator.clipboard.writeText(location.href)
    btn.classList.add('share-ok')
    icon.innerHTML = SHARE_ICON_OK
    setStatus('Share link copied.')
  } catch {
    setStatus('Share link placed in address bar.')
  }
  clearTimeout(shareResetTimer)
  shareResetTimer = window.setTimeout(() => {
    btn.classList.remove('share-ok')
    icon.innerHTML = SHARE_ICON_LINK
  }, 1500)
}

// ---- Pixel wordmark (static): a loop emblem, then "loopback" in 8-pixel-high glyphs ----
const PIXEL_GLYPHS: Record<string, string[]> = {
  l: ['010', '010', '010', '010', '010', '010', '011', '000'],
  o: ['0000', '0000', '0110', '1001', '1001', '1001', '0110', '0000'],
  p: ['0000', '0000', '1110', '1001', '1001', '1110', '1000', '1000'],
  b: ['1000', '1000', '1110', '1001', '1001', '1001', '1110', '0000'],
  a: ['0000', '0000', '0111', '0001', '0111', '1001', '0111', '0000'],
  c: ['0000', '0000', '0111', '1000', '1000', '1000', '0111', '0000'],
  k: ['1000', '1000', '1001', '1010', '1100', '1010', '1001', '0000'],
}
// An 8x8 emblem of two opposing cycle arrows.
const LOOP_ORBIT: [number, number][] = [
  [1, 2], [1, 1], [2, 0], [3, 0], [4, 0], [5, 0], [6, 1], [6, 2], [7, 2], [6, 3], [5, 2],
  [6, 5], [6, 6], [5, 7], [4, 7], [3, 7], [2, 7], [1, 6], [1, 5], [0, 5], [1, 4], [2, 5],
]

function populatePixelSvg(svg: SVGSVGElement) {
  const pixel = (x: number, y: number) => {
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    r.setAttribute('x', (x + 0.07).toFixed(2))
    r.setAttribute('y', (y + 0.07).toFixed(2))
    r.setAttribute('width', '0.86')
    r.setAttribute('height', '0.86')
    r.setAttribute('rx', '0.1')
    r.classList.add(`px-r${Math.min(y, 6)}`) // rows shade from paper to muted, top to bottom
    svg.appendChild(r)
  }
  for (const [x, y] of LOOP_ORBIT) pixel(x, y)
  let cursorX = 11
  for (const ch of 'loopback') {
    const rows = PIXEL_GLYPHS[ch]
    rows.forEach((row, y) => [...row].forEach((bit, x) => { if (bit === '1') pixel(cursorX + x, y) }))
    cursorX += rows[0].length + 1
  }
  svg.setAttribute('viewBox', `0 0 ${cursorX - 1} 8`)
}
populatePixelSvg(document.querySelector<SVGSVGElement>('#pixel-logo')!)

$('#wordmark-link').addEventListener('click', (e) => {
  e.preventDefault()
  ;(e.currentTarget as HTMLElement).blur()
})

$('#restore-workspace').onclick = () => {
  if (busy || !previousWorkspace) return
  code[previousWorkspace.targetLang] = previousWorkspace.targetPrevCode
  save('code:' + previousWorkspace.targetLang, previousWorkspace.targetPrevCode)
  code[previousWorkspace.prevLang] = previousWorkspace.prevCode
  save('code:' + previousWorkspace.prevLang, previousWorkspace.prevCode)
  tests = previousWorkspace.prevTests
  save('tests', tests)
  const restoredLang = previousWorkspace.prevLang
  previousWorkspace = null
  $('#share-banner').hidden = true
  clearUrlHashIfShared()
  setLang(restoredLang)
  setStatus('Restored previous workspace.')
}
$('#dismiss-share-banner').onclick = () => {
  previousWorkspace = null
  $('#share-banner').hidden = true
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
let startupStatus = ''
if (shared && Object.hasOwn(NAMES, shared.lang)) {
  const targetLang = shared.lang as Lang
  const hadCustomCode = code[targetLang] !== TEMPLATES[targetLang] && code[targetLang] !== shared.code
  const hadTests = tests.length > 0 && JSON.stringify(tests) !== JSON.stringify(shared.tests)
  const switchedLang = lang !== targetLang && code[lang] !== TEMPLATES[lang]
  if (hadCustomCode || hadTests || switchedLang) {
    previousWorkspace = {
      prevLang: lang,
      prevCode: code[lang],
      targetLang,
      targetPrevCode: code[targetLang],
      prevTests: tests.map((t) => ({ ...t })),
    }
    $('#share-banner').hidden = false
  }
  code[targetLang] = shared.code
  save('code:' + targetLang, shared.code)
  tests = shared.tests
  save('tests', tests)
  lang = targetLang
} else if (location.hash.length > 1) {
  startupStatus = 'Invalid share link ignored; kept saved workspace.'
}
setLang(lang, false)
starting = false
if (startupStatus) setStatus(startupStatus)

// Page views only; no code or test data leaves the tab. Enable Web Analytics on the Vercel project to collect it.
inject()
