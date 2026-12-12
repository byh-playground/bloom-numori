/* Follow the user-visible title hierarchy. Older comparison builds have direct mode buttons. */
export async function openTitleModes(page) {
    await page.waitForLoadState('load');
    const start = page.locator('#titleScreen [data-act="gameStart"]');
    if (await start.isVisible()) await start.click();
}
