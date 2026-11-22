#!/usr/bin/env python3
"""Runs tests/index.html in a fresh browser context and prints the results.

Usage: python3 -m http.server 8080 &  then  python3 tools/run_tests.py [base_url] [--cdp http://localhost:9222]
Needs `pip install playwright` (and `playwright install chromium`, unless --cdp points at a running Chrome).
"""
import asyncio, sys
from playwright.async_api import async_playwright

async def main():
    args = sys.argv[1:]
    cdp = args[args.index("--cdp") + 1] if "--cdp" in args else None
    base = next((a for a in args if a.startswith("http") and a != cdp), "http://localhost:8080/")
    async with async_playwright() as pw:
        browser = await (pw.chromium.connect_over_cdp(cdp) if cdp else pw.chromium.launch())
        ctx = await browser.new_context(viewport={"width": 390, "height": 844})
        page = await ctx.new_page()
        await page.goto(base.rstrip("/") + "/tests/index.html")
        await page.wait_for_function("window.__results", timeout=60000)
        res = await page.evaluate("window.__results")
        print(await page.inner_text("#out"))
        await ctx.close()
        sys.exit(1 if res.get("error") or res.get("failed") else 0)

asyncio.run(main())
