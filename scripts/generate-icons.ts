import { existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { renderFaviconSvg } from '../src/logo.ts'

const root = resolve(import.meta.dirname, '..')
const iconPath = resolve(root, 'public/icon.svg')
const appleIconPath = resolve(root, 'public/apple-touch-icon.png')

const svg = renderFaviconSvg()
writeFileSync(iconPath, svg, 'utf8')
console.log(`Wrote ${iconPath}`)

// iOS masks corners automatically and expects an opaque square PNG for apple-touch-icon.
const squareSvg = renderFaviconSvg({ square: true })
const executablePath = process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const browser = await chromium.launch({ executablePath })
try {
  const page = await browser.newPage({ viewport: { width: 180, height: 180 }, deviceScaleFactor: 1 })
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#09090a;display:grid;place-items:center"><img src="data:image/svg+xml;base64,${Buffer.from(squareSvg).toString('base64')}" width="180" height="180" style="display:block"/></body></html>`)
  await page.screenshot({ path: appleIconPath, omitBackground: false })
  console.log(`Wrote ${appleIconPath}`)
} finally {
  await browser.close()
}
