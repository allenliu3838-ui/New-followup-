// The host owns authentication, all records, all writes, QC and snapshots.
export function mountResearchGuide(root,readAccess,columns,readOverview=()=>null){
  if (!root) return null;
  const by=id=>document.getElementById(id);
  const plans={GENERAL:'慢性肾脏病随访',IGAN:'IgA 肾病随访',KTX:'肾移植术后随访'};
  const info=[
    ['确定研究对象和观察指标','每个项目对应一个中心。选择方向后可预填原表单，核对中心和随访间隔，再自行确认。'],
    ['先登记基线，再添加随访','用研究编号关联同一位研究对象。批量导入前先下载随访空表，按研究编号和访视日期整理，再预览每一行。'],
    ['逐条检查异常记录','先加载未解决的问题，按提示核实原始记录并保留更正原因。读取失败或没有加载时，不能认定质控通过。'],
    ['保留可复核的数据版本','核实项目、数据范围和未解决问题。需要固定版本时，在原导出区手动冻结，再下载对应版本的分析包。']
  ];
  let step=0,choice='GENERAL',prev='',touched=false;
  const state=()=>{const a=readAccess();return {...a,ready:!!(a.project&&a.read)}};
  const button=(id,label,allow=true,primary=false)=>`<button type="button" data-rg="${id}" class="${primary?'rg-main':''}" ${allow?'':'disabled'}>${label}</button>`;
  // Only display aggregate counts returned for this exact project. No requests or patient data.
  function updateMetrics(){
    const view = root.querySelector('.rg-metrics');
    if (!view) return;
    const s = state();
    const o = readOverview();
    view.replaceChildren();
    if (!s.ready || !o || o.project_id !== s.project) {
      view.textContent = '尚未取得本项目的概览，请稍后核对。';
      return;
    }
    const count = value => {
      if (!/^(0|[1-9]\d*)$/.test(String(value))) return null;
      const n = Number(value);
      return Number.isSafeInteger(n) ? n : null;
    };
    const total = count(o.n_visits);
    const complete = count(o.n_core_complete_visits);
    const ratio = total && complete !== null && complete <= total
      ? (complete * 100 / total).toFixed(1) + '%' : null;
    for (const [label,value] of [
      ['入组人数',count(o.n_patients)], ['随访记录',total],
      ['核心四项完整率',ratio], ['待处理质控问题',count(o.n_open_issues)]
    ]) {
      const tile = document.createElement('div');
      const number = document.createElement('b');
      number.textContent = value ?? '—';
      tile.append(label,number);
      view.append(tile);
    }
  }
  function draw(){
    const s=state(),w=s.ready&&s.write,x=s.ready&&s.exportable;
    const status=!s.project?'尚未选择项目':!s.ready?'项目权限待确认':w?(x?'可以录入和导出':'可以录入'):(x?'仅可查看和导出':'仅可查看');
    const hint=!s.project?'请先创建或选择一个项目。':!s.ready?'暂时无法确认权限，请重新选择项目。':step===1&&!w?'当前项目不能录入或导入，可查看随访看板。':step===3&&!x?'当前角色没有导出权限。':'';
    const actions=[
      button('prepare','预填建项表单',true,true)+button('projects','选择已有项目'),
      button('base','登记基线',w,true)+button('visit','打开随访表单',w)+button('import','批量导入',w)+button('csv','下载随访空表',w)+button('board','随访看板',s.ready),
      button('assistant','科研智能助手',s.ready,true)+button('check','查看质控问题',s.ready)+button('board','回看随访记录',s.ready),
      button('export','前往冻结与导出',x,true)+button('check','回看质控问题',s.ready)
    ];
    root.innerHTML=`<div class="rg-top"><strong>自助科研</strong><span>${status}</span><a href="/registry-workshop.html" target="_blank" rel="noopener noreferrer">用模拟数据练习 ↗</a></div>
    <div class="rg-tabs" role="group" aria-label="科研步骤">${['建立项目','登记数据','检查问题','冻结导出'].map((v,i)=>`<button type="button" data-step="${i}" aria-current="${step===i?'step':'false'}"><i>0${i+1}</i>${v}</button>`).join('')}</div>
    <div class="rg-body"><h3 tabindex="-1">${info[step][0]}</h3><p>${info[step][1]}</p>
    ${step===0?`<label>研究方向 <select data-plan>${Object.entries(plans).map(([k,v])=>`<option value="${k}" ${choice===k?'selected':''}>${v}</option>`).join('')}</select></label>`:''}
    ${step===1?'<p>随访表的血肌酐（scr_umol_l）用 μmol/L。仅有体重无法导入，请回查原始记录。超滤量和透析时长仅供练习。</p>':''}
    ${step===1?'<details class="rg-fields"><summary>核对字段和单位</summary><p>保留研究编号的前导零。随访表的 upcr 对应尿蛋白肌酐比，请勿填入尿白蛋白肌酐比（UACR）。若项目化验目录支持 UACR，可在化验记录中核实项目和单位后另行登记。缺失值留空，不能填 0 代替。</p></details>':''}
    ${step>=2&&s.ready?'<div class="rg-metrics" aria-live="polite"></div><p class="rg-foot">来自当前项目概览。完整率按已登记随访计算，横线表示暂无可用数值。以实际质控清单和冻结包为准。</p>':''}
    ${step!==0&&hint?`<p class="rg-help">${hint}</p>`:''}
    <div class="rg-actions">${actions[step]}</div><div class="rg-msg" role="status"></div></div>`;
    updateMetrics();
  }
  const msg=t=>{root.querySelector('.rg-msg').textContent=t};
  function go(id){
    const n=by(id);if(!n||n.closest('[hidden]')||n.disabled)return msg('该入口暂不可用，请检查项目或权限。');
    for(let e=n;e;e=e.parentElement)if(e.tagName==='DETAILS')e.open=true;
    if(!n.getClientRects().length)return msg('该区域尚未开放，请先核实当前项目。');
    if(id==='btnOpenVisitEntry') { n.click(); return; }
    if(n.tabIndex<0)n.tabIndex=-1;
    n.focus({preventScroll:true});n.scrollIntoView({block:'center'});
  }
  for(const id of ['projModule','projInterval','projDesc','projCenter','projName']){
    for(const e of ['change','input'])by(id)?.addEventListener(e,()=>{touched=true});
  }
  root.addEventListener('change',e=>{if(e.target.matches('[data-plan]')&&Object.hasOwn(plans,e.target.value))choice=e.target.value});
  root.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b||b.disabled)return;
    if(b.hasAttribute('data-step')){step=Number(b.dataset.step);draw();root.querySelector('h3').focus({preventScroll:true});return}
    const k=b.dataset.rg,s=state();
    if(!['prepare','projects'].includes(k)&&(!s.ready||(['base','visit','csv','import'].includes(k)&&!s.write)||(k==='export'&&!s.exportable))){draw();return msg('请核实当前项目权限。')}
    if(k==='prepare'){
      const name=by('projName'),mod=by('projModule'),center=by('projCenter'),period=by('projInterval'),desc=by('projDesc');
      if(!name||!mod||!period||!center||!desc||!by('btnCreateProject')||by('btnCreateProject').disabled||mod.disabled||name.disabled)return msg('当前不可建项，请先核对账户状态。');
      if(touched||name.value||center.value||desc.value||mod.selectedIndex!==0||period.value!==period.defaultValue){
        msg('保留了已有的建项内容，请直接核对表单。');return go('projName');
      }
      if(![...mod.options].some(o=>o.value===choice))return msg('当前版本没有这个模块，请自行选取。');
      name.value=plans[choice];mod.value=choice;msg('已预填名称和模块，尚未提交。');return go('projCenter');
    }
    if(k==='csv'){
      const url=URL.createObjectURL(new Blob(['\ufeff'+columns.join(',')+'\r\n'],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');
      a.href=url;a.download='visits_blank.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),15000);return msg('已生成仅含表头的随访空表。导入时请选择随访类型。');
    }
    const target={assistant:'assistantPanel',projects:'projectSection',base:'patCode',visit:'btnOpenVisitEntry',import:'importSection',board:'boardSection',check:'issuePanel',export:'exportSection'}[k];
    if(target)go(target);
  });
  function refresh(){const s=state(),signature=JSON.stringify(s);if(prev!==signature){if(s.ready&&(!prev||!JSON.parse(prev).ready))step=1;prev=signature;draw()}}
  refresh();
  return {refresh,updateMetrics,reset(){step=0;prev='';choice='GENERAL';root.replaceChildren()}};
}
