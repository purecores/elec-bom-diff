# ElecBOM Diff Studio

自动化产线电气 BOM 对比工作台，专为对比 **SAP VC 选配层级 BOM** 与 **EPLAN P8 Location 导入 BOM** 而设计，部署于 **Cloudflare Workers + Static Assets**。

## 核心解决的工程问题

在自动化产线电气设计中，同一机型（如 `RS-I C4 CONTROL`）在 SAP 中常存在两种截然不同的电气 BOM 构建方式：

1. **VC 选配清单方式（示例订单 `20557599 / 2001`）**：依据订单配置在 VC 清单（如 `RS-X-Beckhoff`）筛选 3 层级 S 号，再添加至固定 2 层级框架 S 号下。导出 BOM 包含多层嵌套 S 号与底层物料，例如机架辅材放入 `I031RS0001`，操作箱附件放入 `E_0472X`/`E_0473X`。
2. **EPLAN P8 图纸导入方式（示例订单 `20577407 / 2001`）**：图纸元器件标注物料号或套件 S 号（如 `111537716` 继电器套装、`851054228` 旋钮开关套装）及数量，按 Location（`+0400X` / `+0451X` / `+0441X` / `+0471X`）过滤后经 SAP 插件直接导入对应 2 层级组。

传统逐行 Excel 对比会因层级深度不同、S 号拆分方式不同以及 2 层级归属组不同产生大量误报。本工具提供：

- **SAP CS12 展开数量精准识别**：遵循 SAP 导出语义（F 列 `Comp. Qty (CUn)` 已为展开后总数量），避免重复乘算。
- **三种对比算法模式**：
  - `全机底层物料汇总`：将嵌套 S 号全部展开至底层物料并跨分支合并，自动区分 **完全一致**、**跨组一致（总量相同但 2 层级组转移）**、**数量差异**、**仅 BOM A**、**仅 BOM B**。
  - `按 2 层级组独立对比`：严格按 `(2层级组, 物料号)` 对照每个电气柜/机架/操作箱分组差异。
  - `共享套件 S 号合并`：自动识别两份 BOM 共有的套件 S 号（如 `111537716 RELAY SYSTEM 16A/1CO`、`851054228 SWITCH -3SB6/3WAY/2NO`），按整套合并对比。
- **核心器件分级过滤**：自动区分 **核心器件（控制面板、PLC 模块、开关、按钮、继电器、变频器）**、**端子接插件**、**线缆线束** 与 **辅材标识**，快速锁定真实硬件差异（例如 `851165876 CONTROL PANEL B550/H760/T4` 操作箱面板差异与 `851159383 MODULE 8DO` 数量差异）。
- **SAP 行号与 S 号路径溯源**：点击任意差异行即可展开两侧 BOM 的原始 Excel 行号、层级、2 层级组及完整父级 S 号链路。
- **VC 选配清单核对 & 1:1 呆滞料替代规则**：支持解析带 Excel 筛选隐藏状态的 VC 工作表，核对 3 层级 S 号选配一致性，并自动提取/管理 1:1 替代物料规则。
- **多表报告导出**：支持浏览器本地导出多工作表 `.xlsx` 差异报告，以及经由 Cloudflare Worker `/api/export/csv` 导出带 UTF-8 BOM 的 `.csv` 报表。

## RS 机型电气 2 层级框架

| 2 层级 S 号 | 对应 EPLAN Location | 职责说明 |
| --- | --- | --- |
| `E031RS0001` | `+0400X` | 机架电气组件（传感器、按钮、接线盒等） |
| `I031RS0001` | `+0400X (辅材)` | 机架电气辅材与线缆 |
| `E_0451X` | `+0451X` | RS 主电气柜（PLC、电源、变频器、继电器、端子等） |
| `E_0441X` | `+0441X` | 接口模块、特殊选配或辅材 |
| `E_0471X` | `+0471X` | RS 操作箱（控制面板、按钮指示灯、操作箱端子等） |
| `E_0472X` / `E_0473X` | `+0472X` / `+0473X` | 可选附加操作盒与安装辅材 |
| `E031RS00LP` | `Site` | 现场散件 / 未装配电气件 |

## 技术架构

- **前端**：React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + SheetJS (`xlsx`)
- **边缘后端与静态托管**：Cloudflare Workers + Workers Static Assets (`wrangler.jsonc`)
- **共享领域引擎**：`shared/bomEngine.ts`（零 DOM 依赖，同时运行于浏览器与 Cloudflare Workers）
- **Worker API 接口**：
  - `GET /api/health` — 运行状态检查
  - `GET /api/samples` — 内置 RS-I C4 CONTROL 示例数据包（`20557599` vs `20577407` + `RS-X-Beckhoff`）
  - `GET /api/samples/diff?mode=global-leaf&scope=electrical` — 实时计算示例对比结果
  - `POST /api/compare` — 接收两份结构化 BOM JSON 并返回完整对比结果
  - `POST /api/export/csv` — 生成带 BOM 头的 UTF-8 CSV 差异报表

## 本地开发与部署

```bash
# 安装依赖
npm install

# 运行单元测试（基于 RS-I C4 真实示例校验）
npm test

# 启动前端开发服务器
npm run dev

# 启动 Cloudflare Workers 本地仿真
npm run cf:dev

# 构建并部署至 Cloudflare Workers + Static Assets
npm run cf:deploy
```
