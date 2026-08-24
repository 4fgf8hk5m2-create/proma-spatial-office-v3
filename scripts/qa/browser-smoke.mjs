#!/usr/bin/env node

import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from './lib.mjs'

const args = parseArgs(process.argv.slice(2))
const url = String(args.url || 'http://127.0.0.1:4173')
const requireBrowser = args['require-browser'] === true
let driver = null
let kind = null

try {
  driver = await import('playwright')
  kind = 'playwright'
} catch {
  try {
    driver = await import('puppeteer')
    kind = 'puppeteer'
  } catch {
    const message = '未安装Playwright/Puppeteer，浏览器冒烟测试已跳过；静态、资产与fallback门禁仍可独立运行。'
    if (requireBrowser) {
      console.error(`[FAIL] browser-smoke: ${message}`)
      process.exitCode = 1
    } else {
      console.log(`[SKIP] browser-smoke: ${message}`)
    }
  }
}

if (driver) {
  try {
    if (kind === 'playwright') await runPlaywright(driver)
    else await runPuppeteer(driver)
    console.log(`[PASS] browser-smoke: ${url}`)
  } catch (error) {
    console.error(`[FAIL] browser-smoke: ${error.message}`)
    process.exitCode = 1
  }
}

async function runPlaywright(playwright) {
  const browser = await playwright.chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    await inspectPage(page)
  } finally {
    await browser.close()
  }
}

async function runPuppeteer(puppeteer) {
  const browser = await puppeteer.default.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 720 })
    await inspectPage(page)
  } finally {
    await browser.close()
  }
}

async function inspectPage(page) {
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.goto(url, { waitUntil: 'networkidle', timeout: 30_000 })
  const result = await page.evaluate(() => {
    const probe = document.createElement('canvas')
    const webgl = Boolean(probe.getContext('webgl2') || probe.getContext('webgl'))
    return {
      title: document.title,
      hasApp: Boolean(document.querySelector('#root, [data-app-shell], .app-shell')),
      hasCanvas: Boolean(document.querySelector('canvas')),
      hasFallbackLink: Boolean(document.querySelector('a[href*="fallback"]')),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      webgl,
    }
  })

  if (!result.title) throw new Error('页面缺少title')
  if (!result.hasApp) throw new Error('未找到应用根节点')
  if (result.overflow) throw new Error('1280×720出现水平溢出')
  if (result.webgl && !result.hasCanvas) throw new Error('WebGL可用但主场景Canvas未挂载')
  if (!result.webgl && !result.hasFallbackLink) throw new Error('WebGL不可用且未发现fallback入口')
  if (errors.length > 0) throw new Error(`浏览器控制台错误：${errors.join(' | ')}`)

  if (args.screenshot && args.screenshot !== true) {
    const screenshotPath = path.resolve(String(args.screenshot))
    await mkdir(path.dirname(screenshotPath), { recursive: true })
    await page.screenshot({ path: screenshotPath, fullPage: true })
  }
}
