import { OUTPUT_LIMIT, vendorURL, type Prepared, type RunResult, type RunStatus } from '../run.ts'
import { KillableWorker, stoppedResult, timeoutResult } from './worker-call.ts'

const python = new KillableWorker(() => new Worker(new URL('./python.worker.ts', import.meta.url), { type: 'module' }))

export const stopPython = () => python.kill()

type Ran = { status: RunStatus; out: string; err: string; ms: number; fatal?: boolean }

export async function preparePython(code: string): Promise<Prepared> {
  const vendor = vendorURL('')
  python.kill() // a new program gets a new worker, so nothing an earlier program left running can see it
  const checked = await python.call<{ compileError: string }>({ op: 'check', vendor, code })
  if (checked === 'stopped' || checked === 'timeout') return { stopped: true }
  if (checked.compileError) return { compileError: checked.compileError }
  return {
    async run(stdin, timeoutMs): Promise<RunResult> {
      // Pyodide boots in ~1s; don't let the boot of a freshly respawned worker eat the time limit.
      const boot = await python.call({ op: 'check', vendor, code: '' })
      if (boot === 'stopped') return stoppedResult()
      const r = await python.call<Ran>({ op: 'run', vendor, code, stdin, limit: OUTPUT_LIMIT }, timeoutMs)
      if (r === 'stopped') return stoppedResult()
      if (r === 'timeout') return timeoutResult(timeoutMs)
      if (r.fatal) python.kill()
      return { status: r.status, stdout: r.out, stderr: r.err, ms: r.ms }
    },
  }
}
