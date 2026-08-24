import { useState, type FormEvent } from 'react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { submitGate, type GateSession } from '../adapters/gateSession'
import { CAMPUS_READY_EVENT, LOGIN_ENTER_TIMEOUT_MS, shouldPlayLoginEnter } from '../adapters/loginEnter'

export function LoginGate({
  session,
  departing = false,
  onAuthed,
  onDeparted,
}: {
  session: GateSession
  departing?: boolean
  onAuthed: () => void
  onDeparted?: () => void
}) {
  const setup = session.setupRequired
  const [username, setUsername] = useState(session.username || 'CEO')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState(session.error === 'bff_unreachable' ? 'BFF 未连接（127.0.0.1:8787）' : '')
  const [busy, setBusy] = useState(false)

  useGSAP(() => {
    if (!departing) return
    const finish = () => { onDeparted?.() }
    if (!shouldPlayLoginEnter(window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      finish()
      return
    }

    let played = false
    const play = () => {
      if (played) return
      played = true
      const timeline = gsap.timeline({ onComplete: finish })
      timeline.to('.login-card-motion', { autoAlpha: 0, scale: 0.94, duration: 0.55, ease: 'power3.out' }, 0)
      timeline.to('.login-veil', { autoAlpha: 0, duration: 0.55, ease: 'power3.out' }, 0)
      timeline.to('.login-panorama', { filter: 'blur(0px) saturate(1)', scale: 1, autoAlpha: 0, duration: 0.55, ease: 'power3.out' }, 0)
      timeline.to('.login-gate', { autoAlpha: 0, duration: 0.2, ease: 'power2.out' }, 0.45)
    }

    const timer = window.setTimeout(play, LOGIN_ENTER_TIMEOUT_MS)
    window.addEventListener(CAMPUS_READY_EVENT, play)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener(CAMPUS_READY_EVENT, play)
    }
  }, { dependencies: [departing] })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (setup && password !== confirm) {
      setError('两次口令不一致')
      return
    }
    if (password.length < 8) {
      setError('口令至少 8 位')
      return
    }
    setBusy(true)
    setError('')
    const result = await submitGate(setup ? 'setup' : 'login', username, password)
    setBusy(false)
    if (!result.ok) {
      setError(result.error === 'bad_credentials' ? '用户名或口令不对' : (result.error ?? '未进入'))
      return
    }
    onAuthed()
  }

  return (
    <div className={`login-gate ${departing ? 'is-leaving' : ''}`}>
      <div className="login-panorama" aria-hidden="true" />
      <div className="login-veil" />
      <section className="login-card">
        <div className="login-card-motion">
          <div className="login-brand">
            <img src="/login/mark-slab.svg" alt="" width={40} height={36} />
            <div>
              <b>P Floor</b>
              <small>{setup ? '第一次进入 · 设置口令' : '本机办公室'}</small>
            </div>
          </div>
          <form onSubmit={(event) => { void submit(event) }}>
            <input
              name="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              aria-label="用户名"
            />
            <input
              name="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={setup ? '设置口令（至少 8 位）' : '口令'}
              autoComplete={setup ? 'new-password' : 'current-password'}
              aria-label="口令"
            />
            {setup && (
              <input
                name="confirm"
                type="password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder="再输一次口令"
                autoComplete="new-password"
                aria-label="确认口令"
              />
            )}
            <button type="submit" disabled={busy || departing}>{setup ? '设置并进入' : '进入'}</button>
            {error && <p className="login-error">{error}</p>}
          </form>
        </div>
      </section>
    </div>
  )
}
