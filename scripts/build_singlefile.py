#!/usr/bin/env python3
"""
一键将模块化源码（HTML + CSS + 离线知识库 + BigInt 计算引擎 + AI 增强层 + 前端控制器）
内联打包为单个 100% 离线零依赖、可直接双击打开的 dist/index.html。
"""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_HTML = ROOT / "dist/index.html"


def main():
    tpl = (ROOT / "src/template.html").read_text(encoding="utf-8")
    css = (ROOT / "src/styles.css").read_text(encoding="utf-8")
    kb_js = (ROOT / "src/data/kb_data.js").read_text(encoding="utf-8")
    engine_js = (ROOT / "src/engine.js").read_text(encoding="utf-8")
    ai_js = (ROOT / "src/ai_assistant.js").read_text(encoding="utf-8")
    qr_js = (ROOT / "src/vendor/qrcode.js").read_text(encoding="utf-8")
    agent_core_js = (ROOT / "src/agent_core.js").read_text(encoding="utf-8")
    ui_files = ["core.js", "workbench.js", "benefit.js", "reference.js", "batch_audit.js", "agent.js", "main.js"]
    app_js = "\n".join((ROOT / "src/ui" / f).read_text(encoding="utf-8") for f in ui_files)

    # 防止内联脚本中意外出现闭合标签
    def safe_script(code: str) -> str:
        return code.replace("</script>", "<\\/script>")

    inlined_css = f"<style>\n{css}\n</style>"
    inlined_js = "\n".join([
        f"<script>\n{safe_script(kb_js)}\n</script>",
        f"<script>\n{safe_script(engine_js)}\n</script>",
        f"<script>\n{safe_script(ai_js)}\n</script>",
        f"<script>\n{safe_script(qr_js)}\n</script>",
        f"<script>\n{safe_script(agent_core_js)}\n</script>",
        f"<script>\n{safe_script(app_js)}\n</script>",
    ])

    final_html = tpl.replace("<!-- INLINE_CSS_PLACEHOLDER -->", inlined_css)
    final_html = final_html.replace("<!-- INLINE_JS_PLACEHOLDER -->", inlined_js)

    DIST_HTML.parent.mkdir(parents=True, exist_ok=True)
    DIST_HTML.write_text(final_html, encoding="utf-8")
    # GitHub Pages 发布目录
    docs = ROOT / "docs"
    docs.mkdir(exist_ok=True)
    (docs / "index.html").write_text(final_html, encoding="utf-8")
    (docs / ".nojekyll").write_text("", encoding="utf-8")
    # 手机演示版：强制手机布局，宽屏时显示手机外框
    mobile_html = final_html.replace(
        "<head>", "<head>\n  <script>window.QG_FORCE_MOBILE = true;</script>", 1
    ).replace("<title>琼关智算 · ", "<title>琼关智算 手机版 · ", 1)
    (ROOT / "dist" / "mobile.html").write_text(mobile_html, encoding="utf-8")
    (docs / "mobile.html").write_text(mobile_html, encoding="utf-8")
    print(f"✅ 已生成纯离线单文件 HTML: {DIST_HTML} ({len(final_html) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
