import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { LOOP_ORBIT, LOGO_INK, PIXEL_ROW_COLORS, renderFaviconSvg } from './logo.ts'

const root = resolve(import.meta.dirname, '..')

test('public/icon.svg is generated from LOOP_ORBIT with shapes only and no scripts or external refs', () => {
  const svg = readFileSync(resolve(root, 'public/icon.svg'), 'utf8')
  assert.equal(svg, renderFaviconSvg())
  assert.ok(!/<script\b/i.test(svg), 'SVG must not contain scripts')
  assert.ok(!/<style\b/i.test(svg), 'SVG must only contain shapes')
  assert.ok(!/\son[a-z]+\s*=/i.test(svg), 'SVG must not contain inline event handlers')
  const withoutXmlns = svg.replace('xmlns="http://www.w3.org/2000/svg"', '')
  assert.ok(!/https?:|xlink:href|\bhref=/i.test(withoutXmlns), 'SVG must not contain external references')
  const tags = [...svg.matchAll(/<\/?([a-z0-9:-]+)/gi)].map((m) => m[1].toLowerCase())
  assert.ok(tags.every((t) => t === 'svg' || t === 'rect'), 'SVG must contain only svg/rect shapes')

  // Every LOOP_ORBIT coordinate appears in the generated SVG plus the single background tile.
  const rects = [...svg.matchAll(/<rect\b[^>]*>/g)]
  assert.equal(rects.length, LOOP_ORBIT.length + 1)
  assert.ok(svg.includes(`fill="${LOGO_INK}"`))
  for (const color of PIXEL_ROW_COLORS) {
    assert.ok(svg.includes(`fill="${color}"`), `missing row color ${color}`)
  }
})

test('public/apple-touch-icon.png is a valid 180x180 PNG and linked from index.html', () => {
  const png = readFileSync(resolve(root, 'public/apple-touch-icon.png'))
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'invalid PNG header')
  assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR')
  assert.equal(png.readUInt32BE(16), 180)
  assert.equal(png.readUInt32BE(20), 180)

  const html = readFileSync(resolve(root, 'index.html'), 'utf8')
  assert.match(html, /<link\s+rel="icon"\s+href="icon\.svg"/)
  assert.match(html, /<link\s+rel="apple-touch-icon"\s+href="apple-touch-icon\.png"/)
})

test('manifest colors match index.html and service worker cache is bumped to loopback-v4', () => {
  const manifest = JSON.parse(readFileSync(resolve(root, 'public/manifest.webmanifest'), 'utf8'))
  assert.equal(manifest.background_color, LOGO_INK)
  assert.equal(manifest.theme_color, LOGO_INK)

  const sw = readFileSync(resolve(root, 'public/sw.js'), 'utf8')
  assert.match(sw, /const CACHE = "loopback-v4"/)
})
