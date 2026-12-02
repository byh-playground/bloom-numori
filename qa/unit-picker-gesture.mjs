import assert from 'node:assert/strict';

// Real pointer sequence: one down, moves, one up. No DOM click emulation.
export async function pickGesture(page, trigger, type, cancel = false) {
    const box = await page.locator(trigger).boundingBox();
    assert.ok(box, 'missing picker trigger ' + trigger);
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = await page.evaluate(() => globalThis.navigator.maxTouchPoints > 0);
    const session = touch ? await page.context().newCDPSession(page) : null;
    const send = (kind, point) =>
        session.send('Input.dispatchTouchEvent', {
            type: kind,
            touchPoints: point ? [{ ...point, id: 0 }] : [],
        });
    const move = async (point) => {
        if (touch) await send('touchMove', point);
        else await page.mouse.move(point.x, point.y, { steps: 3 });
    };
    const center = async (selector) => {
        const rect = await page.locator(selector).boundingBox();
        assert.ok(rect, 'missing picker target ' + selector);
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    };
    try {
        if (touch) await send('touchStart', start);
        else {
            await page.mouse.move(start.x, start.y);
            await page.mouse.down();
        }
        const picker = page.locator('.up-picker:not([hidden])');
        await picker.waitFor();
        assert.equal(await picker.locator('[data-unit-choice]').count(), 5);
        assert.equal(await page.locator('.ne-flick-cue:not([hidden])').count(), 0);
        assert.equal(await picker.locator('[data-unit-route]').count(), 0);
        const viewport = page.viewportSize();
        const menu = await picker.boundingBox();
        assert.ok(menu.x >= 0 && menu.y >= 0 && menu.x + menu.width <= viewport.width + 1);
        assert.ok(menu.y + menu.height <= viewport.height + 1, 'picker clipped');
        const target = '.up-picker [data-unit-choice="' + type + '"]';
        const targetBox = await page.locator(target).boundingBox();
        assert.ok(targetBox.width >= 44 && targetBox.height >= 44, 'small picker hit area');
        await move(await center(target));
        await page.locator(target + '[data-selected="true"]').waitFor({ timeout: 3000 });
        if (cancel) await move(start);
        if (touch) await send('touchEnd', null);
        else await page.mouse.up();
        await picker.waitFor({ state: 'hidden' });
    } finally {
        await session?.detach();
    }
}

export async function pickLane(page, trigger, route, cancel = false) {
    const box = await page.locator(trigger).boundingBox();
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = await page.evaluate(() => globalThis.navigator.maxTouchPoints > 0);
    const session = touch ? await page.context().newCDPSession(page) : null;
    const send = (kind, point) =>
        session.send('Input.dispatchTouchEvent', {
            type: kind,
            touchPoints: point ? [{ ...point, id: 0 }] : [],
        });
    const move = async (point) => {
        if (touch) await send('touchMove', point);
        else await page.mouse.move(point.x, point.y, { steps: 3 });
    };
    try {
        if (touch) await send('touchStart', start);
        else {
            await page.mouse.move(start.x, start.y);
            await page.mouse.down();
        }
        const cue = page.locator('.ne-flick-cue:not([hidden])');
        await cue.waitFor();
        assert.equal(await cue.locator('[data-flick]').count(), 3);
        assert.equal(await page.locator('.up-picker:not([hidden])').count(), 0);
        const option = cue.locator('[data-flick="' + route + '"]');
        const r = await option.boundingBox();
        await move({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
        await cue.locator('[data-flick="' + route + '"].selected').waitFor({ timeout: 3000 });
        if (cancel) await move(start);
        if (touch) await send('touchEnd', null);
        else await page.mouse.up();
        await cue.waitFor({ state: 'hidden' });
    } finally {
        await session?.detach();
    }
}
