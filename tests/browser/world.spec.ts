import { expect, test, type Browser, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const pose = (page: Page) => page.evaluate(() => { const { x, y, zoom, angle, height, pitch } = (window as any).frame.view.pose; return { x, y, zoom, angle, height, pitch }; });
const count = (page: Page, kind: string) => page.evaluate((kind) => (window as any).frame.session.store.all().filter((record: any) => record.kind === kind).length, kind);
const live = (page: Page) => expect.poll(() => page.evaluate(() => (window as any).frame?.session.status)).toBe('live');
const settled = (page: Page) => page.waitForTimeout(550);

async function person(browser: Browser, path = '/#world') {
  const context = await browser.newContext(), page = await context.newPage(), errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(path); await live(page);
  return { page, context, errors };
}
/** A fixed place on the screen: the toolbar's height changes, but drawings stay where they are. */
const MIDDLE = { x: 760, y: 460 };
/** A drag on the canvas. */
async function drag(page: Page, from: [number, number], to: [number, number], options: { button?: 'left' | 'right' } = {}) {
  const { x, y } = MIDDLE;
  await page.mouse.move(x + from[0], y + from[1]); await page.mouse.down(options);
  await page.mouse.move(x + (from[0] + to[0]) / 2, y + (from[1] + to[1]) / 2, { steps: 5 }); await page.mouse.move(x + to[0], y + to[1], { steps: 5 }); await page.mouse.up(options);
}
/** Choose a tool, choose it again for its settings, set some and go back to the toolbar. */
async function setting(page: Page, tool: string | RegExp, ...settings: RegExp[]) {
  await button(page, tool).click(); await button(page, tool).click();
  for (const name of settings) await button(page, name).click();
  await page.keyboard.press('Escape'); await expect(button(page, 'config')).toBeEnabled();
}
async function click(page: Page, dx: number, dy: number) {
  await page.mouse.click(MIDDLE.x + dx, MIDDLE.y + dy);
}

test('moving: held keys speed up, combine, and can be remapped', async ({ browser }) => {
  const { page, errors } = await person(browser);
  await page.keyboard.down('d'); await page.waitForTimeout(300); const early = await pose(page); await page.waitForTimeout(300); const mid = await pose(page); await page.waitForTimeout(900); const late = await pose(page); await page.waitForTimeout(300); const end = await pose(page);
  await page.keyboard.up('d');
  expect(early.x).toBeGreaterThan(0); expect(end.x - late.x).toBeGreaterThan((mid.x - early.x) * 1.5);
  const stopped = await pose(page); await page.waitForTimeout(150); expect((await pose(page)).x).toBe(stopped.x);
  await page.keyboard.down('d'); await page.keyboard.down('s'); await page.waitForTimeout(250); await page.keyboard.up('d'); await page.keyboard.up('s');
  const slant = await pose(page); expect(slant.x).toBeGreaterThan(stopped.x); expect(slant.y).not.toBe(stopped.y);
  await page.keyboard.down('q'); await page.waitForTimeout(300); await page.keyboard.up('q'); const near = await pose(page); expect(near.zoom).toBeGreaterThan(slant.zoom);
  await page.keyboard.down('e'); await page.waitForTimeout(300); await page.keyboard.up('e'); expect((await pose(page)).zoom).toBeLessThan(near.zoom);
  await drag(page, [0, 0], [120, 40], { button: 'right' }); expect((await pose(page)).x).not.toBe(slant.x);
  await button(page, 'view').click(); await button(page, 'return to origin').click(); await settled(page);
  expect(Math.abs((await pose(page)).x)).toBeLessThan(0.01);
  await page.keyboard.press('Escape');
  await button(page, 'settings').click(); await button(page, 'movement').click();
  await button(page, /change the key for right/).click(); await page.keyboard.press('l');
  await expect(button(page, /change the key for right, now l/)).toBeVisible();
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  const before = await pose(page); await page.keyboard.down('l'); await page.waitForTimeout(250); await page.keyboard.up('l');
  expect((await pose(page)).x).toBeGreaterThan(before.x);
  expect(errors).toEqual([]);
});

test('drawing: brush, shape, fill, eyedropper, eraser, undo and saving', async ({ browser }) => {
  const { page, errors } = await person(browser);
  await button(page, 'brush').click(); await drag(page, [-300, -100], [-200, 0]); expect(await count(page, 'stroke')).toBe(1);
  await setting(page, /^shape/, /^palette slot 2/); await drag(page, [-50, -50], [150, 100]); expect(await count(page, 'stroke')).toBe(2);
  await button(page, 'fill').click(); await click(page, 50, 20); expect(await count(page, 'stroke')).toBe(3);
  await page.waitForTimeout(100); await shot(page, 'drawing');
  await click(page, 420, 200); await expect(page.getByText('that area is not closed')).toBeVisible();
  await button(page, 'eyedropper').click(); await click(page, 50, 20);
  // The color goes to the paint that was in hand, which is in hand again.
  expect(await page.evaluate(() => { const { tool, color } = (window as any).frame.editor.tools; return { tool, color }; })).toEqual({ tool: 'fill', color: '#1971c2' });
  await button(page, 'undo').click(); expect(await count(page, 'stroke')).toBe(2);
  await page.keyboard.press('Meta+z'); expect(await count(page, 'stroke')).toBe(1);
  await page.keyboard.press('Meta+Shift+z'); expect(await count(page, 'stroke')).toBe(2);
  await button(page, 'eraser').click(); await drag(page, [-300, -100], [-200, 0]); expect(await count(page, 'stroke')).toBe(1);
  await page.waitForTimeout(300); await page.reload(); await live(page); expect(await count(page, 'stroke')).toBe(1);
  await button(page, 'config').click(); const download = page.waitForEvent('download'); await button(page, 'export this world').click();
  const path = await (await download).path(); await button(page, 'start empty').click(); await button(page, 'replace').click(); await expect.poll(() => count(page, 'stroke')).toBe(0);
  await page.locator('input[type=file]').setInputFiles({ name: 'mine.world', mimeType: 'text/plain', buffer: (await import('node:fs')).readFileSync(path) });
  await button(page, 'replace').click(); await expect.poll(() => count(page, 'stroke')).toBe(1);
  await page.waitForTimeout(300); await page.reload(); await live(page); expect(await count(page, 'stroke')).toBe(1);
  expect(errors).toEqual([]);
});

test('tools: chosen again, a tool shows its settings in place of the toolbar', async ({ browser }) => {
  const { page, errors } = await person(browser), stage = () => page.locator('.surface').boundingBox(), size = page.getByRole('slider', { name: 'brush size' }), before = await stage();
  await button(page, 'brush').click(); await expect(size).toHaveCount(0); expect(await stage()).toEqual(before);
  await button(page, 'brush').click(); await expect(size).toBeVisible(); expect(await stage()).toEqual(before); await shot(page, 'brush-settings');
  const bar = (await page.locator('.drawing-tools').boundingBox())!, panel = (await page.locator('.drawing-menu .subkeyframe-panel').first().boundingBox())!;
  expect(panel.y).toBeLessThanOrEqual(bar.y); expect(panel.width).toBeGreaterThanOrEqual(bar.width); expect(panel.y + panel.height).toBeGreaterThanOrEqual(bar.y + bar.height);
  // Drawing goes on with the settings open, and undo still works.
  await button(page, /^palette slot 5/).click(); await drag(page, [-100, 60], [100, 160]); expect(await count(page, 'stroke')).toBe(1); await expect(size).toBeVisible();
  await page.keyboard.press('Meta+z'); expect(await count(page, 'stroke')).toBe(0);
  await page.locator('.drawing-menu .subkeyframe-back-top').click(); await expect(size).toHaveCount(0);
  // Each tool keeps its own settings; Escape puts the tool away.
  const color = () => page.evaluate(() => (window as any).frame.editor.tools.color);
  await button(page, 'line').click(); await expect.poll(color).toBe('currentColor'); await button(page, 'brush').click(); await expect.poll(color).toBe('#2f9e44');
  await button(page, 'eraser').click(); await button(page, 'eraser').click(); await expect(page.getByRole('slider', { name: 'eraser size' })).toBeVisible(); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await expect(button(page, 'eraser')).toHaveAttribute('aria-pressed', 'false');
  await page.reload(); await live(page); await button(page, 'brush').click(); await expect.poll(color).toBe('#2f9e44');
  expect(errors).toEqual([]);
});

test('objects: add, move, open, draw inside and leave', async ({ browser }) => {
  const { page, errors } = await person(browser);
  await button(page, 'object').click(); await button(page, 'add object').click(); expect(await count(page, 'object')).toBe(2);
  const middle = await page.evaluate(() => { const box = document.querySelector('.surface')!.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; });
  await drag(page, [middle[0] - MIDDLE.x, middle[1] - MIDDLE.y], [130, 70]);
  const place = () => page.evaluate(() => { const item = (window as any).frame.session.store.all().find((record: any) => record.kind === 'object' && record.parent); return { x: item.x, y: item.y }; });
  const moved = await place(); expect(moved.x).toBeGreaterThan(1);
  await click(page, 130, 70); await settled(page); await expect(page.getByText('inside object 1')).toBeVisible();
  await button(page, 'brush').click(); await drag(page, [-60, -60], [60, 60]);
  await shot(page, 'object');
  expect(await page.evaluate(() => { const { session, editor } = (window as any).frame, stroke = session.store.all().find((record: any) => record.kind === 'stroke'); return session.store.layer(stroke.parent).parent === editor.active; })).toBe(true);
  await button(page, 'add object').click(); expect(await count(page, 'object')).toBe(3);
  // Inside an object, the origin is its own center, which is what its place in the world refers to.
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await drag(page, [0, 0], [90, 40], { button: 'right' });
  await button(page, 'view').click(); await button(page, 'return to origin').click(); await settled(page); await shot(page, 'object-center');
  const at = await pose(page); expect(at.x).toBeCloseTo(moved.x, 3); expect(at.y).toBeCloseTo(moved.y, 3); await expect(page.getByText('inside object 1')).toBeVisible();
  await page.keyboard.press('Escape'); await button(page, 'object').click(); await button(page, 'brush').click();
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settled(page);
  await expect(page.getByText('inside object 1')).toHaveCount(0);
  await shot(page, 'object-outside'); expect(await place()).toEqual(moved);
  expect(errors).toEqual([]);
});

test('together: visiting, permission, chat, pings and dice', async ({ browser }) => {
  const god = await person(browser), code = await god.page.evaluate(() => (window as any).frame.session.code);
  await button(god.page, 'object').click(); await button(god.page, 'add object').click(); await button(god.page, 'object').click();
  const guest = await person(browser, `/#world/${code}`);
  await expect.poll(() => count(guest.page, 'object')).toBe(2);
  await expect(button(guest.page, 'brush')).toHaveCount(0); await expect(button(guest.page, 'permission')).toHaveCount(0);
  await button(guest.page, 'config').click(); await expect(button(guest.page, 'export this world')).toHaveCount(0); await button(guest.page, 'ask god to export').click();
  await button(guest.page, 'object').click(); await button(guest.page, /^ask god to edit/).click();
  await button(god.page, /^permission/).click(); await expect(button(god.page, 'allow')).toHaveCount(2); await shot(god.page, 'permission');
  await button(god.page, 'allow').first().click(); await expect(button(god.page, 'allow')).toHaveCount(1); await button(god.page, 'allow').first().click();
  await expect(button(guest.page, 'brush')).toBeVisible(); await button(guest.page, 'brush').click(); await drag(guest.page, [-100, -100], [80, 40]);
  await expect.poll(() => count(god.page, 'stroke')).toBe(1);
  await button(god.page, /^edit world/).click(); await expect(button(guest.page, 'brush')).toHaveCount(0);
  const name = await god.page.evaluate(() => (window as any).frame.session.players.find((player: any) => player.god).name);
  await button(guest.page, 'chat').click(); await guest.page.keyboard.type(`hello @${name}`); await guest.page.keyboard.press('Enter');
  await expect(god.page.getByText('pinged you')).toBeVisible();
  await guest.page.waitForTimeout(150); await guest.page.keyboard.type('/2d6+3'); await guest.page.keyboard.press('Enter');
  await guest.page.waitForTimeout(150); await guest.page.keyboard.type('/r8.0'); await guest.page.keyboard.press('Enter');
  await expect(god.page.locator('.chat li.roll')).toHaveCount(2);
  await shot(guest.page, 'chat'); await shot(god.page, 'chat-summary');
  await guest.page.keyboard.type('wasd'); await guest.page.keyboard.press('Escape'); await expect(guest.page.locator('.chat.full')).toHaveCount(0);
  await expect(god.page.getByText('wasd', { exact: true })).toHaveCount(0);
  expect(guest.errors).toEqual([]); expect(god.errors).toEqual([]);
});

test('geometries: sphere can be drawn on, space can be walked', async ({ browser }) => {
  const { page, errors } = await person(browser);
  // Something standing in the world: an object with a drawing in it.
  await button(page, 'object').click(); await button(page, 'add object').click(); await button(page, 'object 1').click(); await settled(page);
  await setting(page, /^shape/, /^filled/, /^palette slot 5/); await drag(page, [-60, -60], [160, 160]);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
  await settled(page); await button(page, 'config').click(); await button(page, '2d sphere').click(); await button(page, 'config').click();
  await button(page, 'brush').click(); await drag(page, [-150, -80], [100, 60]); expect(await count(page, 'stroke')).toBe(2);
  await page.keyboard.press('Escape'); await page.keyboard.down('d'); await page.waitForTimeout(300); await page.keyboard.up('d');
  await page.keyboard.down('e'); await page.waitForTimeout(500); await page.keyboard.up('e'); await page.waitForTimeout(100); await shot(page, 'sphere');
  await button(page, 'config').click(); await button(page, '3d space').click(); await button(page, 'config').click(); await page.waitForTimeout(100); await shot(page, 'space');
  const before = await pose(page); await drag(page, [0, 0], [100, 40], { button: 'right' }); expect((await pose(page)).angle).not.toBe(before.angle);
  await page.keyboard.down('w'); await page.waitForTimeout(300); await page.keyboard.up('w'); expect(await pose(page)).not.toEqual(before);
  await shot(page, 'space-moved');
  await button(page, 'view').click(); await button(page, 'return to origin').click(); await settled(page); await drag(page, [0, 0], [40, 0]); await shot(page, 'space-home'); expect(errors).toEqual([]);
});

test('settings: stylus only, theme and size last', async ({ browser }) => {
  const { page, errors } = await person(browser);
  await button(page, 'settings').click(); await shot(page, 'settings'); await button(page, 'world editor').click(); await button(page, 'on').click(); await page.keyboard.press('Escape');
  await button(page, 'light').click(); await button(page, '× 1.25').click(); await page.keyboard.press('Escape');
  await button(page, 'brush').click(); await drag(page, [0, 0], [90, 50]); expect(await count(page, 'stroke')).toBe(0); expect((await pose(page)).x).not.toBe(0);
  await page.reload(); await live(page); await expect(page.locator('html')).toHaveCSS('color-scheme', 'light'); await shot(page, 'light');
  await page.setViewportSize({ width: 375, height: 760 }); await shot(page, 'phone');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape'); await expect(page.getByRole('heading', { name: 'frame.world' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('by keyboard: layers, listing a world and visiting it', async ({ browser }) => {
  const god = await person(browser), { page } = god;
  /** Type the shortcut a control shows. */
  const press = async (page: Page, name: string | RegExp) => {
    const target = button(page, name).first(); await expect(target).toBeVisible();
    const keys = await target.evaluate((element) => element.querySelector('.pending_route')?.parentElement?.textContent ?? element.textContent ?? '');
    const label = (await target.getAttribute('aria-label')) ?? '';
    const route = keys.replace(label, '').trim().match(/^[0-9a-z]{1,3}/)?.[0] ?? ''; expect(route, `${name} shows ${keys}`).not.toBe('');
    await page.keyboard.type(route, { delay: 30 });
  };
  await press(page, 'layers'); await expect(page.getByRole('heading', { name: /layers of/ })).toBeVisible();
  await press(page, 'add'); expect(await count(page, 'layer')).toBe(2);
  await press(page, /^hide layer 2/i); await expect(button(page, /^show layer 2/i)).toBeVisible(); await shot(page, 'layers');
  await page.keyboard.press('Escape'); await press(page, 'config'); await press(page, 'listed publicly'); await expect(button(page, /listed publicly ✓/)).toBeVisible(); await shot(page, 'config');
  const mine = await page.evaluate(() => { const { session } = (window as any).frame; return { name: session.store.root.name, code: session.code }; });
  const guest = await person(browser, '/#world'); await press(guest.page, /visit another world/); await press(guest.page, mine.name);
  await expect.poll(() => guest.page.evaluate(() => (window as any).frame.session.code)).toBe(mine.code); await live(guest.page);
  await expect(button(guest.page, 'back to my world')).toBeVisible(); await shot(guest.page, 'visit');
  await guest.page.goto('/#world/zzzzzzzz'); await expect(button(guest.page, 'go to my world')).toBeVisible();
  await press(page, /^listed publicly/); expect(god.errors).toEqual([]);
});
