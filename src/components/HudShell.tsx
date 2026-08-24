import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { createPortal } from 'react-dom'
import {
  Activity,
  AlertTriangle,
  Archive,
  BarChart3,
  Bot,
  ChevronDown,
  CircleUserRound,
  Command,
  FileClock,
  Gauge,
  Grid2X2,
  HardDriveDownload,
  ListRestart,
  LogOut,
  Moon,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Send,
  ServerCog,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  TerminalSquare,
  Users,
  X,
} from 'lucide-react'
import { sendAdapterCommand } from '../adapters/sendCommand'
import { logoutGate } from '../adapters/gateSession'
import { WORLD_MONITOR_HANDOFF_TARGET, worldmonitorHandoffText } from '../adapters/worldmonitorHandoff'
import { MENU_CLOSE_SECONDS, MENU_OPEN_SCALE, MENU_OPEN_SECONDS, shouldPlayMenuMotion } from '../adapters/menuMotion'
import { applyMention, filterMentionCandidates, mentionQueryAt, type MentionCandidate } from '../adapters/commandMentions'
import { useGrowMenu } from '../hooks/useGrowMenu'
import { AGENT_ASSIGNMENTS, AVERY_LIFECYCLE_EVENT_DURATION_SECONDS, comparePersonnelIds, isPersonnelRowSelected, liveFocusProfileId, resolveLiveCommandTarget, WORKSPACES, WORKSTATIONS, workspaceIdForProfile } from '../config'
import { countPersonnel, personnelRowsFromSnapshot, type PersonnelRow } from '../adapters/personnelRows'
import { useAdapterSnapshot } from '../hooks/useAdapterSnapshot'
import { useCommandTranscript } from '../hooks/useCommandTranscript'
import type { FocusId, WorkspaceId } from '../domain'
import { useSceneStore, type ModalContext, type ModalType } from '../state/sceneStore'
import { HudNavOrb } from './HudNavOrb'
import { LiquidGlass } from './LiquidGlass'

gsap.registerPlugin(useGSAP)

type OpenModal = Exclude<ModalType, null>

type NavItem = {
  readonly id: WorkspaceId
  readonly label: string
}

const CORE_NAV_IDS = ['ceo', 'situation', 'portrait', 'institution', 'kreport'] as const
const RESEARCH_NAV_IDS = ['situation', 'portrait', 'institution', 'kreport'] as const
const RUNTIME_NAV_IDS = ['dispatch', 'qa', 'operations'] as const
const EXTENSION_NAV_IDS = ['extension-a', 'extension-b'] as const

const ACTIVITY_FEED = [
  ['09:43:12', 'Riley Shaw 回传欧委会政策原文 2 条'],
  ['09:42:51', 'Quinn Stone 标记一条二手报道不可作证据'],
  ['09:42:08', 'Ethan Brooks 提交单一标题与证据化大纲'],
  ['09:41:46', 'Proma 请求 CEO 裁决报告范围'],
  ['09:40:22', 'K报 → 质检：证据清单 EV-001—EV-028'],
  ['09:39:07', '机构调研发现资金记录存在年份冲突'],
] as const

const OPERATIONS_MODULES = [
  { title: '系统健康', state: '核心服务正常', metric: '12 / 12', icon: Gauge, tone: 'ok' },
  { title: '运行日志', state: '近 15 分钟无高危日志', metric: '1,284', icon: FileClock, tone: 'ok' },
  { title: '故障响应', state: '无开放事故', metric: '0', icon: AlertTriangle, tone: 'ok' },
  { title: '发布配置', state: '模拟版本等待适配器', metric: 'v0.3', icon: SlidersHorizontal, tone: 'waiting' },
  { title: '安全审计', state: '权限快照为模拟数据', metric: '6 项', icon: ShieldCheck, tone: 'waiting' },
  { title: '备份归档', state: '最近模拟恢复点', metric: '09:30', icon: Archive, tone: 'ok' },
] as const

function navItems(ids: readonly WorkspaceId[]): readonly NavItem[] {
  return ids.map((id) => {
    const workspace = WORKSPACES.find((item) => item.id === id)
    if (!workspace) throw new Error(`Missing workspace navigation config: ${id}`)
    return { id, label: workspace.shortLabel }
  })
}

const CORE_NAV = navItems(CORE_NAV_IDS)
const RESEARCH_NAV = navItems(RESEARCH_NAV_IDS)
const RUNTIME_NAV = navItems(RUNTIME_NAV_IDS)
const EXTENSION_NAV = navItems(EXTENSION_NAV_IDS)
const ALL_WORKSPACE_NAV = navItems(WORKSPACES.map((workspace) => workspace.id))

function workspaceLabel(workspaceId: WorkspaceId): string {
  return WORKSPACES.find((workspace) => workspace.id === workspaceId)?.label ?? workspaceId
}

function agentState(agent: (typeof AGENT_ASSIGNMENTS)[number], lifecycleRunning = false): '等待' | '移动' | '执行' {
  if (agent.phase.includes('等待')) return '等待'
  if (lifecycleRunning || (agent.pose === 'walk' && agent.id !== 'han')) return '移动'
  return '执行'
}

