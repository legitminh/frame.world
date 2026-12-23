import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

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
/** Where an object's center is on the screen, from the middle. */
const spot = (page: Page, name: string) => page.evaluate(([name, x, y]) => { const { editor, view, session } = (window as any).frame, { chart, m } = editor.frameOf(session.store.all().find((record: any) => record.kind === 'object' && record.name === name).id), at = view.project(chart, m[4], m[5]), box = document.querySelector('.surface')!.getBoundingClientRect(); return [box.x + at.x - (x as number), box.y + at.y - (y as number)] as [number, number]; }, [name, MIDDLE.x, MIDDLE.y] as const);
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
  await page.keyboard.press('Escape'); await expect(button(page, 'setting')).toBeEnabled();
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
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await button(page, 'movement').click();
  await button(page, /change the key for right/).click(); await page.keyboard.press('l');
  await expect(button(page, /change the key for right, now l/)).toBeVisible();
  await page.keyboard.press('Escape'); await button(page, 'enter world').click(); await live(page);
  const before = await pose(page); await page.keyboard.down('l'); await page.waitForTimeout(250); await page.keyboard.up('l');
  expect((await pose(page)).x).toBeGreaterThan(before.x);
  expect(errors).toEqual([]);
});

test('drawing: brush, shape, fill, eyedropper, eraser, undo and saving', async ({ browser }) => {
  const { page, errors } = await person(browser);
  await button(page, 'brush 1').click(); await drag(page, [-300, -100], [-200, 0]); expect(await count(page, 'stroke')).toBe(1);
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
  await button(page, 'setting').click(); const download = page.waitForEvent('download'); await button(page, 'export this world').click();
  const path = await (await download).path(); await button(page, 'start empty').click(); await button(page, 'replace').click(); await expect.poll(() => count(page, 'stroke')).toBe(0);
  await page.locator('input[type=file]').setInputFiles({ name: 'mine.world', mimeType: 'text/plain', buffer: (await import('node:fs')).readFileSync(path) });
  await button(page, 'replace').click(); await expect.poll(() => count(page, 'stroke')).toBe(1);
  await page.waitForTimeout(300); await page.reload(); await live(page); expect(await count(page, 'stroke')).toBe(1);
  expect(errors).toEqual([]);
});

test('tools: chosen again, a tool shows its settings in place of the toolbar', async ({ browser }) => {
  const { page, errors } = await person(browser), stage = () => page.locator('.surface').boundingBox(), size = page.getByRole('slider', { name: 'brush size' }), before = await stage();
  await button(page, 'brush 1').click(); await expect(size).toHaveCount(0); expect(await stage()).toEqual(before);
  await button(page, 'brush 1').click(); await expect(size).toBeVisible(); expect(await stage()).toEqual(before); await shot(page, 'brush-settings');
  const bar = (await page.locator('.drawing-tools').boundingBox())!, panel = (await page.locator('.drawing-menu .subkeyframe-panel').first().boundingBox())!;
  expect(panel.y).toBeLessThanOrEqual(bar.y); expect(panel.width).toBeGreaterThanOrEqual(bar.width); expect(panel.y + panel.height).toBeGreaterThanOrEqual(bar.y + bar.height);
  // Drawing goes on with the settings open, and undo still works.
  await button(page, /^palette slot 5/).click(); await drag(page, [-100, 60], [100, 160]); expect(await count(page, 'stroke')).toBe(1); await expect(size).toBeVisible();
  await page.keyboard.press('Meta+z'); expect(await count(page, 'stroke')).toBe(0);
  await page.locator('.drawing-menu .subkeyframe-back-top').click(); await expect(size).toHaveCount(0);
  // Each tool keeps its own settings; Escape puts the tool away.
  const color = () => page.evaluate(() => (window as any).frame.editor.tools.color);
  await button(page, 'line').click(); await expect.poll(color).toBe('currentColor'); await button(page, 'brush 1').click(); await expect.poll(color).toBe('#2f9e44');
  await button(page, 'eraser').click(); await button(page, 'eraser').click(); await expect(page.getByRole('slider', { name: 'eraser size' })).toBeVisible(); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await expect(button(page, 'eraser')).toHaveAttribute('aria-pressed', 'false');
  await page.reload(); await live(page); await button(page, 'brush 1').click(); await expect.poll(color).toBe('#2f9e44');
  expect(errors).toEqual([]);
});

/** How often a pane's exits or paging keys change over 20 frames in which nothing happens, and how many exits it has. */
const watch = (pane: Locator) => pane.evaluate(async (node) => {
  const frame = () => new Promise(requestAnimationFrame), look = () => `${node.querySelectorAll('.subkeyframe-back, .side-pane-back').length}/${node.querySelectorAll('[data-keyflow-scroll-controls]').length}/${node.clientHeight}`;
  for (let i = 0; i < 6; i++) await frame();
  let last = look(), changes = 0; const exits = node.querySelectorAll('.subkeyframe-back, .side-pane-back').length;
  for (let i = 0; i < 20; i++) { await frame(); if (look() !== last) { changes++; last = look(); } }
  return { changes, exits };
});

