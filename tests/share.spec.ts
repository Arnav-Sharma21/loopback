import { test, expect } from '@playwright/test'
import { deflateRawSync } from 'node:zlib'

const saved = { lang: 'js', code: 'print("saved")', tests: [{ input: 'saved input', expected: 'saved output' }] }
const shared = { lang: 'python', code: 'print("shared")', tests: [{ input: 'shared input', expected: 'shared output' }] }

test.beforeEach(async ({ page }) => {
  await page.addInitScript((state) => {
    localStorage.setItem('loopback:lang', JSON.stringify(state.lang))
    localStorage.setItem(`loopback:code:${state.lang}`, JSON.stringify(state.code))
    localStorage.setItem('loopback:tests', JSON.stringify(state.tests))
  }, saved)
})

const invalidShares: [string, { lang: string; [key: string]: unknown }][] = [
  ['missing tests', { lang: 'js', code: 'print("invalid")' }],
  ['tests as a string', { ...shared, tests: 'invalid' }],
  ['numeric input', { ...shared, tests: [{ input: 42, expected: '' }] }],
  ['missing code', { lang: 'js', tests: [] }],
  ['unsupported language', { ...shared, lang: 'unknown' }],
  ['constructor language', { ...shared, lang: 'constructor' }],
  ['prototype language', { ...shared, lang: '__proto__' }],
  ['inherited method language', { ...shared, lang: 'toString' }],
]

for (const [name, payload] of invalidShares) {
  test(`share link with ${name} preserves saved state`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const hash = deflateRawSync(JSON.stringify(payload)).toString('base64url')
    await page.goto('/#' + hash)

    await expect(page.locator('#lang')).toHaveValue(saved.lang)
    await expect(page.locator('.cm-content')).toHaveText(saved.code)
    await expect(page.locator('#test-list > li')).toHaveCount(saved.tests.length)
    await expect(page.locator('.input')).toHaveValue(saved.tests[0].input)
    await expect(page.locator('.expected')).toHaveValue(saved.tests[0].expected)
    const stored = await page.evaluate(() => ({ ...localStorage }))
    expect(stored['loopback:lang']).toBe(JSON.stringify(saved.lang))
    expect(stored['loopback:code:js']).toBe(JSON.stringify(saved.code))
    expect(stored['loopback:tests']).toBe(JSON.stringify(saved.tests))
    expect(stored[`loopback:code:${payload.lang}`]).toBe(
      payload.lang === saved.lang ? JSON.stringify(saved.code) : undefined,
    )
    expect(errors).toEqual([])
  })
}

test('valid share link replaces saved state', async ({ page }) => {
  const hash = deflateRawSync(JSON.stringify(shared)).toString('base64url')
  await page.goto('/#' + hash)

  await expect(page.locator('#lang')).toHaveValue(shared.lang)
  await expect(page.locator('.cm-content')).toHaveText(shared.code)
  await expect(page.locator('#test-list > li')).toHaveCount(shared.tests.length)
  await expect(page.locator('.input')).toHaveValue(shared.tests[0].input)
  await expect(page.locator('.expected')).toHaveValue(shared.tests[0].expected)
  const stored = await page.evaluate(() => ({ ...localStorage }))
  expect(stored['loopback:lang']).toBe(JSON.stringify(shared.lang))
  expect(stored['loopback:code:python']).toBe(JSON.stringify(shared.code))
  expect(stored['loopback:tests']).toBe(JSON.stringify(shared.tests))
  // Opening the link is not an edit: the address bar keeps it.
  expect(await page.evaluate(() => location.hash)).toBe('#' + hash)
})
