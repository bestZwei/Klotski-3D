<div align="center">
  <img src="public/logo.png" alt="Klotski-3D logo" width="220" />
</div>

# Klotski-3D · 滑块突围

> 经典华容道玩法的立体空间解谜：移动方块，把红色目标方块推出出口。支持经典与重力两种模式，内置教学关和种子随机挑战。

![CI](https://github.com/bestzwei/Klotski-3D/actions/workflows/ci.yml/badge.svg)

## 特性

- **两种玩法模式**
  - 经典模式：6 向自由滑动，还原华容道精髓
  - 重力模式：方块受重力影响沉降，移动策略完全不同
- **关卡引擎**
  - 内置精选关卡（含教程路径）
  - 种子化随机生成：6 位种子码可分享、可复现，按简单/中等/困难校准难度
- **智能辅助**
  - Web Worker 后台求解：精确 BFS 解 + A\* 兜底，永不卡主线程
  - 提示（Hint）、撤销（Undo）、最优步数（Par）与最佳记录
- **3D 视图工具**
  - 等轴/正视/侧视/俯视/仰视相机预设
  - 爆炸拆解视图、分层切片、透视（X-Ray）模式
- **工程与体验**
  - TypeScript `strict` 模式，零 `any`
  - Vitest 单元测试覆盖核心引擎（求解器、生成器、关卡合法性回放、难度阶梯）与 UI 纯逻辑（星级、教学路径）
  - Playwright 冒烟测试
  - 中/英文切换，完整 aria 无障碍支持，移动端适配

## 快速开始

```bash
npm install
npm run dev        # 开发服务器
```

## 命令

| 命令                     | 说明                                                                       |
| ------------------------ | -------------------------------------------------------------------------- |
| `npm run dev`            | 启动 Vite 开发服务器                                                       |
| `npm run build`          | 生产构建（输出到 `dist/`）                                                 |
| `npm run preview`        | 预览生产构建                                                               |
| `npm test`               | 运行 Vitest 单元测试                                                       |
| `npm run typecheck`      | TypeScript 严格类型检查                                                    |
| `npm run lint`           | ESLint 检查                                                                |
| `npm run format`         | Prettier 格式化（`format:check` 仅校验）                                   |
| `npm run test:stress`    | 生成器 1000 种子压力测试（`STRESS=1` 时包含在 `npm test`）                 |
| `npm run test:e2e`       | 构建 + Playwright 浏览器冒烟测试                                           |
| `npm run extract:levels` | 从 `Klotski-3D.html` 提取关卡数据，重新生成 `src/core/levels.generated.ts` |

## 项目结构

```
├── index.html              # 应用外壳（HUD / 设置面板 / 弹窗，纯 DOM+CSS）
├── src/
│   ├── main.ts             # 入口（过渡期指向 legacy）
│   ├── core/               # 纯逻辑核心：类型 / 物理规则 / 求解器 / 生成器 / 关卡
│   ├── worker/             # Web Worker 封装（求解、生成）
│   ├── ui/                 # 表现层模块：geometry / selects / i18n / storage / audio（持续拆分中）
│   └── legacy/             # 表现层主体（渲染、输入 —— 待迁移至 src/ui）
├── tests/                  # Vitest 单元测试（含求解器最优性的独立 oracle 交叉验证）
├── tools/                  # 压测 / 关卡提取 / e2e 冒烟脚本
├── docs/ALGORITHMS.md      # 算法原理与"原理→测试"映射
└── Klotski-3D.html         # 单文件独立版（零依赖直接双击打开；亦是关卡数据源头）
```

### 架构说明

- **`src/core`** 与表现层完全解耦：`physics.ts` 定义 3D 网格上的碰撞与 6 向移动/重力沉降规则；`solver.ts` 使用 TypedArray 状态池 + BigInt 规范化键（同形块排序去重）做严格 BFS，超时切换加权 A\*；`generator.ts` 用 FNV-1a + mulberry32 从种子随机游走构造关卡，并以精确 BFS 校准 par。
- **求解与生成都运行在 Web Worker**（`src/worker/`），UI 线程只做渲染与交互。
- `src/legacy/game.js` 目前承载全部表现层逻辑，正在逐步迁移到 `src/ui/`（详见 CONTRIBUTING 路线）。

## 路线图

- [x] 关卡数据单一事实源化（移除 legacy 内嵌副本与旧版生成器/求解器死代码）
- [x] geometry / selects / i18n / storage / audio 拆分至 `src/ui/`
- [x] ESLint + Prettier + husky pre-commit（lint-staged）
- [x] GitHub Pages 自动发布（push main 即部署）
- [ ] 表现层拆分：`legacy/game.js` 剩余部分 → `src/ui/`（renderer / input / game-state，需先收拢共享状态）

## 部署

推送到 `main` 后，[deploy 工作流](./.github/workflows/deploy.yml) 会自动构建并发布到 GitHub Pages（地址 `https://<user>.github.io/<repo>/`）。首次使用需在仓库 **Settings → Pages** 将 Source 设为 **GitHub Actions**。

## 许可证

[Apache-2.0](./LICENSE)