function DropdownNav({
  label,
  items,
  focus,
  onSelect,
  className = '',
}: {
  label: string
  items: readonly NavItem[]
  focus: FocusId
  onSelect: (workspaceId: WorkspaceId) => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 })
  const wrapperRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const shown = useGrowMenu(open, menuRef)
  const menuId = useId()
  const active = items.some((item) => item.id === focus)

  const focusMenuItem = (index: number) => {
    const buttons = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    if (!buttons?.length) return
    buttons[(index + buttons.length) % buttons.length]?.focus()
  }

  const openAndFocus = (index: number) => {
    setOpen(true)
    window.requestAnimationFrame(() => focusMenuItem(index))
  }

  useLayoutEffect(() => {
    if (!shown || !triggerRef.current) return
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      setMenuPos({ top: rect.bottom + 8, left: rect.left })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [shown])

  useEffect(() => {
    if (!open) return
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (wrapperRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [open])

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      openAndFocus(0)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      openAndFocus(items.length - 1)
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const buttons = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusMenuItem(currentIndex + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusMenuItem(currentIndex - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusMenuItem(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusMenuItem(items.length - 1)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  const chooseItem = (workspaceId: WorkspaceId) => {
    onSelect(workspaceId)
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <div ref={wrapperRef} className={`hud-nav-dropdown ${className}`.trim()}>
      <button
        ref={triggerRef}
        type="button"
        className={`hud-nav-trigger ${active ? 'is-active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={handleTriggerKeyDown}
      >
        {label}<ChevronDown size={13} aria-hidden="true" />
      </button>
      {shown && typeof document !== 'undefined' && createPortal(
        <>
          <div
            className="hud-nav-menu-shield"
            aria-hidden="true"
            onPointerDown={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onPointerUp={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              setOpen(false)
              triggerRef.current?.focus()
            }}
          />
          <div
            ref={menuRef}
            id={menuId}
            className="hud-nav-menu"
            role="menu"
            aria-label={label}
            style={{ top: menuPos.top, left: menuPos.left }}
            onKeyDown={handleMenuKeyDown}
          >
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                className={focus === item.id ? 'is-active' : ''}
                onClick={() => chooseItem(item.id)}
              >
                <span>{item.label}</span>
                <small>{workspaceLabel(item.id)}</small>
              </button>
            ))}
          </div>
        </>,
        document.querySelector('.hud-shell') ?? document.body,
      )}
    </div>
  )
}

function MockNotice({ children = 'Proma Adapter 未连接，本界面只展示模拟状态，不会启动真实任务。' }: { children?: ReactNode }) {
  return <div className="hud-mock-notice" role="note"><ServerCog size={14} aria-hidden="true" /><span>{children}</span></div>
}

export function HudShell() {
  const rootRef = useRef<HTMLDivElement>(null)
  const workspaceNavRef = useRef<HTMLElement>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const commandInputRef = useRef<HTMLInputElement>(null)
  const staffTriggerRef = useRef<HTMLButtonElement>(null)
  const staffMenuRef = useRef<HTMLDivElement>(null)
  const staffMenuId = useId()
  const mentionMenuRef = useRef<HTMLDivElement>(null)
  const inspectorRef = useRef<HTMLDivElement>(null)
  const [staffPos, setStaffPos] = useState({ top: 0, left: 0 })
  const [search, setSearch] = useState('')
  const [command, setCommand] = useState('')
  const [commandOpen, setCommandOpen] = useState(false)
  const commandThreadRef = useRef<HTMLDivElement>(null)
  const [commandThreadShown, setCommandThreadShown] = useState(false)
  const [caret, setCaret] = useState(0)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [mentionSuppressed, setMentionSuppressed] = useState(false)
  const [mentionPos, setMentionPos] = useState({ left: 0, bottom: 88, width: 280 })
  const [toast, setToast] = useState('')
  const snapshot = useAdapterSnapshot()
  const live = snapshot.connected && snapshot.source === 'proma'

  const focus = useSceneStore((state) => state.focus)
  const selectedAgentId = useSceneStore((state) => state.selectedAgentId)
  const selectedWorkstationId = useSceneStore((state) => state.selectedWorkstationId)
  const night = useSceneStore((state) => state.night)
  const showGrid = useSceneStore((state) => state.showGrid)
  const modal = useSceneStore((state) => state.modal)
  const modalContext = useSceneStore((state) => state.modalContext)
  const [modalHold, setModalHold] = useState<{ type: OpenModal; context: ModalContext | null } | null>(null)
  useEffect(() => {
    if (modal) setModalHold({ type: modal, context: modalContext })
  }, [modal, modalContext])
  const leftDrawerOpen = useSceneStore((state) => state.leftDrawerOpen)
  const staffMenuShown = useGrowMenu(leftDrawerOpen, staffMenuRef)
  const rightDrawerOpen = useSceneStore((state) => state.rightDrawerOpen)
  const agentActivityStartedAtMs = useSceneStore((state) => state.agentActivityStartedAtMs)
  const focusWorkspace = useSceneStore((state) => state.focusWorkspace)
  const selectAgent = useSceneStore((state) => state.selectAgent)
  const selectWorkstation = useSceneStore((state) => state.selectWorkstation)
  const toggleNight = useSceneStore((state) => state.toggleNight)
  const toggleGrid = useSceneStore((state) => state.toggleGrid)
  const openModal = useSceneStore((state) => state.openModal)
  const closeModal = useSceneStore((state) => state.closeModal)
  const setLeftDrawerOpen = useSceneStore((state) => state.setLeftDrawerOpen)
  const setRightDrawerOpen = useSceneStore((state) => state.setRightDrawerOpen)
  const resetCamera = useSceneStore((state) => state.resetCamera)
  const triggerAgentActivity = useSceneStore((state) => state.triggerAgentActivity)
  const [activityNowMs, setActivityNowMs] = useState(() => Date.now())

  const selectedAgent = AGENT_ASSIGNMENTS.find((agent) => agent.id === selectedAgentId) ?? null
  const selectedWorkstation = WORKSTATIONS.find((station) => station.id === selectedWorkstationId) ?? null
  const complexity = focus === 'overview' ? 'normal' : 'high'

  const isLifecycleRunning = (agentId: string) => {
    const startedAt = agentActivityStartedAtMs[agentId]
    return startedAt !== undefined && activityNowMs - startedAt < AVERY_LIFECYCLE_EVENT_DURATION_SECONDS * 1000
  }

  const visibleAgents = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('zh-CN')
    if (live) {
      const rows = personnelRowsFromSnapshot(snapshot)
      if (!query) return rows
      return rows.filter((row) => (
        `${row.name} ${row.detail} ${row.id}`.toLocaleLowerCase('zh-CN').includes(query)
      ))
    }
    const source = AGENT_ASSIGNMENTS.filter((agent) => {
      if (!query) return true
      return `${agent.name} ${agent.role} ${workspaceLabel(agent.workspaceId)} ${agent.phase}`
        .toLocaleLowerCase('zh-CN')
        .includes(query)
    }).slice().sort((left, right) => comparePersonnelIds(left.id, right.id))
    return source.map((agent): PersonnelRow => ({
      id: agent.id,
      name: agent.name,
      detail: `${workspaceLabel(agent.workspaceId)} · ${agent.role}`,
      state: agentState(agent, isLifecycleRunning(agent.id)) === '执行'
        ? 'running'
        : agentState(agent, isLifecycleRunning(agent.id)) === '等待' ? 'waiting' : 'idle',
      stateLabel: agentState(agent, isLifecycleRunning(agent.id)),
      color: agent.color,
      progress: agent.progress,
    }))
  }, [live, search, snapshot, activityNowMs, agentActivityStartedAtMs])

  const liveCounts = countPersonnel(visibleAgents)
  const runningCount = live ? liveCounts.running : AGENT_ASSIGNMENTS.filter((agent) => agentState(agent, isLifecycleRunning(agent.id)) === '执行').length
  const waitingCount = live ? liveCounts.waiting : AGENT_ASSIGNMENTS.filter((agent) => agentState(agent, isLifecycleRunning(agent.id)) === '等待').length
  const idleCount = live ? visibleAgents.filter((row) => row.state === 'idle').length : WORKSTATIONS.filter((station) => station.occupancy.state === 'idle').length
  const liveFocusId = live ? liveFocusProfileId(selectedAgentId) : null
  const selectedLive = live && liveFocusId
    ? visibleAgents.find((row) => row.id === liveFocusId) ?? null
    : null
  const selectedLiveRecord = live && liveFocusId
    ? snapshot.agents.find((agent) => agent.agentId === liveFocusId) ?? null
    : null
  const inspectorOpen = rightDrawerOpen && Boolean(selectedAgent || selectedLive)
  const inspectorShown = useGrowMenu(inspectorOpen, inspectorRef, 'right')
  const [inspectorHold, setInspectorHold] = useState<{
    live: typeof selectedLive
    record: typeof selectedLiveRecord
    agent: typeof selectedAgent
  } | null>(null)
  useEffect(() => {
    if (selectedLive || selectedAgent) {
      setInspectorHold({ live: selectedLive, record: selectedLiveRecord, agent: selectedAgent })
    }
  }, [selectedAgent, selectedLive, selectedLiveRecord])
  const viewLive = selectedLive ?? (!inspectorOpen ? inspectorHold?.live ?? null : null)
  const viewAgent = selectedAgent ?? (!inspectorOpen ? inspectorHold?.agent ?? null : null)
  const viewRecord = selectedLiveRecord ?? (!inspectorOpen ? inspectorHold?.record ?? null : null)
  const commandTarget = live ? resolveLiveCommandTarget(selectedAgentId) ?? '' : ''
  const canSendCommand = Boolean(live && commandTarget)
  const commandTargetName = selectedLive?.name ?? commandTarget
  const transcript = useCommandTranscript(commandTarget, live && commandOpen && Boolean(commandTarget))
  const mention = mentionSuppressed ? null : mentionQueryAt(command, caret)
  const mentionRows = useMemo(
    () => filterMentionCandidates(visibleAgents, mention?.query ?? ''),
    [mention?.query, visibleAgents],
  )
  const mentionOpen = Boolean(mention && mentionRows.length > 0)
  const mentionShown = useGrowMenu(mentionOpen, mentionMenuRef, 'up')
  const [mentionCache, setMentionCache] = useState<MentionCandidate[]>([])
  useEffect(() => {
    if (mentionOpen) setMentionCache(mentionRows)
  }, [mentionOpen, mentionRows])

  useGSAP(() => {
    const mm = gsap.matchMedia()
    mm.add(
      {
        reduceMotion: '(prefers-reduced-motion: reduce)',
      },
      (context) => {
        const reduceMotion = Boolean(context.conditions?.reduceMotion)
        if (reduceMotion) return

        gsap.from('.hud-topbar', { y: -22, autoAlpha: 0, duration: 0.68, ease: 'power3.out' })
        gsap.from('.hud-command-dock', { y: 24, autoAlpha: 0, duration: 0.68, delay: 0.12, ease: 'power3.out' })
      },
    )
    return () => mm.revert()
  }, { scope: rootRef })

  useEffect(() => {
  const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (mentionOpen) {
        setMentionSuppressed(true)
        return
      }
      if (commandOpen) setCommandOpen(false)
      else if (modal) closeModal()
      else if (rightDrawerOpen || selectedAgentId) selectAgent(null)
      else if (leftDrawerOpen) setLeftDrawerOpen(false)
      else if (focus !== 'overview') resetCamera()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [closeModal, commandOpen, focus, leftDrawerOpen, mentionOpen, modal, resetCamera, rightDrawerOpen, selectAgent, selectedAgentId, setLeftDrawerOpen])

  useEffect(() => {
    setMentionIndex(0)
  }, [mention?.query, mention?.start])

  useEffect(() => {
    if (!mention) setMentionSuppressed(false)
  }, [mention])

  useLayoutEffect(() => {
    if (!mentionShown || !commandInputRef.current) return
    const place = () => {
      const rect = commandInputRef.current?.getBoundingClientRect()
      if (!rect) return
      setMentionPos({
        left: rect.left,
        bottom: window.innerHeight - rect.top + 8,
        width: Math.max(240, rect.width),
      })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [mentionOpen, commandOpen, mentionShown])

  useLayoutEffect(() => {
    if (!staffMenuShown || !staffTriggerRef.current) return
    const place = () => {
      const rect = staffTriggerRef.current?.getBoundingClientRect()
      if (!rect) return
      const width = Math.min(320, window.innerWidth - 32)
      setStaffPos({
        top: rect.bottom + 8,
        left: Math.min(Math.max(16, rect.left), window.innerWidth - width - 16),
      })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [staffMenuShown])

  useEffect(() => {
    if (commandOpen) setCommandThreadShown(true)
  }, [commandOpen])

  useLayoutEffect(() => {
    if (!commandThreadShown || !commandThreadRef.current) return
    const node = commandThreadRef.current
    gsap.killTweensOf(node)
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (commandOpen) {
      if (!shouldPlayMenuMotion(reduceMotion)) {
        gsap.set(node, { height: 'auto', autoAlpha: 1 })
        return
      }
      const height = node.scrollHeight
      gsap.fromTo(node,
        { height: 0, autoAlpha: 0 },
        {
          height,
          autoAlpha: 1,
          duration: MENU_OPEN_SECONDS,
          ease: 'power3.out',
          onComplete: () => { gsap.set(node, { height: 'auto' }) },
        },
      )
      return
    }
    if (!shouldPlayMenuMotion(reduceMotion)) {
      setCommandThreadShown(false)
      return
    }
    gsap.set(node, { height: node.scrollHeight })
    gsap.to(node, {
      height: 0,
      autoAlpha: 0,
      duration: MENU_CLOSE_SECONDS,
      ease: 'power3.in',
      onComplete: () => setCommandThreadShown(false),
    })
  }, [commandOpen, commandThreadShown])

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
  }, [])

  useEffect(() => {
    if (Object.keys(agentActivityStartedAtMs).length === 0) return
    setActivityNowMs(Date.now())
    const timer = window.setInterval(() => setActivityNowMs(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [agentActivityStartedAtMs])

  const showToast = (message: string) => {
    setToast(message)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToast(''), 3200)
  }

  const chooseWorkspace = (workspaceId: WorkspaceId) => {
    focusWorkspace(workspaceId)
  }

  const choosePersonnel = (agentId: string) => {
    selectAgent(agentId)
    if (!live) setLeftDrawerOpen(false)
  }

  const pickMention = (row: MentionCandidate) => {
    if (!mention) return
    const next = applyMention(command, mention, row.name)
    setCommand(next.text)
    setMentionSuppressed(true)
    selectAgent(row.id)
    setCommandOpen(true)
    window.requestAnimationFrame(() => {
      const input = commandInputRef.current
      if (!input) return
      input.focus()
      input.setSelectionRange(next.caret, next.caret)
      setCaret(next.caret)
    })
  }

  const onCommandKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (mentionOpen && mentionRows.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setMentionIndex((index) => (index + 1) % mentionRows.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setMentionIndex((index) => (index - 1 + mentionRows.length) % mentionRows.length)
        return
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        pickMention(mentionRows[mentionIndex] ?? mentionRows[0])
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setMentionSuppressed(true)
        return
      }
    }
    if (event.key === 'Enter' && canSendCommand) submitCommand()
  }

  const submitCommand = () => {
    const value = command.trim()
    if (!value) {
      showToast(live ? '请输入要下达的任务' : '请输入要模拟下达的任务')
      return
    }
    if (!live) {
      showToast(`模拟指令已记录给 ${selectedAgent?.name ?? 'Proma'}；Adapter 未连接，未实际执行`)
      setCommand('')
      return
    }
    const targetId = resolveLiveCommandTarget(selectedAgentId)
    if (!targetId) {
      showToast('这个人没有挂 Bot，不能下达')
      return
    }
    const targetName = selectedLive?.name ?? targetId
    setCommand('')
    setCommandOpen(true)
    void sendAdapterCommand({ targetId, text: value }).then((result) => {
      if (result.accepted) {
        showToast(`已发给 ${targetName} · ${result.auditId ?? targetId}`)
        return
      }
      showToast(`未发送（${result.error ?? 'bff'}）`)
    }).catch(() => {
      showToast('未发送（BFF 不可达）')
    })
  }

  return (
    <div
      ref={rootRef}
      className={`hud-shell ${night ? 'is-night' : 'is-day'}`}
      data-background-complexity={complexity}
    >
      <LiquidGlass as="header" density="navigation" className="hud-topbar" data-background-complexity={complexity}>
        <button type="button" className="hud-brand-mark" onClick={resetCamera} aria-label="返回园区总览">P</button>

        <button
          ref={staffTriggerRef}
          type="button"
          className={`hud-drawer-toggle hud-drawer-toggle--left ${leftDrawerOpen ? 'is-active' : ''}`}
          aria-label={leftDrawerOpen ? '收起人员配置' : '打开人员配置'}
          aria-haspopup="dialog"
          aria-expanded={leftDrawerOpen}
          aria-controls={staffMenuId}
          onClick={() => setLeftDrawerOpen(!leftDrawerOpen)}
        >
          <Users size={16} aria-hidden="true" />
          <span>人员</span>
        </button>

        <nav ref={workspaceNavRef} className="hud-workspace-nav" aria-label="工作区镜头导航">
          <HudNavOrb navRef={workspaceNavRef} focus={focus} />
          <div className="hud-nav-layout hud-nav-layout--wide">
            {CORE_NAV.map((item) => (
              <button
                key={item.id}
                type="button"
                className={focus === item.id ? 'is-active' : ''}
                onClick={() => chooseWorkspace(item.id)}
              >
                {item.label}
              </button>
            ))}
            <DropdownNav label="运行中心" items={RUNTIME_NAV} focus={focus} onSelect={chooseWorkspace} />
            <DropdownNav label="扩展空间" items={EXTENSION_NAV} focus={focus} onSelect={chooseWorkspace} />
          </div>

          <div className="hud-nav-layout hud-nav-layout--medium">
            <button
              type="button"
              className={focus === 'ceo' ? 'is-active' : ''}
              onClick={() => chooseWorkspace('ceo')}
            >
              CEO
            </button>
            <DropdownNav label="研究部门" items={RESEARCH_NAV} focus={focus} onSelect={chooseWorkspace} />
            <DropdownNav label="运行中心" items={RUNTIME_NAV} focus={focus} onSelect={chooseWorkspace} />
            <DropdownNav label="扩展空间" items={EXTENSION_NAV} focus={focus} onSelect={chooseWorkspace} />
          </div>

          <div className="hud-nav-layout hud-nav-layout--read-only">
            <DropdownNav label="工作区" items={ALL_WORKSPACE_NAV} focus={focus} onSelect={chooseWorkspace} />
          </div>
        </nav>

        <div className="hud-top-status">
          <span className={`hud-adapter-status ${live ? 'is-live' : ''}`}><i aria-hidden="true" />{live ? `Hermes · ${snapshot.agents.length} 个 profile` : '模拟数据 · Adapter 未连接'}</span>
          <span className="hud-status-count hud-status-count--running">运行 <b>{runningCount}</b></span>
          <span className="hud-status-count hud-status-count--waiting">待裁决 <b>{waitingCount}</b></span>
          <button type="button" className="hud-top-action" onClick={() => openModal('board')}>
            <BarChart3 size={15} aria-hidden="true" /><span>看板</span>
          </button>
          <button type="button" className="hud-icon-action" onClick={toggleGrid} aria-pressed={showGrid} aria-label="切换空间网格">
            <Grid2X2 size={16} aria-hidden="true" />
          </button>
          <button type="button" className="hud-icon-action" onClick={toggleNight} aria-label="切换昼夜">
            {night ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </button>
          <button type="button" className="hud-icon-action" onClick={resetCamera} aria-label="复位镜头">
            <RotateCcw size={16} aria-hidden="true" />
          </button>
          <span className="hud-admin-pill">
            <CircleUserRound size={16} aria-hidden="true" /><span>CEO</span>
          </span>
          <button
            type="button"
            className="hud-admin-pill"
            onClick={() => { void logoutGate().finally(() => window.location.reload()) }}
          >
            <LogOut size={15} aria-hidden="true" /><span>退出</span>
          </button>
        </div>
      </LiquidGlass>

      {staffMenuShown && typeof document !== 'undefined' && createPortal(
        <>
          <div
            className="hud-nav-menu-shield"
            aria-hidden="true"
            onClick={() => setLeftDrawerOpen(false)}
          />
          <div
            ref={staffMenuRef}
            className="hud-staff-menu"
            style={{ top: staffPos.top, left: staffPos.left }}
          >
            <aside
              id={staffMenuId}
              className="hud-staff-panel is-open"
              data-background-complexity={complexity}
              role="dialog"
              aria-label="人员配置"
            >
              <div className="hud-panel-heading">
                <div><span>人员配置</span><small>{live ? '同源 snapshot' : '模拟实时座席'}</small></div>
                <b>在岗 {visibleAgents.length}</b>
                <button type="button" className="hud-panel-close hud-panel-close--drawer" onClick={() => setLeftDrawerOpen(false)} aria-label="关闭人员配置">
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <label className="hud-search-field">
                <Search size={14} aria-hidden="true" />
                <span className="hud-visually-hidden">搜索人员</span>
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Agent 名称 / 部门" />
              </label>
              <div className="hud-agent-list" role="list" aria-label="活跃人员">
                {visibleAgents.map((agent) => (
                  <button
                    key={agent.id}
                    type="button"
                    role="listitem"
                    className={`hud-agent-row ${isPersonnelRowSelected(agent.id, selectedAgentId) ? 'is-selected' : ''}`}
                    onClick={() => choosePersonnel(agent.id)}
                  >
                    <i className="hud-agent-dot" style={{ background: agent.color, boxShadow: `0 0 10px ${agent.color}` }} aria-hidden="true" />
                    <span>
                      <strong>{agent.name}</strong>
                      <small>{agent.detail}</small>
                      {agent.progress != null && (
                        <span className="hud-agent-progress" aria-label={`进度 ${agent.progress}%`}>
                          <i style={{ width: `${agent.progress}%`, background: agent.color }} />
                        </span>
                      )}
                    </span>
                    <em>
                      {agent.stateLabel}
                      {agent.progress != null && <b>{agent.progress}%</b>}
                    </em>
                  </button>
                ))}
                {visibleAgents.length === 0 && <p className="hud-empty-search">没有匹配的 Agent</p>}
              </div>
              <div className="hud-staff-summary" aria-label="座席汇总">
                <span><i className="is-ok" aria-hidden="true" />运行 {runningCount}</span>
                <span><i className="is-waiting" aria-hidden="true" />等待 {waitingCount}</span>
                <span><i aria-hidden="true" />{live ? '空闲' : '空席'} {idleCount}</span>
              </div>
              <div className="hud-staff-actions">
                <button type="button" className="is-primary" onClick={() => { setLeftDrawerOpen(false); selectAgent(null); selectWorkstation(null); openModal('seat', { source: 'hud' }) }}><Bot size={14} aria-hidden="true" />创建子代理</button>
                <button type="button" onClick={() => { setLeftDrawerOpen(false); selectAgent(null); selectWorkstation(null); openModal('seat', { source: 'hud' }) }}><Plus size={14} aria-hidden="true" />接入执行器</button>
              </div>
            </aside>
          </div>
        </>,
        document.querySelector('.hud-shell') ?? document.body,
      )}

      {inspectorShown && (
      <div ref={inspectorRef} className="hud-inspector-motion">
      <LiquidGlass
        as="aside"
        className="hud-agent-inspector is-open"
        data-background-complexity={complexity}
        aria-label="Agent 详情"
        aria-hidden={!inspectorOpen}
      >
        {viewLive ? (
          <>
            <button type="button" className="hud-panel-close" onClick={() => selectAgent(null)} aria-label="关闭 Agent 详情">
              <X size={16} aria-hidden="true" />
            </button>
            <div className="hud-inspector-head">
              <div className="hud-avatar-chip" style={{ background: viewLive.color }}>{viewLive.name.slice(0, 1)}</div>
              <div>
                <span className="hud-online-label"><i aria-hidden="true" />{viewLive.stateLabel}</span>
                <h2>{viewLive.name}</h2>
                <p>{viewLive.id}</p>
              </div>
            </div>
            <section className="hud-current-task">
              <header><Activity size={14} aria-hidden="true" />当前会话</header>
              <p>{viewLive.detail}</p>
              {viewLive.progress != null && (
                <div className="hud-task-progress" aria-label={`进度 ${viewLive.progress}%`}>
                  <span style={{ width: `${viewLive.progress}%`, background: viewLive.color }} />
                </div>
              )}
              <small>{viewRecord?.updatedAt ? new Date(viewRecord.updatedAt).toLocaleString('zh-CN') : '无最近活动'}</small>
            </section>
            <dl className="hud-agent-meta">
              <div><dt>Profile</dt><dd>{viewLive.id}</dd></div>
              <div><dt>会话</dt><dd>{viewRecord?.taskId ?? '无'}</dd></div>
              <div><dt>状态</dt><dd>{viewLive.stateLabel}</dd></div>
              <div><dt>适配器</dt><dd>已连接</dd></div>
            </dl>
            <div className="hud-inspector-actions">
              <button
                type="button"
                onClick={() => openModal('terminal', {
                  source: 'agent',
                  agentId: viewLive.id,
                })}
              >工作终端</button>
            </div>
          </>
        ) : viewAgent ? (
          <>
            <button type="button" className="hud-panel-close" onClick={() => selectAgent(null)} aria-label="关闭 Agent 详情">
              <X size={16} aria-hidden="true" />
            </button>
            <div className="hud-inspector-head">
              <div className="hud-avatar-chip" style={{ background: viewAgent.color }}>{viewAgent.name[0]}</div>
              <div><span className="hud-online-label"><i aria-hidden="true" />模拟在线</span><h2>{viewAgent.name}</h2><p>{workspaceLabel(viewAgent.workspaceId)} · {viewAgent.role}</p></div>
            </div>
            <section className="hud-current-task">
              <header><Activity size={14} aria-hidden="true" />当前模拟任务</header>
              <p>{viewAgent.task}</p>
              <div className="hud-task-progress" aria-label={`进度 ${viewAgent.progress}%`}><span style={{ width: `${viewAgent.progress}%`, background: viewAgent.color }} /></div>
              <small>{viewAgent.phase} · {viewAgent.progress}%</small>
            </section>
            <dl className="hud-agent-meta">
              <div><dt>推理模型</dt><dd>{viewAgent.model}</dd></div>
              <div><dt>所属工位</dt><dd>{viewAgent.workstationId}</dd></div>
              <div><dt>通信范围</dt><dd>部门 + Proma（模拟）</dd></div>
              <div><dt>适配器</dt><dd className="is-warning">未连接</dd></div>
            </dl>
            <div className="hud-tool-list">
              <span>工具与权限</span>
              <div>{viewAgent.tools.map((tool) => <b key={tool}>{tool}</b>)}</div>
            </div>
            <div className="hud-inspector-actions">
              {viewAgent.id === 'han' && (
                <button
                  type="button"
                  className="is-primary"
                  disabled={isLifecycleRunning(viewAgent.id)}
                  onClick={() => {
                    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                      showToast('动态效果已关闭；Avery Blake 保持坐姿')
                      return
                    }
                    triggerAgentActivity(viewAgent.id)
                    showToast('Avery Blake：已触发一次起身、行走、返回与坐下生命周期')
                  }}
                >{isLifecycleRunning(viewAgent.id) ? '生命周期运行中' : '触发生命周期'}</button>
              )}
              <button type="button" onClick={() => showToast('模拟状态：暂停操作未发送')}>暂停</button>
              <button type="button" onClick={() => openModal('terminal', { source: 'agent', workspaceId: viewAgent.workspaceId, workstationId: viewAgent.workstationId, agentId: viewAgent.id })}>工作终端</button>
              <button type="button" className="is-danger" onClick={() => showToast('模拟状态：未执行移出工位')}>移出工位</button>
            </div>
          </>
        ) : (
          <div className="hud-inspector-placeholder">选择园区中的 Agent 查看详情</div>
        )}
      </LiquidGlass>
      </div>
      )}

      <LiquidGlass as="section" className={`hud-command-dock ${commandOpen || commandThreadShown ? 'is-open' : ''}`} data-background-complexity={complexity} aria-label="P Floor 指令台">
        {commandThreadShown && (
          <div ref={commandThreadRef} className="hud-command-thread" aria-live="polite">
            <header className="hud-command-thread-head">
              <span>{live ? commandTargetName : '模拟指令台'}</span>
              <small>{transcript.running ? '思考中' : (live ? 'P Floor 会话' : '未连接')}</small>
              <button type="button" onClick={() => setCommandOpen(false)} aria-label="收起会话">
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            </header>
            <ol className="hud-command-log">
              {live && transcript.messages.map((item) => (
                <li key={item.id} className={`is-${item.role}`}>
                  {item.role === 'assistant' && item.thinking && (
                    <p className="hud-command-thinking">{item.thinking}</p>
                  )}
                  {item.text && <p>{item.role === 'tool' ? `工具 · ${item.text}` : item.text}</p>}
                </li>
              ))}
              {live && transcript.messages.length === 0 && (
                <li className="is-empty">{transcript.sessionId ? '暂无消息' : '还没有给这个人下达过'}</li>
              )}
              {!live && <li className="is-empty">Adapter 未连接，这里不会出现真会话</li>}
              {transcript.running && <li className="is-running">正在思考…</li>}
            </ol>
          </div>
        )}
        <div className="hud-command-line">
          <input
            ref={commandInputRef}
            value={command}
            onChange={(event) => {
              setCommand(event.target.value)
              setCaret(event.target.selectionStart ?? event.target.value.length)
            }}
            onFocus={() => setCommandOpen(true)}
            onClick={(event) => {
              setCommandOpen(true)
              setCaret(event.currentTarget.selectionStart ?? command.length)
            }}
            onKeyUp={(event) => setCaret(event.currentTarget.selectionStart ?? command.length)}
            onKeyDown={onCommandKeyDown}
            placeholder={live
              ? (canSendCommand ? `下达给 ${commandTargetName}…` : '先点一个已挂座的人…')
              : '模拟输入 /启动任务、@人员、附件或 URL…'}
            aria-label={live ? '任务指令' : '模拟任务指令'}
            aria-expanded={commandOpen}
            aria-autocomplete="list"
            aria-controls={mentionOpen ? 'hud-command-mentions' : undefined}
          />
          <button type="button" className="hud-command-attach" onClick={() => showToast(live ? '附件入口尚未接入' : '模拟附件入口未连接后端')} aria-label="添加附件">
            <Paperclip size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="hud-command-send"
            onClick={submitCommand}
            disabled={!canSendCommand && live}
            aria-disabled={!canSendCommand && live}
          ><Send size={15} aria-hidden="true" />{live ? '下达' : '模拟下达'}</button>
        </div>
        {mentionShown && typeof document !== 'undefined' && createPortal(
          <div
            ref={mentionMenuRef}
            id="hud-command-mentions"
            className="hud-nav-menu hud-mention-menu"
            role="listbox"
            aria-label="@ 已挂座人员"
            style={{ left: mentionPos.left, bottom: mentionPos.bottom, width: mentionPos.width }}
          >
            <div className="hud-mention-list">
            {mentionCache.map((row, index) => (
              <button
                key={row.id}
                type="button"
                role="option"
                aria-selected={index === mentionIndex}
                className={index === mentionIndex ? 'is-active' : ''}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pickMention(row)}
              >
                <span>{row.name}</span>
                <small>{row.id}</small>
              </button>
            ))}
            </div>
          </div>,
          document.querySelector('.hud-shell') ?? document.body,
        )}
        {!commandOpen && (
          <div className="hud-command-suggestions" aria-label="建议指令">
            {['核验 WorldMonitor 候选信号', '召集 K报 × 质检交接会', '查看待裁决 2 项'].map((suggestion) => (
              <button key={suggestion} type="button" onClick={() => setCommand(suggestion)}>{suggestion}</button>
            ))}
          </div>
        )}
      </LiquidGlass>

      {inspectorShown && (
        <button
          type="button"
          className="hud-drawer-backdrop"
          aria-label="关闭侧栏"
          onClick={() => setRightDrawerOpen(false)}
        />
      )}
      {staffMenuShown && (
        <button
          type="button"
          className="hud-drawer-backdrop hud-staff-backdrop"
          aria-label="关闭人员名单"
          onClick={() => setLeftDrawerOpen(false)}
        />
      )}

      {modalHold && (
        <HudModal
          type={modal ?? modalHold.type}
          context={modal ? modalContext : modalHold.context}
          selectedWorkstation={selectedWorkstation}
          open={Boolean(modal)}
          onClose={closeModal}
          onDeparted={() => setModalHold(null)}
          onToast={showToast}
        />
      )}
      <div className={`hud-toast ${toast ? 'is-visible' : ''}`} role="status" aria-live="polite">{toast}</div>
    </div>
  )
}

function HudModal({
  type,
  context,
  selectedWorkstation,
  open,
  onClose,
  onDeparted,
  onToast,
}: {
  type: OpenModal
  context: ModalContext | null
  selectedWorkstation: (typeof WORKSTATIONS)[number] | null
  open: boolean
  onClose: () => void
  onDeparted: () => void
  onToast: (message: string) => void
}) {
  const modalRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLElement>(null)
  const titleId = useId()

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const modalNode = modalRef.current
    if (!modalNode) return

    const focusableSelector = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    const focusable = () => [...modalNode.querySelectorAll<HTMLElement>(focusableSelector)]
    window.requestAnimationFrame(() => focusable()[0]?.focus())

    const keepFocusInside = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const items = focusable()
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    modalNode.addEventListener('keydown', keepFocusInside)
    return () => {
      modalNode.removeEventListener('keydown', keepFocusInside)
      previousFocus?.focus()
    }
  }, [])

  const titles: Record<OpenModal, readonly [string, string]> = {
    board: ['全局工作流看板', '里程碑、座席和跨 Skill 交接的模拟总览'],
    worldmonitor: ['WorldMonitor · 监测信号', '仅作公开信号入口，不等同于报告证据'],
    terminal: ['Agent 工作终端', '模拟日志流 · Proma Adapter 未连接'],
    decision: ['CEO 裁决台', '模拟选择不会写入真实审计日志'],
    meeting: ['跨 Skill 协作桌', 'K报研究 × 态势感知 × 证据质检'],
    seat: ['配置空席位', '创建临时 Subagent 或连接外部执行器'],
    operations: ['运维中心', '六个运行保障模块的模拟状态'],
  }
  const contextWorkspace = context?.workspaceId
    ? WORKSPACES.find((workspace) => workspace.id === context.workspaceId) ?? null
    : null
  const contextAgent = context?.agentId
    ? AGENT_ASSIGNMENTS.find((agent) => agent.id === context.agentId) ?? null
    : null
  const snapshot = useAdapterSnapshot()
  const live = snapshot.connected && snapshot.source === 'proma'
  const liveTargetId = liveFocusProfileId(context?.agentId ?? null)
  const liveTargetName = liveTargetId
    ? personnelRowsFromSnapshot(snapshot).find((row) => row.id === liveTargetId)?.name ?? liveTargetId
    : null
  const screenTitles: Partial<Record<WorkspaceId, readonly [string, string]>> = {
    portrait: ['人物刻画 · 关系网络', '身份、履历、关系与证据的模拟快照'],
    institution: ['机构调研 · 组织图谱', '治理、资金、项目与风险的模拟快照'],
    kreport: ['K报研究 · 证据工作台', '证据冻结、大纲、起草与交付的模拟快照'],
    qa: ['证据质检 · 质量门禁', '来源、脚注、结构与哈希的模拟快照'],
    dispatch: ['运行监控 · 任务编排', '队列、Agent、资源与交接的模拟快照'],
    operations: ['运维中心', '六个运行保障模块的模拟状态'],
  }
  const liveScreenTitles: Partial<Record<WorkspaceId, readonly [string, string]>> = {
    portrait: ['人物刻画 · 在岗', '该区挂座 Bot 的 snapshot 状态'],
    institution: ['机构调研 · 在岗', '该区挂座 Bot 的 snapshot 状态'],
    kreport: ['K报研究 · 在岗', '该区挂座 Bot 的 snapshot 状态'],
    qa: ['证据质检 · 在岗', '该区挂座 Bot 的 snapshot 状态'],
    dispatch: ['运行监控 · 在岗', '该区暂无挂座 Bot'],
  }
  const modalTitle = type === 'board' && live
    ? [`全局工作流看板`, `Hermes · ${snapshot.agents.length} 个 profile`] as const
    : type === 'operations' && live && context?.workspaceId !== 'dispatch'
    ? [`运维中心`, `Hermes · ${snapshot.agents.length} 个 profile`] as const
    : context?.source === 'screen' && contextWorkspace
    ? ((live && liveScreenTitles[contextWorkspace.id]) || screenTitles[contextWorkspace.id]) ?? titles[type]
    : type === 'terminal' && live && liveTargetName && liveTargetId
      ? [`${liveTargetName} · 工作终端`, `P Floor · ${liveTargetId}`] as const
    : context?.source === 'workstation' && contextAgent
      ? [`${contextAgent.name} · 工作终端`, `${contextAgent.role} · ${contextAgent.workstationId}`] as const
      : titles[type]

  const departedRef = useRef(onDeparted)
  departedRef.current = onDeparted

  useLayoutEffect(() => {
    const card = cardRef.current
    const layer = modalRef.current
    if (!card || !layer) return
    gsap.killTweensOf([card, layer])
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (open) {
      if (!shouldPlayMenuMotion(reduceMotion)) {
        gsap.set(card, { autoAlpha: 1, scale: 1, y: 0 })
        gsap.set(layer, { autoAlpha: 1 })
        return
      }
      gsap.fromTo(layer, { autoAlpha: 0 }, { autoAlpha: 1, duration: MENU_OPEN_SECONDS, ease: 'power3.out' })
      gsap.fromTo(card,
        { autoAlpha: 0, scale: MENU_OPEN_SCALE, y: 36 },
        { autoAlpha: 1, scale: 1, y: 0, duration: MENU_OPEN_SECONDS, ease: 'power3.out' },
      )
      return
    }
    if (!shouldPlayMenuMotion(reduceMotion)) {
      departedRef.current()
      return
    }
    gsap.to(layer, { autoAlpha: 0, duration: MENU_CLOSE_SECONDS, ease: 'power3.in' })
    gsap.to(card, {
      autoAlpha: 0,
      scale: MENU_OPEN_SCALE,
      y: 36,
      duration: MENU_CLOSE_SECONDS,
      ease: 'power3.in',
      onComplete: () => departedRef.current(),
    })
  }, [open])

  return (
    <div
      ref={modalRef}
      className="hud-modal-layer"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <article ref={cardRef} className={`hud-modal-card hud-content-panel hud-modal-card--${type} liquid-glass-root`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="hud-modal-titlebar">
          <div><h2 id={titleId}>{modalTitle[0]}</h2><p>{modalTitle[1]}</p></div>
          <button type="button" onClick={onClose} aria-label="关闭"><X size={18} aria-hidden="true" /></button>
        </header>
        <div className="hud-modal-body">
          {type === 'board' && <BoardContent />}
          {type === 'worldmonitor' && <WorldMonitorContent onToast={onToast} />}
          {type === 'terminal' && (
            context?.source === 'screen' && context.workspaceId
              ? <WorkspaceScreenContent workspaceId={context.workspaceId} />
              : <TerminalContent agentId={context?.agentId ?? null} />
          )}
          {type === 'decision' && <DecisionContent onClose={onClose} onToast={onToast} />}
          {type === 'meeting' && <MeetingContent />}
          {type === 'seat' && <SeatContent selectedWorkstation={selectedWorkstation} onClose={onClose} onToast={onToast} />}
          {type === 'operations' && (
            context?.source === 'screen' && context.workspaceId === 'dispatch'
              ? <RunControlContent onToast={onToast} />
              : <OperationsContent onToast={onToast} />
          )}
        </div>
      </article>
    </div>
  )
}

function BoardContent() {
  const snapshot = useAdapterSnapshot()
  const live = snapshot.connected && snapshot.source === 'proma'
  const rows = live ? personnelRowsFromSnapshot(snapshot) : []
  const counts = countPersonnel(rows)
  const idleCount = rows.filter((row) => row.state === 'idle').length
  const floors = WORKSPACES.map((workspace) => {
    const people = rows.filter((row) => workspaceIdForProfile(row.id) === workspace.id)
    return { workspace, people }
  }).filter(({ people }) => people.length > 0)
  const unseated = rows.filter((row) => workspaceIdForProfile(row.id) == null)
  const activity = live
    ? [...snapshot.agents]
      .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
      .slice(0, 8)
      .map((agent) => {
        const row = rows.find((item) => item.id === agent.agentId)
        const stamp = Number.isNaN(Date.parse(agent.updatedAt))
          ? '--:--:--'
          : new Date(agent.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })
        return {
          id: agent.agentId,
          time: stamp,
          message: `${row?.name ?? agent.agentId} · ${row?.stateLabel ?? agent.state}${row?.detail && row.detail !== agent.agentId ? ` · ${row.detail}` : ''}`,
        }
      })
    : ACTIVITY_FEED.map(([time, message]) => ({ id: time, time, message }))

  if (!live) {
    const progressByWorkspace = WORKSPACES.map((workspace) => {
      const agents = AGENT_ASSIGNMENTS.filter((agent) => agent.workspaceId === workspace.id)
      const progress = agents.length
        ? Math.round(agents.reduce((sum, agent) => sum + agent.progress, 0) / agents.length)
        : 0
      return { workspace, agents, progress }
    })
    return (
      <div className="hud-board">
        <MockNotice />
        <div className="hud-board-counts">
          <span>工作区<b>{WORKSPACES.length}</b></span>
          <span>工位<b>{WORKSTATIONS.length}</b></span>
          <span>活跃 Agent<b>{AGENT_ASSIGNMENTS.length}</b></span>
          <span>空席<b>{WORKSTATIONS.filter((station) => station.occupancy.state === 'idle').length}</b></span>
        </div>
        <div className="hud-board-grid">
          <section>
            <h3>任务树与里程碑</h3>
            {progressByWorkspace.filter(({ agents }) => agents.length > 0).map(({ workspace, agents, progress }) => (
              <div className="hud-flow-card" key={workspace.id}>
                <strong>{workspace.label}</strong><small>{agents.length} 人模拟运行 · {workspace.feature}</small>
                <div aria-label={`模拟进度 ${progress}%`}><i style={{ width: `${progress}%`, background: workspace.color }} /></div>
              </div>
            ))}
          </section>
          <section>
            <h3>Agent 与座席</h3>
            <div className="hud-roster-grid">
              {AGENT_ASSIGNMENTS.map((agent) => (
                <div key={agent.id}><i style={{ background: agent.color }} /><span><b>{agent.name}</b><small>{workspaceLabel(agent.workspaceId)} · {agent.phase}</small></span></div>
              ))}
            </div>
          </section>
          <section>
            <h3>模拟活动流</h3>
            <div className="hud-activity-stream">
              {activity.map((item) => <div key={item.id}><time>{item.time}</time><span>{item.message}</span></div>)}
            </div>
          </section>
        </div>
      </div>
    )
  }

  return (
    <div className="hud-board">
      <div className="hud-board-counts">
        <span>profile<b>{rows.length}</b></span>
        <span>执行<b>{counts.running}</b></span>
        <span>等待<b>{counts.waiting}</b></span>
        <span>空闲<b>{idleCount}</b></span>
      </div>
      <div className="hud-board-grid">
        <section>
          <h3>工作区在岗</h3>
          {floors.map(({ workspace, people }) => {
            const running = people.filter((row) => row.state === 'running').length
            const waiting = people.filter((row) => row.state === 'waiting').length
            return (
              <div className="hud-flow-card" key={workspace.id}>
                <strong>{workspace.label}</strong>
                <small>{people.map((row) => row.name).join(' · ')}</small>
                <div aria-label={`执行 ${running} 等待 ${waiting}`}>
                  <i style={{ width: `${people.length ? Math.round((running / people.length) * 100) : 0}%`, background: workspace.color }} />
                </div>
              </div>
            )
          })}
          {unseated.length > 0 && (
            <div className="hud-flow-card">
              <strong>未挂座</strong>
              <small>{unseated.map((row) => row.name).join(' · ')}</small>
            </div>
          )}
        </section>
        <section>
          <h3>人员</h3>
          <div className="hud-roster-grid">
            {rows.map((row) => {
              const floor = workspaceIdForProfile(row.id)
              return (
                <div key={row.id}>
                  <i style={{ background: row.color }} />
                  <span>
                    <b>{row.name}</b>
                    <small>{floor ? workspaceLabel(floor) : row.id} · {row.stateLabel}{row.detail && row.detail !== row.id ? ` · ${row.detail}` : ''}</small>
                  </span>
                </div>
              )
            })}
          </div>
        </section>
        <section>
          <h3>最近活动</h3>
          <div className="hud-activity-stream">
            {activity.map((item) => <div key={item.id}><time>{item.time}</time><span>{item.message}</span></div>)}
          </div>
        </section>
      </div>
    </div>
  )
}

const WORLD_MONITOR_EMBED =
  'https://www.worldmonitor.app/embed?layers=conflicts,protests,earthquakes,weather&center=50,10&zoom=4&theme=light&variant=full'

function WorldMonitorContent({ onToast }: { onToast: (message: string) => void }) {
  const snapshot = useAdapterSnapshot()
  const live = snapshot.connected && snapshot.source === 'proma'
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)

  const handoff = async () => {
    const text = worldmonitorHandoffText(title, url)
    if (!text) {
      onToast('先写一条要核验的线索')
      return
    }
    if (!live) {
      onToast('Adapter 未连接，未交给态势 PM')
      return
    }
    setBusy(true)
    const result = await sendAdapterCommand({ targetId: WORLD_MONITOR_HANDOFF_TARGET, text })
    setBusy(false)
    if (result.accepted) {
      setTitle('')
      setUrl('')
      onToast(`已交给态势 PM · ${result.auditId ?? WORLD_MONITOR_HANDOFF_TARGET}`)
      return
    }
    onToast(`未发送（${result.error ?? 'bff'}）`)
  }

  return (
    <div className="hud-worldmonitor">
      <MockNotice>左侧是 WorldMonitor 公开实时地图，无需账号。右侧不是已验证证据，不能直接进入报告。</MockNotice>
      <div className="hud-worldmonitor-grid">
        <div className="hud-signal-map">
          <iframe
            className="hud-signal-map-frame"
            title="World Monitor 欧洲公开实时地图"
            src={WORLD_MONITOR_EMBED}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
        <div className="hud-signal-list">
          <article>
            <span className="hud-signal-state hud-signal-state--1">监测信号 · 未核验</span>
            <h3>还没有公开条目</h3>
            <p>本机没有 WorldMonitor REST，所以这里不编造事件。要把地图上看到的线索交给态势 PM，写在下面。</p>
            <label className="hud-signal-field">
              <span className="hud-visually-hidden">线索</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="线索标题" />
            </label>
            <label className="hud-signal-field">
              <span className="hud-visually-hidden">链接</span>
              <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="可选链接" />
            </label>
            <button type="button" disabled={busy} onClick={() => { void handoff() }}>
              {busy ? '正在交给态势 PM…' : '交给态势 PM'}
            </button>
          </article>
        </div>
      </div>
    </div>
  )
}

function formatTerminalClock(at: number) {
  const date = new Date(at > 1e12 ? at : at * 1000)
  if (Number.isNaN(date.getTime())) return '--:--:--'
  return date.toLocaleTimeString('zh-CN', { hour12: false })
}

function terminalRoleLabel(role: 'user' | 'assistant' | 'tool') {
  if (role === 'user') return 'USER'
  if (role === 'tool') return 'TOOL'
  return 'ASSIST'
}

function TerminalContent({ agentId }: { agentId: string | null }) {
  const snapshot = useAdapterSnapshot()
  const live = snapshot.connected && snapshot.source === 'proma'
  const targetId = liveFocusProfileId(agentId)
  const transcript = useCommandTranscript(targetId ?? '', Boolean(live && targetId))

  if (!live || !targetId) {
    return (
      <div className="hud-terminal">
        <MockNotice>以下为预置模拟日志；Adapter 未连接，不代表 Proma、Hermes 或任何 Skill 正在执行。</MockNotice>
        <div className="hud-terminal-stream" aria-label="模拟终端输出">
          <p><time>09:43:02</time><b>TASK</b> 采集欧盟经济安全相关政策原文</p>
          <p><time>09:43:09</time><i>✓</i> 打开 European Commission 原始页面</p>
          <p><time>09:43:14</time><i>✓</i> 核对发布日期、适用范围与附件</p>
          <p><time>09:43:27</time><span>→</span> 保存来源快照 E-017 / SHA-256 已记录</p>
          <p><time>09:43:31</time><i>✓</i> 原文链接写入模拟证据表</p>
          <p className="is-warning"><time>09:43:42</time>⚠ 二手媒体措辞与政策原文不一致，转反向证据队列</p>
          <p><time>09:43:58</time>Adapter disconnected · waiting for preview input <em /></p>
        </div>
      </div>
    )
  }

  return (
    <div className="hud-terminal">
      <div className="hud-terminal-stream" aria-label="P Floor 会话">
        {transcript.messages.map((item) => (
          <div key={item.id}>
            {item.role === 'assistant' && item.thinking && (
              <p><time>{formatTerminalClock(item.at)}</time><span>think</span> {item.thinking}</p>
            )}
            {item.text && (
              <p className={item.role === 'tool' ? 'is-warning' : undefined}>
                <time>{formatTerminalClock(item.at)}</time>
                <b>{terminalRoleLabel(item.role)}</b>
                {item.text}
              </p>
            )}
          </div>
        ))}
        {transcript.messages.length === 0 && (
          <p><time>--</time><span>→</span> {transcript.sessionId ? '暂无消息' : '还没有给这个人下达过'}</p>
        )}
        {transcript.running && <p><time>--</time>正在思考… <em /></p>}
      </div>
    </div>
  )
}

const WORKSPACE_SCREEN_MODULES: Partial<Record<WorkspaceId, readonly string[]>> = {
  portrait: ['身份主线', '履历证据', '关系节点', '争议核验', '公开账号', '时间线'],
  institution: ['治理结构', '资金来源', '项目网络', '核心人员', '法务争议', '安全关联'],
  kreport: ['证据冻结', '标题大纲', '原文脚注', '反向证据', 'Word 交付', '发布门禁'],
  qa: ['来源核验', '脚注检查', '链接状态', '结构门禁', '哈希归档', '退回修订'],
  dispatch: ['任务队列', '运行进度', 'Agent 树', '重试阻塞', '资源占用', '人工接管'],
}

function WorkspaceScreenContent({ workspaceId }: { workspaceId: WorkspaceId }) {
  const workspace = WORKSPACES.find((item) => item.id === workspaceId)
  if (!workspace) return <MockNotice>未知工作区；未读取任何真实数据。</MockNotice>
  const snapshot = useAdapterSnapshot()
  const live = snapshot.connected && snapshot.source === 'proma'
  const mockAgents = AGENT_ASSIGNMENTS.filter((agent) => agent.workspaceId === workspaceId)
  const modules = WORKSPACE_SCREEN_MODULES[workspaceId] ?? workspace.workstationRoles

  if (live) {
    const rows = personnelRowsFromSnapshot(snapshot).filter((row) => workspaceIdForProfile(row.id) === workspaceId)
    const running = rows.filter((row) => row.state === 'running').length
    const idle = rows.filter((row) => row.state === 'idle').length
    return (
      <div className="hud-workspace-screen-content">
        <div className="hud-workspace-screen-summary">
          <span><small>工作区</small><b>{workspace.shortLabel}</b></span>
          <span><small>在岗</small><b>{rows.length}</b></span>
          <span><small>执行 / 空闲</small><b>{running} / {idle}</b></span>
        </div>
        <div className="hud-workspace-module-grid">
          {rows.map((row) => (
            <article key={row.id}>
              <i style={{ background: row.color }} aria-hidden="true" />
              <span><strong>{row.name}</strong><small>{row.stateLabel}{row.detail && row.detail !== row.id ? ` · ${row.detail}` : ` · ${row.id}`}</small></span>
            </article>
          ))}
          {rows.length === 0 && modules.map((module) => (
            <article key={module}>
              <i style={{ background: workspace.color }} aria-hidden="true" />
              <span><strong>{module}</strong><small>该区暂无挂座 Bot</small></span>
            </article>
          ))}
        </div>
        <div className="hud-workspace-agent-strip">
          {rows.map((row) => <span key={row.id}><i style={{ background: row.color }} />{row.name} · {row.stateLabel}</span>)}
        </div>
      </div>
    )
  }

  return (
    <div className="hud-workspace-screen-content">
      <MockNotice>{workspace.label}当前仅展示模拟快照，不会读取或修改真实业务数据。</MockNotice>
      <div className="hud-workspace-screen-summary">
        <span><small>工作区</small><b>{workspace.shortLabel}</b></span>
        <span><small>在岗 Agent</small><b>{mockAgents.length}</b></span>
        <span><small>模拟进度</small><b>{mockAgents.length ? Math.round(mockAgents.reduce((sum, agent) => sum + agent.progress, 0) / mockAgents.length) : 0}%</b></span>
      </div>
      <div className="hud-workspace-module-grid">
        {modules.map((module, index) => (
          <article key={module}>
            <i style={{ background: workspace.color }} aria-hidden="true" />
            <span><strong>{module}</strong><small>{index < mockAgents.length ? mockAgents[index]?.phase : 'Mock · READ ONLY'}</small></span>
          </article>
        ))}
      </div>
      <div className="hud-workspace-agent-strip">
        {mockAgents.map((agent) => <span key={agent.id}><i style={{ background: agent.color }} />{agent.name} · {agent.role}</span>)}
      </div>
    </div>
  )
}

function RunControlContent({ onToast }: { onToast: (message: string) => void }) {
  return (
    <div className="hud-run-control-content">
      <WorkspaceScreenContent workspaceId="dispatch" />
      <div className="hud-operations-actions">
        <button type="button" onClick={() => onToast('模拟队列已刷新；未连接真实调度器')}><ListRestart size={15} aria-hidden="true" />刷新模拟队列</button>
        <button type="button" onClick={() => onToast('人工接管为只读演示，未发送命令')}><Users size={15} aria-hidden="true" />查看接管队列</button>
      </div>
    </div>
  )
}

function DecisionContent({ onClose, onToast }: { onClose: () => void; onToast: (message: string) => void }) {
  const decide = (value: string) => {
    onClose()
    onToast(`已模拟选择“${value}”；未写入真实审计日志`)
  }

  return (
    <div className="hud-decision">
      <MockNotice />
      <p>“产业补贴审查”具有官方材料线索，但与当前主标题的因果链仍有一处模拟证据缺口。请选择预览中的处理方式。</p>
      {[
        ['A', '纳入主线', '补充 2 条成员国政策原文后再冻结证据'],
        ['B', '作为旁证（建议）', '保留事实价值，不扩大主标题的论证边界'],
        ['C', '移入后续选题', '当前 K报按既定范围进入分段起草'],
      ].map(([key, title, detail]) => (
        <button key={key} type="button" onClick={() => decide(title)}><b>{key}</b><span><strong>{title}</strong><small>{detail}</small></span></button>
      ))}
    </div>
  )
}

function MeetingContent() {
  return (
    <div className="hud-meeting">
      <MockNotice />
      <div className="hud-meeting-grid">
        <section><h3>模拟参会人</h3>{['Proma · 主持', 'Ethan Brooks · K报 Lead', 'Owen Grant · 态势 Lead', 'Jamie Wells · QA Lead'].map((item) => <p key={item}><Users size={14} aria-hidden="true" />{item}</p>)}</section>
        <section><h3>议程</h3>{['冻结证据边界', '处理二手媒体冲突', 'CEO 大纲裁决'].map((item, index) => <p key={item}><b>{index + 1}</b>{item}</p>)}</section>
        <section><h3>预置交接记录</h3><p>态势感知移交 6 条待核验来源</p><p>质检退回 1 条发布日期不明材料</p><p>K报等待大纲模拟裁决</p></section>
      </div>
    </div>
  )
}

function SeatContent({
  selectedWorkstation,
  onClose,
  onToast,
}: {
  selectedWorkstation: (typeof WORKSTATIONS)[number] | null
  onClose: () => void
  onToast: (message: string) => void
}) {
  const target = selectedWorkstation
    ? `${workspaceLabel(selectedWorkstation.workspaceId)} · ${selectedWorkstation.role} · ${selectedWorkstation.id}`
    : '自动选择空闲工位'

  const submit = () => {
    onClose()
    onToast('已完成临时 Agent 配置预览；Adapter 未连接，未创建真实任务或进程')
  }

  return (
    <div className="hud-seat-form">
      <MockNotice />
      <label>Agent 名称<input defaultValue="临时政策核验员" /></label>
      <label>角色模板<select defaultValue="政策原文"><option>政策原文</option><option>本地语种采集</option><option>反向证据</option><option>运维响应</option></select></label>
      <label>推理模型<select defaultValue="GPT · 高推理"><option>GPT · 高推理</option><option>GLM · 高推理</option><option>Codex · 高推理</option></select></label>
      <label>通信范围<select defaultValue="仅所属 Skill"><option>仅所属 Skill</option><option>Skill + Proma</option></select></label>
      <div className="hud-seat-target"><Command size={15} aria-hidden="true" /><span>目标席位：{target}<small>生产密钥只应由后端适配器持有</small></span></div>
      <button type="button" onClick={submit}><Plus size={15} aria-hidden="true" />保存模拟配置</button>
    </div>
  )
}

function OperationsContent({ onToast }: { onToast: (message: string) => void }) {
  const snapshot = useAdapterSnapshot()
  const live = snapshot.connected && snapshot.source === 'proma'
  const openModal = useSceneStore((state) => state.openModal)
  const rows = live ? personnelRowsFromSnapshot(snapshot) : []
  const counts = countPersonnel(rows)
  const blocked = rows.filter((row) => row.state === 'blocked').length
  const ops = rows.find((row) => row.id === 'opsv1') ?? null
  const runningNames = rows.filter((row) => row.state === 'running').map((row) => row.name)

  const modules = live
    ? [
        {
          title: '系统健康',
          state: `Adapter 已连接 · 执行 ${counts.running} · 空闲 ${rows.filter((row) => row.state === 'idle').length}`,
          metric: `${rows.length} profile`,
          icon: Gauge,
          tone: 'ok' as const,
        },
        {
          title: '运行中',
          state: runningNames.length ? runningNames.join(' · ') : '当前没有人在执行',
          metric: String(counts.running),
          icon: FileClock,
          tone: counts.running > 0 ? 'waiting' as const : 'ok' as const,
        },
        {
          title: '故障响应',
          state: blocked > 0 ? `${blocked} 个 profile 阻塞` : 'snapshot 无 blocked',
          metric: String(blocked),
          icon: AlertTriangle,
          tone: blocked > 0 ? 'waiting' as const : 'ok' as const,
        },
        {
          title: '运维席',
          state: ops ? `${ops.name} · ${ops.stateLabel}${ops.detail && ops.detail !== ops.id ? ` · ${ops.detail}` : ''}` : 'opsv1 不在 snapshot',
          metric: ops?.stateLabel ?? '—',
          icon: SlidersHorizontal,
          tone: ops?.state === 'running' ? 'waiting' as const : 'ok' as const,
        },
        {
          title: '发布配置',
          state: '发布系统未接入',
          metric: '—',
          icon: ShieldCheck,
          tone: 'waiting' as const,
        },
        {
          title: '备份归档',
          state: '备份系统未接入',
          metric: '—',
          icon: Archive,
          tone: 'waiting' as const,
        },
      ]
    : OPERATIONS_MODULES

  return (
    <div className="hud-operations">
      {!live && <MockNotice>运维指标均为 UI 样例；尚未连接 Proma、Hermes、日志、告警或发布系统。</MockNotice>}
      <div className="hud-operations-grid">
        {modules.map(({ title, state, metric, icon: Icon, tone }) => (
          <article key={title} className={`hud-operation-card is-${tone}`}>
            <header><Icon size={17} aria-hidden="true" /><h3>{title}</h3><b>{metric}</b></header>
            <p>{state}</p>
            <button
              type="button"
              onClick={() => {
                if (live && title === '运维席' && ops) {
                  openModal('terminal', { source: 'agent', agentId: 'opsv1' })
                  return
                }
                onToast(live ? `${title}：只反映 snapshot，没有额外后台` : `${title}：Adapter 未连接，仅展示模拟状态`)
              }}
            >{live && title === '运维席' && ops ? '工作终端' : (live ? '查看说明' : '查看模拟详情')}</button>
          </article>
        ))}
      </div>
      <div className="hud-operations-actions">
        <button type="button" onClick={() => onToast(live ? `已用最新 snapshot · ${rows.length} 个 profile` : '模拟刷新完成；未读取真实系统')}><ListRestart size={15} aria-hidden="true" />刷新状态</button>
        <button
          type="button"
          onClick={() => {
            if (live) {
              openModal('terminal', { source: 'agent', agentId: 'opsv1' })
              return
            }
            onToast('运行终端未连接')
          }}
        ><TerminalSquare size={15} aria-hidden="true" />运行终端</button>
        <button type="button" onClick={() => onToast('恢复演练未接入真实备份，未改动文件')}><HardDriveDownload size={15} aria-hidden="true" />恢复演练</button>
      </div>
    </div>
  )
}

export default HudShell
