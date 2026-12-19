"""Exercise formula presets through AI and a four-digit duel in desktop or touch Chrome."""

import argparse
import asyncio
import json
import os
import re
from pathlib import Path

from playwright.async_api import async_playwright, expect

from multiplayer import (
    ROOT,
    SNAPSHOT,
    flick_dispatch,
    game_url,
    initialize,
    press,
    pump_ms,
    put_ast,
    serve,
    wait_ready,
)

OPERATORS = {"multiplication": "mul", "addition": "add", "free": None}
DEFAULT_VERSUS_MODE = "multiplication"
SYMBOLS = {"mul": "×", "add": "+"}
MOBILE_VIEWS = {
    "multiplication": {"width": 320, "height": 700},
    "addition": {"width": 568, "height": 320},
    "free": {"width": 390, "height": 844},
}


async def screenshot(page, directory, name):
    if directory:
        await page.screenshot(path=directory / (name + ".png"))


async def choose_mode(page, selector, mode):
    picker = page.locator(selector)
    await expect(picker).to_have_value(DEFAULT_VERSUS_MODE)
    if mode != DEFAULT_VERSUS_MODE:
        await picker.select_option(mode)


async def hand(page, side):
    return await page.evaluate("""side => {
        const eco = Numori.economy, s = eco.sides[side];
        const ast = eco.summonHint(side, {});
        const result = ast && MathCore.evaluate(ast);
        return {
            ast, value: result?.value, cost: result?.cost,
            target: s.targets.summon, inventory: s.inventory,
            spent: s.stats.spent, produced: s.stats.produced, routes: s.stats.byRoute,
        };
    }""", side)


def fixed_pair(ast, mode):
    assert ast["type"] == "op" and ast["id"] == OPERATORS[mode], ast
    assert len(ast["args"]) == 2 and all(x["type"] == "num" for x in ast["args"]), ast
    pair = [int(x["key"]) for x in ast["args"]]
    minimum = 2 if mode == "multiplication" else 1
    assert all(minimum <= n <= 9 for n in pair), pair
    return pair


def verify_goal(state, mode):
    assert state["ast"] and state["value"] == state["target"], state
    cost = state["cost"]
    assert all(state["inventory"].get(card, 0) >= count for card, count in cost.items()), state
    if OPERATORS[mode]:
        left, right = fixed_pair(state["ast"], mode)
        result = left * right if mode == "multiplication" else left + right
        assert result == state["target"], state


async def verify_panel(page, mode, source):
    assert await page.evaluate("Numori.match.formulaMode") == mode
    await expect(page.locator("#gameScreen .numori-editor")).to_be_visible()
    ops = page.locator("#editor button[data-op]:visible")
    if OPERATORS[mode]:
        await expect(ops).to_have_count(0)
        if mode == "multiplication":
            assert not await page.locator('#editor [data-number="1"]:enabled:visible').count()
    else:
        await expect(ops).to_have_count(4)
    clipped = await page.evaluate("""() => [
        ...document.querySelectorAll('#editor [data-number], #editor [data-action="produce"]')
    ].filter(node => {
        if (!node.getClientRects().length) return false;
        const box=node.getBoundingClientRect();
        return box.left < -1 || box.right > innerWidth + 1 ||
            box.top < -1 || box.bottom > innerHeight + 1;
    }).map(node => node.dataset.number || node.dataset.action)""")
    assert not clipped, (source, clipped)
    assert await page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), source


async def draft_and_send(page, side, mode, route, touch, output, name):
    before = await hand(page, side)
    verify_goal(before, mode)
    ast = before["ast"]
    if OPERATORS[mode]:
        left, right = fixed_pair(ast, mode)
        await press(page, f'#editor [data-number="{left}"]', touch)
        assert await page.evaluate("!MathCore.evaluate(Numori.editor.ast()).ok")
        assert (await hand(page, side))["spent"] == before["spent"]
        await press(page, f'#editor [data-number="{right}"]', touch)
    else:
        await put_ast(page, ast, touch, [])
    rendered = await page.evaluate("Numori.editor.ast()")
    assert rendered == ast, (rendered, ast)
    if OPERATORS[mode]:
        await expect(page.locator("#editor .ne-expression")).to_contain_text(SYMBOLS[OPERATORS[mode]])
    await expect(page.locator("#editor .ne-dispatch-count")).to_have_text("24마리")
    assert (await hand(page, side))["spent"] == before["spent"]
    await screenshot(page, output, name)
    await flick_dispatch(page, route, touch)
    return before


def verify_payment(before, after, route):
    cost = {**before["cost"], "=": 1}
    spent = after["spent"]
    for card in set(cost) | set(spent) | set(before["spent"]):
        assert spent.get(card, 0) - before["spent"].get(card, 0) == cost.get(card, 0), (
            card, cost, spent, before["spent"]
        )
    assert after["produced"] == before["produced"] + 24, after
    assert after["routes"][route] == before["routes"][route] + 24, after


