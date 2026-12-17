// “录入随访”第一次点击“保存”不落空的浏览器冒烟测试（合成数据，不连接任何数据库）。
// 运行：node tests/ui/visit-entry-click-smoke.mjs   成功时打印 VISIT_ENTRY_CLICK_UI_OK。
// 试用反馈：输入研究编号后直接点“保存”，第一次点击没有保存。原因是研究编号栏失焦时上方的患者信息框
// 从收起变为展开，把按钮挤到下方，鼠标按下和松开落在不同位置，浏览器不产生点击。
// 本测试像真人一样在“按下前”量好按钮位置，再按下、松开；不用 page.click（它会等布局稳定后再点，掩盖问题）。
// 覆盖：1280 宽、390 宽（先把按钮滚动到可见处）、390 宽且软键盘占去下半屏、390 宽大字号；
// 390 宽且关闭滚动锚定（iOS Safari 的行为）；编号最后填写且立即点击、编号最后填写且停顿后点击、先填编号再填数值。
// SITE_ROOT 可指向另一份 site/ 目录，用来确认旧版本确实会落空（测试能发现问题）。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(process.env.SITE_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../site'));
const EXPECT_FAIL = process.env.EXPECT_FIRST_CLICK_LOST === '1';

const PROBE = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head>
<body><datalist id="patientCodeOptions"><option value="TEST001"></option></datalist><script type="module">
import { createFollowupDialogs } from '/lib/followup-dialogs.js';
const last = [{ visit_date: '2026-06-01', sbp: 136, dbp: 82, scr_umol_l: 145, upcr: 700 }];
const query = { select() { return query; }, eq() { return query; }, order() { return query; }, limit() { return query; }, abortSignal() { return query; },
  maybeSingle() { return Promise.resolve({ data: null, error: null }); },
  then(resolve, reject) { return new Promise(r => setTimeout(r, 120)).then(() => ({ data: last, error: null })).then(resolve, reject); } };
window.__rpc = [];
const sb = { from() { return query; }, rpc: async (name, body) => { window.__rpc.push([name, body]); return { data: { inserted: 1, updated: 0, skipped: 0, total: 1 }, error: null }; } };
const row = { patient_code: 'TEST001', baseline_date: '2026-03-01', last_visit_date: '2026-06-01', next_due_date: '2026-08-30', followup_state: 'overdue', followup_status: 'active', consent_status: 'consented', visit_count: 1 };
const deps = { sb, can: () => true, capture: () => ({ project: { id: '10000000-0000-4000-8000-000000000001', name: '合成项目' } }), toast: t => { window.__toast = t; },
  getRow: code => code === 'TEST001' ? row : null, rowsLoaded: () => true, containsPII: () => false, isCurrent: () => true,
  assertCurrent: () => {}, errorMessage: e => String(e?.message || e), setBusy: () => {}, onSaved: () => { window.__saved = (window.__saved || 0) + 1; },
  openHistory: () => {}, canManageLinks: () => true, clearSelection: () => {}, getProject: () => ({ id: 'p' }), linkOrigin: () => location.origin, describeActors: async () => new Map() };
