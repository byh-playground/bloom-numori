import assert from 'node:assert/strict';

// Real captured mouse/touch gesture, with explicit down/move/up boundaries.
export async function pressGesture(page, trigger) {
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
    if (touch) await send('touchStart', start);
    else {
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
    }
    const move = async (point) => {
        if (touch) await send('touchMove', point);
        else await page.mouse.move(point.x, point.y, { steps: 3 });
    };
    const center = async (selector) => {
        const target = page.locator(selector);
        const type = touch && (await target.getAttribute('data-unit-choice'));
        // Touch follows the five stops at the original x. A mouse can point at the rows.
        const rect = await (
            type ? page.locator('.up-track [data-stop="' + type + '"]') : target
        ).boundingBox();
        assert.ok(rect, 'missing picker target ' + selector);
        if (type)
            assert.ok(Math.abs(rect.x + rect.width / 2 - start.x) < 1, 'track moved sideways');
        return { x: type ? start.x : rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    };
    let released = false;
    async function finish(cancel = false) {
        if (released) return;
        released = true;
        try {
            if (touch) await send(cancel ? 'touchCancel' : 'touchEnd', null);
            else await page.mouse.up();
        } finally {
            await session?.detach();
        }
    }
    return { start, move, center, finish };
}

export async function pickGesture(page, trigger, type, cancel = false) {
    const press = await pressGesture(page, trigger);
    try {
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
        await press.move(await press.center(target));
        await page.locator(target + '[data-selected="true"]').waitFor({ timeout: 3000 });
        if (cancel) await press.move(press.start);
        await press.finish();
        await picker.waitFor({ state: 'hidden' });
    } finally {
        await press.finish(true);
    }
}

export async function pickLane(page, trigger, route, cancel = false) {
    const press = await pressGesture(page, trigger);
    try {
        const cue = page.locator('.ne-flick-cue:not([hidden])');
        await cue.waitFor();
        const prepare = (await cue.getAttribute('data-prepare')) === 'true';
        assert.equal(await cue.locator('[data-flick]:visible').count(), prepare ? 4 : 3);
        assert.equal(await page.locator('.up-picker:not([hidden])').count(), 0);
        const option = '[data-flick="' + route + '"]';
        await press.move(await press.center('.ne-flick-cue ' + option));
        await cue.locator(option + '.selected').waitFor({ timeout: 3000 });
        if (cancel) await press.move(press.start);
        await press.finish();
        await cue.waitFor({ state: 'hidden' });
    } finally {
        await press.finish(true);
    }
}

// A straight upward snap and the visible preparation target share one command.
export async function prepareGesture(page, ready = true, target = false, capture = null) {
    const press = await pressGesture(page, '.ne-produce');
    try {
        const cue = page.locator('.ne-flick-cue:not([hidden])');
        await cue.waitFor();
        const option = cue.locator('[data-flick="hold"]');
        assert.equal(await option.isVisible(), true);
        assert.equal(await option.getAttribute('data-ready'), String(ready));
        assert.equal(await cue.locator('[data-flick]:visible').count(), 4);
        const viewport = page.viewportSize();
        const box = await cue.boundingBox();
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1);
        assert.ok(box.y + box.height <= viewport.height + 1);
        const holdBox = await option.boundingBox();
        assert.ok(holdBox.width >= 44 && holdBox.height >= 44);
        await press.move(
            target
                ? await press.center('.ne-flick-cue [data-flick="hold"]')
                : { x: press.start.x, y: press.start.y - 40 },
        );
        await cue.locator('[data-flick="hold"].selected').waitFor({ timeout: 3000 });
        if (capture) await page.screenshot({ path: capture });
        await press.finish();
        await cue.waitFor({ state: 'hidden' });
    } finally {
        await press.finish(true);
    }
}

// An exit cancels immediately, not only on pointerup. Re-entry before release
// must not reopen the menu or accidentally commit the highlighted option.
export async function exitGesture(page, trigger, menuSelector, optionSelector) {
    const press = await pressGesture(page, trigger);
    try {
        const menu = page.locator(menuSelector + ':not([hidden])');
        await menu.waitFor();
        const point = await press.center(optionSelector);
        await press.move(point);
        const viewport = page.viewportSize();
        await press.move({ x: 2, y: 2 });
        await menu.waitFor({ state: 'hidden', timeout: 3000 });
        assert.ok(viewport.width > 2 && viewport.height > 2);
        await press.move(point);
        assert.equal(await menu.isVisible(), false, 'cancelled gesture reopened');
        await press.finish();
        await menu.waitFor({ state: 'hidden' });
    } finally {
        await press.finish(true);
    }
}