async def start_ai(browser, url, mode, output):
    errors = []
    viewer = MOBILE_VIEWS[mode]
    context = await browser.new_context(viewport=viewer, is_mobile=True, has_touch=True)
    try:
        page = await context.new_page()
        await initialize(page, url, errors)
        await press(page, '[data-act="chooseAi"]', True)
        await press(page, f'[data-ai-stage="{mode}"]', True)
        if mode != "free":
            await press(page, '[data-ai-way="expression"]:visible', True)
        await screenshot(page, output, f"ai-{mode}-menu")
        await press(page, '#difficulty [data-level="normal"]', True)
        await wait_ready(page)
        await verify_panel(page, mode, viewer)

        before = await draft_and_send(page, 0, mode, "upper", True, output, f"ai-{mode}-draft")
        after = await hand(page, 0)
        verify_payment(before, after, "upper")
        paid = {**before["cost"], "=": 1}
        for card in set(before["inventory"]) | set(after["inventory"]):
            assert before["inventory"].get(card, 0) - after["inventory"].get(card, 0) == paid.get(card, 0)
        if after["ast"]:
            verify_goal(after, mode)
        if OPERATORS[mode]:
            # Stop on the AI's actual first launch and check its visible draft and paid operator.
            ai = await page.evaluate("""() => {
                const {economy} = Numori, opponent = economy.sides[1];
                for (let i=0; !opponent.stats.produced && i<NumoriMatch.tickRate*10; i++)
                    Numori.advance(1);
                return {work:economy.aiWork, spent:opponent.stats.spent, count:opponent.stats.produced};
            }""")
            tokens = ai["work"]["tokens"]
            assert len(tokens) == 3 and tokens[1] == SYMBOLS[OPERATORS[mode]], ai
            assert ai["count"] > 0 and ai["spent"][OPERATORS[mode]] == ai["spent"]["="] == 1, ai
            if mode == "multiplication":
                assert all(int(tokens[index]) >= 2 for index in (0, 2)), ai
        assert not errors, errors
        print(f"AI {mode} {viewer['width']}×{viewer['height']} · goal {before['target']} · 24 upper", flush=True)
    finally:
        await context.close()


async def duel(browser, url, mode, local, output):
    errors = []
    host_context = await browser.new_context(viewport={"width": 1280, "height": 800}, has_touch=local)
    guest_context = host_context if local else await browser.new_context(
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True
    )
    try:
        host, guest = await asyncio.gather(host_context.new_page(), guest_context.new_page())
        if local:
            await guest.set_viewport_size({"width": 390, "height": 844})
        await asyncio.gather(initialize(host, url, errors), initialize(guest, url, errors))
        await asyncio.gather(press(host, '[data-act="multiplayer"]'),
                             press(guest, '[data-act="multiplayer"]', True))
        await choose_mode(host, "#roomFormulaMode", mode)
        await press(host, "#createRoom")
        code = host.locator("#lobbyCode")
        await expect(code).to_have_value(re.compile(r"^[0-9]{4}$"), timeout=45000)
        await guest.locator("#joinCode").fill(await code.input_value())
        await press(guest, "#joinRoom", True)
        await asyncio.gather(wait_ready(host), wait_ready(guest))
        assert await host.evaluate("__qaPeers.some(peer=>peer.connectionState==='connected')")
        await verify_panel(host, mode, "host")
        await verify_panel(guest, mode, "guest")
        assert await host.evaluate(SNAPSHOT) == await guest.evaluate(SNAPSHOT)
        for side, page, route, touch in [(0, host, "supply", False), (1, guest, "upper", True)]:
            before = await draft_and_send(page, side, mode, route, touch, output, f"duel-{mode}-{side}")
            await pump_ms(host, guest, 800)
            verify_payment(before, await hand(host, side), route)
            assert await host.evaluate(SNAPSHOT) == await guest.evaluate(SNAPSHOT)
        assert not errors, errors
        print(f"1v1 {mode} · {'local' if local else 'public'} WebRTC · both routes and paid hands agree", flush=True)
    finally:
        if guest_context is not host_context:
            await guest_context.close()
        await host_context.close()


async def campaign(browser, url):
    context = await browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    try:
        page = await context.new_page()
        await initialize(page, url, [])
        await press(page, '[data-act="gameStart"]', True)
        await press(page, '#titleScreen [data-act="campaign"]', True)
        await press(page, '#modal [data-stage="1"]', True)
        skip = page.locator('[data-coach="skip"]')
        if await skip.is_visible():
            await skip.tap()
        await expect(page.locator("#gameScreen.kids-mode .kids-editor")).to_be_visible(timeout=30000)
        goal = await hand(page, 0)
        verify_goal(goal, "addition")
        assert await page.evaluate("Numori.battle.layout.activeRoutes") == ["bridge"]
        print("Campaign stage one · two-number addition and one unlocked lane", flush=True)
    finally:
        await context.close()


async def run(origin, options):
    async with async_playwright() as pw:
        custom_browser = os.environ.get("NUMORI_QA_BROWSER")
        launch = {"executable_path": custom_browser} if custom_browser else {"channel": "chrome"}
        browser = await pw.chromium.launch(**launch)
        try:
            url = game_url(origin, options.local) + "&ftue=0"
            if not options.duel_only:
                for mode in options.modes:
                    await start_ai(browser, url, mode, options.out)
                await campaign(browser, url)
            if not options.solo_only:
                for mode in options.modes:
                    await duel(browser, url, mode, options.local, options.out)
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", nargs="?", default=str(ROOT / "index.html"))
    parser.add_argument("--local", action="store_true", help="Use local signaling with real WebRTC")
    parser.add_argument("--modes", nargs="+", choices=OPERATORS, default=list(OPERATORS))
    parser.add_argument("--out", type=Path, help="Optional screenshot directory")
    suite = parser.add_mutually_exclusive_group()
    suite.add_argument("--solo-only", action="store_true")
    suite.add_argument("--duel-only", action="store_true")
    options = parser.parse_args()
    if options.out:
        options.out.mkdir(parents=True, exist_ok=True)
    with serve(options.source) as origin:
        asyncio.run(run(origin, options))
