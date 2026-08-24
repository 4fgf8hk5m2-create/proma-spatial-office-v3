#!/usr/bin/env node

/**
 * Optional browser gate for the complete campus preview.
 *
 * Chromium covers Chrome-compatible behavior. Playwright WebKit covers the
 * headless engine-level subset that is automatable for Safari; final native
 * Safari interaction/FPS remains a manual macOS gate because Safari has no
 * supported native headless mode.
 */

import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from './lib.mjs'

const args = parseArgs(process.argv.slice(2))
const url = String(args.url ?? 'http://127.0.0.1:4174/?campusPreview=full-campus')
const required = args.required === true
const reportPath = args.report && args.report !== true ? path.resolve(String(args.report)) : null
const requestedEngines = String(args.engines ?? 'chromium,webkit').split(',').map((value) => value.trim()).filter(Boolean)
const report = {
  schemaVersion: 1,
  url,
  nativeSafari: 'manual-required-no-native-headless-mode',
  engines: {},
  ok: true,
}

let playwright
try {
  playwright = await import('playwright')
} catch {
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  if (existsSync(chromePath) && requestedEngines.includes('chromium')) {
    try {
      report.engines['chrome-headless-cdp'] = await inspectChromeCdp(chromePath)
      report.engines.webkit = {
        ok: true,
        skipped: true,
        reason: 'Playwright WebKit is not installed; native Safari has no supported headless mode and remains a manual gate.',
      }
      report.ok = true
      report.partial = 'Chrome headless covered load/budget/day-night/zoom/reduced-motion/GLB-failure/WebGL fallback; WebKit requires Playwright or manual Safari.'
      console.log(JSON.stringify(report, null, 2))
      await saveReport()
      process.exitCode = 0
    } catch (error) {
      report.ok = false
      report.engines['chrome-headless-cdp'] = { ok: false, error: error.message }
      console.error(`[FAIL] campus-preview-browser: ${error.message}`)
      await saveReport()
      process.exitCode = 1
    }
  } else {
    const message = 'Playwright is not installed and Google Chrome headless is unavailable.'
    report.ok = !required
    report.skip = message
    console.log(`${required ? '[FAIL]' : '[SKIP]'} campus-preview-browser: ${message}`)
    await saveReport()
    process.exitCode = required ? 1 : 0
  }
}

if (playwright) {
  for (const engineName of requestedEngines) {
    const engine = playwright[engineName]
    if (!engine) {
      report.engines[engineName] = { ok: false, skipped: true, reason: 'unsupported Playwright engine' }
      if (required) report.ok = false
      continue
    }
    try {
      report.engines[engineName] = await inspectEngine(engineName, engine)
    } catch (error) {
      report.engines[engineName] = { ok: false, error: error.message }
      report.ok = false
    }
  }
  if (Object.values(report.engines).some((entry) => entry.ok === false && !entry.skipped)) report.ok = false
  console.log(JSON.stringify(report, null, 2))
  await saveReport()
  process.exitCode = report.ok ? 0 : 1
}

