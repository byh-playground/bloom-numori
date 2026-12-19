/* Follow the user-visible title hierarchy. Older comparison builds have direct mode buttons. */
export async function openTitleModes(page) {
    await page.waitForLoadState('load');
    const start = page.locator('#titleScreen [data-act="gameStart"]');
    if (await start.isVisible()) await start.click();
}

/* Choose the operation before its desk; difficulty is a separate action. */
export async function chooseAiStage(page, mode = 'multiplication', way = 'expression') {
    await page.locator('[data-ai-stage="' + mode + '"]').click();
    if (mode !== 'free') await page.locator('[data-ai-way="' + way + '"]:visible').click();
}
