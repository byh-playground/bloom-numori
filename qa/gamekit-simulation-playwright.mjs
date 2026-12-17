/* Existing title, four-digit room, RTC carrier and two submitted desk actions. */
/* global window, document, crossOriginIsolated */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { openTitleModes } from './title-mode.mjs';

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:8765/bloom-numori/');
const browser = await chromium.launch({
    executablePath: process.env.NUMORI_QA_BROWSER,
    args: ['--enable-unsafe-swiftshader', '--disable-background-timer-throttling'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const peers = [await context.newPage(), await context.newPage()];
const errors = [];

async function open(page) {
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
        const Peer = window.RTCPeerConnection;
        window.actualPeers = [];
        window.RTCPeerConnection = class extends Peer {
            constructor(...args) {
                super(...args);
                window.actualPeers.push(this);
            }
        };
    });
    await page.goto(url.href);
    await page.waitForFunction(() => crossOriginIsolated, null, { timeout: 15000 });
    const debug = new URL(url);
    debug.search = 'debug=1&signal=local&seed=193';
    await page.goto(debug.href);
    await openTitleModes(page);
    await page.locator('[data-act="multiplayer"]').click();
}

async function fill(page, ast, shelf = []) {
    const click = (selector) => page.locator('#gameScreen ' + selector).click();
    if (ast.type === 'num') return click(`[data-number="${ast.key}"]`);
    const [left, right] = ast.args;
    const bank = right.type !== 'num';
    if (bank) {
        await fill(page, right, shelf);
        await click('[data-action="new"]');
        shelf.push(right);
    }
    await fill(page, left, shelf);
    await click(`[data-op="${ast.id}"]`);
    if (bank) {
        await click(`[data-stored="${shelf.length - 1}"]`);
        shelf.pop();
    } else await fill(page, right, shelf);
}

try {
    const [host, guest] = peers;
    // Warm the SW before opening both clients so the lobby is never auto-reloaded.
    await open(host);
    await open(guest);
    await host.locator('#roomFormulaMode').selectOption('free');
    await host.locator('#createRoom').click();
    const code = host.locator('#lobbyCode');
    await code.waitFor();
    await host.waitForFunction(
        () => /^\d{4}$/.test(document.querySelector('#lobbyCode').value),
        null,
        {
            timeout: 12000,
        },
    );
    await guest.locator('#joinCode').fill(await code.inputValue());
    await guest.locator('#joinRoom').click();
    await Promise.all(
        peers.map((page) =>
            page.waitForFunction(
                () =>
                    !document.querySelector('#gameScreen').hidden &&
                    window.Numori?.battle?.tick >= 2,
                null,
                { timeout: 30000 },
            ),
        ),
    );
    for (const page of peers) {
        assert.equal(await page.evaluate(() => window.Numori.simulationMode), 'shared');
        const connected = await page.evaluate(() =>
            window.actualPeers.some((pc) => pc.connectionState === 'connected'),
        );
        assert.ok(connected, 'Expected a real RTC connection');
    }
    for (const [side, player] of peers.entries()) {
        const ast = await player.evaluate(
            (actor) => window.Numori.economy.summonHint(actor, {}),
            side,
        );
        assert.ok(ast);
        await fill(player, ast);
        await player.locator('#gameScreen [data-action="produce"]').click();
        await Promise.all(
            peers.map((page) =>
                page.waitForFunction(
                    (actor) => window.Numori.economy.sides[actor].stats.produced > 0,
                    side,
                    { timeout: 6500 },
                ),
            ),
        );
    }
    const load = (page) =>
        page.evaluate(() => window.Numori.economy.sides.map((side) => side.stats.produced));
    const counts = await Promise.all(peers.map(load));
    assert.deepEqual(counts[0], counts[1]);
    console.log({ adapter: 'shared', transport: 'RTCDataChannel', produced: counts });
    await guest.close();
    await host.waitForFunction(
        () => document.querySelector('#modalTitle').textContent === '연결 종료',
        null,
        { timeout: 10000 },
    );
    assert.deepEqual(errors, []);
} finally {
    await browser.close();
}