async function inspectEngine(engineName, engine) {
  const browser = await engine.launch({ headless: true })
  try {
    const normal = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const normalPage = await normal.newPage()
    const normalResult = await inspectNormal(normalPage)
    await normal.close()

    const reduced = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    const reducedPage = await reduced.newPage()
    await reducedPage.goto(url, { waitUntil: 'networkidle', timeout: 45_000 })
    await reducedPage.waitForTimeout(1200)
    const reducedResult = await reducedPage.evaluate(() => ({
      quality: document.querySelector('canvas')?.dataset.promaQuality ?? null,
      campusMode: document.querySelector('canvas')?.dataset.promaCampusMode ?? null,
      hasCanvas: Boolean(document.querySelector('canvas')),
      prefersReducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    }))
    if (
      !reducedResult.hasCanvas
      || !reducedResult.prefersReducedMotion
      || reducedResult.quality !== 'low'
      || reducedResult.campusMode !== 'full-campus'
    ) {
      throw new Error(`reduced-motion gate failed: ${JSON.stringify(reducedResult)}`)
    }
    await reduced.close()

    const failedAssets = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await failedAssets.route('**/__proma-staging__/**/*.glb', (route) => route.abort('failed'))
    const failedPage = await failedAssets.newPage()
    await failedPage.goto(url, { waitUntil: 'networkidle', timeout: 45_000 })
    await failedPage.waitForTimeout(1200)
    const assetFailureResult = await failedPage.evaluate(() => ({
      hasCanvas: Boolean(document.querySelector('canvas')),
      hasHud: Boolean(document.querySelector('.hud-shell')),
      campusMode: document.querySelector('canvas')?.dataset.promaCampusMode ?? null,
      fallbacks: window.__PROMA_CAMPUS_PREVIEW__?.fallbacks ?? [],
      fatalText: document.body.textContent?.includes('Application error') ?? false,
    }))
    if (
      !assetFailureResult.hasCanvas
      || !assetFailureResult.hasHud
      || assetFailureResult.campusMode !== 'full-campus'
      || assetFailureResult.fallbacks.length < 1
      || assetFailureResult.fatalText
    ) {
      throw new Error(`GLB failure did not preserve procedural fallback: ${JSON.stringify(assetFailureResult)}`)
    }
    await failedAssets.close()

    const noWebgl = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await noWebgl.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function patched(type, ...rest) {
        if (String(type).startsWith('webgl')) return null
        return original.call(this, type, ...rest)
      }
    })
    const noWebglPage = await noWebgl.newPage()
    await noWebglPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    await noWebglPage.waitForTimeout(800)
    const noWebglResult = await noWebglPage.evaluate(() => ({
      hasFallback: Boolean(document.querySelector('.webgl-fallback')),
      fallbackHref: document.querySelector('.webgl-fallback a')?.getAttribute('href') ?? null,
    }))
    if (!noWebglResult.hasFallback || noWebglResult.fallbackHref !== '/fallback/') {
      throw new Error(`WebGL fallback gate failed: ${JSON.stringify(noWebglResult)}`)
    }
    await noWebgl.close()

    return { ok: true, engine: engineName, normal: normalResult, reducedMotion: reducedResult, assetFailure: assetFailureResult, noWebgl: noWebglResult }
  } finally {
    await browser.close()
  }
}

