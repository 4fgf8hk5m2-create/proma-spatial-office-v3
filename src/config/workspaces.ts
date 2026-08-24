import { composeTransform } from '../domain/transforms'
import type { WorkspaceConfig, WorkspaceId } from '../domain/types'

const WORKSPACE_SIZE = [9, 7.8] as const

function workspace(config: Omit<WorkspaceConfig, 'size' | 'transform' | 'worldMatrix'>): WorkspaceConfig {
  const transform = { position: config.center, yaw: 0 } as const
  return {
    ...config,
    size: WORKSPACE_SIZE,
    transform,
    worldMatrix: composeTransform(transform),
  }
}

export const workspaces: readonly WorkspaceConfig[] = [
  workspace({
    id: 'ceo', label: 'CEO 战略办公室', shortLabel: 'CEO', color: '#c8d5df', center: [-16.5, 0.08, -10.2],
    feature: '单席 CEO 决策中心', initialOccupancy: 1,
    workstationRoles: ['CEO 主席', '战略情报', '任务裁决', '资源统筹', '风险顾问', '执行秘书'],
  }),
  workspace({
    id: 'situation', label: '态势感知', shortLabel: '态势', color: '#70d9e8', center: [-5.5, 0.08, -10.2],
    feature: 'WorldMonitor 墙面大屏', initialOccupancy: 2,
    workstationRoles: ['Skill Lead', '本地语种采集', '信号筛选', '政策原文', '风险地图', '交叉核验'],
  }),
  workspace({
    id: 'portrait', label: '人物刻画', shortLabel: '人物', color: '#b998ef', center: [5.5, 0.08, -10.2],
    feature: '关系网络大屏与首个精模样板区', initialOccupancy: 2,
    workstationRoles: ['Skill Lead', '身份核验', '履历采集', '关系网络', '争议核验', '证据整理'],
  }),
  workspace({
    id: 'extension-a', label: '扩展工作区 A', shortLabel: '扩展 A', color: '#aeb9c8', center: [16.5, 0.08, -10.2],
    feature: '六套完整待机工位', initialOccupancy: 0,
    workstationRoles: ['待接入 1', '待接入 2', '待接入 3', '待接入 4', '待接入 5', '待接入 6'],
  }),
  workspace({
    id: 'dispatch', label: '运行监控', shortLabel: '运行', color: '#5ed6a1', center: [-16.5, 0.08, 0],
    feature: '任务调度与运行控制台', initialOccupancy: 2,
    workstationRoles: ['Proma 调度', '任务树', 'Skill 队列', 'Subagent 池', '用量监控', '运行审计'],
  }),
  workspace({
    id: 'operations', label: '运维区', shortLabel: '运维', color: '#63b8ff', center: [16.5, 0.08, 0],
    feature: '系统运行保障中心', initialOccupancy: 2,
    workstationRoles: ['系统健康', '运行日志', '故障响应', '发布配置', '安全审计', '备份归档'],
  }),
  workspace({
    id: 'institution', label: '机构调研', shortLabel: '机构', color: '#f0c45e', center: [-16.5, 0.08, 10.2],
    feature: '机构治理、资金与项目研究', initialOccupancy: 2,
    workstationRoles: ['Skill Lead', '资金与项目', '治理结构', '核心人员', '法务争议', '安全关联'],
  }),
  workspace({
    id: 'kreport', label: 'K报研究', shortLabel: 'K报', color: '#fa8a7e', center: [-5.5, 0.08, 10.2],
    feature: '证据冻结、分析与撰稿', initialOccupancy: 2,
    workstationRoles: ['Skill Lead', '政策原文', '利益相关方', '数据分析', '反向证据', 'Word 交付'],
  }),
  workspace({
    id: 'qa', label: '证据质检', shortLabel: '质检', color: '#70d5a6', center: [5.5, 0.08, 10.2],
    feature: '六席质检工位与证据柜', initialOccupancy: 2,
    workstationRoles: ['X-Ray', 'QA Lead', '脚注核验', '链接复核', '结构检查', '哈希归档'],
  }),
  workspace({
    id: 'extension-b', label: '扩展工作区 B', shortLabel: '扩展 B', color: '#aeb9c8', center: [16.5, 0.08, 10.2],
    feature: '六套完整待机工位', initialOccupancy: 0,
    workstationRoles: ['待接入 1', '待接入 2', '待接入 3', '待接入 4', '待接入 5', '待接入 6'],
  }),
] as const

export const workspaceById: ReadonlyMap<WorkspaceId, WorkspaceConfig> = new Map(
  workspaces.map((item) => [item.id, item]),
)

export function getWorkspace(workspaceId: WorkspaceId): WorkspaceConfig {
  const found = workspaceById.get(workspaceId)
  if (!found) throw new Error(`Unknown workspace: ${workspaceId}`)
  return found
}
