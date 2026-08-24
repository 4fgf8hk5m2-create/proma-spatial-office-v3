import { campusAgentForProfile, commandProfileForCampusAgent } from '../config/workspaceProfiles'

export type MentionQuery = {
  readonly start: number
  readonly end: number
  readonly query: string
}

export type MentionCandidate = {
  readonly id: string
  readonly name: string
  readonly detail?: string
}

/** A live profile or campus twin that already has a Bot seat. */
export function isMentionableId(id: string): boolean {
  return campusAgentForProfile(id) != null || commandProfileForCampusAgent(id) != null
}

/** Last @token touching the caret. Space or start-of-line must precede @. */
export function mentionQueryAt(text: string, caret: number): MentionQuery | null {
  const index = Math.max(0, Math.min(caret, text.length))
  const head = text.slice(0, index)
  const match = /(?:^|[\s])@([^\s@]*)$/.exec(head)
  if (!match) return null
  const start = head.lastIndexOf('@')
  return { start, end: index, query: match[1] ?? '' }
}

export function filterMentionCandidates(
  rows: readonly MentionCandidate[],
  query: string,
): MentionCandidate[] {
  const needle = query.trim().toLocaleLowerCase('zh-CN')
  return rows.filter((row) => {
    if (!isMentionableId(row.id)) return false
    if (!needle) return true
    return `${row.name} ${row.id} ${row.detail ?? ''}`.toLocaleLowerCase('zh-CN').includes(needle)
  })
}

export function applyMention(
  text: string,
  mention: MentionQuery,
  displayName: string,
): { readonly text: string; readonly caret: number } {
  const inserted = `@${displayName} `
  const next = `${text.slice(0, mention.start)}${inserted}${text.slice(mention.end)}`
  return { text: next, caret: mention.start + inserted.length }
}