async function inspectChromeCdp(chromePath) {
  const normal = await withChromeCdp(chromePath, async (cdp) => {
    await prepareViewport(cdp)
    await cdp.send('Page.navigate', { url })
    const before = await waitForValue(cdp, `(() => {
      const canvas = document.querySelector('canvas')
      const stats = window.__PROMA_SCENE_STATS__
      if (
        !canvas
        || !stats
        || canvas.dataset.promaCampusMode !== 'full-campus'
        || stats.calls < 20
        || stats.triangles < 10000
      ) return null
      return {
        stats,
        campusMode: canvas.dataset.promaCampusMode,
        zoom: Number(canvas.dataset.promaZoom),
        className: document.querySelector('.app-shell')?.className || '',
        fallbacks: window.__PROMA_CAMPUS_PREVIEW__?.fallbacks || [],
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        badge: document.querySelector('.campus-preview-badge')?.textContent || '',
        gridPressed: document.querySelector('button[aria-label="切换空间网格"]')?.getAttribute('aria-pressed') || null
      }
    })()`)
    if (before.fallbacks.length > 0) throw new Error(`normal load used fallbacks: ${before.fallbacks.join(', ')}`)
    if (before.stats.calls > 150 || before.stats.triangles > 500_000) {
      throw new Error(`renderer budget exceeded: ${JSON.stringify(before.stats)}`)
    }
    if (before.overflow || !before.badge.includes('完整园区预览')) throw new Error('normal layout/badge gate failed')
    if (before.gridPressed !== 'false' || before.stats.lines !== 0) {
      throw new Error(`visual-alignment grid must default off: ${JSON.stringify({ gridPressed: before.gridPressed, lines: before.stats.lines })}`)
    }

    await evaluate(cdp, `document.querySelector('button[aria-label="切换昼夜"]')?.click()`)
    const afterClass = await waitForValue(cdp, `(() => {
      const value = document.querySelector('.app-shell')?.className || ''
      return value && value !== ${JSON.stringify(before.className)} ? value : null
    })()`)
    const rect = await evaluate(cdp, `(() => {
      const rect = document.querySelector('canvas').getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    })()`)
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: rect.x, y: rect.y, deltaX: 0, deltaY: -520 })
    const zoomAfter = await waitForValue(cdp, `(() => {
      const value = Number(document.querySelector('canvas')?.dataset.promaZoom)
      return Number.isFinite(value) && value !== ${before.zoom} ? value : null
    })()`)
    if (zoomAfter < 14 || zoomAfter > 110) throw new Error(`zoom out of bounds: ${zoomAfter}`)
    return { ...before, dayNightClass: afterClass, zoomBefore: before.zoom, zoomAfter }
  })

  const reducedMotion = await withChromeCdp(chromePath, async (cdp) => {
    await prepareViewport(cdp)
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await cdp.send('Page.navigate', { url })
    const result = await waitForValue(cdp, `(() => {
      const canvas = document.querySelector('canvas')
      if (!canvas?.dataset.promaQuality) return null
      return {
        campusMode: canvas.dataset.promaCampusMode,
        quality: canvas.dataset.promaQuality,
        prefersReducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches
      }
    })()`)
    if (result.campusMode !== 'full-campus' || result.quality !== 'low' || !result.prefersReducedMotion) {
      throw new Error(`reduced-motion gate failed: ${JSON.stringify(result)}`)
    }
    return result
  })

  const assetFailure = await withChromeCdp(chromePath, async (cdp) => {
    await prepareViewport(cdp)
    await cdp.send('Network.enable')
    await cdp.send('Network.setBlockedURLs', { urls: ['*__proma-staging__*.glb'] })
    await cdp.send('Page.navigate', { url })
    const result = await waitForValue(cdp, `(() => {
      const fallbacks = window.__PROMA_CAMPUS_PREVIEW__?.fallbacks || []
      if (fallbacks.length < 1) return null
      return {
        campusMode: document.querySelector('canvas')?.dataset.promaCampusMode || null,
        fallbacks,
        hasHud: Boolean(document.querySelector('.hud-shell')),
        fatal: document.body.textContent?.includes('Application error') || false
      }
    })()`)
    if (result.campusMode !== 'full-campus' || !result.hasHud || result.fatal) {
      throw new Error(`asset failure fallback gate failed: ${JSON.stringify(result)}`)
    }
    return result
  })

  const noWebgl = await withChromeCdp(chromePath, async (cdp) => {
    await prepareViewport(cdp)
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      (() => {
        const original = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
          return String(type).startsWith('webgl') ? null : original.call(this, type, ...args)
        }
      })()
    ` })
    await cdp.send('Page.navigate', { url })
    const result = await waitForValue(cdp, `(() => {
      const fallback = document.querySelector('.webgl-fallback')
      if (!fallback) return null
      return { text: fallback.textContent || '', href: fallback.querySelector('a')?.getAttribute('href') || null }
    })()`)
    if (!result.text.includes('无法启动完整3D园区') || result.href !== '/fallback/') {
      throw new Error(`WebGL fallback gate failed: ${JSON.stringify(result)}`)
    }
    return result
  })

  return {
    ok: true,
    coverage: ['full-campus-load', 'renderer-budget', 'day-night-click', 'wheel-zoom', 'reduced-motion', 'GLB-request-abort', 'webgl-fallback'],
    fpsPolicy: 'not-enforced: headless SwiftShader FPS is not representative of Chrome/Safari hardware performance',
    normal,
    reducedMotion,
    assetFailure,
    noWebgl,
    notCovered: ['WebKit/native-Safari'],
  }
}

async function withChromeCdp(chromePath, callback) {
  const profile = await mkdtemp(path.join(tmpdir(), 'proma-campus-chrome-'))
  const child = spawn(chromePath, [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-background-timer-throttling',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    'about:blank',
  ], { stdio: 'ignore' })
  let socket
  try {
    const [port] = (await waitForTextFile(path.join(profile, 'DevToolsActivePort'))).trim().split('\n')
    const target = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' }).then((response) => response.json())
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', reject, { once: true })
    })
    const cdp = createCdpClient(socket)
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    return await callback(cdp)
  } finally {
    try { socket?.close() } catch {}
    child.kill('SIGTERM')
    await rm(profile, { recursive: true, force: true })
  }
}

function createCdpClient(socket) {
  let nextId = 1
  const pending = new Map()
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data))
    if (!message.id) return
    const entry = pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`))
    else entry.resolve(message.result)
  })
  return {
    send(method, params = {}) {
      const id = nextId++
      return new Promise((resolve, reject) => {
        pending.set(id, { method, resolve, reject })
        socket.send(JSON.stringify({ id, method, params }))
      })
    },
  }
}

