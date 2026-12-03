/* Follow the user-visible title hierarchy. Older comparison builds have direct mode buttons. */
export async function openTitleModes(page) {
    const start = page.locator('#titleScreen [data-act="gameStart"]');
    if (await start.isVisible()) await start.click();
}
