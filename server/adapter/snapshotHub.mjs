import { existsSync, watch } from 'node:fs'
import { join } from 'node:path'
import { buildSnapshot, listProfileHomes } from './buildSnapshot.mjs'

const WATCH_FILES = ['state.db', 'state.db-wal', 'state.db-shm', 'profile.yaml', 'SOUL.md']

export function createSnapshotHub({
  hermesHome,
  intervalMs = 1000,
  debounceMs = 80,
  watchImpl = watch,
  build = buildSnapshot,
} = {}) {
  const listeners = new Set()
  let last = null
  let interval = null
  let debounce = null
  const watchers = []

  function current() {
    if (!last) last = build(hermesHome)
    return last
  }

  function emitIfChanged() {
    const next = build(hermesHome)
    if (last?.revision === next.revision) return last
    last = next
    for (const listener of listeners) listener(next)
    return next
  }

  function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  function armWatches() {
    let homes = []
    try {
      homes = listProfileHomes(hermesHome)
    } catch {
      return
    }
    for (const home of homes) {
      for (const name of WATCH_FILES) {
        const path = join(home.dir, name)
        if (!existsSync(path)) continue
        try {
          watchers.push(watchImpl(path, () => {
            clearTimeout(debounce)
            debounce = setTimeout(() => {
              try { emitIfChanged() } catch { /* keep stream alive */ }
            }, debounceMs)
          }))
        } catch {
          // Some sqlite files refuse watchers; interval covers them.
        }
      }
    }
  }

  function start() {
    try { emitIfChanged() } catch { last = last ?? { revision: 'hub-empty', source: 'proma', connected: false, agents: [] } }
    interval = setInterval(() => {
      try { emitIfChanged() } catch { /* keep stream alive */ }
    }, intervalMs)
    interval.unref?.()
    armWatches()
    return api
  }

  function stop() {
    if (interval) clearInterval(interval)
    interval = null
    if (debounce) clearTimeout(debounce)
    for (const watcher of watchers) {
      try { watcher.close() } catch { /* ignore */ }
    }
    watchers.length = 0
    listeners.clear()
  }

  const api = { start, stop, subscribe, current, emitIfChanged }
  return api
}
