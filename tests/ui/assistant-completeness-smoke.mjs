// 科研智能助手“两种完整率”文案的浏览器冒烟测试（合成数据，不连接任何数据库）。
// 运行：node tests/ui/assistant-completeness-smoke.mjs   成功时打印 ASSISTANT_COMPLETENESS_UI_OK。
// 按复验建议：只说明字段是否齐全，写成“同样 8 条随访，日期和四项都齐的有 5 条。只核日期和血肌酐有 7 条。查看相差的 2 条”，
// 不声称可用于某项分析；应随访完成率另算。工作台（lib/project-assistant.js）与模拟工作台（registry-workshop.html 内联副本）文案一致。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { inspectProject, reportText } from '../../site/lib/project-assistant.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site');
const PID = '10000000-0000-4000-8000-000000000001';
const v = (n, extra) => ({ id: `40000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, project_id: PID, patient_code: `P00${n}`, visit_date: '2026-06-0' + n, sbp: 128, dbp: 80, scr_umol_l: 95, upcr: 400, updated_at: '2026-06-10T00:00:00Z', ...extra });
// 8 条：5 条日期和四项都齐；2 条只有日期和血肌酐（缺血压或 UPCR）；1 条缺血肌酐。
const VISITS = [v(1), v(2), v(3), v(4), v(5), v(6, { sbp: null, dbp: null }), v(7, { upcr: '' }), v(8, { scr_umol_l: null })];

// 1. 纯函数：计数与汇总报告文字。
const d = inspectProject(PID, VISITS, []);
assert.deepEqual([d.total, d.core, d.scr, d.hits.change], [8, 5, 7, 2]);
const report = reportText(d, '2026-12-17 10:00', '工作台');
assert.match(report, /日期和收缩压、舒张压、血肌酐、尿蛋白肌酐比都齐 5 \/ 8  62\.5%/);
assert.match(report, /只核日期和血肌酐 7 \/ 8  87\.5%/);
assert.match(report, /两种完整率相差 2 条。分母相同/);
assert.match(report, /不说明能否用于某项分析；应随访完成率另行计算/);
assert.ok(!/放宽口径|多计/.test(report), '不再用“放宽口径多计”的说法');

// 2. 页面：工作台模块渲染出的句子、按钮与筛选。
const PROBE = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><link rel="stylesheet" href="/lib/project-assistant.css"></head><body><div id="root"></div><script type="module">
import { mountAssistant } from '/lib/project-assistant.js';
const visits = ${JSON.stringify(VISITS)};
window.__qa = mountAssistant(document.getElementById('root'), { mode: '工作台', access: () => ({ read: true, project: '${PID}', epoch: 1, write: false, exportable: false }),
  read: async () => ({ visits, issues: [] }), check: async () => true });
window.__ready = true;
</script></body></html>`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  if (rel === '/__probe.html') { res.writeHead(200, { 'content-type': TYPES['.html'] }); res.end(PROBE); return; }
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
function chromiumExecutable() {
  if (process.env.STAFF_UI_CHROMIUM) return process.env.STAFF_UI_CHROMIUM;
  try { if (fs.existsSync(chromium.executablePath())) return undefined; } catch { /* 使用本机已安装的版本 */ }
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  const found = (fs.existsSync(root) ? fs.readdirSync(root) : []).filter(n => /^chromium-\d+$/.test(n))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .flatMap(n => [path.join(root, n, 'chrome-linux', 'chrome'), path.join(root, n, 'chrome-linux64', 'chrome')]).find(f => fs.existsSync(f));
  if (!found) throw new Error('未找到已安装的 Chromium。请设置 PLAYWRIGHT_BROWSERS_PATH 或 STAFF_UI_CHROMIUM；本测试不会下载浏览器。');
  return found;
}
const browser = await chromium.launch({ executablePath: chromiumExecutable(), headless: true });
try {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1280, height: 900 } });
  await context.route('**/*', route => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort('blockedbyclient')));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(origin + '/__probe.html');
  await page.waitForFunction(() => window.__ready);
  await page.click('[data-qa="scan"]');
  const aside = page.locator('.qa-compare aside');
  await aside.waitFor();
  const text = (await aside.textContent()).replace(/\s+/g, '');
  assert.ok(text.includes('同样8条随访，日期和收缩压、舒张压、血肌酐、尿蛋白肌酐比都齐的有5条。只核日期和血肌酐有7条。'), text);
  assert.ok(text.includes('查看相差的2条'), text);
  assert.ok(text.includes('只说明字段是否填写齐全，不说明能否用于某项分析'), text);
  assert.match(await page.locator('.qa-compare h3').textContent(), /两种完整率/);
  const info = await page.locator('details.qa-info').first().textContent();
  assert.match(info, /应随访完成率（按方案应随访的次数中实际完成了多少）是另一项指标，需另行计算/);
  const whole = await page.locator('#root').textContent();
  assert.ok(!/口径差异|多计|换个口径/.test(whole), '旧说法应已替换');
  await page.click('[data-qa="filter:change"].qa-btn.link');
  assert.equal(await page.locator('.qa-lines .qa-line').count(), 2, '“查看相差的 2 条”只列出这 2 条');
  assert.match(await page.locator('[aria-pressed="true"]').textContent(), /两种完整率相差 2/);
  assert.deepEqual(errors, []);
  await context.close();
} finally {
  await browser.close();
  server.close();
}

// 3. 模拟工作台内联副本与模块文案一致。
const workshop = fs.readFileSync(path.join(ROOT, 'registry-workshop.html'), 'utf8');
const moduleSource = fs.readFileSync(path.join(ROOT, 'lib/project-assistant.js'), 'utf8');
for (const phrase of ['同样 <b>', '查看相差的 ', '两种完整率相差', '只说明字段是否填写齐全，不说明能否用于某项分析', '应随访完成率（按方案应随访的次数中实际完成了多少）']) {
  assert.ok(moduleSource.includes(phrase) && workshop.includes(phrase), `文案不一致：${phrase}`);
}
assert.ok(!/放宽口径|换个口径|口径差异/.test(workshop + moduleSource), '旧说法应已从两处替换');
console.log('ASSISTANT_COMPLETENESS_UI_OK');
