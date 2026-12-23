import { expect, test } from '@playwright/test';

test('edits made while disconnected arrive after reconnecting, in both directions', async ({ browser }) => {
  const open = async (path: string) => { const page = await (await browser.newContext()).newPage(); await page.goto(path); await expect.poll(() => page.evaluate(() => (window as any).frame?.session.status)).toBe('live'); return page; };
  const god = await open('/#world'), code = await god.evaluate(() => (window as any).frame.session.code), guest = await open(`/#world/${code}`);
  const objects = (page: typeof god) => page.evaluate(() => (window as any).frame.session.store.all().filter((record: any) => record.kind === 'object').map((record: any) => record.name).sort());
  await god.context().setOffline(true); await expect.poll(() => god.evaluate(() => (window as any).frame.session.status)).toBe('offline');
  await god.evaluate(() => (window as any).frame.editor.addObject('while away', 100, 100)); await guest.waitForTimeout(700); await god.context().setOffline(false);
  await expect.poll(() => god.evaluate(() => (window as any).frame.session.status), { timeout: 8000 }).toBe('live');
  await expect.poll(async () => (await objects(guest)).includes('while away')).toBe(true);
  await god.evaluate(() => (window as any).frame.editor.addObject('back', 200, 200));
  await expect.poll(async () => (await objects(guest)).includes('back')).toBe(true);
  expect(await objects(god)).toEqual(await objects(guest));
});

test('the world around an open object is a quarter opaque', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage(); await page.goto('/#world'); await expect.poll(() => page.evaluate(() => (window as any).frame?.session.status)).toBe('live');
  const before = await page.evaluate(async () => {
    const { editor, view, renderer } = (window as any).frame; editor.setTools({ tool: 'brush' }); await new Promise((done) => setTimeout(done, 200)); editor.setTools({ color: '#000000', size: 60, pressure: false });
    editor.begin(300, 300, 1); editor.move(600, 300, 1); editor.end(); renderer.request(); await new Promise((done) => setTimeout(done, 200));
    const color = renderer.sample(450, 300); const id = editor.addObject('box', 450, 500); editor.open(id); renderer.request(); await new Promise((done) => setTimeout(done, 200));
    return [color, renderer.sample(450, 300)];
  });
  expect(before[0]).toBe('#000000'); const dim = parseInt(before[1].slice(1, 3), 16); expect(dim).toBeGreaterThan(185); expect(dim).toBeLessThan(197);
});

test('a large drawing stays quick', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage(); await page.goto('/#world'); await expect.poll(() => page.evaluate(() => (window as any).frame?.session.status)).toBe('live');
  const result = await page.evaluate(async () => {
    const { session, editor, view, renderer } = (window as any).frame, base = editor.layer;
    editor.setTools({ tool: 'brush', size: 4 }); editor.begin(300, 300, 1); for (let i = 0; i < 40; i++) editor.move(300 + i * 4, 300 + Math.sin(i / 3) * 40, 0.7); editor.end();
    const sample = session.store.all().find((record: any) => record.kind === 'stroke'), ops = [];
    for (let i = 0; i < 20_000; i++) ops.push({ put: { ...sample, id: `s${i}`, order: i, x: (i % 200) * 3 - 300, y: Math.floor(i / 200) * 3 - 150 } });
    session.store.apply(ops);
    const frames = async (move: () => void) => { const times: number[] = []; let last = performance.now(); for (let i = 0; i < 60; i++) { move(); renderer.request(); await new Promise(requestAnimationFrame); const now = performance.now(); times.push(now - last); last = now; } times.sort((a, b) => a - b); return { median: Math.round(times[30]), worst: Math.round(times[59]) }; };
    const near = await frames(() => view.pan(7, 3)); view.home(); view.zoomBy(0.02, 400, 300); const far = await frames(() => view.pan(7, 3));
    return { near, far, text: session.exportText().length / session.store.size, base: !!base };
  });
  console.log(JSON.stringify(result)); expect(result.near.median).toBeLessThan(40);
});
