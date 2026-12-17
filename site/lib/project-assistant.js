// Both the authenticated host and the isolated exercises use this module.
// No fetch, storage, database client or mutation API is available to the panel.
export const CORE = [['sbp','收缩压','mmHg'],['dbp','舒张压','mmHg'],['scr_umol_l','血肌酐','μmol/L'],['upcr','尿蛋白肌酐比','mg/g']];
export const VISIT_COLUMNS='id,project_id,patient_code,visit_date,sbp,dbp,scr_umol_l,upcr,updated_at';
export const ISSUE_COLUMNS='id,project_id,record_type,record_id,status,severity';
const esc=v=>String(v??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const filled=n=>(typeof n==='number'&&Number.isFinite(n))||(typeof n==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(n.trim())&&Number.isFinite(+n));
const okDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const percent=(a,b)=>b?(a*100/b).toFixed(1).replace(/\.0$/,'')+'%':'—';
const button=(op,label,cls='',attrs='')=>'<button type="button" class="qa-btn '+cls+'" data-qa="'+op+'" '+attrs+'>'+label+'</button>';
const rowLabel=r=>r.patient_code||'编号缺失';
const groups={todo:'待核对',missing:'资料缺项',same:'同日多条',server:'平台待处理',change:'两种完整率相差',all:'全部记录'};
export function inspectProject(pid,visits,issues){
  if(!pid||![visits,issues].every(a=>Array.isArray(a)&&a.every(r=>r?.project_id===pid&&r.id)&&new Set(a.map(r=>r.id)).size===a.length))throw Error('scope');
  if(visits.some(r=>VISIT_COLUMNS.split(',').some(k=>!Object.hasOwn(r,k)))||issues.some(x=>!x.status||!x.record_type))throw Error('projection');
  const hits=new Map(),byId=new Map(),same=new Map();
  const rows=visits.map(r=>{
    const absent=CORE.filter(([k])=>!filled(r[k])).map(a=>a[1]),valid=okDate(r.visit_date);
    if(!valid)absent.unshift('随访日期');
    const row={r,absent,core:absent.length===0,scr:valid&&filled(r.scr_umol_l),code:!!String(r.patient_code??'').trim(),same:'',server:0};
    if(row.code&&valid){const k=JSON.stringify([r.patient_code,r.visit_date]);if(!same.has(k))same.set(k,[]);same.get(k).push(row)}
    byId.set(r.id,row);return row;
  });
  let conflicts=0,open=0,other=0,accepted=0;
  for(const set of same.values())if(set.length>1){
    conflicts++;
    const values=new Set(set.map(({r})=>JSON.stringify(CORE.map(([k])=>filled(r[k])?Number(r[k]):r[k]??null))));
    for(let j=0;j<set.length;j++){const row=set[j];row.same=values.size>1?'同日四项有差异':'同日多条，四项相同';row.ordinal='同日 '+(j+1)+' / '+set.length}
  }
  for(const q of issues){
    if(q.status==='WONT_FIX'){accepted++;continue}
    if(q.status==='RESOLVED')continue;
    open++;const row=q.record_type==='visit'?byId.get(q.record_id):null;
    if(row)row.server++;else other++;
  }
  for(const row of rows){
    row.reasons=[!row.code?'研究编号缺失':'',row.absent.length?'缺项或格式待核 · '+row.absent.join('、'):'',row.same,row.server?'平台待处理 '+row.server+' 条':''].filter(Boolean);
    row.flags={todo:!!row.reasons.length,missing:!row.core||!row.code,same:!!row.same,server:!!row.server,change:row.scr&&!row.core,all:true};
    for(const flag of Object.keys(groups))if(row.flags[flag])hits.set(flag,(hits.get(flag)||0)+1);
  }
  rows.sort((a,b)=>Number(b.flags.todo)-Number(a.flags.todo)||String(a.r.patient_code).localeCompare(String(b.r.patient_code))||String(b.r.visit_date).localeCompare(String(a.r.visit_date)));
  return {pid,rows,hits:Object.fromEntries(Object.keys(groups).map(k=>[k,hits.get(k)||0])),core:rows.filter(a=>a.core).length,scr:rows.filter(a=>a.scr).length,total:rows.length,conflicts,open,other,accepted};
}
export function reportText(d,stamp,mode){
  return ['肾域·科研   /   科研智能助手',mode+'  ·  本次读取汇总  ·  '+stamp,
   '本报告不含项目名称、研究编号、行级数据和自由文本。','',
   '已登记随访记录 '+d.total+' 条',
   '日期和收缩压、舒张压、血肌酐、尿蛋白肌酐比都齐 '+d.core+' / '+d.total+'  '+percent(d.core,d.total),
   '只核日期和血肌酐 '+d.scr+' / '+d.total+'  '+percent(d.scr,d.total),
   '两种完整率相差 '+d.hits.change+' 条。分母相同，都是全部已登记随访。完整率只说明字段是否填写齐全，不说明能否用于某项分析；应随访完成率另行计算。',
   '待核对随访 '+d.hits.todo+' 条（按原记录去重），其中缺项或格式待核 '+d.hits.missing+' 条。同编号同日多条 '+d.conflicts+' 组。',
   '平台待处理问题 '+d.open+' 条，其中其他类型或无法关联随访 '+d.other+' 条。接受不修复 '+d.accepted+' 条，未视作已更正。',
   '核心四项为收缩压、舒张压、血肌酐和尿蛋白肌酐比，另须有随访日期。零分母没有可计算的比例。',
   '以项目方案为准。历史未采集或不适用的字段不自动补值。按字段和日期检查，未判定数值合理性、知情同意或入组资格。重复行保留。分批读取不代表冻结版本。未向中心发送信息。'].join('\r\n');
}
export function mountAssistant(root,host){
  let intent=0,serial=0,cache=null,stamp='',selected=-1,page=0,key='todo',phase='idle',active='',disposed=false;
  const scope=()=>{let a=host.access();return a?.read===true&&a.project?JSON.stringify([a.project,a.epoch,!!a.write,!!a.exportable]):''};
  const reset=(reason='idle')=>{++serial;cache=null;stamp='';selected=-1;key='todo';page=0;active=scope();phase=reason;draw()};
  const refresh=()=>{if(!disposed&&scope()!==active)reset()};
  const invalidate=()=>{if(!disposed&&(cache||phase==='busy'))reset('stale')};
  const matches=()=>!disposed&&active!==''&&scope()===active;
  function draw(){
    if(disposed)return;
    const a=host.access()||{},d=cache, obj=d?.rows[selected];
    let title='<div class="qa-head"><div><div class="qa-kicker">项目质控　/　'+esc(host.mode)+'</div><h2>科研智能助手</h2></div>';
    if(!matches()){root.innerHTML=title+'</div><p class="qa-empty">请选择有读取权限的项目。未加载任何随访。</p>';return}
    const head=title+'<div class="qa-acts">'+(d&&d.total&&a.exportable?button('download','下载汇总'):'')+button('scan',phase==='busy'?'正在核对…':d||phase==='stale'?'重新核对':phase==='error'?'重新读取':'开始核对','main',phase==='busy'?'disabled':'')+'</div></div>';
    if(!d){root.innerHTML=head+'<div class="qa-notice" role="status">'+({idle:'按当前项目的随访记录核对缺项、同日多条和平台待处理问题，可比较两种统计口径。',stale:'项目数据可能已变，旧结果已清除。请重新核对后再使用或下载。',busy:'正在读取本项目的随访和问题清单…',error:'未能完整读取本项目，暂时无法判断。请核实权限后重试。'}[phase])+'</div><p>原项目直接核对，无需重建或重新导入。缺项请先核对研究方案，未要求采集的字段无须补齐。只读取本项目需要的字段。不会自动更正、发消息、关闭问题或调用外部模型。</p>';return}
    let tile=(label,n,caption,tone='')=>'<div class="qa-tile '+tone+'"><span>'+label+'</span><b>'+n+'</b><small>'+caption+'</small></div>';
    let list=d.rows.map((r,i)=>({r,i})).filter(x=>x.r.flags[key]),part=list.slice(12*page,12*page+12);
    let view=head+'<div class="qa-sub" role="status">本次读取 '+esc(stamp)+' · '+(a.write?'更正须人工确认':'当前仅可查看')+' · '+(!d.total?'暂无可下载记录':a.exportable?'可下载汇总':'不可导出')+'</div>'+
    '<div class="qa-metrics">'+tile('已登记随访',d.total+' <i>条</i>','保留全部原记录')+tile('核心四项完整率',percent(d.core,d.total),d.core+' / '+d.total+' 条齐全','green')+tile('待核对随访',d.hits.todo+' <i>条</i>','按记录去重 · 同日多条 '+d.conflicts+' 组','amber')+tile('平台待处理',d.open+' <i>条</i>','其他类型或未关联 '+d.other+' 条')+'</div>';
    const gauge=(name,num)=>'<div class="qa-gauge"><span>'+name+'</span><div><i style="width:'+(d.total?num*100/d.total:0)+'%"></i></div><b>'+num+' / '+d.total+'</b></div>';
    view+='<div class="qa-compare"><div><h3>同一批随访的两种完整率</h3>'+gauge('日期 + 四项都齐',d.core)+gauge('只核日期 + 血肌酐',d.scr)+'</div><aside>'+(d.total?'同样 <b>'+d.total+'</b> 条随访，日期和收缩压、舒张压、血肌酐、尿蛋白肌酐比都齐的有 <b>'+d.core+'</b> 条。只核日期和血肌酐有 <b>'+d.scr+'</b> 条。'+(d.hits.change?'':'两种算法结果相同。'):'暂无随访，完整率不可计算。')+(d.hits.change?button('filter:change','查看相差的 '+d.hits.change+' 条 →','link'):'')+'<small>只说明字段是否填写齐全，不说明能否用于某项分析。</small></aside></div>';
    view+='<details class="qa-info"><summary>完整率怎么算、不说明什么</summary>两种完整率的分母相同：本项目全部已登记随访，每条记录计一次（同一编号同日的多条都计入）。两种都要求有有效的随访日期；一种再要求收缩压、舒张压、血肌酐、尿蛋白肌酐比（UPCR）都有值，另一种只要求血肌酐有值。0 视为有值。四项只是统一的查看口径，不能代替项目方案；方案未要求采集的字段不要补填。完整率只说明字段是否填写齐全，不判定数值是否合理、患者是否符合入组，也不说明数据能否用于某项分析。应随访完成率（按方案应随访的次数中实际完成了多少）是另一项指标，需另行计算。平台问题按问题条数统计，已接受不修复 '+d.accepted+' 条，不视为已更正。读取并非冻结版本。</details>';
    view+='<div class="qa-toolbar" role="group" aria-label="筛选核对记录">'+Object.entries(groups).map(([k,v])=>button('filter:'+k,v+' '+d.hits[k],'tab','aria-pressed="'+(key===k)+'"')).join('')+'</div>';
    if(d.total&&a.exportable)view+='<details class="qa-info"><summary>预览汇总报告 · 不含研究编号</summary><pre class="qa-report">'+esc(reportText(d,stamp,host.mode))+'</pre></details>';
    if(obj){
      const r=obj.r;
      const peers=obj.same?d.rows.map((x,j)=>({x,j})).filter(({x})=>x.r.patient_code===r.patient_code&&x.r.visit_date===r.visit_date):[];
      const compare=peers.length?'<div class="qa-peer"><strong>同日记录对照</strong><small>序号仅供本次核对，不能据此确定采集先后。</small>'+peers.map(({x,j})=>'<div class="qa-line"><b>'+x.ordinal+'</b><div>'+CORE.map(([k,n,u])=>esc(n+' '+(filled(x.r[k])?x.r[k]+' '+u:'待核'))).join(' · ')+'</div>'+(j===selected?'<small>当前记录</small>':button('detail:'+j,'切换到这条','link'))+'</div>').join('')+'</div>':'';
      view+='<section class="qa-detail" tabindex="-1"><div class="qa-head"><h3>'+esc(rowLabel(r))+'　'+esc(r.visit_date||'日期未填')+'</h3>'+button('back','收起','link')+'</div><div class="qa-values">'+CORE.map(([k,n,u])=>'<div><small>'+n+'</small><b>'+esc(filled(r[k])?r[k]:(r[k]==null||r[k]===''?'未填':'格式待核'))+'</b><small>'+u+'</small></div>').join('')+'</div>'+
      compare+'<p>'+esc(obj.reasons.join(' · ')||'当前规则未标出缺项。')+'</p><div class="qa-note"><strong>核对提纲</strong><br>'+esc(obj.same?'请比对同日各次采集的时间、来源和单位，先确认是否为两次不同的随访，不自动合并。':obj.absent.length?'请先核对方案是否要求采集。若需要，再对照原始记录，确认'+obj.absent.join('、')+'是否有记录、单位是否一致。未查到时保留缺失，不用 0 补齐。':'请回到原始记录核实采集来源和日期，并逐条查看平台已有问题。')+'<br><small>仅供人工核对，未向研究中心发送。</small></div><div class="qa-acts">'+(a.write?button('edit',host.editLabel||'核对原记录','main'):'<small>当前无更正权限</small>')+(obj.code?button('history','查看随访记录'):'')+button('issues','平台问题清单')+'</div></section>';
    }
    view+='<div class="qa-lines">'+(part.map(({r:x,i})=>'<div class="qa-line"><div><b>'+esc(rowLabel(x.r))+'</b><small>'+esc((x.r.visit_date||'日期未填')+(x.ordinal?' · '+x.ordinal:''))+'</small></div><div>'+esc(x.reasons.join(' · ')||'所查字段齐全')+'</div>'+button('detail:'+i,'查看详情','link','aria-label="查看详情 '+esc(rowLabel(x.r))+' '+esc(x.r.visit_date+(x.ordinal?' '+x.ordinal:''))+'"')+'</div>').join('')||'<div class="qa-empty">'+(d.total?'当前筛选无记录，请同时查看平台问题清单。':'尚无随访记录。')+'</div>')+'</div>';
    if(list.length>12)view+='<div class="qa-acts">'+button('prev','上一页','',!page?'disabled':'')+(page+1)+' / '+Math.ceil(list.length/12)+button('next','下一页','',12*(page+1)>=list.length?'disabled':'')+'</div>';
    view+='<div class="qa-bottom"><small>只做字段核对，不自动改写记录。平台问题和随访条数分开统计。</small>'+button('issues','查看平台问题 →','link')+'</div>';
    root.innerHTML=view;
  }
  async function scan(){
    if(!matches()||phase==='busy')return;
    reset('busy');const token=serial,pid=host.access().project;
    try{
      const response=await host.read();
      if(disposed||token!==serial)return;
      if(!matches())return reset();
      cache=inspectProject(pid,response.visits,response.issues);
      if(!cache.hits.todo)key='all';
      stamp=new Date().toLocaleString('zh-CN',{hour12:false});phase='ready';draw();
    }catch{if(!disposed&&token===serial)reset('error')}
  }
  async function act(e){
    const el=e.target.closest('[data-qa]');if(!el||!root.contains(el)||el.disabled||disposed)return;
    if(!matches())return reset();
    const action=++intent;const [op,arg]=el.dataset.qa.split(':');
    if(op==='scan')return scan();
    if(!cache)return;
    const a=host.access(),row=cache.rows[selected]?.r;
    if(['edit','history','download','issues'].includes(op)){
      const tok=serial;
      try{
        if(!await host.check()||!matches()){if(tok===serial)reset('error');return}
        const stillCurrent=()=>tok===serial&&action===intent&&!!cache&&matches()&&row===cache.rows[selected]?.r;if(!stillCurrent())return;
        if(op==='edit'&&a.write&&row)return await host.edit(row,invalidate,stillCurrent);
        if(op==='history'&&row?.patient_code)return await host.history(row,stillCurrent);
        if(op==='issues')return await host.issues();
        if(op==='download'&&a.exportable&&cache.total){el.disabled=true;try{return await host.download(reportText(cache,stamp,host.mode),stillCurrent,cache.total)}finally{el.disabled=false}}
      }catch{if(tok===serial&&intent===action)reset('error')}return;
    }
    if(op==='filter'&&Object.hasOwn(groups,arg)){key=arg;selected=-1;page=0}
    if(op==='detail'&&cache.rows[+arg])selected=Number(arg);
    if(op==='prev'||op==='next'){page+=op==='prev'?-1:1;selected=-1}
    if(op==='back')selected=-1;
    draw();if(selected>=0)root.querySelector('.qa-detail')?.focus();else if(op==='filter')root.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  }
  root.classList.add('qa-root');root.addEventListener('click',act);reset();
  return {refresh,invalidate,reset:()=>reset(),dispose(){disposed=true;serial++;cache=null;root.removeEventListener('click',act);root.replaceChildren()}};
}
