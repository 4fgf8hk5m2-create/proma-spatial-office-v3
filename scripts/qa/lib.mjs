import { createHash } from 'node:crypto'
import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'

export function parseArgs(argv) {
  const values = { _: [] }

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (!token.startsWith('--')) {
      values._.push(token)
      continue
    }

    const equalsAt = token.indexOf('=')
    if (equalsAt !== -1) {
      values[token.slice(2, equalsAt)] = token.slice(equalsAt + 1)
      continue
    }

    const key = token.slice(2)
    const next = argv[index + 1]
    if (next && !next.startsWith('--')) {
      values[key] = next
      index += 1
    } else {
      values[key] = true
    }
  }

  return values
}

export async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, 'utf8'))
}

export async function walkFiles(root, options = {}) {
  const absoluteRoot = path.resolve(root)
  const ignoredDirectoryNames = new Set(options.ignoredDirectoryNames ?? [])
  const files = []

  async function visit(directory) {
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT' && options.allowMissing) return
      throw error
    }

    entries.sort((left, right) => left.name.localeCompare(right.name, 'en'))
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const absolutePath = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        if (!ignoredDirectoryNames.has(entry.name)) await visit(absolutePath)
      } else if (entry.isFile()) {
        files.push(absolutePath)
      }
    }
  }

  await visit(absoluteRoot)
  return files
}

export async function sha256File(filePath) {
  const contents = await readFile(filePath)
  return createHash('sha256').update(contents).digest('hex')
}

export async function fileRecord(filePath, root) {
  const metadata = await stat(filePath)
  return {
    path: toPosixPath(path.relative(root, filePath)),
    bytes: metadata.size,
    sha256: await sha256File(filePath),
  }
}

export function isInside(parentPath, candidatePath) {
  const relative = path.relative(path.resolve(parentPath), path.resolve(candidatePath))
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

export function toPosixPath(filePath) {
  return filePath.split(path.sep).join('/')
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KiB', 'MiB', 'GiB']
  let value = bytes
  let unitIndex = -1
  do {
    value /= 1024
    unitIndex += 1
  } while (value >= 1024 && unitIndex < units.length - 1)
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[unitIndex]}`
}

export function lineNumberAt(source, characterIndex) {
  return source.slice(0, characterIndex).split('\n').length
}

export function makeReporter(label) {
  const failures = []
  const warnings = []
  const notes = []

  return {
    fail(message) {
      failures.push(message)
    },
    warn(message) {
      warnings.push(message)
    },
    note(message) {
      notes.push(message)
    },
    finish() {
      for (const message of notes) console.log(`[INFO] ${label}: ${message}`)
      for (const message of warnings) console.warn(`[WARN] ${label}: ${message}`)
      for (const message of failures) console.error(`[FAIL] ${label}: ${message}`)
      if (failures.length === 0) console.log(`[PASS] ${label}`)
      return failures.length === 0
    },
  }
}

export function assetLooks3d(relativePath, config) {
  const normalized = toPosixPath(relativePath).toLowerCase()
  const extension = path.extname(normalized)
  if (config.asset3dExtensions.includes(extension)) return true
  if (!config.textureExtensions.includes(extension)) return false
  const segments = normalized.split('/')
  return segments.some((segment) => config.asset3dDirectoryNames.includes(segment))
}

export function splitCommaList(value) {
  if (!value || value === true) return []
  return String(value).split(',').map((item) => item.trim()).filter(Boolean)
}
