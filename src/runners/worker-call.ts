import type { RunResult } from '../run.ts'

// A worker that answers one message at a time and can be killed on timeout.
// ponytail: one in-flight call per worker, the UI runs tests sequentially anyway.
export class KillableWorker {
  private worker?: Worker
  private cancel?: () => void
  private spawn: () => Worker
  onProgress?: (p: { doneLength: number; totalLength: number }) => void
  constructor(spawn: () => Worker) { this.spawn = spawn }

  call<T>(msg: unknown, timeoutMs = 0): Promise<T | 'timeout' | 'stopped'> {
    const w = (this.worker ??= this.spawn())
    return new Promise((resolve, reject) => {
      let settled = false
      const cleanup = () => {
        clearTimeout(timer)
        w.onmessage = null
        w.onerror = null
        if (this.cancel === onStop) this.cancel = undefined
      }
      const finish = (value: T | 'timeout' | 'stopped') => {
        if (settled) return
        settled = true
        cleanup()
        resolve(value)
      }
      const onStop = () => finish('stopped')
      this.cancel = onStop

      const timer = timeoutMs ? setTimeout(() => { this.killInternal(false); finish('timeout') }, timeoutMs) : 0
      w.onmessage = ({ data }) => {
        if (data?.progress) return this.onProgress?.(data.progress)
        finish(data)
      }
      w.onerror = (e) => {
        if (settled) return
        settled = true
        cleanup()
        this.killInternal(false)
        reject(new Error(e.message || 'worker crashed'))
      }
      w.postMessage(msg)
    })
  }

  private killInternal(notifyCancel: boolean) {
    this.worker?.terminate()
    this.worker = undefined
    if (notifyCancel) {
      const c = this.cancel
      this.cancel = undefined
      c?.()
    }
  }

  get active() {
    return Boolean(this.cancel)
  }

  kill() {
    this.killInternal(true)
  }

  killIfActive() {
    if (this.active) this.kill()
  }
}

export const timeoutResult = (ms: number): RunResult => ({ status: 'timeout', stdout: '', stderr: `Time limit exceeded (${ms / 1000}s)`, ms })
export const stoppedResult = (): RunResult => ({ status: 'stopped', stdout: '', stderr: '', ms: 0 })
