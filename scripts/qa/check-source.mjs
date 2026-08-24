#!/usr/bin/env node

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { lineNumberAt, makeReporter, parseArgs, readJson, toPosixPath, walkFiles } from './lib.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '../..')
const args = parseArgs(process.argv.slice(2))
const sourceRoot = path.resolve(projectRoot, String(args.source || 'src'))
const config = await readJson(path.join(scriptDirectory, 'qa.config.json'))
const reporter = makeReporter('source-contract')

const sourceExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css'])
const sourceFiles = (await walkFiles(sourceRoot, {
  ignoredDirectoryNames: ['node_modules', 'dist', 'coverage'],
  allowMissing: true,
})).filter((filePath) => sourceExtensions.has(path.extname(filePath).toLowerCase()))

if (sourceFiles.length === 0) {
  reporter.fail(`未在 ${toPosixPath(path.relative(projectRoot, sourceRoot))} 找到可检查源码`)
}

const records = await Promise.all(sourceFiles.map(async (filePath) => ({
  filePath,
  relativePath: toPosixPath(path.relative(projectRoot, filePath)),
  source: await readFile(filePath, 'utf8'),
})))
const scriptRecords = records.filter(({ filePath }) => path.extname(filePath).toLowerCase() !== '.css')
const cssRecords = records.filter(({ filePath }) => path.extname(filePath).toLowerCase() === '.css')
const allScriptSource = scriptRecords.map(({ source }) => source).join('\n')

checkRequiredDataTypes()
checkCampusValidationContract()
checkGlbReferences()
checkBackdropFilterScope()
checkGsapProperties()

process.exitCode = reporter.finish() ? 0 : 1

function checkRequiredDataTypes() {
  for (const typeName of config.requiredDataTypes) {
    const declaration = new RegExp(`\\bexport\\s+(?:type|interface)\\s+${escapeRegex(typeName)}\\b`)
    if (!declaration.test(allScriptSource)) {
      reporter.fail(`缺少导出的 ${typeName} 类型`)
    }
  }
}

