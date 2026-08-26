export type DepartmentId =
  | 'overview'
  | 'ceo'
  | 'situation'
  | 'portrait'
  | 'institution'
  | 'kreport'
  | 'dispatch'
  | 'qa'

export type AgentPose = 'stand' | 'sit' | 'walk'

export type Agent = {
  id: string
  name: string
  role: string
  department: DepartmentId
  departmentName: string
  task: string
  phase: string
  progress: number
  color: string
  position: [number, number, number]
  pose: AgentPose
  facing?: number
  model: string
  tools: string[]
}

export type Department = {
  id: DepartmentId
  label: string
  color: string
  position: [number, number, number]
  size: [number, number]
}

export const departments: Department[] = [
  { id: 'ceo', label: 'CEO 战略办公室', color: '#c8d5df', position: [-8.2, 0.08, -5.1], size: [5.6, 4.7] },
  { id: 'situation', label: '态势感知', color: '#70d9e8', position: [-1.8, 0.08, -5.2], size: [6.2, 4.5] },
  { id: 'portrait', label: '人物刻画', color: '#b998ef', position: [5.5, 0.08, -5.1], size: [6.2, 4.6] },
  { id: 'institution', label: '机构调研', color: '#f0c45e', position: [-6.8, 0.08, 1.6], size: [7.2, 5.2] },
  { id: 'kreport', label: 'K报研究', color: '#fa8a7e', position: [2.5, 0.08, 1.5], size: [7.4, 5.2] },
  { id: 'qa', label: '证据质检', color: '#70d5a6', position: [8.1, 0.08, 4.9], size: [4.8, 4.0] },
]

