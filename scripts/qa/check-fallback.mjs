#!/usr/bin/env node

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeReporter, readJson } from './lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../..')
const fallbackRoot = path.join(projectRoot, 'public/fallback')
const reporter = makeReporter('fallback')

let data
let html = ''
try {
  data = await readJson(path.join(fallbackRoot, 'workspaces.json'))
  html = await readFile(path.join(fallbackRoot, 'index.html'), 'utf8')
} catch (error) {
  reporter.fail(`无法读取只读fallback：${error.message}`)
}

if (data) {
  if (data.schemaVersion !== 1 || data.mode !== 'readonly-fallback' || data.readOnly !== true) {
    reporter.fail('workspaces.json必须声明schemaVersion=1、mode=readonly-fallback、readOnly=true')
  }

  if (!Array.isArray(data.workspaces) || data.workspaces.length !== 10) {
    reporter.fail(`fallback工作区应为10个，实际 ${data.workspaces?.length ?? 0}`)
  } else {
    const workspaceIds = new Set()
    const workstationIds = new Set()
    let workstationCount = 0

    for (const workspace of data.workspaces) {
      if (!workspace.id || workspaceIds.has(workspace.id)) reporter.fail(`fallback工作区ID缺失或重复：${workspace.id}`)
      workspaceIds.add(workspace.id)
      const expectedCount = workspace.id === 'ceo' ? 1 : 6
      if (!Array.isArray(workspace.workstations) || workspace.workstations.length !== expectedCount) {
        reporter.fail(`${workspace.id} 应包含${expectedCount}个可见工位，实际 ${workspace.workstations?.length ?? 0}`)
        continue
      }
      for (const workstation of workspace.workstations) {
        workstationCount += 1
        if (!workstation.id || workstationIds.has(workstation.id)) reporter.fail(`fallback工位ID缺失或重复：${workstation.id}`)
        workstationIds.add(workstation.id)
      }
    }

    if (workstationCount !== 55 || data.totalWorkstations !== 55) {
      reporter.fail(`fallback可见工位必须为55，实际数据 ${workstationCount} / 声明 ${data.totalWorkstations}`)
    }
  }
}

if (html) {
  if (!html.includes('workspaces.json')) reporter.fail('fallback HTML未引用workspaces.json')
  if (!/只读/.test(html)) reporter.fail('fallback HTML未明确标识只读模式')
  if (/backdrop-filter\s*:/i.test(html)) reporter.fail('低配fallback不得使用backdrop-filter')
}

process.exitCode = reporter.finish() ? 0 : 1