async function prepareViewport(cdp) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  })
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text ?? 'Runtime evaluation failed')
  return result.result?.value
}

async function waitForValue(cdp, expression, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await evaluate(cdp, expression)
    if (value !== null && value !== undefined && value !== false) return value
    await delay(250)
  }
  throw new Error(`Timed out waiting for browser condition: ${expression.slice(0, 100)}`)
}

async function waitForTextFile(filePath, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try { return await readFile(filePath, 'utf8') } catch {}
    await delay(50)
  }
  throw new Error(`Timed out waiting for ${filePath}`)
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function inspectNormal(page) {
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto(url, { waitUntil: 'networkidle', timeout: 45_000 })
  await page.waitForSelector('canvas', { timeout: 30_000 })
  await page.waitForTimeout(1500)
  const before = await page.evaluate(() => ({
    className: document.querySelector('.app-shell')?.className ?? '',
    stats: window.__PROMA_SCENE_STATS__ ?? null,
    campusMode: document.querySelector('canvas')?.dataset.promaCampusMode ?? null,
    fallbacks: window.__PROMA_CAMPUS_PREVIEW__?.fallbacks ?? [],
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    gridPressed: document.querySelector('button[aria-label="切换空间网格"]')?.getAttribute('aria-pressed') ?? null,
  }))
  if (!before.stats) throw new Error('renderer stats were not published')
  if (before.campusMode !== 'full-campus') throw new Error(`expected full-campus mode, found ${before.campusMode}`)
  if (before.fallbacks.length > 0) throw new Error(`normal full-campus load used fallbacks: ${before.fallbacks.join(', ')}`)
  if (before.stats.calls > 150) throw new Error(`renderer draw calls exceed 150: ${before.stats.calls}`)
  if (before.stats.triangles > 500_000) throw new Error(`renderer triangles exceed 500000: ${before.stats.triangles}`)
  if (before.overflow) throw new Error('1440x900 has horizontal overflow')
  if (before.gridPressed !== 'false' || before.stats.lines !== 0) {
    throw new Error(`visual-alignment grid must default off: ${JSON.stringify({ gridPressed: before.gridPressed, lines: before.stats.lines })}`)
  }

  await page.getByRole('button', { name: '切换昼夜' }).click()
  const afterClass = await page.locator('.app-shell').getAttribute('class')
  if (before.className === afterClass) throw new Error('day/night control did not change the scene state')

  const canvas = page.locator('canvas')
  const zoomBefore = Number(await canvas.getAttribute('data-proma-zoom'))
  await canvas.hover()
  await page.mouse.wheel(0, -520)
  await page.waitForTimeout(650)
  const zoomAfter = Number(await canvas.getAttribute('data-proma-zoom'))
  if (!Number.isFinite(zoomAfter) || zoomAfter < 14 || zoomAfter > 110 || zoomAfter === zoomBefore) {
    throw new Error(`wheel zoom gate failed: ${zoomBefore} -> ${zoomAfter}`)
  }
  if (errors.length > 0) throw new Error(`console/page errors: ${errors.join(' | ')}`)
  return { stats: before.stats, dayNightClass: afterClass, zoomBefore, zoomAfter }
}

async function saveReport() {
  if (!reportPath) return
  await mkdir(path.dirname(reportPath), { recursive: true })
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
}
