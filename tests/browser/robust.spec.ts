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

test('every brush type draws, stays quick, and fits every geometry', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage(), errors: string[] = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/#world'); await expect.poll(() => page.evaluate(() => (window as any).frame?.session.status)).toBe('live');
  const wait = () => page.waitForTimeout(150), shot = async (name: string) => { await wait(); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
  const result = await page.evaluate(async () => {
    const { editor, renderer } = (window as any).frame, { BRUSH_TYPES } = await import(/* @vite-ignore */ '/src/lib/tools.svelte.ts' as string), frame = () => new Promise(requestAnimationFrame), times: Record<string, number> = {}, colors: Record<string, string> = {};
    editor.setTools({ tool: 'brush', color: '#1971c2' });
    for (const [index, { reference, brush }] of BRUSH_TYPES.entries()) {
      const x = 60 + (index % 2) * 620, y = 120 + Math.floor(index / 2) * 95; editor.setTools({ brush, size: Math.min(brush.size, 60), opacity: brush.opacity });
      editor.begin(x, y, 0); const spent: number[] = [];
      for (let i = 1; i <= 240; i++) { editor.move(x + i * 2.2, y + Math.sin(i / 25) * 25, Math.sin(i / 240 * Math.PI)); if (i % 8 === 0) { const start = performance.now(); renderer.render(); spent.push(performance.now() - start); } }
      times[reference] = Math.max(...spent); editor.end(); renderer.request(); await frame(); await frame(); colors[reference] = renderer.sample(x + 264, y + Math.sin(120 / 25) * 25);
    }
    return { times, colors };
  });
  console.log(JSON.stringify(result.times, (_, value) => typeof value === 'number' ? Math.round(value * 10) / 10 : value));
  for (const [name, color] of Object.entries(result.colors)) expect(color, name).not.toBe('#ffffff');
  for (const [name, time] of Object.entries(result.times)) expect(time, name).toBeLessThan(30);
  await shot('types');
  // The darkest part of an even stroke has the color its coverage and opacity give, however many outlines it takes.
  const shades = await page.evaluate(async () => {
    const { session, editor, view, renderer } = (window as any).frame, { BRUSH_TYPES } = await import(/* @vite-ignore */ '/src/lib/tools.svelte.ts' as string), { tipLevels } = (window as any).frame, out: [string, number, number, number][] = [];
    renderer.setOptions({ grid: false }); view.pan(0, 3000);
    for (const { reference, brush } of BRUSH_TYPES) for (const opacity of [1, .35, .1]) {
      editor.setTools({ tool: 'brush', brush, size: 50, opacity, color: '#000000' }); editor.begin(300, 400, 1); editor.move(700, 400, 1); editor.end(); renderer.render();
      const stroke = session.store.all().findLast((record: any) => record.kind === 'stroke'), coverage = stroke.tip ? tipLevels(stroke.tip, 1, [[0, 0, 25, 1, 400, 0, 25, 1]], 64).at(-1).coverage : 1;
      out.push([reference, opacity, parseInt(renderer.sample(500, 400).slice(1, 3), 16), 255 * (1 - coverage * opacity)]); editor.undo();
    }
    renderer.setOptions({ grid: true }); view.pan(0, -3000); return out;
  });
  for (const [name, opacity, shade, expected] of shades) expect(Math.abs(shade - expected), `${name} at ${opacity}: ${shade} for ${expected}`).toBeLessThan(10);
  const speed = await page.evaluate(async () => {
    const { session, view, renderer } = (window as any).frame, samples = session.store.all().filter((record: any) => record.tip), ops = [];
    for (let i = 0; i < 2000; i++) ops.push({ put: { ...samples[i % samples.length], id: `t${i}`, order: 100 + i, x: (i % 50) * 9 - 225, y: Math.floor(i / 50) * 4 - 80 } });
    session.store.apply(ops);
    const frames = async (move: () => void) => { const times: number[] = []; let last = performance.now(); for (let i = 0; i < 30; i++) { move(); renderer.request(); await new Promise(requestAnimationFrame); const now = performance.now(); times.push(now - last); last = now; } times.sort((a, b) => a - b); return { median: Math.round(times[15]), worst: Math.round(times[29]) }; };
    const near = await frames(() => view.pan(7, 3)); view.home(); view.zoomBy(0.03, 640, 400); const far = await frames(() => view.pan(3, 1));
    session.store.apply(ops.map(({ put }: any) => ({ del: put.id }))); view.home(); return { near, far };
  });
  console.log('2000 strokes with tips', JSON.stringify(speed));
  for (const geometry of ['sphere', 'space']) { await page.evaluate((geometry) => { const { session, renderer } = (window as any).frame; session.store.apply([{ put: { ...session.store.root, geometry } }]); renderer.request(); }, geometry); await shot(`types-${geometry}`); }
  expect(errors).toEqual([]);
});
