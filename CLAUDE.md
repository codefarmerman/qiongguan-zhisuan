# CLAUDE.md · 琼关智算（CodeLand T001）项目规则

本文件供 Claude Code 在本仓库工作时读取。改动前先读完本文件和 `开发文档/手机版实现规格.md`。

## 项目是什么

海南自贸港“加工增值 30% 免征进口关税”测算工具，参赛作品（上岛计划 CodeLand 首届 AI 黑客马拉松，命题 T001，队伍“登岛海霸王”）。单文件离线 HTML，电脑与手机同一套代码；手机打开自动切换为 App 式布局。

- 线上地址：<https://codefarmerman.github.io/qiongguan-zhisuan/>（手机演示版：`/mobile.html`）
- 发布方式：GitHub Pages，`main` 分支 `/docs` 目录
- 运行环境：Node 18+、Python 3.10+；浏览器冒烟测试可选 Playwright

## 常用命令

```bash
npm run all     # 生成知识库（无原始资料则跳过）→ 59 项测试 → 打包 → 浏览器冒烟测试
npm test        # 计算引擎 34 项 + 智能测算 25 项
npm run build   # 生成 dist/index.html、dist/mobile.html，并同步到 docs/
npm run smoke   # 电脑版 + 手机版冒烟测试（需 Playwright；SMOKE_REQUIRED=1 时缺失即失败）
```

Windows 下直接用上面的 npm 命令即可，`scripts/py.js` 会自动找 `python` / `py` / `python3`。

## 目录

| 路径 | 作用 |
|---|---|
| `src/engine.js` | 计算引擎（BigInt 定点）：增值率、差距、条件三态、税费、收益对比、批量 |
| `src/agent_core.js` | 智能测算核心：本地规则识别、字段校验、追问顺序、意图、分享串；可在 Node 测试 |
| `src/ai_assistant.js` | 大模型接入（DeepSeek / OpenAI 兼容）：JSON 识别、条文问答、讲解、连接测试 |
| `src/ui/core.js` | 公共状态与格式化；手机布局开关（`html.m` / `html.framed`） |
| `src/ui/agent.js` | 智能测算对话页、结论条、结论抽屉、二维码分享 |
| `src/ui/workbench.js` | 逐项测算（表单）、刻度尺 `rulerSvg(res, compact)` |
| `src/ui/benefit.js` `reference.js` `batch_audit.js` | 收益对比、办理清单与政策、批量测算与底稿 |
| `src/ui/main.js` | 重算、视图切换（同步 `html[data-view]`）、事件、模型设置 |
| `src/styles.css` | 全部样式；手机版规则集中在“手机版（App 式布局）”一节，全部以 `html.m` 开头 |
| `src/template.html` | 页面骨架 |
| `src/data/kb_data.js` | 生成的离线知识库（政策要点、2,323 项征税清单、预设案例），勿手改 |
| `src/vendor/qrcode.js` | 第三方二维码库（MIT） |
| `scripts/build_singlefile.py` | 内联打包；同时生成手机演示版 `mobile.html` |
| `docs/` | GitHub Pages 发布目录，由构建生成，勿手改 |

`dist/` 和 `docs/` 都是构建产物，改源码后必须 `npm run build` 再提交。

## 不可违反的规则

1. **AI 不算数。** 所有金额、比例、结论只能由 `engine.js` 计算；大模型只做识别（输出经 `normalizeExtraction` 校验）和解释，提示词里禁止模型自行计算。不得新增让模型生成数字的路径。
2. **密钥不入库。** DeepSeek 等密钥只存浏览器 localStorage（键 `qgzs_llm_cfg_v2`）。任何文件、提交信息、测试、日志里都不得出现真实密钥。提交前执行 `git grep -nE "sk-[0-9a-f]{20,}"`，必须无结果。
3. **原始资料不公开。** `materials/`（赛事资料、媒体原文）在 `.gitignore` 中，不得提交。
4. **口径不随意改。** 判定用未舍入精确值；未确认的条件为“待确认”，不得默认满足；达标后进口环节税默认按进口料件计算。改动这些须同步更新测试和 `README.md` 的口径表。
5. **改了要测。** 提交前 `npm run all` 必须全部通过；改界面要在 390×844 和 1280×800 两种尺寸下看过。
6. **文字规范。** 界面文字用简体中文、全角中文标点（“”、（）、：、，），数字和百分号用半角；不用表情符号和口号式措辞；演示数据须标“虚构数据”。

## 手机版要点（详见规格）

- 启用：窄屏（≤640px）或 `window.QG_FORCE_MOBILE = true` 时 `<html>` 加 `m`；强制且宽屏时再加 `framed`（画手机外框）。
- 手机规则一律写在 `html.m ...` 选择器下，不要写进 `@media`，否则手机演示版（宽屏 + 外框）不生效。
- App 外壳：`body` 纵向 flex，`.masthead` 为 `display: contents`，`.page` 是唯一滚动区，`.tabbar` 在底部（非 fixed）。
- 防横向溢出：flex/grid 子项加 `min-width: 0`；对话区 `.chat` 用 `flex: 1 1 0; min-height: 0`。