export const agents: Agent[] = [
  {
    id: 'proma', name: 'Proma', role: '运营总管', department: 'dispatch', departmentName: '运行调度',
    task: '分解 CEO 指令，调度 Skill 与临时 Subagent。', phase: '全局编排 · 5 个任务运行中', progress: 68,
    color: '#5ed6a1', position: [0.15, 0.16, 0.2], pose: 'stand', model: 'Codex · 高推理',
    tools: ['Proma Gateway', '任务树', '审计日志'],
  },
  {
    id: 'lin', name: 'Owen Grant', role: 'Skill Lead', department: 'situation', departmentName: '态势感知',
    task: '汇总欧洲涉华公开信号并拆分核验任务。', phase: '信号筛选 12/18', progress: 67,
    color: '#49cce4', position: [-3.0, 0.16, -4.7], pose: 'sit', model: 'GPT · 最高档',
    tools: ['WorldMonitor', 'Firecrawl', '证据冻结'],
  },
  {
    id: 'yu', name: 'Riley Shaw', role: '本地语种采集', department: 'situation', departmentName: '态势感知',
    task: '核对欧盟及成员国政策原文与发布日期。', phase: '原文采集 6/9', progress: 66,
    color: '#49cce4', position: [-0.6, 0.16, -5.1], pose: 'sit', model: 'GPT · 高推理',
    tools: ['Firecrawl', '浏览器核验', '截图'],
  },
  {
    id: 'song', name: 'Mason Cole', role: 'Skill Lead', department: 'portrait', departmentName: '人物刻画',
    task: '统筹人物公开履历、关系网络与争议核验。', phase: '身份主线已锁定', progress: 54,
    color: '#a983e8', position: [4.3, 0.16, -4.7], pose: 'sit', model: 'GPT · 最高档',
    tools: ['LinkedIn', 'Aliens Eye', 'X-Ray'],
  },
  {
    id: 'han', name: 'Avery Blake', role: '身份核验', department: 'portrait', departmentName: '人物刻画',
    task: '交叉验证身份、履历与公开账号归属。', phase: '交叉核验 7/10', progress: 70,
    color: '#a983e8', position: [7.65, 0.16, -3.75], pose: 'stand', facing: -Math.PI * 0.72, model: 'GPT · 高推理',
    tools: ['公开档案', '社媒核验', '证据截图'],
  },
  {
    id: 'gu', name: 'Nolan Hayes', role: 'Skill Lead', department: 'institution', departmentName: '机构调研',
    task: '梳理机构治理、资金、人员与项目网络。', phase: '治理证据 5/8', progress: 62,
    color: '#e8b743', position: [-8.2, 0.16, 1.4], pose: 'sit', model: 'GPT · 最高档',
    tools: ['年报', '登记文件', '项目图谱'],
  },
  {
    id: 'he', name: 'Morgan Price', role: '资金与项目', department: 'institution', departmentName: '机构调研',
    task: '核验年报、资助合同和项目清单。', phase: '原始文件比对', progress: 49,
    color: '#e8b743', position: [-5.4, 0.16, 2.1], pose: 'sit', model: 'GPT · 高推理',
    tools: ['财务文件', '合同核验', '来源追踪'],
  },
  {
    id: 'qin', name: 'Ethan Brooks', role: 'Skill Lead', department: 'kreport', departmentName: 'K报研究',
    task: '冻结证据并生成单一标题与证据化大纲。', phase: '大纲等待 CEO 裁决', progress: 74,
    color: '#f27669', position: [1.1, 0.16, 1.5], pose: 'sit', model: 'GLM · 最高档',
    tools: ['证据表', '大纲门禁', 'Word脚注'],
  },
  {
    id: 'luo', name: 'Casey Moore', role: '政策原文', department: 'kreport', departmentName: 'K报研究',
    task: '追踪政策原文、适用边界与生效日期。', phase: '原文采集 7/9', progress: 78,
    color: '#f27669', position: [4.2, 0.16, 1.3], pose: 'sit', model: 'GPT · 高推理',
    tools: ['政策库', '网页快照', '脚注清单'],
  },
  {
    id: 'wen', name: 'Quinn Stone', role: '反向证据', department: 'qa', departmentName: '证据质检',
    task: '查找反例、冲突数据和失效链接。', phase: 'X-Ray · 返查 2 项', progress: 81,
    color: '#5ccf98', position: [8.35, 0.16, 6.25], pose: 'stand', facing: -Math.PI * 0.82, model: 'GPT · 最高档',
    tools: ['X-Ray', '链接复核', '冲突证据'],
  },
  {
    id: 'tang', name: 'Aldric Vane', role: '参谋助手', department: 'qa', departmentName: '参谋支持',
    task: '承接 CEO 问询，跨线参谋与研判支持。', phase: '待命 · 承接 CEO 问询', progress: 88,
    color: '#5ccf98', position: [9.1, 0.16, 4.2], pose: 'walk', model: 'GPT · 最高档',
    tools: ['跨线研判', '问询承接', '审计摘要'],
  },
]

export const departmentNav: Array<{ id: DepartmentId; label: string }> = [
  { id: 'ceo', label: 'CEO办公室' },
  { id: 'situation', label: '态势感知' },
  { id: 'portrait', label: '人物刻画' },
  { id: 'institution', label: '机构调研' },
  { id: 'kreport', label: 'K报研究' },
  { id: 'dispatch', label: '运行监控' },
  { id: 'qa', label: '证据质检' },
]

export const focusTargets: Record<DepartmentId, { target: [number, number, number]; position: [number, number, number]; zoom: number }> = {
  overview: { target: [0, 0, 0], position: [20, 18, 20], zoom: 46 },
  ceo: { target: [-8.2, 0.4, -5.1], position: [1.0, 9.4, 4.1], zoom: 76 },
  situation: { target: [-1.8, 0.4, -5.2], position: [7.4, 9.5, 4.0], zoom: 73 },
  portrait: { target: [5.5, 0.4, -5.1], position: [14.7, 9.5, 4.1], zoom: 73 },
  institution: { target: [-6.8, 0.4, 1.6], position: [2.4, 9.6, 10.8], zoom: 70 },
  kreport: { target: [2.5, 0.4, 1.5], position: [11.7, 9.6, 10.7], zoom: 70 },
  dispatch: { target: [0, 0.6, 0], position: [8.3, 8.8, 8.3], zoom: 82 },
  qa: { target: [8.1, 0.4, 4.9], position: [16.5, 8.7, 13.3], zoom: 84 },
}
