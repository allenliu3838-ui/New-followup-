// Called only by the synthetic recovery fixture, after the canonical migrations.
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {normalizeImportRow,parseRegistryCsv,VISIT_IMPORT_FIELDS} from '../site/lib/registry-data.js';

export async function verifySelfResearch({db,asUser,value,pass}){
  const [owner,editor,analyst,reader,other]=Array.from({length:5},()=>randomUUID());
  const mail=id=>id+'@example.invalid';
  for(const id of [owner,editor,analyst,reader,other])
    await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[id,mail(id)]);
  const project=await asUser(owner,async()=>(await value("select public.create_project('模拟血肌酐随访','SIM','GENERAL') as id")).id);
  for(const [id,role] of [[editor,'editor'],[analyst,'analyst'],[reader,'viewer']])
    await asUser(owner,()=>value('select public.add_project_member($1,$2,$3)',[project,mail(id),role]));
  const batch = (actor,kind,rows,id=randomUUID()) => asUser(actor,async()=>
    (await value('select public.import_registry_rows($1,$2,$3,$4) as r',[project,kind,JSON.stringify(rows),id])).r);
  const visits = () => asUser(reader,async()=>(await db.query(
    'select id,patient_code,scr_umol_l,visit_date::text as day,sbp from public.visits_long where project_id=$1 order by patient_code,visit_date',[project])).rows);
  const baseline=['0001','0002'].map(patient_code=>normalizeImportRow('baseline',{patient_code,baseline_date:'2025-01-01'}));
  assert.equal((await batch(owner,'baseline',baseline)).inserted,2);
  const csv='\ufeff'+VISIT_IMPORT_FIELDS.join(',')+'\r\n0001,2025-02-01,,,96,,,,,\r\n0002,2025-02-01,,,110,,,,,\r\n';
  const rows=parseRegistryCsv(csv).data.map(v=>normalizeImportRow('visits',v));
  assert.equal(rows[0].patient_code,'0001');
  for(const extra of [{uf_l:2},{uacr:25},{weight_kg:56,scr_umol_l:''},{scr_umol_l:'1.1'}])
    assert.throws(()=>normalizeImportRow('visits',{...rows[0],...extra}));
  const key=randomUUID();
  assert.equal((await batch(editor,'visits',rows,key)).inserted,2);
  const got=await visits();
  assert.deepEqual(got.map(v=>[v.patient_code,v.day,Number(v.scr_umol_l),v.sbp]),[
    ['0001','2025-02-01',96,null],['0002','2025-02-01',110,null]]);
  pass('one synthetic centre, two baseline rows, BOM CSV, dates, leading zeros, units and missing values');
  const retry = await batch(editor,'visits',rows,key);
  assert.ok(retry);
  assert.deepEqual(await visits(),got);
  const third={...rows[0],visit_date:'2025-03-01'};
  await assert.rejects(batch(editor,'visits',[third,{...third,patient_code:'UNKNOWN'}]));
  assert.deepEqual(await visits(),got);
  for(const actor of [reader,analyst,other]) await assert.rejects(batch(actor,'visits',[third]));
  assert.equal((await asUser(other,()=>db.query('select id from public.visits_long where project_id=$1',[project]))).rows.length,0);
  pass('same batch retry, atomic rejection, no cross-project access, reader and analyst cannot write');
  const change=reason=>asUser(editor,()=>value("select public.correct_registry_record($1,'visits_long',$2,$3,$4)",[project,got[0].id,JSON.stringify({scr_umol_l:99}),reason]));
  await assert.rejects(change(''));
  await change('复核虚构随访记录后更正');
  assert.equal(Number((await visits())[0].scr_umol_l),99);
  const audit=await value("select change_reason,changed_by from public.field_audit_log where project_id=$1 and record_id=$2 and field_name='scr_umol_l' and change_reason=$3",[project,got[0].id,'复核虚构随访记录后更正']);
  assert.equal(audit.changed_by,editor);
  pass('correction requires a reason and leaves an attributable audit row');
  const freeze=who=>asUser(who,async()=>(await value('select public.create_registry_export($1,$2) as e',[project,randomUUID()])).e);
  const first=await freeze(analyst);
  const tbl=JSON.parse(first.content_text).tables;
  assert.equal(tbl.visits_long.length,2);
  assert.equal(Number(tbl.visits_long.find(v=>v.patient_code==='0001').scr_umol_l),99);
  assert.equal((await batch(editor,'visits',[third])).inserted,1);
  const again=await asUser(owner,async()=>(await value('select public.get_registry_export($1) as e',[first.id])).e);
  assert.equal(again.content_text,first.content_text);
  assert.equal(createHash('sha256').update(again.content_text).digest('hex'),first.content_sha256);
  assert.equal(JSON.parse((await freeze(owner)).content_text).tables.visits_long.length,3);
  await assert.rejects(freeze(reader));
  pass('frozen content and SHA-256 unchanged after another visit, next freeze includes it');
  await db.query("update public.user_profiles set account_trial_expires_at=now()-interval '1 day' where user_id=$1",[owner]);
  await db.query('select public._sync_account_projects($1)',[owner]);
  await assert.rejects(batch(editor,'visits',[{...third,visit_date:'2025-04-01'}]));
  assert.equal((await visits()).length,3);
  assert.equal(JSON.parse((await freeze(analyst)).content_text).tables.visits_long.length,3);
  pass('owner trial expiration prevents editor writes but analysts still export');
}
