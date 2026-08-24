# P Floor

可部署的 React/R3F 低多边形 AI 公司园区：10 个工作区、55 套可见工位（CEO单桌，其余9区各6席）、中央调度中庭、正交 360° 镜头、Agent 状态 HUD 和 Blender 精模样板。当前版本只使用模拟任务状态，尚未连接真实 Hermes。

## 运行

```bash
npm install
npm run dev
```

生产构建：

```bash
npm run build
npm run preview
```

完整门禁：

```bash
npm run verify
```

本地完整园区候选预览（不替换`public/assets/3d`正式资产）：

```text
http://127.0.0.1:4173/?campusPreview=full-campus
```

也可设置`VITE_PROMA_FULL_CAMPUS_PREVIEW=1`默认进入候选模式，或用`VITE_PROMA_PREVIEW_ASSET_BASE_URL`指向等价的staging/CDN根目录。环境、家具、部门道具与人物四层均先通过SHA清单授权，加载失败时各自回退。

## 当前实现

- 配置驱动的 `4–2–4 + 中央中庭`：CEO 单桌，其余9区使用统一2×3模板，共55个可见工位。
- 可审计路点图与 A* 路径；Agent 位置来自工位与锚点矩阵，不保存手写世界坐标。
- 鼠标滚轮缩放、左键 360° 环绕、右键平移、总览/工作区/人物镜头和可靠复位。
- Blender 5.2 源文件、5 类 GLB 母版、Meshopt 网页版、Khronos 校验与 SHA-256 清单。
- 总览使用共享实例；聚焦区按 GLB 部件批量实例化可见精模工位（CEO 1 席、其余区 6 席），并骨骼安全克隆人物。
- 顶栏、人员栏、Agent 栏、指令台恰好 4 个 Liquid Glass 根容器；内容面不重复模糊。
- 看板、WorldMonitor、终端、CEO 裁决、会议、运维和空席模态；完整键盘与 Escape 行为。
- 1280×720 抽屉式布局；小于 1280×720 时不创建 Canvas，改为 10 区只读清单。
- `prefers-reduced-motion`、`prefers-reduced-transparency` 与无 `backdrop-filter` 回退。
- 完整 3D 和 HUD 使用动态导入，小屏只读页面不下载并解析完整场景模块。

## 人物坐标约束

人物外层 `AvatarRoot` 只负责世界位置与路径移动；内层 `ROOT_AGENT_VISUAL` 只负责姿态和片段动画。镜头操作只修改相机与 OrbitControls，不缩放或平移世界根节点。

当前 v51 人物候选为18骨、单一加权`SkinnedMesh`和单材质，带 `Idle / Walk / Sit / Type / Talk / SitDown / StandUp` 七段无root motion动画。完整园区预览中三名巡游人员共用审计路径；默认仅Avery Blake执行完整起坐—行走—回坐周期。

## 后端边界

UI 当前使用模拟状态。生产接入采用同源适配器：

```text
V3 UI → /api/adapter/* → Hermes API Server
                         → WorldMonitor REST
```

浏览器不直接持有 Hermes 或 WorldMonitor 密钥，也不写入 Proma 私有会话文件。

## 交付与验收

- [实施报告](docs/IMPLEMENTATION_REPORT.md)
- [性能报告](docs/PERFORMANCE_REPORT.md)
- [资产管线](docs/ASSET_PIPELINE.md)
- [QA 门禁](docs/QA.md)
- [固定工具链](docs/TOOLCHAIN.md)
