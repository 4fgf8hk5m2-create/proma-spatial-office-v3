# Proma 3D办公园区验收

本目录的门禁只依赖Node.js内置模块，不要求修改`package.json`或安装新的npm包。默认检查源码契约、只读fallback、构建后的3D资产预算与SHA-256清单。

## 一键检查

先生成最新构建，再运行：

```bash
npm run build
node scripts/qa/run-qa.mjs
```

可分别执行：

```bash
node scripts/qa/check-source.mjs
node scripts/qa/check-fallback.mjs
node scripts/qa/check-assets.mjs --build dist
```

任一硬门禁失败都会返回非零退出码，适合接入CI。

## 源码门禁

`check-source.mjs`检查：

- 导出`WorkspaceId`、`WorkspaceConfig`、`WorkstationConfig`、`AgentAssignment`、`PathNode`、`PathEdge`和`SceneQuality`。
- 存在导出的`assert*`或`validate*`园区配置接口，并显式校验10个工作区、CEO单席、其余9区各6席和总计55个可见工位。
- 不按工位ID动态拼接GLB地址；源码GLB字面量超过20个会被视为疑似逐工位复制。
- 非`none`的`backdrop-filter`只能声明在`.liquid-glass-root`选择器上。标签、列表行、数据卡和正文内容面不得单独模糊。
- GSAP的`to/from/fromTo/set/quickTo`及已识别timeline不得使用`width`、`height`、`top`、`left`或`filter`，仅使用transform族、`opacity`和`autoAlpha`。

构建资产检查还会按SHA-256识别字节完全相同的重复GLB，避免把同一工位模型复制55份。

## 3D资产manifest

优化后的网页资产建议置于`public/assets/3d/`，然后生成清单：

```bash
node scripts/qa/generate-asset-manifest.mjs \
  --root public/assets/3d \
  --output public/assets/3d/3d-asset-manifest.json \
  --first-load campus_shell,workstation_kit,environment_kit/overview
```

`--first-load`接受逗号分隔的相对路径或目录前缀。省略时会保守地把全部资产标记为首屏资产。manifest包含每项的相对路径、原始字节数、SHA-256、`scope: "3d"`和布尔`firstLoad`；每次资产优化后必须重新生成。

Vite构建会将`public/`内容复制到`dist/`。`check-assets.mjs`在构建目录内验证：

- manifest条目不能越出构建目录，不能重复或漏掉已发现的GLB/GLTF/BIN/KTX2等3D资产。
- 文件字节数和SHA-256必须与manifest一致。
- 首屏3D资产不超过12 MiB（12,582,912字节）。
- 全部3D资产不超过30 MiB（31,457,280字节）。
- 构建中不得存在字节完全相同的重复GLB。

PNG/WebP等图片只有位于`3d`、`models`、`textures`或`environment`目录，或在manifest中标记`scope: "3d"`时，才计入3D预算。构建尚无3D文件时大小项为0，脚本会明确提示SHA-256清单尚未适用，不会声称已经验证资产清单。

## 可选浏览器冒烟测试

浏览器检查不属于无依赖硬门禁。若环境已有Playwright或Puppeteer，可先启动预览，再运行：

```bash
npm run preview
node scripts/qa/browser-smoke.mjs --url http://127.0.0.1:4173
```

它检查1280×720水平溢出、应用根节点、WebGL/Canvas或fallback入口及控制台错误。可用`--screenshot /absolute/path/qa.png`留存截图。未安装浏览器驱动时脚本输出`SKIP`并正常退出；CI若必须执行浏览器测试，追加`--require-browser`使缺少驱动变成失败。

## 只读fallback

`public/fallback/index.html`与`public/fallback/workspaces.json`提供低性能或无WebGL设备的独立只读视图。数据固定包含10个工作区、CEO单席、其余9区各6席、总计55个可见工位，不连接Proma/Hermes，也不接受指令。主程序可在能力检测失败时链接到`/fallback/`，或直接读取`/fallback/workspaces.json`复用同一份快照数据。

## 尚需人工或真实浏览器验证

静态脚本不能替代以下验收：

- M4 Pro 1440×900高档60fps与M1/Iris Xe 1280×720低档30fps。
- Safari和Chrome的360°环绕、缩放、平移、镜头中断与复位。
- GLB脚底、键盘手位、动画根漂移及Khronos Validator零错误。
- 日夜Liquid Glass对比度、减少动画、减少透明和无`backdrop-filter`视觉回退。

这些结果应记录设备、浏览器版本、构建哈希、采样方法和截图，不以主观“看起来流畅”代替性能证据。
