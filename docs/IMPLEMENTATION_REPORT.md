# Proma 3D 办公园区实施报告

## 已完成

| 门禁 | 结果 |
|---|---|
| UI 灰模布局 | 10 个工作区、中央调度中枢、跨 Skill 会议桌、园区环路、树木、路灯与城市轮廓已落地 |
| 数据与路径 | 10 区生成55个唯一可见工位（CEO单桌，其余9区各6席）；CEO旧槽位1–5保留为不可见`instanceId`空洞；配置包含语义锚点、占用和A*避障路径 |
| Blender 样板 | 交付 `campus_shell / workstation_kit / environment_kit / agent_base / hero_props`、`.blend` 母版、源 GLB 与优化 GLB |
| R3F 接入 | 聚焦区加载 Meshopt GLB；人物骨骼安全克隆；6 套工位按部件共享实例；GLB 加载或解析失败时保留程序化回退 |
| 人物与镜头 | 座席、屏幕、双手、站立、接近与镜头锚点统一矩阵计算；360° 环绕、缩放、平移、聚焦、中断和复位已实测 |
| Liquid Glass | 恰好 4 个根级玻璃；昼夜与背景复杂度加深；正文内容面近不透明；hover 反光只作用当前根容器 |
| HUD 与适配 | 响应式导航、左右抽屉、Agent 百分比进度、看板、WorldMonitor、终端、CEO 裁决、会议、运维与空席入口已完成 |
| 可访问性 | 下拉键盘导航、Escape、模态焦点陷阱、焦点环、减少动画、减少透明和无滤镜回退已实现 |
| 交付门禁 | 25 项单元测试、TypeScript、生产构建、源码 QA、fallback QA、资产预算与 SHA-256 QA 均通过 |

## 运维区六席

六套工位依次映射：系统健康、运行日志、故障响应、发布配置、安全审计、备份归档。当前只安排运维负责人和运行工程师两名模拟 Agent，其余四席为可创建空席。

## 模拟适配器边界

`src/adapters/promaAdapter.ts` 定义同源 HTTP 适配器与 mock 实现。当前所有指令、任务进度、告警和审批均为前端模拟；没有启动 Proma/Hermes 任务，没有读取生产密钥，也没有修改 Proma 私有会话文件。WorldMonitor 只标记为候选监测信号，不升级为报告证据。

## 资产与建模边界

Blender 人物样板目前是 18 骨刚性低多边形分件，而不是单一加权 `SkinnedMesh`。它已经满足朝向、七段动画、无 root motion 和骨骼安全克隆验收，且 `ROOT_AGENT_VISUAL / RIG_AGENT_BASE / ANCHOR_* / clip names` 已锁定；下一轮若追求更细腻肩肘形变，可在不改前端数据接口的情况下替换成单一加权网格。

全园区总览使用共享程序化 LOD，以保证首屏和失败回退稳定；10 个工作区进入聚焦态时都会切换到 Blender 精模工位，并在该区存在 Agent 时切换到 Blender 骨骼人物。人物刻画与 CEO 是本轮留存截图的两个人工验收样板。完整园区预览通过独立开关加载staging环境、55席家具、部门家具与v51人物；任一层失败都会回退，不覆盖正式资产。

## 主要入口

- `src/config/`：工作区、工位、Agent、路径、相机与画质配置。
- `src/components/SpatialCampus.tsx`：Canvas、相机、质量策略和运行时诊断。
- `src/components/scene/BlenderAssets.tsx`：GLB、骨骼克隆与聚焦工位批次。
- `src/components/HudShell.tsx`：Liquid Glass HUD、抽屉、模态和模拟操作。
- `blender/generate_proma_assets.py`：确定性 Blender 源资产生成器。
- `scripts/assets/` 与 `scripts/qa/`：构建、优化、验证、清单与门禁。
