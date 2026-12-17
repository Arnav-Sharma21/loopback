import './style.css'
import { basicSetup } from 'codemirror'
import { EditorView, keymap } from '@codemirror/view'
import { Compartment, Prec, EditorState } from '@codemirror/state'
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import { completeAnyWord } from '@codemirror/autocomplete'
import { cpp } from '@codemirror/lang-cpp'
import { java } from '@codemirror/lang-java'
import { python } from '@codemirror/lang-python'
import { go } from '@codemirror/lang-go'
import { javascript } from '@codemirror/lang-javascript'
import { php } from '@codemirror/lang-php'
import { StreamLanguage, type LanguageSupport } from '@codemirror/language'
import { ruby } from '@codemirror/legacy-modes/mode/ruby'
import { prepare, type Lang, type Prepared, type RunResult } from './run.ts'
import { onCompilerDownload } from './runners/cpp.ts'
import { decodeShare, encodeShare, normalize, sameOutput, type Verdict } from './judge.ts'
import { SNIPPETS, type CustomSnippet } from './snippets.ts'
import { animate, stagger } from 'motion'
import { inject } from '@vercel/analytics'

type Test = { input: string; expected: string }
type Outcome = { verdict: Verdict | 'ran' | 'running'; result?: RunResult }
type RightTab = 'all' | 'io' | 'tests'
type MobileView = 'editor' | 'io' | 'tests'
type DrawerMode = 'closed' | 'scratchpad' | 'snippets'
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
  AC: 'Accepted', WA: 'Wrong answer', TLE: 'Time limit exceeded', RE: 'Runtime error', CE: 'Compile error', ran: 'Finished', running: 'Running',
}
const FONT_SIZES = [13, 14, 16, 20]

// ---- persisted browser state ----
const load = <T>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem('loopback:' + key) ?? 'null') ?? fallback } catch { return fallback }
}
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
let busy = false
let activeRunId = 0
let elapsedTimer = 0
let lastCompileErrorLine: number | null = null
let previousWorkspace: { lang: Lang; code: string; tests: Test[] } | null = null
const started = new Set<Lang>()

const serviceWorkerReady: Promise<unknown> =
  import.meta.env.PROD && 'serviceWorker' in navigator
    ? Promise.race([
        navigator.serviceWorker.register('sw.js')
          .then(() => navigator.serviceWorker.ready)
          .then(() => navigator.serviceWorker.controller ?? new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }))),
        new Promise((r) => setTimeout(r, 4000)),
      ])
    : Promise.resolve()

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T
const statusEl = $('#status')
const compileBannerEl = $('#compile-banner')
const compileErrorEl = $('#compile-error')
const jumpErrorBtn = $<HTMLButtonElement>('#jump-error')
const listEl = $('#test-list')
const runnerEl = $('#runner')
const stdinEl = $<HTMLTextAreaElement>('#stdin')
const clearInputBtn = $<HTMLButtonElement>('#clear-input')
const stdoutEl = $('#stdout')
const stdoutEmptyEl = $('#stdout-empty')
const stderrWrapEl = $('#stderr-wrap')
const stderrEl = $('#stderr')
const verdictPillEl = $('#verdict-pill')
const progressStripEl = $('#progress-strip')
const progressFillEl = $('#progress-fill')
const stopRunBtn = $<HTMLButtonElement>('#stop-run')
const workbenchEl = $('.workbench')
const editorWellEl = $('.editor-well')
const rightWorkbenchEl = $('.right-workbench')
const resizerEl = $('#pane-resizer')
const textboxShellEl = $('#textbox-shell')
const testsTabPillEl = $('#tests-tab-pill')
const mobileTestCountEl = $('#mobile-test-count')
const sideDrawerEl = $('#side-drawer')
const scratchpadEl = $<HTMLTextAreaElement>('#scratchpad')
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
  if (!prefersReducedMotion()) {
    animate(btn, { scale: [0.85, 1.13, 0.96, 1.03, 1], y: [2, -3.5, 1, -1, 0] }, { duration: 0.54 })
  }
  setTimeout(() => btn.classList.remove('pressed'), 640)
}

