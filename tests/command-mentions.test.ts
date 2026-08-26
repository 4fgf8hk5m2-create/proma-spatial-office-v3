import { describe, expect, it } from 'vitest'

import {
  applyMention,
  filterMentionCandidates,
  isMentionableId,
  mentionQueryAt,
} from '../src/adapters/commandMentions'

const rows = [
  { id: 'default', name: 'CEO', detail: 'default' },
  { id: 'sitpmv1', name: '态势 PM -V1.0', detail: 'sitpmv1' },
  { id: 'test11', name: 'BOT/Agent运维部', detail: 'test11' },
  { id: 'scoutv1', name: 'world monitor 专职工人 V1.0', detail: 'scoutv1' },
  { id: 'proma', name: 'Proma', detail: '运营总管' },
  { id: 'tang', name: 'Aldric Vane', detail: '参谋助手' },
]

describe('command @ mentions', () => {
  it('opens on @ at the start or after a space', () => {
    expect(mentionQueryAt('@', 1)).toEqual({ start: 0, end: 1, query: '' })
    expect(mentionQueryAt('请 @态', 4)).toEqual({ start: 2, end: 4, query: '态' })
    expect(mentionQueryAt('email@x', 7)).toBeNull()
    expect(mentionQueryAt('@态 继续', 2)).toEqual({ start: 0, end: 2, query: '态' })
    expect(mentionQueryAt('@态 继续', 3)).toBeNull()
  })

  it('lists only seated Bots and filters by name or id', () => {
    expect(isMentionableId('sitpmv1')).toBe(true)
    expect(isMentionableId('test11')).toBe(true)
    expect(isMentionableId('analystv1')).toBe(true)
    expect(isMentionableId('proma')).toBe(false)
    expect(isMentionableId('tang')).toBe(true)
    expect(filterMentionCandidates(rows, '').map((row) => row.id)).toEqual([
      'default',
      'sitpmv1',
      'test11',
      'scoutv1',
      'tang',
    ])
    expect(filterMentionCandidates(rows, '态').map((row) => row.id)).toEqual(['sitpmv1'])
    expect(filterMentionCandidates(rows, 'bot').map((row) => row.id)).toEqual(['test11'])
  })

  it('replaces the @token with the display name and leaves a space', () => {
    const mention = mentionQueryAt('请 @态', 4)
    expect(mention).not.toBeNull()
    const next = applyMention('请 @态', mention!, '态势 PM -V1.0')
    expect(next.text).toBe('请 @态势 PM -V1.0 ')
    expect(next.caret).toBe(next.text.length)
  })
})
