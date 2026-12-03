/* Novice help E2E: keep goal and first actions visible with minimal reading.
 * Serve this source repo and run:
 *   node qa/help-ux-playwright.mjs http://127.0.0.1:8765/
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://127.0.0.1:8765/';
const shots = process.env.NUMORI_HELP_CAPTURES ?? 'qa-out/help-ux';
await mkdir(shots, { recursive: true });
const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});
const viewports = [
    { name: 'desktop', viewport: { width: 1440, height: 900 } },
    { name: 'mobile-390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    { name: 'mobile-320', viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true },
    {
        name: 'landscape-780',
        viewport: { width: 780, height: 360 },
        isMobile: true,
        hasTouch: true,
    },
];

async function check(view) {
    const context = await browser.newContext({
        ...view,
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(new URL('?debug=1&seed=193', origin).href, {
        waitUntil: 'domcontentloaded',
    });

    // Title help should answer "what do I do?" without an encyclopedia.
    await page.locator('#titleScreen [data-act="help"]').click();
    assert.equal((await page.locator('#modalTitle').textContent()).trim(), '플레이 방법');
    assert.equal(await page.locator('.help-simple > p').count(), 5);
    const core = (await page.locator('.help-simple').innerText()).replace(/\s+/g, ' ').trim();
    assert.match(core, /적 본진/);
    assert.match(core, /5 \+ 5 = 10/);
    assert.match(core, /출격/);
    assert.match(core, /좌우/);
    assert.match(core, /병종/);
    assert.match(core, /연구/);
    assert.ok(
        core.length < 210,
        view.name + ': main help requires too much reading: ' + core.length,
    );
    assert.doesNotMatch(core, /0\.2초|초마다|30초|블록을 임시 예약|입력 2개|오버클럭/);
    assert.equal(await page.locator('.help-more').getAttribute('open'), null);

    const frame = await page.locator('#modal').boundingBox();
    const viewport = page.viewportSize();
    assert.ok(frame && viewport);
    assert.ok(frame.x >= 0 && frame.x + frame.width <= viewport.width + 1);
    assert.ok(frame.y >= 0 && frame.y + frame.height <= viewport.height + 1);
    await page.screenshot({ path: shots + '/' + view.name + '-help.png' });
    await page.locator('.help-more summary').click();
    assert.match(await page.locator('.help-more').innerText(), /식 담기/);
    assert.match(await page.locator('.help-more').innerText(), /조합 준비/);
    assert.match(await page.locator('.help-more').innerText(), /일꾼 배정/);
    await page.locator('#modal [data-act="close"]').click();

    // A first-time player learns by doing instead of clicking through slides.
    await page.locator('#titleScreen [data-act="tutorial"]').click();
    await page.locator('#guide:not([hidden])').waitFor({ timeout: 30000 });
    const first = (await page.locator('#guideText').textContent()).trim();
    assert.match(first, /숫자.*눌러/);
    assert.equal(await page.locator('[data-act="guideNext"]').count(), 0);
    if (view.name === 'mobile-320')
        await page.screenshot({ path: shots + '/' + view.name + '-guide.png' });
    const digit = (n) => page.locator('#gameScreen [data-number="' + n + '"]');
    await digit('8').click();
    assert.equal(await page.locator('#guide').getAttribute('data-step'), 'solve');
    await page.locator('#gameScreen [data-op="mul"]').click();
    assert.match(await page.locator('#guideText').textContent(), /빈칸/);
    await digit('4').click();
    assert.equal(await page.locator('#guide').getAttribute('data-step'), 'launch');
    assert.match(await page.locator('#guideText').textContent(), /출격/);
    await page.locator('#gameScreen [data-action="produce"]').click();
    assert.equal(await page.locator('#guide').getAttribute('data-step'), 'research-ready');
    assert.match(await page.locator('#guideText').textContent(), /연구/);
    await page.locator('#guide [data-act="guideEnd"]').click();
    assert.equal(await page.locator('#guide').isVisible(), false);

    // A three-digit target must be generated with a usable mental-arithmetic clue.
    const largeGoal = await page.evaluate(() => {
        const { economy, editor, loop } = globalThis.Numori;
        loop.stop();
        const s = economy.sides[0];
        s.inventory = { 4: 1, 5: 1, 6: 1, mul: 2, '=': 3 };
        for (let i = 0; i < 32; i++) {
            economy.refreshTarget(0);
            if (s.targets.summon === 120) break;
        }
        editor.refresh();
        return s.targets.summon;
    });
    assert.equal(largeGoal, 120);
    await page.locator('#editor [data-act="hint"]').click();
    assert.match(await page.locator('#hintClue').textContent(), /10의 배수/);
    assert.doesNotMatch(await page.locator('#hintClue').textContent(), /= 120/);
    await page.screenshot({ path: shots + '/' + view.name + '-mental-clue.png' });
    await page.locator('[data-act="hintReveal"]').click();
    assert.match(await page.locator('#hintClue').textContent(), /= 120/);
    await page.locator('[data-act="hintClose"]').click();
    await digit('4').click();
    await page.locator('#editor [data-op="mul"]').click();
    await digit('5').click();
    await page.locator('#editor [data-op="mul"]').click();
    await digit('6').click();
    const before = await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced);
    await page.locator('#editor [data-action="produce"]').click();
    assert.ok(
        (await page.evaluate(() => globalThis.Numori.economy.sides[0].stats.produced)) > before,
        'real three-digit deployment succeeds',
    );
    const reference = page.locator('.ne-reference');
    assert.equal(await reference.isVisible(), false);
    assert.equal(await reference.textContent(), '');
    await page.evaluate(() => {
        const { economy, editor } = globalThis.Numori;
        const M = globalThis.MathCore;
        const s = economy.sides[0];
        s.inventory = { 1: 1, 2: 1, 3: 1, 5: 2, 6: 1, 7: 1, 8: 1, 9: 1, add: 2, mul: 2, '=': 3 };
        s.targets.summon = 63;
        s.summonWitness = M.op('mul', M.num(7), M.op('add', M.num(8), M.num(1)));
        editor.refresh();
    });
    const beforeKey = await digit('5').boundingBox();
    const beforeScore = await page.locator('.ne-score').boundingBox();
    assert.equal(await reference.isVisible(), false);
    assert.equal(await reference.textContent(), '');
    await digit('5').click();
    await page.locator('#editor [data-op="add"]').click();
    await digit('5').click();
    await page.locator('#editor [data-op="mul"]').click();
    await digit('6').click();
    await page.locator('#editor [data-op="add"]').click();
    assert.equal(await reference.isVisible(), false);
    await digit('2').click();
    assert.equal(await page.locator('.ne-result').textContent(), '62');
    assert.equal(await page.locator('.ne-score').getAttribute('data-state'), 'near');
    assert.equal(await reference.isVisible(), false);
    assert.equal(await reference.textContent(), '');
    await digit('3').click();
    assert.equal(await page.locator('.ne-score').getAttribute('data-state'), 'exact');
    assert.equal(await reference.isVisible(), true);
    assert.match(await reference.textContent(), /추천 7 × 9 · 4개 절약/);
    assert.ok(await reference.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
    const afterKey = await digit('5').boundingBox();
    const afterScore = await page.locator('.ne-score').boundingBox();
    assert.ok(Math.abs(afterKey.y - beforeKey.y) <= 1);
    assert.equal(afterScore.height, beforeScore.height);
    await page.screenshot({ path: shots + '/' + view.name + '-answer-review.png' });
    await digit('2').click();
    assert.equal(await reference.isVisible(), false);
    assert.equal(await reference.textContent(), '');
    await digit('3').click();
    assert.equal(await reference.isVisible(), true);
    await page.locator('#editor [data-action="produce"]').click();
    assert.equal(await reference.isVisible(), false);
    assert.equal(await reference.textContent(), '');
    await page.evaluate(() => globalThis.Numori.loop.start());

    // In-match help uses exactly the same content; the unit table remains useful.
    await page.locator('#gameScreen [data-act="menu"]').click();
    await page.locator('#modal [data-act="help"]').click();
    assert.equal((await page.locator('#modalTitle').textContent()).trim(), '플레이 방법');
    assert.equal(await page.locator('.help-simple > p').count(), 5);
    await page.locator('#modal [data-act="close"]').click();
    await page.locator('#gameScreen [data-act="units"]').click();
    const unitRows = await page.locator('.unit-key > li > b').allTextContents();
    const expectedUnits = await page.evaluate(() =>
        Object.values(globalThis.Battle.allTypes).map((unit) => unit.name),
    );
    assert.equal(unitRows.length, 13);
    assert.deepEqual(unitRows.slice().sort(), expectedUnits.slice().sort());
    assert.equal(await page.locator('.unit-key .role-description').count(), 0);
    await page.locator('#modal [data-act="close"]').click();

    assert.deepEqual(pageErrors, [], view.name + ': page errors');
    console.log(
        'HELP_UX_PASS ' +
            JSON.stringify({
                view: view.name,
                coreChars: core.length,
                practiceSteps: 3,
                unitRows: unitRows.length,
                advancedClosed: true,
                mentalGoal: largeGoal,
                answerReview: true,
            }),
    );
    await context.close();
}

try {
    for (const view of viewports) await check(view);
} finally {
    await browser.close();
}