window.__dialogs = createFollowupDialogs(deps);
window.__ready = true;
</script></body></html>`;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
function startServer() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    if (rel === '/__probe.html') { res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }); res.end(PROBE); return; }
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}
function chromiumExecutable() {
  if (process.env.STAFF_UI_CHROMIUM) return process.env.STAFF_UI_CHROMIUM;
  try { if (fs.existsSync(chromium.executablePath())) return undefined; } catch { /* 使用本机已安装的版本 */ }
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  const found = (fs.existsSync(root) ? fs.readdirSync(root) : [])
    .filter(name => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .flatMap(name => [path.join(root, name, 'chrome-linux', 'chrome'), path.join(root, name, 'chrome-linux64', 'chrome')])
    .find(file => fs.existsSync(file));
  if (!found) throw new Error('未找到已安装的 Chromium。请设置 PLAYWRIGHT_BROWSERS_PATH 或 STAFF_UI_CHROMIUM；本测试不会下载浏览器。');
  return found;
}

const LAYOUTS = [
  { name: '1280 宽', viewport: { width: 1280, height: 800 } },
  { name: '390 宽', viewport: { width: 390, height: 844 }, touch: true },
  { name: '390 宽 · 软键盘弹出', viewport: { width: 390, height: 470 }, touch: true },
  { name: '390 宽 · 大字号', viewport: { width: 390, height: 844 }, touch: true, css: 'html{font-size:125%} body{font-size:20px} .small{font-size:17px}' },
  // Chromium 的滚动锚定会在可滚动的对话框里把按钮留在原处，掩盖问题；iOS Safari 没有滚动锚定。
  { name: '390 宽 · 无滚动锚定（同 Safari）', viewport: { width: 390, height: 844 }, touch: true, css: '*{overflow-anchor:none!important}' },
];
const ORDERS = ['编号最后填写·立即点击', '编号最后填写·停顿后点击', '先填编号再填数值'];

const server = await startServer();
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: chromiumExecutable(), headless: true });
const results = [];
try {
  for (const layout of LAYOUTS) {
    for (const order of ORDERS) {
      for (const input of layout.touch ? ['mouse', 'touch'] : ['mouse']) {
        const context = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: layout.viewport, hasTouch: input === 'touch', isMobile: false });
        await context.route('**/*', route => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort('blockedbyclient')));
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', e => pageErrors.push(String(e)));
        await page.goto(origin + '/__probe.html');
        await page.waitForFunction(() => window.__ready);
        if (layout.css) await page.addStyleTag({ content: layout.css });
        await page.evaluate(() => window.__dialogs.openVisitEntry(''));
        if (order === '先填编号再填数值') {
          await page.fill('#veCode', 'TEST001'); await page.press('#veCode', 'Tab');
          await page.fill('#veSbp', '134'); await page.fill('#veDbp', '82'); await page.fill('#veScr', '140');
          await page.focus('#veScr');
        } else {
          await page.fill('#veSbp', '134'); await page.fill('#veDbp', '82'); await page.fill('#veScr', '140');
          await page.click('#veCode');
          // 光标仍在编号栏：先把“保存”按钮滚动到可见处（不移动焦点），再输入编号。
          await page.evaluate(() => document.querySelector('#veSave').scrollIntoView({ block: 'center' }));
          await page.keyboard.type('TEST001');
          if (order === '编号最后填写·停顿后点击') await page.waitForTimeout(700);
        }
        await page.evaluate(() => document.querySelector('#veSave').scrollIntoView({ block: 'center' }));
        const focusedBefore = await page.evaluate(() => document.activeElement?.id || '');
        const before = await page.locator('#veSave').boundingBox();
        const x = before.x + before.width / 2, y = before.y + before.height / 2;
        assert.ok(y > 0 && y < layout.viewport.height, `${layout.name}/${order}：保存按钮不在可见区域（y=${y}），测试无效`);
        let mid;
        if (input === 'touch') {
          await page.touchscreen.tap(x, y);
          mid = before;
        } else {
          await page.mouse.move(x, y);
          await page.mouse.down();
          mid = await page.locator('#veSave').boundingBox();
          await page.mouse.up();
        }
        await page.waitForTimeout(500);
        const calls = await page.evaluate(() => window.__rpc.length);
        const contextText = await page.evaluate(() => document.querySelector('#veContext')?.textContent || '');
        const open = await page.evaluate(() => !!document.querySelector('#veSave'));
        results.push({ layout: layout.name, order, input, focusedBefore, y0: Math.round(before.y), yDown: mid ? Math.round(mid.y) : null, saveCalls: calls, closed: !open, errors: pageErrors.length });
        if (!EXPECT_FAIL) {
          assert.deepEqual(pageErrors, [], `${layout.name}/${order}/${input}：页面报错`);
          assert.equal(calls, 1, `${layout.name}/${order}/${input}：第一次点击“保存”没有提交（按下前 y=${Math.round(before.y)}，按下后 y=${mid ? Math.round(mid.y) : '—'}）`);
          if (input === 'mouse') assert.equal(Math.round(mid.y), Math.round(before.y), `${layout.name}/${order}：按住鼠标时按钮移动了`);
          assert.ok(!open, `${layout.name}/${order}/${input}：保存成功后对话框应关闭`);
        }
        if (!EXPECT_FAIL && order === '编号最后填写·停顿后点击') {
          // 患者信息在停顿期间已显示（不必等离开编号栏）。
          const page2 = await context.newPage();
          await page2.goto(origin + '/__probe.html');
          await page2.waitForFunction(() => window.__ready);
          await page2.evaluate(() => window.__dialogs.openVisitEntry(''));
          assert.match(await page2.evaluate(() => getComputedStyle(document.querySelector('#veContext'), '::before').content), /输入研究编号后/, '空信息框应显示一行提示，而不是收起');
          const h0 = (await page2.locator('#veContext').boundingBox()).height;
          await page2.click('#veCode'); await page2.keyboard.type('TEST001');
          await page2.waitForFunction(() => /基线日期 2026-03-01/.test(document.querySelector('#veContext').textContent), null, { timeout: 3000 });
          assert.ok(h0 > 10, '空信息框应保留高度');
          assert.equal(await page2.evaluate(() => document.activeElement?.id), 'veCode', '输入时不应移走焦点');
          await page2.close();
        }
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}
console.table(results);
if (EXPECT_FAIL) {
  const lost = results.filter(r => r.saveCalls === 0);
  assert.ok(lost.length > 0, '旧版本应至少在一种情形下第一次点击落空');
  console.log(`VISIT_ENTRY_CLICK_BASELINE_REPRODUCED ${lost.length}/${results.length}`);
} else {
  console.log(`VISIT_ENTRY_CLICK_UI_OK ${results.length} cases`);
}
