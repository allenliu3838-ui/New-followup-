// 工作台对话框：录入随访、随访链接、研究状态。
// 权限与项目上下文由 staff.js 注入；数据库 RPC 仍是唯一的权限与校验依据。
import {
  escapeHtml, localToday, researchToday, futureDateMessage, RESEARCH_TIME_ZONE_LABEL, formatLocalDateTime, buildVisitRow, visitUnitHints,
  splitBloodPressure, interpretBloodPressure,
  visitSaveMessage, validationDetails, isSameDayConflict, tokenState, revokeReasonLabel, buildFollowupLink,
  linkMessageText, revokesLinks, newLinkBlockReason, CONSENT_STATUSES, FOLLOWUP_STATUSES, FOLLOWUP_STATUS_OPTIONS, FOLLOWUP_STATES, REASON_REQUIRED_CONSENT, REASON_REQUIRED_FOLLOWUP,
  EXIT_CONSENT_STATUSES, EXIT_FOLLOWUP_STATUSES, consentDateLabel, inactiveReason,
} from '/lib/followup-board.js?v=registry-20261217-v13fix';

const TOKEN_COLUMNS = 'id,patient_code,created_at,expires_at,single_use,used_at,revoked_at,revoke_reason,active';

const BP_DEFAULT_HINT = '可在收缩压一栏直接输入或粘贴“130/80”，系统会自动拆分。';

// 研究日期输入：上限是北京时间的今天。浏览器自带的超限提示是英文且不说明时区，改为中文并写明按北京时间。
// 返回检查函数：当前有问题时返回提示文字，否则返回空字符串。
function guardResearchDate(input, label) {
  if (!input) return () => '';
  const check = () => {
    const today = researchToday();
    const value = input.value;
    const message = input.validity?.badInput ? `${label}不是有效日期，请重新选择。`
      : value && value > today ? futureDateMessage(label, today) : '';
    input.setCustomValidity(message);
    input.classList.toggle('fu-invalid', !!message);
    return message;
  };
  input.addEventListener('input', check);
  input.addEventListener('change', check);
  check();
  return check;
}

function newUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function focusable(root) {
  return [...root.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')]
    .filter(n => !n.disabled && !n.hidden && n.offsetParent !== null);
}

// 打开中的对话框及其清理函数（清除内存中的明文链接、取消在途读取）。
const openModals = new Map();

/** 关闭全部对话框（切换项目、退出登录时调用），不等待进行中的保存。 */
export function closeAllModals() {
  for (const [overlay, cleanup] of [...openModals]) {
    openModals.delete(overlay);
    try { cleanup?.(); } catch { /* 清理失败不影响关闭 */ }
    overlay.remove();
  }
}

/** 打开模态对话框。项目切换或退出登录时 staff.js 调用 closeAllModals 并移除所有 [data-registry-modal]。 */
export function openModal({ id, title, html, wide = false, onClose = null }) {
  for (const [overlay, cleanup] of [...openModals]) {
    if (overlay.dataset.registryModal !== id) continue;
    openModals.delete(overlay);
    try { cleanup?.(); } catch { /* 忽略 */ }
    overlay.remove();
  }
  document.querySelectorAll(`[data-registry-modal="${id}"]`).forEach(n => n.remove());
  const overlay = document.createElement('div');
  overlay.className = 'fu-modal-overlay';
  overlay.dataset.registryModal = id;
  overlay.innerHTML = `<section class="fu-modal${wide ? ' is-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="${id}Title">`
    + `<div class="fu-modal-head"><h2 id="${id}Title">${escapeHtml(title)}</h2><button type="button" class="fu-modal-close" data-modal-close aria-label="关闭">×</button></div>`
    + `<div class="fu-modal-body">${html}</div></section>`;
  const previous = document.activeElement;
  const onKey = event => {
    if (!overlay.isConnected) { document.removeEventListener('keydown', onKey, true); return; }
    if (event.key === 'Escape' && !overlay.dataset.busy) { event.preventDefault(); close(); }
    if (event.key === 'Tab') {
      const items = focusable(overlay);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  };
  function close() {
    if (overlay.dataset.busy) return false;
    const cleanup = openModals.get(overlay);
    openModals.delete(overlay);
    try { cleanup?.(); } catch { /* 忽略 */ }
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    if (previous?.isConnected) previous.focus?.();
    return true;
  }
  overlay.addEventListener('click', event => { if (event.target.closest('[data-modal-close]')) close(); });
  document.addEventListener('keydown', onKey, true);
  openModals.set(overlay, onClose);
  document.body.appendChild(overlay);
  const q = selector => overlay.querySelector(selector);
  return { overlay, q, close, isOpen: () => overlay.isConnected };
}

/** 页面内确认，代替浏览器的 confirm()。消息按纯文本显示。 */
export function confirmInPage(message, { title = '请确认', confirmLabel = '确认', cancelLabel = '取消' } = {}) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'fu-modal-overlay';
    overlay.dataset.registryModal = 'confirm';
    overlay.style.zIndex = '9600';
    overlay.innerHTML = `<section class="fu-modal" role="dialog" aria-modal="true" aria-labelledby="confirmTitle">`
      + `<div class="fu-modal-head"><h2 id="confirmTitle">${escapeHtml(title)}</h2></div>`
      + `<div class="fu-modal-body"><p id="confirmMessage" style="white-space:pre-wrap;margin:0 0 12px"></p>`
      + `<div class="btnbar"><button type="button" class="btn primary" data-confirm-ok>${escapeHtml(confirmLabel)}</button>`
      + `<button type="button" class="btn" data-confirm-cancel>${escapeHtml(cancelLabel)}</button></div></div></section>`;
    overlay.querySelector('#confirmMessage').textContent = String(message ?? '');
    let settled = false;
    const finish = ok => {
      if (settled) return;
      settled = true;
      window.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(ok);
    };
    const onKey = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };
    overlay.querySelector('[data-confirm-ok]').addEventListener('click', () => finish(true));
    overlay.querySelector('[data-confirm-cancel]').addEventListener('click', () => finish(false));
    // 监听挂在 window 的捕获阶段：先于下层对话框（挂在 document）收到 Escape，只关闭这个确认框。
    window.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
    overlay.querySelector('[data-confirm-cancel]').focus();
  });
}

function setFeedback(node, messages, tone = 'error', action = null) {
  if (!node) return;
  const list = (Array.isArray(messages) ? messages : [messages]).filter(Boolean);
  node.replaceChildren();
  if (!list.length) { node.removeAttribute('data-tone'); return; }
  node.dataset.tone = tone;
  node.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  if (list.length === 1) node.append(document.createTextNode(list[0]));
  else {
    node.append(document.createTextNode(list[0]));
    const ul = document.createElement('ul');
    for (const item of list.slice(1)) { const li = document.createElement('li'); li.textContent = item; ul.append(li); }
    node.append(ul);
  }
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn small';
    button.textContent = action.label;
    button.addEventListener('click', action.run);
    node.append(document.createTextNode(' '), button);
  }
}

async function copyText(text, fallbackInput) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* 继续尝试选中复制 */ }
  try {
    if (fallbackInput) { fallbackInput.focus(); fallbackInput.select(); return document.execCommand('copy'); }
  } catch { /* 忽略 */ }
  return false;
}

/**
 * deps: { sb, capture, isCurrent, assertCurrent, can, canManageLinks, setBusy, toast, errorMessage,
 *         containsPII, getRow, rowsLoaded, getProject, onSaved, clearSelection, openHistory, linkOrigin }
 */