function flipLayout(els: HTMLElement[], mutate: () => void) {
  if (prefersReducedMotion()) {
    mutate()
    return
  }
  const visible = els.filter((el) => el.offsetParent !== null && getComputedStyle(el).display !== 'none')
  const first = new Map(visible.map((el) => [el, el.getBoundingClientRect()]))
  mutate()
  for (const el of visible) {
    const r1 = first.get(el)!
    const r2 = el.getBoundingClientRect()
    if (!r2.width || !r2.height) continue
    const dx = r1.left - r2.left
    const dy = r1.top - r2.top
    const sx = r1.width / r2.width
    const sy = r1.height / r2.height
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue
    el.style.transformOrigin = 'top left'
    animate(
      el,
      { transform: [`translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, 'translate(0px, 0px) scale(1, 1)'] },
      { type: 'spring', stiffness: 260, damping: 24, mass: 0.9 }
    ).finished.then(() => {
      el.style.transform = ''
      el.style.transformOrigin = ''
    })
  }
}

function moveBubble(bubble: HTMLElement | null, target: HTMLElement | null, shouldAnimate: boolean) {
  if (!bubble || !target || !target.offsetWidth) return
  const x = target.offsetLeft
  const y = target.offsetTop
  const width = target.offsetWidth
  const height = target.offsetHeight
  if (!shouldAnimate || prefersReducedMotion()) {
    bubble.style.transform = `translate(${x}px, ${y}px)`
    bubble.style.width = `${width}px`
    bubble.style.height = `${height}px`
    return
  }
  animate(bubble, { x, y, width, height }, { type: 'spring', stiffness: 420, damping: 20, mass: 0.85 })
}

// ---- Swiss Bitmap Pixel Wordmark + Session-Aware Intro ----
const PIXEL_GLYPHS: Record<string, string[]> = {
  l: ['010', '010', '010', '010', '010', '010', '011', '000'],
  o: ['0000', '0000', '0110', '1001', '1001', '1001', '0110', '0000'],
  p: ['0000', '0000', '1110', '1001', '1001', '1110', '1000', '1000'],
  b: ['1000', '1000', '1110', '1001', '1001', '1001', '1110', '0000'],
  a: ['0000', '0000', '0111', '0001', '0111', '1001', '0111', '0000'],
  c: ['0000', '0000', '0111', '1000', '1000', '1000', '0111', '0000'],
  k: ['1000', '1000', '1001', '1010', '1100', '1010', '1001', '0000'],
}

// Ordered 8x8 clockwise pixel loopback circuit emblem (two opposing cycle arrows)
const LOOP_ORBIT: [number, number][] = [
  [1, 2], [1, 1], [2, 0], [3, 0], [4, 0], [5, 0], [6, 1], [6, 2], [7, 2], [6, 3], [5, 2],
  [6, 5], [6, 6], [5, 7], [4, 7], [3, 7], [2, 7], [1, 6], [1, 5], [0, 5], [1, 4], [2, 5],
]

function populatePixelSvg(svg: SVGSVGElement): SVGRectElement[] {
  const SVG_NS = 'http://www.w3.org/2000/svg'
  const rects: SVGRectElement[] = []

  LOOP_ORBIT.forEach(([lx, ly], idx) => {
    const r = document.createElementNS(SVG_NS, 'rect')
    r.setAttribute('x', (lx + 0.07).toFixed(2))
    r.setAttribute('y', (ly + 0.07).toFixed(2))
    r.setAttribute('width', '0.86')
    r.setAttribute('height', '0.86')
    r.setAttribute('rx', '0.1')
    r.classList.add('loop-px', `px-r${Math.min(ly, 6)}`)
    r.style.setProperty('--loop-i', String(idx))
    svg.appendChild(r)
    rects.push(r)
  })

  let cursorX = 11
  for (const ch of 'loopback') {
    const rows = PIXEL_GLYPHS[ch]
    const w = rows[0].length
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < w; x++) {
        if (rows[y][x] !== '1') continue
        const r = document.createElementNS(SVG_NS, 'rect')
        r.setAttribute('x', (cursorX + x + 0.07).toFixed(2))
        r.setAttribute('y', (y + 0.07).toFixed(2))
        r.setAttribute('width', '0.86')
        r.setAttribute('height', '0.86')
        r.setAttribute('rx', '0.1')
        r.classList.add(`px-r${Math.min(y, 6)}`)
        svg.appendChild(r)
        rects.push(r)
      }
    }
    cursorX += w + 1
  }
  svg.setAttribute('viewBox', `0 0 ${Math.max(1, cursorX - 1)} 8`)
  return rects
}

const INTRO_SEEN_KEY = 'loopback:intro-seen'
let introRunning = false

function runPixelIntroSequence(navSvg: SVGSVGElement, existingOverlay?: HTMLElement | null) {
  if (introRunning || prefersReducedMotion() || !existingOverlay) {
    existingOverlay?.remove()
    navSvg.style.opacity = '1'
    return
  }
  introRunning = true

  const overlay = existingOverlay
  const introSvg = overlay.querySelector<SVGSVGElement>('#intro-logo')
  const caption = overlay.querySelector<HTMLElement>('#intro-caption')

  if (!introSvg) {
    overlay.remove()
    navSvg.style.opacity = '1'
    document.documentElement.dataset.introSeen = '1'
    introRunning = false
    return
  }

  navSvg.style.opacity = '0'
  const introRects = populatePixelSvg(introSvg)

  animate(
    introRects,
    { y: [0, -0.75, 0], scale: [0.28, 1.26, 1], opacity: [0, 1] },
    { delay: stagger(0.005, { from: 'center' }), type: 'spring', stiffness: 400, damping: 19 }
  )
  if (caption) {
    animate(caption, { opacity: [0, 0.88], y: [8, 0] }, { duration: 0.4, delay: 0.16 })
  }

  setTimeout(() => {
    if (!overlay.isConnected) return
    animate(
      introRects,
      { y: [0, -0.55, 0], scale: [1, 1.18, 1] },
      { delay: stagger(0.0045, { from: 'center' }), duration: 0.42 }
    )
  }, 820)

  setTimeout(() => {
    const rFrom = introSvg.getBoundingClientRect()
    const rTo = navSvg.getBoundingClientRect()
    const dx = (rTo.left + rTo.width / 2) - (rFrom.left + rFrom.width / 2)
    const dy = rTo.width ? (rTo.top + rTo.height / 2) - (rFrom.top + rFrom.height / 2) : -Math.round(window.innerHeight * 0.42)
    const scaleTo = rTo.width && rFrom.width ? rTo.width / rFrom.width : 0.25

    if (caption) animate(caption, { opacity: 0, y: -6 }, { duration: 0.22 })
    const fly = animate(
      introSvg,
      { x: [0, dx], y: [0, dy], scale: [1, scaleTo], opacity: [1, 0.92] },
      { type: 'spring', stiffness: 205, damping: 24, mass: 0.96 }
    )
    const fadeBg = animate(
      overlay,
      { backdropFilter: ['blur(28px) saturate(145%)', 'blur(0px) saturate(100%)'], opacity: [1, 0] },
      { duration: 0.54, delay: 0.08 }
    )
    Promise.all([fly.finished, fadeBg.finished]).then(() => {
      navSvg.style.opacity = '1'
      document.documentElement.dataset.introSeen = '1'
      overlay.remove()
      introRunning = false
    })
  }, 1480)
}

function buildPixelWordmark() {
  const navSvg = document.getElementById('pixel-logo') as SVGSVGElement | null
  if (!navSvg) return
  const navRects = populatePixelSvg(navSvg)
  const wordmarkLink = document.getElementById('wordmark-link')

  wordmarkLink?.addEventListener('mouseenter', () => {
    if (prefersReducedMotion()) return
    animate(
      navRects,
      { y: [0, -0.65, 0], scale: [1, 1.24, 1] },
      { delay: stagger(0.004, { from: 'center' }), duration: 0.36 }
    )
  })

  wordmarkLink?.addEventListener('click', (e) => {
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).blur()
    navSvg.style.opacity = '1'
  })

  const overlay = document.getElementById('intro-overlay') as HTMLElement | null
  let alreadySeen = false
  try {
    alreadySeen = sessionStorage.getItem(INTRO_SEEN_KEY) === '1'
    if (!alreadySeen) sessionStorage.setItem(INTRO_SEEN_KEY, '1')
  } catch {}

  if (alreadySeen || prefersReducedMotion()) {
    document.documentElement.dataset.introSeen = '1'
    navSvg.style.opacity = '1'
    overlay?.remove()
    return
  }

  runPixelIntroSequence(navSvg, overlay)
}
buildPixelWordmark()

// ---- CodeMirror Editor with Intuitive IDE Syntax Colors ----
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
const editorTheme = EditorView.theme({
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
const words = EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }])
const languageFor = (l: Lang) => ['c', 'cpp', 'java', 'php', 'ruby'].includes(l) ? [EDITOR_LANGS[l](), words] : EDITOR_LANGS[l]()

const view = new EditorView({
  doc: code[lang],
  parent: $('#editor'),
  extensions: [
    Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => { jumpButton($('#run')); runCode(); return true }, shift: () => { jumpButton($('#run-all')); runTests(); return true } }])),
    basicSetup,
    indentUnit.of('    '),
    language.of(languageFor(lang)),
    wrapCompartment.of([]),
    editorTheme,
    darkness.of(EditorView.darkTheme.of(true)),
    syntaxHighlighting(highlight),
    EditorView.contentAttributes.of({ 'aria-label': 'Code' }),
    EditorView.updateListener.of((u) => {
      if (!u.docChanged) return
      code[lang] = u.state.doc.toString()
      persist('code:' + lang, code[lang], 'code edits')
      clearUrlHashIfShared()
    }),
  ],
})

function updateCounts() {
  const count = String(tests.length)
  mobileTestCountEl.textContent = count
  $('#clear-tests').hidden = tests.length < 2
  $('#run-all').toggleAttribute('disabled', busy || tests.length === 0)

  const judged = outcomes.filter((o, i) => o && tests[i]?.expected.trim())
  if (!judged.length) {
    testsTabPillEl.textContent = count
    delete testsTabPillEl.dataset.verdictSummary
    requestAnimationFrame(() => syncTabBubble(false))
    return
  }
  const ac = judged.filter((o) => o?.verdict === 'AC').length
  const wa = judged.filter((o) => o?.verdict === 'WA').length
  const otherFail = judged.filter((o) => o && o.verdict !== 'AC' && o.verdict !== 'WA' && o.verdict !== 'running').length
  const parts = [`${ac}/${judged.length} AC`]
  if (wa) parts.push(`${wa} WA`)
  else if (otherFail) parts.push(`${otherFail} ERR`)
  testsTabPillEl.textContent = parts.join(' · ')
  testsTabPillEl.dataset.verdictSummary = wa || otherFail ? 'fail' : 'ok'
  requestAnimationFrame(() => syncTabBubble(false))
}

function parseErrorLine(text: string): number | null {
  const match = text.match(/(?:Main\.java|<source>|solution\.[a-z]+|line)\s*:?\s*(\d+)/i) || text.match(/:(\d+):\d+:/)
  if (!match) return null
  const line = Number(match[1])
  return Number.isFinite(line) && line >= 1 && line <= view.state.doc.lines ? line : null
}

function setCompileError(text?: string) {
  if (!text) {
    compileBannerEl.hidden = true
    compileErrorEl.hidden = true
    compileErrorEl.textContent = ''
    jumpErrorBtn.hidden = true
    lastCompileErrorLine = null
    return
  }
  compileErrorEl.textContent = text
  compileErrorEl.hidden = false
  compileBannerEl.hidden = false
  lastCompileErrorLine = parseErrorLine(text)
  jumpErrorBtn.hidden = lastCompileErrorLine === null
  if (lastCompileErrorLine !== null) jumpErrorBtn.textContent = `Jump to line ${lastCompileErrorLine}`
}

function showProgress(pct?: number) {
  progressStripEl.hidden = false
  if (typeof pct === 'number') {
    progressFillEl.classList.remove('indeterminate')
    progressFillEl.style.transform = `scaleX(${Math.max(0.05, Math.min(1, pct / 100))})`
  } else {
    progressFillEl.style.transform = ''
    progressFillEl.classList.add('indeterminate')
  }
}

function hideProgress() {
  progressStripEl.hidden = true
  progressFillEl.classList.remove('indeterminate')
}

function startElapsedTicker() {
  clearInterval(elapsedTimer)
  const startedAt = performance.now()
  elapsedTimer = window.setInterval(() => {
    const sec = ((performance.now() - startedAt) / 1000).toFixed(1)
    if (runnerEl.dataset.verdict === 'running') $('#run-time').textContent = `${sec} s…`
  }, 100)
}

function stopElapsedTicker() {
  clearInterval(elapsedTimer)
}

let customSnippets: CustomSnippet[] = load('custom-snippets', [])
const snippetSearchEl = $<HTMLInputElement>('#snippet-search')
const snippetFormEl = $<HTMLFormElement>('#custom-snippet-form')
const snippetTitleInput = $<HTMLInputElement>('#custom-snippet-title')
const snippetCodeInput = $<HTMLTextAreaElement>('#custom-snippet-code')
const expandedSnippets = new Set<string>()

function insertAtCursor(text: string, label: string) {
  const sel = view.state.selection.main
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert: text },
    selection: { anchor: sel.from + text.length },
  })
  view.focus()
  setStatus(`Inserted "${label}" snippet.`)
}

function renderSnippets() {
  $('#snippet-lang-tag').textContent = LANG_TAGS[lang]
  const q = snippetSearchEl.value.trim().toLowerCase()
  const list = $('#snippet-list')

  type RenderItem = { id: string; title: string; desc: string; tag: string; code: string; custom?: boolean }
  const customForLang: RenderItem[] = customSnippets
    .filter((s) => s.lang === lang)
    .map((s) => ({ id: s.id, title: s.title, desc: `Saved ${NAMES[lang]} snippet`, tag: 'Custom', code: s.code, custom: true }))
  const builtins: RenderItem[] = SNIPPETS.map((s) => ({ id: s.id, title: s.title, desc: s.desc, tag: s.tag, code: s.code[lang] }))
  const items = [...customForLang, ...builtins].filter(
    (item) => !q || item.title.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q) || item.tag.toLowerCase().includes(q),
  )

  if (!items.length) {
    const empty = document.createElement('li')
    empty.className = 'snippet-empty'
    empty.textContent = 'No snippets match your search.'
    list.replaceChildren(empty)
    return
  }

  list.replaceChildren(...items.map((item) => {
    const li = document.createElement('li')
    li.className = 'snippet-row'

    const line = document.createElement('div')
    line.className = 'snippet-row-bar'

    const insertBtn = document.createElement('button')
    insertBtn.type = 'button'
    insertBtn.className = 'snippet-main'
    insertBtn.title = `Insert "${item.title}" at cursor`
    insertBtn.onclick = () => insertAtCursor(item.code, item.title)

    const title = document.createElement('span')
    title.className = 'snippet-title'
    title.textContent = item.title
    const desc = document.createElement('span')
    desc.className = 'snippet-desc'
    desc.textContent = item.desc
    insertBtn.append(title, desc)

    const rowActions = document.createElement('div')
    rowActions.className = 'snippet-row-actions'

    const isOpen = expandedSnippets.has(item.id)
    const previewBtn = document.createElement('button')
    previewBtn.type = 'button'
    previewBtn.className = `snippet-icon-btn${isOpen ? ' active' : ''}`
    previewBtn.setAttribute('aria-label', isOpen ? `Hide ${item.title} preview` : `Preview ${item.title}`)
    previewBtn.setAttribute('aria-expanded', String(isOpen))
    previewBtn.title = isOpen ? 'Hide preview' : 'Preview'
    previewBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
    previewBtn.onclick = () => {
      if (expandedSnippets.has(item.id)) expandedSnippets.delete(item.id)
      else expandedSnippets.add(item.id)
      renderSnippets()
    }
    rowActions.append(previewBtn)

    if (item.custom) {
      const delBtn = document.createElement('button')
      delBtn.type = 'button'
      delBtn.className = 'snippet-icon-btn'
      delBtn.setAttribute('aria-label', `Delete ${item.title}`)
      delBtn.title = 'Delete custom snippet'
      delBtn.textContent = '×'
      delBtn.onclick = () => {
        customSnippets = customSnippets.filter((s) => s.id !== item.id)
        save('custom-snippets', customSnippets)
        expandedSnippets.delete(item.id)
        renderSnippets()
      }
      rowActions.append(delBtn)
    }

    line.append(insertBtn, rowActions)
    li.append(line)

    if (isOpen) {
      const pre = document.createElement('pre')
      pre.className = 'snippet-preview'
      pre.textContent = item.code.trimEnd()
      li.append(pre)
    }
    return li
  }))
}

snippetSearchEl.oninput = renderSnippets
$('#save-custom-snippet').onclick = () => {
  const sel = view.state.selection.main
  const selectedText = sel.empty ? '' : view.state.doc.sliceString(sel.from, sel.to)
  snippetCodeInput.value = selectedText
  snippetTitleInput.value = ''
  snippetFormEl.hidden = false
  snippetTitleInput.focus()
}
$('#cancel-custom-snippet').onclick = () => {
  snippetFormEl.hidden = true
}
snippetFormEl.onsubmit = (e) => {
  e.preventDefault()
  const title = snippetTitleInput.value.trim()
  const body = snippetCodeInput.value
  if (!title || !body.trim()) return
  customSnippets.unshift({ id: `custom-${Date.now()}`, title, lang, code: body.endsWith('\n') ? body : body + '\n' })
  save('custom-snippets', customSnippets)
  snippetFormEl.hidden = true
  renderSnippets()
  setStatus(`Saved "${title}" for ${NAMES[lang]}.`)
}

function setLang(next: Lang) {
  lang = next
  save('lang', lang)
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code[lang] }, effects: language.reconfigure(languageFor(lang)) })
  langSelect.value = lang
  $('#file-name').textContent = FILE_NAMES[lang]
  outcomes = []
  setCompileError()
  showRun()
  renderTests()
  renderSnippets()
  setStatus('')
}

// ---- tests & character-level diffs ----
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

function appendCharSegments(target: HTMLElement, text: string, other: string, cls: string) {
  let i = 0
  while (i < text.length && i < other.length && text[i] === other[i]) i++
  let j = 0
  while (j < text.length - i && j < other.length - i && text[text.length - 1 - j] === other[other.length - 1 - j]) j++
  const prefix = text.slice(0, i)
  const mid = text.slice(i, text.length - j)
  const suffix = j > 0 ? text.slice(text.length - j) : ''
  if (prefix) target.append(document.createTextNode(prefix))
  if (mid) {
    const mark = document.createElement('mark')
    mark.className = cls
    mark.textContent = mid.replace(/ /g, '·')
    target.append(mark)
  }
  if (suffix) target.append(document.createTextNode(suffix))
}

function renderCharDiff(container: HTMLElement, expected: string, actual: string) {
  const expNorm = normalize(expected)
  const actNorm = normalize(actual)
  const expRow = document.createElement('div')
  expRow.className = 'char-diff-row'
  const expTag = document.createElement('span')
  expTag.className = 'char-diff-tag'
  expTag.textContent = 'Expected'
  const expContent = document.createElement('span')
  expContent.className = 'char-diff-content'
  appendCharSegments(expContent, expNorm, actNorm, 'diff-del')
  expRow.append(expTag, expContent)

  const actRow = document.createElement('div')
  actRow.className = 'char-diff-row'
  const actTag = document.createElement('span')
  actTag.className = 'char-diff-tag'
  actTag.textContent = 'Actual'
  const actContent = document.createElement('span')
  actContent.className = 'char-diff-content'
  appendCharSegments(actContent, actNorm, expNorm, 'diff-add')
  actRow.append(actTag, actContent)

  container.replaceChildren(expRow, actRow)
  container.hidden = false
}

function renderTests() {
  listEl.replaceChildren(...tests.map((test, i) => {
    const li = document.createElement('li')
    li.className = 'test'
    li.innerHTML = `
      <div class="test-head">
        <span class="test-index tabular">#${String(i + 1).padStart(2, '0')}</span>
        <span class="verdict"></span>
        <span class="time tabular"></span>
        <div class="test-actions">
          <button type="button" class="run-one glass-pill small" aria-label="Run test ${i + 1}">Run</button>
          <button type="button" class="remove ghost-btn" aria-label="Remove test ${i + 1}">Remove</button>
        </div>
      </div>
      <div class="io-diff-grid">
        <label>Input<textarea class="input" spellcheck="false" aria-label="Test ${i + 1} input"></textarea></label>
        <label>Expected output<textarea class="expected" spellcheck="false" aria-label="Test ${i + 1} expected output" placeholder="Leave empty to just see output"></textarea></label>
      </div>
      <div class="out" hidden>
        <div class="out-label">Actual output</div>
        <pre class="stdout"></pre>
        <pre class="stderr"></pre>
        <p class="diff" hidden></p>
        <div class="char-diff-box" hidden></div>
      </div>`
    const input = li.querySelector<HTMLTextAreaElement>('.input')!
    const expected = li.querySelector<HTMLTextAreaElement>('.expected')!
    input.value = test.input
    expected.value = test.expected
    input.oninput = () => {
      test.input = input.value
      persist('tests', tests, 'test changes')
      clearUrlHashIfShared()
    }
    expected.oninput = () => {
      test.expected = expected.value
      persist('tests', tests, 'test changes')
      clearUrlHashIfShared()
    }
    li.querySelector<HTMLButtonElement>('.run-one')!.onclick = () => runTests([i])
    li.querySelector<HTMLButtonElement>('.remove')!.onclick = () => {
      tests.splice(i, 1)
      outcomes.splice(i, 1)
      persist('tests', tests, 'test changes')
      clearUrlHashIfShared()
      renderTests()
      const nextTarget = listEl.children[Math.min(i, tests.length - 1)]?.querySelector<HTMLElement>('.remove, .input') ?? $('#add-test')
      nextTarget.focus()
    }
    return li
  }))
  $('#no-tests').hidden = tests.length > 0
  outcomes.forEach((o, i) => o && showOutcome(i, o))
  updateCounts()
  setBusy(busy)
}

const timeText = (o: Outcome) => o.result && o.verdict !== 'TLE' ? `${Math.max(1, Math.round(o.result.ms))} ms` : ''

function showRun(o?: Outcome) {
  const prevVerdict = runnerEl.dataset.verdict
  runnerEl.dataset.verdict = o?.verdict ?? ''
  verdictPillEl.hidden = !o
  verdictPillEl.dataset.verdict = o?.verdict ?? ''
  $('#run-verdict').textContent = o ? VERDICT_TEXT[o.verdict] : ''
  $('#run-time').textContent = o ? timeText(o) : ''
  if (o && o.verdict !== prevVerdict && !prefersReducedMotion()) {
    animate(verdictPillEl, { scale: [0.78, 1.12, 1], opacity: [0, 1] }, { type: 'spring', stiffness: 420, damping: 18 })
  }

  const outText = o?.result?.stdout ?? ''
  stdoutEl.textContent = outText
  stdoutEl.hidden = !outText
  stdoutEmptyEl.hidden = Boolean(outText)
  if (o?.result && !outText) stdoutEmptyEl.textContent = 'Program exited with no output.'
  else stdoutEmptyEl.innerHTML = 'Press <kbd>Ctrl ↵</kbd> or click <em>Run</em> to evaluate on local CPU.'
  $('#promote-test').hidden = !o?.result
  $('#copy-output').hidden = !outText
  $('#download-output').hidden = !outText
  const errText = o?.result?.stderr ?? ''
  stderrEl.textContent = errText
  stderrWrapEl.hidden = !errText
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
  if (!o.result) {
    updateCounts()
    return
  }
  li.querySelector('.stdout')!.textContent = o.result.stdout
  li.querySelector('.stderr')!.textContent = o.result.stderr
  const diff = li.querySelector<HTMLElement>('.diff')!
  const diffBox = li.querySelector<HTMLElement>('.char-diff-box')!
  diff.hidden = o.verdict !== 'WA'
  if (o.verdict === 'WA' && tests[i]) {
    diff.textContent = firstDifference(tests[i].expected, o.result.stdout)
    renderCharDiff(diffBox, tests[i].expected, o.result.stdout)
  } else {
    diffBox.hidden = true
    diffBox.replaceChildren()
  }
  updateCounts()
}

function verdictOf(r: RunResult, expected: string): Outcome['verdict'] {
  if (r.status === 'timeout') return 'TLE'
  if (r.status === 'runtime_error') return 'RE'
  if (!expected.trim()) return 'ran'
  return sameOutput(expected, r.stdout) ? 'AC' : 'WA'
}

function setBusy(on: boolean) {
  const prevFocused = document.activeElement as HTMLElement | null
  busy = on
  document.body.dataset.running = String(on)
  for (const b of document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('#run, #mobile-run, #add-test, .run-one, .remove, #lang, #clear-tests, #reset-template')) {
    b.disabled = on
  }
  $('#run-all').toggleAttribute('disabled', on || tests.length === 0)
  stopRunBtn.hidden = !on
  if (!on && prevFocused === stopRunBtn) $('#run').focus()
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

async function compile(runLang: Lang, source: string, runId: number): Promise<Prepared> {
  const key = runLang + '\0' + source
  if (cache?.key === key) return cache.prepared
  await serviceWorkerReady
  if (runId !== activeRunId) throw new Error('cancelled')
  const msg = started.has(runLang) || runLang === 'js'
    ? `Compiling ${NAMES[runLang]}…`
    : `Starting ${NAMES[runLang]} for the first time (downloads toolchain once)…`
  setStatus(msg)
  showProgress()
  const t0 = performance.now()
  const prepared = await prepare(runLang, source)
  started.add(runLang)
  cache = { key, prepared }
  hideProgress()
  if (runId !== activeRunId) throw new Error('cancelled')
  if ('compileError' in prepared) {
    setCompileError(prepared.compileError)
    setStatus('Compile error. Fix the code and run again.')
  } else {
    setStatus(`Compiled in ${seconds(performance.now() - t0)}.`)
  }
  return prepared
}

const crashed = (runLang: Lang, e: unknown) =>
  setStatus(`The ${NAMES[runLang]} runner stopped unexpectedly: ${e instanceof Error ? e.message : e}. Reload the page to restart it.`)

function cancelActiveRun() {
  if (!busy) return
  activeRunId++
  stopElapsedTicker()
  hideProgress()
  if (runnerEl.dataset.verdict === 'running') showRun()
  outcomes.forEach((o, i) => {
    if (o?.verdict === 'running') {
      outcomes[i] = undefined
      const li = listEl.children[i] as HTMLElement | undefined
      if (li) {
        delete li.dataset.verdict
        li.querySelector('.verdict')!.textContent = ''
      }
    }
  })
  updateCounts()
  setBusy(false)
  setStatus('Execution stopped.')
}

async function runCode() {
  if (busy) return
  const runId = ++activeRunId
  if (workbenchEl.dataset.zen === 'true') setZenMode(false, true)
  if (window.matchMedia('(max-width: 767px)').matches) setMobileView('io')
  setBusy(true)
  setCompileError()
  showRun({ verdict: 'running' })
  startElapsedTicker()
  const runLang = lang
  const inputSnapshot = stdin
  try {
    const prepared = await compile(runLang, code[runLang], runId)
    if (runId !== activeRunId) return
    if ('compileError' in prepared) {
      setCompileError(prepared.compileError)
      return showRun({ verdict: 'CE' })
    }
    const r = await prepared.run(inputSnapshot, TIME_LIMIT[runLang])
    if (runId !== activeRunId) return
    const v = verdictOf(r, '')
    showRun({ verdict: v, result: r })
    const msText = v === 'TLE' ? `${(TIME_LIMIT[runLang] / 1000).toFixed(1)}s limit` : `${Math.max(1, Math.round(r.ms))} ms`
    setStatus(`${VERDICT_TEXT[v]} in ${msText}.`)
  } catch (e) {
    if (runId !== activeRunId || (e instanceof Error && e.message === 'cancelled')) return
    hideProgress()
    showRun()
    crashed(runLang, e)
  } finally {
    if (runId === activeRunId) {
      stopElapsedTicker()
      hideProgress()
      setBusy(false)
    }
  }
}

async function runTests(indices = tests.map((_, i) => i)) {
  if (busy || !indices.length) return
  const runId = ++activeRunId
  if (workbenchEl.dataset.zen === 'true') setZenMode(false, true)
  if (window.matchMedia('(max-width: 767px)').matches) setMobileView('tests')
  setBusy(true)
  setCompileError()
  const snapshot = indices.map((i) => ({ index: i, test: { ...tests[i] } }))
  for (const { index } of snapshot) showOutcome(index, { verdict: 'running' })
  const runLang = lang
  try {
    const prepared = await compile(runLang, code[runLang], runId)
    if (runId !== activeRunId) return
    if ('compileError' in prepared) {
      setCompileError(prepared.compileError)
      for (const { index } of snapshot) showOutcome(index, { verdict: 'CE' })
      return
    }
    for (const { index, test } of snapshot) {
      if (runId !== activeRunId) return
      const r = await prepared.run(test.input, TIME_LIMIT[runLang])
      if (runId !== activeRunId) return
      showOutcome(index, { verdict: verdictOf(r, test.expected), result: r })
    }
    const judged = snapshot.filter(({ test }) => test.expected.trim())
    const accepted = judged.filter(({ index }) => outcomes[index]?.verdict === 'AC').length
    const ran = snapshot.length === 1 ? 'Ran 1 test' : `Ran ${snapshot.length} tests`
    setStatus(judged.length ? `${ran}. ${accepted} of ${judged.length} accepted.` : `${ran}. Add expected output to check answers.`)
  } catch (e) {
    if (runId !== activeRunId || (e instanceof Error && e.message === 'cancelled')) return
    hideProgress()
    for (const { index } of snapshot) if (outcomes[index]?.verdict === 'running') outcomes[index] = undefined
    renderTests()
    crashed(runLang, e)
  } finally {
    if (runId === activeRunId) {
      hideProgress()
      setBusy(false)
    }
  }
}

onCompilerDownload(({ doneLength, totalLength }) => {
  const pct = Math.round((100 * doneLength) / totalLength)
  if (doneLength < totalLength) {
    showProgress(pct)
    setStatus(`Downloading C/C++ compiler: ${pct}% of ${Math.round(totalLength / 1e6)} MB.`)
  } else {
    showProgress()
    setStatus('Compiling…')
  }
})

function parseBulkSamples(raw: string): Test[] {
  const normalized = raw.replace(/\r\n?/g, '\n').trim()
  if (!normalized) return []
  const markerRegex = /(?:^|\n)\s*(?:Sample\s*)?(Input|Output)(?:\s*\d+)?\s*:?\s*\n/gi
  const matches = [...normalized.matchAll(markerRegex)]
  if (matches.length >= 2) {
    const parsed: Test[] = []
    let currentInput: string | null = null
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i]
      const start = (m.index ?? 0) + m[0].length
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? normalized.length) : normalized.length
      const block = normalized.slice(start, end).trimEnd() + '\n'
      if (/^input/i.test(m[1])) {
        if (currentInput !== null) parsed.push({ input: currentInput, expected: '' })
        currentInput = block
      } else if (currentInput !== null) {
        parsed.push({ input: currentInput, expected: block })
        currentInput = null
      }
    }
    if (currentInput !== null) parsed.push({ input: currentInput, expected: '' })
    if (parsed.length) return parsed
  }
  const chunks = normalized.split(/\n{2,}/).map((c) => c.trim() + '\n').filter(Boolean)
  const pairs: Test[] = []
  for (let i = 0; i < chunks.length; i += 2) {
    pairs.push({ input: chunks[i], expected: chunks[i + 1] ?? '' })
  }
  return pairs
}

// ---- Left Side Drawers (Scratchpad & Code Snippets) ----
let drawerMode: DrawerMode = 'closed'
const scratchpadBtn = $<HTMLButtonElement>('#scratchpad-toggle')
const snippetsBtn = $<HTMLButtonElement>('#snippets-toggle')

function setDrawer(next: DrawerMode) {
  drawerMode = next
  sideDrawerEl.hidden = next === 'closed'
  $('#scratchpad-view').hidden = next !== 'scratchpad'
  $('#snippets-view').hidden = next !== 'snippets'
  scratchpadBtn.setAttribute('aria-pressed', String(next === 'scratchpad'))
  snippetsBtn.setAttribute('aria-pressed', String(next === 'snippets'))
  if (next === 'scratchpad') scratchpadEl.focus()
}

scratchpadBtn.onclick = () => setDrawer(drawerMode === 'scratchpad' ? 'closed' : 'scratchpad')
snippetsBtn.onclick = () => setDrawer(drawerMode === 'snippets' ? 'closed' : 'snippets')
$('#close-drawer').onclick = () => setDrawer('closed')
$('#close-drawer-snippets').onclick = () => setDrawer('closed')

scratchpadEl.value = load<string>('scratchpad', '')
scratchpadEl.oninput = () => persist('scratchpad', scratchpadEl.value, 'scratchpad')

// ---- Problem Stopwatch inside Scratchpad ----
const stopwatchDisplay = $('#stopwatch-display')
const stopwatchToggleBtn = $<HTMLButtonElement>('#stopwatch-toggle')
let swElapsedMs = 0
let swStartedAt: number | null = null
let swTimer: number | undefined

function renderStopwatch() {
  const totalSec = Math.floor((swElapsedMs + (swStartedAt !== null ? Date.now() - swStartedAt : 0)) / 1000)
  const hrs = Math.floor(totalSec / 3600)
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0')
  const secs = String(totalSec % 60).padStart(2, '0')
  stopwatchDisplay.textContent = hrs > 0 ? `${hrs}:${mins}:${secs}` : `${mins}:${secs}`
  stopwatchToggleBtn.textContent = swStartedAt !== null ? 'Pause' : swElapsedMs > 0 ? 'Resume' : 'Start'
}

function toggleStopwatch() {
  if (swStartedAt !== null) {
    swElapsedMs += Date.now() - swStartedAt
    swStartedAt = null
    clearInterval(swTimer)
  } else {
    swStartedAt = Date.now()
    swTimer = setInterval(renderStopwatch, 250)
  }
  renderStopwatch()
}

stopwatchToggleBtn.onclick = toggleStopwatch
$('#stopwatch-reset').onclick = () => {
  swStartedAt = null
  swElapsedMs = 0
  clearInterval(swTimer)
  renderStopwatch()
}
renderStopwatch()

// ---- Zen Mode (Rightward Expansion + Rightward Off-Screen Exit -> Leftward Re-entry) ----
const zenBtn = $<HTMLButtonElement>('#zen-toggle')
let zenFlightSeq = 0

function clearFlightStyles() {
  rightWorkbenchEl.style.position = ''
  rightWorkbenchEl.style.top = ''
  rightWorkbenchEl.style.left = ''
  rightWorkbenchEl.style.width = ''
  rightWorkbenchEl.style.height = ''
  rightWorkbenchEl.style.zIndex = ''
  rightWorkbenchEl.style.pointerEvents = ''
  rightWorkbenchEl.style.transform = ''
  rightWorkbenchEl.style.opacity = ''
  rightWorkbenchEl.style.filter = ''
  resizerEl.style.opacity = ''
  editorWellEl.style.transform = ''
  editorWellEl.style.transformOrigin = ''
}

function setZenMode(on: boolean, shouldAnimate = true) {
  const seq = ++zenFlightSeq
  const wasOn = workbenchEl.dataset.zen === 'true'
  zenBtn.setAttribute('aria-pressed', String(on))
  save('zen', on)

  if (!shouldAnimate || wasOn === on || prefersReducedMotion() || window.matchMedia('(max-width: 767px)').matches) {
    workbenchEl.classList.remove('zen-animating')
    clearFlightStyles()
    workbenchEl.dataset.zen = String(on)
    if (on) view.focus()
    return
  }

  const offX = Math.round(window.innerWidth * 0.72)
  clearFlightStyles()

  if (on) {
    setDrawer('closed')
    const editorFirst = editorWellEl.getBoundingClientRect()
    const compRect = rightWorkbenchEl.getBoundingClientRect()
    workbenchEl.classList.add('zen-animating')

    rightWorkbenchEl.style.position = 'fixed'
    rightWorkbenchEl.style.top = `${compRect.top}px`
    rightWorkbenchEl.style.left = `${compRect.left}px`
    rightWorkbenchEl.style.width = `${compRect.width}px`
    rightWorkbenchEl.style.height = `${compRect.height}px`
    rightWorkbenchEl.style.zIndex = '4'
    rightWorkbenchEl.style.pointerEvents = 'none'

    workbenchEl.dataset.zen = 'true'
    const editorLast = editorWellEl.getBoundingClientRect()

    const dx = editorFirst.left - editorLast.left
    const dy = editorFirst.top - editorLast.top
    const sx = editorLast.width ? editorFirst.width / editorLast.width : 1
    const sy = editorLast.height ? editorFirst.height / editorLast.height : 1
    editorWellEl.style.transformOrigin = 'top left'

    const editorAnim = animate(
      editorWellEl,
      { transform: [`translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, 'translate(0px, 0px) scale(1, 1)'] },
      { type: 'spring', stiffness: 235, damping: 24, mass: 0.95 }
    )
    animate(resizerEl, { opacity: [1, 0] }, { duration: 0.2 })
    const compAnim = animate(
      rightWorkbenchEl,
      { x: [0, offX], opacity: [1, 0], scale: [1, 0.94], filter: ['blur(0px)', 'blur(8px)'] },
      { type: 'spring', stiffness: 195, damping: 25, mass: 0.95 }
    )
    Promise.all([editorAnim.finished, compAnim.finished]).then(() => {
      if (seq !== zenFlightSeq) return
      workbenchEl.classList.remove('zen-animating')
      clearFlightStyles()
      view.focus()
    })
  } else {
    const editorFirst = editorWellEl.getBoundingClientRect()
    workbenchEl.classList.add('zen-animating')
    workbenchEl.dataset.zen = 'false'
    const editorLast = editorWellEl.getBoundingClientRect()

    const dx = editorFirst.left - editorLast.left
    const dy = editorFirst.top - editorLast.top
    const sx = editorLast.width ? editorFirst.width / editorLast.width : 1
    const sy = editorLast.height ? editorFirst.height / editorLast.height : 1
    editorWellEl.style.transformOrigin = 'top left'

    const editorAnim = animate(
      editorWellEl,
      { transform: [`translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, 'translate(0px, 0px) scale(1, 1)'] },
      { type: 'spring', stiffness: 240, damping: 24, mass: 0.92 }
    )
    animate(resizerEl, { opacity: [0, 1] }, { duration: 0.25 })
    const compAnim = animate(
      rightWorkbenchEl,
      { x: [offX, 0], opacity: [0, 1], scale: [0.94, 1], filter: ['blur(8px)', 'blur(0px)'] },
      { type: 'spring', stiffness: 225, damping: 24, mass: 0.92 }
    )
    Promise.all([editorAnim.finished, compAnim.finished]).then(() => {
      if (seq !== zenFlightSeq) return
      workbenchEl.classList.remove('zen-animating')
      clearFlightStyles()
    })
  }
}

zenBtn.onclick = () => {
  jumpButton(zenBtn)
  setZenMode(workbenchEl.dataset.zen !== 'true', true)
}

// ---- Right Tabs (single bouncy bubble), Mobile Tabs & Split Resizer ----
const tabBubbleEl = $('#tab-bubble')
let tabsInited = false
function syncTabBubble(shouldAnimate: boolean) {
  const active = document.querySelector<HTMLButtonElement>('.wb-tab.active')
  moveBubble(tabBubbleEl, active, shouldAnimate)
}

function setRightTab(tab: RightTab) {
  workbenchEl.dataset.rightTab = tab
  save('rightTab', tab)
  let activeBtn: HTMLButtonElement | null = null
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.wb-tab')) {
    const active = btn.dataset.rightTab === tab
    btn.classList.toggle('active', active)
    btn.setAttribute('aria-selected', String(active))
    if (active) activeBtn = btn
  }
  moveBubble(tabBubbleEl, activeBtn, tabsInited)
  tabsInited = true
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

const applySplit = (pct: number) => {
  const clamped = Math.max(35, Math.min(75, Math.round(pct)))
  document.documentElement.style.setProperty('--split-left', `${clamped}%`)
  resizerEl.setAttribute('aria-valuenow', String(clamped))
  return clamped
}
let splitPct = applySplit(load('split', 58))
resizerEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  e.preventDefault()
  resizerEl.classList.add('dragging')
  resizerEl.setPointerCapture(e.pointerId)
  const onMove = (ev: PointerEvent) => {
    const rect = workbenchEl.getBoundingClientRect()
    if (!rect.width) return
    const ratio = ((ev.clientX - rect.left) / rect.width) * 100
    splitPct = applySplit(studio.layout === 'split-right' ? 100 - ratio : ratio)
  }
  const onUp = () => {
    resizerEl.classList.remove('dragging')
    save('split', splitPct)
    resizerEl.removeEventListener('pointermove', onMove)
    resizerEl.removeEventListener('pointerup', onUp)
    resizerEl.removeEventListener('pointercancel', onUp)
  }
  resizerEl.addEventListener('pointermove', onMove)
  resizerEl.addEventListener('pointerup', onUp)
  resizerEl.addEventListener('pointercancel', onUp)
})
resizerEl.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') { splitPct = applySplit(splitPct - 3); save('split', splitPct) }
  if (e.key === 'ArrowRight') { splitPct = applySplit(splitPct + 3); save('split', splitPct) }
})

// ---- Appearance & Studio Preferences (Controlled via Command Palette + Quick Rail + Header Pill) ----
const BOX_FONT_STACK: Record<BoxFont, string> = {
  mono: '"JetBrains Mono", "Cascadia Code", ui-monospace, Menlo, monospace',
  editorial: 'Georgia, "Charter", ui-serif, serif',
  clean: 'ui-monospace, SFMono-Regular, Menlo, monospace',
}
const systemDark = matchMedia('(prefers-color-scheme: dark)')
const themeBubbleEl = $('#theme-bubble')
let themeBubbleInited = false

let studio: StudioPrefs = {
  ...DEFAULT_STUDIO,
  ...load<Partial<StudioPrefs>>('studio:v2', {}),
  theme: load<Theme>('theme', DEFAULT_STUDIO.theme),
  fontSize: load<number>('fontSize', DEFAULT_STUDIO.fontSize),
}

function applyStudio(next: StudioPrefs) {
  studio = next
  const root = document.documentElement
  if (next.theme === 'auto') delete root.dataset.theme
  else root.dataset.theme = next.theme

  const dark = next.theme === 'auto' ? systemDark.matches : next.theme === 'dark'
  root.style.colorScheme = dark ? 'dark' : 'light'
  view.dispatch({
    effects: [
      darkness.reconfigure(EditorView.darkTheme.of(dark)),
      wrapCompartment.reconfigure(next.wrap ? EditorView.lineWrapping : []),
    ],
  })
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#09090a' : '#d9d6ce')

  root.style.setProperty('--code-size', `${next.fontSize}px`)
  root.style.setProperty('--box-font', BOX_FONT_STACK[next.font])
  root.style.setProperty('--box-leading', next.leading)
  root.style.setProperty('--box-radius', next.radius)
  root.style.setProperty('--box-padding', next.padding)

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

const saveStudio = (patch: Partial<StudioPrefs>, flipTargets?: HTMLElement[]) => {
  const updated = { ...studio, ...patch }
  if ('theme' in patch) save('theme', updated.theme)
  if ('fontSize' in patch) save('fontSize', updated.fontSize)
  save('studio:v2', updated)
  if (flipTargets?.length) flipLayout(flipTargets, () => applyStudio(updated))
  else applyStudio(updated)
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
setZenMode(load('zen', false), false)

// ---- Multi-Select Command & Studio Palette (Ctrl + K · Esc to close) ----
type Command = { id: string; label: string; category: string; pinned?: boolean; isActive?: () => boolean; run: () => void }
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
  { id: 'zen', label: 'Toggle Zen Focus Mode (Ctrl + B)', category: 'Layout', pinned: true, isActive: () => workbenchEl.dataset.zen === 'true', run: () => setZenMode(workbenchEl.dataset.zen !== 'true', true) },
  { id: 'share', label: 'Copy Share Link', category: 'Share', pinned: true, run: () => $('#share').click() },
  { id: 'paste-tests', label: 'Paste Codeforces / AtCoder Sample Tests', category: 'Tests', pinned: true, run: () => { setZenMode(false, false); setRightTab('tests'); $('#toggle-bulk').click() } },
  { id: 'wrap', label: 'Toggle Word Wrap', category: 'Appearance', pinned: true, isActive: () => studio.wrap, run: () => saveStudio({ wrap: !studio.wrap }) },
  { id: 'lines', label: 'Toggle Line Numbers', category: 'Appearance', pinned: true, isActive: () => studio.lines, run: () => saveStudio({ lines: !studio.lines }) },
  // Appearance & Editor Surface
  { id: 'ghost', label: 'Toggle Ghost Mode (Fade panels until hover)', category: 'Appearance', isActive: () => studio.ghost, run: () => saveStudio({ ghost: !studio.ghost }) },
  { id: 'dim', label: 'Toggle Focus Spotlight (Dim inactive lines)', category: 'Appearance', isActive: () => studio.dim, run: () => saveStudio({ dim: !studio.dim }) },
  { id: 'surf-frameless', label: 'Canvas: Borderless', category: 'Appearance', isActive: () => studio.surface === 'frameless', run: () => saveStudio({ surface: 'frameless' }) },
  { id: 'surf-glass', label: 'Canvas: Framed Glass Box', category: 'Appearance', isActive: () => studio.surface === 'glass', run: () => saveStudio({ surface: 'glass' }) },
  // Side Tools & Layout
  { id: 'drawer-scratch', label: 'Toggle Algorithm Scratchpad', category: 'Tools', isActive: () => drawerMode === 'scratchpad', run: () => setDrawer(drawerMode === 'scratchpad' ? 'closed' : 'scratchpad') },
  { id: 'drawer-snip', label: 'Toggle Competitive Code Snippets', category: 'Tools', isActive: () => drawerMode === 'snippets', run: () => setDrawer(drawerMode === 'snippets' ? 'closed' : 'snippets') },
  { id: 'stopwatch', label: 'Start / Pause Problem Stopwatch', category: 'Tools', isActive: () => swStartedAt !== null, run: () => { setDrawer('scratchpad'); toggleStopwatch() } },
  { id: 'swap-split', label: 'Swap Editor Left / Right', category: 'Layout', isActive: () => studio.layout === 'split-right', run: () => saveStudio({ layout: studio.layout === 'split-right' ? 'split-left' : 'split-right' }, [editorWellEl, rightWorkbenchEl]) },
  // Streamlined Theme & Typography
  { id: 'theme-auto', label: 'Theme: Same as System', category: 'Theme', isActive: () => studio.theme === 'auto', run: () => saveStudio({ theme: 'auto' }) },
  { id: 'theme-dark', label: 'Theme: Obsidian Dark', category: 'Theme', isActive: () => studio.theme === 'dark', run: () => saveStudio({ theme: 'dark' }) },
  { id: 'theme-light', label: 'Theme: Soft Stone Light', category: 'Theme', isActive: () => studio.theme === 'light', run: () => saveStudio({ theme: 'light' }) },
  ...FONT_SIZES.map((sz) => ({ id: `size-${sz}`, label: `Code Font Size: ${sz} px`, category: 'Appearance', isActive: () => studio.fontSize === sz, run: () => saveStudio({ fontSize: sz }) })),
  { id: 'toggle-serif', label: 'Toggle Editorial Serif Code Font', category: 'Appearance', isActive: () => studio.font === 'editorial', run: () => saveStudio({ font: studio.font === 'editorial' ? 'mono' : 'editorial' }) },
  { id: 'toggle-leading', label: 'Toggle Relaxed Line Spacing', category: 'Appearance', isActive: () => studio.leading === '1.85', run: () => saveStudio({ leading: studio.leading === '1.85' ? '1.65' : '1.85' }) },
  { id: 'toggle-radius', label: 'Toggle Sharp Corners (0px)', category: 'Appearance', isActive: () => studio.radius === '0px', run: () => saveStudio({ radius: studio.radius === '0px' ? '12px' : '0px' }) },
  { id: 'reset-studio', label: 'Reset Appearance to Defaults', category: 'Appearance', run: () => saveStudio({ ...DEFAULT_STUDIO }, [editorWellEl, rightWorkbenchEl]) },
  ...LANGS.map((l) => ({ id: `lang-${l}`, label: `Switch language to ${NAMES[l]}`, category: 'Language', isActive: () => lang === l, run: () => setLang(l) })),
]

function executePaletteCommand(cmd: Command) {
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
    btn.type = 'button'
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
}

function openPalette() {
  cmdSearch.value = ''
  cmdSelected = 0
  sessionSelectedCmds.clear()
  renderCommands('')
  cmdDialog.showModal()
  if (!prefersReducedMotion()) {
    const items = cmdList.querySelectorAll('li')
    if (items.length) animate(items, { opacity: [0, 1], x: [-8, 0] }, { delay: stagger(0.012), duration: 0.18 })
  }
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
  persist('stdin', stdin, 'input')
  stdinEl.focus()
}

$('#copy-code').onclick = async () => {
  const btn = $('#copy-code')
  try {
    await navigator.clipboard.writeText(code[lang])
    btn.textContent = '✓ Copied'
    if (!prefersReducedMotion()) animate(btn, { rotateX: [0, 360], scale: [0.92, 1.08, 1] }, { duration: 0.42 })
    setStatus('Code copied to clipboard.')
  } catch {
    setStatus('Clipboard access denied.')
  }
  setTimeout(() => { btn.textContent = 'Copy' }, 1500)
}
$('#download-code').onclick = () => {
  const url = URL.createObjectURL(new Blob([code[lang]], { type: 'text/plain' }))
  Object.assign(document.createElement('a'), { href: url, download: FILE_NAMES[lang] }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  setStatus(`Downloaded ${FILE_NAMES[lang]}.`)
}
$('#reset-template').onclick = () => {
  if (code[lang] === TEMPLATES[lang]) return setStatus('Already at starter template.')
  code[lang] = TEMPLATES[lang]
  persist('code:' + lang, code[lang], 'template reset')
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code[lang] } })
  setStatus(`Reset ${NAMES[lang]} starter template.`)
}

$('#copy-output').onclick = async () => {
  const btn = $('#copy-output')
  try {
    await navigator.clipboard.writeText(stdoutEl.textContent ?? '')
    btn.textContent = '✓ Copied'
    if (!prefersReducedMotion()) animate(btn, { rotateX: [0, 360] }, { duration: 0.4 })
    setStatus('Output copied to clipboard.')
  } catch {
    setStatus('Clipboard access denied.')
  }
  setTimeout(() => { btn.textContent = 'Copy' }, 1500)
}
$('#download-output').onclick = () => {
  const url = URL.createObjectURL(new Blob([stdoutEl.textContent ?? ''], { type: 'text/plain' }))
  Object.assign(document.createElement('a'), { href: url, download: 'output.txt' }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
$('#promote-test').onclick = () => {
  tests.push({ input: stdin, expected: stdoutEl.textContent ?? '' })
  persist('tests', tests, 'new test')
  renderTests()
  setStatus(`Saved as Test ${tests.length}.`)
  if (workbenchEl.dataset.rightTab === 'io') setRightTab('all')
  listEl.lastElementChild?.scrollIntoView({ block: 'nearest' })
}

jumpErrorBtn.onclick = () => {
  if (!lastCompileErrorLine) return
  const line = view.state.doc.line(Math.min(lastCompileErrorLine, view.state.doc.lines))
  view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true })
  view.focus()
}

stopRunBtn.onclick = cancelActiveRun
$('#run').onclick = (e) => { jumpButton(e.currentTarget as HTMLElement); runCode() }
$('#mobile-run').onclick = runCode
$('#run-all').onclick = (e) => { jumpButton(e.currentTarget as HTMLElement); runTests() }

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
  const added = listEl.lastElementChild as HTMLElement | null
  if (added && !prefersReducedMotion()) {
    animate(added, { opacity: [0, 1], y: [14, 0], scale: [0.97, 1] }, { type: 'spring', stiffness: 300, damping: 22 })
  }
  added?.querySelector('textarea')?.focus()
}
$('#clear-tests').onclick = () => {
  tests = []
  outcomes = []
  persist('tests', tests, 'test changes')
  renderTests()
  setStatus('Cleared sample tests.')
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
  if (!parsed.length) return setStatus('Could not detect sample input/output blocks.')
  tests.push(...parsed)
  persist('tests', tests, 'imported tests')
  bulkInputEl.value = ''
  bulkPanelEl.hidden = true
  renderTests()
  if (!prefersReducedMotion()) {
    animate(listEl.children, { opacity: [0, 1], y: [12, 0] }, { delay: stagger(0.045), type: 'spring', stiffness: 280, damping: 24 })
  }
  setStatus(`Imported ${parsed.length} ${parsed.length === 1 ? 'test' : 'tests'}.`)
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
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    if (cmdDialog.open) cmdDialog.close()
    else openPalette()
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b' && !e.shiftKey) {
    e.preventDefault()
    setZenMode(workbenchEl.dataset.zen !== 'true', true)
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.defaultPrevented) {
    e.preventDefault()
    if (e.shiftKey) { jumpButton($('#run-all')); runTests() }
    else { jumpButton($('#run')); runCode() }
  }
})

const platformHint = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.userAgent
if (/Mac|iPhone|iPad/i.test(platformHint)) for (const k of document.querySelectorAll('kbd')) k.textContent = k.textContent!.replace('Ctrl', '⌘')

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

$('#restore-workspace').onclick = () => {
  if (!previousWorkspace) return
  code[previousWorkspace.lang] = previousWorkspace.code
  save('code:' + previousWorkspace.lang, previousWorkspace.code)
  tests = previousWorkspace.tests
  save('tests', tests)
  lang = previousWorkspace.lang
  previousWorkspace = null
  $('#share-banner').hidden = true
  clearUrlHashIfShared()
  setLang(lang)
delete document.documentElement.dataset.booting
  setStatus('Restored previous workspace.')
}
$('#dismiss-share-banner').onclick = () => {
  previousWorkspace = null
  $('#share-banner').hidden = true
}

const shared = location.hash.length > 1 ? await decodeShare(location.hash.slice(1)) : null
if (shared && Object.hasOwn(NAMES, shared.lang)) {
  const targetLang = shared.lang as Lang
  const hadCustomCode = code[targetLang] !== TEMPLATES[targetLang] && code[targetLang] !== shared.code
  const hadTests = tests.length > 0 && JSON.stringify(tests) !== JSON.stringify(shared.tests)
  if (hadCustomCode || hadTests) {
    previousWorkspace = { lang, code: code[targetLang], tests: tests.map((t) => ({ ...t })) }
    $('#share-banner').hidden = false
  }
  code[targetLang] = shared.code
  save('code:' + targetLang, shared.code)
  tests = shared.tests
  save('tests', tests)
  lang = targetLang
} else if (location.hash.length > 1) {
  setStatus('Invalid share link ignored; kept saved workspace.')
}
setLang(lang)
delete document.documentElement.dataset.booting

// ---- Magnetic Pill Springs (no cursor light) ----
if (window.matchMedia('(hover: hover)').matches && !prefersReducedMotion()) {
  for (const el of document.querySelectorAll<HTMLElement>('#run, #zen-toggle, #share')) {
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect()
      const dx = Math.max(-4, Math.min(4, (e.clientX - (r.left + r.width / 2)) * 0.14))
      const dy = Math.max(-3.5, Math.min(3.5, (e.clientY - (r.top + r.height / 2)) * 0.16))
      animate(el, { x: dx, y: dy }, { type: 'spring', stiffness: 360, damping: 20 })
    })
    el.addEventListener('pointerleave', () => {
      animate(el, { x: 0, y: 0 }, { type: 'spring', stiffness: 320, damping: 16 })
    })
  }
}

inject()
