// Emulate the deployed URL using ONLY local assets. Abort unknown requests, including analytics.
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app='https://kidneysphereregistry.cn/registry-practice.html';
const logo='https://kidneysphereregistry.cn/assets/kidneysphere-ai.png';
const browser=await chromium.launch({executablePath:process.env.STAFF_UI_CHROMIUM,headless:true});
try {
 for (const width of [1366,375]){
   const ctx=await browser.newContext({viewport:{width,height:875},offline:true,locale:'zh-CN'});
   const bad=[];
   await ctx.route('**/*',r=>{
     if (r.request().method()==='GET'){
       if (r.request().url()===app) return r.fulfill({path:'site/registry-practice.html',contentType:'text/html;charset=UTF-8'});
       if (r.request().url()===logo) return r.fulfill({path:'site/assets/kidneysphere-ai.png',contentType:'image/png'});
     }
     bad.push(r.request().url().slice(0,100));return r.abort();
   });
   const p=await ctx.newPage();
   p.setDefaultTimeout(5000);
   p.on('pageerror',e=>bad.push(e.message));
   const check=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   const click=s=>p.locator(s).first().click();
   for(let i=0;i<3;i++){
     await p.goto(app+'#start');await p.reload();
     await p.waitForFunction(()=>typeof state==='object' && state?.counts);
     assert.equal(await p.evaluate(()=>state.projectId),'SIM-REG-HD-01');
     await check();
     if(!i&&process.env.STAFF_UI_SCREENSHOT_DIR)await p.screenshot({path:process.env.STAFF_UI_SCREENSHOT_DIR+'/practice-'+width+'.png'});
     await click('[data-model="'+i+'"]');await check();
     await click('[data-step="2"]');await check();
     await click('#saveVisit');assert.match(await p.innerText('#msg'),/未保存/);
     await click('#fillSample');await click('#saveVisit');await check();
     assert.match(await p.innerText('#start'),/1 条随访/);
     await click('#another');await click('#fillSample');await click('#saveVisit');
     assert.match(await p.innerText('#start'),/2 条随访/);
     const [d]=await Promise.all([p.waitForEvent('download'),click('[data-take="report"]')]);
     const html=fs.readFileSync(await d.path(),'utf8');
     assert.match(html,/模拟练习结果/);assert(!html.includes('<script'));
     assert.equal(await p.locator('#toRegistry a').getAttribute('href'),'/staff#selfResearch');
     await click('#openDesk');await click('[href="#assistantPanel"]');
     const act=async (k,stage)=>{
       await click('[data-action="'+k+'"]');
       await p.waitForFunction(expected=>state.stage===expected,stage);
     };
     await act('locate','已核对原值');await check();
     await act('ask','已询证');await act('reply','待人工裁定');
     assert(await p.isDisabled('#approve'));
     await p.selectOption('#choice','1');await p.check('#acknowledge');await click('#approve');
     await p.waitForFunction(()=>state.stage==='待复算' && state.counts===null);
     await act('recompute','已裁定并复算');
     assert.equal(await p.evaluate(()=>state.counts.currentRows),7);
     await click('[href="#exportSection"]');await click('#freeze');
     await p.waitForSelector('[data-version]');
     assert.equal(await p.evaluate(()=>versions[0].checksum.length),64);
   }
   assert.deepEqual(bad,[]);await ctx.close();
   console.log('PRACTICE_OK '+width+'px: HD, CKD, KTR, QC link, reports, no outbound requests');
 }
}finally{await browser.close()}
