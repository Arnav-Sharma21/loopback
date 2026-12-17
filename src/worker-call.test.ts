import test from 'node:test'
import assert from 'node:assert/strict'
import { KillableWorker } from './runners/worker-call.ts'

test('KillableWorker.kill resolves an in-flight call as stopped and lets subsequent calls run cleanly', async () => {
  let active: FakeWorker | undefined
  let spawned = 0

  class FakeWorker {
    terminated = false
    onmessage: ((e: { data: unknown }) => void) | null = null
    onerror: ((e: { message?: string }) => void) | null = null
    constructor() {
      spawned++
      active = this
    }
    postMessage(msg: unknown) {
      if ((msg as { reply?: string }).reply) {
        setTimeout(() => {
          if (!this.terminated) this.onmessage?.({ data: (msg as { reply: string }).reply })
        }, 5)
      }
    }
    terminate() {
      this.terminated = true
    }
  }

  const kw = new KillableWorker(() => new FakeWorker() as unknown as Worker)
  assert.equal(kw.active, false)

  const pending = kw.call<string>({ hang: true }, 5000)
  assert.equal(kw.active, true)
  assert.equal(active?.terminated, false)

  kw.killIfActive()
  assert.equal(kw.active, false)
  assert.equal(active?.terminated, true)
  assert.equal(await pending, 'stopped')

  const next = await kw.call<string>({ reply: 'fresh' }, 1000)
  assert.equal(next, 'fresh')
  assert.equal(kw.active, false)
  assert.equal(spawned, 2)

  // Idle worker stays warm when killIfActive() is called (e.g. compiler worker during execution).
  kw.killIfActive()
  assert.equal(active?.terminated, false)
})