export function createFollowupDialogs(deps) {
  const { sb } = deps;

  // ── 录入随访 ──────────────────────────────────────────────
  function openVisitEntry(initialCode = '') {
    if (!deps.can('can_write')) { deps.toast('当前项目角色或账户状态不允许录入随访。'); return null; }
    const op = deps.capture();
    const today = researchToday();
    const fixed = !!initialCode;
    let contextEpoch = 0;
    let contextAbort = null;
    let shownCode = null;      // 患者信息框当前对应的研究编号：同一编号不再清空重画（重画会让下方按钮上下跳动）
    let contextTimer = null;
    // 指针按下到这次点击结束之间不改动患者信息框的高度：
    // 输入研究编号后直接点“保存”时，输入框失焦会刷新信息框，若此时把按钮挤到别处，按下和松开落在不同位置，第一次点击就会落空。
    let pointerHeld = false;
    let releaseTimer = null;
    const afterPointer = [];
    const whenPointerFree = fn => { if (pointerHeld) afterPointer.push(fn); else fn(); };
    const releasePointer = () => {
      clearTimeout(releaseTimer); releaseTimer = null;
      if (!pointerHeld) return;
      pointerHeld = false;
      for (const fn of afterPointer.splice(0)) fn();
    };
    const pointerListeners = [
      ['pointerdown', () => { pointerHeld = true; clearTimeout(releaseTimer); }],
      // 触屏点按时 pointerup 先于失焦和 click，稍等这次点击完成再放开。
      ['pointerup', () => { clearTimeout(releaseTimer); releaseTimer = setTimeout(releasePointer, 400); }],
      ['pointercancel', releasePointer],
      ['click', () => setTimeout(releasePointer, 0)],
    ];
    for (const [type, fn] of pointerListeners) window.addEventListener(type, fn, true);
    // 使“上次记录”的在途读取失效：换人、录下一位或关闭对话框后，迟到的结果不会显示在下一位患者下面。
    const cancelContextRead = () => {
      contextEpoch += 1;
      try { contextAbort?.abort(); } catch { /* 忽略 */ }
      contextAbort = null;
    };
    const closeVisitEntry = () => {
      cancelContextRead();
      clearTimeout(contextTimer); clearTimeout(releaseTimer);
      afterPointer.length = 0;
      for (const [type, fn] of pointerListeners) window.removeEventListener(type, fn, true);
    };
    const modal = openModal({
      id: 'visitEntry',
      title: '录入随访',
      onClose: closeVisitEntry,
      html: `<p class="muted small">项目：${escapeHtml(op.project.name)}。同一患者同一天只保留一条随访；内容完全相同的重复提交不会重复保存。请只使用研究编号，勿录入姓名等身份信息。</p>
<div class="fu-grid">
  <div><label for="veCode">研究编号</label><input id="veCode" list="patientCodeOptions" autocomplete="off" maxlength="64" value="${escapeHtml(initialCode)}"${fixed ? ' readonly' : ''}/></div>
  <div><label for="veDate">随访日期</label><input id="veDate" type="date" value="${today}" max="${today}"/><div id="veDateHint" class="fu-hint small" aria-live="polite">研究日期按${RESEARCH_TIME_ZONE_LABEL}，今天是 ${today}。</div></div>
</div>
<div id="veContext" class="fu-context small" aria-live="polite"></div>
<div class="fu-grid">
  <div><label for="veSbp">收缩压（mmHg）</label><input id="veSbp" inputmode="decimal" autocomplete="off" placeholder="例如 130，或直接输入 130/80"/></div>
  <div><label for="veDbp">舒张压（mmHg）</label><input id="veDbp" inputmode="decimal" autocomplete="off" placeholder="例如 80"/></div>
</div>
<div id="veBpHint" class="fu-hint small" aria-live="polite">${BP_DEFAULT_HINT}</div>
<div class="fu-grid">
  <div><label for="veScr">血肌酐</label><div class="inline-field"><input id="veScr" inputmode="decimal" autocomplete="off"/><select id="veScrUnit" aria-label="血肌酐单位"><option value="umol">μmol/L</option><option value="mgdl">mg/dL</option></select></div><div id="veScrHint" class="fu-hint small" aria-live="polite"></div></div>
  <div><label for="veUpcr">尿蛋白肌酐比（UPCR）</label><div class="inline-field"><input id="veUpcr" inputmode="decimal" autocomplete="off"/><select id="veUpcrUnit" aria-label="尿蛋白肌酐比单位"><option value="mgg">mg/g</option><option value="gg">g/g</option></select></div><div id="veUpcrHint" class="fu-hint small" aria-live="polite"></div></div>
</div>
<div class="fu-grid">
  <div><label for="veHeight">身高（cm）</label><input id="veHeight" inputmode="decimal" autocomplete="off" placeholder="例如 145"/><div class="fu-hint small">1–17 岁患者请填写：系统按身高用 Schwartz 2009 公式估算 eGFR；成人可不填。</div></div>
  <div><label for="veWeight">体重（kg，可选）</label><input id="veWeight" inputmode="decimal" autocomplete="off" placeholder="例如 62.5"/></div>
</div>
<label for="veNotes">备注（可选，最多 500 字）</label>
<textarea id="veNotes" maxlength="500" placeholder="例如：外院复查结果补录。请勿填写姓名、电话、病案号等身份信息。"></textarea>
<div id="veNotesHint" class="fu-hint small" aria-live="polite"></div>
<p id="veMissing" class="small muted" aria-live="polite"></p>
<div id="veFeedback" class="fu-feedback"></div>
<div class="btnbar">
  <button type="button" class="btn primary" id="veSave">保存</button>
  <button type="button" class="btn" id="veSaveNext">保存并录下一位</button>
  <button type="button" class="btn" data-modal-close>关闭</button>
</div>
<p class="muted small">血肌酐统一按 μmol/L 保存，UPCR 统一按 mg/g 保存。eGFR 由系统根据血肌酐及基线性别、出生年份按 CKD-EPI 2021 公式自动计算；1–17 岁按本次身高用 Schwartz 2009 公式计算，未填身高则不计算。</p>`,
    });
    const q = modal.q;
    const fields = { code: q('#veCode'), date: q('#veDate'), sbp: q('#veSbp'), dbp: q('#veDbp'), scr: q('#veScr'), scrUnit: q('#veScrUnit'), upcr: q('#veUpcr'), upcrUnit: q('#veUpcrUnit'), height: q('#veHeight'), weight: q('#veWeight'), notes: q('#veNotes') };
    const feedback = q('#veFeedback');
    let pending = null;
    let busy = false;

    const draft = () => ({ patientCode: fields.code.value, visitDate: fields.date.value, sbp: fields.sbp.value, dbp: fields.dbp.value, scr: fields.scr.value, scrUnit: fields.scrUnit.value, upcr: fields.upcr.value, upcrUnit: fields.upcrUnit.value, height: fields.height.value, weight: fields.weight.value, notes: fields.notes.value });

    // 血压只按内容拆分，与输入方式无关：收缩压一栏是完整的“130/80”而舒张压一栏为空（或一致）时填入两栏。
    let lastSplit = null;
    function setBloodPressure(pair) {
      fields.sbp.value = pair.sbp;
      fields.dbp.value = pair.dbp;
      lastSplit = { ...pair };
    }
    function applyBloodPressureSplit() {
      const bp = interpretBloodPressure(fields.sbp.value, fields.dbp.value);
      if (!bp.split) return false;
      setBloodPressure(bp.split);
      return true;
    }
    function bloodPressureHint() {
      const bp = interpretBloodPressure(fields.sbp.value, fields.dbp.value);
      for (const key of ['sbp', 'dbp']) fields[key].classList.toggle('fu-invalid', bp.error?.field === key);
      if (bp.error) return { text: bp.error.message, tone: 'error' };
      if (bp.split) return { text: `识别为收缩压 ${bp.split.sbp} mmHg、舒张压 ${bp.split.dbp} mmHg，离开此栏或保存时填入两栏。` };
      if (lastSplit && fields.sbp.value === lastSplit.sbp && fields.dbp.value === lastSplit.dbp) return { text: `已拆分为收缩压 ${lastSplit.sbp} mmHg、舒张压 ${lastSplit.dbp} mmHg。` };
      return { text: BP_DEFAULT_HINT };
    }
    let checkDate = () => '';
    function refreshDateHint() {
      const message = checkDate();
      const node = q('#veDateHint');
      node.textContent = message || `研究日期按${RESEARCH_TIME_ZONE_LABEL}，今天是 ${researchToday()}。`;
      if (message) node.dataset.tone = 'error'; else delete node.dataset.tone;
    }

    function refreshHints() {
      const bpHint = bloodPressureHint();
      const bpNode = q('#veBpHint');
      bpNode.textContent = bpHint.text;
      if (bpHint.tone) bpNode.dataset.tone = bpHint.tone; else delete bpNode.dataset.tone;
      const hints = visitUnitHints(draft());
      q('#veScrHint').textContent = hints.scr;
      q('#veUpcrHint').textContent = hints.upcr;
      const pii = fields.notes.value && deps.containsPII(fields.notes.value);
      fields.notes.classList.toggle('fu-invalid', !!pii);
      q('#veNotesHint').textContent = pii ? '检测到疑似个人身份信息（手机号、身份证号、住院号、姓名等），请删除后再保存。' : '';
      const { missing } = buildVisitRow(draft(), { today: researchToday() });
      q('#veMissing').textContent = missing.length && missing.length < 4 ? `未填写：${missing.join('、')}。可以保存，缺失项会计入“核心四项完整率”。` : '';
    }

    function scheduleContext() {
      clearTimeout(contextTimer);
      contextTimer = setTimeout(refreshContext, 350);
    }

    async function refreshContext() {
      clearTimeout(contextTimer); contextTimer = null;
      if (!modal.isOpen()) return;
      const box = q('#veContext');
      const code = fields.code.value.trim();
      if (code === shownCode) return;
      if (pointerHeld) { whenPointerFree(refreshContext); return; }
      shownCode = code;
      cancelContextRead();
      const epoch = contextEpoch;
      box.replaceChildren();
      if (!code) return;
      const row = deps.getRow(code);
      if (!row) {
        if (deps.rowsLoaded()) box.textContent = '未在本项目找到该研究编号。请核对，或先在“新增患者”中建立基线。';
        return;
      }
      const state = FOLLOWUP_STATES[row.followup_state];
      const parts = [
        row.baseline_date ? `基线日期 ${row.baseline_date}` : '',
        row.followup_start_date ? `提醒起算日 ${row.followup_start_date}` : '',
        row.last_visit_date ? `最近随访 ${row.last_visit_date}` : '尚无随访记录',
        row.next_due_date && row.followup_state !== 'inactive' ? `下次应随访 ${row.next_due_date}${state ? `（${state.label}）` : ''}` : '',
      ].filter(Boolean);
      box.textContent = parts.join(' · ');
      if (row.followup_state === 'inactive') {
        const warn = document.createElement('div');
        warn.className = 'fu-warn-line';
        warn.textContent = (row.followup_status ?? 'active') !== 'active'
          ? `该患者的随访状态为“${FOLLOWUP_STATUSES[row.followup_status] || '已停止随访'}”。如患者已恢复随访，请同时在“研究状态”中更新。`
          : `该患者已${inactiveReason(row) || '停止随访'}，看板不再提醒随访。录入前请按研究方案确认是否仍可收集数据；如情况有变，请先在“研究状态”中更新。`;
        box.append(warn);
      }
      if (!row.last_visit_date) return;
      try {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        contextAbort = controller;
        let query = sb.from('visits_long').select('visit_date,sbp,dbp,scr_umol_l,upcr')
          .eq('project_id', op.project.id).eq('patient_code', code).order('visit_date', { ascending: false }).limit(1);
        if (controller && typeof query.abortSignal === 'function') query = query.abortSignal(controller.signal);
        const { data, error } = await query;
        if (contextAbort === controller) contextAbort = null;
        if (error || epoch !== contextEpoch || fields.code.value.trim() !== code || !deps.isCurrent(op) || !modal.isOpen() || !data?.[0]) return;
        const v = data[0];
        const last = document.createElement('div');
        last.textContent = `上次记录（${v.visit_date}）：血压 ${v.sbp ?? '—'}/${v.dbp ?? '—'} mmHg · 血肌酐 ${v.scr_umol_l ?? '—'} μmol/L · UPCR ${v.upcr ?? '—'} mg/g。请对照单位核对本次数值。`;
        whenPointerFree(() => { if (epoch === contextEpoch && modal.isOpen() && shownCode === code) box.append(last); });
      } catch { /* 上次记录只是参考信息，读取失败不影响录入 */ }
    }

    function setBusy(flag) {
      busy = flag;
      if (flag) modal.overlay.dataset.busy = '1'; else delete modal.overlay.dataset.busy;
      deps.setBusy(q('#veSave'), flag);
      deps.setBusy(q('#veSaveNext'), flag);
    }

    function resetForNext(message, tone = 'ok') {
      cancelContextRead();
      for (const key of ['sbp', 'dbp', 'scr', 'upcr', 'height', 'weight', 'notes']) fields[key].value = '';
      fields.code.readOnly = false;
      fields.code.value = '';
      lastSplit = null;
      q('#veContext').replaceChildren();
      shownCode = '';
      refreshHints();
      setFeedback(feedback, `${message} 请输入下一位患者的研究编号（随访日期已保留）。`, tone);
      fields.code.focus();
    }

    async function submit(next) {
      if (busy) return;
      setFeedback(feedback, []);
      applyBloodPressureSplit();
      refreshHints();
      const { row, errors, warnings } = buildVisitRow(draft(), { today: researchToday(), containsPII: deps.containsPII });
      const known = row.patient_code ? deps.getRow(row.patient_code) : null;
      if (row.patient_code && deps.rowsLoaded() && !known) {
        errors.unshift({ field: 'code', message: '未在本项目找到该研究编号。请核对，或先在“新增患者”中建立基线。' });
      }
      if (known?.baseline_date && row.visit_date && row.visit_date < known.baseline_date && !errors.some(e => e.field === 'date')) {
        errors.push({ field: 'date', message: `随访日期早于该患者的基线日期（${known.baseline_date}），请核对。` });
      }
      if (errors.length) {
        setFeedback(feedback, errors.length === 1 ? errors[0].message : ['请先修正以下内容：', ...errors.map(e => e.message)], 'error');
        ({ code: fields.code, date: fields.date, sbp: fields.sbp, dbp: fields.dbp, scr: fields.scr, upcr: fields.upcr, height: fields.height, weight: fields.weight, notes: fields.notes })[errors[0].field]?.focus();
        return;
      }
      if (warnings?.length) {
        const proceed = await confirmInPage(`${warnings.join('\n')}\n\n仍要保存这条随访吗？`, { title: '数值超出常见范围', confirmLabel: '仍要保存', cancelLabel: '返回修改' });
        if (!proceed || !modal.isOpen()) return;
      }
      try { deps.assertCurrent(op); } catch (e) { setFeedback(feedback, deps.errorMessage(e), 'error'); return; }
      const key = JSON.stringify(row);
      // 同一内容重试沿用同一提交编号：若上次已在服务器保存，会被识别为重复提交而不会新增记录。
      if (!pending || pending.key !== key) pending = { key, batchId: newUuid() };
      setBusy(true);
      try {
        const { data, error } = await sb.rpc('import_registry_rows', { p_project_id: op.project.id, p_kind: 'visits', p_rows: [row], p_batch_id: pending.batchId });
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        if (error) throw error;
        const message = visitSaveMessage(data, { patientCode: row.patient_code, visitDate: row.visit_date });
        if (!message.saved) { setFeedback(feedback, message.text, 'error'); return; }
        pending = null;
        deps.toast(message.text);
        deps.onSaved('visit', { patientCode: row.patient_code });
        setBusy(false);
        if (next) resetForNext(message.text, message.tone);
        else if (message.tone === 'ok') modal.close();
        else setFeedback(feedback, message.text, message.tone); // 与已有记录相同：保持打开，便于核对
      } catch (error) {
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        const details = validationDetails(error);
        const messages = details.length ? ['随访数据未通过系统校验：', ...details] : [deps.errorMessage(error, { rowPrefix: false })];
        const action = isSameDayConflict(error) ? { label: '查看该患者随访记录', run: () => { if (modal.close()) deps.openHistory(row.patient_code); } } : null;
        setFeedback(feedback, messages, 'error', action);
      } finally {
        if (busy) setBusy(false);
      }
    }

    // 一次插入多个字符（粘贴、拖放、输入法上屏、剪贴板建议、自动填写）立即按内容拆分；逐字键入的在离开此栏或保存时拆分，
    // 以免把正在输入的“130/10…”提前拆开。粘贴事件直接读剪贴板文本，不依赖浏览器报告的输入类型。
    const insertedAtOnce = event => event.inputType === undefined || /^insertFrom/.test(event.inputType)
      || event.inputType === 'insertReplacementText' || (event.inputType === 'insertText' && String(event.data ?? '').length > 1);
    for (const key of ['sbp', 'dbp']) {
      fields[key].addEventListener('paste', event => {
        const pair = splitBloodPressure(event.clipboardData?.getData('text') ?? '');
        if (!pair) return; // 不是“收缩压/舒张压”：按浏览器默认粘贴，随后按内容提示
        event.preventDefault();
        setBloodPressure(pair);
        refreshHints();
      });
      fields[key].addEventListener('input', event => { if (insertedAtOnce(event)) applyBloodPressureSplit(); refreshHints(); });
      fields[key].addEventListener('compositionend', () => { applyBloodPressureSplit(); refreshHints(); });
      fields[key].addEventListener('change', () => { applyBloodPressureSplit(); refreshHints(); });
    }
    checkDate = guardResearchDate(fields.date, '随访日期');
    fields.date.addEventListener('input', refreshDateHint);
    fields.date.addEventListener('change', refreshDateHint);
    for (const key of ['scr', 'upcr', 'height', 'notes']) fields[key].addEventListener('input', refreshHints);
    for (const key of ['scrUnit', 'upcrUnit']) fields[key].addEventListener('change', refreshHints);
    fields.code.addEventListener('input', scheduleContext);
    fields.code.addEventListener('change', refreshContext);
    q('#veSave').addEventListener('click', () => submit(false));
    q('#veSaveNext').addEventListener('click', () => submit(true));
    refreshHints();
    refreshContext();
    (fixed ? fields.sbp : fields.code).focus();
    return modal;
  }

  // ── 随访链接 ──────────────────────────────────────────────
  function openLinks(code) {
    if (!deps.canManageLinks()) { deps.toast('仅项目负责人和录入协作人可以管理随访链接。'); return null; }
    const op = deps.capture();
    // 刚生成的链接全文只保存在这里（内存），用于复制；撤销该链接或关闭对话框时立即清除。
    let once = null;
    const modal = openModal({
      id: 'links',
      title: `随访链接 · ${code}`,
      wide: true,
      onClose: () => { once = null; },
      html: `<p class="muted small">随访链接让患者或随访人员无需登录即可填写该患者的随访。为保护患者，链接全文只在生成时显示一次，系统只保存无法还原链接的校验值；如遗失，请撤销后重新生成。链接泄露或发错对象时请立即撤销，已提交的数据不受影响。</p>
<fieldset class="fu-fieldset"><legend>生成新链接</legend>
  <div class="fu-grid">
    <div><label for="lkDays">有效期（天）</label><input id="lkDays" type="number" min="1" max="365" step="1" value="30"/><div class="fu-hint small">默认 30 天，可改为 1–365 天；生成后按所填天数生效。</div></div>
    <div class="fu-check"><label><input id="lkSingle" type="checkbox" checked/> 单次使用（提交一次后自动失效）</label></div>
  </div>
  <div class="fu-radio"><label><input id="lkRevokeOld" type="checkbox"/> 同时撤销该患者此前仍有效的链接（新链接生成成功后再撤销，已提交的数据不受影响）</label></div>
  <div class="btnbar"><button type="button" class="btn primary" id="lkCreate" data-project-capability="can_manage_tokens">生成新链接</button></div>
  <div id="lkOnce" class="fu-onetime" hidden></div>
</fieldset>
<h3 class="fu-h3">已发放的链接</h3>
<div id="lkList" aria-live="polite">正在读取…</div>
<div class="btnbar" id="lkKeepNewestBar" hidden><button type="button" class="btn small danger" id="lkKeepNewest">撤销除最新一条以外的全部有效链接</button></div>
<div id="lkRevoke" class="fu-revoke" hidden>
  <p class="small">撤销后该链接立即失效，已提交的数据不受影响。</p>
  <label for="lkReason">撤销原因（必填，不含身份信息）</label>
  <textarea id="lkReason" maxlength="500" placeholder="例如：发错对象，已重新生成"></textarea>
  <div class="btnbar"><button type="button" class="btn danger" id="lkRevokeConfirm">确认撤销</button><button type="button" class="btn" id="lkRevokeCancel">取消</button></div>
</div>
<div id="lkFeedback" class="fu-feedback"></div>`,
    });
    const q = modal.q;
    const feedback = q('#lkFeedback');
    let tokens = [];
    let listLoaded = false;
    let revokeId = null;
    let busy = false;
    const markBusy = flag => { busy = flag; if (flag) modal.overlay.dataset.busy = '1'; else delete modal.overlay.dataset.busy; };

    /** 移除一次性展示面板，并清除内存中的链接全文与发送文本。 */
    function clearOnce() {
      once = null;
      const box = q('#lkOnce');
      if (!box) return;
      box.querySelectorAll('input,textarea').forEach(node => { node.value = ''; });
      box.replaceChildren();
      box.hidden = true;
    }

    /** 仍有效的链接，按创建时间从新到旧。 */
    const activeTokens = () => tokens.filter(t => tokenState(t).key === 'active')
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

    function renderList() {
      const box = q('#lkList');
      q('#lkKeepNewestBar').hidden = activeTokens().length < 2;
      if (!tokens.length) { box.textContent = '该患者还没有随访链接。'; return; }
      const now = Date.now();
      const rows = tokens.map(t => {
        const state = tokenState(t, now);
        const extra = state.key === 'revoked' ? revokeReasonLabel(t.revoke_reason)
          : state.key === 'used' && t.used_at ? `已于 ${formatLocalDateTime(t.used_at)} 提交` : '';
        const fresh = once?.tokenId && once.tokenId === t.id ? '<span class="fu-sub">（刚才生成）</span>' : '';
        const action = state.key === 'active'
          ? `<button type="button" class="btn small" data-revoke-id="${escapeHtml(t.id)}">撤销</button>` : '';
        return `<tr data-token-id="${escapeHtml(t.id)}" data-token-state="${state.key}"><td>${escapeHtml(formatLocalDateTime(t.created_at))}${fresh}</td><td>${escapeHtml(formatLocalDateTime(t.expires_at) || '—')}</td><td>${t.single_use ? '单次' : '多次'}</td><td><span class="fu-badge tone-${state.tone}">${state.label}</span>${extra ? `<span class="fu-sub">${escapeHtml(extra)}</span>` : ''}</td><td>${action}</td></tr>`;
      }).join('');
      box.innerHTML = `<div class="fu-table-wrap"><table class="table"><thead><tr><th scope="col">创建时间</th><th scope="col">到期时间</th><th scope="col">使用方式</th><th scope="col">状态</th><th scope="col">操作</th></tr></thead><tbody>${rows}</tbody></table></div>`;
      box.querySelectorAll('[data-revoke-id]').forEach(button => button.addEventListener('click', () => startRevoke(button.dataset.revokeId)));
    }

    async function loadList() {
      const box = q('#lkList');
      try {
        const { data, error } = await sb.from('patient_tokens').select(TOKEN_COLUMNS)
          .eq('project_id', op.project.id).eq('patient_code', code).order('created_at', { ascending: false }).limit(200);
        if (!deps.isCurrent(op) || !modal.isOpen()) return false;
        if (error) throw error;
        // 只保留需要显示的字段，任何链接文本或校验值都不会进入页面。
        tokens = (data || []).map(t => Object.fromEntries(TOKEN_COLUMNS.split(',').map(k => [k, t[k]])));
        listLoaded = true;
        renderList();
        return true;
      } catch (error) {
        if (deps.isCurrent(op) && modal.isOpen()) box.textContent = `随访链接读取失败：${deps.errorMessage(error)}`;
        return false;
      }
    }

    function startRevoke(id) {
      revokeId = id;
      const panel = q('#lkRevoke');
      panel.hidden = false;
      q('#lkReason').value = '';
      q('#lkReason').focus();
    }

    async function confirmRevoke() {
      if (busy || !revokeId) return;
      const reason = q('#lkReason').value.trim();
      if (!reason) { setFeedback(feedback, '请填写撤销原因。'); q('#lkReason').focus(); return; }
      if ([...reason].length > 500) { setFeedback(feedback, '撤销原因最多 500 字。'); return; }
      if (deps.containsPII(reason)) { setFeedback(feedback, '撤销原因中检测到疑似个人身份信息，请删除后再提交。'); return; }
      const button = q('#lkRevokeConfirm');
      const target = revokeId;
      try {
        deps.assertCurrent(op);
        markBusy(true); deps.setBusy(button, true);
        const { error } = await sb.rpc('revoke_patient_token_by_id', { p_project_id: op.project.id, p_token_id: target, p_reason: reason });
        markBusy(false); deps.setBusy(button, false);
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        if (error) throw error;
        revokeId = null;
        q('#lkRevoke').hidden = true;
        // 撤销的正是刚生成的链接（或无法确认是哪一条）时，立即移除展示面板与内存中的明文。
        const removedOnce = !!once && (once.tokenId === null || once.tokenId === target);
        if (removedOnce) clearOnce();
        setFeedback(feedback, removedOnce ? '链接已撤销，立即失效；刚才显示的新链接已从页面移除。' : '链接已撤销，立即失效。', 'ok');
        deps.toast('随访链接已撤销');
        deps.onSaved('links', { patientCode: code });
        await loadList();
      } catch (error) {
        if (deps.isCurrent(op) && modal.isOpen()) setFeedback(feedback, `撤销失败：${deps.errorMessage(error)}`);
      } finally {
        markBusy(false); deps.setBusy(button, false);
      }
    }

    /** 依次撤销多条链接；返回成功与失败的数量。任一失败不影响其他链接。 */
    async function revokeMany(ids, reason) {
      let done = 0;
      const failed = [];
      for (const id of ids) {
        if (!deps.isCurrent(op) || !modal.isOpen()) break;
        const { error } = await sb.rpc('revoke_patient_token_by_id', { p_project_id: op.project.id, p_token_id: id, p_reason: reason });
        if (error) failed.push(error); else done += 1;
      }
      if (done && once && (once.tokenId === null || ids.includes(once.tokenId))) clearOnce();
      return { done, failed };
    }

    async function keepNewestOnly() {
      if (busy) return;
      if (!deps.canManageLinks()) { setFeedback(feedback, '仅项目负责人和录入协作人可以撤销随访链接。'); return; }
      const active = activeTokens();
      if (active.length < 2) { setFeedback(feedback, '该患者只有一条或没有有效链接，无需撤销。', 'info'); return; }
      const older = active.slice(1).map(t => t.id);
      if (!await confirmInPage(`将撤销该患者除最新一条以外的 ${older.length} 条有效链接，撤销后立即失效，已提交的数据不受影响。确认撤销？`)) return;
      const button = q('#lkKeepNewest');
      try {
        deps.assertCurrent(op);
        markBusy(true); deps.setBusy(button, true);
        const { done, failed } = await revokeMany(older, '整理链接：保留最新一条，撤销其余有效链接');
        markBusy(false); deps.setBusy(button, false);
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        if (done) { deps.toast(`已撤销 ${done} 条旧链接`); deps.onSaved('links', { patientCode: code }); }
        setFeedback(feedback, failed.length ? `已撤销 ${done} 条，${failed.length} 条未能撤销：${deps.errorMessage(failed[0])}` : `已撤销 ${done} 条旧链接，保留最新的一条。`, failed.length ? 'error' : 'ok');
        await loadList();
      } catch (error) {
        if (deps.isCurrent(op) && modal.isOpen()) setFeedback(feedback, `撤销失败：${deps.errorMessage(error)}`);
      } finally {
        markBusy(false); deps.setBusy(button, false);
      }
    }

    function renderOnce(days, single) {
      const box = q('#lkOnce');
      box.hidden = false;
      box.innerHTML = `<p><b>新链接已生成</b>（按所填 ${days} 天内有效，可选 1–365 天；${single ? '单次使用' : '可多次使用'}）。<b>请立即复制，之后无法再次查看。</b>系统只保存无法还原链接的校验值，关闭此窗口后无法再显示完整链接；如遗失，请撤销后重新生成。为避免链接留在本机浏览器的历史记录中，这里不提供直接打开；如需了解患者看到的页面，请查看“使用说明”。</p>
<label for="lkOnceLink" class="sr-only">新生成的随访链接</label><input id="lkOnceLink" readonly autocomplete="off"/>
<label for="lkOnceMsg">可直接发送的说明文字（粘贴到聊天工具后可再修改）</label><textarea id="lkOnceMsg" readonly rows="3"></textarea>
<div class="btnbar"><button type="button" class="btn small primary" id="lkCopy">复制链接</button><button type="button" class="btn small" id="lkCopyMsg">复制发送文本</button><button type="button" class="btn small" id="lkOnceDone">已发送，从页面移除</button></div>`;
      q('#lkOnceLink').value = once.link;
      q('#lkOnceMsg').value = once.message;
      q('#lkCopy').addEventListener('click', async () => {
        if (!once) return;
        deps.toast(await copyText(once.link, q('#lkOnceLink')) ? '已复制随访链接' : '复制失败，请手动选中链接复制');
      });
      q('#lkCopyMsg').addEventListener('click', async () => {
        if (!once) return;
        deps.toast(await copyText(once.message, q('#lkOnceMsg')) ? '已复制发送文本' : '复制失败，请手动选中文字复制');
      });
      q('#lkOnceDone').addEventListener('click', () => { clearOnce(); renderList(); setFeedback(feedback, '新链接已从页面移除；链接本身仍然有效，如需停用请撤销。', 'info'); });
    }

    async function createLink() {
      if (busy) return;
      if (!deps.can('can_manage_tokens')) { setFeedback(feedback, '当前项目角色或账户状态不允许生成随访链接。'); return; }
      const blocked = newLinkBlockReason(deps.getRow(code));
      if (blocked) { setFeedback(feedback, blocked); return; }
      const days = Number(q('#lkDays').value);
      if (!Number.isInteger(days) || days < 1 || days > 365) { setFeedback(feedback, '有效期须为 1–365 天的整数。'); q('#lkDays').focus(); return; }
      const single = q('#lkSingle').checked;
      const revokeOld = q('#lkRevokeOld').checked && deps.canManageLinks();
      const button = q('#lkCreate');
      setFeedback(feedback, []);
      if (revokeOld) {
        // 勾选了同时撤销：生成前说明将撤销几条，由用户确认；列表没读到时无法确认条数，不生成。
        if (!listLoaded) { setFeedback(feedback, '链接列表尚未读取，无法确认会撤销哪些链接。请稍后再试，或取消勾选“同时撤销”后再生成。'); return; }
        const n = activeTokens().length;
        if (n > 0 && !await confirmInPage(`将生成新链接，并在生成成功后撤销该患者此前仍有效的 ${n} 条链接；撤销后立即失效，已提交的数据不受影响。确认？`)) return;
      }
      clearOnce();
      const knownIds = listLoaded ? new Set(tokens.map(t => t.id)) : null;
      try {
        deps.assertCurrent(op);
        markBusy(true); deps.setBusy(button, true);
        const { data, error } = await sb.rpc('create_patient_token_v2', { p_project_id: op.project.id, p_patient_code: code, p_expires_in_days: days, p_single_use: single });
        markBusy(false); deps.setBusy(button, false);
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        if (error) throw error;
        if (typeof data !== 'string' || !/^[A-Za-z0-9_-]{16,}$/.test(data)) throw new Error('服务器没有返回有效的随访链接，请刷新列表核对后再生成。');
        const link = buildFollowupLink(deps.linkOrigin(), data);
        const expiresOn = localToday(new Date(Date.now() + days * 86400000));
        const current = { link, message: linkMessageText({ link, expiresOn, project: deps.getProject() }), tokenId: null };
        once = current;
        renderOnce(days, single);
        deps.toast('随访链接已生成');
        deps.onSaved('links', { patientCode: code });
        const loaded = await loadList();
        // 接口只返回链接全文，不返回编号：按生成前后列表的差异认出新链接；认不出时撤销任一链接都会移除面板。
        let fresh = [];
        if (once === current && loaded && knownIds) {
          fresh = tokens.filter(t => !knownIds.has(t.id));
          if (fresh.length === 1) { current.tokenId = fresh[0].id; renderList(); }
        }
        if (revokeOld) {
          // 只撤销生成前已存在、仍有效的链接；认不出新链接时不撤销，避免误撤销刚生成的链接。
          if (!(loaded && knownIds && fresh.length === 1)) {
            setFeedback(feedback, '新链接已生成，但未能确认是哪一条，所以没有撤销旧链接。请核对列表后，用“撤销除最新一条以外的全部有效链接”处理。', 'info');
          } else {
            const older = tokens.filter(t => knownIds.has(t.id) && tokenState(t).key === 'active').map(t => t.id);
            if (older.length) {
              markBusy(true);
              const { done, failed } = await revokeMany(older, '已生成新链接，撤销此前仍有效的链接');
              markBusy(false);
              if (!deps.isCurrent(op) || !modal.isOpen()) return;
              setFeedback(feedback, failed.length ? `新链接已生成；此前的有效链接撤销了 ${done} 条，${failed.length} 条未能撤销：${deps.errorMessage(failed[0])}` : `新链接已生成；此前仍有效的 ${done} 条链接已撤销。`, failed.length ? 'error' : 'ok');
              if (done) deps.onSaved('links', { patientCode: code });
              await loadList();
            }
          }
        }
      } catch (error) {
        if (deps.isCurrent(op) && modal.isOpen()) setFeedback(feedback, `生成失败：${deps.errorMessage(error)}`);
      } finally {
        markBusy(false); deps.setBusy(button, false);
      }
    }

    q('#lkCreate').addEventListener('click', createLink);
    q('#lkKeepNewest').addEventListener('click', keepNewestOnly);
    q('#lkRevokeConfirm').addEventListener('click', confirmRevoke);
    q('#lkRevokeCancel').addEventListener('click', () => { revokeId = null; q('#lkRevoke').hidden = true; });
    const blocked = newLinkBlockReason(deps.getRow(code));
    if (blocked) {
      // 不再受统一权限刷新影响：该患者不能再发放新链接，已发放的链接仍可撤销。
      delete q('#lkCreate').dataset.projectCapability;
      q('#lkCreate').disabled = true;
      setFeedback(feedback, blocked, 'info');
    } else if (!deps.can('can_manage_tokens')) {
      q('#lkCreate').disabled = true;
      setFeedback(feedback, '当前账户状态或角色不允许生成新链接；仍可查看和撤销已发放的链接。', 'info');
    }
    loadList();
    return modal;
  }

  // ── 研究状态 ──────────────────────────────────────────────
  // ── 按“打开时的值”保存（数据库迁移 0051）────────────────────
  // 研究状态、批量同意与提醒起算日都带上打开时读到的值；期间已被他人修改时数据库拒绝（stale_registry_record），
  // 本页保留填写内容，列出现在的值、修改人与时间，由使用者决定下一步。缺少这些值的旧页面会被要求刷新。
  const STATUS_FIELDS = ['consent_status', 'consent_date', 'consent_version', 'followup_status', 'followup_status_date'];
  const STATUS_FIELD_LABELS = { consent_status: '同意状态', consent_date: '同意相关日期', consent_version: '知情同意书版本', followup_status: '随访状态', followup_status_date: '随访状态变更日期', followup_start_date: '提醒起算日' };
  const openedStatus = row => Object.fromEntries(STATUS_FIELDS.map(k => [k, row?.[k] ?? null]));
  const optionLabel = item => (typeof item === 'string' ? item : item?.label);
  const statusText = (key, value) => {
    if (value == null || value === '') return '空';
    if (key === 'consent_status') return optionLabel(CONSENT_STATUSES[value]) || String(value);
    if (key === 'followup_status') return optionLabel(FOLLOWUP_STATUS_OPTIONS[value]) || String(value);
    return String(value);
  };
  const isStale = error => /stale_registry_record/.test(String(error?.message || ''));
  /** stale_registry_record 的 DETAIL：数据库写入的 JSON（现在的值、修改人、时间）；读不出时返回 null。 */
  const conflictDetail = error => {
    try { const d = JSON.parse(String(error?.details || '')); return d && typeof d === 'object' ? d : null; } catch { return null; }
  };
  /** 修改人的显示（与审计面板相同：负责人看到成员名称，其他人看到成员编号）；不可用时用文字说明。 */
  async function actorLabels(op, ids) {
    try { if (typeof deps.describeActors === 'function') return await deps.describeActors(op, ids); } catch { /* 用下方文字 */ }
    return id => (id && id === op.userId ? '本人' : '其他成员');
  }
  /** 打开批量对话框时读取所选患者现在的值，作为保存时核对的“打开时的值”。 */
  async function readOpened(op, list) {
    const found = new Map();
    for (let i = 0; i < list.length; i += 100) {
      const { data, error } = await sb.from('patients_baseline')
        .select(`patient_code,followup_start_date,${STATUS_FIELDS.join(',')}`)
        .eq('project_id', op.project.id).in('patient_code', list.slice(i, i + 100));
      if (error) throw error;
      for (const row of data || []) found.set(row.patient_code, row);
    }
    const missing = list.filter(c => !found.has(c));
    if (missing.length) throw new Error(`有 ${missing.length} 个研究编号未在本项目找到（${codeSummary(missing)}），请刷新看板后重新勾选。`);
    return found;
  }
  /** 批量入口的冲突说明：列出被他人修改的研究编号与现在的值。 */
  function bulkConflictText(error, key) {
    const list = Array.isArray(conflictDetail(error)?.conflicts) ? conflictDetail(error).conflicts : [];
    if (!list.length) return '未保存：你打开后，部分患者已被其他成员或页面修改；本次没有修改任何患者。';
    const shown = list.slice(0, 10).map(c => `${c.patient_code}（现在：${key === 'followup_start_date'
      ? statusText(key, c.current?.followup_start_date) : statusText('consent_status', c.current?.consent_status)}，${formatLocalDateTime(c.updated_at)} 修改）`);
    return `未保存：你打开后，有 ${list.length} 位患者已被其他成员或页面修改：${shown.join('、')}${list.length > 10 ? ' 等' : ''}。本次没有修改任何患者。你的填写仍保留；请点“重新读取所选患者”核对现在的状态后再保存。`;
  }

  async function openStudyStatus(code) {
    // 账户只读（如试用到期）时，负责人和录入协作人仍可登记拒绝/撤回同意或停止随访，这是合规操作。
    const exitOnly = !deps.can('can_write') && deps.can('can_record_study_exit');
    if (!deps.can('can_write') && !exitOnly) { deps.toast('当前项目角色或账户状态不允许修改研究状态。'); return null; }
    const op = deps.capture();
    const modal = openModal({ id: 'studyStatus', title: `研究状态 · ${code}`, html: '<p class="muted small" id="ssLoading">正在读取…</p>' });
    let record;
    try {
      const { data, error } = await sb.from('patients_baseline')
        .select('id,patient_code,consent_status,consent_date,consent_version,followup_status,followup_status_date')
        .eq('project_id', op.project.id).eq('patient_code', code).maybeSingle();
      if (!deps.isCurrent(op) || !modal.isOpen()) return null;
      if (error) throw error;
      if (!data) throw new Error('未在本项目找到该研究编号的基线记录。');
      record = data;
    } catch (error) {
      if (deps.isCurrent(op) && modal.isOpen()) modal.q('#ssLoading').textContent = `读取失败：${deps.errorMessage(error)}`;
      return modal;
    }
    const today = researchToday();
    const currentConsent = record.consent_status || 'unconfirmed';
    const currentFollowup = record.followup_status || 'active';
    // 只读期间只列出当前取值与退出类取值；数据库同样只放行这类修改。
    const allowed = (map, current, exits) => Object.fromEntries(Object.entries(map).filter(([value]) => !exitOnly || value === current || exits.includes(value)));
    const options = (map, current) => Object.entries(map).map(([value, item]) => `<option value="${value}"${value === current ? ' selected' : ''}>${escapeHtml(typeof item === 'string' ? item : item.label)}</option>`).join('');
    const body = modal.q('.fu-modal-body');
    body.innerHTML = `<p class="muted small">知情同意与随访状态用于随访管理和数据使用范围核对，每次修改都会留痕。随访状态只决定是否继续提醒随访，不等同于临床终点事件；终点事件请按研究方案在“临床终点事件”中录入。</p>
${exitOnly ? '<p id="ssExitOnly" class="fu-warn-line small">账户当前为只读（如试用期已结束或订阅已到期）。此处仍可登记拒绝或撤回知情同意、停止随访（失访、退出研究、死亡、肾衰竭、转院）及对应日期；其他修改需恢复账户权益后进行。</p>' : ''}
<fieldset class="fu-fieldset"><legend>知情同意</legend>
  <div class="fu-grid">
    <div><label for="ssConsent">同意状态</label><select id="ssConsent">${options(allowed(CONSENT_STATUSES, currentConsent, EXIT_CONSENT_STATUSES), currentConsent)}</select></div>
    <div><label for="ssConsentDate" id="ssConsentDateLabel">${escapeHtml(consentDateLabel(currentConsent))}</label><input id="ssConsentDate" type="date" max="${today}" value="${escapeHtml(record.consent_date || '')}"/></div>
    <div><label for="ssConsentVersion">知情同意书版本</label><input id="ssConsentVersion" maxlength="100" value="${escapeHtml(record.consent_version || '')}" placeholder="例如：V2.0（2026-03-01）"${exitOnly ? ' disabled' : ''}/></div>
  </div>
  <p class="muted small">日期记录当前同意状态对应的日期：已同意填签署日期，伦理批准豁免填批准日期，拒绝或撤回填拒绝或撤回日期。更改同意状态时请填写新状态的日期，原日期保留在修改记录中。“伦理批准豁免”仅在伦理委员会书面批准免除知情同意时选择。</p>
</fieldset>
<fieldset class="fu-fieldset"><legend>随访状态</legend>
  <div class="fu-grid">
    <div><label for="ssFollowup">随访状态</label><select id="ssFollowup">${options(allowed(FOLLOWUP_STATUS_OPTIONS, currentFollowup, EXIT_FOLLOWUP_STATUSES), currentFollowup)}</select></div>
    <div><label for="ssFollowupDate">状态变更日期</label><input id="ssFollowupDate" type="date" max="${today}" value="${escapeHtml(record.followup_status_date || '')}"/></div>
  </div>
</fieldset>
<p id="ssExitHint" class="fu-warn-line small" hidden>拒绝或撤回同意后，看板不再提醒随访、也不能再发放随访链接。如患者不再随访，建议同时把随访状态改为“退出研究”，便于统计。 <button type="button" class="btn small" id="ssExitApply">同时改为“退出研究”</button></p>
<p id="ssLinkNote" class="fu-warn-line small" hidden>该患者的有效随访链接将被自动撤销；已提交的数据不受影响。</p>
<label for="ssReason">修改原因 <span class="muted" id="ssReasonNote">（改为或改自拒绝、撤回、失访、退出研究、死亡、肾衰竭、转院时必填）</span></label>
<textarea id="ssReason" maxlength="500" placeholder="说明依据，例如：患者书面撤回同意。不要填写姓名、电话等身份信息。"></textarea>
<div id="ssConflict" class="fu-conflict small" role="alert" hidden></div>
<div id="ssFeedback" class="fu-feedback"></div>
<div class="btnbar"><button type="button" class="btn primary" id="ssSave">保存研究状态</button><button type="button" class="btn" data-modal-close>取消</button></div>`;
    const q = modal.q;
    const feedback = q('#ssFeedback');
    const shown = row => ({
      consent_status: row.consent_status || 'unconfirmed',
      consent_date: row.consent_date || null,
      consent_version: row.consent_version || null,
      followup_status: row.followup_status || 'active',
      followup_status_date: row.followup_status_date || null,
    });
    // original：界面上比较“是否修改”的基准；expected：保存时交给数据库核对的打开时的值（原样，不补默认值）。
    let original = shown(record);
    let expected = openedStatus(record);
    guardResearchDate(q('#ssConsentDate'), '日期');
    guardResearchDate(q('#ssFollowupDate'), '状态变更日期');
    const inputs = { consent_status: q('#ssConsent'), consent_date: q('#ssConsentDate'), consent_version: q('#ssConsentVersion'), followup_status: q('#ssFollowup'), followup_status_date: q('#ssFollowupDate') };
    // 日期属于当前状态：改选状态时清空原状态的日期（原日期保留在修改记录中），并更新标签。
    const syncDates = () => {
      for (const [status, date] of [['consent_status', 'consent_date'], ['followup_status', 'followup_status_date']]) {
        if (inputs[status].value !== original[status] && inputs[date].value === (original[date] || '')) inputs[date].value = '';
        if (inputs[status].value === original[status] && !inputs[date].value) inputs[date].value = original[date] || '';
      }
      q('#ssConsentDateLabel').textContent = consentDateLabel(inputs.consent_status.value);
      if (exitOnly) {
        inputs.consent_date.disabled = !EXIT_CONSENT_STATUSES.includes(inputs.consent_status.value);
        inputs.followup_status_date.disabled = !EXIT_FOLLOWUP_STATUSES.includes(inputs.followup_status.value);
      }
    };
    // 改为拒绝/撤回/停止随访，或从这些状态改回（如撤回后重新同意、失访后恢复随访）都必须说明原因。
    const reasonRule = pending => {
      const consentChanged = 'consent_status' in pending, followupChanged = 'followup_status' in pending;
      const entering = (consentChanged && REASON_REQUIRED_CONSENT.includes(pending.consent_status))
        || (followupChanged && REASON_REQUIRED_FOLLOWUP.includes(pending.followup_status));
      const leaving = (consentChanged && REASON_REQUIRED_CONSENT.includes(original.consent_status))
        || (followupChanged && REASON_REQUIRED_FOLLOWUP.includes(original.followup_status));
      return { required: entering || leaving, entering, leaving };
    };
    const pendingStatus = () => {
      const pending = {};
      if (inputs.consent_status.value !== original.consent_status) pending.consent_status = inputs.consent_status.value;
      if (inputs.followup_status.value !== original.followup_status) pending.followup_status = inputs.followup_status.value;
      return pending;
    };
    const updateLinkNote = () => {
      const pending = pendingStatus();
      q('#ssLinkNote').hidden = !revokesLinks(pending);
      q('#ssExitHint').hidden = !(REASON_REQUIRED_CONSENT.includes(inputs.consent_status.value) && inputs.followup_status.value === 'active');
      const rule = reasonRule(pending);
      q('#ssReasonNote').textContent = rule.required
        ? `（本次修改必填，至少 2 个字：${rule.leaving && !rule.entering ? '从拒绝、撤回或停止随访的状态改回' : '登记拒绝、撤回或停止随访'}须说明依据）`
        : '（改为或改自拒绝、撤回、失访、退出研究、死亡、肾衰竭、转院时必填）';
    };
    for (const key of ['consent_status', 'followup_status']) inputs[key].addEventListener('change', () => { syncDates(); updateLinkNote(); });
    q('#ssExitApply').addEventListener('click', () => {
      inputs.followup_status.value = 'withdrawn';
      syncDates();
      updateLinkNote();
      inputs.followup_status_date.focus();
    });
    syncDates();
    updateLinkNote();

    const draftValues = () => Object.fromEntries(STATUS_FIELDS.map(k => [k, inputs[k].disabled ? original[k] : (inputs[k].value.trim() || null)]));
    // 本次实际改动的项目（与打开时的值比较）；未改动的项目在重新核对时跟随现在的值，不会把他人的修改改回去。
    const editedFields = () => { const draft = draftValues(); return STATUS_FIELDS.filter(k => draft[k] !== (original[k] ?? null)); };
    // 他人已修改：保留填写，列出打开时、现在与本次填写，以及最近的修改记录；下一步由使用者选择。
    async function showConflict(error) {
      const box = q('#ssConflict');
      const current = conflictDetail(error);
      setFeedback(feedback, []);
      if (!current) {
        box.hidden = false;
        box.textContent = '未保存：你打开后，该患者的研究状态已被其他成员或页面修改。你的填写仍保留；请关闭后重新打开“研究状态”核对。';
        return;
      }
      let history = [];
      try {
        const { data } = await sb.rpc('get_field_audit', { p_table_name: 'patients_baseline', p_record_id: record.id });
        history = (data || []).filter(r => STATUS_FIELDS.includes(r.field_name)).slice(0, 6);
      } catch { /* 修改记录读取失败时仍显示现在的值 */ }
      const actor = await actorLabels(op, [current.updated_by, ...history.map(r => r.changed_by)]);
      if (!deps.isCurrent(op) || !modal.isOpen()) return;
      const draft = draftValues(), edited = editedFields();
      const rows = STATUS_FIELDS.map(k => {
        const changed = (expected[k] ?? null) !== (current[k] ?? null);
        return `<tr${changed ? ' class="fu-conflict-changed"' : ''}><th scope="row">${escapeHtml(STATUS_FIELD_LABELS[k])}</th><td>${escapeHtml(statusText(k, expected[k]))}</td><td>${escapeHtml(statusText(k, current[k]))}${changed ? ' <strong>（已变）</strong>' : ''}</td><td>${edited.includes(k) ? escapeHtml(statusText(k, draft[k])) : '<span class="muted">未改</span>'}</td></tr>`;
      }).join('');
      box.innerHTML = `<p><strong>未保存：你打开后，该患者的研究状态已被修改。</strong>你的填写仍保留在上方，没有丢失。</p>
<p>最后修改：${actor(current.updated_by)} <span class="muted">${escapeHtml(formatLocalDateTime(current.updated_at))}</span></p>
<div class="fu-table-wrap"><table class="table"><thead><tr><th>项目</th><th>你打开时</th><th>现在</th><th>你的填写</th></tr></thead><tbody>${rows}</tbody></table></div>
${history.length ? `<p>最近的修改记录：</p><ul>${history.map(r => `<li>${escapeHtml(formatLocalDateTime(r.changed_at))} · ${actor(r.changed_by)} · ${escapeHtml(STATUS_FIELD_LABELS[r.field_name] || r.field_name)}：${escapeHtml(statusText(r.field_name, r.old_value))} → ${escapeHtml(statusText(r.field_name, r.new_value))}${r.change_reason ? `（原因：${escapeHtml(r.change_reason)}）` : ''}</li>`).join('')}</ul>` : ''}
<p>请选择下一步：</p>
<div class="btnbar"><button type="button" class="btn" id="ssUseCurrent">以现在的状态为准，放弃我的填写</button><button type="button" class="btn primary" id="ssRebase">保留我的填写，按现在的状态重新核对</button></div>`;
      box.hidden = false;
      q('#ssUseCurrent').addEventListener('click', () => {
        if (!deps.isCurrent(op)) return;
        modal.close();
        deps.onSaved('status', { patientCode: code, result: null });
        void openStudyStatus(code);
      });
      q('#ssRebase').addEventListener('click', () => {
        // 以现在的值为新的基准：本次改动过的项目保留填写，未改动的项目换成现在的值；再次保存时数据库按现在的值核对。
        // 从拒绝或撤回改回仍须原因与单独确认。
        const edited = editedFields(), next = shown(current);
        for (const k of STATUS_FIELDS) if (!edited.includes(k)) inputs[k].value = next[k] ?? '';
        if (STATUS_FIELDS.some(k => !edited.includes(k) && (inputs[k].value || null) !== (next[k] ?? null))) {
          // 只读期间的选项不含现在的值等情况：重新打开，按现在的状态重新填写。
          modal.close();
          deps.toast('该患者的研究状态已被修改，请按现在的状态重新填写。');
          void openStudyStatus(code);
          return;
        }
        expected = openedStatus(current);
        original = next;
        box.hidden = true;
        box.replaceChildren();
        q('#ssConsentDateLabel').textContent = consentDateLabel(inputs.consent_status.value);
        updateLinkNote();
        setFeedback(feedback, '已按现在的状态重新核对。请确认上方填写仍然正确（必要时补充修改原因），再点“保存研究状态”。', 'info');
        q('#ssSave').focus();
      });
      q('#ssRebase').focus();
    }

    q('#ssSave').addEventListener('click', async () => {
      setFeedback(feedback, []);
      const changes = {};
      for (const [key, input] of Object.entries(inputs)) {
        if (input.disabled) continue;
        const value = input.value.trim();
        // 日期与版本清空时按接口约定传空字符串，由数据库存为空值。
        if ((value || null) !== original[key]) changes[key] = value;
      }
      if (!Object.keys(changes).length) { setFeedback(feedback, '没有修改。', 'info'); return; }
      const reason = q('#ssReason').value.trim();
      const errors = [];
      for (const key of ['consent_date', 'followup_status_date']) {
        const value = changes[key];
        const label = key === 'consent_date' ? consentDateLabel(inputs.consent_status.value) : '状态变更日期';
        if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) errors.push(`${label}须为有效日期。`);
        else if (value && value > researchToday()) errors.push(futureDateMessage(label));
      }
      if (changes.consent_version && changes.consent_version.length > 100) errors.push('知情同意书版本最多 100 个字符。');
      const rule = reasonRule(changes);
      if (rule.required && [...reason].length < 2) {
        errors.push(rule.leaving && !rule.entering
          ? '本次修改把患者从拒绝、撤回或停止随访的状态改回（如重新同意、恢复随访），请填写修改原因（至少 2 个字），说明依据。'
          : '本次修改涉及拒绝、撤回或停止随访，请填写修改原因（至少 2 个字）。');
      }
      if ([...reason].length > 500) errors.push('修改原因最多 500 字。');
      if (deps.containsPII(reason) || deps.containsPII(changes.consent_version || '')) errors.push('内容中检测到疑似个人身份信息，请删除后再保存。');
      if (errors.length) { setFeedback(feedback, errors.length === 1 ? errors[0] : ['请先修正以下内容：', ...errors]); return; }
      if (revokesLinks(changes) && !await confirmInPage('保存后，该患者的有效随访链接将被自动撤销，已提交的数据不受影响。确认保存？')) return;
      // 拒绝或撤回同意之后改为其他状态，是一次新的决定：单独确认已核对新的书面依据。
      if (REASON_REQUIRED_CONSENT.includes(original.consent_status) && 'consent_status' in changes && !REASON_REQUIRED_CONSENT.includes(changes.consent_status)
        && !await confirmInPage(`该患者现在的知情同意状态是“${statusText('consent_status', original.consent_status)}”。改为“${statusText('consent_status', changes.consent_status)}”须有新的书面依据（例如重新签署的知情同意书），并在修改原因中写明。确认已核对？`, { title: '确认重新登记同意', confirmLabel: '已核对，保存' })) return;
      const button = q('#ssSave');
      try {
        deps.assertCurrent(op);
        modal.overlay.dataset.busy = '1';
        deps.setBusy(button, true);
        const { data, error } = await sb.rpc('set_patient_study_status', { p_project_id: op.project.id, p_patient_code: code, p_changes: { expected, changes }, p_reason: reason || null });
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        if (error) throw error;
        delete modal.overlay.dataset.busy;
        deps.toast(revokesLinks(changes) ? '研究状态已更新并留痕；该患者尚有效的随访链接已由系统撤销。' : '研究状态已更新并留痕。');
        deps.onSaved('status', { patientCode: code, result: data });
        modal.close();
      } catch (error) {
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        if (isStale(error)) await showConflict(error);
        else setFeedback(feedback, `未保存：${deps.errorMessage(error)}`);
      } finally {
        if (modal.isOpen()) { delete modal.overlay.dataset.busy; }
        deps.setBusy(button, false);
      }
    });
    inputs.consent_status.focus();
    return modal;
  }

  // ── 批量操作（看板勾选的患者） ─────────────────────────────
  const BULK_MAX = 500;
  /** 所选研究编号的简短列表（最多列出 10 个），只作为文字显示。 */
  const codeSummary = codes => `${codes.slice(0, 10).join('、')}${codes.length > 10 ? ` 等 ${codes.length} 位` : ''}`;
  /**
   * 数据库错误的中文说明。批量函数的提示（hint）是针对批量场景写的中文（如“有 2 个研究编号未在本项目找到，
   * 请刷新看板后重试”），比按错误码翻译的通用说明准确，有则优先；出错的患者编号在 DETAIL 中。
   */
  const bulkError = error => {
    const hint = typeof error?.hint === 'string' && /[一-龥]/.test(error.hint) ? error.hint.trim() : '';
    const detail = typeof error?.details === 'string' && /^研究编号 /.test(error.details) ? `（${error.details}）` : '';
    return `${hint || deps.errorMessage(error)}${detail}`;
  };
  function checkBulkCodes(codes) {
    if (!deps.can('can_write')) { deps.toast('当前项目角色或账户状态不允许批量修改。'); return false; }
    if (!codes.length) { deps.toast('请先在看板中勾选患者。'); return false; }
    if (codes.length > BULK_MAX) { deps.toast(`每次最多处理 ${BULK_MAX} 位患者，请减少勾选后分批操作。`); return false; }
    return true;
  }
  function checkBulkReason(reason, label) {
    const n = [...reason].length;
    if (n < 2 || n > 500) return `请填写${label}（2–500 字）。`;
    if (deps.containsPII(reason)) return `${label}中检测到疑似个人身份信息（手机号、身份证号、住院号、姓名等），请删除后再保存。`;
    return '';
  }

  /** 批量冲突：说明哪些患者已被修改，提供“重新读取所选患者”；填写内容保留，须再次点保存。 */
  function showBulkConflict(feedback, text, reload) {
    setFeedback(feedback, text);
    const again = document.createElement('button');
    again.type = 'button'; again.className = 'btn small'; again.textContent = '重新读取所选患者';
    again.addEventListener('click', async () => {
      again.disabled = true;
      if (await reload()) setFeedback(feedback, '已重新读取所选患者现在的状态。请核对上方说明后再点“保存”。', 'info');
    });
    feedback.append(again);
    again.focus();
  }

  /** 批量设置（或清除）提醒起算日：历史补录的患者从这一天开始计算下次随访。 */
  function openBulkStartDate(codes) {
    const list = [...new Set(codes)];
    if (!checkBulkCodes(list)) return null;
    const op = deps.capture();
    const today = researchToday();
    const modal = openModal({
      id: 'bulkStartDate',
      title: '设置提醒起算日',
      html: `<p class="small">历史补录的患者，从这一天开始计算下次随访，不再按多年前的基线日期显示逾期。</p>
<p class="muted small">下次应随访日期 = 提醒起算日与最近一次随访中较晚的一天 + 项目随访间隔。之后录入新的随访，就按新的随访日期计算。修改会留痕，可以随时改为其他日期或清除。</p>
<p class="small" id="bsCodes"></p>
<div class="fu-radio" role="radiogroup" aria-label="操作">
  <label><input type="radio" name="bsMode" value="set" checked/> 设置为下面的日期</label>
  <label><input type="radio" name="bsMode" value="clear"/> 清除提醒起算日（恢复按基线日期或最近随访计算）</label>
</div>
<div class="fu-grid"><div><label for="bsDate">提醒起算日</label><input id="bsDate" type="date" value="${today}" max="${today}"/><div class="fu-hint small">按${RESEARCH_TIME_ZONE_LABEL}，今天是 ${today}。</div></div></div>
<label for="bsReason">原因（必填，2–500 字，不含身份信息）</label>
<textarea id="bsReason" maxlength="500" placeholder="例如：历史补录患者，从今天开始提醒随访。不要填写姓名、电话等身份信息。"></textarea>
<div id="bsFeedback" class="fu-feedback"></div>
<div class="btnbar"><button type="button" class="btn primary" id="bsSave">保存</button><button type="button" class="btn" data-modal-close>取消</button></div>`,
    });
    const q = modal.q;
    q('#bsCodes').textContent = `已选择 ${list.length} 位患者：${codeSummary(list)}`;
    guardResearchDate(q('#bsDate'), '提醒起算日');
    const feedback = q('#bsFeedback');
    // 打开时的提醒起算日：保存时交给数据库核对，期间被他人修改的患者整批不写并列出编号。
    let opened = null;
    const loadOpened = async () => {
      opened = null;
      q('#bsSave').disabled = true;
      q('#bsCodes').textContent = `已选择 ${list.length} 位患者：${codeSummary(list)}。正在读取现在的提醒起算日…`;
      try {
        const rows = await readOpened(op, list);
        if (!deps.isCurrent(op) || !modal.isOpen()) return false;
        opened = rows;
        const set = list.filter(c => rows.get(c).followup_start_date);
        q('#bsCodes').textContent = `已选择 ${list.length} 位患者：${codeSummary(list)}。${set.length ? `其中 ${set.length} 位已设置提醒起算日（${codeSummary(set.map(c => `${c} ${rows.get(c).followup_start_date}`))}）。` : '都还没有设置提醒起算日。'}`;
        q('#bsSave').disabled = false;
        return true;
      } catch (error) {
        if (deps.isCurrent(op) && modal.isOpen()) setFeedback(feedback, `读取失败：${deps.errorMessage(error)}`);
        return false;
      }
    };
    void loadOpened();
    const mode = () => q('input[name="bsMode"]:checked')?.value || 'set';
    modal.overlay.querySelectorAll('input[name="bsMode"]').forEach(r => r.addEventListener('change', () => { q('#bsDate').disabled = mode() === 'clear'; }));
    q('#bsSave').addEventListener('click', async () => {
      setFeedback(feedback, []);
      const clear = mode() === 'clear';
      const date = q('#bsDate').value.trim();
      const reason = q('#bsReason').value.trim();
      const errors = [];
      if (!clear) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.push('提醒起算日须为有效日期。');
        else if (date > researchToday()) errors.push(futureDateMessage('提醒起算日'));
        else {
          const early = list.filter(c => { const b = deps.getRow(c)?.baseline_date; return b && date < b; });
          if (early.length) errors.push(`提醒起算日不能早于基线日期：${codeSummary(early)} 的基线日期晚于所选日期。`);
        }
      }
      const reasonError = checkBulkReason(reason, '原因');
      if (reasonError) errors.push(reasonError);
      if (errors.length) { setFeedback(feedback, errors.length === 1 ? errors[0] : ['请先修正以下内容：', ...errors]); return; }
      if (!opened) { setFeedback(feedback, '仍在读取所选患者现在的提醒起算日，请稍候再保存。'); return; }
      const button = q('#bsSave');
      try {
        deps.assertCurrent(op);
        modal.overlay.dataset.busy = '1';
        deps.setBusy(button, true);
        const expected = Object.fromEntries(list.map(c => [c, opened.get(c).followup_start_date ?? null]));
        const { data, error } = await sb.rpc('set_followup_start_date_checked', { p_project_id: op.project.id, p_expected: expected, p_start_date: clear ? null : date, p_reason: reason });
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        if (error) throw error;
        delete modal.overlay.dataset.busy;
        const changed = Number(data?.changed ?? 0), unchanged = Number(data?.unchanged ?? 0);
        deps.toast(`${clear ? '已清除' : '已设置'} ${changed} 位患者的提醒起算日${unchanged ? `，${unchanged} 位原本就是${clear ? '未设置' : '该日期'}` : ''}；修改已留痕。`);
        deps.clearSelection();
        deps.onSaved('bulk', {});
        modal.close();
      } catch (error) {
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        if (isStale(error)) showBulkConflict(feedback, bulkConflictText(error, 'followup_start_date'), loadOpened);
        else setFeedback(feedback, `未保存：${bulkError(error)}`);
      } finally {
        if (modal.isOpen()) delete modal.overlay.dataset.busy;
        deps.setBusy(button, false);
      }
    });
    q('#bsDate').focus();
    return modal;
  }

  /** 批量确认知情同意：同一状态、同意书版本、日期与依据，逐位按“研究状态”的同一规则保存并留痕。 */
  function openBulkConsent(codes) {
    const list = [...new Set(codes)];
    if (!checkBulkCodes(list)) return null;
    const op = deps.capture();
    const today = researchToday();
    const options = Object.entries(CONSENT_STATUSES).map(([value, item]) => `<option value="${value}"${value === 'consented' ? ' selected' : ''}>${escapeHtml(item.label)}</option>`).join('');
    const modal = openModal({
      id: 'bulkConsent',
      title: '批量确认知情同意',
      html: `<p class="muted small">按纸质知情同意书等原始记录，为所选患者登记同一知情同意状态。每位患者的修改都会留痕，规则与单个患者的“研究状态”相同。“伦理批准豁免”仅在伦理委员会书面批准免除知情同意时选择。</p>
<p class="small" id="bcCodes"></p>
<div class="fu-grid">
  <div><label for="bcStatus">同意状态</label><select id="bcStatus">${options}</select></div>
  <div><label for="bcDate" id="bcDateLabel">${escapeHtml(consentDateLabel('consented'))}（可选）</label><input id="bcDate" type="date" max="${today}"/></div>
  <div><label for="bcVersion">知情同意书版本（可选）</label><input id="bcVersion" maxlength="100" placeholder="例如：V2.0（2026-03-01）"/></div>
</div>
<p class="muted small">版本留空：保留各患者已登记的版本。日期留空：状态不变的患者保留原日期，状态改变的患者清空原日期（原日期保留在修改记录中）。各患者签署日期不同时，请按日期分批登记。</p>
<p id="bcReversal" class="fu-warn-line small" role="alert" hidden></p>
<p id="bcLinkNote" class="fu-warn-line small" hidden>登记为拒绝或撤回后，这些患者不再提醒随访，仍有效的随访链接将被系统自动撤销；已提交的数据不受影响。</p>
<label for="bcReason">依据（必填，2–500 字，不含身份信息）</label>
<textarea id="bcReason" maxlength="500" placeholder="例如：纸质同意书存档于研究办公室 A 柜第 3 盒"></textarea>
<div id="bcFeedback" class="fu-feedback"></div>
<div class="btnbar"><button type="button" class="btn primary" id="bcSave">保存</button><button type="button" class="btn" data-modal-close>取消</button></div>`,
    });
    const q = modal.q;
    q('#bcCodes').textContent = `已选择 ${list.length} 位患者：${codeSummary(list)}`;
    guardResearchDate(q('#bcDate'), '日期');
    const feedback = q('#bcFeedback');
    // 打开时的研究状态：保存时交给数据库核对；已拒绝或撤回同意的患者不能在批量中改为其他状态。
    let opened = null;
    const reversals = status => (opened ? list.filter(c => {
      const now = opened.get(c).consent_status;
      return REASON_REQUIRED_CONSENT.includes(now) && now !== status;
    }) : []);
    const sync = () => {
      const status = q('#bcStatus').value;
      q('#bcDateLabel').textContent = `${consentDateLabel(status)}（可选）`;
      q('#bcLinkNote').hidden = !REASON_REQUIRED_CONSENT.includes(status);
      const back = reversals(status);
      q('#bcReversal').hidden = !back.length;
      q('#bcReversal').textContent = back.length
        ? `${codeSummary(back)} 已拒绝或撤回知情同意，不能在批量中改为“${statusText('consent_status', status)}”。请取消勾选这些患者，或在各自的“研究状态”中逐一核对新的依据后修改。` : '';
    };
    const loadOpened = async () => {
      opened = null;
      q('#bcSave').disabled = true;
      q('#bcCodes').textContent = `已选择 ${list.length} 位患者：${codeSummary(list)}。正在读取现在的知情同意状态…`;
      try {
        const rows = await readOpened(op, list);
        if (!deps.isCurrent(op) || !modal.isOpen()) return false;
        opened = rows;
        const counts = new Map();
        for (const c of list) { const label = statusText('consent_status', rows.get(c).consent_status || 'unconfirmed'); counts.set(label, (counts.get(label) || 0) + 1); }
        q('#bcCodes').textContent = `已选择 ${list.length} 位患者：${codeSummary(list)}。现在的同意状态：${[...counts].map(([label, n]) => `${label} ${n} 位`).join('，')}。`;
        q('#bcSave').disabled = false;
        sync();
        return true;
      } catch (error) {
        if (deps.isCurrent(op) && modal.isOpen()) setFeedback(feedback, `读取失败：${deps.errorMessage(error)}`);
        return false;
      }
    };
    q('#bcStatus').addEventListener('change', sync);
    sync();
    void loadOpened();
    q('#bcSave').addEventListener('click', async () => {
      setFeedback(feedback, []);
      const status = q('#bcStatus').value;
      const date = q('#bcDate').value.trim();
      const version = q('#bcVersion').value.trim();
      const reason = q('#bcReason').value.trim();
      const errors = [];
      if (!CONSENT_STATUSES[status]) errors.push('请选择同意状态。');
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.push(`${consentDateLabel(status)}须为有效日期。`);
      else if (date && date > researchToday()) errors.push(futureDateMessage(consentDateLabel(status)));
      if ([...version].length > 100) errors.push('知情同意书版本最多 100 个字符。');
      if (version && deps.containsPII(version)) errors.push('知情同意书版本中检测到疑似个人身份信息，请删除后再保存。');
      const reasonError = checkBulkReason(reason, '依据');
      if (reasonError) errors.push(reasonError);
      if (!opened) errors.push('仍在读取所选患者现在的知情同意状态，请稍候再保存。');
      else if (reversals(status).length) errors.push(q('#bcReversal').textContent);
      if (errors.length) { setFeedback(feedback, errors.length === 1 ? errors[0] : ['请先修正以下内容：', ...errors]); return; }
      const label = CONSENT_STATUSES[status].label;
      const linkWarning = REASON_REQUIRED_CONSENT.includes(status) ? '这些患者仍有效的随访链接将被自动撤销。' : '';
      if (!await confirmInPage(`将把 ${list.length} 位患者的知情同意状态登记为“${label}”。${linkWarning}确认保存？`)) return;
      const button = q('#bcSave');
      try {
        deps.assertCurrent(op);
        modal.overlay.dataset.busy = '1';
        deps.setBusy(button, true);
        const expected = Object.fromEntries(list.map(c => [c, openedStatus(opened.get(c))]));
        const { data, error } = await sb.rpc('set_consent_bulk_checked', { p_project_id: op.project.id, p_expected: expected, p_status: status, p_version: version || null, p_date: date || null, p_reason: reason });
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        if (error) throw error;
        delete modal.overlay.dataset.busy;
        const changed = Number(data?.changed ?? 0), unchanged = Number(data?.unchanged ?? 0);
        deps.toast(`已为 ${changed} 位患者登记知情同意“${label}”${unchanged ? `，${unchanged} 位原本已是相同记录` : ''}；修改已留痕。`);
        deps.clearSelection();
        deps.onSaved('bulk', {});
        modal.close();
      } catch (error) {
        if (!deps.isCurrent(op) || !modal.isOpen()) return;
        if (isStale(error)) showBulkConflict(feedback, bulkConflictText(error, 'consent_status'), loadOpened);
        else setFeedback(feedback, `未保存：${bulkError(error)}`);
      } finally {
        if (modal.isOpen()) delete modal.overlay.dataset.busy;
        deps.setBusy(button, false);
      }
    });
    q('#bcStatus').focus();
    return modal;
  }

  return { openVisitEntry, openLinks, openStudyStatus, openBulkStartDate, openBulkConsent, closeAll: closeAllModals };
}

