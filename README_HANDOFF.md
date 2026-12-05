# 琼关智算 · 海南自贸港加工增值免关税测算工作台（T001）— AI 交接说明

> 给接手优化的 AI 工具 / 开发者：请先完整阅读本文件，再动代码。

## 1. 项目背景

- **赛事**：上岛计划 CodeLand · 海南自贸港 AI 黑客马拉松（2026-12-04 ~ 12-06）
- **队伍**：登岛海霸王；**命题**：`T001` 这批货卖到内地，能不能免关税？
- **赛道**：自贸港真实业务；**评分**：完成度 40 / 创新性 20 / 实用性 20 / 产业价值 20
- **题面**：给一家虚构海南鼓励类产业企业的进口料件、境内采购料件和内销价格，算出加工增值率，判断能否免进口关税；不达标的，算出离 30% 还差多少（提价或压低料件采购价）。
- **交付形态**：单个 HTML 文件，**100% 离线零依赖**；可选填入 API Key 开启 AI 增强。

## 2. 目录结构

```
hainan-t001-assistant/
├── dist/index.html            # ★ 最终交付物（构建产物，勿手改）
├── src/
│   ├── template.html          # 页面骨架（含两个内联占位符）
│   ├── styles.css             # 设计系统（深海蓝 + 语义状态色 + 打印样式）
│   ├── engine.js              # ★ BigInt 定点计算与合规规则引擎（纯函数，可在 Node 中运行）
│   ├── ai_assistant.js        # 离线政策检索 + 可选大模型（DeepSeek / OpenAI 兼容接口）
│   ├── ui/                    # 前端模块（按此顺序内联）：core → workbench → benefit → reference → batch_audit → main
│   └── data/kb_data.js        # 离线知识库（由脚本生成，勿手改）
├── scripts/
│   ├── extract_kb.py          # 从 materials/ 生成 src/data/kb_data.js（预设案例也在此定义）
│   └── build_singlefile.py    # 把 src/ 内联打包成 dist/index.html
├── tests/test_engine.js       # 24 项断言（官方 P1–P4、临界值、三税对账、条件三态、收益对比、累计计算）
├── tests/smoke_browser.py     # 浏览器冒烟测试（无头 Chromium 打开 dist/index.html，检查无报错、结论已渲染）
├── materials/hainan-ftp-tax-assistant-kb/   # 主办方配套包 + 已整理的政策库原始资料
└── package.json
```

## 3. 常用命令（Node ≥ 18，Python ≥ 3.10）

```bash
npm run kb      # 重新生成知识库（修改预设案例/法条后执行）
npm test        # 运行引擎测试（必须 24/24 通过）
npm run smoke   # 浏览器冒烟测试（需 Python playwright）
npm run build   # 打包 dist/index.html
npm run all     # kb + test + build + smoke
```

**修改流程**：改 `src/` 或 `scripts/extract_kb.py` → `npm run all` → 双击 `dist/index.html` 检查。

## 4. 核心业务规则（不可违背的红线）

1. **公式**（海关总署公告 2025 年第 158 号第四条）：
   `增值率 = (内销价 − Σ进口料件 − Σ有效境内料件) ÷ (Σ进口料件 + Σ有效境内料件)`，≥ 30% 为比例达标。
   - 进口料件：含运抵境内起卸前的运保费（CIF），外币按海关计征汇率折算；
   - 境内料件：**不含国内增值税的到厂价**，不含运抵仓库前的运保费；
   - 经认定的海南自产货物（琼府办〔2025〕34 号）可从境内料件中扣除。
2. **不得先四舍五入再判定**：引擎用 `10 × 内销价 ≥ 13 × 分母` 做精确比较。官方 P2（46.28 → 30.00%）达标，P3（46.27 → 29.97%）不达标。
3. **双层结论必须分开**：「比例是否 ≥ 30%」和「是否满足其他免税条件」分开输出。比例达到 30% 不等于一定免税；微小加工（贴标、换包装等）、四类措施、非鼓励类、未备案、资料不全都会被拦下。
4. **免的只是进口关税**：进口环节增值税、消费税仍要照章缴纳。
5. **资料不足就不下结论**：缺少内销价时返回 `INCOMPLETE`（参照官方的椰浆粉案例）。
5a. **条件不默认满足**：鼓励类、备案、微小加工、四类措施四项为三态，未确认为 `null`，比例达标时返回 `PENDING`。
5b. **未达标补税口径**：按财关税〔2025〕12 号第二条“按进口料件补缴”；收益对比中海南路线未达标时关税与内地路线相同。
6. **AI 不做计算**：LLM 只负责文本抽取和政策解释，所有数字都由 `engine.js` 计算。
7. **合规展示**：演示企业和数据要标注"虚构数据"；结论要附政策文号；不构成报关或税务意见。

