# 交付 Claude Code 执行说明：琼关智算 v2.1（含手机版）发布到 GitHub Pages

## 一、直接粘贴给 Claude Code 的任务指令

> 在 Windows 电脑上打开 Claude Code，把下面整段粘贴进去即可。项目压缩包应已下载到“下载”文件夹。

```text
请按以下要求完成“琼关智算”（CodeLand 黑客马拉松 T001 参赛作品，含手机版）的验证与发布，全程自主执行，遇到不可逆或涉及账号权限的异常再停下来问我。

1. 解压：把 %USERPROFILE%\Downloads\qiongguan-zhisuan.zip 解压到 %USERPROFILE%\GitHub项目\qiongguan-zhisuan（目录已存在且非空就先停下来问我）。进入该目录，先完整阅读 CLAUDE.md、开发文档\手机版实现规格.md、交付ClaudeCode执行说明.md。
2. 环境检查：node -v（需 18+）、python --version（需 3.10+）、gh auth status（应为 codefarmerman，已登录）。如缺 Playwright，执行 python -m pip install playwright 和 python -m playwright install chromium。
3. 测试与构建：设置环境变量 SMOKE_REQUIRED=1 后运行 npm run all，要求：计算引擎 34 项、智能测算 25 项全部通过，浏览器冒烟测试（电脑版 + 手机版）通过。任何一项失败先修复再继续，并告诉我改了什么。
4. 安全检查：git init 之后、首次提交之前，确认仓库内没有任何真实 API 密钥（git grep -nE "sk-[0-9a-f]{20,}" 必须无结果）、没有 materials 目录、没有 node_modules。
5. 发布：用 codefarmerman 账号新建公开仓库 qiongguan-zhisuan 并推送 main 分支；开启 GitHub Pages，来源为 main 分支 /docs 目录；把仓库主页设为 https://codefarmerman.github.io/qiongguan-zhisuan/。具体命令见“交付ClaudeCode执行说明.md”第三节。
6. 线上验收：等 Pages 构建完成后，确认 / 和 /mobile.html 均返回 200；按“手机版实现规格.md”第 9 节 M1–M10 逐项检查（可用 Playwright 对线上地址跑 390×844 和 1280×800 两种尺寸），把结果列成表给我。
7. 大模型：DeepSeek 密钥由我在网页“接入大模型”里自己填写，你不得把密钥写进任何文件、提交、日志或测试。
8. 完成后回报：线上地址（电脑版、手机演示版）、仓库地址、提交号、测试结果、验收表、我还需要做的事。
```

---

## 二、交付物清单

| 文件 | 说明 |
|---|---|
| `qiongguan-zhisuan.zip` | 完整源码（不含赛事原始资料），含已构建好的 `dist/`、`docs/` |
| `CLAUDE.md` | 项目规则（Claude Code 自动读取） |
| `开发文档/手机版实现规格.md` | 手机版完整规格：启用机制、设计变量、外壳布局、组件、坑、验收标准 |
| `README.md` | 对外说明（仓库首页） |
| `路演脚本与问答准备.md` | 3 分钟演示脚本、评委问答、中期检查表 |
| `修改说明_v1.2.md` | v1.2 业务口径修正记录 |

---

## 三、发布命令（PowerShell）

```powershell
# 0. 进入项目目录
$dir = Join-Path $env:USERPROFILE 'GitHub项目\qiongguan-zhisuan'
Expand-Archive -Path (Join-Path $env:USERPROFILE 'Downloads\qiongguan-zhisuan.zip') -DestinationPath $dir
Set-Location $dir

# 1. 环境
node -v; python --version; gh auth status

# 2. 测试与构建（缺 Playwright 时先安装）
python -m pip install playwright
python -m playwright install chromium
$env:SMOKE_REQUIRED = '1'
npm run all

# 3. 初始化仓库与安全检查
git init -b main
git add -A
git grep -nE "sk-[0-9a-f]{20,}"          # 必须没有输出
git status --short | Select-String materials   # 必须没有输出
git commit -m "琼关智算 v2.1：智能测算、手机版 App 布局、DeepSeek 接入、收益对比"

# 4. 建仓库并推送
gh repo create codefarmerman/qiongguan-zhisuan --public --source . --remote origin --push `
  --description "琼关智算：海南自贸港加工增值免关税测算（CodeLand T001 · 登岛海霸王）"

