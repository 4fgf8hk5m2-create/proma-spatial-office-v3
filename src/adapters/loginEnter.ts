export const CAMPUS_READY_EVENT = 'pfloor-campus-ready'
export const LOGIN_ENTER_TIMEOUT_MS = 1200

export function shouldPlayLoginEnter(reduceMotion: boolean) {
  return !reduceMotion
}

export function notifyCampusReady() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(CAMPUS_READY_EVENT))
}