test('panes: an exit on top, another after the content only while it scrolls, and no flicker at any size', async ({ browser }) => {
  const { page, errors } = await person(browser), tool = page.locator('.drawing-menu > .subkeyframe-panel'), side = page.getByRole('complementary', { name: 'layers' });
  await button(page, 'brush 1').click(); await button(page, 'brush 1').click();
  const seen = new Set<number>();
  for (const box of [40, 56]) for (const height of [300, 420, 480, 530, 590, 660, 800, 1000]) {
    await page.evaluate((box) => document.documentElement.style.setProperty('--min-box', `${box}px`), box); await page.setViewportSize({ width: 1280, height });
    const { changes, exits } = await watch(tool); expect({ box, height, changes }).toEqual({ box, height, changes: 0 }); seen.add(exits);
  }
  expect([...seen].sort()).toEqual([1, 2]);
  // A list opened inside the pane does not make it flicker either.
  for (const [list, height] of [['color schema', 800], ['all brush types', 500], ['recent colors', 400]] as const) {
    await page.setViewportSize({ width: 1280, height }); await button(page, list).click(); expect({ list, changes: (await watch(tool)).changes }).toEqual({ list, changes: 0 }); await page.keyboard.press('Escape');
  }
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  // The panes beside the canvas keep the same rule.
  await page.setViewportSize({ width: 1280, height: 1000 }); await button(page, 'layers').click(); expect(await watch(side)).toEqual({ changes: 0, exits: 1 });
  await page.setViewportSize({ width: 1280, height: 260 }); expect(await watch(side)).toEqual({ changes: 0, exits: 2 });
  await side.locator('.side-pane-back button').last().click(); await expect(side).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('brushes: four, each with its own color, size and opacity', async ({ browser }) => {
  const { page, errors } = await person(browser), brush = (index: number) => button(page, `brush ${index}`), size = page.getByRole('slider', { name: 'brush size' });
  const held = () => page.evaluate(() => { const { tool, color, size } = (window as any).frame.editor.tools; return [tool, color, size].join(' '); });
  const circle = (index: number) => brush(index).locator('circle').getAttribute('fill');
  await expect(button(page, /^brush \d/)).toHaveCount(4); await expect(button(page, /highlighter/)).toHaveCount(0);
  expect([await circle(2), await circle(3), await circle(4)]).toEqual(['#c92a2a', '#1971c2', '#2f9e44']);
  // Another brush only switches to it; the same one again opens its settings.
  await brush(1).click(); await expect.poll(held).toBe('brush currentColor 6'); await brush(2).click(); await expect.poll(held).toBe('brush #c92a2a 6'); await expect(size).toHaveCount(0);
  await expect(brush(2)).toHaveAttribute('aria-pressed', 'true'); await expect(brush(1)).toHaveAttribute('aria-pressed', 'false');
  await brush(2).click(); await expect(size).toBeVisible(); await button(page, /^palette slot 7/).click(); await button(page, 'brush size value').click(); await page.keyboard.type('90'); await page.keyboard.press('Enter'); await expect.poll(held).toBe('brush #6741d9 90'); await page.keyboard.press('Escape');
  await expect.poll(held).toBe('brush #6741d9 90'); expect(await circle(2)).toBe('#6741d9');
  await brush(3).click(); await expect.poll(held).toBe('brush #1971c2 6'); await drag(page, [-200, -60], [-60, 60]); expect(await count(page, 'stroke')).toBe(1);
  // From another tool, a brush comes back to hand without opening anything.
  await button(page, 'line').click(); await brush(3).click(); await expect(size).toHaveCount(0); await expect.poll(held).toBe('brush #1971c2 6'); await page.waitForTimeout(200); await shot(page, 'brushes');
  await page.reload(); await live(page); await expect(brush(2).locator('circle')).toHaveAttribute('fill', '#6741d9'); await brush(2).click(); await expect.poll(held).toBe('brush #6741d9 90');
  // Each has its own type too, which brings its size and opacity.
  const type = () => page.evaluate(() => { const { brush, size, opacity } = (window as any).frame.editor.tools; return [brush.name, size, opacity].join(' '); });
  await brush(4).click(); await expect.poll(type).toBe('b) Basic-6 Details 6 1'); await brush(4).click(); await button(page, 'all brush types').click(); await button(page, /Airbrush Soft/).click();
  await expect.poll(type).toBe('f) Airbrush Soft 80 1'); await page.waitForTimeout(300); await shot(page, 'brush-types'); await page.keyboard.press('Escape'); await expect(size).toHaveCount(0); await expect(brush(4)).toHaveAttribute('aria-pressed', 'true'); await expect.poll(type).toBe('f) Airbrush Soft 80 1'); await drag(page, [-300, 100], [-100, 200]);
  expect(await page.evaluate(() => (window as any).frame.session.store.all().findLast((record: any) => record.kind === 'stroke').tip)).toMatchObject({ hardness: 0, flow: .08, flowPressure: true });
  await brush(1).click(); await expect.poll(type).toBe('b) Basic-6 Details 6 1'); await page.waitForTimeout(300); await page.reload(); await live(page); await brush(4).click(); await expect.poll(type).toBe('f) Airbrush Soft 80 1');
  expect(await page.evaluate(() => (window as any).frame.session.store.all().filter((record: any) => record.tip).length)).toBe(1);
  // Settings from before there were four: the only brush becomes the first.
  await page.evaluate(() => localStorage.setItem('frame.world:kit', JSON.stringify({ paints: { brush: { size: 40, opacity: .5, slot: 2 }, highlighter: { size: 24, opacity: .4, slot: 3 } } })));
  await page.evaluate(() => { const { setItem } = Storage.prototype; Storage.prototype.setItem = function (key, value) { if (key !== 'frame.world:kit') setItem.call(this, key, value); }; });
  await page.reload(); await live(page); await brush(1).click(); await expect.poll(held).toBe('brush #e8590c 40'); await brush(4).click(); await expect.poll(held).toBe('brush #2f9e44 6');
  expect(errors).toEqual([]);
});

test('objects: add, move, open, draw inside and leave', async ({ browser }) => {
  const { page, errors } = await person(browser);
  await button(page, 'setting').click(); await button(page, 'add object').click(); expect(await count(page, 'object')).toBe(2);
  const middle = await page.evaluate(() => { const box = document.querySelector('.surface')!.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; });
  await drag(page, [middle[0] - MIDDLE.x, middle[1] - MIDDLE.y], [130, 70]);
  const place = () => page.evaluate(() => { const item = (window as any).frame.session.store.all().find((record: any) => record.kind === 'object' && record.parent); return { x: item.x, y: item.y }; });
  const moved = await place(); expect(moved.x).toBeGreaterThan(1);
  // One click selects, on the canvas and in the list; another goes inside.
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await expect(page.getByText('object 1 selected')).toHaveCount(0);
  await settled(page); await click(page, ...await spot(page, 'object 1')); await expect(page.getByText('object 1 selected')).toBeVisible(); await expect(page.getByText('inside object 1')).toHaveCount(0);
  await button(page, 'setting').click(); await expect(button(page, 'object 1')).toHaveAttribute('aria-pressed', 'true'); await shot(page, 'object-selected');
  await settled(page); await click(page, ...await spot(page, 'object 1')); await settled(page); await expect(page.getByText('inside object 1')).toBeVisible();
  await button(page, 'brush 1').click(); await drag(page, [-60, -60], [60, 60]);
  await shot(page, 'object');
  expect(await page.evaluate(() => { const { session, editor } = (window as any).frame, stroke = session.store.all().find((record: any) => record.kind === 'stroke'); return session.store.layer(stroke.parent).parent === editor.active; })).toBe(true);
  await button(page, 'add object').click(); expect(await count(page, 'object')).toBe(3);
  // The list has only what is directly in the open object.
  await expect(page.getByRole('list', { name: 'objects' }).getByRole('listitem')).toHaveCount(1);
  // Inside an object, the origin is its own center, which is what its place in the world refers to.
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await drag(page, [0, 0], [90, 40], { button: 'right' });
  await button(page, 'view').click(); await button(page, 'return to origin').click(); await settled(page); await shot(page, 'object-center');
  const at = await pose(page); expect(at.x).toBeCloseTo(moved.x, 3); expect(at.y).toBeCloseTo(moved.y, 3); await expect(page.getByText('inside object 1')).toBeVisible();
  for (let i = 0; i < 4 && await page.getByText('inside object 1').count(); i++) await page.keyboard.press('Escape');
  await settled(page);
  await expect(page.getByText('inside object 1')).toHaveCount(0);
  await shot(page, 'object-outside'); expect(await place()).toEqual(moved);
  expect(errors).toEqual([]);
});

test('snapping: objects and shapes go to the grid; ⌘ or Ctrl pauses or switches it', async ({ browser }) => {
  const { page, errors } = await person(browser), mod = await page.evaluate(() => /Mac/.test(navigator.platform)) ? 'Meta' : 'Control', snap = button(page, 'snap to grid');
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'setting').click(); await button(page, 'add object').click(); await button(page, 'setting').click(); await settled(page);
  const item = () => page.evaluate(() => { const { x, y } = (window as any).frame.session.store.all().find((record: any) => record.kind === 'object' && record.parent); return [x, y]; });
  const by = async (dx: number, dy: number) => { const [x, y] = await spot(page, 'object 1'); await drag(page, [x, y], [x + dx, y + dy]); }, whole = (at: number[]) => at.every(Number.isInteger);
  const start = await item(); expect(whole(start)).toBe(true);
  await by(90, 50); expect(await item()).toEqual([start[0] + 1, start[1] + 1]);
  // Held: free, and back on afterwards. The magnet is filled only while it pulls.
  const magnet = snap.locator('svg'); await expect(magnet).toHaveAttribute('data-icon', 'magnet-filled'); await shot(page, 'snap-on');
  await page.keyboard.down(mod); await expect(magnet).toHaveAttribute('data-icon', 'magnet'); await expect(snap).toHaveAttribute('aria-pressed', 'false'); await page.waitForTimeout(350); await by(30, 20); await page.keyboard.up(mod);
  expect(whole(await item())).toBe(false); await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await expect(magnet).toHaveAttribute('data-icon', 'magnet-filled');
  // Tapped: off until tapped again. A shortcut is not a tap.
  await page.keyboard.press(mod); await expect(magnet).toHaveAttribute('data-icon', 'magnet'); await shot(page, 'snap-off'); await expect(snap).toHaveAttribute('aria-pressed', 'false'); await by(20, 25); expect(whole(await item())).toBe(false);
  // Held while off: on until released.
  await page.keyboard.down(mod); await expect(magnet).toHaveAttribute('data-icon', 'magnet-filled'); await page.waitForTimeout(350); await by(20, 25); await page.keyboard.up(mod);
  expect(whole(await item())).toBe(true); await expect(magnet).toHaveAttribute('data-icon', 'magnet');
  // The magnet carries the key and is lit while it is down, which nothing else gets to act on.
  await expect(snap).toContainText(mod === 'Meta' ? '⌘' : 'ctrl', { ignoreCase: true }); const tint = () => snap.locator('.content').evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.waitForTimeout(400); const still = await tint();
  await page.evaluate(() => { (window as any).taken = []; addEventListener('keydown', (event) => { if (event.key === 'Meta' || event.key === 'Control') (window as any).taken.push(event.defaultPrevented); }); });
  await page.keyboard.down(mod); await expect.poll(tint).not.toBe(still); await shot(page, 'snap-held');
  await page.waitForTimeout(350);
  await page.keyboard.up(mod); await expect(magnet).toHaveAttribute('data-icon', 'magnet'); expect(await page.evaluate(() => (window as any).taken)).toEqual([true]);
  await page.keyboard.press(mod); await expect(snap).toHaveAttribute('aria-pressed', 'true'); await page.keyboard.press('ControlOrMeta+Shift+z'); await expect(snap).toHaveAttribute('aria-pressed', 'true'); await page.keyboard.press('Shift'); await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await by(5, 40); expect(whole(await item())).toBe(true);
  // Being on looks the same as being off apart from the magnet, so the key lights it in both.
  await expect.poll(tint).toBe(still); await shot(page, 'snap-on'); await page.keyboard.down(mod); await expect.poll(tint).not.toBe(still); await page.waitForTimeout(350); await page.keyboard.up(mod); await expect.poll(tint).toBe(still);
  // It also works over a tool's settings, and typing a capital is only typing.
  await button(page, 'brush 1').click(); await button(page, 'brush 1').click(); await page.keyboard.press(mod); await expect.poll(() => page.evaluate(() => (window as any).frame.editor.tools.snap)).toBe(false); await page.keyboard.press(mod); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await button(page, 'chat').click(); await page.waitForTimeout(300); await page.keyboard.press(mod); await page.keyboard.type('Hi'); await expect(page.getByRole('textbox', { name: 'message' })).toHaveValue('Hi'); await page.keyboard.press('Escape'); await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/tap (⌘|ctrl)/i)).toHaveCount(0); await button(page, 'view').click(); await expect(button(page, /turn (left|right)/)).toHaveCount(0); await page.keyboard.press('Escape');
  // Zooming only looks closer: the lines stay a unit apart in the world, and so does snapping.
  const gaps = () => page.evaluate(async () => { const { view, editor, renderer } = (window as any).frame, home = view.pose, out: number[][] = [];
    for (const zoom of [20, 64, 200, 600]) { view.pose = { ...home, x: 0.5, y: 0.5, zoom }; renderer.render(); const { width, height } = view, at: number[] = [], row = Math.floor(height / 2 + zoom * 0.25); let on = false;
      for (let x = 0; x < width; x++) { const dark = parseInt(renderer.sample(x, row).slice(1, 3), 16) < 252; if (dark && !on) at.push(x); on = dark; }
      out.push([zoom, ...at.slice(1).map((x, i) => x - at[i])]); }
    view.pose = home; renderer.render(); return out; });
  for (const [zoom, ...between] of await gaps()) { expect(between.length, `lines at ${zoom}`).toBeGreaterThan(0); expect(between.filter((gap) => Math.abs(gap - zoom) <= 1).length, `at ${zoom}: ${between}`).toBeGreaterThanOrEqual(between.length - 4); }
  // Shapes snap at both ends.
  await setting(page, /^shape/, /^circle$/); await drag(page, [-210, -110], [-70, 40]); await shot(page, 'snapped');
  const box = await page.evaluate(() => { const { store } = (window as any).frame.session, stroke = store.all().find((record: any) => record.kind === 'stroke'), box = store.strokeBox(stroke), half = stroke.size / 2; return [box.x + half, box.y + half, box.width - 2 * half, box.height - 2 * half]; });
  for (const value of box) expect(Math.abs(value - Math.round(value))).toBeLessThan(0.02);
  await snap.click(); await expect(snap).toHaveAttribute('aria-pressed', 'false'); await page.reload(); await live(page); await expect(snap).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('layers: an object is above the art of its layer and below the layers over it', async ({ browser }) => {
  const { page, errors } = await person(browser);
  // Art of the world, an object over it with its own art, all in one place.
  const paint = (color: string) => page.evaluate((color) => { const { session, editor } = (window as any).frame, layer = editor.layer.id; editor.commit([{ put: { kind: 'stroke', id: `s-${color.slice(1)}`, parent: layer, order: 1, x: 0, y: 0, step: 1 / 64, color, size: 0, opacity: 1, minSize: 0, sizePressure: false, pressureGamma: 1, fill: true, points: [-0.4, -0.4, 1, 0.4, -0.4, 1, 0.4, 0.4, 1, -0.4, 0.4, 1] } }]); }, color);
  const seen = () => page.evaluate(() => { const { renderer, view } = (window as any).frame; renderer.render(); const { x, y } = view.project({ x: 0.2, y: 0.2 }, 0, 0); return renderer.sample(x, y); });
  await paint('#ff0000'); expect(await seen()).toBe('#ff0000');
  await button(page, 'setting').click(); await page.evaluate(() => (window as any).frame.view.home()); await button(page, 'add object').click();
  await page.evaluate(() => { const { session, editor } = (window as any).frame, item = session.store.all().find((record: any) => record.name === 'object 1'); editor.patchObject(item.id, { x: 0, y: 0 }); editor.open(item.id); });
  await paint('#00ff00'); await page.evaluate(() => { const { editor } = (window as any).frame; editor.close(); }); expect(await seen()).toBe('#00ff00');
  // A new layer over it covers the object; the object can be put on that layer and is on top again.
  await page.evaluate(() => (window as any).frame.editor.addLayer()); await paint('#0000ff'); expect(await seen()).toBe('#0000ff');
  if (!await button(page, 'go inside').count()) await button(page, 'object 1').click();
  await button(page, 'put on layer 2').click(); expect(await seen()).toBe('#00ff00'); await shot(page, 'object-layer');
  expect(errors).toEqual([]);
});

test('dice: a roll flickers for a second in both chats, then settles on the real result', async ({ browser }) => {
  const god = await person(browser), code = await god.page.evaluate(() => (window as any).frame.session.code), guest = await person(browser, `/#world/${code}`);
  await button(guest.page, 'chat').click(); await guest.page.waitForTimeout(300);
  /** Every text the newest roll shows, with when it changed, until well after it settled. */
  const watch = (page: Page, where: string) => page.evaluate((where) => new Promise<[string, number][]>((done) => {
    const seen: [string, number][] = []; let start = 0;
    const look = () => { const text = document.querySelector(`${where} .roll > .roll, ${where} span.roll`)?.textContent ?? ''; if (text && !start) start = performance.now(); if (text && text !== seen.at(-1)?.[0]) seen.push([text, performance.now() - start]); if (start && performance.now() - start > 1600) done(seen); else requestAnimationFrame(look); };
    look();
  }), where);
  const watching = [watch(god.page, '.chat-line .item'), watch(guest.page, '.chat.full')]; await guest.page.keyboard.type('/r100'); await guest.page.keyboard.press('Enter');
  const real = async (page: Page) => page.evaluate(() => (window as any).frame.session.chat.at(-1).text);
  for (const [index, seen] of (await Promise.all(watching)).entries()) { const [last, at] = seen.at(-1)!; expect(seen.length).toBeGreaterThan(6); expect(at).toBeGreaterThan(700); expect(at).toBeLessThan(1300); expect(last).toBe(await real([god, guest][index].page)); }
  // What was rolled before one arrives, or before the chat opens, is just there.
  await god.page.reload(); await live(god.page); await expect(god.page.locator('.chat-line .item .roll')).toHaveText(await real(guest.page)); await expect(god.page.locator('.tumbling')).toHaveCount(0);
  expect(god.errors).toEqual([]); expect(guest.errors).toEqual([]);
});

test('parents: an object goes into another and out again without moving in the world', async ({ browser }) => {
  const { page, errors } = await person(browser), list = page.getByRole('list', { name: 'objects' });
  await button(page, 'setting').click(); await button(page, 'add object').click();
  const middle = await page.evaluate(() => { const box = document.querySelector('.surface')!.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; });
  await drag(page, [middle[0] - MIDDLE.x, middle[1] - MIDDLE.y], [220, 90]); await button(page, 'add object').click();
  const where = () => page.evaluate(() => { const { editor, session } = (window as any).frame, item = session.store.all().find((record: any) => record.name === 'object 2'), { root } = session.store, { chart, m } = editor.frameOf(item.id); return { parent: item.parent === root.id ? 'world' : session.store.object(item.parent).name, x: chart.x + m[4], y: chart.y + m[5], scale: m[0] }; });
  const before = await where(); expect(before.parent).toBe('world'); await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(button(page, /^move out/)).toHaveCount(0); await expect(button(page, /turn (left|right)/)).toHaveCount(0);
  await button(page, 'move into').click(); await shot(page, 'object-parent'); await page.keyboard.press('Escape'); await expect(button(page, 'move into')).toBeVisible();
  // The parent can be chosen in the list or on the canvas.
  await button(page, 'move into').click(); await click(page, ...await spot(page, 'object 1'));
  const inside = await where(); expect(inside.parent).toBe('object 1'); for (const key of ['x', 'y', 'scale'] as const) expect(inside[key]).toBeCloseTo(before[key], 6);
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await button(page, 'object 1').click(); await button(page, 'object 1').click(); await settled(page); await expect(list.getByRole('listitem')).toHaveCount(1); await shot(page, 'object-inside');
  await button(page, 'object 2').click(); await button(page, /^move out to/).click(); const out = await where(); expect(out.parent).toBe('world'); for (const key of ['x', 'y', 'scale'] as const) expect(out[key]).toBeCloseTo(before[key], 6);
  await button(page, /^up to/).click(); await settled(page); await expect(list.getByRole('listitem')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('setting: the world and its objects are edited in one pane, going down to children and up to parents', async ({ browser }) => {
  const { page, errors } = await person(browser), pane = page.getByRole('complementary', { name: 'setting' }), shape = button(page, /^2d plane/);
  await expect(button(page, 'config')).toHaveCount(0); await expect(button(page, 'object')).toHaveCount(0); await expect(button(page, 'setting').locator('svg[data-icon=settings]')).toBeVisible();
  // The world is the outermost object: its geometry, file and link are here, and only for it.
  await button(page, 'setting').click(); await expect(shape).toBeVisible(); await expect(button(page, 'copy link')).toBeVisible(); await expect(button(page, /^up to/)).toHaveCount(0); await shot(page, 'setting-world');
  await button(page, 'add object').click(); await expect(pane.getByRole('heading', { name: 'object 1', exact: true })).toBeVisible(); await expect(shape).toHaveCount(0);
  await button(page, /^up to/).click(); await expect(shape).toBeVisible();
  await button(page, 'object 1').click(); await button(page, 'go inside').click(); await expect(pane.getByRole('heading', { name: 'in object 1' })).toBeVisible(); await expect(shape).toHaveCount(0);
  await button(page, 'add object').click(); await expect(button(page, 'up to object 1')).toBeVisible(); await shot(page, 'setting-child');
  await button(page, 'up to object 1').click(); await button(page, /^up to/).click(); await settled(page); await expect(shape).toBeVisible();
  expect(errors).toEqual([]);
});

test('lasso and transform: a selection, the whole layer or one object moves and resizes around its pivot, on the grid', async ({ browser }) => {
  const god = await person(browser), { page } = god, guest = await person(browser, `/#world/${await page.evaluate(() => (window as any).frame.session.code)}`);
  /** Two objects and a stroke on the grid, and one object apart. */
  await page.evaluate(() => { const { editor, session } = (window as any).frame, layer = editor.layer.id, put = (id: string, x: number, y: number) => ({ put: { kind: 'object', id, parent: 'root', name: id, x, y, scale: 1, layer, order: 1 } });
    editor.commit([put('a', -3, 0), put('b', -2, 0), put('far', 4, 0), { put: { kind: 'stroke', id: 's', parent: layer, order: 1, x: -3, y: 1, step: 1 / 64, points: [0, 0, 1, 1, .5, 1], color: '#c92a2a', size: .1, minSize: 0, sizePressure: false, opacity: 1, pressureGamma: 1, fine: true } }]); });
  const item = (id: string, from = page) => from.evaluate((id) => { const { x, y, scale, size, points } = (window as any).frame.session.store.get(id); return { x, y, scale, size, end: points?.slice(3, 5) }; }, id);
  const at = (x: number, y: number) => page.evaluate(([x, y, mx, my]) => { const { view } = (window as any).frame, p = view.project({ x, y }, 0, 0), box = document.querySelector('.surface')!.getBoundingClientRect(); return [box.x + p.x - mx, box.y + p.y - my] as [number, number]; }, [x, y, MIDDLE.x, MIDDLE.y] as const);
  const pull = async (from: [number, number], to: [number, number]) => drag(page, await at(...from), await at(...to));
  const history = () => page.evaluate(() => (window as any).frame.editor.undos.length), marks = page.locator('.selection-marks'), undo = () => page.keyboard.press('ControlOrMeta+z');
  await button(page, 'lasso').click();
  const loop = await Promise.all(([[-4, -1], [-1, -1], [-1, 2], [-4, 2]] as const).map(([x, y]) => at(x, y)));
  await page.mouse.move(MIDDLE.x + loop[0][0], MIDDLE.y + loop[0][1]); await page.mouse.down(); for (const [x, y] of loop.slice(1)) await page.mouse.move(MIDDLE.x + x, MIDDLE.y + y, { steps: 6 }); await page.mouse.up();
  await expect(marks.locator('.box')).toHaveCount(1); await expect(marks.locator('.handle')).toHaveCount(4); await shot(page, 'lasso');
  // Moved together by whole squares, as one step, and seen by others.
  const steps = await history(); await pull([-3, 0], [-2.1, -1.2]);
  expect(await item('a')).toMatchObject({ x: -2, y: -1 }); expect(await item('b')).toMatchObject({ x: -1, y: -1 }); expect(await item('s')).toMatchObject({ x: -2, y: 0 }); expect(await item('far')).toMatchObject({ x: 4, y: 0 });
  expect(await history()).toBe(steps + 1); await expect.poll(async () => (await item('a', guest.page)).x).toBe(-2);
  await undo(); expect(await item('a')).toMatchObject({ x: -3, y: 0 }); await page.keyboard.press('ControlOrMeta+Shift+z'); expect(await item('a')).toMatchObject({ x: -2, y: -1 }); await undo();
  // Clear removes just the selection.
  await button(page, 'clear selected').click(); expect(await count(page, 'object')).toBe(2); expect(await count(page, 'stroke')).toBe(0); await undo(); expect(await count(page, 'object')).toBe(4);
  // Transform takes the whole layer to begin with, whatever was selected before.
  await click(page, ...await at(4, 0)); await button(page, 'transform').click(); await pull([4, 0], [5.1, 1]); expect(await item('far')).toMatchObject({ x: 5, y: 1 }); expect(await item('a')).toMatchObject({ x: -2, y: 1 }); expect(await item('s')).toMatchObject({ x: -2, y: 2 }); await shot(page, 'transform-layer');
  await undo(); expect(await item('far')).toMatchObject({ x: 4, y: 0 }); expect(await item('a')).toMatchObject({ x: -3, y: 0 });
  // Then it takes the object that is clicked: pulled by a corner it covers whole squares, around its center.
  await click(page, ...await at(4, 0)); await expect(marks.locator('.handle')).toHaveCount(4); await expect(page.getByText('inside far')).toHaveCount(0);
  await pull([4.5, .5], [5.4, 1.4]); expect(await item('far')).toMatchObject({ x: 4, y: 0, scale: 3 }); await shot(page, 'transform');
  await pull([4, 0], [3.1, 1.1]); expect(await item('far')).toMatchObject({ x: 3, y: 1, scale: 3 });
  // Holding ⌘ or Ctrl leaves the grid.
  await page.keyboard.down('ControlOrMeta'); await page.waitForTimeout(350); await pull([3, 1], [3.3, 1]); await page.keyboard.up('ControlOrMeta'); expect((await item('far')).x).toBeCloseTo(3.3, 1); await undo();
  // Inside an object it is that object's layer: what is in it moves, and it stays.
  await button(page, 'finish the transform').click(); await page.evaluate(() => { const { editor, session } = (window as any).frame, own = session.store.layersOf('far')[0]?.id; editor.commit([{ put: { kind: 'object', id: 'in', parent: 'far', name: 'in', x: 0, y: 0, scale: .2, ...(own ? { layer: own } : {}), order: 1 } }]); });
  await click(page, ...await at(4, 2)); await click(page, ...await at(4, 2)); await settled(page); await expect(page.getByText('inside far')).toBeVisible();
  await button(page, 'transform').click(); await page.keyboard.press('d'); await page.waitForTimeout(800); expect((await item('in')).x).toBeCloseTo(.1, 6); expect(await item('far')).toMatchObject({ x: 3, y: 1, scale: 3 }); await shot(page, 'transform-inside');
  expect(god.errors).toEqual([]); expect(guest.errors).toEqual([]);
});

test('the transform tool takes over the toolbar: turning, sizes and reset by fixed keys, seen by others', async ({ browser }) => {
  const god = await person(browser), { page } = god, guest = await person(browser, `/#world/${await page.evaluate(() => (window as any).frame.session.code)}`), press = async (...keys: string[]) => { for (const key of keys) await page.keyboard.press(key); await page.waitForTimeout(800); };
  await page.evaluate(() => { const { editor } = (window as any).frame, layer = editor.layer.id; editor.commit([{ put: { kind: 'object', id: 'a', parent: 'root', name: 'a', x: 2, y: 0, scale: 1, layer, order: 1 } }, { put: { kind: 'stroke', id: 's', parent: layer, order: 1, x: 1.5, y: -1, step: 1 / 64, points: [0, 0, 1, 2, 0, 1], color: '#c92a2a', size: .1, minSize: 0, sizePressure: false, opacity: 1, pressureGamma: 1, fine: true } }]); });
  const item = (id: string, from = page) => from.evaluate((id) => { const { x, y, scale, angle = 0, points } = (window as any).frame.session.store.get(id); return { x, y, scale, angle, end: points?.slice(3, 5) }; }, id);
  const at = (x: number, y: number) => page.evaluate(([x, y, mx, my]) => { const p = (window as any).frame.view.project({ x, y }, 0, 0), box = document.querySelector('.surface')!.getBoundingClientRect(); return [box.x + p.x - mx, box.y + p.y - my] as [number, number]; }, [x, y, MIDDLE.x, MIDDLE.y] as const);
  const history = () => page.evaluate(() => (window as any).frame.editor.undos.length), camera = () => page.evaluate(() => (window as any).frame.view.pose.x), slider = page.getByRole('slider', { name: 'rotate' });
  await button(page, 'transform').click(); await click(page, ...await at(2, 0));
  const tools = page.getByRole('toolbar', { name: 'transform tools' }); await expect(tools).toBeVisible(); await expect(button(page, 'brush 1')).toHaveCount(0); await expect(button(page, 'finish the transform')).toHaveText('⎋');
  for (const [name, key] of [['rotate left', 'h'], ['rotate right', 'l'], ['larger', 'k'], ['smaller', 'j'], ['move up', 'w'], ['move left', 'a'], ['move down', 's'], ['move right', 'd']]) await expect(button(page, name).locator('.pending_route')).toHaveText(key);
  // An object keeps its proportions.
  for (const name of ['wider', 'taller', 'narrower', 'shorter']) await expect(button(page, name)).toBeDisabled();
  const steps = await history(), x = await camera(); await press('l'); expect(await item('a')).toMatchObject({ x: 2, y: 0, angle: 45 }); expect(await history()).toBe(steps + 1); await expect(slider).toHaveAttribute('aria-valuenow', '45');
  await expect.poll(async () => (await item('a', guest.page)).angle).toBe(45);
  // The movement keys move it by squares, and the camera rests. Two at once go diagonally.
  await press('d', 'w'); expect(await item('a')).toMatchObject({ x: 3, y: -1 }); await page.keyboard.down('a'); await page.keyboard.down('s'); await page.waitForTimeout(150); await page.keyboard.up('a'); await page.keyboard.up('s'); await page.waitForTimeout(800); expect(await item('a')).toMatchObject({ x: 2, y: 0 }); expect(await camera()).toBe(x); await shot(page, 'transform-turned');
  // Turned, the box around it covers whole squares.
  await press('k', 'k', 'j'); const { scale } = await item('a'); expect(scale * Math.SQRT2).toBeCloseTo(2, 6); await press('h', 'h'); expect((await item('a')).angle).toBe(-45); await expect(slider).toHaveAttribute('aria-valuenow', '315');
  await page.keyboard.press('ControlOrMeta+z'); await expect(slider).toHaveAttribute('aria-valuenow', '45'); await page.keyboard.press('ControlOrMeta+Shift+z'); await expect(slider).toHaveAttribute('aria-valuenow', '315');
  // It goes round and round, also with the slider's own buttons.
  await press('l'); await expect(slider).toHaveAttribute('aria-valuenow', '0'); await button(page, /Decrease rotate/).click(); await expect(slider).toHaveAttribute('aria-valuenow', '315'); await button(page, /Increase rotate/).click(); await expect(slider).toHaveAttribute('aria-valuenow', '0');
  await button(page, /reset$/).click(); expect(await item('a')).toMatchObject({ scale: 1, angle: 0 });
  // Without snapping a tap is one small step; held, it goes smoothly and ever faster, as one step of the history.
  await page.keyboard.press('ControlOrMeta'); await expect(button(page, 'snap to grid')).toHaveAttribute('aria-pressed', 'false'); await press('l'); expect((await item('a')).angle).toBeCloseTo(1, 6); await press('k'); expect((await item('a')).scale).toBeCloseTo(1.1, 6);
  const before = await history(); await page.keyboard.down('l'); await page.waitForTimeout(900); const early = (await item('a')).angle; await page.waitForTimeout(500); await page.keyboard.up('l'); await page.waitForTimeout(800);
  const { angle } = await item('a'), turned = (angle - early + 360) % 360; expect(early).toBeGreaterThan(5); expect(turned).toBeGreaterThan(early); expect(angle % 1).not.toBe(0); expect(await history()).toBe(before + 1);
  await page.keyboard.down('k'); await page.waitForTimeout(700); await page.keyboard.up('k'); await page.waitForTimeout(800); const large = (await item('a')).scale; expect(large).toBeGreaterThan(1.2); expect(Math.abs(large * 10 - Math.round(large * 10))).toBeGreaterThan(1e-6);
  await press('ControlOrMeta');
  // Strokes are stretched along their own directions, however they are turned.
  await press('Escape'); await expect(button(page, 'brush 1')).toBeVisible(); expect((await item('a')).angle).toBe(angle);
  await button(page, 'lasso').click(); const loop = await Promise.all(([[1, -1.4], [4, -1.4], [4, -.8], [1, -.8]] as const).map(([x, y]) => at(x, y)));
  await page.mouse.move(MIDDLE.x + loop[0][0], MIDDLE.y + loop[0][1]); await page.mouse.down(); for (const [x, y] of loop.slice(1)) await page.mouse.move(MIDDLE.x + x, MIDDLE.y + y, { steps: 6 }); await page.mouse.up();
  await button(page, 'transform').click(); await press('l', 'l'); const [u, v] = (await item('s')).end; expect(Math.abs(u)).toBeLessThan(.05); expect(v).toBeCloseTo(2, 1);
  for (const [name, key] of [['wider', 'i'], ['taller', 'o'], ['narrower', 'u'], ['shorter', 'y']]) await expect(button(page, name).locator('.pending_route')).toHaveText(key);
  await press('i'); expect((await item('s')).end[1]).toBeGreaterThan(2.5); await shot(page, 'transform-stretched'); await button(page, /reset$/).click(); expect((await item('s')).end).toEqual([2, 0]);
  expect(god.errors).toEqual([]); expect(guest.errors).toEqual([]);
});

test('undo and redo: icons without keys of their own, and ⌘Z; shortcuts show only while held', async ({ browser }) => {
  const { page, errors } = await person(browser);
  await button(page, 'brush 1').click(); await drag(page, [-60, -60], [60, 60]); await expect(button(page, 'undo')).toBeEnabled();
  for (const name of ['undo', 'redo']) expect((await button(page, name).textContent())!.trim()).toBe('');
  await expect(page.getByText(/for shortcuts/)).toHaveCount(0);
  await button(page, 'undo').click(); expect(await count(page, 'stroke')).toBe(0); await button(page, 'redo').click(); expect(await count(page, 'stroke')).toBe(1);
  const sheet = page.locator('.sheet'); await expect(sheet).toBeHidden(); await page.keyboard.down('ControlOrMeta'); await expect(sheet).toBeVisible(); await page.keyboard.press('z'); expect(await count(page, 'stroke')).toBe(0); await page.keyboard.up('ControlOrMeta'); await expect(sheet).toBeHidden();
  expect(errors).toEqual([]);
});

test('dragging: everyone sees how far an object has come, for at least a second', async ({ browser }) => {
  const god = await person(browser), code = await god.page.evaluate(() => (window as any).frame.session.code);
  await button(god.page, 'setting').click(); await button(god.page, 'add object').click(); await button(god.page, 'setting').click();
  const guest = await person(browser, `/#world/${code}`); await expect.poll(() => count(guest.page, 'object')).toBe(2); await settled(god.page);
  const { x, y } = MIDDLE, [dx, dy] = await spot(god.page, 'object 1'), text = ['manhat: 5', 'distance: 3.61', 'v = (3, -2)'], label = (page: Page) => page.locator('.measure');
  // Held for longer than a second, it stays, and goes when let go of.
  await god.page.mouse.move(x + dx, y + dy); await god.page.mouse.down(); await god.page.mouse.move(x + dx + 192, y + dy - 128, { steps: 8 });
  for (const { page } of [god, guest]) await expect(label(page).locator('div')).toHaveText(text);
  await god.page.waitForTimeout(1300); for (const { page } of [god, guest]) await expect(label(page)).toHaveCount(1);
  expect(await label(god.page).evaluate((node) => getComputedStyle(node).fontSize)).toBe('40px');
  // Right under the arrow's end, which is where the object is.
  const box = (await label(god.page).boundingBox())!; expect(box.x + box.width / 2).toBeCloseTo(x + dx + 192, -1); expect(box.y - (y + dy - 128)).toBeGreaterThan(0); expect(box.y - (y + dy - 128)).toBeLessThan(12);
  await shot(god.page, 'dragging'); await shot(guest.page, 'dragging-guest');
  await god.page.mouse.up(); for (const { page } of [god, guest]) await expect(label(page)).toHaveCount(0, { timeout: 500 });
  // A quick one is still there after it was let go of, in place of the one before it.
  await drag(god.page, [dx + 192, dy - 128], [dx + 64, dy - 128]); await drag(god.page, [dx + 64, dy - 128], [dx, dy]); await god.page.waitForTimeout(500);
  for (const { page } of [god, guest]) await expect(label(page)).toHaveCount(1);
  for (const { page } of [god, guest]) await expect(label(page)).toHaveCount(0, { timeout: 1500 });
  expect(god.errors).toEqual([]); expect(guest.errors).toEqual([]);
});

test('together: visiting, permission, chat, pings and dice', async ({ browser }) => {
  const god = await person(browser), code = await god.page.evaluate(() => (window as any).frame.session.code);
  await button(god.page, 'setting').click(); await button(god.page, 'add object').click(); await button(god.page, 'setting').click();
  const guest = await person(browser, `/#world/${code}`);
  await expect.poll(() => count(guest.page, 'object')).toBe(2);
  await expect(button(guest.page, 'brush 1')).toHaveCount(0); await expect(button(guest.page, 'permission')).toHaveCount(0);
  await button(guest.page, 'setting').click(); await expect(button(guest.page, 'export this world')).toHaveCount(0); await button(guest.page, 'ask god to export').click();
  await button(guest.page, /^ask god to edit/).click();
  await button(god.page, /^permission/).click(); await expect(button(god.page, 'allow')).toHaveCount(2); await shot(god.page, 'permission');
  await button(god.page, 'allow').first().click(); await expect(button(god.page, 'allow')).toHaveCount(1); await button(god.page, 'allow').first().click();
  await expect(button(guest.page, 'brush 1')).toBeVisible(); await button(guest.page, 'brush 1').click(); await drag(guest.page, [-100, -100], [80, 40]);
  await expect.poll(() => count(god.page, 'stroke')).toBe(1);
  // They may drag an object they may edit, and god sees it move.
  await guest.page.keyboard.press('Escape'); await guest.page.keyboard.press('Escape'); await settled(guest.page); await shot(guest.page, 'guest-drag');
  const x = () => god.page.evaluate(() => (window as any).frame.session.store.all().find((record: any) => record.kind === 'object' && record.parent).x), from = await x();
  const at = await spot(guest.page, 'object 1'); await drag(guest.page, at, [at[0] + 100, at[1]]); await expect.poll(x).toBeGreaterThan(from);
  await button(god.page, /^edit world/).click(); await expect(button(guest.page, 'brush 1')).toHaveCount(0);
  const name = await god.page.evaluate(() => (window as any).frame.session.players.find((player: any) => player.god).name);
  const wide = (await god.page.locator('.chat-line').boundingBox())!;
  await button(guest.page, 'chat').click(); await guest.page.keyboard.type(`hello @${name}`); await guest.page.keyboard.press('Enter');
  await expect(god.page.getByText('pinged you')).toBeVisible();
  await guest.page.waitForTimeout(150); await guest.page.keyboard.type('/2d6+3'); await guest.page.keyboard.press('Enter');
  await guest.page.waitForTimeout(150); await guest.page.keyboard.type('/r8.0'); await guest.page.keyboard.press('Enter');
  // The toolbar always has the latest on one line of a fixed width, newest at its right end, so nothing around it moves.
  const line = god.page.locator('.chat-line'); await expect(line.locator('.item.roll')).toHaveCount(2); await expect(god.page.locator('.chat')).toHaveCount(0);
  await settled(god.page);
  const now = (await line.boundingBox())!, newest = (await line.locator('.item').last().boundingBox())!; expect(now).toEqual(wide); expect(newest.x + newest.width).toBeLessThanOrEqual(now.x + now.width + 1); expect(newest.height).toBeLessThan(now.height);
  await shot(guest.page, 'chat'); await shot(god.page, 'chat-summary');
  // All of the line is the chat tool: a click on a message opens the chat, ready to type.
  await line.locator('.item').last().click(); await expect(god.page.locator('.chat.full')).toBeVisible(); await god.page.keyboard.type('welcome'); await god.page.keyboard.press('Enter');
  await expect(guest.page.locator('.chat li').filter({ hasText: 'welcome' })).toHaveCount(1); await god.page.waitForTimeout(150); await god.page.keyboard.press('Escape'); await expect(god.page.locator('.chat.full')).toHaveCount(0);
  await guest.page.keyboard.type('wasd'); await guest.page.keyboard.press('Escape'); await expect(guest.page.locator('.chat.full')).toHaveCount(0);
  await expect(god.page.getByText('wasd', { exact: true })).toHaveCount(0);
  expect(guest.errors).toEqual([]); expect(god.errors).toEqual([]);
});

test('geometries: sphere can be drawn on, space can be walked', async ({ browser }) => {
  const { page, errors } = await person(browser);
  // Something standing in the world: an object with a drawing in it.
  await button(page, 'setting').click(); await button(page, 'add object').click(); await button(page, 'go inside').click(); await settled(page);
  await setting(page, /^shape/, /^filled/, /^palette slot 5/); await drag(page, [-60, -60], [160, 160]);
  for (let i = 0; i < 4 && await page.getByText('inside object 1').count(); i++) await page.keyboard.press('Escape');
  await settled(page); await button(page, 'setting').click(); await button(page, '2d sphere').click(); await button(page, 'setting').click();
  await button(page, 'brush 1').click(); await drag(page, [-150, -80], [100, 60]); expect(await count(page, 'stroke')).toBe(2);
  await page.keyboard.press('Escape'); await page.keyboard.down('d'); await page.waitForTimeout(300); await page.keyboard.up('d');
  await page.keyboard.down('e'); await page.waitForTimeout(500); await page.keyboard.up('e'); await page.waitForTimeout(100); await shot(page, 'sphere');
  // The globe's squares: seen whole, at the corner of three faces, and at a pole, with a snapped shape on each; drawing them stays quick at any size.
  const took = await page.evaluate(async () => { const { session, editor, view, renderer } = (window as any).frame, out: Record<string, number> = {}, home = view.pose;
    for (const radius of [10, 200, 1000]) { session.store.apply([{ put: { ...session.store.root, radius } }]); view.setGeometry('sphere', radius);
      for (const zoom of [300 / radius, 20, 64]) { view.pose = { x: 0.7 * radius, y: -0.6 * radius, zoom, angle: 0 }; const times: number[] = []; for (let i = 0; i < 7; i++) { const from = performance.now(); view.globeLines(); times.push(performance.now() - from); } out[`${radius}@${Math.round(zoom * 10) / 10}`] = Math.round(times.sort((a, b) => a - b)[3] * 10) / 10; } }
    session.store.apply([{ put: { ...session.store.root, radius: 10 } }]); view.setGeometry('sphere', 10); view.pose = home; return out; });
  console.log('globe lines, ms', JSON.stringify(took)); for (const [name, ms] of Object.entries(took)) expect(ms, name).toBeLessThan(30);
  await setting(page, /^shape/, /^filled/); await page.keyboard.press('Escape');
  for (const [name, x, y, zoom] of [['whole', 0, 0, 34], ['corner', 7.85, -6.15, 60], ['pole', 0, -15.7, 60]] as const) {
    await page.evaluate(([x, y, zoom]) => { const { view, renderer } = (window as any).frame; view.pose = { x, y, zoom, angle: 0 }; renderer.render(); }, [x, y, zoom] as const);
    await button(page, /^shape/).click(); await drag(page, [-110, -70], [130, 120]); await page.keyboard.press('Escape'); await page.waitForTimeout(150); await shot(page, `globe-${name}`);
  }
  await button(page, 'setting').click(); await button(page, '3d space').click(); await button(page, 'setting').click(); await page.waitForTimeout(100); await shot(page, 'space');
  const before = await pose(page); await drag(page, [0, 0], [100, 40], { button: 'right' }); expect((await pose(page)).angle).not.toBe(before.angle);
  await page.keyboard.down('w'); await page.waitForTimeout(300); await page.keyboard.up('w'); expect(await pose(page)).not.toEqual(before);
  await shot(page, 'space-moved');
  await button(page, 'view').click(); await button(page, 'return to origin').click(); await settled(page); await drag(page, [0, 0], [40, 0]); await shot(page, 'space-home'); expect(errors).toEqual([]);
});

test('settings: stylus only, theme and size last', async ({ browser }) => {
  const { page, errors } = await person(browser);
  // In a world the gear is the setting of the world and its objects; exiting leads to one screen with the introduction and every setting.
  await expect(button(page, 'layers').locator('svg[data-icon=layers]')).toBeVisible();
  await expect(button(page, 'settings')).toHaveCount(0); await button(page, 'setting').click(); await expect(page.getByRole('complementary', { name: 'setting' })).toBeVisible(); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'frame.world' })).toBeVisible(); await expect(page.getByRole('toolbar').getByRole('button')).toHaveText(/enter world$/); await shot(page, 'home');
  await button(page, 'world editor').click(); await button(page, 'on').click(); await page.keyboard.press('Escape');
  await button(page, 'light').click(); await button(page, '× 1.25').click(); await button(page, 'enter world').click(); await live(page);
  await button(page, 'brush 1').click(); await drag(page, [0, 0], [90, 50]); expect(await count(page, 'stroke')).toBe(0); expect((await pose(page)).x).not.toBe(0);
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
  await page.keyboard.press('Escape'); await press(page, 'setting'); await press(page, 'listed publicly'); await expect(button(page, /listed publicly ✓/)).toBeVisible(); await shot(page, 'setting');
  const mine = await page.evaluate(() => { const { session } = (window as any).frame; return { name: session.store.root.name, code: session.code }; });
  const guest = await person(browser, '/#world'); await press(guest.page, /visit another world/); await press(guest.page, mine.name);
  await expect.poll(() => guest.page.evaluate(() => (window as any).frame.session.code)).toBe(mine.code); await live(guest.page);
  await expect(button(guest.page, 'back to my world')).toBeVisible(); await shot(guest.page, 'visit');
  await guest.page.goto('/#world/zzzzzzzz'); await expect(button(guest.page, 'go to my world')).toBeVisible();
  await press(page, /^listed publicly/); expect(god.errors).toEqual([]);
});
