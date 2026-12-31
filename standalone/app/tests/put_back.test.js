'use strict';
// After a firmware install: the dot on Settings, the question, and the ticked rows told to the host.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {_electron} = require('playwright');

const APP = path.join(__dirname, '..');
const AT = '2026-12-01T10:00:00';
let app, folder, page;

const until = async (what, check, ms = 6000) => {
  for (const end = Date.now() + ms; ;) {
    const found = await check();
    if (found) return found;
    if (Date.now() > end) throw new Error('not seen in time: ' + what);
    await new Promise(done => setTimeout(done, 20));
  }
};
const asked = () => fs.readFileSync(path.join(folder, 'sent.jsonl'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
  .filter(line => line.name === 'floorSettingsBack').map(line => line.value);
const row = (id, name, now, was, more) => ({id, name, now, was, ours: false, ...more});
const settings = {
  state: 'read', readAt: '10:00', own: 'none', categories: [], putBack: {state: 'asking', open: true, copyAt: AT, groups: {
    ticked: [row(27, 'Preset Numbering', '01A-32D', '000-127')], asked: [row(32, 'Mic In Gain', '0 dB', '21 dB')],
    floor: [row(7, 'Sample Rate', '48 kHz', '88.2 kHz', {because: 'later'})]}}};

test.before(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hxu-putback-'));
  const env = {...process.env, HXU_OFFSCREEN: '1', HXU_STUB_LOG: path.join(folder, 'sent.jsonl')};
  delete env.HXU_HOST; delete env.ELECTRON_RUN_AS_NODE;
  app = await _electron.launch({args: [APP, '--user-data-dir=' + path.join(folder, 'profile')], cwd: APP, env});
  page = await until('the page', () => app.windows().find(p => p.url().endsWith('/workbench.html')));
  await page.locator('#board .tile[data-id]').first().waitFor();
  await until('shown', () => page.evaluate(() => visible === true));
  await app.evaluate(({webContents}, text) => webContents.getAllWebContents().find(c => c.getURL().endsWith('/workbench.html')).send('page', text),
    JSON.stringify({type: 'options', options: {layout: 'workbench', classic: false, firmwareNotice: null, floorSettings: settings, drawerWidth: 328, scenePin: false}}));
});
test.after(async () => {
  if (app) await app.close();
  fs.rmSync(folder, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
});

test('the question is told on the rail, drawn, and only what is ticked goes back', async () => {
  const button = page.locator('#rail button[aria-description]', {has: page.locator('.railbox')});
  await button.waitFor();
  await button.click();
  const back = page.locator('.fs-back');
  await back.waitFor();
  const words = await back.innerText();
  for (const name of ['Preset Numbering', 'Mic In Gain', 'Sample Rate']) assert.ok(words.includes(name), name);
  assert.deepEqual(await back.locator('input[type=checkbox]').evaluateAll(all => all.map(one => one.checked)), [true, false]);
  await back.locator('button.pri').click();
  assert.deepEqual((await until('the answer', () => asked().length && asked()))[0], {do: 'putBack', ids: [27], at: AT});
});
