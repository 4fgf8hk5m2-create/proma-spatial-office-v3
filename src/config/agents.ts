import {
  createWorkstationId,
  workstationApproachNodeId,
} from '../domain/ids'
import type { AgentAssignment, WorkstationSlot, WorkspaceId } from '../domain/types'
import { auditedAgentRouteByAgentId } from './agentRoutes'

function workstation(workspaceId: WorkspaceId, slot: WorkstationSlot) {
  return createWorkstationId(workspaceId, slot)
}

function assigned(
  assignment: Omit<AgentAssignment, 'workstationId' | 'routeId' | 'routeMode' | 'collisionRadius' | 'routeStartId' | 'destinationId'> & {
    readonly slot: WorkstationSlot
    readonly routeId?: string
    readonly routeMode?: AgentAssignment['routeMode']
    readonly collisionRadius?: number
    readonly routeStartId?: string
    readonly destinationId?: string
  },
): AgentAssignment {
  const workstationId = workstation(assignment.workspaceId, assignment.slot)
  const { slot: _slot, ...rest } = assignment
  return {
    ...rest,
    workstationId,
    routeId: assignment.routeId ?? `stationary:${assignment.id}`,
    routeMode: assignment.routeMode ?? 'stationary',
    collisionRadius: assignment.collisionRadius ?? 0.47,
    routeStartId: assignment.routeStartId ?? workstationApproachNodeId(workstationId),
    destinationId: assignment.destinationId ?? workstationApproachNodeId(workstationId),
  }
}

