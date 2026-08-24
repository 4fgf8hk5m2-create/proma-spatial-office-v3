import { describe, expect, it } from 'vitest'
import { worldmonitorHandoffText, WORLD_MONITOR_HANDOFF_TARGET } from '../src/adapters/worldmonitorHandoff'

describe('worldmonitor handoff', () => {
  it('refuses an empty clue and always targets sitpmv1', () => {
    expect(WORLD_MONITOR_HANDOFF_TARGET).toBe('sitpmv1')
    expect(worldmonitorHandoffText('  ')).toBeNull()
  })

  it('marks the item as an unverified monitor signal', () => {
    expect(worldmonitorHandoffText('成员国补贴审查', 'https://example.eu/a')).toBe(
      [
        '请核验这条 WorldMonitor 监测信号（不是证据）：',
        '成员国补贴审查',
        '链接：https://example.eu/a',
      ].join('\n'),
    )
  })
})
