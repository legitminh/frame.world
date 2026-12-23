import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });

test('without a world server or sign-in, everything but visiting and accounts works', async ({ page }) => {
  const errors: string[] = [], outside: string[] = []; page.on('pageerror', (error) => errors.push(error.message)); page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('request', (request) => { if (!/^(http:\/\/localhost:5175|data:|blob:)/.test(request.url())) outside.push(request.url()); }); page.on('websocket', (socket) => outside.push(socket.url()));
  await page.goto('http://localhost:5175/'); await button(page, 'enter world').click();
  await button(page, 'object').click(); await button(page, 'add object').click(); await expect(button(page, 'object 1')).toBeVisible();
  await button(page, 'brush 1').click(); await page.mouse.move(700, 500); await page.mouse.down(); await page.mouse.move(900, 600, { steps: 5 }); await page.mouse.up(); await expect(button(page, 'undo')).toBeEnabled();
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await button(page, 'chat').click(); await page.keyboard.type('/2d6+3'); await page.keyboard.press('Enter'); await expect(page.locator('.chat li.roll')).toHaveCount(1);
  await page.waitForTimeout(150); await page.keyboard.type('hello'); await page.keyboard.press('Enter'); await expect(page.locator('.chat li.say')).toHaveCount(1); await page.waitForTimeout(150);
  // Up and down go through what was sent, as typed, and back to the line being written.
  const field = page.getByRole('textbox', { name: 'message' }); await page.keyboard.type('dra');
  await page.keyboard.press('ArrowUp'); await expect(field).toHaveValue('hello'); await page.keyboard.press('ArrowUp'); await expect(field).toHaveValue('/2d6+3'); await page.keyboard.press('ArrowUp'); await expect(field).toHaveValue('/2d6+3');
  await page.keyboard.press('ArrowDown'); await expect(field).toHaveValue('hello'); await page.keyboard.press('ArrowDown'); await expect(field).toHaveValue('dra'); await page.keyboard.type('ft'); await expect(field).toHaveValue('draft');
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await page.keyboard.type('0'); await page.keyboard.press('Enter'); await expect(page.locator('.chat li.roll').last()).toContainText('2d6+30'); await expect(page.locator('.chat li.roll')).toHaveCount(2);
  await page.waitForTimeout(150); await expect(field).toHaveValue(''); await page.keyboard.press('Escape');
  await expect(button(page, /^permission/)).toHaveCount(0);
  await button(page, 'visit another world').click(); await expect(page.getByText('no other worlds to visit')).toBeVisible();
  await button(page, 'config').click(); await expect(button(page, 'copy link')).toHaveCount(0);
  const download = page.waitForEvent('download'); await button(page, 'export this world').click(); const text = readFileSync(await (await download).path());
  await button(page, '2d sphere').click(); await expect(button(page, /^2d sphere ✓/)).toBeVisible();
  await button(page, 'start empty').click(); await button(page, 'replace').click(); await button(page, 'object').click(); await expect(button(page, 'object 1')).toHaveCount(0);
  await button(page, 'config').click(); await page.locator('input[type=file]').setInputFiles({ name: 'mine.world', mimeType: 'text/plain', buffer: text }); await button(page, 'replace').click();
  await button(page, 'object').click(); await expect(button(page, 'object 1')).toBeVisible();
  // Out to the home screen, where the settings are, and back to the same world.
  for (let i = 0; i < 6 && !await button(page, 'enter world').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(100); }
  await expect(button(page, /sign in/)).toHaveCount(0); await expect(page.getByText('this site has no sign-in')).toBeVisible();
  await button(page, 'enter world').click(); await button(page, 'object').click(); await expect(button(page, 'object 1')).toBeVisible();
  expect(outside).toEqual([]); expect(errors).toEqual([]);
});

test('a world server that is down leaves you in your own world', async ({ page }) => {
  await page.routeWebSocket(/\/world\//, (socket) => socket.close()); await page.goto('/#world');
  await expect(button(page, 'brush 1')).toBeVisible(); await expect(page.getByText('cannot be reached')).toBeVisible();
});