export const agentAssignments: readonly AgentAssignment[] = [
  assigned({
    id: 'ceo-chair', name: 'CEO', role: '主席', workspaceId: 'ceo', slot: '01', anchor: 'seat', pose: 'sit',
    task: '裁决跨 Skill 优先级、资源与交付门禁。', phase: '等待 2 项裁决', progress: 64,
    color: '#dce4ea', model: 'CEO · Admin', tools: ['裁决台', '资源视图', '审计摘要'],
  }),
  assigned({
    id: 'proma', name: 'Proma', role: '运营总管', workspaceId: 'dispatch', slot: '01', anchor: 'approach', pose: 'walk',
    routeId: auditedAgentRouteByAgentId.get('proma')!.pathId,
    routeMode: 'ping-pong',
    collisionRadius: auditedAgentRouteByAgentId.get('proma')!.collisionRadius,
    routeStartId: 'agent-route:proma:south',
    destinationId: auditedAgentRouteByAgentId.get('proma')!.destinationId, task: '分解 CEO 指令，调度 Skill 与临时 Subagent。',
    phase: '全局编排 · 5 个任务运行中', progress: 68, color: '#5ed6a1', model: 'Codex · 高推理',
    tools: ['Proma Gateway', '任务树', '审计日志'],
  }),
  assigned({
    id: 'dispatch-scheduler', name: 'Alex Reed', role: '任务调度', workspaceId: 'dispatch', slot: '05', anchor: 'seat', pose: 'sit',
    task: '协调任务队列、运行状态与 Agent 交接。', phase: '调度队列 5/6', progress: 76,
    color: '#5ed6a1', model: 'Codex · 高推理', tools: ['任务队列', '运行监控', 'Agent 交接'],
  }),
  assigned({
    id: 'lin', name: 'Owen Grant', role: 'Skill Lead', workspaceId: 'situation', slot: '01', anchor: 'seat', pose: 'sit',
    task: '汇总欧洲涉华公开信号并拆分核验任务。', phase: '信号筛选 12/18', progress: 67,
    color: '#49cce4', model: 'GPT · 最高档', tools: ['WorldMonitor', 'Firecrawl', '证据冻结'],
  }),
  assigned({
    id: 'yu', name: 'Riley Shaw', role: '本地语种采集', workspaceId: 'situation', slot: '02', anchor: 'seat', pose: 'sit',
    task: '核对欧盟及成员国政策原文与发布日期。', phase: '原文采集 6/9', progress: 66,
    color: '#49cce4', model: 'GPT · 高推理', tools: ['Firecrawl', '浏览器核验', '截图'],
  }),
  assigned({
    id: 'song', name: 'Mason Cole', role: 'Skill Lead', workspaceId: 'portrait', slot: '01', anchor: 'seat', pose: 'sit',
    task: '统筹人物公开履历、关系网络与争议核验。', phase: '身份主线已锁定', progress: 54,
    color: '#a983e8', model: 'GPT · 最高档', tools: ['LinkedIn', 'Aliens Eye', 'X-Ray'],
  }),
  assigned({
    id: 'han', name: 'Avery Blake', role: '身份核验', workspaceId: 'portrait', slot: '02', anchor: 'approach', pose: 'walk',
    routeId: auditedAgentRouteByAgentId.get('han')!.pathId,
    routeMode: 'ping-pong',
    collisionRadius: auditedAgentRouteByAgentId.get('han')!.collisionRadius,
    routeStartId: 'agent-route:han:north',
    destinationId: auditedAgentRouteByAgentId.get('han')!.destinationId,
    task: '交叉验证身份、履历与公开账号归属。', phase: '交叉核验 7/10', progress: 70,
    color: '#a983e8', model: 'GPT · 高推理', tools: ['公开档案', '社媒核验', '证据截图'],
  }),
  assigned({
    id: 'gu', name: 'Nolan Hayes', role: 'Skill Lead', workspaceId: 'institution', slot: '01', anchor: 'seat', pose: 'sit',
    task: '梳理机构治理、资金、人员与项目网络。', phase: '治理证据 5/8', progress: 62,
    color: '#e8b743', model: 'GPT · 最高档', tools: ['年报', '登记文件', '项目图谱'],
  }),
  assigned({
    id: 'he', name: 'Morgan Price', role: '资金与项目', workspaceId: 'institution', slot: '02', anchor: 'seat', pose: 'sit',
    task: '核验年报、资助合同和项目清单。', phase: '原始文件比对', progress: 49,
    color: '#e8b743', model: 'GPT · 高推理', tools: ['财务文件', '合同核验', '来源追踪'],
  }),
  assigned({
    id: 'qin', name: 'Ethan Brooks', role: 'Skill Lead', workspaceId: 'kreport', slot: '01', anchor: 'seat', pose: 'sit',
    task: '冻结证据并生成单一标题与证据化大纲。', phase: '大纲等待 CEO 裁决', progress: 74,
    color: '#f27669', model: 'GLM · 最高档', tools: ['证据表', '大纲门禁', 'Word脚注'],
  }),
  assigned({
    id: 'luo', name: 'Casey Moore', role: '政策原文', workspaceId: 'kreport', slot: '02', anchor: 'seat', pose: 'sit',
    task: '追踪政策原文、适用边界与生效日期。', phase: '原文采集 7/9', progress: 78,
    color: '#f27669', model: 'GPT · 高推理', tools: ['政策库', '网页快照', '脚注清单'],
  }),
  assigned({
    id: 'wen', name: 'Quinn Stone', role: '反向证据', workspaceId: 'qa', slot: '01', anchor: 'seat', pose: 'sit',
    task: '查找反例、冲突数据和失效链接。', phase: 'X-Ray · 返查 2 项', progress: 81,
    color: '#5ccf98', model: 'GPT · 最高档', tools: ['X-Ray', '链接复核', '冲突证据'],
  }),
  assigned({
    id: 'tang', name: 'Aldric Vane', role: '参谋助手', workspaceId: 'qa', slot: '02', anchor: 'approach', pose: 'walk',
    routeId: auditedAgentRouteByAgentId.get('tang')!.pathId,
    routeMode: 'ping-pong',
    collisionRadius: auditedAgentRouteByAgentId.get('tang')!.collisionRadius,
    routeStartId: 'agent-route:tang:south',
    destinationId: auditedAgentRouteByAgentId.get('tang')!.destinationId, task: '承接 CEO 问询，跨线参谋与研判支持。',
    phase: '待命 · 承接 CEO 问询', progress: 88, color: '#5ccf98', model: 'GPT · 最高档',
    tools: ['跨线研判', '问询承接', '审计摘要'],
  }),
  assigned({
    id: 'ops-lead', name: 'Jordan Cross', role: '运维负责人', workspaceId: 'operations', slot: '01', anchor: 'seat', pose: 'sit',
    task: '监看系统健康、告警与服务依赖。', phase: '全部核心服务正常', progress: 93,
    color: '#63b8ff', model: 'Codex · 高推理', tools: ['健康探针', '告警中心', '容量视图'],
  }),
  assigned({
    id: 'runtime-engineer', name: 'Taylor Park', role: '运行工程师', workspaceId: 'operations', slot: '02', anchor: 'seat', pose: 'sit',
    task: '复核运行日志、发布状态和恢复点。', phase: '日志采样 · 无异常', progress: 86,
    color: '#63b8ff', model: 'Codex · 标准', tools: ['运行日志', '发布配置', '备份归档'],
  }),
] as const

export const agentAssignmentById: ReadonlyMap<string, AgentAssignment> = new Map(
  agentAssignments.map((assignment) => [assignment.id, assignment]),
)
