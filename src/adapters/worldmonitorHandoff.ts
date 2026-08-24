export const WORLD_MONITOR_HANDOFF_TARGET = 'sitpmv1'

export function worldmonitorHandoffText(title: string, url = '') {
  const headline = title.trim()
  const link = url.trim()
  if (!headline) return null
  return [
    '请核验这条 WorldMonitor 监测信号（不是证据）：',
    headline,
    link ? `链接：${link}` : '无链接',
  ].join('\n')
}
