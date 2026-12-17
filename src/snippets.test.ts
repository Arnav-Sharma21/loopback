import test from 'node:test'
import assert from 'node:assert/strict'
import { transform } from 'sucrase'
import { SNIPPETS } from './snippets.ts'
import type { Lang } from './run.ts'

const ALL_LANGS: Lang[] = ['cpp', 'c', 'java', 'python', 'js', 'ts', 'go', 'ruby', 'php']

test('every built-in snippet provides valid code for every supported language', () => {
  assert.equal(SNIPPETS.length, 5)
  for (const snip of SNIPPETS) {
    assert.ok(snip.id.trim().length > 0, 'snippet id missing')
    assert.ok(snip.prefix.trim().length > 0, 'snippet prefix missing')
    assert.ok(snip.title.trim().length > 0, 'snippet title missing')
    for (const lang of ALL_LANGS) {
      const body = snip.code[lang]
      assert.equal(typeof body, 'string', `${snip.id} missing ${lang}`)
      assert.ok(body.trim().length > 10, `${snip.id} for ${lang} is empty or too short`)
      assert.ok(!body.trim().startsWith('// modpow('), `${snip.id} for ${lang} fell back to placeholder`)
    }
  }
})

test('js and ts snippets parse cleanly as valid JavaScript/TypeScript', () => {
  for (const snip of SNIPPETS) {
    assert.doesNotThrow(() => new Function(snip.code.js), `JS syntax error in ${snip.id}`)
    const jsOut = transform(snip.code.ts, { transforms: ['typescript'], disableESTransforms: true }).code
    assert.doesNotThrow(() => new Function(jsOut), `TS syntax error in ${snip.id}`)
  }
})
