// Only used by the existing synthetic staff fixture. All HTTP(S) is routed locally.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { VISIT_IMPORT_FIELDS } from '../../site/lib/registry-data.js';

export async function verifyGuide({browser,origin,openWorkspace,access,shot,defaultData}) {
  {
    const {context,page,mock,pageErrors} = await openWorkspace(browser,origin,{
      data:{ ...defaultData, projects:[], overviews:[] }, expect:'new'
    });
    assert.equal(await page.locator('#selfResearch [aria-current=step]').getAttribute('data-step'),'0');
    assert.equal(await page.isDisabled('#btnCreateProject'),false);
    assert.equal(mock.rpcCalls('create_project').length,0);
    await shot(page,'guide-new');
    assert.deepEqual(pageErrors,[]);
    assert.deepEqual(mock.external,[]);
    await context.close();
  }
  {
    const {context,page}=await openWorkspace(browser,origin,{path:'/staff.html#selfResearch'});
    await page.locator('#selfResearch[open] [data-step="1"]').waitFor({timeout:5000});
    await context.close();
  }
  for (const role of ['owner','editor','analyst','viewer','expired']) {
    const writer = ['owner','editor'].includes(role);
    const canExport = ['owner','analyst','expired'].includes(role);
    const {context,page:p,mock,pageErrors} = await openWorkspace(browser,origin,{
      access:{ ...access,role:role==='expired'?'owner':role,can_write:writer,can_export:canExport,
        write_block_reason:role==='expired'?'trial_expired':null }
    });
    p.setDefaultTimeout(5000);
    const guide=p.locator('#selfResearch');
    const act=k=>guide.locator('[data-rg="'+k+'"]');
    const step=n=>guide.locator('[data-step="'+n+'"]').click();
    await p.click('#researchNav');
    await step(1);
    for(const key of ['base','visit','import','csv']) assert.equal(await act(key).isEnabled(),writer,role+' '+key);
    await step(2);
    await guide.locator('.rg-metrics b').first().waitFor();
    assert.deepEqual(await guide.locator('.rg-metrics b').allTextContents(),['9','13','69.2%','3']);
    await step(3);
    assert.equal(await act('export').isEnabled(),canExport);
    if(canExport) await act('export').click();
    assert.equal(mock.rpcCalls('create_registry_export').length,0,'navigation may not freeze data');
    if(role==='owner'){
      await step(0);
      await guide.locator('select').selectOption('KTX');
      await act('prepare').click();
      assert.equal(await p.inputValue('#projModule'),'KTX');
      assert.equal(await p.evaluate(()=>document.activeElement.id),'projCenter');
      await p.fill('#projName','已有模拟草稿');
      await act('prepare').click();
      assert.equal(await p.inputValue('#projName'),'已有模拟草稿');
      assert.equal(mock.rpcCalls('create_project').length,0);
      await step(1);
      const [d]=await Promise.all([p.waitForEvent('download'),act('csv').click()]);
      assert.equal(fs.readFileSync(await d.path(),'utf8').trim(),VISIT_IMPORT_FIELDS.join(','));
      for(const [key,id] of [['base','patCode'],['board','boardSection'],['import','importSection']]){
        await act(key).click();assert.equal(await p.evaluate(()=>document.activeElement.id),id);
      }
      await step(2);
      await act('check').click();
      assert.equal(await p.evaluate(()=>document.activeElement.id),'issuePanel');
      await p.locator('#selfResearch').evaluate(el=>el.scrollIntoView({block:'center'}));
      await shot(p,'guide-desktop');
      await p.setViewportSize({width:375,height:812});
      for(const n of [0,1,2,3]){
        await step(n);
        assert.ok(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'guide width at '+n);
      }
      await step(2);
      await p.locator('#selfResearch').evaluate(el=>el.scrollIntoView({block:'center'}));
      await shot(p,'guide-mobile');
      await step(1);await act('visit').click();
      await p.locator('#veCode').waitFor();
    }
    assert.deepEqual(mock.external,[]);assert.deepEqual(pageErrors,[]);
    await context.close();
  }
  // A failed optional JS download must not prevent the real workspace from starting.
  const {context,page,mock}=await openWorkspace(browser,origin);
  await context.route('**/lib/self-research.js*',r=>r.abort());
  await page.reload();
  await page.locator('#patientsList tbody tr[data-patient-code]').first().waitFor({timeout:10000});
  assert.equal(await page.locator('#selfResearch').isVisible(),false);
  assert.equal(await page.locator('#researchNav').isVisible(),false);
  assert.equal(await page.locator('#btnOpenVisitEntry').isEnabled(),true);
  assert.deepEqual(mock.external,[]);
  await context.close();
  console.log('SELF_RESEARCH_GUIDE_OK roles, forms, fields, resize, permissions, failed module fallback');
}