function checkCampusValidationContract() {
  const exportedValidator = /\bexport\s+(?:function\s+|const\s+)(?:assert|validate)(?:Campus|Workspace|Workstation|Layout|Office|Scene)[A-Za-z0-9_$]*/i
  if (!exportedValidator.test(allScriptSource)) {
    reporter.fail('缺少导出的 assert*/validate* 园区配置校验接口')
  }

  const workspaceIdsCount = countConstStringArrayItems(allScriptSource, 'WORKSPACE_IDS')
  const workstationSlotsCount = countConstStringArrayItems(allScriptSource, 'WORKSTATION_SLOTS')
  const invariantPatterns = [
    {
      label: '10个工作区',
      passed: /(?:WORKSPACE(?:S)?_(?:COUNT|TOTAL)|EXPECTED_WORKSPACE(?:S)?|[A-Za-z_$]*workspaces?[A-Za-z0-9_$]*\.length)[^\n;]{0,100}(?:10\b|===?\s*10|!==?\s*10)/i.test(allScriptSource)
        || (workspaceIdsCount === 10 && /\b[A-Za-z_$][\w$]*\.length\s*!==?\s*WORKSPACE_IDS\.length/i.test(allScriptSource)),
    },
    {
      label: 'CEO 1席且其余每区6席',
      passed: /workspace\.id\s*===?\s*["']ceo["']\s*\?\s*1\s*:\s*6/i.test(allScriptSource)
        || /expectedCount\s*=\s*workspace\.id\s*===?\s*["']ceo["']\s*\?\s*1\s*:\s*6/i.test(allScriptSource)
        || (workstationSlotsCount === 6 && /VISIBLE_WORKSTATION_COUNT\s*=\s*55\b/i.test(allScriptSource)),
    },
    {
      label: '总计55个可见工位',
      passed: /(?:VISIBLE|TOTAL|EXPECTED)_(?:WORKSTATIONS?|STATIONS?)(?:_COUNT|_TOTAL)?\s*=\s*55\b/i.test(allScriptSource)
        || /[A-Za-z_$]*workstations?[A-Za-z0-9_$]*\.length[^\n;]{0,100}(?:55\b|===?\s*55|!==?\s*55)/i.test(allScriptSource),
    },
  ]

  for (const invariant of invariantPatterns) {
    if (!invariant.passed) {
      reporter.fail(`校验接口未显式声明“${invariant.label}”不变量`)
    }
  }
}

function checkGlbReferences() {
  const glbReferences = []
  const stringPattern = /(["'`])([^\n]*?\.glb(?:\?[^\n"'`]*)?)\1/gi

  for (const record of scriptRecords) {
    for (const match of record.source.matchAll(stringPattern)) {
      glbReferences.push({
        file: record.relativePath,
        line: lineNumberAt(record.source, match.index),
        value: match[2],
      })
    }
  }

  const generatedPerSeat = glbReferences.filter(({ value }) => {
    return value.includes('${') && /(?:workstation|station|desk|chair|computer|agent|seat)/i.test(value)
  })
  for (const reference of generatedPerSeat) {
    reporter.fail(`${reference.file}:${reference.line} 按工位动态拼接GLB路径；重复物件必须共享资产并实例化`)
  }

  const uniqueReferences = new Set(glbReferences.map(({ value }) => value.replace(/[?#].*$/, '')))
  if (uniqueReferences.size > 20) {
    reporter.fail(`源码包含 ${uniqueReferences.size} 个不同GLB字面量，疑似按工位复制资产（上限20）`)
  } else {
    reporter.note(`源码GLB字面量 ${uniqueReferences.size} 个；构建阶段还会按SHA-256查重`)
  }
}

function checkBackdropFilterScope() {
  const allowedClasses = config.allowedGlassRootClasses
  const allowedSelector = new RegExp(`\\.(?:${allowedClasses.map(escapeRegex).join('|')})(?![-_a-zA-Z0-9])`)
  const blockPattern = /([^{}]+)\{([^{}]*)\}/g
  const declarationPattern = /(?:^|;)\s*(?:-webkit-)?backdrop-filter\s*:\s*([^;}]+)/gi

  for (const record of cssRecords) {
    for (const block of record.source.matchAll(blockPattern)) {
      const selectorText = block[1].trim()
      if (selectorText.startsWith('@')) continue
      let blockReported = false

      for (const declaration of block[2].matchAll(declarationPattern)) {
        const value = declaration[1].trim()
        if (/^(?:none|initial|unset|revert|revert-layer)\b/i.test(value)) continue

        const selectors = selectorText.split(',').map((selector) => selector.trim()).filter(Boolean)
        const invalidSelectors = selectors.filter((selector) => !allowedSelector.test(selector))
        if (invalidSelectors.length > 0 && !blockReported) {
          const line = lineNumberAt(record.source, block.index)
          reporter.fail(`${record.relativePath}:${line} backdrop-filter 仅允许根玻璃类 ${allowedClasses.map((name) => `.${name}`).join(', ')}；违规选择器：${invalidSelectors.join(', ')}`)
          blockReported = true
        }
      }
    }
  }
}

function checkGsapProperties() {
  const forbidden = new Set(config.forbiddenGsapProperties.map((property) => property.toLowerCase()))

  for (const record of scriptRecords) {
    const timelineNames = new Set()
    for (const match of record.source.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*gsap\.timeline\s*\(/g)) {
      timelineNames.add(match[1])
    }

    const receivers = ['gsap', ...timelineNames].map(escapeRegex).join('|')
    const callPattern = new RegExp(`\\b(${receivers})\\.(to|from|fromTo|set|quickTo)\\s*\\(`, 'g')
    for (const match of record.source.matchAll(callPattern)) {
      const openParen = match.index + match[0].lastIndexOf('(')
      const callBody = extractBalancedCall(record.source, openParen)
      if (callBody === null) continue

      const callName = match[2]
      const violations = new Set()
      const propertyPattern = /(?:[{,]\s*)(?:["']?)([A-Za-z_$][\w$-]*)(?:["']?)\s*:/g
      for (const propertyMatch of callBody.matchAll(propertyPattern)) {
        const property = propertyMatch[1].toLowerCase()
        if (forbidden.has(property)) violations.add(property)
      }

      if (callName === 'quickTo') {
        const args = splitTopLevelArguments(callBody)
        const property = args[1]?.trim().replace(/^["'`]|["'`]$/g, '').toLowerCase()
        if (property && forbidden.has(property)) violations.add(property)
      }

      if (violations.size > 0) {
        const line = lineNumberAt(record.source, match.index)
        reporter.fail(`${record.relativePath}:${line} GSAP ${callName} 使用布局/滤镜属性：${[...violations].join(', ')}；仅动画transform族与autoAlpha/opacity`)
      }
    }
  }
}

function extractBalancedCall(source, openParen) {
  let depth = 0
  let quote = null
  let escaped = false
  let lineComment = false
  let blockComment = false

  for (let index = openParen; index < source.length; index += 1) {
    const character = source[index]
    const next = source[index + 1]

    if (lineComment) {
      if (character === '\n') lineComment = false
      continue
    }
    if (blockComment) {
      if (character === '*' && next === '/') {
        blockComment = false
        index += 1
      }
      continue
    }
    if (quote) {
      if (escaped) {
        escaped = false
      } else if (character === '\\') {
        escaped = true
      } else if (character === quote) {
        quote = null
      }
      continue
    }
    if (character === '/' && next === '/') {
      lineComment = true
      index += 1
      continue
    }
    if (character === '/' && next === '*') {
      blockComment = true
      index += 1
      continue
    }
    if (character === '"' || character === "'" || character === '`') {
      quote = character
      continue
    }
    if (character === '(') depth += 1
    if (character === ')') {
      depth -= 1
      if (depth === 0) return source.slice(openParen + 1, index)
    }
  }
  return null
}

function splitTopLevelArguments(source) {
  const args = []
  let start = 0
  let roundDepth = 0
  let squareDepth = 0
  let braceDepth = 0
  let quote = null
  let escaped = false

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (quote) {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === quote) quote = null
      continue
    }
    if (character === '"' || character === "'" || character === '`') {
      quote = character
      continue
    }
    if (character === '(') roundDepth += 1
    else if (character === ')') roundDepth -= 1
    else if (character === '[') squareDepth += 1
    else if (character === ']') squareDepth -= 1
    else if (character === '{') braceDepth += 1
    else if (character === '}') braceDepth -= 1
    else if (character === ',' && roundDepth === 0 && squareDepth === 0 && braceDepth === 0) {
      args.push(source.slice(start, index))
      start = index + 1
    }
  }
  args.push(source.slice(start))
  return args
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function countConstStringArrayItems(source, identifier) {
  const declaration = new RegExp(`\\b(?:export\\s+)?const\\s+${escapeRegex(identifier)}\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*as\\s+const`)
  const match = source.match(declaration)
  if (!match) return null
  return [...match[1].matchAll(/(["'])(.*?)\1/g)].length
}