# 5. 开启 GitHub Pages（main 分支 /docs）
gh api -X POST repos/codefarmerman/qiongguan-zhisuan/pages -f "source[branch]=main" -f "source[path]=/docs"
#   如返回 409（已存在），改用：
#   gh api -X PUT repos/codefarmerman/qiongguan-zhisuan/pages -f "source[branch]=main" -f "source[path]=/docs"
gh repo edit codefarmerman/qiongguan-zhisuan --homepage "https://codefarmerman.github.io/qiongguan-zhisuan/"

# 6. 等待构建完成（通常 1 至 3 分钟）
for ($i = 0; $i -lt 30; $i++) {
  $s = gh api repos/codefarmerman/qiongguan-zhisuan/pages/builds/latest --jq .status
  Write-Output "Pages 构建状态：$s"
  if ($s -eq 'built') { break }
  Start-Sleep -Seconds 10
}
curl.exe -s -o NUL -w "首页 %{http_code}`n" https://codefarmerman.github.io/qiongguan-zhisuan/
curl.exe -s -o NUL -w "手机演示版 %{http_code}`n" https://codefarmerman.github.io/qiongguan-zhisuan/mobile.html
```

---

## 四、线上验收要点

1. 电脑浏览器打开首页：默认“智能测算”，点示例“牛肉干差 0.01 万元”，比例 29.97%（精确 29.9719%），判未达标；条件按钮可依次回答；“按此试算”后 30.00% 达标。
2. 手机打开首页（或电脑打开 `/mobile.html`）：App 布局、底部 5 项导航、顶部结论条、点结论条弹出结论抽屉、二维码可生成（线上地址才能生成可访问的二维码）。
3. 大模型：页面右上角“离线模式”→ 填 DeepSeek 密钥 →“保存并测试连接”显示“连接成功”。然后输入口语描述，例如“我们进口了一批澳洲牛肉，花了35.6万，关税12%，做成牛肉干卖给内地46.27万”，卡片底部来源应显示“DeepSeek 识别”。
4. 断网或不填密钥：仍可完整测算，来源显示“本地规则识别”。

---

## 五、后续修改流程

```powershell
# 修改 src 下的源码后
npm run all                 # 必须全部通过
git add -A
git commit -m "说明改动"
git push                    # Pages 约 1 至 2 分钟后自动更新
```

- 只改 `src/`、`scripts/`、`tests/`；`dist/`、`docs/`、`src/data/kb_data.js` 是生成文件。
- 改界面必须在 390×844 和 1280×800 两种尺寸下检查；手机样式写在 `html.m` 选择器下。
- 改计算口径必须同步改测试、`README.md` 口径表和条文卡片。

---

## 六、注意事项与常见问题

| 情况 | 处理 |
|---|---|
| `gh auth status` 不是 codefarmerman | 停下来问用户用哪个账号；`johntu66718196/hainan-trade-workbench` 当前账号只有只读权限，不要往那里推送 |
| `python3` 找不到 | 无需处理，`scripts/py.js` 会自动用 `python` 或 `py` |
| 冒烟测试提示未安装 Playwright | 按第三节安装；或去掉 `SMOKE_REQUIRED` 先发布，再补测 |
| Pages 首次访问 404 | 构建未完成，等 1 至 3 分钟；`gh api repos/codefarmerman/qiongguan-zhisuan/pages/builds/latest` 查看状态 |
| 预览页（claude.ai）连不上 DeepSeek | 环境限制，线上地址可连 |
| 需要演示时用大模型 | 在演示设备上填一次密钥；评委自己手机扫码为离线模式（计算结果相同）。如需评委手机也用大模型，需另建保管密钥的中转服务（如 Vercel 函数，按任务类型在服务端拼提示词、限制长度与频率），属于后续可选项 |
| 比赛结束后 | 建议在 DeepSeek 后台更换密钥（原密钥曾在聊天中出现） |

## 七、移植手机版到其他仓库（可选）

如需把手机版移植到网站版“海南工贸”（`johntu66718196/hainan-trade-workbench`），以 `开发文档/手机版实现规格.md` 为准：先实现第 2 节启用机制与第 4 节外壳，再逐个实现第 5 节组件，最后用第 9 节验收。该仓库需要 `johntu66718196` 账号的写权限。