## 5. 引擎 API（engine.js → `window.HainanEngine` / `module.exports`）

- `evaluateScenario(input, kb)` → `{ totals, ratio, gaps, chainResult, compliance, verdict, taxes, routeComparison, actionChecklist }`
  - `verdict.status` ∈ `PASS | PENDING | RATIO_FAIL | COMPLIANCE_FAIL | BOTH_FAIL | INCOMPLETE`
  - `input.routeOptions` = `{ otherCost, citHainanOn, citRateHainan, citRateMainland }`；`importItems[].fromUpstream` 标记累计计算中由上游进口的料件
  - 所有金额都是放大 10^12 的 `BigInt`，展示时用 `formatScaled(v, dp)` 或 `formatMoneyDisplay`
- `searchTariffCatalog(query, kb)`：离线查询 13 号文 2,323 项清单，并按 HS 前 4 位提示关税配额风险
- `calcImportTaxesAdValorem(...)`：进口三税（海关总署令第 272 号），已与资料包 `verify_tax_calc.py` 逐分对账
- `evaluateBatchRows(rows, kb)`、`parseCsvText(text)`、`parseTextLocally(text)`

输入结构可参考 `scripts/extract_kb.py` 中的 `preset_scenarios`。

## 6. 功能（v1.2）

| 视图 | 内容 |
|---|---|
| 测算与结论 | 案例分组选择、申报单式录入、其他条件三态（满足／待确认／不满足）、验讫章式结论、30% 刻度尺、两层结论、差距测算与试算、海南自产与累计计算两条达标路径、收益摘要 |
| 收益对比 | 同一批货“海南加工后内销” vs “料件直接进内地加工”：关税收益（税前、税后）、可选海南 15% 企业所得税、计税基础口径切换、假设说明 |
| 办理清单与政策依据 | 按结果生成的办理步骤、征税清单 2,323 项离线查询、条文库、尚未确认的口径 |
| 批量测算 | KPI、筛选、CSV 导入／模板／导出、载入单票；缺少条件列按待确认处理 |
| 核验与底稿 | P1–P4 现场复算对照、官方统计、A4 底稿（含收益对比） |
| 政策助手 | 文字识别填入、离线条文问答；可选接入大模型（密钥仅存本机） |

预设案例：P1–P4（官方练习表）、D1–D5（虚构企业）、D6（椰浆粉资料不足）。

## 7. 已知问题与后续方向

- 四类措施仅按编码前 4 位提示关税配额，贸易救济须按原产国、日期动态核查。
- 多批料件混用与分批内销的成本分摊（G-008）未建模。
- 达标后进口环节增值税、消费税计税基础（G-009）、署税函〔2025〕81 号（G-001）待官方确认；工具已默认按进口料件并标注假设，不得写成确定结论。
- 鼓励类目录只收录代表分类，未收录全部条目。
- 收益对比只比较税负，不含运输、资金成本；内地路线按一般贸易进口计算。

## 8. 关键资料索引（materials/hainan-ftp-tax-assistant-kb/）

- 题面与赛事规则：`00_contest_baseline/`（含 T001 官方配套包：规则摘录、真实案例、练习表）
- 158 号公告整理：`01_policy_library/01_核心层/S-003_*.md`
- 海口海关 6 号公告：`01_policy_library/01_核心层/S-004_*.md`
- 四类措施、分批出岛、海南自产：`01_policy_library/02_支撑层/S-014_至_S-016_*.md`
- 13 号文清单 CSV：`02_tariff_and_lists/2026_window/s002_taxable_list_8digit.csv`
- 缺口复核清单：`04_deliverables/08_缺口冲突与复核清单.csv`
- 官方复算脚本：`05_verification_scripts/verify_tax_calc.py`

> 注：`materials/` 中部分文档内的绝对路径指向原作者的电脑，仅供参考，不影响构建。

## v2.0（智能测算）补充

- 新增“智能测算”对话页（默认首页）：`src/agent_core.js`（识别、追问、意图、分享串，可在 Node 测试）+ `src/ui/agent.js`（对话界面与右侧实时结论）。
- `src/ai_assistant.js` 改为 DeepSeek / OpenAI 兼容接口：JSON 模式识别、基于本地条文的问答、结论讲解、连接测试；25 秒超时，失败自动回落本地规则。
- 密钥只存浏览器 localStorage（键名 `qgzs_llm_cfg_v2`），不入库。
- 测试：`tests/test_agent.js` 10 项；`npm test` 合计 34 项。
- 发布：构建同时输出 `docs/index.html`，GitHub Pages 从 `main` 分支 `/docs` 目录发布。
- 公开仓库不含 `materials/`（赛事资料与媒体原文），`extract_kb.py` 在缺少资料时跳过并沿用已生成的知识库。
