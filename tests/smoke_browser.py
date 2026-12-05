#!/usr/bin/env python3
"""
浏览器冒烟测试（无头 Chromium）：
  1. 电脑版 dist/index.html：无脚本报错、结论区已渲染、各视图可切换；
  2. 手机版 dist/mobile.html（390×844）：启用手机布局、无横向溢出、底部导航可见，
     点击示例后出现比例卡片与顶部结论条，结论抽屉可以打开。
未安装 Playwright 时跳过（设置环境变量 SMOKE_REQUIRED=1 则视为失败）。
安装：pip install playwright && python -m playwright install chromium
"""
import asyncio, os, sys
from pathlib import Path

try:
    from playwright.async_api import async_playwright
except ImportError:
    msg = "未安装 Playwright，跳过浏览器冒烟测试（pip install playwright && python -m playwright install chromium）"
    if os.environ.get("SMOKE_REQUIRED") == "1":
        print("✗ " + msg); sys.exit(1)
    print("! " + msg); sys.exit(0)

ROOT = Path(__file__).resolve().parent.parent
DESKTOP = (ROOT / "dist/index.html").as_uri()
MOBILE = (ROOT / "dist/mobile.html").as_uri()


async def check_desktop(b, errors):
    pg = await b.new_page(viewport={"width": 1280, "height": 800})
    pg.on("pageerror", lambda e: errors.append(f"[电脑版] pageerror: {e}"))
    pg.on("console", lambda m: errors.append(f"[电脑版] console.error: {m.text}") if m.type == "error" else None)
    await pg.goto(DESKTOP)
    await pg.wait_for_timeout(800)
    checks = await pg.evaluate("""() => ({
      kb: typeof window.KB_DATA === 'object' && !!window.KB_DATA,
      engine: typeof window.HainanEngine === 'object',
      views: [...document.querySelectorAll('[data-smoke]')].map(e => [e.dataset.smoke, (e.innerText||'').trim().length])
    })""")
    tabs = await pg.locator(".tab").count()
    for i in range(tabs):
        t = pg.locator(".tab").nth(i)
        if await t.is_visible():
            await t.click(); await pg.wait_for_timeout(120)
    fails = []
    if not checks["kb"]: fails.append("window.KB_DATA 未加载")
    if not checks["engine"]: fails.append("window.HainanEngine 未加载")
    if not checks["views"]: fails.append("未找到 data-smoke 渲染区")
    for name, n in checks["views"]:
        if name != "结论横幅" and n == 0: fails.append(f"渲染区为空：{name}")
    await pg.close()
    return fails, len(checks["views"]), tabs


async def check_mobile(b, errors):
    ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(f"[手机版] pageerror: {e}"))
    await pg.goto(MOBILE)
    await pg.wait_for_timeout(600)
    fails = []
    st = await pg.evaluate("""() => {
      const pageEl = document.querySelector('.page');
      return {
        m: document.documentElement.classList.contains('m'),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        pageOverflow: pageEl.scrollWidth - pageEl.clientWidth,
        nav: getComputedStyle(document.querySelector('.tabbar')).display !== 'none',
        strip: !!document.querySelector('#liveStrip')
      };
    }""")
    if not st["m"]: fails.append("手机版未启用 html.m 布局")
    if st["overflow"] > 1 or st["pageOverflow"] > 1: fails.append(f"手机版存在横向溢出（{st['overflow']}px / {st['pageOverflow']}px）")
    if not st["nav"]: fails.append("手机版底部导航不可见")
    await pg.click("#chatLog .ex >> nth=0")
    await pg.wait_for_timeout(500)
    if await pg.locator("#chatLog .ratio-big").count() == 0: fails.append("点击示例后未出现比例卡片")
    strip = (await pg.inner_text("#liveStrip")).strip()
    if "%" not in strip: fails.append(f"顶部结论条未更新：{strip!r}")
    await pg.click("#liveStrip"); await pg.wait_for_timeout(350)
    if not await pg.evaluate("document.getElementById('liveCard').classList.contains('sheet-open')"):
        fails.append("结论抽屉未打开")
    await ctx.close()
    return fails


async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch()
        f1, nviews, ntabs = await check_desktop(b, errors)
        f2 = await check_mobile(b, errors)
        await b.close()
    fails = f1 + f2 + errors
    if fails:
        print("✗ 浏览器冒烟测试失败：\n  " + "\n  ".join(fails)); sys.exit(1)
    print(f"✓ 浏览器冒烟测试通过（电脑版 {nviews} 个渲染区、{ntabs} 个视图入口；手机版布局、示例对话、结论抽屉正常；无脚本报错）")

asyncio.run(main())
