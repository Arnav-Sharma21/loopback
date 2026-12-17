import { prepareC, prepareCpp, stopCpp } from './runners/cpp.ts'
import { preparePython, stopPython } from './runners/python.ts'
import { prepareJava } from './runners/java.ts'
import { prepareJs, stopJs } from './runners/js.ts'
import { prepareWasi, stopWasi } from './runners/wasi.ts'

export type Lang = 'c' | 'cpp' | 'java' | 'python' | 'js' | 'ts' | 'go' | 'ruby' | 'php'
export type RunStatus = 'ok' | 'runtime_error' | 'timeout' | 'stopped'
export type RunResult = { status: RunStatus; stdout: string; stderr: string; ms: number }

// Compile once, then run against every test case's stdin.
export type Prepared =
  | { compileError: string }
  | { stopped: true }
  | { run(stdin: string, timeoutMs: number): Promise<RunResult> }

export const OUTPUT_LIMIT = 1 << 20

// Toolchains are copied into public/vendor by `npm run vendor`; resolve against the page so any base path works.
export const vendorURL = (path: string) => new URL('vendor/' + path, document.baseURI).href

const runners: Record<Lang, (code: string) => Promise<Prepared>> = {
  c: prepareC,
  cpp: prepareCpp,
  java: prepareJava,
  python: preparePython,
  js: prepareJs('js'),
  ts: prepareJs('ts'),
  go: prepareWasi('go'),
  ruby: prepareWasi('ruby'),
  php: prepareWasi('php'),
}

export const prepare = (lang: Lang, code: string) => runners[lang](code)

export const canStop = (lang: Lang) => lang !== 'java'

export function stop(lang: Lang) {
  if (lang === 'c' || lang === 'cpp') stopCpp()
  else if (lang === 'js' || lang === 'ts') stopJs()
  else if (lang === 'python') stopPython()
  else if (lang === 'go' || lang === 'ruby' || lang === 'php') stopWasi(lang)
}
