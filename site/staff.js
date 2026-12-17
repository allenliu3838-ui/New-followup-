import { supabase } from "/lib/supabase-client.js?v=registry-20261103-cn-v11";
import { createProjectMembers } from "/lib/project-members.js?v=registry-20261103-cn-v11";
import { qs, qsa, toast, toCsv, downloadText, downloadCsvUtf8Bom, fmtDate, daysLeft, escapeHtml } from "/lib/utils.js?v=registry-20261103-cn-v11";
import { throttle } from "/lib/rate-limit.js?v=registry-20261103-cn-v11";
import { validatePassword } from "/lib/password-strength.js?v=registry-20261103-cn-v11";
import { strictDate, finiteNumber, normalizeUpcr, parseRegistryCsv, readAllRows, readKeysetRows, exportColumns, sha256Text, BASELINE_IMPORT_FIELDS, VISIT_IMPORT_FIELDS, normalizeImportRow, registryErrorMessage, containsPII, assertNoPII, fieldLabel, creatinineUmol, correctionReasonError, CLINICAL_LIMITS, SCR_MGDL_TO_UMOL } from "/lib/registry-data.js?v=registry-20261217-v13fix";
import { renderOverviewHtml, renderBoardHtml, renderFilterBar, sortBoardRows, researchToday, formatLocalDateTime, accountStatusLabel, visitSourceLabel, baselineEditorValue } from "/lib/followup-board.js?v=registry-20261217-v13fix";
import { createFollowupDialogs, openModal, confirmInPage } from "/lib/followup-dialogs.js?v=registry-20261217-v13fix";
import { validateFieldsBatch, fieldsTemplateCsv, fieldsTemplateHelp, fieldsExportCsv, activeFields } from "/lib/project-fields.js?v=registry-20261103-cn-v11";
import { createProjectFieldsUi } from "/lib/project-fields-ui.js?v=registry-20261217-v13fix";
import { BATCH_KINDS, TEMPLATES as BATCH_TEMPLATES, KIND_LABELS, PII_NOTICE, SKIP_MAPPING, CHUNK_SIZE, MAX_FILE_BYTES, MAX_FILE_ROWS, EVIDENCE_SOURCES, IMPORTABLE_EVENTS, DETAIL_REQUIRED_EVENTS, EVENT_DETAIL_HINTS, LOS_EVENTS, BIOPSY_KINDS, IMAGING_MODALITIES, LIVER_CYSTS, MAYO_IMAGE_CLASSES, IMAGING_DIMENSIONS, imagingTkv, oxfordCMatchesCrescents, templateCsv, validateBatch, buildChunks, errorReportCsv, piiHeaderColumns, baseFileName, beijingToday, MASKED_CODE } from "/lib/batch-import.js?v=registry-20261103-cn-v11";

// 影像记录表单：数据库列 → 输入框
const IMAGING_INPUTS=[['left_length_cm','imgLLength'],['left_width_cm','imgLWidth'],['left_depth_cm','imgLDepth'],['right_length_cm','imgRLength'],['right_width_cm','imgRWidth'],['right_depth_cm','imgRDepth']];
const sb = supabase();
// 基因数据涉及人类遗传资源管理：默认关闭，仅当服务器配置 CONFIG.FEATURES.GENETICS === true 时显示。
const GENETICS_ENABLED = window.CONFIG?.FEATURES?.GENETICS === true;

const rlLogin    = throttle("login",    { maxAttempts: 10, windowMs: 15 * 60_000, message: "登录尝试过于频繁" });
const rlRegister = throttle("register", { maxAttempts: 5,  windowMs: 15 * 60_000, message: "注册请求过于频繁" });
const rlReset    = throttle("reset",    { maxAttempts: 5,  windowMs: 15 * 60_000, message: "密码重置请求过于频繁" });

// ── Element references ────────────────────────────────────
// Login elements (always in DOM)
const el = {
  loginCard: qs("#loginCard"),
  email: qs("#email"),
  password: qs("#password"),
  confirmPwdLabel: qs("#confirmPwdLabel"),
  confirmPwd: qs("#confirmPwd"),
  btnSendLink: qs("#btnSendLink"),
  btnRegister: qs("#btnRegister"),
  emailLabel: qs("#emailLabel"),
  btnResetPwd: qs("#btnResetPwd"),
  btnSetNewPwd: qs("#btnSetNewPwd"),
  btnSignOut: qs("#btnSignOut"),
  loginHint: qs("#loginHint"),
  // Header auth controls (always in DOM)
  headerUserEmail: qs("#headerUserEmail"),
  btnHeaderSignOut: qs("#btnHeaderSignOut"),
  trialBadge:  qs("#trialBadge"),
  upgradeBtn:  qs("#upgradeBtn"),
};

// Auth-gated element refs — populated AFTER template injection
let _authGatedBound = false;

function injectAuthGatedContent() {
  if (_authGatedBound) return;
  const tpl = document.getElementById("authGatedTpl");
  const container = document.getElementById("authGatedContainer");
  if (!tpl || !container) return;
  container.appendChild(tpl.content.cloneNode(true));
  _authGatedBound = true;

  // Now capture all auth-gated element references
  el.appCard = qs("#appCard");
  el.projName = qs("#projName");
  el.projCenter = qs("#projCenter");
  el.projInterval = qs("#projInterval");
  el.projModule = qs("#projModule");
  el.projDesc = qs("#projDesc");
  el.btnCreateProject = qs("#btnCreateProject");
  el.projectsList = qs("#projectsList");
  el.projectMeta = qs("#projectMeta");

  el.patCode = qs("#patCode");
  el.patSex = qs("#patSex");
  el.patBirthYear = qs("#patBirthYear");
  el.patBaselineDate = qs("#patBaselineDate");
  el.patBaselineScr = qs("#patBaselineScr");
  el.patBaselineScrUnit = qs("#patBaselineScrUnit");
  el.patBaselineUpcr = qs("#patBaselineUpcr");
  el.patBaselineUpcrUnit = qs("#patBaselineUpcrUnit");
  el.patientSearch = qs("#patientSearch");
  el.iganPathBox = qs("#iganPathBox");
  el.biopsyDate = qs("#biopsyDate");
  el.mestM = qs("#mestM");
  el.mestE = qs("#mestE");
  el.mestS = qs("#mestS");
  el.mestT = qs("#mestT");
  el.mestC = qs("#mestC");
  el.lnPathBox = qs("#lnPathBox");
  el.lnBiopsyDate = qs("#lnBiopsyDate");
  el.lnClass = qs("#lnClass");
  el.lnAI = qs("#lnAI");
  el.lnCI = qs("#lnCI");
  el.lnPodocytopathy = qs("#lnPodocytopathy");
  el.c3gPathBox = qs("#c3gPathBox");
  el.c3gBiopsyDate = qs("#c3gBiopsyDate");
  el.c3gIfC3Dominant = qs("#c3gIfC3Dominant");
  el.c3gEmPattern = qs("#c3gEmPattern");
  el.c3gCrescentPct = qs("#c3gCrescentPct");
  el.c3gParaprotein = qs("#c3gParaprotein");
  el.rctArm = qs("#rctArm");
  el.rctRandomId = qs("#rctRandomId");
  el.rctDate = qs("#rctDate");
  el.btnCreatePatient = qs("#btnCreatePatient");
  el.patientsList = qs("#patientsList");
  el.boardFilters = qs("#boardFilters");
  el.projectOverview = qs("#projectOverview");
  el.btnOpenVisitEntry = qs("#btnOpenVisitEntry");
  el.patientCodeOptions = qs("#patientCodeOptions");
  el.newProjectDetails = qs("#newProjectDetails");
  el.newPatientDetails = qs("#newPatientDetails");
  el.projectSettingsDetails = qs("#projectSettingsDetails");
  el.setInterval = qs("#setInterval");
  el.setPublicTitle = qs("#setPublicTitle");
  el.setInstitution = qs("#setInstitution");
  el.setEthicsNo = qs("#setEthicsNo");
  el.setContact = qs("#setContact");
  el.btnSaveSettings = qs("#btnSaveSettings");
  el.settingsFeedback = qs("#settingsFeedback");
  el.accountDetails = qs("#accountDetails");
  el.issuePanel = qs("#issuePanel");
  el.issueSummary = qs("#issueSummary");
  el.issueList = qs("#issueList");
  el.btnLoadIssues = qs("#btnLoadIssues");

  el.varPatientCode = qs("#varPatientCode");
  el.varTestDate = qs("#varTestDate");
  el.varTestName = qs("#varTestName");
  el.varGene = qs("#varGene");
  el.varVariant = qs("#varVariant");
  el.varHgvsC = qs("#varHgvsC");
  el.varHgvsP = qs("#varHgvsP");
  el.varZygosity = qs("#varZygosity");
  el.varClass = qs("#varClass");
  el.varLabName = qs("#varLabName");
  el.varNotes = qs("#varNotes");
  el.btnAddVariant = qs("#btnAddVariant");
  el.variantsPreview = qs("#variantsPreview");

  el.labPatientCode = qs("#labPatientCode");
  el.labDate = qs("#labDate");
  el.labTestCode = qs("#labTestCode");
  el.labName = qs("#labName");
  el.labCustomName = qs("#labCustomName");
  el.labCustomUnit = qs("#labCustomUnit");
  el.labValue = qs("#labValue");
  el.labUnit = qs("#labUnit");
  el.labStdValue = qs("#labStdValue");
  el.labQcReasonCol = qs("#labQcReasonCol");
  el.labQcReason = qs("#labQcReason");
  el.labHint = qs("#labHint");
  el.btnAddLab = qs("#btnAddLab");
  el.labsPreview = qs("#labsPreview");
  el.projCustomLabsPanel = qs("#projCustomLabsPanel");
  el.projCustomLabsList = qs("#projCustomLabsList");

  el.medPatientCode = qs("#medPatientCode");
  el.medName = qs("#medName");
  el.medClass = qs("#medClass");
  el.medDoseValue = qs("#medDoseValue");
  el.medDoseUnit = qs("#medDoseUnit");
  el.medIndication = qs("#medIndication");
  el.medNotes = qs("#medNotes");
  el.medRoute = qs("#medRoute");
  el.medFrequency = qs("#medFrequency");
  el.medStart = qs("#medStart");
  el.medEnd = qs("#medEnd");
  el.btnAddMed = qs("#btnAddMed");
  el.medsPreview = qs("#medsPreview");

  el.evtPatientCode = qs("#evtPatientCode");
  el.evtType = qs("#evtType");
  el.evtDate = qs("#evtDate");
  el.evtNotes = qs("#evtNotes");
  el.evtEvidence = qs("#evtEvidence");
  el.evtDetail = qs("#evtDetail");
  el.btnAddEvent = qs("#btnAddEvent");
  el.evtLosRow = qs("#evtLosRow");
  el.evtLosDays = qs("#evtLosDays");
  el.eventsPreview = qs("#eventsPreview");

  for (const id of ["bxPatientCode","bxDate","bxKind","bxIndex","bxGlomeruli","bxCrescentPct","bxMestRow","bxM","bxE","bxS","bxT","bxC","bxHint","bxNotes","btnAddBiopsy","biopsiesPreview"]) el[id] = qs("#"+id);
  for (const id of ["imgPatientCode","imgDate","imgModality","imgLLength","imgLWidth","imgLDepth","imgRLength","imgRWidth","imgRDepth","imgLiverCysts","imgMayo","imgHint","imgNotes","btnAddImaging","imagingPreview"]) el[id] = qs("#"+id);

  el.btnExportBaseline = qs("#btnExportBaseline");
  el.btnExportVisits = qs("#btnExportVisits");
  el.btnExportLabs = qs("#btnExportLabs");
  el.btnExportMeds = qs("#btnExportMeds");
  el.btnExportVariants = qs("#btnExportVariants");
  el.btnExportEvents = qs("#btnExportEvents");
  el.btnExportBiopsies = qs("#btnExportBiopsies");
  el.btnExportImaging = qs("#btnExportImaging");
  el.btnExportFields = qs("#btnExportFields");
  el.projectFieldsDetails = qs("#projectFieldsDetails");
  el.btnNewField = qs("#btnNewField");
  el.btnLoadFieldPreset = qs("#btnLoadFieldPreset");
  el.btnLoadAdpkdPreset = qs("#btnLoadAdpkdPreset");

  el.btnPaperPack = qs("#btnPaperPack");
  el.btnCreateSnapshot = qs("#btnCreateSnapshot");
  el.btnRefreshSnapshots = qs("#btnRefreshSnapshots");
  el.snapshotOut = qs("#snapshotOut");
  el.snapshotsList = qs("#snapshotsList");

  el.importType = qs("#importType");
  el.btnDownloadTemplate = qs("#btnDownloadTemplate");
  el.importFile = qs("#importFile");
  el.importPreview = qs("#importPreview");
  el.importSummary = qs("#importSummary");
  el.importTable = qs("#importTable");
  el.btnConfirmImport = qs("#btnConfirmImport");
  el.btnCancelImport = qs("#btnCancelImport");
  el.importProgress = qs("#importProgress");

  el.profileCard = qs("#profileCard");
  el.profileStatus = qs("#profileStatus");
  el.profName = qs("#profName");
  el.profHospital = qs("#profHospital");
  el.profDept = qs("#profDept");
  el.profPlan = qs("#profPlan");
  el.profContact = qs("#profContact");
  el.profNotes = qs("#profNotes");
  el.btnSaveProfile = qs("#btnSaveProfile");

  el.contractStatus = qs("#contractStatus");
  el.contractApplyForm = qs("#contractApplyForm");
  el.contractPlan = qs("#contractPlan");
  el.contractWechat = qs("#contractWechat");
  el.contractNote = qs("#contractNote");
  el.btnApplyContract = qs("#btnApplyContract");

  el.adminCard = qs("#adminCard");
  el.adminContractsBadge = qs("#adminContractsBadge");
  el.adminContracts = qs("#adminContracts");
  el.btnAdminLoadContracts = qs("#btnAdminLoadContracts");
  el.adminOrdersBadge = qs("#adminOrdersBadge");
  el.adminOrders = qs("#adminOrders");
  el.btnAdminLoadOrders = qs("#btnAdminLoadOrders");
  el.adminSearchEmail = qs("#adminSearchEmail");
  el.btnAdminSearch = qs("#btnAdminSearch");
  el.adminResults = qs("#adminResults");

  applyGeneticsFeature();

  // Bind auth-gated event listeners
  projectMembersController=createProjectMembers({root:document.getElementById('projectMembers'),sb,onAccessChange:refreshAfterMemberChange});
  bindAuthGatedEvents();
  applyProjectAccess();
}

function applyGeneticsFeature(){
  const section=qs('#geneticsSection'),note=qs('#geneticsDisabledNote'),heading=qs('#extrasHeading');
  if(section)section.hidden=!GENETICS_ENABLED;
  if(el.btnExportVariants)el.btnExportVariants.hidden=!GENETICS_ENABLED;
  if(note)note.hidden=GENETICS_ENABLED;
  if(heading)heading.textContent=GENETICS_ENABLED?'附加数据（可选）：基因、化验、用药与终点事件':'附加数据（可选）：化验、用药与终点事件';
}

async function refreshAfterMemberChange(changed){
  if(!selectedProject||changed?.projectId!==selectedProject.id||changed?.userId!==user?.id)return;
  const op=captureContext();
  // 移除录入成员或降级时，数据库会撤销本项目全部有效随访链接；重新读取权限与看板中的链接数。
  try{await loadProjectAccess(op);assertContext(op);await refreshFollowup(op);}
  catch(e){if(currentContext(op))toast('随访链接状态读取失败，请刷新后核对：'+registryErrorMessage(e));}
}

// Optional navigation only. Never let a missing guide prevent the original app from loading.
// Installed in the original authenticated module, inside the existing workspace lifecycle.
let qc13=null;
async function attachAssistant13(){
  const root=document.getElementById('assistantPanel'),nav=document.getElementById('assistantNav');
  if(!root||!nav)return;
  try{
    const {mountAssistant,VISIT_COLUMNS,ISSUE_COLUMNS}=await import('./lib/project-assistant.js?v=registry-20261217-v13fix');
    if(!root.isConnected||document.getElementById('assistantPanel')!==root)return;
    function access(){
      return {project:selectedProject?.id,epoch:sessionEpoch+'-'+projectEpoch,read:!!user&&canProject('can_read'),write:canProject('can_write'),exportable:canProject('can_export')};
    }
    function guard(c){
      assertContext(c);
      if(!root.isConnected||!access().read)throw Error('access');
    }
    async function check(c=captureContext()){
      guard(c);
      try{await loadProjectAccess(c);guard(c);return true}
      catch(e){if(currentContext(c)){projectEpoch++;projectAccess=null;projectMembersController?.clear();clearProjectWorkspace();selectedProject=null;renderProjects();applyProjectAccess();toast('无法确认项目权限，已停止核对，请重新选择项目。')}throw e}
    }
    qc13=mountAssistant(root,{
      mode:'正式项目',access,check,
      async read(){
        const c=captureContext();await check(c);
        const get=(table,select)=>readAllRows(sb,table,c.project.id,()=>guard(c),500,{}, {select});
        const visits=await get('visits_long',VISIT_COLUMNS);
        const issues=await get('data_issues',ISSUE_COLUMNS);
        await check(c);
        return {visits,issues};
      },
      async edit(r,invalidate,stillCurrent){
        const c=captureContext();guard(c);
        if(c.project.id!==r.project_id||!requireProjectCapability('can_write'))return;
        await openRecordEditor('visits_long',r.id,{row:r,stillCurrent,guard:()=>{guard(c);if(!access().write)throw Error('access')},invalidate});
      },
      async history(r,stillCurrent){if(r.project_id===selectedProject?.id&&canProject('can_read'))await openVisitHistory(r.patient_code,stillCurrent)},
      async issues(){if(!canProject('can_read'))return;document.getElementById('issuePanel')?.scrollIntoView({block:'start'});await loadIssues(0)},
      async download(text,stillCurrent,total){
        if(!stillCurrent()||!canProject('can_export'))return;
        const op=captureContext();
        const log=await sb.rpc('log_project_audit',{p_project_id:op.project.id,p_action:'export_qc_summary',p_snapshot_id:null,p_details:{kind:'qc_summary',rows:total,format:'txt',scope:'counts_only'}});
        if(log.error){if(stillCurrent())qc13?.invalidate();toast('导出留痕失败，文件未下载。');return}
        guard(op);if(!stillCurrent()||!canProject('can_export'))return;
        const url=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'}));
        const a=document.createElement('a');a.href=url;a.download='科研核对汇总-非冻结.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
      }
    });
    root.hidden=false;nav.hidden=false;
    const jump=document.getElementById('goAssistant13');if(jump)jump.hidden=false;
    if(location.hash==='#assistantPanel')root.scrollIntoView({block:'start'});
  }catch{root.hidden=true;nav.hidden=true}
}
function highlight13(){
  const all=document.querySelectorAll('#workspaceNav .ks-main-link');
  for(const a of all){if(a.hash===location.hash)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current')}
}
window.addEventListener('hashchange',highlight13);
window.addEventListener('pagehide',()=>qc13?.invalidate());
document.addEventListener('visibilitychange',()=>{if(document.hidden)qc13?.invalidate()});

let researchGuide = null;
let researchFirstProject = false;
async function attachResearchGuide() {
  const panel = document.getElementById('selfResearch');
  const nav = document.getElementById('researchNav');
  if (!panel || !nav) return;
  try {
    const { mountResearchGuide } = await import('./lib/self-research.js?v=13');
    if (!panel.isConnected || panel !== document.getElementById('selfResearch')) return;
    researchGuide = mountResearchGuide(panel.querySelector('#researchSteps'), () => ({
      project: selectedProject?.id || '', read: canProject('can_read'),
      write: canProject('can_write'), exportable: canProject('can_export')
    }), VISIT_IMPORT_FIELDS, () => projectOverview);
    nav.addEventListener('click', () => { panel.open = true; });
    panel.open = location.hash === '#selfResearch' || researchFirstProject;
    panel.hidden = nav.hidden = false;
  } catch {
    panel.hidden = nav.hidden = true;
    researchGuide = null;
  }
}
function bindAuthGatedEvents() {
  void attachResearchGuide();void attachAssistant13();highlight13();
  el.btnCreateProject?.addEventListener("click", createProject);
  el.btnCreatePatient?.addEventListener("click", createPatientBaseline);
  el.patientSearch?.addEventListener("input", ()=>{boardView.search=el.patientSearch.value;boardView.limit=100;renderBoard();});
  el.patBaselineUpcr?.addEventListener("input", renderBaselineConversion);
  el.patBaselineUpcrUnit?.addEventListener("change", renderBaselineConversion);
  el.patBaselineScr?.addEventListener("input", renderBaselineScrHint);
  el.patBaselineScrUnit?.addEventListener("change", renderBaselineScrHint);
  qs("#btnResetBaseline")?.addEventListener("click", async ()=>{if(await confirmInPage("放弃本次未保存的基线？"))resetBaseline();});
  qs("#workspaceNav")?.addEventListener("click", e=>{ const a=e.target.closest("a");if(!a)return;const href=a.getAttribute("href");if(!href?.startsWith("#"))return;const t=qs(href);const d=t?.tagName==="DETAILS"?t:t?.querySelector(":scope > details");if(d)d.open=true; });
  el.btnOpenVisitEntry?.addEventListener("click", ()=>followupDialogs.openVisitEntry(''));
  el.patientsList?.addEventListener("click", onBoardClick);
  el.patientsList?.addEventListener("change", onBoardSelect);
  qs("#btnBulkStartDate")?.addEventListener("click", ()=>{if(boardSelected.size)followupDialogs.openBulkStartDate(selectedBoardCodes());});
  qs("#btnBulkConsent")?.addEventListener("click", ()=>{if(boardSelected.size)followupDialogs.openBulkConsent(selectedBoardCodes());});
  qs("#btnClearSelection")?.addEventListener("click", ()=>{clearBoardSelection();renderBoard();});
  el.boardFilters?.addEventListener("click", e=>{const b=e.target.closest('[data-board-filter]');if(!b)return;boardView.state=b.dataset.boardFilter;boardView.limit=100;renderBoard();});
  el.boardFilters?.addEventListener("change", e=>{if(!e.target.matches('[data-consent-select]'))return;boardView.consent=e.target.value;boardView.limit=100;renderBoard();});
  el.projectOverview?.addEventListener("click", onOverviewClick);
  el.btnSaveSettings?.addEventListener("click", saveProjectSettings);

  el.btnAddVariant?.addEventListener("click", addVariant);
  el.btnAddLab?.addEventListener("click", addLab);
  el.btnAddMed?.addEventListener("click", addMed);
  el.btnAddEvent?.addEventListener("click", addEvent);
  el.btnAddBiopsy?.addEventListener("click", addBiopsy);
  el.btnAddImaging?.addEventListener("click", addImaging);
  [...IMAGING_INPUTS.map(([,id])=>id),"imgModality","imgMayo"].forEach(k=>{el[k]?.addEventListener("input", refreshImagingHint);el[k]?.addEventListener("change", refreshImagingHint);});
  el.evtType?.addEventListener("change", refreshEventForm);
  ["bxCrescentPct","bxC","bxGlomeruli"].forEach(k=>{el[k]?.addEventListener("input", refreshBiopsyHint);el[k]?.addEventListener("change", refreshBiopsyHint);});

  el.btnExportBaseline?.addEventListener("click", ()=>exportTable("baseline"));
  el.btnExportVisits?.addEventListener("click", ()=>exportTable("visits"));
  el.btnExportLabs?.addEventListener("click", ()=>exportTable("labs"));
  el.btnExportMeds?.addEventListener("click", ()=>exportTable("meds"));
  el.btnExportVariants?.addEventListener("click", ()=>exportTable("variants"));
  el.btnExportEvents?.addEventListener("click", ()=>exportTable("events"));
  el.btnExportBiopsies?.addEventListener("click", ()=>exportTable("biopsies"));
  el.btnExportImaging?.addEventListener("click", ()=>exportTable("imaging"));
  el.btnExportFields?.addEventListener("click", exportFields);
  el.btnNewField?.addEventListener("click", ()=>fieldsUi.openEditor());
  el.btnLoadFieldPreset?.addEventListener("click", ()=>fieldsUi.openPreset());
  el.btnLoadAdpkdPreset?.addEventListener("click", ()=>fieldsUi.openPreset("adpkd"));
  qs("#projectFieldsList")?.addEventListener("click", e=>{const b=e.target.closest("[data-edit-field]");if(b)fieldsUi.openEditor(b.dataset.editField);});

  el.btnPaperPack?.addEventListener("click", ()=>confirmFreeze({download:true}));
  el.btnCreateSnapshot?.addEventListener("click", ()=>confirmFreeze({download:false}));
  el.btnRefreshSnapshots?.addEventListener("click", loadSnapshots);

  el.btnDownloadTemplate?.addEventListener("click", downloadImportTemplate);
  el.importFile?.addEventListener("change", handleImportFile);
  el.btnConfirmImport?.addEventListener("click", confirmImport);
  el.btnCancelImport?.addEventListener("click", ()=>{
    const partial=_importParsed?.chunks?.some(c=>c.imported);
    if(partial&&!confirm("已有部分块写入。取消后将不能用同一预览重试未完成的块（可重新上传同一文件补录，已写入的行会自动跳过）。是否取消？"))return;
    clearImportPreview();
    el.importProgress.style.display = "none";
  });
  el.importType?.addEventListener("change", syncImportType);
  qs("#btnImportHelp")?.addEventListener("click", toggleImportHelp);
  qs("#importUnmapped")?.addEventListener("change", onUnmappedChange);
  qs("#btnDownloadImportErrors")?.addEventListener("click", downloadImportErrors);
  qs("#importResult")?.addEventListener("click", e=>{if(e.target.closest("[data-import-errors]"))downloadImportErrors();});
  qs("#importBatchesDetails")?.addEventListener("toggle", e=>{if(e.target.open)loadImportBatches();});
  qs("#btnRefreshImportBatches")?.addEventListener("click", loadImportBatches);
  qs("#importBatchesList")?.addEventListener("click", e=>{const b=e.target.closest("[data-undo-index]");if(b&&!b.disabled)openUndoForm(Number(b.dataset.undoIndex));});
  qs("#btnConfirmUndoBatch")?.addEventListener("click", confirmUndoBatch);
  qs("#btnCancelUndoBatch")?.addEventListener("click", closeUndoForm);
  syncImportType();

  el.btnSaveProfile?.addEventListener("click", saveProfile);
  el.btnApplyContract?.addEventListener("click", applyContract);

  qs("#btnExportAccount")?.addEventListener("click", ()=>confirmFreeze({download:true}));
  qs("#btnDeleteAccount")?.addEventListener("click", () => {
    const hint=qs("#accountSettingsHint");
    if(hint) hint.innerHTML='注销需要人工核对研究留存及授权范围。<a href="mailto:china@kidneysphere.com?subject=账户注销申请">点击打开邮件申请</a>，请在邮件中写明账号邮箱；不要附带患者数据。只有收到受理确认才表示申请已提交。';
    toast("请通过邮件申请注销，当前尚未提交请求。");
  });

  el.labTestCode?.addEventListener("change", () => {
    if (el.labQcReason) el.labQcReason.value = "";
    if (el.labQcReasonCol) el.labQcReasonCol.style.display = "none";
    updateLabUnits();
  });
  el.labValue?.addEventListener("input", updateLabStdValue);
  el.labUnit?.addEventListener("change", updateLabStdValue);

  el.btnLoadIssues?.addEventListener("click", loadIssues);
  qs("#btnRecheckIssues")?.addEventListener("click", recheckVisitQuality);
  el.auditList = qs("#auditList");
  el.btnLoadAudit = qs("#btnLoadAudit");
  el.btnLoadAudit?.addEventListener("click", ()=>loadAudit());

  // 附加数据列表中的删除 / 更正按钮：用 data 属性与事件委托，不在 HTML 中拼接脚本。
  [el.variantsPreview, el.labsPreview, el.medsPreview, el.eventsPreview, el.projCustomLabsList].forEach(box => box?.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || !box.contains(b) || b.disabled) return;
    if (b.dataset.deleteCustomLab) deleteProjectCustomLab(b.dataset.deleteCustomLab);
    else if (b.dataset.deleteTable) deleteRecord(b.dataset.deleteTable, b.dataset.recordId);
    else if (b.dataset.editTable) openRecordEditor(b.dataset.editTable, b.dataset.recordId);
  }));

  [
    { el: el.evtNotes,  label: "事件备注" },
    { el: el.evtDetail, label: "事件细节" },
    { el: el.medNotes,  label: "用药备注" },
    { el: el.medIndication, label: "用药目的" },
    { el: el.varNotes,  label: "基因备注" },
    { el: el.labQcReason, label: "留痕原因" },
  ].forEach(({ el: inp, label }) => {
    inp?.addEventListener("input", () => {
      if (containsPII(inp.value)) {
        inp.style.borderColor = "#dc2626";
        inp.title = `${label}中检测到疑似个人身份信息，请删除手机号、身份证号、住院号、姓名等内容`;
      } else {
        inp.style.borderColor = "";
        inp.title = "";
      }
    });
  });
}

let session = null;
let user = null;
let isPlatformAdmin = false;
let passwordRecoveryMode = false;
let renderedForUser = null;   // 已为哪个用户加载过工作台数据（避免同一会话重复加载）

let projects = [];
let selectedProject = null;
let accountQuota=null;     // 最近一次 check_project_quota 结果：空项目页据此决定是否提供“在账号内载入演示项目”
let demoSeeding=false;     // 正在载入演示项目
let projectsLoaded=false;  // 项目列表已至少读取一次（避免列表未读完时误显示“还没有项目”）
let patients = [];           // 随访看板行（v_patient_followup_status），id = 基线记录 id
let patientsLoaded = false;
let projectOverview = null;
const boardView = { state: 'all', consent: 'all', search: '', limit: 100 };
const boardSelected = new Set(); // 看板中勾选的研究编号（批量设置提醒起算日、批量确认知情同意）
let boardVisibleCodes = [];      // 当前显示的研究编号（“全选”只选这些）
let labCatalog = [];         // [{code, name_cn, module, is_core, standard_unit, display_note}]
let unitMap = {};            // { code: [{unit_symbol, is_standard, multiplier}] }
let projectCustomLabs = [];  // [{id, name, unit}] — per-project custom lab catalog
let sessionEpoch=0, projectEpoch=0;
let projectAccess=null;
let projectMembersController=null;
// can_record_study_exit：负责人和录入协作人登记拒绝/撤回同意或停止随访，不受账户只读影响（与撤销链接相同，数据库同样放行）。
function canProject(capability){if(capability==='can_record_study_exit')return canRevokeTokens();return !!selectedProject && projectAccess?.[capability]===true;}
function canRevokeTokens(){return !!selectedProject&&['owner','editor'].includes(projectAccess?.role);}
function canManageProject(){return !!selectedProject&&projectAccess?.can_manage_project===true;}
function requireProjectCapability(capability){
  if(canProject(capability))return true;
  const reason=projectAccess?.write_block_reason;
  toast(!selectedProject?'请先选择项目':!projectAccess?'项目权限尚未加载，请重试':reason&&['can_write','can_manage_tokens'].includes(capability)?registryErrorMessage(reason):'当前项目角色没有此操作权限，请联系项目负责人');return false;
}
function applyProjectAccess(){
  if(el.auditList&&(!canProject('can_read')||(!canManageProject()&&el.auditList.dataset.ownerView==='1')))invalidateAudit('');
  qc13?.refresh();
  researchGuide?.refresh();
  const groups={can_write:['btnCreatePatient','btnAddVariant','btnAddLab','btnAddMed','btnAddEvent','btnAddBiopsy','btnAddImaging','importFile','btnConfirmImport','btnOpenVisitEntry'],can_manage_project:['btnSaveSettings','btnNewField','btnLoadFieldPreset','btnLoadAdpkdPreset'],can_export:['btnExportBaseline','btnExportVisits','btnExportLabs','btnExportMeds','btnExportVariants','btnExportEvents','btnExportBiopsies','btnExportImaging','btnExportFields','btnPaperPack','btnCreateSnapshot','btnRefreshSnapshots']};
  // data-blocked：按钮因本身状态不可用（如导入预览仍有错误），权限刷新时不重新启用。
  for(const [capability,keys]of Object.entries(groups))for(const key of keys){const node=el[key];if(node){node.dataset.projectCapability=capability;node.disabled=busyButtons.has(node)||!canProject(capability)||node.dataset.blocked==='1';}}
  qsa('[data-project-capability]').forEach(node=>{node.disabled=busyButtons.has(node)||!canProject(node.dataset.projectCapability)||node.dataset.blocked==='1';});
  const label=qs('#projectAccessStatus');if(label)label.textContent=!selectedProject?'请先选择项目':!projectAccess?'正在核对项目权限…':`我的项目角色：${({owner:'项目负责人',editor:'录入协作人',analyst:'分析协作人',viewer:'只读协作人'})[projectAccess.role]||'无权限'} · ${projectAccess.can_write?'可录入':'不可录入'} · ${projectAccess.can_export?'可导出':'不可导出'}${projectAccess.write_block_reason&&projectAccess.write_block_reason!=='role_read_only'?' · '+registryErrorMessage(projectAccess.write_block_reason):''}`;
  if(el.projectSettingsDetails)el.projectSettingsDetails.hidden=!canManageProject();
  // 自定义入组字段：所有成员可查看字段清单，只有项目负责人看到新增、修改与载入草案。
  if(el.projectFieldsDetails)el.projectFieldsDetails.hidden=!projectAccess;
  const fieldActions=qs('#projectFieldsActions');if(fieldActions)fieldActions.hidden=!canManageProject();
  // 只读 / 分析角色（及账户只读）不显示批量导入入口；导入记录仍可查看。
  const canImport=canProject('can_write');const controls=qs('#importControls');if(controls)controls.hidden=!canImport;
  const note=qs('#importReadonlyNote');if(note)note.hidden=canImport||!projectAccess;
}
async function loadProjectAccess(op=captureContext()){
  const {data,error}=await sb.rpc('get_project_access',{p_project_id:op.project.id});if(error)throw error;assertContext(op);
  if(!data?.can_read)throw new Error('project_access_denied');projectAccess=data;applyProjectAccess();return data;
}
function captureIdentity(){return {epoch:sessionEpoch,id:user?.id};}
function sameIdentity(c){return c.epoch===sessionEpoch&&c.id===user?.id;}
const busyButtons=new Set();
const frozenRequests=new Map();
function captureContext(){
  if(!user || !selectedProject)throw new Error("请先登录并选择项目");
  return {userId:user.id, sessionEpoch, projectEpoch, project:{...selectedProject}};
}
function assertContext(c){
  if(!c||c.userId!==user?.id||c.sessionEpoch!==sessionEpoch||c.projectEpoch!==projectEpoch||c.project.id!==selectedProject?.id)throw new Error("账号或项目已改变，本次操作已停止，请重新打开当前任务");
}
function currentContext(c){try{assertContext(c);return true;}catch{return false;}}
function resetBaseline(){
  ['patCode','patBirthYear','patBaselineDate','patBaselineScr','patBaselineUpcr','biopsyDate','lnBiopsyDate','lnAI','lnCI','c3gBiopsyDate','c3gCrescentPct','rctRandomId','rctDate'].forEach(k=>{if(el[k])el[k].value='';});
  ['patSex','mestM','mestE','mestS','mestT','mestC','lnClass','lnPodocytopathy','c3gIfC3Dominant','c3gEmPattern','c3gParaprotein','rctArm'].forEach(k=>{if(el[k])el[k].value='';});
  if(el.patBaselineUpcrUnit)el.patBaselineUpcrUnit.value='mg/g';
  if(el.patBaselineScrUnit)el.patBaselineScrUnit.value='umol';
  renderBaselineConversion();renderBaselineScrHint();
}
function renderBaselineConversion(){
  const hint=qs('#baselineUnitHint');if(!hint)return;
  try{const n=normalizeUpcr(el.patBaselineUpcr?.value,el.patBaselineUpcrUnit?.value||'mg/g');hint.textContent=n==null?'按所选单位输入，保存前显示换算结果。':`将保存：${n} mg/g；原始输入与单位同时留存。`;}catch(e){hint.textContent=e.message;}
}
function renderBaselineScrHint(){
  const hint=qs('#baselineScrHint');if(!hint)return;
  const raw=el.patBaselineScr?.value?.trim(),unit=el.patBaselineScrUnit?.value||'umol';
  if(!raw){hint.textContent='按化验单单位填写；系统统一按 μmol/L 保存（10–5000 μmol/L）。';return;}
  try{const umol=creatinineUmol(raw,unit,'基线血肌酐');hint.textContent=unit==='mgdl'?`按 1 mg/dL = ${SCR_MGDL_TO_UMOL} μmol/L 换算，将保存为 ${umol} μmol/L。`:`将保存为 ${umol} μmol/L。`;}catch(e){hint.textContent=e.message;}
}
function auxiliaryDraft(reset=false){
  let dirty=false;
  for(const field of document.querySelectorAll('input[id^="bx"],select[id^="bx"],textarea[id^="bx"],input[id^="img"],select[id^="img"],textarea[id^="img"]')){
    if(field.type==='checkbox'){dirty=dirty||field.checked!==field.defaultChecked;if(reset)field.checked=field.defaultChecked}
    else if(field.tagName==='SELECT'){const index=Math.max(0,Array.from(field.options).findIndex(o=>o.defaultSelected));dirty=dirty||field.selectedIndex!==index;if(reset)field.selectedIndex=index}
    else {dirty=dirty||field.value!==field.defaultValue;if(reset)field.value=field.defaultValue}
  }
  if(reset){refreshBiopsyHint();refreshImagingHint()}
  return dirty;
}
function clearProjectWorkspace(){
  auxiliaryDraft(true);
  qc13?.reset();const priorName=qs("#currentProjectLabel");if(priorName)priorName.textContent="请先选择或创建项目";
  researchGuide?.reset();
  fieldsUi.clear();if(el.btnExportFields)el.btnExportFields.hidden=true;
  resetBaseline();_importParsed=null;projectCustomLabs=[];patients=[];patientsLoaded=false;projectOverview=null;
  Object.assign(boardView,{state:'all',consent:'all',search:'',limit:100});clearBoardSelection();
  ['varPatientCode','labPatientCode','medPatientCode','evtPatientCode','varTestDate','varTestName','varGene','varVariant','varHgvsC','varHgvsP','varZygosity','varClass','varLabName','varNotes','labDate','labValue','labQcReason','labCustomName','labCustomUnit','medName','medClass','medDoseValue','medDoseUnit','medIndication','medNotes','medRoute','medFrequency','medStart','medEnd','evtType','evtDate','evtNotes','evtEvidence','evtDetail','importFile','setInterval','setPublicTitle','setInstitution','setEthicsNo','setContact'].forEach(k=>{if(el[k])el[k].value='';});
  if(el.settingsFeedback)el.settingsFeedback.replaceChildren();
  if(el.patientCodeOptions)el.patientCodeOptions.replaceChildren();
  if(el.boardFilters)el.boardFilters.replaceChildren();
  if(el.projectOverview)el.projectOverview.innerHTML='<p class="muted small">正在读取项目概览…</p>';
  if(el.labTestCode)el.labTestCode.value='';
  if(el.labUnit){el.labUnit.innerHTML='<option value="">-- 先选化验项目 --</option>';el.labUnit.value='';}
  if(el.labStdValue)el.labStdValue.value='';
  if(el.patientSearch)el.patientSearch.value='';
  if(qs('#importUnitsConfirm'))qs('#importUnitsConfirm').checked=false;
  if(qs('#importBaselineUnit'))qs('#importBaselineUnit').value='';
  resetImportUi();closeImportHelp();closeUndoForm();_importBatches=[];
  {const box=qs('#importBatchesList');if(box)box.textContent='';const d=qs('#importBatchesDetails');if(d)d.open=false;const u=qs('#importUndoResult');if(u)u.textContent='';}
  ['importPreview','importProgress','snapshotOut'].forEach(k=>{if(el[k]){el[k].style.display='none';if(k!=='importPreview')el[k].textContent='';}});
  ['issueSummary','snapshotsList','patientsList','variantsPreview','labsPreview','medsPreview','eventsPreview','biopsiesPreview','imagingPreview'].forEach(k=>{if(el[k])el[k].textContent='请等待当前项目加载。';});
  if(el.issueList)el.issueList.textContent='';
  invalidateAudit('');
  boardLoad=null;rowRefreshSeq.clear();
  followupDialogs.closeAll();
  document.querySelectorAll('[data-registry-modal]').forEach(n=>n.remove());
}
function clearSessionWorkspace(){
  qc13?.dispose();qc13=null;
  researchGuide = null; researchFirstProject = false;
  sessionEpoch++;projectEpoch++;renderedForUser=null;projects=[];selectedProject=null;patients=[];patientsLoaded=false;clearBoardSelection();projectOverview=null;_importParsed=null;_importBatches=[];_undoTarget=null;_lastImportReport=null;projectCustomLabs=[];labCatalog=[];unitMap={};projectAccess=null;busyButtons.clear();frozenRequests.clear();isPlatformAdmin=false;
  projectMembersController?.clear();projectMembersController=null;
  boardLoad=null;rowRefreshSeq.clear();
  followupDialogs.closeAll();
  document.getElementById('authGatedContainer')?.replaceChildren();
  document.querySelectorAll('[data-registry-modal]').forEach(n=>n.remove());
  _authGatedBound=false;
  if(el.password)el.password.value='';if(el.confirmPwd)el.confirmPwd.value='';
  clearAccountDisplay();
}
/** 退出登录后清除页面上显示过的账号信息：邮箱、账户权益徽章及可能含研究编号的提示。 */
function clearAccountDisplay(){
  if(el.headerUserEmail){el.headerUserEmail.textContent='';el.headerUserEmail.style.display='none';}
  if(el.trialBadge){el.trialBadge.textContent='';el.trialBadge.className='badge';el.trialBadge.style.display='none';}
  if(el.upgradeBtn){el.upgradeBtn.style.display='none';el.upgradeBtn.setAttribute('href','#');}
  if(el.email)el.email.value='';
  if(el.loginHint)el.loginHint.textContent='';
  document.querySelectorAll('.toast .t').forEach(n=>n.remove());
  hideIdleWarning();
}

// ── 闲置自动退出 ─────────────────────────────────────────────
// 30 分钟没有操作（鼠标、键盘、触摸、滚动）自动退出登录，28 分钟时提示可“继续使用”。
// 多个标签页通过 localStorage 只共享“最近一次操作的时间戳”（不含任何账号或研究数据），任一标签页有操作即视为在用。
const IDLE_LIMIT_MS=30*60_000, IDLE_WARN_MS=28*60_000, IDLE_WRITE_EVERY_MS=10_000, IDLE_STORE_KEY='ks_staff_last_activity';
// ready：首次判断完登录状态后才写入时间戳，避免打开页面时的鼠标移动掩盖“已闲置很久”的旧会话。
// expired：本页因闲置退出（或发现其他标签页因闲置退出），登录页说明原因，直到重新登录。
const idle={last:Date.now(),written:0,signingOut:false,ready:false,expired:false};
const IDLE_MESSAGE='由于 30 分钟没有操作，已自动退出登录。为保护研究数据，请重新登录。';
function storedActivity(){try{const v=Number(localStorage.getItem(IDLE_STORE_KEY));return Number.isFinite(v)&&v>0?v:0;}catch{return 0;}}
// 提示显示期间，只有点击、按键、触摸（或“继续使用”）才算继续使用；单纯移动鼠标或滚动不关闭提示。
// 提示框内的操作交给“继续使用”按钮处理：按下按钮时不先收起提示，以免点击落到下面的页面元素上。
const PASSIVE_ACTIVITY=new Set(['pointermove','mousemove','wheel','scroll']);
function noteActivity(event){
  const warningShown=!!el.idleWarning&&!el.idleWarning.hidden;
  if(event&&warningShown&&(PASSIVE_ACTIVITY.has(event.type)||el.idleWarning.contains(event.target)))return;
  const now=Date.now();
  if(now>idle.last)idle.last=now;
  if(idle.ready&&now-idle.written>=IDLE_WRITE_EVERY_MS){idle.written=now;try{localStorage.setItem(IDLE_STORE_KEY,String(now));}catch{/* 隐私模式时只在本标签页计时 */}}
  if(!el.idleWarning?.hidden)hideIdleWarning();
}
function hideIdleWarning(){if(el.idleWarning&&!el.idleWarning.hidden){el.idleWarning.hidden=true;}}
function showIdleWarning(remainingMs){
  const box=el.idleWarning;if(!box)return;
  const seconds=Math.max(0,Math.ceil(remainingMs/1000));
  const countdown=qs('#idleCountdown');if(countdown)countdown.textContent=`${Math.floor(seconds/60)} 分 ${String(seconds%60).padStart(2,'0')} 秒`;
  if(box.hidden){box.hidden=false;qs('#btnIdleContinue')?.focus();}
}
/** 重新打开页面时：上次操作已超过 30 分钟、且之后没有重新登录，则不沿用保存的登录状态。 */
function sessionIdleExpired(){
  const last=storedActivity();if(!last||Date.now()-last<IDLE_LIMIT_MS)return false;
  const signedIn=Date.parse(user?.last_sign_in_at||'')||0;
  return !(signedIn>last);
}
function checkIdle(){
  if(!user||passwordRecoveryMode||idle.signingOut){hideIdleWarning();return;}
  const shared=storedActivity();if(shared>idle.last)idle.last=shared;
  const idleFor=Date.now()-idle.last;
  if(idleFor>=IDLE_LIMIT_MS){idleSignOut();return;}
  if(idleFor>=IDLE_WARN_MS)showIdleWarning(IDLE_LIMIT_MS-idleFor);else hideIdleWarning();
}
async function idleSignOut(){
  if(idle.signingOut)return;idle.signingOut=true;idle.expired=true;
  // 先清空页面上的研究数据与账号信息，再通知服务器退出；网络缓慢时也不会继续显示数据。
  session=null;user=null;passwordRecoveryMode=false;clearSessionWorkspace();renderAuthState();
  try{await sb.auth.signOut({scope:'local'});}catch{/* 本机登录状态已清除 */}
  idle.signingOut=false;
  if(!user){setLoginHint(IDLE_MESSAGE);toast('已自动退出登录');}
}
function startIdleWatch(){
  el.idleWarning=qs('#idleWarning');
  qs('#btnIdleContinue')?.addEventListener('click',()=>{idle.written=0;noteActivity();hideIdleWarning();});
  for(const type of ['pointerdown','pointermove','mousemove','keydown','touchstart','wheel','scroll'])window.addEventListener(type,noteActivity,{capture:true,passive:true});
  window.addEventListener('storage',e=>{if(e.key===IDLE_STORE_KEY){const v=Number(e.newValue);if(Number.isFinite(v)&&v>idle.last){idle.last=v;hideIdleWarning();}}});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkIdle();});
  setInterval(checkIdle,1000);
}
window.addEventListener('beforeunload',e=>{if(busyButtons.size){e.preventDefault();e.returnValue='';}});

// 录入随访、随访链接、研究状态对话框。上下文与权限检查沿用本文件的 captureContext/assertContext。
const followupDialogs=createFollowupDialogs({
  sb,
  capture:()=>captureContext(),
  isCurrent:op=>currentContext(op),
  assertCurrent:op=>assertContext(op),
  can:capability=>canProject(capability),
  canManageLinks:()=>canRevokeTokens(),
  setBusy:(btn,flag)=>setBusy(btn,flag),
  toast,
  errorMessage:(error,options)=>registryErrorMessage(error,options),
  containsPII,
  getRow:code=>patients.find(p=>p.patient_code===code),
  rowsLoaded:()=>patientsLoaded,
  getProject:()=>selectedProject,
  onSaved:onFollowupSaved,
  clearSelection:()=>{clearBoardSelection();renderBoard();},
  openHistory:code=>openVisitHistory(code),
  // 冲突说明中的修改人：与审计面板相同（负责人看到成员名称，其他人看到成员编号）。
  describeActors:(op,ids)=>describeActors(op,ids),
  // 随访链接固定指向站点根下的 /followup，不随工作台的打开路径（/staff、/staff/…）变化。
  linkOrigin:()=>location.origin,
});

// 自定义入组字段：字段管理（项目负责人）与看板中每位患者的“入组字段”对话框。
const fieldsUi=createProjectFieldsUi({
  sb,
  capture:()=>captureContext(),
  isCurrent:op=>currentContext(op),
  assertCurrent:op=>assertContext(op),
  can:capability=>canProject(capability),
  canManage:()=>canManageProject(),
  setBusy:(btn,flag)=>setBusy(btn,flag),
  toast,
  errorMessage:(error,options)=>registryErrorMessage(error,options),
  containsPII,
  today:()=>researchToday(),
  list:()=>qs('#projectFieldsList'),
  feedback:()=>qs('#projectFieldsFeedback'),
  // 有字段时看板显示“入组字段”，导出区显示“导出入组字段”。
  onFieldsChanged:fields=>{if(el.btnExportFields)el.btnExportFields.hidden=!fields.length;renderBoard();},
});


// PII 检测见 /lib/registry-data.js（containsPII / assertNoPII），与数据库 _contains_pii 规则保持一致。

function setLoginHint(msg){ el.loginHint.textContent = msg || ""; }

function setBusy(btn, busy){
  if (!btn) return;
  if (!btn.dataset.label) btn.dataset.label = btn.textContent;
  if(busy)busyButtons.add(btn);else busyButtons.delete(btn);
  btn.disabled = !!busy || !!(btn.dataset.projectCapability&&!canProject(btn.dataset.projectCapability)) || btn.dataset?.blocked==='1';
  btn.textContent = busy ? "处理中…" : btn.dataset.label;
}

function getInputEmail(){
  return (el.email?.value || "").trim().toLowerCase();
}

// ── User-level status badge (subscription + projects, independent of project selection) ──
async function loadUserSubscriptionBadge(){
  const identity=captureIdentity();if(!user||!el.trialBadge)return;
  if(isPlatformAdmin){el.trialBadge.className='badge ok';el.trialBadge.textContent='平台管理员';el.trialBadge.style.display='inline-flex';if(el.upgradeBtn)el.upgradeBtn.style.display='none';return;}
  try{
    const {data,error}=await sb.rpc('check_project_quota');if(!sameIdentity(identity))return;if(error)throw error;
    const q=Array.isArray(data)?data[0]:data;if(!q)throw new Error('服务器未返回账户权益');
    const status=accountStatusLabel(q);
    accountQuota=q;if(!projects.length&&projectsLoaded)renderEmptyProjects();
    const end=status.end,left=end?daysLeft(end):null;
    el.trialBadge.className=status.writable||status.notStarted?'badge ok':'badge warn';
    el.trialBadge.textContent=`${status.state}${end?' · 到期 '+fmtDate(end):''} · 项目 ${q.used ?? 0}/${q.quota ?? '—'}`;
    el.trialBadge.style.display='inline-flex';
    if(el.upgradeBtn){el.upgradeBtn.href='/checkout';el.upgradeBtn.textContent=(q.plan||'trial')==='trial'?'查看订阅':'续费';el.upgradeBtn.style.display=((!status.writable&&!status.notStarted)||(left!==null&&left<=30))?'inline-flex':'none';}
  }catch(e){if(!sameIdentity(identity))return;el.trialBadge.className='badge warn';el.trialBadge.textContent='账户权益读取失败，请刷新重试';el.trialBadge.style.display='inline-flex';if(el.upgradeBtn)el.upgradeBtn.style.display='none';}
}
function renderTrialBadge(){loadUserSubscriptionBadge();}

function showIganPathBox(){
  const mod = (selectedProject?.module || "").toUpperCase();
  el.iganPathBox.style.display = (mod === "IGAN") ? "block" : "none";
  el.lnPathBox.style.display   = (mod === "LN")   ? "block" : "none";
  if (el.c3gPathBox) el.c3gPathBox.style.display = (mod === "C3G") ? "block" : "none";
  // 多囊肾入组字段草案只在 ADPKD 项目中提供。
  if (el.btnLoadAdpkdPreset) el.btnLoadAdpkdPreset.hidden = mod !== "ADPKD";
  // 肾活检记录中的牛津分型 MEST-C 只用于 IgA 肾病项目。
  if (el.bxMestRow) el.bxMestRow.hidden = mod !== "IGAN";
  refreshBiopsyHint();
}

async function init(){
  startIdleWatch();
  // Show loading indicator during auth check
  const authLoading = document.getElementById("authLoading");
  if (authLoading) authLoading.style.display = "block";

  // Show friendly message for Supabase auth errors forwarded from index.html
  const hashParams = new URLSearchParams(location.hash.slice(1));
  if (hashParams.get("error")) {
    const code = hashParams.get("error_code") || hashParams.get("error");
    const msg = code === "otp_expired"
      ? "重置链接已过期，请重新点击「忘记密码」发送新的链接。"
      : (hashParams.get("error_description") || "认证失败，请重试。").replace(/\+/g, " ");
    setLoginHint(msg);
    history.replaceState(null, "", location.pathname);
  }

  // Register BEFORE getSession so PASSWORD_RECOVERY event is never missed
  let stateHandled = false;
  sb.auth.onAuthStateChange((_event, s2)=>{
    if(user?.id !== s2?.user?.id)clearSessionWorkspace();
    session = s2;
    user = s2?.user || null;
    stateHandled = true;
    if (_event === "PASSWORD_RECOVERY"){
      passwordRecoveryMode = true;
      showNewPasswordMode();
      return;
    }
    // Token refresh just updates the session in memory — no need to reload all data
    if (_event === "TOKEN_REFRESHED") return;
    // 初始化时会先后收到 SIGNED_IN 与 INITIAL_SESSION，切回标签页时也可能再收到 SIGNED_IN；
    // 同一用户的工作台已加载时不重复读取，避免覆盖正在进行的操作。
    if (["INITIAL_SESSION", "SIGNED_IN", "USER_UPDATED"].includes(_event) && user && renderedForUser === user.id) return;
    // Clear selection state on sign out
    // 其他标签页因闲置退出时，本页同样说明原因。
    if (_event === "SIGNED_OUT"){ if (Date.now() - Math.max(idle.last, storedActivity()) >= IDLE_WARN_MS) idle.expired = true; clearSessionWorkspace(); passwordRecoveryMode = false; }
    renderAuthState();
    // After normal login/auth, check if there's a pending password reset
    if (user && !passwordRecoveryMode) checkPendingPasswordReset();
  });

  // getSession triggers PKCE code exchange; the listener above handles the result
  const { data: { session: s } } = await sb.auth.getSession();
  if (!stateHandled){
    // onAuthStateChange hasn't fired yet — render with whatever getSession returned
    session = s;
    user = s?.user || null;
    renderAuthState();
    if (user) checkPendingPasswordReset();
  }

  // Login-related event listeners (always in DOM)
  el.btnSendLink.addEventListener("click", sendMagicLink);
  el.btnRegister.addEventListener("click", registerAccount);
  el.btnResetPwd.addEventListener("click", resetPassword);
  el.btnSetNewPwd?.addEventListener("click", setNewPassword);
  el.btnSignOut.addEventListener("click", async ()=>{
    await sb.auth.signOut();
    toast("已退出登录");
  });
  el.btnHeaderSignOut?.addEventListener("click", async ()=>{
    await sb.auth.signOut();
    toast("已退出登录");
  });

  // Auth-gated event listeners are bound in bindAuthGatedEvents() via injectAuthGatedContent()
}

function renderAuthState(){
  const authLoading = document.getElementById("authLoading");
  if (authLoading) authLoading.style.display = "none";

  if (!user){
    renderedForUser = null;
    idle.ready = true;
    clearAccountDisplay();
    // Anonymous: only show login card, no auth-gated content in DOM at all
    el.loginCard.style.display = "block";
    if (el.appCard) el.appCard.style.display = "none";
    if (el.profileCard) el.profileCard.style.display = "none";
    if (el.adminCard) el.adminCard.style.display = "none";
    if (el.issuePanel) el.issuePanel.style.display = "none";
    el.btnSignOut.style.display = "none";
    if (el.btnHeaderSignOut) el.btnHeaderSignOut.style.display = "none";
    if (el.headerUserEmail) el.headerUserEmail.style.display = "none";
    el.btnSendLink.style.display = "";
    el.btnRegister.style.display = "";
    el.btnResetPwd.style.display = "";
    isPlatformAdmin = false;
    setLoginHint(idle.expired ? IDLE_MESSAGE : "提示：首次使用请先点击「注册账号」创建账号，之后再登录。");
    return;
  }
  // 设置新密码完成前不显示工作台
  if (passwordRecoveryMode){ showNewPasswordMode(); return; }
  // 关闭页面超过 30 分钟后重新打开：不沿用保存的登录状态，需要重新登录。
  if (sessionIdleExpired()){ idleSignOut(); return; }
  if (!idle.ready){ idle.ready = true; idle.last = Date.now(); idle.written = 0; noteActivity(); }
  idle.expired = false;
  renderedForUser = user.id;
  // Logged in: inject auth-gated content from template (only once)
  injectAuthGatedContent();
  el.loginCard.style.display = "none";
  el.appCard.style.display = "block";
  if (el.profileCard) el.profileCard.style.display = "block";
  if (el.accountDetails) el.accountDetails.style.display = "";
  if (el.issuePanel) el.issuePanel.style.display = "block";
  // Admin card stays hidden until checkPlatformAdmin confirms via server RPC
  if (el.adminCard) el.adminCard.style.display = "none";
  el.btnSignOut.style.display = "inline-flex";
  if (el.btnHeaderSignOut) el.btnHeaderSignOut.style.display = "inline-flex";
  if (el.headerUserEmail) {
    el.headerUserEmail.textContent = user.email;
    el.headerUserEmail.style.display = "inline";
  }
  setLoginHint(`已登录：${user.email}`);
  loadLabCatalog();
  loadAll();
  loadProfile();
  loadMyContract();
  loadUserSubscriptionBadge();
  checkPlatformAdmin();
}

async function checkPlatformAdmin(){
  const identity=captureIdentity();
  const { data, error } = await sb.rpc("is_platform_admin");
  if(!sameIdentity(identity))return;
  isPlatformAdmin = !error && data === true;
  if (!isPlatformAdmin) {
    // Ensure admin panel is empty and hidden for non-admins
    if (el.adminCard) { el.adminCard.innerHTML = ""; el.adminCard.style.display = "none"; }
    return;
  }
  // Dynamically inject admin panel HTML only after server confirms admin role
  if (el.adminCard) {
    el.adminCard.className = "card";
    el.adminCard.innerHTML = buildAdminPanelHtml();
    el.adminCard.style.display = "block";
    // Re-bind admin element references after injection
    el.adminContractsBadge = qs("#adminContractsBadge");
    el.adminContracts = qs("#adminContracts");
    el.btnAdminLoadContracts = qs("#btnAdminLoadContracts");
    el.adminOrdersBadge = qs("#adminOrdersBadge");
    el.adminOrders = qs("#adminOrders");
    el.btnAdminLoadOrders = qs("#btnAdminLoadOrders");
    el.adminSearchEmail = qs("#adminSearchEmail");
    el.btnAdminSearch = qs("#btnAdminSearch");
    el.adminResults = qs("#adminResults");
    el.adminInquiriesBadge = qs("#adminInquiriesBadge");
    el.adminInquiries = qs("#adminInquiries");
    el.btnAdminLoadInquiries = qs("#btnAdminLoadInquiries");
    // Bind admin event listeners
    el.btnAdminLoadContracts?.addEventListener("click", adminLoadContracts);
    el.btnAdminLoadOrders?.addEventListener("click", adminLoadOrders);
    el.btnAdminLoadInquiries?.addEventListener("click", adminLoadInquiries);
    el.adminInquiries?.addEventListener("click", onAdminInquiryAction);
    el.btnAdminSearch?.addEventListener("click", adminSearch);
    el.adminSearchEmail?.addEventListener("keydown", e=>{ if(e.key==="Enter") adminSearch(); });
  }
  adminLoadInquiries();
  adminLoadContracts();
  adminLoadOrders();
  // Re-render trial badge now that admin status is confirmed
  renderTrialBadge(selectedProject);
}

function buildAdminPanelHtml(){
  return `
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
      <h2 style="margin:0">平台管理员</h2>
      <span class="badge ok" style="font-size:11px">仅你可见</span>
    </div>
    <div class="muted small">通过邮箱搜索用户及其项目，管理试用期与权益。</div>
    <div class="hr"></div>
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
      <h3 style="margin:0;font-size:15px">官网咨询</h3>
      <span id="adminInquiriesBadge" class="badge warn" style="display:none;font-size:11px"></span>
      <button class="btn small" id="btnAdminLoadInquiries" style="margin-left:auto">刷新</button>
    </div>
    <div class="muted small" style="margin-bottom:8px">来自官网“预约演示 / 合作咨询”表单，最近 200 条，待联系的排在最前。</div>
    <div id="adminInquiries" class="muted small">加载中…</div>
    <div class="hr"></div>
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
      <h3 style="margin:0;font-size:15px">合作申请</h3>
      <span id="adminContractsBadge" class="badge warn" style="display:none;font-size:11px"></span>
      <button class="btn small" id="btnAdminLoadContracts" style="margin-left:auto">刷新</button>
    </div>
    <div id="adminContracts" class="muted small">加载中…</div>
    <div class="hr"></div>
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
      <h3 style="margin:0;font-size:15px">支付订单</h3>
      <span id="adminOrdersBadge" class="badge warn" style="display:none;font-size:11px"></span>
      <button class="btn small" id="btnAdminLoadOrders" style="margin-left:auto">刷新</button>
    </div>
    <div id="adminOrders" class="muted small">加载中…</div>
    <div class="hr"></div>
    <h3 style="margin:0 0 8px 0;font-size:15px">用户 & 项目搜索</h3>
    <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
      <div style="flex:1;min-width:220px">
        <label>用户邮箱（支持模糊搜索）</label>
        <input id="adminSearchEmail" type="text" placeholder="例如：researcher@hospital.com"/>
      </div>
      <button class="btn primary" id="btnAdminSearch" style="margin-top:4px">搜索</button>
    </div>
    <div id="adminResults" style="margin-top:14px"></div>`;
}

async function sendMagicLink(){
  if (!rlLogin.allow()) { toast(rlLogin.message); return; }
  const email = getInputEmail();
  const password = el.password?.value || "";
  if (!email){ toast("请输入邮箱"); return; }
  if (!password){ toast("请输入密码"); return; }
  const btn = el.btnSendLink;
  setBusy(btn, true);
  try{
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    // Clear any pending password reset flag on successful login
    try { localStorage.removeItem("ks_pending_pwd_reset"); } catch(_){}
    toast("登录成功");
  }catch(e){
    console.error(e);
    if (window.ErrorLogger) ErrorLogger.log("staff.login", e);
    toast("登录失败：" + registryErrorMessage(e));
  }finally{
    setBusy(btn, false);
  }
}

function registerAccount(){
  location.assign('/signup');
}

async function resetPassword(){
  if (!rlReset.allow()) { toast(rlReset.message); return; }
  const email = getInputEmail();
  if (!email){ toast("请先输入您的注册邮箱"); return; }
  const btn = el.btnResetPwd;
  setBusy(btn, true);
  try{
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/auth-callback?returnTo=/staff`
    });
    if (error) throw error;
    // Mark pending reset in localStorage so we can detect it after redirect
    try { localStorage.setItem("ks_pending_pwd_reset", email); } catch(_){}
    toast("重置邮件已发送，请查收邮件");
    setLoginHint("已发送密码重置邮件，请点击邮件中的链接完成重置。");
  }catch(e){
    console.error(e);
    toast("发送失败：" + registryErrorMessage(e));
  }finally{
    setBusy(btn, false);
  }
}

// Check localStorage for pending password reset — works after normal login completes
function checkPendingPasswordReset(){
  try {
    const pending = localStorage.getItem("ks_pending_pwd_reset");
    if (!pending) return;
    // Verify the logged-in email matches the one that requested reset
    if (user && user.email && user.email.toLowerCase() === pending.toLowerCase()) {
      passwordRecoveryMode = true;
      showNewPasswordMode();
    } else {
      // Different user logged in, or email doesn't match — clear stale flag
      localStorage.removeItem("ks_pending_pwd_reset");
    }
  } catch(_){}
}

function showNewPasswordMode(){
  // Ensure login card is visible and app content is hidden during password reset
  el.loginCard.style.display = "block";
  if (el.appCard) el.appCard.style.display = "none";
  if (el.profileCard) el.profileCard.style.display = "none";
  if (el.adminCard) el.adminCard.style.display = "none";
  if (el.issuePanel) el.issuePanel.style.display = "none";
  if (el.accountDetails) el.accountDetails.style.display = "none";

  el.emailLabel.style.display = "none";
  el.email.style.display = "none";
  el.password.placeholder = "输入新密码（至少8位）";
  el.password.value = "";
  el.confirmPwdLabel.style.display = "";
  el.confirmPwd.style.display = "";
  el.confirmPwd.value = "";
  el.btnSendLink.style.display = "none";
  el.btnRegister.style.display = "none";
  el.btnResetPwd.style.display = "none";
  if (el.btnSetNewPwd) el.btnSetNewPwd.style.display = "inline-flex";
  // Hide header sign-out during password reset to prevent skipping
  if (el.btnHeaderSignOut) el.btnHeaderSignOut.style.display = "none";
  setLoginHint("请输入新密码并确认，然后点击「确认修改密码」。");
}

async function setNewPassword(){
  const newPwd = el.password?.value || "";
  const confirmPwd = el.confirmPwd?.value || "";
  const pwCheck = validatePassword(newPwd);
  if (!pwCheck.valid){ toast(pwCheck.message); return; }
  if (newPwd !== confirmPwd){ toast("两次输入的密码不一致，请重新输入"); el.confirmPwd.value = ""; el.confirmPwd.focus(); return; }
  const btn = el.btnSetNewPwd;
  setBusy(btn, true);
  try{
    const { error } = await sb.auth.updateUser({ password: newPwd });
    if (error) throw error;
    toast("密码修改成功，已自动登录");
    passwordRecoveryMode = false;
    try { localStorage.removeItem("ks_pending_pwd_reset"); } catch(_){}
    // Restore normal login UI
    el.emailLabel.style.display = "";
    el.email.style.display = "";
    el.password.placeholder = "请输入密码";
    el.password.value = "";
    el.confirmPwdLabel.style.display = "none";
    el.confirmPwd.style.display = "none";
    el.confirmPwd.value = "";
    el.btnSendLink.style.display = "";
    el.btnRegister.style.display = "";
    el.btnResetPwd.style.display = "";
    if (el.btnSetNewPwd) el.btnSetNewPwd.style.display = "none";
    renderAuthState();
  }catch(e){
    console.error(e);
    toast("修改失败：" + registryErrorMessage(e));
  }finally{
    setBusy(btn, false);
  }
}

async function loadLabCatalog(){
  const identity=captureIdentity();
  const { data, error } = await sb.from("lab_test_catalog")
    .select("code,name_cn,name_en,module,is_core,standard_unit,display_note")
    .order("module").order("name_cn");
  if(!sameIdentity(identity))return;
  if (error || !data) return;
  labCatalog = data;

  // Build unit map: { code: [{unit_symbol, is_standard, multiplier}] }
  const { data: mapRows } = await sb.from("lab_test_unit_map")
    .select("lab_test_code,unit_symbol,is_standard,multiplier");
  if(!sameIdentity(identity))return;
  unitMap = {};
  (mapRows || []).forEach(r => {
    if (!unitMap[r.lab_test_code]) unitMap[r.lab_test_code] = [];
    unitMap[r.lab_test_code].push(r);
  });

  rebuildLabDropdown();
}

function rebuildLabDropdown(){
  if (!el.labTestCode) return;
  const grouped = {};
  labCatalog.forEach(c => {
    if (!grouped[c.module]) grouped[c.module] = [];
    grouped[c.module].push(c);
  });
  el.labTestCode.innerHTML = '<option value="">-- 选择化验项目 --</option>';
  Object.entries(grouped).forEach(([mod, items]) => {
    const grp = document.createElement("optgroup");
    grp.label = mod;
    items.forEach(c => {
      const opt = document.createElement("option");
      opt.value = c.code;
      opt.textContent = `${c.name_cn}（${c.code}）`;
      grp.appendChild(opt);
    });
    el.labTestCode.appendChild(grp);
  });
  // Project-level custom labs
  if (projectCustomLabs.length) {
    const grp = document.createElement("optgroup");
    grp.label = "本项目自定义";
    projectCustomLabs.forEach(cl => {
      const opt = document.createElement("option");
      opt.value = "PROJ:" + cl.id;
      opt.textContent = `${cl.name}（${cl.unit || "无单位"}）`;
      grp.appendChild(opt);
    });
    el.labTestCode.appendChild(grp);
  }
  // Free custom entry option — always last
  const customOpt = document.createElement("option");
  customOpt.value = "CUSTOM";
  customOpt.textContent = "＋ 新增自定义化验（保存到本项目目录）";
  el.labTestCode.appendChild(customOpt);
}

async function loadProjectCustomLabs(){
  projectCustomLabs = [];
  if (!selectedProject) {
    rebuildLabDropdown();
    renderProjectCustomLabsPanel();
    return;
  }
  const requestContext=captureContext();
  const { data, error } = await sb.from("project_custom_labs")
    .select("id,name,unit,sort_order")
    .eq("project_id", selectedProject.id)
    .order("sort_order").order("name");
  if(!currentContext(requestContext))return;
  if(error){projectCustomLabs=[];if(el.labHint)el.labHint.textContent="项目化验目录读取失败，请重试。";return;}
  projectCustomLabs = data || [];
  rebuildLabDropdown();
  renderProjectCustomLabsPanel();
}

function renderProjectCustomLabsPanel(){
  if (!el.projCustomLabsPanel) return;
  if (!selectedProject || projectCustomLabs.length === 0){
    el.projCustomLabsPanel.style.display = "none";
    return;
  }
  el.projCustomLabsPanel.style.display = "";
  if (!el.projCustomLabsList) return;
  el.projCustomLabsList.innerHTML = projectCustomLabs.map(cl => `
    <div style="display:flex;align-items:center;gap:6px;padding:3px 0;border-bottom:1px solid rgba(0,0,0,.06)">
      <span style="flex:1">${escapeHtml(cl.name)}${cl.unit ? " <span style='color:var(--muted)'>" + escapeHtml(cl.unit) + "</span>" : ""}</span>
      <button class="btn small" style="font-size:11px;padding:2px 7px;background:#fee2e2;color:#b91c1c;border:none"
        data-project-capability="can_write" data-delete-custom-lab="${escapeHtml(cl.id)}">删除</button>
    </div>`).join("");
  applyProjectAccess();
}

async function deleteProjectCustomLab(id){
  if(!requireProjectCapability('can_write'))return;
  if (!confirm("确认从本项目目录中删除此自定义化验？已录入的历史记录不受影响。")) return;
  const { error } = await sb.from("project_custom_labs").delete().eq("id", id);
  if (error){ toast("删除失败：" + registryErrorMessage(error)); return; }
  toast("已删除");
  await loadProjectCustomLabs();
}

function updateLabUnits(){
  const code = el.labTestCode?.value;
  if (!el.labUnit) return;

  const isCustom = code === "CUSTOM";
  const isProjCustom = code?.startsWith("PROJ:");

  // Toggle custom inputs
  const showCustomInputs = isCustom;
  if (el.labCustomName) el.labCustomName.style.display = showCustomInputs ? "" : "none";
  if (el.labCustomUnit) el.labCustomUnit.style.display = showCustomInputs ? "" : "none";
  if (el.labUnit) el.labUnit.style.display = (showCustomInputs || isProjCustom) ? "none" : "";
  if (el.labStdValue) el.labStdValue.closest(".col").style.display = (showCustomInputs || isProjCustom) ? "none" : "";

  if (!code){
    el.labUnit.innerHTML = '<option value="">-- 先选化验项目 --</option>';
    if (el.labStdValue) el.labStdValue.value = "";
    if (el.labHint) el.labHint.textContent = "";
    return;
  }
  if (isCustom){
    if (el.labHint) el.labHint.textContent = "新自定义化验：录入后自动保存到本项目目录，同项目后续患者可直接选用。";
    return;
  }
  if (isProjCustom){
    const clId = code.slice(5);
    const cl = projectCustomLabs.find(c => c.id === clId);
    if (el.labHint) el.labHint.textContent = cl ? `项目自定义化验：${cl.name}，单位：${cl.unit || "无"}` : "";
    if (el.labName) el.labName.value = cl?.name || "";
    return;
  }
  const units = unitMap[code] || [];
  setLabQualitative(!units.length);
  // 单位来自数据库目录：用 DOM 属性与 textContent 生成选项，不拼接 HTML。
  el.labUnit.replaceChildren(...units.map(u => {
    const option = document.createElement("option");
    option.value = String(u.unit_symbol ?? "");
    option.textContent = `${u.unit_symbol ?? ""}${u.is_standard ? "（标准单位）" : ""}`;
    option.selected = !!u.is_standard;
    return option;
  }));

  // Show catalog display note as hint
  const cat = labCatalog.find(c => c.code === code);
  if (el.labHint && cat?.display_note) el.labHint.textContent = cat.display_note;
  if (el.labName) el.labName.value = code;
  updateLabStdValue();
}

/** 字典中没有任何单位的项目（如乙肝表面抗原、ANA）只记定性结果：显示“结果”文本框，隐藏数值、单位和标准值。 */
function setLabQualitative(on){
  const col=qs("#labResultCol");if(col)col.hidden=!on;
  const valueCol=el.labValue?.closest(".col");if(valueCol)valueCol.style.display=on?"none":"";
  if(el.labUnit)el.labUnit.style.display=on?"none":"";
  if(el.labStdValue)el.labStdValue.closest(".col").style.display=on?"none":"";
  if(!on&&qs("#labResultText"))qs("#labResultText").value="";
}
const labIsQualitative=code=>!!code&&code!=="CUSTOM"&&!code.startsWith("PROJ:")&&!(unitMap[code]||[]).length&&labCatalog.some(c=>c.code===code);

function updateLabStdValue(){
  const code = el.labTestCode?.value;
  const rawVal = parseFloat(el.labValue?.value);
  const unit = el.labUnit?.value;
  if (!el.labStdValue) return;
  if (!code || isNaN(rawVal) || !unit){
    el.labStdValue.value = "";
    return;
  }
  const unitRow = (unitMap[code] || []).find(u => u.unit_symbol === unit);
  if (!unitRow){ el.labStdValue.value = "单位不支持"; return; }
  const cat = labCatalog.find(c => c.code === code);
  const std = (rawVal * unitRow.multiplier).toFixed(4);
  el.labStdValue.value = `${std} ${cat?.standard_unit || ""}`;
}

async function loadAll(){
  const identity=captureIdentity();await loadProjects();if(!sameIdentity(identity))return;
  // auto select first project
  if (!selectedProject && projects.length){
    selectProject(projects[0].id);
  } else if (selectedProject){
    const op=captureContext();try{await loadProjectAccess(op);projectMembersController?.setContext({projectId:op.project.id,projectName:op.project.name,userId:op.userId,access:projectAccess});await refreshFollowup(op);}catch(e){if(currentContext(op)){projectAccess=null;clearProjectWorkspace();applyProjectAccess();toast(registryErrorMessage(e));}}
  }
}

async function loadProjects(){
  const identity=captureIdentity();
  const { data, error } = await sb.from("projects").select("*").order("created_at", {ascending:false});
  if(!sameIdentity(identity))return;
  if (error){ toast("读取项目失败：" + registryErrorMessage(error)); return; }
  projects = data || [];projectsLoaded=true;
  if (!projects.length && !researchFirstProject) {
    const panel = document.getElementById('selfResearch');
    if (panel) panel.open = true;
  }
  researchFirstProject = !projects.length;
  if(selectedProject){const current=projects.find(p=>p.id===selectedProject.id);if(!current){projectEpoch++;projectAccess=null;selectedProject=null;projectMembersController?.clear();clearProjectWorkspace();applyProjectAccess();}else selectedProject=current;}
  renderProjects();
}

/** 空项目页：推荐模拟工作台；载入后仍有名额时才提供“在本账号载入演示项目”。账户权益读到后单独重画这一块（不触发项目信息与徽章重读）。 */
function renderEmptyProjects(){
  if(demoSeeding&&el.projectsList.querySelector('#btnSeedDemo'))return; // 正在载入演示项目：不换掉忙碌中的按钮，避免重复创建
  el.projectsList.innerHTML = "";
  // Empty state — invite user to create a project or load a practice project
  const hint = document.createElement("div");
  hint.style.cssText = "margin-top:10px;padding:14px;border:1.5px dashed rgba(37,99,235,.3);border-radius:14px;background:rgba(37,99,235,.04);";
  const remaining=!accountQuota?NaN:accountQuota.remaining!=null?Number(accountQuota.remaining):Number(accountQuota.quota)-Number(accountQuota.used);
  // 演示项目会占用一个正式名额。试用账号只有 1 个名额：在账号内载入演示后就不能再建正式项目，所以只在载入后仍有名额时提供。
  const demoInAccount=Number.isFinite(remaining)&&remaining>=2;
  hint.innerHTML = `
    <div style="font-weight:700;font-size:14px;margin-bottom:6px;">还没有项目</div>
    <div class="muted small" style="margin-bottom:10px;">
      如已有项目，请核对登录账号和项目成员权限，无需重新导入。想先熟悉流程：打开模拟工作台，用虚构数据练习录入、核对和导出：不需要登录，不占项目名额，练习数据只留在那个页面，不写入本账号。
    </div>
    <div class="btnbar" style="margin:0">
      <a class="btn small primary" href="/registry-workshop.html" target="_blank" rel="noopener noreferrer">打开模拟工作台（不占名额）</a>
      ${demoInAccount?`<button class="btn small" id="btnSeedDemo">在本账号载入 IgAN 演示项目（占用 1 个名额，剩余 ${remaining}）</button>`:''}
    </div>
    ${demoInAccount||!accountQuota?'':`<div class="muted small" style="margin-top:8px;">本账号项目名额剩余 ${Number.isFinite(remaining)?remaining:'—'} 个，留给正式项目；演示请用模拟工作台。</div>`}`;
  el.projectsList.appendChild(hint);
  hint.querySelector("#btnSeedDemo")?.addEventListener("click", seedDemoData);
}

function renderProjects(){
  el.projectsList.innerHTML = "";

  if (projects.length === 0){
    renderEmptyProjects();
    if (el.newProjectDetails) el.newProjectDetails.open = true;
  } else {
    projects.forEach(p=>{
      const b = document.createElement("button");
      b.className = "pill" + (selectedProject?.id === p.id ? " active" : "");
      b.textContent = `${p.center_code} · ${p.name}`;
      b.addEventListener("click", ()=>selectProject(p.id));
      el.projectsList.appendChild(b);
    });
  }

  renderProjectMeta();
}

function renderProjectMeta(){
  if (!selectedProject){
    el.projectMeta.innerHTML = "<div class='muted small'>尚未选择项目</div>";
    renderTrialBadge(null);
    showIganPathBox();
    renderOverview();
    renderBoard();
    return;
  }
  const p = selectedProject;
  const shown = v => v ? escapeHtml(v) : '<span class="muted">未设置</span>';
  el.projectMeta.innerHTML = `
    <div>项目</div><div><b>${escapeHtml(p.name)}</b></div>
    <div>中心代码</div><div><code>${escapeHtml(p.center_code)}</code></div>
    <div>病种模块</div><div><code>${escapeHtml(p.module)}</code></div>
    <div>随访间隔</div><div>${p.followup_interval_days ? escapeHtml(p.followup_interval_days) + ' 天' : '<span class="muted">按数据库默认值</span>'}</div>
    <div>对患者显示的研究名称</div><div>${shown(p.public_title)}</div>
    <div>机构名称</div><div>${shown(p.institution_name)}</div>
    <div>伦理批件号</div><div>${shown(p.ethics_approval_no)}</div>
    <div>研究团队联系方式</div><div>${shown(p.contact_display)}</div>
    <div>账户权益</div><div>请查看页面顶部的实时账户状态。</div>
  `;
  renderTrialBadge(p);
  showIganPathBox();
  renderProjectSettings();
}

function renderProjectSettings(){
  if(!el.setInterval)return;
  const p=selectedProject;
  el.setInterval.value=p?.followup_interval_days??'';
  el.setPublicTitle.value=p?.public_title??'';
  el.setInstitution.value=p?.institution_name??'';
  el.setEthicsNo.value=p?.ethics_approval_no??'';
  el.setContact.value=p?.contact_display??'';
  if(el.settingsFeedback)el.settingsFeedback.replaceChildren();
}

function showSettingsFeedback(text,tone='error'){
  const fb=el.settingsFeedback;if(!fb)return;
  fb.dataset.tone=tone;fb.setAttribute('role',tone==='error'?'alert':'status');fb.textContent=text;
}

async function saveProjectSettings(){
  if(!requireProjectCapability('can_manage_project'))return;
  const op=captureContext();
  const interval=Number(String(el.setInterval.value).trim());
  if(!Number.isInteger(interval)||interval<7||interval>730){showSettingsFeedback('随访间隔须为 7–730 天的整数。');el.setInterval.focus();return;}
  const values={followup_interval_days:interval,public_title:el.setPublicTitle.value.trim()||null,institution_name:el.setInstitution.value.trim()||null,ethics_approval_no:el.setEthicsNo.value.trim()||null,contact_display:el.setContact.value.trim()||null};
  const limits={public_title:['对患者显示的研究名称',120],institution_name:['机构名称',120],ethics_approval_no:['伦理批件号',80],contact_display:['研究团队联系方式',120]};
  for(const [key,[label,max]]of Object.entries(limits))if(values[key]&&values[key].length>max){showSettingsFeedback(`${label}最多 ${max} 字。`);return;}
  const changes={};
  for(const [key,value]of Object.entries(values)){const old=op.project[key]??null;if(value!==(key==='followup_interval_days'&&old!=null?Number(old):old))changes[key]=value;}
  if(!Object.keys(changes).length){showSettingsFeedback('没有修改。','info');return;}
  if('followup_interval_days'in changes&&!confirm(`将随访间隔改为 ${interval} 天？所有患者的“下次应随访日期”和逾期状态会按新间隔重新计算。`))return;
  setBusy(el.btnSaveSettings,true);
  try{
    const {data,error}=await sb.rpc('set_project_settings',{p_project_id:op.project.id,p_settings:changes});
    if(error)throw error;assertContext(op);
    const saved={};for(const key of Object.keys(values))if(data&&key in data)saved[key]=data[key];
    selectedProject={...selectedProject,...saved};projects=projects.map(p=>p.id===selectedProject.id?selectedProject:p);
    renderProjectMeta();showSettingsFeedback('项目设置已保存。','ok');toast('项目设置已保存');
    await refreshFollowup(op);
  }catch(e){if(currentContext(op))showSettingsFeedback('未保存：'+registryErrorMessage(e));}
  finally{setBusy(el.btnSaveSettings,false);}
}

// 数据库尚未升级到 0044 时字段表不存在：只在字段区说明读取失败，其余功能不受影响。
async function loadProjectFields(op=captureContext()){
  try{await fieldsUi.load(op);}
  catch(e){if(currentContext(op)){const box=qs('#projectFieldsList');if(box)box.textContent='入组字段读取失败：'+registryErrorMessage(e);}}
}

async function selectProject(projectId){
  if(projectId===selectedProject?.id&&projectAccess?.can_read)return;
  if(busyButtons.size)return toast("正在保存或导出，请完成后再切换项目。");
  if(selectedProject && (_importParsed || auxiliaryDraft() || ['patCode','varPatientCode','labPatientCode','medPatientCode','evtPatientCode'].some(k=>el[k]?.value)) && !confirm("切换项目将清空未保存录入及导入预览，是否继续？"))return;
  projectEpoch++;projectAccess=null;projectMembersController?.clear();clearProjectWorkspace();selectedProject=projects.find(p=>p.id===projectId)||null;
  renderProjects();if(!selectedProject)return;
  const c=captureContext();applyProjectAccess();
  try{await loadProjectAccess(c);}catch(e){if(currentContext(c)){projectAccess=null;applyProjectAccess();qs('#projectAccessStatus').textContent='项目权限读取失败：'+registryErrorMessage(e);}return;}
  projectMembersController?.setContext({projectId:c.project.id,projectName:c.project.name,userId:c.userId,access:projectAccess});
  await Promise.all([refreshFollowup(c),loadProjectCustomLabs(),loadExtras(),loadSnapshots(),loadIssueSummary(),loadProjectFields(c)]);
  if(currentContext(c)){const label=qs('#currentProjectLabel');if(label)label.textContent=`当前项目：${c.project.name} · ${c.project.center_code}`;}
}

async function createProject(){
  const identity=captureIdentity();
  const name = el.projName.value.trim();
  const center_code = el.projCenter.value.trim();
  const module = el.projModule.value;
  const description = el.projDesc.value.trim() || null;
  const interval = Number(String(el.projInterval?.value ?? '90').trim());

  if (!name) return toast("请输入项目名称");
  if (!center_code) return toast("请输入中心代码");
  if (!Number.isInteger(interval) || interval < 7 || interval > 730) return toast("随访间隔须为 7–730 天的整数");

  const btn = el.btnCreateProject;
  btn.dataset.label = "创建项目";
  setBusy(btn, true);
  try{
    const { error } = await sb.rpc("create_project", {p_name:name,p_center_code:center_code,p_module:module,p_description:description,p_followup_interval_days:interval});
    if (error) throw error;
    if(!sameIdentity(identity))return;
    toast("项目已创建");
    el.projName.value = "";
    el.projDesc.value = "";
    el.projCenter.value = "";
    if (el.projInterval) el.projInterval.value = el.projInterval.defaultValue || "90";
    el.projModule.selectedIndex = 0;
    await loadProjects();
    if(!sameIdentity(identity))return;
    // select newest
    if (projects.length) {setBusy(btn,false);await selectProject(projects[0].id);}
  }catch(e){
    console.error(e);
    toast("创建失败：" + registryErrorMessage(e));
  }finally{
    setBusy(btn,false);
  }
}

// ─── Demo data seeder ─────────────────────────────────────────────────────────
async function seedDemoData(){
  const btn = document.getElementById("btnSeedDemo");
  if(!confirm("将在当前账号下创建一个只含模拟数据的独立演示项目（8 位模拟患者、31 次随访），并占用 1 个项目名额。只想练习可改用模拟工作台，不占名额。继续？"))return;
  const identity=captureIdentity();
  if(demoSeeding)return;
  demoSeeding=true;
  let createdDemo=null;
  const demoFeedback=qs('#demoSeedFeedback');if(demoFeedback){demoFeedback.textContent='';demoFeedback.style.display='none';}
  setBusy(btn,true);

  try{
    // 1. 与“创建项目”同一入口（create_project）：名额、试用起算与账户权益由数据库统一核对，不直接写 projects 表。
    const demoName="IgAN 多中心演示项目（DEMO）";
    const { data: pid, error: pe } = await sb.rpc("create_project", {
      p_name: demoName, p_center_code: "DEMO01", p_module: "IGAN",
      p_description: "演示数据集，含8位完全模拟患者与随访记录，仅用于练习录入、核对和导出，不用于研究结论。",
      p_followup_interval_days: 90
    });
    if (pe) throw pe;
    if (!pid) throw new Error("服务器未返回演示项目编号");
    createdDemo={id:pid,name:demoName};
    if(!sameIdentity(identity))return;

    // 2. Patient baselines (realistic IgAN cohort, mix of stable/progressive)
    const patients = [
      { patient_code:"P001", sex:"M", birth_year:1978, baseline_date:"2023-01-15", baseline_scr:105, baseline_upcr:2.1,
        biopsy_date:"2022-12-10", oxford_m:1, oxford_e:0, oxford_s:1, oxford_t:0, oxford_c:0 },
      { patient_code:"P002", sex:"F", birth_year:1985, baseline_date:"2023-01-20", baseline_scr:82,  baseline_upcr:1.2,
        biopsy_date:"2023-01-05", oxford_m:0, oxford_e:0, oxford_s:0, oxford_t:0, oxford_c:0 },
      { patient_code:"P003", sex:"M", birth_year:1972, baseline_date:"2023-02-01", baseline_scr:145, baseline_upcr:3.5,
        biopsy_date:"2023-01-18", oxford_m:1, oxford_e:1, oxford_s:1, oxford_t:1, oxford_c:0 },
      { patient_code:"P004", sex:"F", birth_year:1990, baseline_date:"2023-02-08", baseline_scr:95,  baseline_upcr:2.8,
        biopsy_date:"2023-01-25", oxford_m:1, oxford_e:0, oxford_s:1, oxford_t:0, oxford_c:0 },
      { patient_code:"P005", sex:"M", birth_year:1968, baseline_date:"2023-02-15", baseline_scr:178, baseline_upcr:5.2,
        biopsy_date:"2023-02-01", oxford_m:1, oxford_e:1, oxford_s:1, oxford_t:2, oxford_c:1 },
      { patient_code:"P006", sex:"F", birth_year:1982, baseline_date:"2023-03-01", baseline_scr:88,  baseline_upcr:1.8,
        biopsy_date:"2023-02-15", oxford_m:0, oxford_e:0, oxford_s:1, oxford_t:0, oxford_c:0 },
      { patient_code:"P007", sex:"M", birth_year:1975, baseline_date:"2023-03-10", baseline_scr:132, baseline_upcr:2.5,
        biopsy_date:"2023-02-28", oxford_m:1, oxford_e:0, oxford_s:0, oxford_t:1, oxford_c:0 },
      { patient_code:"P008", sex:"F", birth_year:1993, baseline_date:"2023-03-15", baseline_scr:75,  baseline_upcr:1.5,
        biopsy_date:"2023-03-01", oxford_m:1, oxford_e:1, oxford_s:0, oxford_t:0, oxford_c:0 },
    ].map(p => ({ ...p, project_id: pid, baseline_upcr:p.baseline_upcr*1000, baseline_upcr_unit:"mg/g",baseline_upcr_raw:p.baseline_upcr,baseline_upcr_original_unit:"g/g" }));

    const { error: bpe } = await sb.from("patients_baseline").insert(patients);
    if (bpe) throw bpe;
    if(!sameIdentity(identity))return;

    // 3. Fully synthetic visits satisfy all core field requirements. P007 lacks the last planned time point for follow-up review practice; this does not guarantee a QC issue.
    const visits = [
      // P001 – stable, responds to treatment
      { patient_code:"P001", visit_date:"2023-01-15", sbp:138, dbp:88, scr_umol_l:105, upcr:2.1 },
      { patient_code:"P001", visit_date:"2023-04-15", sbp:135, dbp:85, scr_umol_l:103, upcr:1.8 },
      { patient_code:"P001", visit_date:"2023-07-15", sbp:128, dbp:82, scr_umol_l:98,  upcr:0.9 },
      { patient_code:"P001", visit_date:"2024-01-15", sbp:125, dbp:80, scr_umol_l:96,  upcr:0.5 },
      // P002 – mild, full remission
      { patient_code:"P002", visit_date:"2023-01-20", sbp:120, dbp:76, scr_umol_l:82,  upcr:1.2 },
      { patient_code:"P002", visit_date:"2023-04-20", sbp:118, dbp:74, scr_umol_l:80,  upcr:0.8 },
      { patient_code:"P002", visit_date:"2023-07-20", sbp:116, dbp:73, scr_umol_l:78,  upcr:0.5 },
      { patient_code:"P002", visit_date:"2024-01-20", sbp:115, dbp:72, scr_umol_l:79,  upcr:0.4 },
      // P003 – synthetic increasing creatinine pattern
      { patient_code:"P003", visit_date:"2023-02-01", sbp:155, dbp:98, scr_umol_l:145, upcr:3.5 },
      { patient_code:"P003", visit_date:"2023-05-01", sbp:158, dbp:100, scr_umol_l:162, upcr:4.2 },
      { patient_code:"P003", visit_date:"2023-08-01", sbp:162, dbp:102, scr_umol_l:198, upcr:5.8 },
      { patient_code:"P003", visit_date:"2024-02-01", sbp:165, dbp:104, scr_umol_l:234, upcr:7.6 },
      // P004 – partial response
      { patient_code:"P004", visit_date:"2023-02-08", sbp:132, dbp:84, scr_umol_l:95,  upcr:2.8 },
      { patient_code:"P004", visit_date:"2023-05-08", sbp:128, dbp:82, scr_umol_l:92,  upcr:2.0 },
      { patient_code:"P004", visit_date:"2023-08-08", sbp:124, dbp:80, scr_umol_l:90,  upcr:1.5 },
      { patient_code:"P004", visit_date:"2024-02-08", sbp:122, dbp:78, scr_umol_l:88,  upcr:1.2 },
      // P005 – rapid progressive (high risk: M1E1S1T2C1)
      { patient_code:"P005", visit_date:"2023-02-15", sbp:162, dbp:104, scr_umol_l:178, upcr:5.2 },
      { patient_code:"P005", visit_date:"2023-05-15", sbp:165, dbp:106, scr_umol_l:210, upcr:6.8 },
      { patient_code:"P005", visit_date:"2023-08-15", sbp:168, dbp:108, scr_umol_l:265, upcr:9.2 },
      { patient_code:"P005", visit_date:"2024-02-15", sbp:170, dbp:110, scr_umol_l:342, upcr:12.5 },
      // P006 – good response, near complete remission
      { patient_code:"P006", visit_date:"2023-03-01", sbp:125, dbp:80, scr_umol_l:88,  upcr:1.8 },
      { patient_code:"P006", visit_date:"2023-06-01", sbp:120, dbp:78, scr_umol_l:86,  upcr:0.9 },
      { patient_code:"P006", visit_date:"2023-09-01", sbp:118, dbp:76, scr_umol_l:84,  upcr:0.5 },
      { patient_code:"P006", visit_date:"2024-03-01", sbp:116, dbp:74, scr_umol_l:83,  upcr:0.4 },
      // P007 – one planned follow-up time point absent; review against the study schedule
      { patient_code:"P007", visit_date:"2023-03-10", sbp:142, dbp:90, scr_umol_l:132, upcr:2.5 },
      { patient_code:"P007", visit_date:"2023-06-10", sbp:140, dbp:88, scr_umol_l:130, upcr:2.2 },
      { patient_code:"P007", visit_date:"2023-09-10", sbp:138, dbp:86, scr_umol_l:128, upcr:2.0 },
      // P008 – all core measurements supplied
      { patient_code:"P008", visit_date:"2023-03-15", sbp:118, dbp:74, scr_umol_l:75,  upcr:1.5 },
      { patient_code:"P008", visit_date:"2023-06-15", sbp:116, dbp:72, scr_umol_l:76, upcr:1.2 },
      { patient_code:"P008", visit_date:"2023-09-15", sbp:115, dbp:71, scr_umol_l:74,  upcr:0.8 },
      { patient_code:"P008", visit_date:"2024-03-15", sbp:114, dbp:70, scr_umol_l:73,  upcr:0.6 },
    ].map(v => ({ ...v, project_id: pid,upcr:v.upcr*1000 }));

    const { error: ve } = await sb.from("visits_long").insert(visits);
    if (ve) throw ve;
    if(!sameIdentity(identity))return;

    toast("演示项目已创建：8 位模拟患者、31 次随访（仅用于练习，不用于研究结论）");
    await loadProjects();
    if(!sameIdentity(identity))return;
    setBusy(btn,false);await selectProject(pid);

  }catch(e){
    console.error(e);
    if(!sameIdentity(identity))return;
    if(createdDemo){
      await loadProjects();if(!sameIdentity(identity))return;
      const detail=`演示项目“${createdDemo.name}”（ID：${createdDemo.id}）已创建，但加载未完成，可能已有部分模拟数据。请从项目列表打开核对，避免再次点击而新建重复项目。原因：${registryErrorMessage(e)}`;
      toast(detail);
      const hint=qs('#demoSeedFeedback');if(hint){hint.textContent=detail;hint.style.display='block';}
    }else toast("演示项目创建失败，未确认创建成功：" + registryErrorMessage(e));
    if (btn) btn.disabled = false;
  }finally{demoSeeding=false;setBusy(btn,false);}
}
// ──────────────────────────────────────────────────────────────────────────────

// ── 项目概览与随访看板（v_project_overview / v_patient_followup_status，按调用者权限读取） ──
// 看板按 patient_id 键集分页读取（每页 500 行，不逐页计数）；保存随访、修改研究状态、生成或撤销链接后
// 只重新读取该患者一行和项目概览，不再全量重读看板。
const BOARD_PAGE_SIZE=500;
let boardLoad=null;              // 正在进行的全量读取：{touched:Set<研究编号>}
const rowRefreshSeq=new Map();   // 研究编号 → 最近一次单行读取的序号（丢弃较早发出、较晚返回的结果）
async function loadBoard(op=captureContext()){
  const load={touched:new Set()};boardLoad=load;
  try{
    const rows=await readKeysetRows(sb,'v_patient_followup_status',op.project.id,{key:'patient_id',pageSize:BOARD_PAGE_SIZE,assertCurrent:()=>assertContext(op)});
    assertContext(op);if(boardLoad!==load)return;boardLoad=null;
    patients=sortBoardRows(rows).map(r=>({...r,id:r.patient_id}));patientsLoaded=true;
    renderBoard();renderPatientCodeOptions();
    if(el.newPatientDetails&&!patients.length)el.newPatientDetails.open=true;
    // 全量读取期间单独刷新过的患者：全量结果可能早于那次保存，再读一次这些行。
    for(const code of load.touched)refreshPatientRow(op,code);
  }catch(e){
    if(boardLoad===load)boardLoad=null;
    if(!currentContext(op))return;
    patients=[];patientsLoaded=false;
    if(el.boardFilters)el.boardFilters.replaceChildren();
    if(el.patientsList)el.patientsList.textContent='随访看板读取失败：'+registryErrorMessage(e);
  }
}

/** 只重新读取一位患者的看板行（按项目 + 研究编号），替换、加入或移除该行。 */
async function refreshPatientRow(op,code){
  if(!code)return;
  if(boardLoad)boardLoad.touched.add(code);
  const seq=(rowRefreshSeq.get(code)||0)+1;rowRefreshSeq.set(code,seq);
  try{
    const {data,error}=await sb.from('v_patient_followup_status').select('*').eq('project_id',op.project.id).eq('patient_code',code).maybeSingle();
    if(!currentContext(op)||rowRefreshSeq.get(code)!==seq)return;
    if(error)throw error;
    if(!patientsLoaded)return; // 全量读取尚未完成，结果会包含该患者
    const index=patients.findIndex(p=>p.patient_code===code);
    if(data){const row={...data,id:data.patient_id};if(index>=0)patients[index]=row;else patients.push(row);}
    else if(index>=0)patients.splice(index,1);
    patients=sortBoardRows(patients);
    renderBoard();if(index<0||!data)renderPatientCodeOptions();
  }catch(e){if(currentContext(op))toast('该患者的看板状态刷新失败，请稍后刷新页面核对：'+registryErrorMessage(e));}
}

// 概览是全项目汇总：连续保存时只保留一次在途读取，结束后如有新的保存再读一次。
let overviewLoad=null;
async function loadOverview(op=captureContext()){
  qc13?.invalidate();
  if(overviewLoad&&overviewLoad.projectEpoch===op.projectEpoch&&overviewLoad.sessionEpoch===op.sessionEpoch){overviewLoad.again=true;return overviewLoad.promise;}
  const load={projectEpoch:op.projectEpoch,sessionEpoch:op.sessionEpoch,again:false};overviewLoad=load;
  load.promise=(async()=>{
    try{
      do{
        load.again=false;
        const {data,error}=await sb.from('v_project_overview').select('*').eq('project_id',op.project.id).maybeSingle();
        if(!currentContext(op))return;if(error)throw error;
        projectOverview=data||null;renderOverview();researchGuide?.updateMetrics();
      }while(load.again);
    }catch(e){if(currentContext(op)&&el.projectOverview){
        projectOverview = null;
        researchGuide?.updateMetrics();
        el.projectOverview.textContent='项目概览读取失败：'+registryErrorMessage(e);
      }}
    finally{if(overviewLoad===load)overviewLoad=null;}
  })();
  return load.promise;
}

async function refreshFollowup(op=captureContext()){await Promise.all([loadBoard(op),loadOverview(op)]);}

function onFollowupSaved(kind,{patientCode}={}){
  qc13?.invalidate();
  if(!selectedProject)return;
  const op=captureContext(),jobs=[loadOverview(op),patientCode?refreshPatientRow(op,patientCode):loadBoard(op)];
  if(kind==='visit')jobs.push(loadIssueSummary(), loadIssues(issuePage));
  Promise.all(jobs).catch(()=>{});
}

function renderOverview(){
  if(!el.projectOverview)return;
  if(!selectedProject){el.projectOverview.innerHTML='<p class="muted small">请先选择或创建项目。</p>';return;}
  el.projectOverview.innerHTML=projectOverview?renderOverviewHtml(projectOverview):'<p class="muted small">暂无概览数据。</p>';
}

function renderBoard(){
  if(!el.patientsList)return;
  if(!selectedProject){el.patientsList.innerHTML="<p class='muted small'>请先选择或创建项目。</p>";el.boardFilters?.replaceChildren();return;}
  if(!patientsLoaded){el.patientsList.innerHTML="<p class='muted small'>正在读取随访看板…</p>";return;}
  if(el.boardFilters){
    const hadFocus=el.boardFilters.contains(document.activeElement)?document.activeElement.dataset.boardFilter??'select':null;
    el.boardFilters.innerHTML=patients.length?renderFilterBar(patients,boardView):'';
    if(hadFocus)(hadFocus==='select'?qs('[data-consent-select]',el.boardFilters):qs(`[data-board-filter="${hadFocus}"]`,el.boardFilters))?.focus();
  }
  // 勾选只用于批量修改，需要录入权限；看板重读后不在本项目中的编号自动取消勾选。
  const selectable=canProject('can_write');
  if(!selectable)boardSelected.clear();
  else{const known=new Set(patients.map(p=>p.patient_code));for(const code of [...boardSelected])if(!known.has(code))boardSelected.delete(code);}
  const result=renderBoardHtml(patients,{...boardView,showLinks:canRevokeTokens(),showFields:fieldsUi.fields.length>0,selectable,selected:boardSelected});
  el.patientsList.innerHTML=result.html;boardVisibleCodes=result.visibleCodes||[];
  renderBulkBar();
  applyProjectAccess();
}

function selectedBoardCodes(){return [...boardSelected];}
function clearBoardSelection(){boardSelected.clear();boardVisibleCodes=[];renderBulkBar();}
function renderBulkBar(){
  const bar=qs('#boardBulkBar');if(!bar)return;
  const n=boardSelected.size;bar.hidden=n===0||!selectedProject;
  const visible=new Set(boardVisibleCodes),hidden=[...boardSelected].filter(c=>!visible.has(c)).length;
  const status=qs('#boardSelectionStatus');
  if(status)status.textContent=`已选择 ${n} 位患者${hidden?`（其中 ${hidden} 位不在当前显示的列表中）`:''}${n>500?'；每次最多处理 500 位，请减少勾选':''}`;
}
/** 勾选或取消一位患者、全选或取消本页显示的患者；只更新勾选状态，不重绘表格。 */
function onBoardSelect(e){
  const box=e.target;if(!(box instanceof HTMLInputElement)||box.type!=='checkbox'||!el.patientsList.contains(box))return;
  if(box.matches('[data-select-all]')){for(const code of boardVisibleCodes){if(box.checked)boardSelected.add(code);else boardSelected.delete(code);}}
  else if(box.dataset.selectCode!=null){if(box.checked)boardSelected.add(box.dataset.selectCode);else boardSelected.delete(box.dataset.selectCode);}
  else return;
  el.patientsList.querySelectorAll('input[data-select-code]').forEach(input=>{const on=boardSelected.has(input.dataset.selectCode);input.checked=on;const tr=input.closest('tr');if(tr){if(on)tr.dataset.selected='1';else delete tr.dataset.selected;}});
  const all=el.patientsList.querySelector('input[data-select-all]');if(all)all.checked=boardVisibleCodes.length>0&&boardVisibleCodes.every(c=>boardSelected.has(c));
  renderBulkBar();
}

function renderPatientCodeOptions(){
  if(!el.patientCodeOptions)return;
  el.patientCodeOptions.replaceChildren(...patients.map(p=>{const o=document.createElement('option');o.value=p.patient_code;return o;}));
}

function onBoardClick(e){
  const b=e.target.closest('button[data-act]');if(!b||!el.patientsList.contains(b)||b.disabled)return;
  const code=b.dataset.code;
  if(b.dataset.act==='visit')followupDialogs.openVisitEntry(code);
  else if(b.dataset.act==='history')openVisitHistory(code);
  else if(b.dataset.act==='links')followupDialogs.openLinks(code);
  else if(b.dataset.act==='status')followupDialogs.openStudyStatus(code);
  else if(b.dataset.act==='fields')fieldsUi.openPatient(code);
  else if(b.dataset.act==='edit')openRecordEditor('patients_baseline',b.dataset.id);
  else if(b.dataset.act==='more'){boardView.limit+=100;renderBoard();}
}

function onOverviewClick(e){
  const t=e.target.closest('button.fu-tile');if(!t)return;
  if(t.dataset.overviewAction==='issues'){qs('#issuePanel')?.scrollIntoView({block:'start'});loadIssues();return;}
  Object.assign(boardView,{state:t.dataset.boardFilter||'all',consent:t.dataset.consentFilter||'all',search:'',limit:100});
  if(el.patientSearch)el.patientSearch.value='';
  renderBoard();
  qs('#boardSection')?.scrollIntoView({block:'start'});
}

async function loadExtras(){
  if (!selectedProject){
    if (el.variantsPreview) el.variantsPreview.textContent = "";
    if (el.labsPreview) el.labsPreview.textContent = "";
    if (el.medsPreview) el.medsPreview.textContent = "";
    if (el.eventsPreview) el.eventsPreview.textContent = "暂无记录";
    if (el.biopsiesPreview) el.biopsiesPreview.textContent = "暂无记录";
    if (el.imagingPreview) el.imagingPreview.textContent = "暂无记录";
    return;
  }
  const op=captureContext();
  const pid = op.project.id;
  try{
    const [varsRes, labsRes, medsRes, evtsRes, biopsyRes, imagingRes] = await Promise.all([
      GENETICS_ENABLED ? sb.from("variants_long").select("*").eq("project_id", pid).order("created_at", {ascending:false}).limit(10) : Promise.resolve({data:[],error:null}),
      sb.from("labs_long").select("*").eq("project_id", pid).order("created_at", {ascending:false}).limit(10),
      sb.from("meds_long").select("*").eq("project_id", pid).order("created_at", {ascending:false}).limit(10),
      sb.from("events_long").select("*").eq("project_id", pid).order("created_at", {ascending:false}).limit(20),
      sb.from("biopsies_long").select("*").eq("project_id", pid).order("created_at", {ascending:false}).limit(20),
      sb.from("imaging_long").select("*").eq("project_id", pid).order("created_at", {ascending:false}).limit(20),
    ]);
    if (varsRes.error) throw varsRes.error;
    if (labsRes.error) throw labsRes.error;
    if (medsRes.error) throw medsRes.error;
    // Discard if user switched project while loading
    if (!currentContext(op)) return;
    // events_long may not exist yet — ignore error gracefully
    renderVariantsPreview(varsRes.data || []);
    renderLabsPreview(labsRes.data || []);
    renderMedsPreview(medsRes.data || []);
    if(evtsRes.error)el.eventsPreview.textContent="终点事件读取失败，请重试："+registryErrorMessage(evtsRes.error);else renderEventsPreview(evtsRes.data||[]);
    if(biopsyRes.error){if(el.biopsiesPreview)el.biopsiesPreview.textContent="活检记录读取失败，请重试："+registryErrorMessage(biopsyRes.error);}else renderBiopsiesPreview(biopsyRes.data||[]);
    if(imagingRes.error){if(el.imagingPreview)el.imagingPreview.textContent="影像记录读取失败，请重试："+registryErrorMessage(imagingRes.error);}else renderImagingPreview(imagingRes.data||[]);
  }catch(e){
    console.error(e);
    if(selectedProject?.id===pid)[el.variantsPreview,el.labsPreview,el.medsPreview,el.eventsPreview,el.biopsiesPreview,el.imagingPreview].forEach(n=>{if(n)n.textContent="读取失败，请重新选择项目或刷新。";});
  }
}

// ── 通用删除函数（用药 / 基因 / 事件 / 活检 / 影像）──────────────────────────────────
async function deleteRecord(table, id){
  if(!requireProjectCapability('can_write'))return;
  if(!selectedProject||!['variants_long','meds_long','events_long','biopsies_long','imaging_long'].includes(table))return;
  const op=captureContext();if(busyButtons.size)return toast('正在保存，请稍候');
  if (!confirm(`确认删除项目 ${op.project.name} 的这条记录？请先核对原始记录。操作不可撤销。`)) return;
  const marker={dataset:{},textContent:'删除记录'};setBusy(marker,true);
  try{const {error}=await sb.from(table).delete().eq('id',id).eq('project_id',op.project.id);if(error)throw error;assertContext(op);toast('已删除');await loadExtras();}
  catch(e){toast('删除失败：'+registryErrorMessage(e));}finally{setBusy(marker,false);}
}


function renderVariantsPreview(rows){
  if (!el.variantsPreview) return;
  if (!rows.length){
    el.variantsPreview.innerHTML = "暂无记录（仅影响科研分析时的基因分层/描述）";
    return;
  }
  const trs = rows.map(r=>`
    <tr>
      <td><b>${escapeHtml(r.patient_code??"")}</b></td>
      <td>${escapeHtml(r.test_date??"")}</td>
      <td>${escapeHtml(r.gene??"")}</td>
      <td class="muted small">${escapeHtml((r.variant||r.hgvs_c||"").slice(0,28))}</td>
      <td>${escapeHtml(r.classification??"")}</td>
      <td><button class="btn small" style="color:#b91c1c" data-project-capability="can_write" data-delete-table="variants_long" data-record-id="${escapeHtml(r.id??"")}">删除</button></td>
    </tr>
  `).join("");
  el.variantsPreview.innerHTML = `
    <div class="muted small">最近 10 条：</div>
    <table class="table">
      <thead><tr><th>研究编号</th><th>日期</th><th>基因</th><th>变异</th><th>ACMG分级</th><th></th></tr></thead>
      <tbody>${trs}</tbody>
    </table>
  `;
  applyProjectAccess();
}

function renderLabsPreview(rows){
  if (!el.labsPreview) return;
  if (!rows.length){
    el.labsPreview.innerHTML = "暂无记录";
    return;
  }
  const trs = rows.map(r=>`
    <tr>
      <td><b>${escapeHtml(r.patient_code??"")}</b></td>
      <td>${escapeHtml(r.lab_date??"")}</td>
      <td>${escapeHtml(r.lab_name||r.lab_test_code||"")}</td>
      <td>${escapeHtml(r.lab_value!=null ? String(r.lab_value) : (r.value_raw!=null ? String(r.value_raw) : (r.result_text??"")))}</td>
      <td>${escapeHtml(r.lab_unit||r.unit_symbol||"")}</td>
      <td><button class="btn small" style="color:#b91c1c" data-project-capability="can_write" data-edit-table="labs_long" data-record-id="${escapeHtml(r.id??"")}">核对 / 更正</button></td>
    </tr>
  `).join("");
  el.labsPreview.innerHTML = `
    <div class="muted small">最近 10 条：</div>
    <table class="table">
      <thead><tr><th>研究编号</th><th>日期</th><th>项目</th><th>数值</th><th>单位</th><th></th></tr></thead>
      <tbody>${trs}</tbody>
    </table>
  `;
  applyProjectAccess();
}

function renderMedsPreview(rows){
  if (!el.medsPreview) return;
  if (!rows.length){
    el.medsPreview.innerHTML = "暂无记录";
    return;
  }
  const trs = rows.map(r=>`
    <tr>
      <td><b>${escapeHtml(r.patient_code??"")}</b></td>
      <td>${escapeHtml(r.drug_name??"")}</td>
      <td class="muted small">${escapeHtml([r.dose_value!=null?`${r.dose_value} ${r.dose_unit||""}`.trim():r.dose,r.frequency,r.route].filter(Boolean).join(" "))}</td>
      <td>${escapeHtml(r.start_date??"")}</td>
      <td>${escapeHtml(r.end_date??"")}</td>
      <td><button class="btn small" style="color:#b91c1c" data-project-capability="can_write" data-delete-table="meds_long" data-record-id="${escapeHtml(r.id??"")}">删除</button></td>
    </tr>
  `).join("");
  el.medsPreview.innerHTML = `
    <div class="muted small">最近 10 条：</div>
    <table class="table">
      <thead><tr><th>研究编号</th><th>药品</th><th>剂量</th><th>开始</th><th>结束</th><th></th></tr></thead>
      <tbody>${trs}</tbody>
    </table>
  `;
  applyProjectAccess();
}


const EVENT_TYPE_LABELS={egfr_decline_40pct:'eGFR 下降 ≥40%',egfr_decline_57pct:'eGFR 下降 ≥57%',complete_remission:'完全缓解',partial_remission:'部分缓解',...IMPORTABLE_EVENTS};
const EVENT_SOURCE_LABELS={manual:'手动录入',derived:'脚本推导',import:'批量导入'};
function renderEventsPreview(rows){
  if (!el.eventsPreview) return;
  if (!rows.length){
    el.eventsPreview.innerHTML = "暂无记录";
    return;
  }
  const trs = rows.map(r=>`
    <tr>
      <td><b>${escapeHtml(r.patient_code??"")}</b></td>
      <td>${escapeHtml(EVENT_TYPE_LABELS[r.event_type]||r.event_type||"")}</td>
      <td>${escapeHtml(r.event_date??"")}</td>
      <td>${escapeHtml(EVENT_SOURCE_LABELS[r.source||"manual"]||"其他来源")}${r.evidence_source?` · ${escapeHtml(EVIDENCE_SOURCES[r.evidence_source]||"其他")}`:""}</td>
      <td class="muted small">${escapeHtml(String(r.event_detail||r.notes||"").slice(0,30))}</td>
      <td><button class="btn small" style="color:#b91c1c" data-project-capability="can_write" data-delete-table="events_long" data-record-id="${escapeHtml(r.id??"")}">删除</button></td>
    </tr>
  `).join("");
  el.eventsPreview.innerHTML = `
    <div class="muted small">最近 20 条：</div>
    <table class="table">
      <thead><tr><th>研究编号</th><th>事件类型</th><th>日期</th><th>来源 · 判定依据</th><th>细节 / 备注</th><th></th></tr></thead>
      <tbody>${trs}</tbody>
    </table>
  `;
  applyProjectAccess();
}

function biopsyPathologyText(r){
  const mest=['m','e','s','t','c'].some(k=>r['oxford_'+k]!=null)?['M','E','S','T','C'].map(k=>`${k}${r['oxford_'+k.toLowerCase()]??'-'}`).join(' '):'';
  return [r.glomeruli_total!=null?`肾小球 ${r.glomeruli_total}`:'',r.crescent_pct!=null?`新月体 ${Number(r.crescent_pct)}%`:'',mest].filter(Boolean).join(' · ');
}
function renderBiopsiesPreview(rows){
  if (!el.biopsiesPreview) return;
  if (!rows.length){ el.biopsiesPreview.innerHTML = "暂无记录"; return; }
  const trs = rows.map(r=>`
    <tr>
      <td><b>${escapeHtml(r.patient_code??"")}</b></td>
      <td>${escapeHtml(r.biopsy_date??"")}</td>
      <td>${escapeHtml(BIOPSY_KINDS[r.biopsy_kind]||"其他")}${r.is_index?' <span class="badge ok" title="按活检日对齐导出以这次为第 0 天">基准</span>':""}</td>
      <td class="muted small">${escapeHtml(biopsyPathologyText(r))}</td>
      <td><button class="btn small" style="color:#b91c1c" data-project-capability="can_write" data-delete-table="biopsies_long" data-record-id="${escapeHtml(r.id??"")}">删除</button></td>
    </tr>
  `).join("");
  el.biopsiesPreview.innerHTML = `
    <div class="muted small">最近 20 条：</div>
    <table class="table">
      <thead><tr><th>研究编号</th><th>活检日期</th><th>类型</th><th>病理</th><th></th></tr></thead>
      <tbody>${trs}</tbody>
    </table>
  `;
  applyProjectAccess();
}

function imagingSizeText(r){
  const side=(l,w,d)=>[l,w,d].some(x=>x!=null)?[l,w,d].map(x=>x==null?'-':Number(x)).join('×'):'';
  const left=side(r.left_length_cm,r.left_width_cm,r.left_depth_cm),right=side(r.right_length_cm,r.right_width_cm,r.right_depth_cm);
  return [left?`左 ${left} cm`:'',right?`右 ${right} cm`:'',r.tkv_ml!=null?`TKV ${Number(r.tkv_ml)} mL`:'',r.liver_cysts?`肝囊肿${LIVER_CYSTS[r.liver_cysts]||''}`:'',r.mayo_image_class?`Mayo ${MAYO_IMAGE_CLASSES[r.mayo_image_class]||''}`:''].filter(Boolean).join(' · ');
}
function renderImagingPreview(rows){
  if (!el.imagingPreview) return;
  if (!rows.length){ el.imagingPreview.innerHTML = "暂无记录"; return; }
  const trs = rows.map(r=>`
    <tr>
      <td><b>${escapeHtml(r.patient_code??"")}</b></td>
      <td>${escapeHtml(r.exam_date??"")}</td>
      <td>${escapeHtml(IMAGING_MODALITIES[r.modality]||"其他")}</td>
      <td class="muted small">${escapeHtml(imagingSizeText(r))}</td>
      <td><button class="btn small" style="color:#b91c1c" data-project-capability="can_write" data-delete-table="imaging_long" data-record-id="${escapeHtml(r.id??"")}">删除</button></td>
    </tr>
  `).join("");
  el.imagingPreview.innerHTML = `
    <div class="muted small">最近 20 条：</div>
    <table class="table">
      <thead><tr><th>研究编号</th><th>检查日期</th><th>方式</th><th>径线与结果</th><th></th></tr></thead>
      <tbody>${trs}</tbody>
    </table>
  `;
  applyProjectAccess();
}

async function createPatientBaseline(){
  if(!requireProjectCapability('can_write'))return;
  if (!selectedProject) return toast("请先选择项目");
  const op=captureContext();
  const patient_code = el.patCode.value.trim();
  if (!patient_code) return toast("请输入研究编号");
  if (patient_code.length > 64 || patient_code !== el.patCode.value.trim() || /[\u0000-\u001f\u007f]/.test(patient_code)) return toast("研究编号须为 1–64 个字符，不能包含换行或首尾空格");

  const birth_year = el.patBirthYear.value ? Number(el.patBirthYear.value) : null;
  if (birth_year !== null){
    const thisYear = Number(researchToday().slice(0, 4));
    if (!Number.isInteger(birth_year) || birth_year < 1900 || birth_year > thisYear){
      return toast(`出生年份无效（应为 1900–${thisYear}）`);
    }
  }

  let scr,upcr,baselineDate;
  // 与数据库约束一致：基线血肌酐 10–5000 μmol/L；按 mg/dL 填写时先换算。
  try{scr=creatinineUmol(el.patBaselineScr.value,el.patBaselineScrUnit?.value||'umol','基线血肌酐');upcr=normalizeUpcr(el.patBaselineUpcr.value,el.patBaselineUpcrUnit.value);baselineDate=strictDate(el.patBaselineDate.value,'基线日期');assertNoPII(patient_code,'研究编号');}catch(e){if(/血肌酐/.test(e.message))el.patBaselineScr?.focus();return toast(e.message);}
  if(!baselineDate)return toast("请填写基线日期");
  const scrNote=scr!=null&&el.patBaselineScrUnit?.value==='mgdl'?`（由 ${el.patBaselineScr.value} mg/dL 换算）`:'';
  const sexNote = el.patSex.value ? '' : '\n未填写性别：eGFR 需要性别和出生年份才能自动计算，可在保存后于“核对 / 更正基线”中补充。';
  if(!await confirmInPage(`确认保存患者 ${patient_code} 到 ${op.project.name}？\n基线日期：${baselineDate}；血肌酐：${scr??'未填'} μmol/L${scrNote}；UPCR：${upcr??'未填'} mg/g${sexNote}`, {title:'核对并保存基线', confirmLabel:'保存基线'}))return;
  const payload = {
    project_id: op.project.id,
    patient_code,
    sex: el.patSex.value || null,
    birth_year,
    baseline_date: baselineDate,
    baseline_scr: scr,
    baseline_upcr: upcr,
    baseline_upcr_unit: upcr==null?null:'mg/g',
    baseline_upcr_raw: upcr==null?null:Number(el.patBaselineUpcr.value),
    baseline_upcr_original_unit: upcr==null?null:el.patBaselineUpcrUnit.value,
    treatment_arm: el.rctArm?.value || null,
    randomization_id: el.rctRandomId?.value.trim() || null,
    randomization_date: el.rctDate?.value || null,
  };

  // IgAN MEST-C
  if ((selectedProject.module || "").toUpperCase() === "IGAN"){
    payload.biopsy_date = el.biopsyDate.value || null;
    payload.oxford_m = el.mestM.value !== "" ? Number(el.mestM.value) : null;
    payload.oxford_e = el.mestE.value !== "" ? Number(el.mestE.value) : null;
    payload.oxford_s = el.mestS.value !== "" ? Number(el.mestS.value) : null;
    payload.oxford_t = el.mestT.value !== "" ? Number(el.mestT.value) : null;
    payload.oxford_c = el.mestC.value !== "" ? Number(el.mestC.value) : null;
  }

  // LN ISN/RPS 分型
  if ((selectedProject.module || "").toUpperCase() === "LN"){
    payload.ln_biopsy_date      = el.lnBiopsyDate.value || null;
    payload.ln_class            = el.lnClass.value || null;
    payload.ln_activity_index   = el.lnAI.value !== "" ? Number(el.lnAI.value) : null;
    payload.ln_chronicity_index = el.lnCI.value !== "" ? Number(el.lnCI.value) : null;
    payload.ln_podocytopathy    = el.lnPodocytopathy.value === "true" ? true
                                : el.lnPodocytopathy.value === "false" ? false : null;
  }

  // C3 肾小球病病理（免疫荧光、电镜分型、新月体、单克隆筛查）
  if ((selectedProject.module || "").toUpperCase() === "C3G"){
    payload.c3g_biopsy_date    = el.c3gBiopsyDate.value || null;
    payload.c3g_if_c3_dominant = el.c3gIfC3Dominant.value === "true" ? true
                               : el.c3gIfC3Dominant.value === "false" ? false : null;
    payload.c3g_em_pattern     = el.c3gEmPattern.value || null;
    payload.c3g_crescent_pct   = el.c3gCrescentPct.value !== "" ? Number(el.c3gCrescentPct.value) : null;
    if (payload.c3g_crescent_pct != null && !(payload.c3g_crescent_pct >= 0 && payload.c3g_crescent_pct <= 100)) return toast("新月体比例须在 0–100 之间");
    payload.c3g_paraprotein    = el.c3gParaprotein.value || null;
  }

  const btn = el.btnCreatePatient;
  setBusy(btn,true);
  try{
    const { error } = await sb.from("patients_baseline").insert(payload);
    if (error) throw error;
    if(!currentContext(op))return;
    toast(`已建立 ${patient_code} 的基线；可在随访看板中为其录入随访。表单已清空，可继续录入下一位。`);
    resetBaseline();
    await Promise.all([refreshPatientRow(op,patient_code),loadOverview(op)]);
  }catch(e){
    console.error(e);
    toast("保存失败：" + registryErrorMessage(e));
  }finally{
    setBusy(btn,false);
  }
}

async function addVariant(){
  if(!GENETICS_ENABLED)return toast('基因数据录入尚未开启。');
  if(!requireProjectCapability('can_write'))return;
  if (!selectedProject) return toast("请先选择项目");
  const op=captureContext();
  const patient_code = el.varPatientCode?.value.trim();
  if (!patient_code) return toast("请填写研究编号");
  const payload = {
    project_id: op.project.id,
    patient_code,
    test_date: el.varTestDate?.value || null,
    test_name: el.varTestName?.value.trim() || null,
    gene: el.varGene?.value.trim() || null,
    variant: el.varVariant?.value.trim() || null,
    hgvs_c: el.varHgvsC?.value.trim() || null,
    hgvs_p: el.varHgvsP?.value.trim() || null,
    transcript: null,
    zygosity: el.varZygosity?.value.trim() || null,
    classification: el.varClass?.value.trim() || null,
    lab_name: el.varLabName?.value.trim() || null,
    notes: el.varNotes?.value ? el.varNotes.value.slice(0,500) : null
  };
  const btn = el.btnAddVariant;
  btn.dataset.label = "添加基因记录";
  setBusy(btn,true);
  try{
    const { error } = await sb.from("variants_long").insert(payload);
    if (error) throw error;
    assertContext(op);
    toast("已添加基因记录");
    if (el.varGene) el.varGene.value = "";
    if (el.varVariant) el.varVariant.value = "";
    if (el.varHgvsC) el.varHgvsC.value = "";
    if (el.varHgvsP) el.varHgvsP.value = "";
    if (el.varNotes) el.varNotes.value = "";
    await loadExtras();
  await loadSnapshots();
  }catch(e){
    console.error(e);
    toast("添加失败：" + registryErrorMessage(e));
  }finally{
    setBusy(btn,false);
  }
}

async function addQualitativeLab(op, patient_code, lab_test_code, reason){
  const lab_date = el.labDate?.value || "";
  if (!lab_date) return toast("请填写化验日期");
  const today = researchToday();
  if (lab_date > today) return toast(`化验日期不能晚于今天（北京时间 ${today}）`);
  const result_text = qs("#labResultText")?.value.trim() || "";
  if (!result_text) return toast("该项目只记定性结果：请填写结果，例如阴性或阳性");
  if ([...result_text].length > 50) return toast("结果最多 50 字");
  try { assertNoPII(result_text, "化验结果"); } catch(e){ return toast(e.message); }
  const btn = el.btnAddLab;
  btn.dataset.label = "添加化验记录";
  setBusy(btn, true);
  try{
    const { error } = await sb.from("labs_long").insert({ project_id: op.project.id, patient_code, lab_date, lab_test_code, result_text, qc_reason: reason });
    if (error) throw error;
    assertContext(op);
    toast(`已添加化验：${labCatalog.find(c=>c.code===lab_test_code)?.name_cn||lab_test_code} ${result_text}`);
    if (qs("#labResultText")) qs("#labResultText").value = "";
    if (el.labQcReason) el.labQcReason.value = "";
    if (el.labQcReasonCol) el.labQcReasonCol.style.display = "none";
    await loadExtras();
    loadIssueSummary();if(currentContext(op))loadOverview(op);
  }catch(e){
    console.error(e);
    toast("添加失败：" + registryErrorMessage(e));
  }finally{
    setBusy(btn, false);
  }
}

async function addLab(){
  if(!requireProjectCapability('can_write'))return;
  if (!selectedProject) return toast("请先选择项目");
  const op=captureContext();
  const patient_code = el.labPatientCode?.value.trim();
  if (!patient_code) return toast("请填写患者研究编号");
  const lab_test_code = el.labTestCode?.value;
  if (!lab_test_code) return toast("请从下拉列表选择化验项目");
  const reason = el.labQcReason?.value.trim() || null;
  if (el.labQcReasonCol && el.labQcReasonCol.style.display !== 'none' && !reason) return toast('请填写留痕原因');
  if (reason && [...reason].length > 500) return toast('留痕原因最多 500 字');
  try { assertNoPII(reason || "", "留痕原因"); } catch(e){ return toast(e.message); }
  const submittedDate = el.labDate?.value || null;
  if (labIsQualitative(lab_test_code)) return addQualitativeLab(op, patient_code, lab_test_code, reason);
  const rawVal = el.labValue?.value !== "" ? Number(el.labValue?.value) : null;
  if (rawVal === null || isNaN(rawVal)) return toast("请填写化验数值");

  const isCustom = lab_test_code === "CUSTOM";
  const isProjCustom = lab_test_code?.startsWith("PROJ:");

  const customName = el.labCustomName?.value.trim();
  const customUnit = el.labCustomUnit?.value.trim();
  if (isCustom && !customName) return toast("请填写化验名称");
  if (isCustom && !customUnit) return toast("请填写化验单位");

  const unit = isCustom ? customUnit : el.labUnit?.value;
  if (!isCustom && !isProjCustom && !unit) return toast("请选择单位");


  const btn = el.btnAddLab;
  btn.dataset.label = "添加化验记录";
  setBusy(btn, true);
  try{
    if (isCustom){
      // Save to project_custom_labs catalog first (upsert by name)
      const { error: clErr } = await sb.from("project_custom_labs").upsert({
        project_id: op.project.id,
        name:       customName,
        unit:       customUnit
      }, { onConflict: "project_id,name", ignoreDuplicates: false });
      // Non-fatal if catalog save fails (RLS or duplicate)
      if (clErr) throw clErr;
      assertContext(op);

      // Direct insert to labs_long bypassing catalog
      const { error } = await sb.from("labs_long").insert({
        project_id:   op.project.id,
        patient_code: patient_code,
        lab_date:     submittedDate,
        lab_name:     customName,
        lab_value:    String(rawVal),
        lab_unit:     customUnit,
        qc_reason:    reason
      });
      if (error) throw error;
      assertContext(op);
      toast(`已添加自定义化验：${customName} ${rawVal} ${customUnit}`);
      if (el.labCustomName) el.labCustomName.value = "";
      if (el.labCustomUnit) el.labCustomUnit.value = "";
      await loadProjectCustomLabs();
    } else if (isProjCustom){
      // Project custom lab from dropdown
      const clId = lab_test_code.slice(5);
      const cl = projectCustomLabs.find(c => c.id === clId);
      if (!cl) throw new Error("找不到所选自定义化验，请刷新页面重试");
      const { error } = await sb.from("labs_long").insert({
        project_id:   op.project.id,
        patient_code: patient_code,
        lab_date:     submittedDate,
        lab_name:     cl.name,
        lab_value:    String(rawVal),
        lab_unit:     cl.unit,
        qc_reason:    reason
      });
      if (error) throw error;
      assertContext(op);
      toast(`已添加化验：${cl.name} ${rawVal} ${cl.unit}`);
    } else {
      const { data, error } = await sb.rpc("insert_registry_lab", {
        p_project_id:    op.project.id,
        p_patient_code:  patient_code,
        p_lab_date:      submittedDate,
        p_lab_test_code: lab_test_code,
        p_value_raw:     rawVal,
        p_unit_symbol:   unit,
        p_measured_at:   null,
        p_lab_id:        null,
        p_qc_reason:     reason
      });
      if (error) throw error;
      assertContext(op);
      if (!data) throw Error('未收到新增化验的回执，请核实原始记录后再试。');

      const cat = labCatalog.find(c => c.code === lab_test_code);
      toast(`已添加化验记录：${cat?.name_cn || lab_test_code} ${rawVal} ${unit}`);
    }

    el.labTestCode.value = "";
    el.labValue.value = "";
    el.labUnit.innerHTML = '<option value="">-- 先选化验项目 --</option>';
    if (el.labStdValue) el.labStdValue.value = "";
    if (el.labQcReason) el.labQcReason.value = "";
    if (el.labQcReasonCol) el.labQcReasonCol.style.display = "none";
    if (el.labHint) el.labHint.textContent = "";
    updateLabUnits(); // reset custom field visibility
    await loadExtras();
    await loadSnapshots();
    loadIssueSummary();if(currentContext(op))loadOverview(op);
  }catch(e){
    console.error(e);
    const hint = e?.message || String(e);
    // If duplicate warning from DB, show qc_reason field
    if (!isCustom && (hint.includes("duplicate") || hint.includes("重复") || hint.includes("unit_not_allowed") || hint.includes("单位"))) {
      if (el.labQcReasonCol) el.labQcReasonCol.style.display = "";
    }
    toast("添加失败：" + registryErrorMessage(e));
  }finally{
    setBusy(btn, false);
  }
}

async function addMed(){
  if(!requireProjectCapability('can_write'))return;
  if (!selectedProject) return toast("请先选择项目");
  const op=captureContext();
  const patient_code = el.medPatientCode?.value.trim();
  if (!patient_code) return toast("请填写研究编号");
  const drug_name = el.medName?.value.trim();
  if (!drug_name) return toast("请填写药品名称");
  if ([...drug_name].length > 100) return toast("药品名称最多 100 字");
  // 剂量拆为数值 + 单位（与批量导入一致）；旧的剂量文本列同步写入“数值 单位”，兼容旧导出。
  const doseRaw = el.medDoseValue?.value.trim() || "";
  const doseUnit = el.medDoseUnit?.value.trim() || "";
  let dose_value = null;
  if (doseRaw) { dose_value = Number(doseRaw); if (!Number.isFinite(dose_value) || dose_value <= 0) return toast("剂量数值须为大于 0 的数字"); }
  if ([...doseUnit].length > 20) return toast("剂量单位最多 20 个字符");
  if (!!doseRaw !== !!doseUnit && !confirm("剂量数值与剂量单位只填了其中一项，建议成对填写。仍要保存吗？")) return;
  const start_date = el.medStart?.value || null, end_date = el.medEnd?.value || null;
  const today = beijingToday();
  if ((start_date && start_date > today) || (end_date && end_date > today)) return toast("用药日期不能晚于今天");
  if (start_date && end_date && end_date < start_date) return toast("结束日期不能早于开始日期");
  const indication = el.medIndication?.value.trim() || null;
  const notes = el.medNotes?.value.trim() || null;
  if (indication && [...indication].length > 100) return toast("用药目的最多 100 字");
  if (notes && [...notes].length > 500) return toast("备注最多 500 字");
  try{ if (indication) assertNoPII(indication, "用药目的"); if (notes) assertNoPII(notes, "用药备注"); }catch(e){ return toast(e.message); }
  const payload = {
    project_id: op.project.id,
    patient_code,
    drug_name,
    drug_class: el.medClass?.value || null,
    dose: dose_value != null && doseUnit ? `${dose_value} ${doseUnit}` : null,
    dose_value,
    dose_unit: doseUnit || null,
    route: el.medRoute?.value || null,
    frequency: el.medFrequency?.value || null,
    start_date,
    end_date,
    indication,
    notes
  };
  const btn = el.btnAddMed;
  btn.dataset.label = "添加用药记录";
  setBusy(btn,true);
  try{
    const { error } = await sb.from("meds_long").insert(payload);
    if (error) throw error;
    assertContext(op);
    toast("已添加用药记录");
    ['medName','medDoseValue','medDoseUnit','medRoute','medFrequency','medIndication','medNotes'].forEach(k=>{ if (el[k]) el[k].value = ""; });
    await loadExtras();
  await loadSnapshots();
  }catch(e){
    console.error(e);
    toast("添加失败：" + registryErrorMessage(e));
  }finally{
    setBusy(btn,false);
  }
}


async function addEvent(){
  if(!requireProjectCapability('can_write'))return;
  if (!selectedProject) return toast("请先选择项目");
  const op=captureContext();
  const patient_code = el.evtPatientCode?.value.trim();
  if (!patient_code) return toast("请填写研究编号");
  const event_type = el.evtType?.value;
  if (!event_type) return toast("请选择事件类型");
  const evidence_source = el.evtEvidence?.value || "";
  if (!EVIDENCE_SOURCES[evidence_source]) return toast("请选择判定依据来源");
  const event_detail = el.evtDetail?.value.trim() || null;
  if (DETAIL_REQUIRED_EVENTS.includes(event_type) && !event_detail) return toast(`该事件类型需要在事件细节中写明${EVENT_DETAIL_HINTS[event_type]||"事件内容"}`);
  if (event_detail && [...event_detail].length > 500) return toast("事件细节最多 500 字");
  const event_date = el.evtDate?.value || null;
  if (event_date && event_date > beijingToday()) return toast("事件日期不能晚于今天");
  const payload = {
    project_id: op.project.id,
    patient_code,
    event_type,
    event_date,
    confirmed: true,
    source: "manual",
    evidence_source,
    event_detail,
    notes: el.evtNotes?.value.trim().slice(0, 500) || null,
  };
  const losRaw = LOS_EVENTS.includes(event_type) ? (el.evtLosDays?.value.trim() ?? "") : "";
  if (losRaw !== "") { const n = Number(losRaw); if (!Number.isInteger(n) || n < 0 || n > 3650) return toast("住院天数须为 0–3650 的整数"); payload.los_days = n; }
  try{assertNoPII(payload.notes||'','事件备注');assertNoPII(event_detail||'','事件细节');}catch(e){return toast(e.message);}
  const btn = el.btnAddEvent;
  btn.dataset.label = "录入终点事件";
  setBusy(btn, true);
  try{
    const { error } = await sb.from("events_long").insert(payload);
    if (error) throw error;
    assertContext(op);
    toast(["death","esrd","dialysis_start","kidney_transplant"].includes(event_type) ? "已录入终点事件。如患者研究状态有变化（死亡、肾衰竭等），请到该患者的“研究状态”中登记。" : "已录入终点事件");
    ['evtDate','evtNotes','evtDetail','evtLosDays'].forEach(k=>{ if (el[k]) el[k].value = ""; });
    await loadExtras();
  await loadSnapshots();
  }catch(e){
    console.error(e);
    toast("录入失败：" + registryErrorMessage(e));
  }finally{
    setBusy(btn, false);
  }
}


// ── 肾活检记录 ─────────────────────────────────────────────────────────────
const BIOPSY_MEST=[['oxford_m','bxM'],['oxford_e','bxE'],['oxford_s','bxS'],['oxford_t','bxT'],['oxford_c','bxC']];
const isIganProject=()=>(selectedProject?.module||'').toUpperCase()==='IGAN';
/** 填写时即时提示：牛津分型 C 与新月体比例须一致（C0 为 0，C1 小于 25%，C2 为 25% 及以上）。 */
function refreshBiopsyHint(){
  if(!el.bxHint)return;
  const pctRaw=el.bxCrescentPct?.value.trim()??'',cRaw=isIganProject()?(el.bxC?.value??''):'';
  const pct=pctRaw===''?null:Number(pctRaw),c=cRaw===''?null:Number(cRaw);
  let msg='',tone='';
  if(pct!=null&&!(pct>=0&&pct<=100)){msg='新月体比例须为 0–100 的数字。';tone='error';}
  else if(pct!=null&&c!=null&&!oxfordCMatchesCrescents(c,pct)){msg='牛津分型 C 与新月体比例不一致：C0 为无新月体，C1 为新月体占肾小球不足 25%，C2 为 25% 及以上。';tone='error';}
  el.bxHint.textContent=msg;if(tone)el.bxHint.dataset.tone=tone;else delete el.bxHint.dataset.tone;
}
async function addBiopsy(){
  if(!requireProjectCapability('can_write'))return;
  if (!selectedProject) return toast("请先选择项目");
  const op=captureContext();
  const patient_code=el.bxPatientCode?.value.trim();
  if(!patient_code)return toast("请填写研究编号");
  const biopsy_date=el.bxDate?.value||"";
  if(!biopsy_date)return toast("请填写活检日期");
  const today=researchToday();
  if(biopsy_date>today)return toast(`活检日期不能晚于今天（北京时间 ${today}）`);
  if(biopsy_date<"1900-01-01")return toast("活检日期不能早于 1900-01-01");
  const biopsy_kind=el.bxKind?.value||"";
  if(!BIOPSY_KINDS[biopsy_kind])return toast("请选择活检类型：自体肾或移植肾");
  const payload={project_id:op.project.id,patient_code,biopsy_date,biopsy_kind,is_index:!!el.bxIndex?.checked,glomeruli_total:null,crescent_pct:null,notes:null};
  const glomRaw=el.bxGlomeruli?.value.trim()??"";
  if(glomRaw!==""){const n=Number(glomRaw);if(!Number.isInteger(n)||n<0||n>999)return toast("肾小球总数须为 0–999 的整数");payload.glomeruli_total=n;}
  const pctRaw=el.bxCrescentPct?.value.trim()??"";
  if(pctRaw!==""){const n=Number(pctRaw);if(!Number.isFinite(n)||n<0||n>100)return toast("新月体比例须为 0–100 的数字");payload.crescent_pct=n;}
  if(isIganProject())for(const [k,id] of BIOPSY_MEST){const v=el[id]?.value??"";payload[k]=v===""?null:Number(v);}
  if(payload.oxford_c!=null&&payload.crescent_pct!=null&&!oxfordCMatchesCrescents(payload.oxford_c,payload.crescent_pct))
    return toast("牛津分型 C 与新月体比例不一致：C0 为无新月体，C1 为新月体占肾小球不足 25%，C2 为 25% 及以上。请按病理报告核对。");
  const notes=el.bxNotes?.value.trim()||"";
  if(notes){if([...notes].length>500)return toast("备注最多 500 字");try{assertNoPII(notes,"活检备注");}catch(e){return toast(e.message);}payload.notes=notes;}
  const btn=el.btnAddBiopsy;
  btn.dataset.label="添加活检记录";
  setBusy(btn,true);
  try{
    const {error}=await sb.from("biopsies_long").insert(payload);
    if(error)throw error;
    assertContext(op);
    toast(payload.is_index?"已添加活检记录（基准活检）":"已添加活检记录");
    ['bxDate','bxGlomeruli','bxCrescentPct','bxNotes',...BIOPSY_MEST.map(([,id])=>id)].forEach(k=>{if(el[k])el[k].value="";});
    if(el.bxIndex)el.bxIndex.checked=false;
    refreshBiopsyHint();
    await loadExtras();
  }catch(e){
    console.error(e);
    toast("添加失败："+registryErrorMessage(e));
  }finally{
    setBusy(btn,false);
  }
}

// ── 终点事件：住院天数只用于住院和入住 ICU ───────────────────────────────────
function refreshEventForm(){
  const los=LOS_EVENTS.includes(el.evtType?.value||"");
  if(el.evtLosRow)el.evtLosRow.hidden=!los;
  if(!los&&el.evtLosDays)el.evtLosDays.value="";
}

// ── 肾脏影像记录 ─────────────────────────────────────────────────────────────
function imagingDims(){
  const dims={},errors=[];
  for(const [k,id] of IMAGING_INPUTS){
    const raw=el[id]?.value.trim()??"";if(raw==="")continue;
    const n=Number(raw),label=IMAGING_DIMENSIONS.find(([c])=>c===k)?.[1]||k;
    if(!Number.isFinite(n)||n<=0||n>40)errors.push(`${label}须为大于 0、不超过 40 的数字（厘米）`);else dims[k]=n;
  }
  return {dims,errors};
}
/** 填写时即时显示总肾体积；超声时 Mayo 影像分型不可选。 */
function refreshImagingHint(){
  if(!el.imgHint)return;
  const us=el.imgModality?.value==="ultrasound";
  if(el.imgMayo){el.imgMayo.disabled=us;if(us)el.imgMayo.value="";}
  const {dims,errors}=imagingDims(),tkv=imagingTkv(dims);
  let msg='',tone='';
  if(errors.length){msg=errors[0]+'。';tone='error';}
  else if(tkv!=null)msg=`总肾体积（椭球公式，自动计算）：约 ${tkv} mL。保存后由系统计算并存档。`;
  else if(Object.keys(dims).length&&el.imgModality?.value&&!us)msg='CT 或磁共振填齐左右肾长、宽、厚六项后，系统会自动计算总肾体积。';
  el.imgHint.textContent=msg;if(tone)el.imgHint.dataset.tone=tone;else delete el.imgHint.dataset.tone;
}
async function addImaging(){
  if(!requireProjectCapability('can_write'))return;
  if (!selectedProject) return toast("请先选择项目");
  const op=captureContext();
  const patient_code=el.imgPatientCode?.value.trim();
  if(!patient_code)return toast("请填写研究编号");
  const exam_date=el.imgDate?.value||"";
  if(!exam_date)return toast("请填写检查日期");
  const today=researchToday();
  if(exam_date>today)return toast(`检查日期不能晚于今天（北京时间 ${today}）`);
  if(exam_date<"1900-01-01")return toast("检查日期不能早于 1900-01-01");
  const modality=el.imgModality?.value||"";
  if(!IMAGING_MODALITIES[modality])return toast("请选择检查方式：超声、CT 或磁共振");
  const {dims,errors}=imagingDims();
  if(errors.length)return toast(errors[0]);
  const liver_cysts=el.imgLiverCysts?.value||null;
  const mayo_image_class=modality==="ultrasound"?null:(el.imgMayo?.value||null);
  if(!Object.keys(dims).length&&!liver_cysts)return toast("请至少填写一项肾脏径线或肝囊肿情况");
  const payload={project_id:op.project.id,patient_code,exam_date,modality,...Object.fromEntries(IMAGING_INPUTS.map(([k])=>[k,dims[k]??null])),liver_cysts,mayo_image_class,notes:null};
  const notes=el.imgNotes?.value.trim()||"";
  if(notes){if([...notes].length>500)return toast("备注最多 500 字");try{assertNoPII(notes,"影像备注");}catch(e){return toast(e.message);}payload.notes=notes;}
  const btn=el.btnAddImaging;
  btn.dataset.label="添加影像记录";
  setBusy(btn,true);
  try{
    const {data,error}=await sb.from("imaging_long").insert(payload).select("tkv_ml").single();
    if(error)throw error;
    assertContext(op);
    toast(data?.tkv_ml!=null?`已添加影像记录，总肾体积 ${Number(data.tkv_ml)} mL`:"已添加影像记录");
    ['imgDate','imgNotes','imgLiverCysts','imgMayo',...IMAGING_INPUTS.map(([,id])=>id)].forEach(k=>{if(el[k])el[k].value="";});
    refreshImagingHint();
    await loadExtras();
  }catch(e){
    console.error(e);
    toast("添加失败："+registryErrorMessage(e));
  }finally{
    setBusy(btn,false);
  }
}

const EXPORT_TABLES={baseline:'patients_baseline',visits:'visits_long',labs:'labs_long',meds:'meds_long',variants:'variants_long',events:'events_long',biopsies:'biopsies_long',imaging:'imaging_long'};
const COMMON_EXPORT_COLUMNS=['id','project_id','center_code','module','patient_code'];
const PROJECT_FIELD_COLUMNS=['id','project_id','center_code','module','field_key','label_cn','value_type','choices','unit','min_value','max_value','sort_order','active','source','help_cn'];
const EXPORT_FIELDS={
patients_baseline:['sex','birth_year','baseline_date','baseline_scr','baseline_upcr','baseline_upcr_unit','baseline_upcr_raw','baseline_upcr_original_unit','biopsy_date','oxford_m','oxford_e','oxford_s','oxford_t','oxford_c','ln_biopsy_date','ln_class','ln_activity_index','ln_chronicity_index','ln_podocytopathy','c3g_biopsy_date','c3g_if_c3_dominant','c3g_em_pattern','c3g_crescent_pct','c3g_paraprotein','treatment_arm','randomization_id','randomization_date','consent_status','consent_date','consent_version','followup_status','followup_status_date','created_at','updated_at'],
visits_long:['visit_date','sbp','dbp','scr_umol_l','upcr','height_cm','weight_kg','egfr','egfr_formula_version','notes','qc_reason','created_at','updated_at'],
labs_long:['lab_date','lab_test_code','lab_name','value_raw','unit_symbol','value_standard','standard_unit','lab_value','lab_unit','measured_at','qc_reason','created_at','updated_at'],
meds_long:['drug_name','drug_class','dose','route','frequency','start_date','end_date','created_at','updated_at'],
variants_long:['test_date','test_name','gene','variant','hgvs_c','hgvs_p','transcript','zygosity','classification','lab_name','notes','created_at','updated_at'],
events_long:['event_type','event_date','event_detail','evidence_source','los_days','confirmed','source','notes','created_at','updated_at'],
biopsies_long:['biopsy_date','biopsy_kind','is_index','glomeruli_total','crescent_pct','oxford_m','oxford_e','oxford_s','oxford_t','oxford_c','notes','created_at','updated_at'],
imaging_long:['exam_date','modality','left_length_cm','left_width_cm','left_depth_cm','right_length_cm','right_width_cm','right_depth_cm','tkv_ml','liver_cysts','mayo_image_class','notes','created_at','updated_at'],
patient_field_values:['field_key','value_text','value_codes','value_num','value_date','created_at','updated_at'],
ktx_baseline_ext:['transplant_date','donor_type','induction_therapy','maintenance_immuno','hla_mismatch_count','pra_status','dsa_status','dsa_titer','baseline_creatinine','baseline_egfr','created_at','updated_at'],
ktx_visits_ext:['visit_date','tac_trough','csa_trough','weight_kg','infection_event','rejection_event','biopsy_banff','graft_failure_date','death_date','return_to_dialysis','return_to_dialysis_date','created_at','updated_at']
};

async function exportTable(kind){
  if(kind==='variants'&&!GENETICS_ENABLED)return toast('基因数据导出尚未开启。');
  if(!requireProjectCapability('can_export'))return;
  if(!selectedProject)return toast('请先选择项目');
  const op=captureContext(), table=EXPORT_TABLES[kind];if(!table)return;
  const btn=el['btnExport'+({baseline:'Baseline',visits:'Visits',labs:'Labs',meds:'Meds',variants:'Variants',events:'Events',biopsies:'Biopsies',imaging:'Imaging'}[kind])];
  setBusy(btn,true);
  try{
    const data=await readAllRows(sb,table,op.project.id,()=>assertContext(op));
    const rows=data.map(r=>({...r,center_code:op.project.center_code,module:op.project.module}));
    const csv=toCsv(rows,exportColumns(rows,[...COMMON_EXPORT_COLUMNS,...(EXPORT_FIELDS[table]||[])]));
    const filename=`${table}_${op.project.center_code}_${fmtDate(new Date())}.csv`;
    const log=await sb.rpc('log_project_audit',{p_project_id:op.project.id,p_action:'export_csv',p_snapshot_id:null,p_details:{kind,filename,rows:rows.length,complete_count_checked:true}});
    if(log.error)throw new Error('导出留痕记录失败，未下载文件：'+registryErrorMessage(log.error));
    assertContext(op);downloadCsvUtf8Bom(filename,csv);toast(`已导出 ${rows.length} 条记录：${filename}`);
  }catch(e){toast('导出失败：'+registryErrorMessage(e));}finally{setBusy(btn,false);}
}
// 入组字段按“每位患者一行、每个字段一列”导出（多选为分号分隔的代码），格式与导入模板相同。
async function exportFields(){
  if(!requireProjectCapability('can_export'))return;
  if(!selectedProject)return toast('请先选择项目');
  const op=captureContext();setBusy(el.btnExportFields,true);
  try{
    const fields=await fieldsUi.load(op);
    const rows=await readAllRows(sb,'patient_field_values',op.project.id,()=>assertContext(op));
    const filename=`patient_field_values_${op.project.center_code}_${fmtDate(new Date())}.csv`;
    const patientsN=new Set(rows.map(r=>r.patient_code)).size;
    const log=await sb.rpc('log_project_audit',{p_project_id:op.project.id,p_action:'export_csv',p_snapshot_id:null,p_details:{kind:'fields',filename,rows:rows.length,patients:patientsN,complete_count_checked:true}});
    if(log.error)throw new Error('导出留痕记录失败，未下载文件：'+registryErrorMessage(log.error));
    assertContext(op);downloadCsvUtf8Bom(filename,fieldsExportCsv(fields,rows));toast(`已导出 ${patientsN} 位患者的入组字段：${filename}`);
  }catch(e){toast('导出失败：'+registryErrorMessage(e));}finally{setBusy(el.btnExportFields,false);}
}
async function fetchProjectRows(pid,center_code,module,op=captureContext()){
  const tables=Object.values(EXPORT_TABLES);
  if(module==='KTX')tables.push('ktx_baseline_ext','ktx_visits_ext');
  const entries=await Promise.all(tables.map(async t=>[t,(await readAllRows(sb,t,pid,()=>assertContext(op))).map(r=>({...r,center_code,module}))]));
  return Object.fromEntries(entries);
}
function calcQcSummary(rows){
  const missing=Object.fromEntries(['sbp','dbp','scr_umol_l','upcr'].map(k=>[k,rows.filter(r=>r[k]==null||r[k]==='').length]));
  return {n_visits:rows.length,missing,missing_rate_pct:rows.length?Number((rows.filter(r=>Object.keys(missing).some(k=>r[k]==null||r[k]==='')).length/rows.length*100).toFixed(2)):null};
}
// 失败时写明结果（freezeOutcome）：服务器明确拒绝（数据库 SQLSTATE 或 PostgREST 错误码）时事务已回滚，肯定没有创建；
// 网络中断、网关超时等没有错误码的失败，服务器可能已经创建，只能说无法确认；服务器已返回版本编号的则已经创建。
const serverRefused=error=>/^([0-9A-Z]{5}|PGRST\d{3})$/.test(String(error?.code??''));
async function freezeRegistryExport(op=captureContext()){
  assertContext(op);if(!canProject('can_export'))throw Object.assign(new Error('当前项目角色没有导出权限'),{freezeOutcome:'not_created'});const key=op.userId+':'+op.project.id;
  if(!frozenRequests.has(key))frozenRequests.set(key,crypto.randomUUID());
  const {data,error}=await sb.rpc('create_registry_export',{p_project_id:op.project.id,p_request_id:frozenRequests.get(key)});
  if(error)throw Object.assign(error,{freezeOutcome:serverRefused(error)?'not_created':'unknown'});assertContext(op);
  const received=message=>Object.assign(new Error(message),data?.snapshot_id?{freezeOutcome:'created',snapshotId:data.snapshot_id}:{freezeOutcome:'unknown'});
  if(!data?.content_text || !data.content_sha256 || await sha256Text(data.content_text)!==data.content_sha256)throw received('冻结版本内容校验失败');
  const content=JSON.parse(data.content_text);if(content.project?.id!==op.project.id)throw received('冻结版本项目不匹配');
  return {...data,content,requestKey:key};
}
// 冻结数据版本写入后不能修改或删除：执行前说明项目、数据范围和“会新增一个版本”，确认后才调用服务器。
// 同一次确认只发一次请求（按钮占用期间不再响应）；网络中断时用同一请求编号重试，服务器不会重复创建。
async function confirmFreeze({download=false}={}){
  if(!requireProjectCapability('can_export'))return;
  if(!selectedProject)return toast('请先选择项目');
  if(download&&typeof JSZip==='undefined')return toast('打包组件未加载，请刷新后重试');
  const btn=download?el.btnPaperPack:el.btnCreateSnapshot;
  if(busyButtons.has(btn))return;
  const op=captureContext();
  await loadOverview(op);
  if(!currentContext(op))return;
  const o=projectOverview&&projectOverview.project_id===op.project.id?projectOverview:null;
  const empty=o&&Number(o.n_patients)===0;
  const scope=o?`基线 ${escapeHtml(o.n_patients)} 例、随访 ${escapeHtml(o.n_visits)} 条`:'人数暂时读取失败，以确认时服务器上的数据为准';
  const modal=openModal({id:'freezeConfirm',title:download?'创建冻结版本并导出分析包':'冻结当前数据版本',html:`<p>项目：<b>${escapeHtml(op.project.name)}</b>（中心代码 ${escapeHtml(op.project.center_code||'—')}）</p>
<p>将冻结的数据：本项目当前的全部记录——${scope}，以及化验、用药、基因变异、终点事件、肾活检记录、影像记录、自定义入组字段、移植扩展表和数据质控问题，按服务器上同一时刻的数据保存。</p>
<ul class="small">
<li>确认后会在本项目<b>新增一个冻结数据版本</b>（快照编号 KS-…），内容与 SHA-256 校验值永久保存，<b>不能修改或删除</b>。冻结不影响之后的录入和更正。</li>
${download?'<li>随后下载基于这个版本的分析包 ZIP（数据表、质控报告、分析脚本和文件校验值）。</li>':'<li>只保存版本，不下载文件；之后可在“数据快照”列表中下载分析包或冻结数据。</li>'}
</ul>
<p class="muted small">只想重新下载已有版本：在“数据快照”列表中点该版本的“下载分析包”或“下载冻结数据（JSON）”，不会新增版本。</p>
${empty?'<p class="fu-warn-line small" id="fzEmpty">本项目还没有患者记录，冻结版本会是空的，不能创建。请先录入或导入患者。</p>':''}
<div class="btnbar"><button type="button" class="btn primary" id="fzConfirm"${empty?' disabled':''}>${download?'创建冻结版本并下载分析包':'创建冻结版本'}</button><button type="button" class="btn" data-modal-close>取消</button></div>`});
  // 执行期间确认框保持打开、按钮停用（双击的第二下不会落到页面上），完成后关闭并在“数据快照”区显示结果。
  modal.q('#fzConfirm')?.addEventListener('click',async event=>{
    const confirmBtn=event.currentTarget;
    if(confirmBtn.disabled||busyButtons.has(btn))return;
    confirmBtn.disabled=true;confirmBtn.textContent=download?'正在创建冻结版本并生成分析包…':'正在创建冻结版本…';modal.overlay.dataset.busy='1';
    try{await runFreeze(op,{download,btn});}
    finally{delete modal.overlay.dataset.busy;modal.close();}
  });
}
function frozenSummary(frozen){
  const tables=frozen?.content?.tables||{},n=t=>Array.isArray(tables[t])?tables[t].length:0;
  const at=frozen?.content?.captured_at?formatLocalDateTime(frozen.content.captured_at):'';
  return `${at?`冻结于 ${at}，`:''}基线 ${n('patients_baseline')} 例、随访 ${n('visits_long')} 条，SHA-256 ${String(frozen?.content_sha256||'')}`;
}
function freezeFailureText(e){
  const reason=registryErrorMessage(e).replace(/。$/,'');
  if(e?.freezeOutcome==='not_created')return `没有创建冻结版本：${reason}。可以重试。`;
  if(e?.freezeOutcome==='created')return `冻结版本 ${e.snapshotId} 已创建，但收到的内容没有通过校验（${reason}）。请在下方列表中点该版本的“下载分析包”重新读取，不会再新增版本。`;
  return '无法确认冻结版本是否已创建：网络中断或服务器没有返回结果。已刷新下方“数据快照”列表：出现了新的版本就不要再创建；没有出现时在本页直接重试，重试沿用同一请求编号，服务器不会重复创建。刷新整个页面后再重试，可能多出一个版本。';
}
function showFreezeResult(result){
  if(!el.snapshotOut)return;
  if(!result){el.snapshotOut.style.display='none';el.snapshotOut.textContent='';delete el.snapshotOut.dataset.tone;return;}
  el.snapshotOut.style.display='block';el.snapshotOut.textContent=result.text;el.snapshotOut.dataset.tone=result.tone;
  // 完整 SHA-256 供论文或伦理材料引用：给一个复制按钮，避免手抄 64 位出错。
  if(result.sha256){
    const copy=document.createElement('button');copy.type='button';copy.className='btn small';copy.style.marginLeft='8px';copy.textContent='复制 SHA-256';
    copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(result.sha256);copy.textContent='已复制';}catch{copy.textContent='复制失败，请手动选中';}});
    el.snapshotOut.append(' ',copy);
  }
  if(result.tone==='error')toast(result.text);
}
async function runFreeze(op,{download,btn}){
  setBusy(btn,true);showFreezeResult(null);
  let frozen=null;
  try{frozen=await freezeRegistryExport(op);frozenRequests.delete(frozen.requestKey);}
  catch(e){
    setBusy(btn,false);
    if(currentContext(op)){showFreezeResult({tone:'error',text:freezeFailureText(e)});await loadSnapshots();}
    return;
  }
  const info=frozenSummary(frozen);
  try{
    if(download){
      const {filename}=await buildAndDownloadPack(op,frozen,{source:'new_snapshot'});
      showFreezeResult({tone:'ok',sha256:frozen.content_sha256,text:`已创建冻结版本 ${frozen.snapshot_id}（${info}），分析包已下载：${filename}。`});
    }else{
      showFreezeResult({tone:'ok',sha256:frozen.content_sha256,text:`已创建冻结版本 ${frozen.snapshot_id}（${info}）。可在下方列表中下载分析包或冻结数据。`});
    }
  }catch(e){
    if(currentContext(op))showFreezeResult({tone:'error',text:`冻结版本 ${frozen.snapshot_id} 已创建（${info}），但分析包生成失败：${registryErrorMessage(e)}。请在下方列表中点该版本的“下载分析包”重试，不会再新增版本。`});
  }finally{
    setBusy(btn,false);
    if(currentContext(op))await loadSnapshots();
  }
}
// 已有冻结版本重新生成分析包：只读取，不新增版本。
async function downloadPackForSnapshot(id){
  if(!requireProjectCapability('can_export'))return;
  if(typeof JSZip==='undefined')return toast('打包组件未加载，请刷新后重试');
  if(busyButtons.size)return toast('正在处理，请稍候');
  const op=captureContext(),marker={dataset:{},textContent:'下载分析包'};setBusy(marker,true);
  try{
    const {data,error}=await sb.rpc('get_registry_export',{p_snapshot_id:id});if(error)throw error;assertContext(op);
    if(!data?.content_text)throw new Error('这是旧的元数据记录，没有可恢复的数据内容');
    if(await sha256Text(data.content_text)!==data.content_sha256)throw new Error('内容校验失败，已停止下载');
    const content=JSON.parse(data.content_text);if(content.project?.id!==op.project.id)throw new Error('冻结版本项目不匹配');
    const frozen={...data,content};
    const {filename}=await buildAndDownloadPack(op,frozen,{source:'existing_snapshot'});
    showFreezeResult({tone:'ok',text:`已下载冻结版本 ${data.snapshot_id} 的分析包（${frozenSummary(frozen)}）：${filename}。没有新增版本。`});
  }catch(e){if(currentContext(op))showFreezeResult({tone:'error',text:`下载失败：${registryErrorMessage(e)}。没有新增版本。`});}
  finally{setBusy(marker,false);}
}
function citationText(id,date){return `Frozen dataset ${id}, created ${String(date||'').slice(0,10)}; verify content with its SHA-256 manifest.`;}
async function downloadFrozenVersion(id){
  if(!requireProjectCapability('can_export'))return;
  const op=captureContext();try{const {data,error}=await sb.rpc('get_registry_export',{p_snapshot_id:id});if(error)throw error;assertContext(op);
    if(!data?.content_text)throw new Error('这是旧的元数据记录，没有可恢复的数据内容');
    if(await sha256Text(data.content_text)!==data.content_sha256)throw new Error('内容校验失败，已停止下载');assertContext(op);
    downloadText(`registry_frozen_${data.snapshot_id}.json`,data.content_text,'application/json;charset=utf-8');
    downloadText(`registry_frozen_${data.snapshot_id}_sha256.txt`,data.content_sha256+`  registry_frozen_${data.snapshot_id}.json\n`);
  }catch(e){toast('下载失败：'+registryErrorMessage(e));}
}
async function lockSnapshot(id){
  toast('旧批次说明不能转换为历史冻结数据。请点击“冻结当前数据版本（不下载）”生成真实不可变版本。');
}
async function loadSnapshots(){
  if(!selectedProject||!el.snapshotsList)return;if(!canProject('can_export')){el.snapshotsList.textContent='当前角色无导出权限；请联系项目负责人。';return;}const op=captureContext();
  const {data,error}=await sb.rpc('list_project_snapshots',{p_project_id:op.project.id});if(!currentContext(op))return;
  if(error){el.snapshotsList.textContent='数据快照列表读取失败：'+registryErrorMessage(error);return;}
  if(!data?.length){el.snapshotsList.textContent='暂无数据快照。';return;}
  el.snapshotsList.innerHTML=`<p class="muted small">冻结数据版本可随时重新下载，都不会新增版本：“下载分析包”用冻结时的数据和当前的分析脚本生成 ZIP；“下载冻结数据（JSON）”是冻结时的原始内容和校验值。早期元数据记录只有说明与数量。</p><table class="table"><thead><tr><th>快照编号</th><th>冻结时间</th><th>记录数</th><th>类型</th><th>操作</th></tr></thead><tbody>${data.map(r=>{const frozen=String(r.notes||'').includes('frozen_export_v2');const empty=frozen&&Number(r.n_patients)===0;return `<tr data-snapshot-code="${escapeHtml(r.snapshot_id)}"><td>${escapeHtml(r.snapshot_id)}</td><td>${escapeHtml(formatLocalDateTime(r.created_at))}</td><td>${r.n_patients==null?'—':`基线 ${escapeHtml(r.n_patients)} 例 · 随访 ${escapeHtml(r.n_visits??0)} 条`}${empty?'<div class="fu-warn-line small" data-empty-snapshot>空快照（0 例），不要用于分析</div>':''}</td><td>${frozen?`冻结数据版本${r.schema_version?`（${escapeHtml(r.schema_version)}）`:''}`:'早期元数据记录'}</td><td>${frozen?`<button class="btn small" data-pack-id="${escapeHtml(r.id)}">下载分析包</button> <button class="btn small" data-frozen-id="${escapeHtml(r.id)}">下载冻结数据（JSON）</button>`:'没有保存数据内容'}</td></tr>`;}).join('')}</tbody></table>`;
  qsa('[data-pack-id]',el.snapshotsList).forEach(b=>b.addEventListener('click',()=>downloadPackForSnapshot(b.dataset.packId)));
  qsa('[data-frozen-id]',el.snapshotsList).forEach(b=>b.addEventListener('click',()=>downloadFrozenVersion(b.dataset.frozenId)));
}

const SEVERITY_LABEL={critical:'严重',warning:'警告',info:'提示'};
const ISSUE_RECORD_LABELS={visit:'随访',lab:'化验',baseline:'基线',event:'终点事件',medication:'用药'};
let issuePage=0;
let issueLoadSeq=0;
const AUDIT_ACTIONS={export_csv:'导出表格',paper_package:'下载分析包',snapshot_lock:'冻结数据版本',member_add:'添加协作成员',member_remove:'移除协作成员',member_role:'修改成员角色'};
let auditTicket=0;
function invalidateAudit(message){
  auditTicket++;
  if(el.auditList){el.auditList.textContent=message;delete el.auditList.dataset.ownerView;}
}
// Use the actor in the recorded event. A display name can change and is never a historical role.
async function describeActors(op,ids){
  const labels=new Map();
  const distinct=[...new Set(ids.filter(id=>typeof id==='string'&&id.trim()))];
  let roster=null;
  if(distinct.length&&currentContext(op)&&canManageProject()&&canProject('can_manage_members')){
    try{
      const {data,error}=await sb.rpc('list_project_members',{p_project_id:op.project.id});
      if(!error&&Array.isArray(data)&&data.some(m=>m.user_id===op.userId&&m.is_owner===true)){
        roster=new Map(data.map(m=>[m.user_id,String(m.display_name||'').trim()]));
      }
    }catch{/* Still identify the recorded actor without substituting an email or the reader. */}
  }
  await Promise.all(distinct.map(async id=>{
    const tag=(await sha256Text('registry/member/v1/'+op.project.id+'/'+id)).slice(0,12).toUpperCase();
    labels.set(id,tag);
  }));
  return id=>{
    const tag=labels.get(id);
    if(!tag)return '<span class="muted">未记录</span>';
    const names=canManageProject()?roster:null;
    const name=names?.get(id);
    const label=id===op.userId?(name?name+'（本人）':'本人'):
      name||(names&&!names.has(id)?'历史成员':names?'项目成员':'成员');
    return '<span style="display:inline-grid;gap:3px;min-width:112px;overflow-wrap:anywhere">'+escapeHtml(label)+
      '<small class="muted" style="font-variant-numeric:tabular-nums">#'+tag+'</small></span>';
  };
}

async function loadAudit(){
  if(!selectedProject||!el.auditList)return;
  if(!canProject('can_read')){invalidateAudit('请先选择有权查看的项目。');return;}
  const ticket=++auditTicket;
  const op=captureContext();
  el.auditList.textContent='正在读取修改记录…';
  try{
    const [ops, fields]=await Promise.all([
      sb.from('audit_log').select('id,action,created_at,actor_uid,snapshot_id,details').eq('project_id',op.project.id).order('created_at',{ascending:false}).limit(80),
      sb.from('field_audit_log').select('id,patient_code,table_name,field_name,old_value,new_value,change_reason,changed_at,changed_by').eq('project_id',op.project.id).order('changed_at',{ascending:false}).limit(80),
    ]);
    if(!currentContext(op))return;
    if(ops.error)throw ops.error;
    if(fields.error)throw fields.error;
    const actor=await describeActors(op,[...(ops.data||[]).map(r=>r.actor_uid),...(fields.data||[]).map(r=>r.changed_by)]);
    if(!currentContext(op)||ticket!==auditTicket||!canProject('can_read'))return;
    const opRows=(ops.data||[]).map(r=>`<tr><td>${escapeHtml(formatLocalDateTime(r.created_at))}</td><td>${actor(r.actor_uid)}</td><td>${escapeHtml(AUDIT_ACTIONS[r.action]||r.action||'')}</td><td>${escapeHtml(r.snapshot_id||'')}</td><td class="muted small">${escapeHtml(r.details?JSON.stringify(r.details).slice(0,180):'')}</td></tr>`);
    const fieldRows=(fields.data||[]).map(r=>`<tr><td>${escapeHtml(formatLocalDateTime(r.changed_at))}</td><td>${actor(r.changed_by)}</td><td>${escapeHtml(r.patient_code||'')}</td><td>${escapeHtml(fieldLabel(r.field_name)||r.field_name||'')}</td><td>${escapeHtml(r.old_value??'空')} → ${escapeHtml(r.new_value??'空')}</td><td>${escapeHtml(r.change_reason||'')}</td></tr>`);
    el.auditList.dataset.ownerView=canManageProject()?'1':'0';
    el.auditList.innerHTML=`<h3 class="fu-h3">操作记录</h3>${opRows.length?`<div style="overflow:auto"><table class="table"><thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>快照</th><th>说明</th></tr></thead><tbody>${opRows.join('')}</tbody></table></div>`:'<p class="muted small">暂无操作记录。</p>'}<h3 class="fu-h3">字段修改</h3>${fieldRows.length?`<div style="overflow:auto"><table class="table"><thead><tr><th>时间</th><th>更正人</th><th>研究编号</th><th>字段</th><th>修改</th><th>原因</th></tr></thead><tbody>${fieldRows.join('')}</tbody></table></div>`:'<p class="muted small">暂无字段修改记录。</p>'}`;
  }catch(e){if(currentContext(op)&&ticket===auditTicket)el.auditList.textContent='修改记录读取失败：'+registryErrorMessage(e);}
}
async function loadIssueSummary(){
  qc13?.invalidate();
  if(!selectedProject||!el.issueSummary)return;const op=captureContext();
  const {data,error}=await sb.rpc('get_issue_summary',{p_project_id:op.project.id});if(!currentContext(op))return;
  if(error||!data){el.issueSummary.textContent='质控状态读取失败，请刷新重试；当前不能判断是否存在问题。';return;}
  el.issueSummary.textContent=`待处理的数据质控问题 ${Number(data.total_open||0)+Number(data.total_in_prog||0)} 条；已修正 ${data.total_resolved||0} 条；接受不修复 ${data.total_wontfix||0} 条（接受不修复不代表原始数据已更正）。`;
}
async function recheckVisitQuality(){
  if(!selectedProject)return;const op=captureContext();
  if(!await confirmInPage('按当前质控规则检查本项目已有的全部随访：缺项、超出常见范围、无法计算 eGFR 等会生成质控问题，已符合的自动关闭。不会修改任何随访数据；已选择“接受不修复”的问题保持关闭。本次检查会写入操作记录。',{title:'重新检查已有随访',confirmLabel:'开始检查'}))return;
  const btn=qs('#btnRecheckIssues');if(btn)btn.disabled=true;
  try{
    const {data,error}=await sb.rpc('recheck_visit_quality',{p_project_id:op.project.id});
    if(error)throw error;
    if(!currentContext(op))return;
    toast(`已检查 ${data?.visits??0} 条随访，未解决的随访质控问题由 ${data?.open_before??0} 条变为 ${data?.open_after??0} 条。`);
    await Promise.all([loadIssueSummary(),loadIssues(0),loadOverview(op)]);
  }catch(e){if(currentContext(op))toast('重新检查失败：'+registryErrorMessage(e));}
  finally{if(btn)btn.disabled=false;}
}

async function loadIssues(page=0){
  if(!selectedProject||!el.issueList)return;const op=captureContext();const seq=++issueLoadSeq;issuePage=Number.isInteger(page)?page:0;const requestedPage=issuePage;
  el.issueList.textContent='正在读取全部质控记录…';
  try{
    const all=await readAllRows(sb,'data_issues',op.project.id,()=>assertContext(op));
    const rows=all.filter(r=>!['RESOLVED','WONT_FIX'].includes(r.status)).sort((a,b)=>({critical:0,warning:1,info:2}[a.severity]-{critical:0,warning:1,info:2}[b.severity])||String(b.created_at).localeCompare(a.created_at));
    if(seq!==issueLoadSeq||requestedPage!==issuePage)return;
    if(!rows.length){el.issueList.textContent='当前没有未解决的数据质控问题。仍需按研究方案核对数据来源与单位。';return;}
    const pages=Math.ceil(rows.length/50);issuePage=Math.min(issuePage,pages-1);const visible=rows.slice(issuePage*50,issuePage*50+50);
    el.issueList.innerHTML=`<p>未解决共 ${rows.length} 条，第 ${issuePage+1}/${pages} 页</p><table class="table"><thead><tr><th>等级</th><th>研究编号</th><th>问题与说明</th><th>操作</th></tr></thead><tbody>${visible.map(r=>`<tr><td>${escapeHtml(SEVERITY_LABEL[r.severity]||r.severity)}</td><td>${escapeHtml(r.patient_code)}</td><td title="规则编号：${escapeHtml(r.rule_code)}">${escapeHtml(ISSUE_RECORD_LABELS[r.record_type]||'')}${ISSUE_RECORD_LABELS[r.record_type]?'：':''}${escapeHtml(r.message??'')}</td><td><button class="btn small" data-project-capability="can_write" data-correct-id="${escapeHtml(r.id)}">核对原记录</button><button class="btn small" data-project-capability="can_write" data-wontfix-id="${escapeHtml(r.id)}">接受不修复</button></td></tr>`).join('')}</tbody></table><div class="btnbar"><button class="btn" id="issuePrev" ${issuePage===0?'disabled':''}>上一页</button><button class="btn" id="issueNext" ${issuePage===pages-1?'disabled':''}>下一页</button></div>`;
    applyProjectAccess();
    qs('#issuePrev',el.issueList)?.addEventListener('click',()=>loadIssues(issuePage-1));qs('#issueNext',el.issueList)?.addEventListener('click',()=>loadIssues(issuePage+1));
    qsa('[data-correct-id]',el.issueList).forEach(b=>b.addEventListener('click',async()=>{if(!currentContext(op))return;const r=visible.find(x=>x.id===b.dataset.correctId),table=({visit:'visits_long',lab:'labs_long',baseline:'patients_baseline'})[r.record_type];if(!table)return toast('该记录类型需由负责人按原始资料核对；当前不支持自动更正。');
      let id=r.record_id;if(!id&&table==='patients_baseline'){const p=patients.find(p=>p.patient_code===r.patient_code);id=p?.id;}if(!id)return toast('尚无可更正的原始记录，请先按研究编号补录并重新校验。');await openRecordEditor(table,id);
    }));
    qsa('[data-wontfix-id]',el.issueList).forEach(b=>b.addEventListener('click',async()=>{if(!requireProjectCapability('can_write'))return;const reason=prompt('请说明经核对接受此问题的理由。原始数据不会被自动更正：');if(!reason?.trim())return;
      setBusy(b,true);try{assertContext(op);const {error}=await sb.rpc('close_issue_wont_fix',{p_issue_id:b.dataset.wontfixId,p_resolution:reason.trim()});if(error)throw error;assertContext(op);await Promise.all([loadIssues(issuePage),loadIssueSummary(),loadOverview(op)]);}catch(e){toast('处理失败：'+registryErrorMessage(e));}finally{setBusy(b,false);}
    }));
  }catch(e){if(currentContext(op))el.issueList.textContent='数据质控问题读取失败：'+registryErrorMessage(e);}
}
const EDIT_FIELDS={
  patients_baseline:['sex','birth_year','baseline_date','baseline_scr','baseline_upcr','biopsy_date','oxford_m','oxford_e','oxford_s','oxford_t','oxford_c','ln_biopsy_date','ln_class','ln_activity_index','ln_chronicity_index','ln_podocytopathy','c3g_biopsy_date','c3g_if_c3_dominant','c3g_em_pattern','c3g_crescent_pct','c3g_paraprotein','treatment_arm','randomization_id','randomization_date'],
  visits_long:['visit_date','sbp','dbp','scr_umol_l','upcr','height_cm','weight_kg','notes'],
  labs_long:['lab_date','lab_test_code','value_raw','unit_symbol']
};
const EDIT_LABELS={sex:'性别',birth_year:'出生年份',baseline_date:'基线日期',baseline_scr:'基线血肌酐（μmol/L）',baseline_upcr:'基线尿蛋白肌酐比（原始化验值）',visit_date:'随访日期',sbp:'收缩压（mmHg）',dbp:'舒张压（mmHg）',scr_umol_l:'血肌酐（μmol/L）',upcr:'尿蛋白肌酐比（mg/g）',notes:'备注（不含身份信息）',lab_date:'化验日期',lab_test_code:'化验项目',value_raw:'原始化验值',unit_symbol:'原始化验单位',biopsy_date:'肾穿日期',oxford_m:'牛津分型 M（系膜细胞增生）',oxford_e:'牛津分型 E（内皮细胞增生）',oxford_s:'牛津分型 S（节段硬化）',oxford_t:'牛津分型 T（小管萎缩/间质纤维化）',oxford_c:'牛津分型 C（新月体）',ln_biopsy_date:'狼疮肾炎肾穿日期',ln_class:'狼疮肾炎病理分型',ln_activity_index:'狼疮肾炎活动指数',ln_chronicity_index:'狼疮肾炎慢性指数',ln_podocytopathy:'足细胞病变',c3g_biopsy_date:'C3 肾小球病肾穿日期',c3g_if_c3_dominant:'免疫荧光 C3 优势',c3g_em_pattern:'C3 肾小球病电镜分型',c3g_crescent_pct:'新月体比例（%）',c3g_paraprotein:'单克隆免疫球蛋白筛查',height_cm:'身高（cm）',weight_kg:'体重（kg）',treatment_arm:'研究分组',randomization_id:'分组记录编号',randomization_date:'分组日期'};
const EDITOR_CHOICES={
  sex:[['','未填（eGFR 需要性别）'],['M','男'],['F','女']],
  oxford_m:[['','未填'],['0','M0 无系膜细胞增生'],['1','M1 系膜细胞增生']],
  oxford_e:[['','未填'],['0','E0 无内皮细胞增生'],['1','E1 内皮细胞增生']],
  oxford_s:[['','未填'],['0','S0 无节段硬化'],['1','S1 节段硬化']],
  oxford_t:[['','未填'],['0','T0 小管萎缩/间质纤维化 ≤25%'],['1','T1 26%–50%'],['2','T2 >50%']],
  oxford_c:[['','未填'],['0','C0 无新月体'],['1','C1 新月体 <25%'],['2','C2 新月体 ≥25%']],
  ln_podocytopathy:[['','未填'],['true','是'],['false','否']],
  c3g_if_c3_dominant:[['','未填'],['true','是'],['false','否']],
  c3g_em_pattern:[['','未填'],['C3GN','C3 肾小球肾炎'],['DDD','致密物沉积病'],['unclassified','未能分型']],
  c3g_paraprotein:[['','未填'],['negative','阴性'],['positive','阳性'],['not_tested','未查']],
};
function editorControlHtml(key){
  const label=EDIT_LABELS[key]||fieldLabel(key);
  if(key==='notes')return '<div><label for="edit_notes">'+escapeHtml(label)+'</label><textarea id="edit_notes" data-field="notes" rows="3" style="width:100%"></textarea></div>';
  const choices=EDITOR_CHOICES[key];
  if(choices)return `<div><label for="edit_${key}">${escapeHtml(label)}</label><select id="edit_${key}" data-field="${key}">${choices.map(([value,text])=>`<option value="${escapeHtml(value)}">${escapeHtml(text)}</option>`).join('')}</select></div>`;
  const kind=key.endsWith('_date')?'date':EDIT_NUMBERS.has(key)?'number':'text';
  return `<div><label for="edit_${key}">${escapeHtml(label)}</label><input id="edit_${key}" data-field="${key}" type="${kind}" ${EDIT_NUMBERS.has(key)?'step="any"':''}/></div>`;
}
const EDIT_NUMBERS=new Set(['birth_year','baseline_scr','baseline_upcr','oxford_m','oxford_e','oxford_s','oxford_t','oxford_c','ln_activity_index','ln_chronicity_index','c3g_crescent_pct','sbp','dbp','scr_umol_l','upcr','height_cm','value_raw']);
// 更正时的数值范围，与数据库约束一致（数据库仍是最终校验）。血肌酐另按 creatinineUmol 检查并提示单位。
const EDIT_LIMITS={birth_year:{integer:true,min:1900,max:Number(researchToday().slice(0,4))},oxford_m:{integer:true,min:0,max:1},oxford_e:{integer:true,min:0,max:1},oxford_s:{integer:true,min:0,max:1},oxford_t:{integer:true,min:0,max:2},oxford_c:{integer:true,min:0,max:2},ln_activity_index:{min:0,max:24},ln_chronicity_index:{min:0,max:12},c3g_crescent_pct:{min:0,max:100},sbp:CLINICAL_LIMITS.sbp,dbp:CLINICAL_LIMITS.dbp,upcr:CLINICAL_LIMITS.upcr,height_cm:CLINICAL_LIMITS.height_cm,baseline_upcr:{min:0}};
async function openVisitHistory(patientCode,stillCurrent=null){
  const op=captureContext();
  try{
    const rows=await readAllRows(sb,'visits_long',op.project.id,()=>assertContext(op),500,{patient_code:patientCode});if(stillCurrent&&!stillCurrent())return;
    rows.sort((a,b)=>String(b.visit_date).localeCompare(String(a.visit_date)));assertContext(op);
    const overlay=document.createElement('div');overlay.dataset.registryModal='history';overlay.style.cssText='position:fixed;inset:0;background:#102d46aa;z-index:8900;display:grid;place-items:center;padding:16px';
    let page=0;const render=()=>{
      const pages=Math.max(1,Math.ceil(rows.length/30));
      overlay.innerHTML=`<section role="dialog" aria-modal="true" aria-labelledby="historyTitle" style="background:white;color:#102d46;padding:24px;border-radius:16px;max-width:900px;width:100%;max-height:90vh;overflow:auto"><h2 id="historyTitle">随访记录 · ${escapeHtml(patientCode)}</h2><p>${escapeHtml(op.project.name)} · 共 ${rows.length} 条，第 ${page+1}/${pages} 页。请对照原始资料更正，所有更正均需说明原因。</p><div style="overflow:auto"><table class="table"><thead><tr><th>随访日期</th><th>血压 mmHg</th><th>血肌酐 μmol/L</th><th>UPCR mg/g</th><th>身高 cm</th><th>eGFR</th><th>来源</th><th></th></tr></thead><tbody>${rows.slice(page*30,(page+1)*30).map(r=>`<tr><td>${escapeHtml(r.visit_date)}</td><td>${escapeHtml(r.sbp??'—')}/${escapeHtml(r.dbp??'—')}</td><td>${escapeHtml(r.scr_umol_l??'—')}</td><td>${escapeHtml(r.upcr??'—')}</td><td>${escapeHtml(r.height_cm??'—')}</td><td>${escapeHtml(r.egfr??'—')}</td><td>${(()=>{const source=visitSourceLabel(r);return `<span class="fu-badge tone-${source.tone}">${escapeHtml(source.label)}</span>`;})()}</td><td><button class="btn small" data-project-capability="can_write" data-visit-id="${escapeHtml(r.id)}">核对 / 更正</button>${visitSourceLabel(r).pending?`<button class="btn small" data-project-capability="can_write" data-review-id="${escapeHtml(r.id)}">标为已核对</button>`:''}</td></tr>`).join('')}</tbody></table></div>${!rows.length?'<p>尚无随访记录。</p>':''}<div class="btnbar"><button class="btn primary" data-project-capability="can_write" data-history-entry>为该患者录入随访</button><button class="btn" data-project-capability="can_write" data-history-baseline>核对 / 更正基线</button><button class="btn" data-history-prev ${page===0?'disabled':''}>上一页</button><button class="btn" data-history-next ${page===pages-1?'disabled':''}>下一页</button><button class="btn" data-history-close>关闭</button></div></section>`;
      overlay.querySelector('[data-history-close]').addEventListener('click',()=>overlay.remove());
      overlay.querySelector('[data-history-entry]').addEventListener('click',()=>{overlay.remove();followupDialogs.openVisitEntry(patientCode);});
      overlay.querySelector('[data-history-baseline]').addEventListener('click',()=>{const id=patients.find(p=>p.patient_code===patientCode)?.patient_id;if(!id)return toast('未找到该患者的基线记录，请刷新看板后重试。');overlay.remove();openRecordEditor('patients_baseline',id);});
      overlay.querySelector('[data-history-prev]').addEventListener('click',()=>{page--;render();applyProjectAccess();});overlay.querySelector('[data-history-next]').addEventListener('click',()=>{page++;render();applyProjectAccess();});
      overlay.querySelectorAll('[data-visit-id]').forEach(b=>b.addEventListener('click',()=>{overlay.remove();openRecordEditor('visits_long',b.dataset.visitId);}));
      overlay.querySelectorAll('[data-review-id]').forEach(b=>b.addEventListener('click',async()=>{
        if(!await confirmInPage('确认这条由患者经随访链接提交的记录已对照原始资料核对？不会修改血压、血肌酐或尿蛋白数值。',{title:'标为已核对',confirmLabel:'标为已核对'}))return;
        try{
          assertContext(op);
          const {error}=await sb.rpc('mark_patient_visit_reviewed',{p_project_id:op.project.id,p_visit_id:b.dataset.reviewId});
          if(error)throw error;assertContext(op);qc13?.invalidate();
          const row=rows.find(x=>x.id===b.dataset.reviewId);if(row)row.staff_reviewed_at=new Date().toISOString();
          render();applyProjectAccess();toast('已标为核对。');
        }catch(e){toast('未能标为已核对：'+registryErrorMessage(e));}
      }));
    };render();document.body.appendChild(overlay);applyProjectAccess();
  }catch(e){toast('随访记录读取失败：'+registryErrorMessage(e));}
}

async function openRecordEditor(table,id,fromAssistant=null){
  if(!requireProjectCapability('can_write'))return;
  if(!EDIT_FIELDS[table]||!selectedProject)return;const op=captureContext();
  if(busyButtons.size)return toast('请先完成当前保存或导出');
  try{
    const {data:loaded,error}=await sb.from(table).select('*').eq('project_id',op.project.id).eq('id',id).single();if(error)throw error;assertContext(op);
    let record=loaded; // 冲突后选择“保留我的修改”时换成现在的记录，作为新的核对基准
    if(fromAssistant){
      if(!fromAssistant.stillCurrent())return;
      fromAssistant.guard();
      if(table!=='visits_long'||Object.keys(fromAssistant.row).some(k=>fromAssistant.row[k]!==record[k])){
        fromAssistant.invalidate();return toast('原记录已变化，已清除旧核对结果，请重新核对。');
      }
    }
    if(table==='labs_long'&&!record.lab_test_code)return toast('此记录使用旧自定义化验格式。请先联系负责人确认目录映射，不能按标准化化验直接覆盖。');
    const overlay=document.createElement('div');overlay.dataset.registryModal='editor';overlay.style.cssText='position:fixed;inset:0;background:#102d46bb;z-index:9000;display:grid;place-items:center;padding:16px';
    const openedValues=r=>{const o={...r};if(table==='patients_baseline')o.baseline_upcr=baselineEditorValue(r,'baseline_upcr');return o;};
    let original=openedValues(record);
    const storedHintHtml=record=>table==='patients_baseline'
      ?`<p class="muted small" id="editStoredHint">当前保存值：血肌酐 ${record.baseline_scr==null?'空':escapeHtml(record.baseline_scr)+' μmol/L'}；尿蛋白肌酐比 ${record.baseline_upcr==null?'空':escapeHtml(record.baseline_upcr)+' mg/g'}${record.baseline_upcr_raw!=null?`（原始化验值 ${escapeHtml(record.baseline_upcr_raw)} ${escapeHtml(record.baseline_upcr_original_unit||'')}）`:''}。性别用于计算 eGFR，未填时请补上。</p>`
      :'';
    const storedHint=storedHintHtml(record);
    overlay.innerHTML=`<section role="dialog" aria-modal="true" aria-labelledby="editTitle" style="background:white;color:#102d46;padding:24px;border-radius:16px;max-width:760px;width:100%;max-height:90vh;overflow:auto"><h2 id="editTitle">核对并更正 · ${escapeHtml(record.patient_code)}</h2><p>${escapeHtml(op.project.name)} · ${escapeHtml(({patients_baseline:'基线记录',visits_long:'随访记录',labs_long:'化验记录'})[table]||'记录')}。研究编号不能修改；更正原因与修改前后的值都会留痕。${table==='patients_baseline'?'知情同意与随访状态不在此处更正，请在看板中该患者的“研究状态”里修改。':''}</p>${storedHint}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px">${EDIT_FIELDS[table].map(editorControlHtml).join('')}</div>${table==='patients_baseline'?`<label for="edit_upcr_unit">基线尿蛋白肌酐比的原始单位（历史未确认的记录请按原始报告核对）</label><select id="edit_upcr_unit"><option value="">未确认</option><option value="mg/g" ${record.baseline_upcr_original_unit==='mg/g'?'selected':''}>mg/g</option><option value="g/g" ${record.baseline_upcr_original_unit==='g/g'?'selected':''}>g/g</option></select>`:''}<label for="editReason">更正原因（必填，3–500 字，不含身份信息）</label><textarea id="editReason" maxlength="500" placeholder="说明原始资料依据及更正原因"></textarea><div id="editFeedback" role="status"></div><div class="btnbar"><button class="btn primary" id="editSave">核对变更并保存</button><button class="btn" id="editCancel">取消</button></div></section>`;
    document.body.appendChild(overlay);
    for(const key of EDIT_FIELDS[table]){const input=qs('#edit_'+key,overlay);if(input)input.value=String(baselineEditorValue(record,key)??'');}
    qs('#editCancel',overlay).addEventListener('click',()=>overlay.remove());
    // 他人已修改：保留表单里的填写，列出“你打开时 / 现在 / 你的填写”、最后修改人与最近的修改记录，由使用者选择下一步。
    const editorInputs=()=>qsa('[data-field]',overlay);
    const editedKeys=()=>editorInputs().filter(input=>input.value!==String(original[input.dataset.field]??'').replace(/\r\n?/g,'\n')).map(input=>input.dataset.field);
    const unitSelect=()=>qs('#edit_upcr_unit',overlay);
    function reopenFresh(){
      if(!currentContext(op)||!overlay.isConnected)return;
      overlay.remove();
      void openRecordEditor(table,id);
    }
    async function showConflict(message,fresh=null){
      const node=qs('#editFeedback',overlay);
      node.className='fu-conflict';node.removeAttribute('style');
      node.textContent=message+' 你的填写仍保留在上方，没有丢失。正在读取现在的记录…';
      if(!fresh){
        try{const {data,error}=await sb.from(table).select('*').eq('project_id',op.project.id).eq('id',id).maybeSingle();if(!error)fresh=data;}catch{/* 读取失败时只给出重新打开的选项 */}
      }
      if(!currentContext(op)||!overlay.isConnected)return;
      if(!fresh||fresh.id!==id||fresh.project_id!==op.project.id){
        node.textContent=message+' 现在读不到这条记录（可能已被删除、撤销导入，或网络中断）。你的填写仍保留在上方；可以先抄下，再关闭后重新查看。';
        const reread=document.createElement('button');
        reread.type='button';reread.className='btn';reread.id='editReload';reread.textContent='放弃填写，重新打开这条记录';
        reread.addEventListener('click',reopenFresh);
        node.append(reread);reread.focus();
        return;
      }
      let history=[];
      try{const {data}=await sb.rpc('get_field_audit',{p_table_name:table,p_record_id:id});history=(Array.isArray(data)?data:[]).filter(r=>EDIT_FIELDS[table].includes(r.field_name)||String(r.field_name).startsWith('baseline_upcr')).slice(0,8);}catch{/* 修改记录读取失败时仍显示现在的值 */}
      const actor=await describeActors(op,[fresh.updated_by,...history.map(r=>r.changed_by)]);
      if(!currentContext(op)||!overlay.isConnected)return;
      const now=openedValues(fresh),edited=editedKeys();
      const show=v=>v==null||v===''?'空':String(v);
      const keys=EDIT_FIELDS[table].filter(k=>String(original[k]??'')!==String(now[k]??'')||edited.includes(k));
      const unitChanged=table==='patients_baseline'&&(record.baseline_upcr_original_unit||'')!==(fresh.baseline_upcr_original_unit||'');
      const rows=keys.map(k=>{
        const theirs=String(original[k]??'')!==String(now[k]??''),mine=edited.includes(k);
        const draft=qs('#edit_'+k,overlay)?.value;
        return `<tr${theirs?' class="fu-conflict-changed"':''}><th scope="row">${escapeHtml(EDIT_LABELS[k]||k)}</th><td>${escapeHtml(show(original[k]))}</td><td>${escapeHtml(show(now[k]))}${theirs?' <strong>已被修改</strong>':''}</td><td>${mine?escapeHtml(show(draft))+(theirs?' <strong>双方都改了，请核对</strong>':''):'<span class="muted">未改</span>'}</td></tr>`;
      }).join('')+(unitChanged?`<tr class="fu-conflict-changed"><th scope="row">尿蛋白肌酐比原始单位</th><td>${escapeHtml(show(record.baseline_upcr_original_unit))}</td><td>${escapeHtml(show(fresh.baseline_upcr_original_unit))} <strong>已被修改</strong></td><td>${escapeHtml(show(unitSelect()?.value))}</td></tr>`:'');
      const label=k=>EDIT_LABELS[k]||k;
      node.innerHTML=`<p><strong>${escapeHtml(message)}</strong>你的填写仍保留在上方，没有丢失。</p>
<p>最后修改：${fresh.updated_by?actor(fresh.updated_by):'<span class="muted">未记录</span>'} <span class="muted">${escapeHtml(fresh.updated_at?formatLocalDateTime(fresh.updated_at):'')}</span></p>
${rows?`<div class="fu-table-wrap"><table class="table"><thead><tr><th>项目</th><th>你打开时</th><th>现在</th><th>你的填写</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p>表单中的各项与现在的记录一致（可能只是记录版本更新了）。</p>'}
${history.length?`<p>最近的修改记录：</p><ul>${history.map(r=>`<li>${escapeHtml(formatLocalDateTime(r.changed_at))} · ${actor(r.changed_by)} · ${escapeHtml(label(r.field_name))}：${escapeHtml(show(r.old_value))} → ${escapeHtml(show(r.new_value))}${r.change_reason?` · 原因：${escapeHtml(r.change_reason)}`:''}</li>`).join('')}</ul>`:''}
<p>请选择下一步：</p>
<div class="btnbar"><button type="button" class="btn" id="editUseCurrent">以现在的记录为准，放弃我的修改</button><button type="button" class="btn primary" id="editRebase">保留我的修改，其余按现在的记录</button></div>`;
      qs('#editUseCurrent',node).addEventListener('click',reopenFresh);
      qs('#editRebase',node).addEventListener('click',()=>{
        if(!currentContext(op)||!overlay.isConnected)return;
        // 以现在的记录为新的基准：改过的项目保留填写，没改过的换成现在的值（不会把他人刚改的值改回去）；再次保存时按现在的版本核对。
        const keep=editedKeys(),unit=unitSelect(),keepUnit=unit&&unit.value!==(record.baseline_upcr_original_unit||'');
        for(const input of editorInputs())if(!keep.includes(input.dataset.field))input.value=String(baselineEditorValue(fresh,input.dataset.field)??'');
        if(unit&&!keepUnit)unit.value=fresh.baseline_upcr_original_unit||'';
        record=fresh;original=openedValues(fresh);
        const hint=qs('#editStoredHint',overlay);if(hint)hint.outerHTML=storedHintHtml(fresh);
        delete qs('#editSave',overlay).dataset.blocked;qs('#editSave',overlay).disabled=false;
        node.className='';node.style.cssText='background:#eef6ff;border:1px solid #bfdbfe;border-radius:10px;padding:12px;color:#1e3a5f;line-height:1.6;margin-top:10px';
        node.textContent=keep.length?`已按现在的记录重新核对：你改过的 ${keep.map(label).join('、')} 保留填写，其余项目已换成现在的值。请确认后再点“核对变更并保存”。`:'已换成现在的记录。你没有改动任何项目；如仍需更正，请修改后再保存。';
        qs('#editSave',overlay).focus();
      });
      qs('#editRebase',node).focus();
    }
    qs('#editSave',overlay).addEventListener('click',async()=>{
      const btn=qs('#editSave',overlay),feedback=qs('#editFeedback',overlay);
      if(btn.disabled)return;
      const cancel=qs('#editCancel',overlay);
      let sent=false,acknowledged=false;
      try{
        setBusy(btn,true);feedback.textContent='';feedback.className='';feedback.removeAttribute('style');
        assertContext(op);const reason=qs('#editReason',overlay).value.trim();
        const reasonProblem=correctionReasonError(reason);if(reasonProblem){qs('#editReason',overlay).focus();throw new Error(reasonProblem);}
        const changes={};
        qsa('[data-field]',overlay).forEach(input=>{const key=input.dataset.field,raw=input.value;
          if(raw===String(original[key]??'').replace(/\r\n?/g,'\n'))return;
          const value=key==='notes'?raw:raw.trim();if(value===String(original[key]??''))return;
          const label=(EDIT_LABELS[key]||key).replace(/\s.*$/,'');
          changes[key]=key.endsWith('_date')?strictDate(value,EDIT_LABELS[key]||key)
            :['scr_umol_l','baseline_scr'].includes(key)?creatinineUmol(value,'umol',label)
            :EDIT_NUMBERS.has(key)?finiteNumber(value,label,EDIT_LIMITS[key]||{}):value||null;
          if(['ln_podocytopathy','c3g_if_c3_dominant'].includes(key)&&value){if(!['true','false'].includes(value))throw new Error((EDIT_LABELS[key]||key).replace(/\s.*$/,'')+'须为true或false');changes[key]=value==='true';}
          if(key==='c3g_em_pattern'&&value&&!['C3GN','DDD','unclassified'].includes(value))throw new Error('C3G电镜分型须为 C3GN、DDD 或 unclassified');
          if(key==='c3g_paraprotein'&&value&&!['negative','positive','not_tested'].includes(value))throw new Error('单克隆免疫球蛋白筛查须为 negative、positive 或 not_tested');
        });
        if(changes.notes){assertNoPII(changes.notes,'备注');if([...changes.notes].length>500)throw new Error('备注最多 500 字');}
        if(table==='visits_long'){const sbpValue='sbp'in changes?changes.sbp:record.sbp,dbpValue='dbp'in changes?changes.dbp:record.dbp;if(sbpValue!=null&&dbpValue!=null&&Number(dbpValue)>=Number(sbpValue))throw new Error('舒张压须低于收缩压，请核对是否填反');}
        if(table==='patients_baseline'){
          const unit=qs('#edit_upcr_unit',overlay).value||'';
          if('baseline_upcr'in changes || unit!==(record.baseline_upcr_original_unit||'')){
            const raw=finiteNumber(qs('#edit_baseline_upcr',overlay).value,'UPCR',{min:0});
            changes.baseline_upcr=raw==null?null:normalizeUpcr(raw,unit);changes.baseline_upcr_unit=raw==null?null:'mg/g';changes.baseline_upcr_raw=raw;changes.baseline_upcr_original_unit=raw==null?null:unit;
          }
        }
        if(!Object.keys(changes).length)throw new Error('没有字段发生变化');
        const summary=Object.entries(changes).filter(([k])=>!['baseline_upcr_raw','baseline_upcr_original_unit'].includes(k)).map(([k,v])=>`${EDIT_LABELS[k]||k}：${record[k]??'空'} → ${v??'空'}`).join('\n');
        if(!await confirmInPage('请核对本次变更：\n'+summary+'\n更正原因：'+reason+'\n\n确认保存？',{title:'核对变更',confirmLabel:'保存更正'}))return;
        // Same-browser lock improves feedback. The RPC decides under the row lock.
        async function commitCorrection(){
          assertContext(op);
          if(!overlay.isConnected)return false;
          try{await loadProjectAccess(op)}
          catch(e){
            if(currentContext(op)){
              projectEpoch++;projectAccess=null;projectMembersController?.clear();clearProjectWorkspace();
              selectedProject=null;renderProjects();applyProjectAccess();toast('无法确认权限，已停止保存。');
            }
            throw e;
          }
          assertContext(op);
          if(!canProject('can_write')){btn.dataset.blocked='1';throw Error('当前角色无法更正。')}
          const {data:fresh,error:readError}=await sb.from(table).select('*').eq('project_id',op.project.id).eq('id',id).maybeSingle();
          assertContext(op);
          if(!overlay.isConnected)return false;
          if(!canProject('can_write')){btn.dataset.blocked='1';throw Error('当前角色无法更正。')}
          const fields=['id','project_id','patient_code','updated_at',...EDIT_FIELDS[table]];
          if(table==='patients_baseline')fields.push('baseline_upcr_unit','baseline_upcr_original_unit','baseline_upcr_raw');
          // 三种情况分开说明：读不到（网络或权限，可重试）、记录已不存在、记录已被修改（显示谁改了什么）。
          if(readError){feedback.textContent='未保存：暂时无法读取原记录核实（网络或登录状态问题），本次没有修改。你的填写仍保留，请稍后再点保存。';return false;}
          if(!fresh||fresh.id!==id||fresh.project_id!==op.project.id){
            btn.dataset.blocked='1';qc13?.invalidate();
            showConflict('未保存：这条记录已不存在（可能已被删除或撤销导入）。');return false;
          }
          if(fields.some(k=>record[k]!==fresh[k])){
            btn.dataset.blocked='1';qc13?.invalidate();
            showConflict('未保存：你打开后，这条记录已被其他成员或页面修改。',fresh);return false;
          }
          if(!record.updated_at){
            btn.dataset.blocked='1';qc13?.invalidate();
            feedback.textContent='未保存：缺少记录版本，请重新读取并核对。';return false;
          }
          feedback.textContent='正在保存并重新校验…';
          sent=true;
          const {data,error}=await sb.rpc('correct_registry_record',{p_project_id:op.project.id,p_table:table,p_record_id:id,p_changes:{expected_updated_at:record.updated_at,changes},p_reason:reason});
          assertContext(op);
          if(error&&['stale_registry_record','record_version_required'].includes(error.message)){
            sent=false;btn.dataset.blocked='1';qc13?.invalidate();
            if(error.message==='stale_registry_record')showConflict('未保存：保存的同时，这条记录已被其他成员或页面修改。');
            else feedback.textContent='未保存：记录版本不完整，请刷新工作台后重新核对。';
            return false;
          }
          if(error||!data?.record||data.record.id!==id||data.record.project_id!==op.project.id)throw Error('更正回执待核实');
          acknowledged=true;return true;
        }
        cancel.disabled=true;
        const done=navigator.locks?.request
          ?await navigator.locks.request('ks-registry-correction-v13',{mode:'exclusive',ifAvailable:true},lock=>{
            if(!lock){feedback.textContent='未保存：另一个页面正在更正，请稍后重新核对。';return false}
            return commitCorrection();
          }):await commitCorrection();
        if(!done)return;
        assertContext(op);qc13?.invalidate();overlay.remove();
        invalidateAudit('本项目已有更正，请重新查看修改记录。');
        toast('更正已保存并留痕，请查看重新校验后的数据质控状态');
        await Promise.all([refreshPatientRow(op,record.patient_code),loadOverview(op),loadExtras(),loadIssueSummary(),loadIssues()]);
      }catch(e){
        if(!currentContext(op))return;
        if(acknowledged){toast('更正已保存，列表刷新未完成，请重新读取。');return}
        if(sent){
          btn.dataset.blocked='1';qc13?.invalidate();
          feedback.textContent='保存结果待核实。请先关闭并重新读取原记录，核对修改留痕，勿重复提交。';
        }else feedback.textContent='未保存：'+registryErrorMessage(e);
      }finally{cancel.disabled=false;setBusy(btn,false);}
    });
  }catch(e){if(fromAssistant?.stillCurrent())fromAssistant.invalidate();if(currentContext(op))toast('无法打开记录：'+registryErrorMessage(e));}
}

// 用一个冻结数据版本生成分析包 ZIP 并下载（新建版本后，或从列表重新下载已有版本）。失败时不提供不完整文件。
async function buildAndDownloadPack(op,frozen,{source='new_snapshot'}={}){
  assertContext(op);
  const tables=Object.fromEntries(Object.entries(frozen.content.tables).filter(([t])=>t!=='data_issues').map(([t,rows])=>[t,rows.map(r=>({...r,center_code:frozen.content.project.center_code,module:frozen.content.project.module}))]));
  const issues=frozen.content.tables.data_issues||[];
  const readAsset=async name=>{const r=await fetch('/assets/template/'+name,{cache:'no-cache'});if(!r.ok)throw new Error(`分析模板 ${name} 加载失败 (${r.status})`);const text=await r.text();if(/^\s*<!doctype html/i.test(text))throw new Error(`分析模板 ${name} 返回了网页`);return text;};
  const assetNames=['run_analysis.py','merge_centers.py','requirements.txt','METHODS_TEMPLATE_EN.md','README_PACK.md','protocol_template.json','feasibility_report.py','feasibility_criteria_template.json','time_windows.py','time_windows_template.json','descriptive_summary.py','imaging_metrics.py','time_windows_reignite.json'];
  const assets=await Promise.all(assetNames.map(readAsset));assertContext(op);
  const metaRecord=frozen;
  const zip=new JSZip(),files={},counts={};
  for(const [table,rows] of Object.entries(tables)){
    // 入组字段取值的多选列写成分号分隔的代码；字段定义不是患者记录，不加研究编号列。
    const out=table==='patient_field_values'?rows.map(r=>({...r,value_codes:Array.isArray(r.value_codes)?r.value_codes.join(';'):r.value_codes})):rows;
    const columns=exportColumns(out,table==='project_fields'?PROJECT_FIELD_COLUMNS:[...COMMON_EXPORT_COLUMNS,...(EXPORT_FIELDS[table]||[])]);
    files[`analysis/data/${table}.csv`]='\ufeff'+toCsv(out,columns,{spreadsheetSafe:false});
    files[`excel_safe/${table}.csv`]='\ufeff'+toCsv(out,columns);counts[table]=rows.length;
  }
  files['analysis/run_analysis.py']=assets[0];files['analysis/merge_centers.py']=assets[1];files['analysis/requirements.txt']=assets[2];
  files['analysis/METHODS_TEMPLATE_EN.md']=assets[3];files['analysis/README.md']=assets[4].replaceAll('{{PROJECT_NAME}}',op.project.name).replaceAll('{{EXPORT_DATE}}',fmtDate(new Date()));
  // 研究方案参数模板：示例数值全部标为需 PI 确认，未确认前分析脚本不计算终点。
  files['analysis/protocol_template.json']=assets[5];
  // 可行性统计：按中心计数满足书面筛选条件的患者数，条件文件须经研究团队确认后才会计算。
  files['analysis/feasibility_report.py']=assets[6];files['analysis/feasibility_criteria_template.json']=assets[7];
  // 按活检日对齐的时间窗数据表：时间点与窗口须研究双方确认，未确认时输出文件名带 UNCONFIRMED_。
  files['analysis/time_windows.py']=assets[8];files['analysis/time_windows_template.json']=assets[9];
  // 描述性汇总：按中心统计入组字段、用药类别与结局事件的人数和占比，只输出人数与统计量。
  files['analysis/descriptive_summary.py']=assets[10];
  // 影像指标：htTKV、Mayo 1A–1E 与肾长径，程序计算，须研究者核对；REIGNITE 方案时间窗配置（未确认）。
  files['analysis/imaging_metrics.py']=assets[11];files['analysis/time_windows_reignite.json']=assets[12];
  // JSON preserves exact raw strings/types independently of spreadsheet-safe CSV escaping.
  files['research_data.json']=frozen.content_text;
  files['qc_issues.csv']='\ufeff'+toCsv(issues,exportColumns(issues,['id','project_id','patient_code','record_type','record_id','rule_code','severity','status','message','resolution_note']));
  files['qc_summary.json']=JSON.stringify({...calcQcSummary(tables.visits_long),open_issues:issues.filter(r=>!['RESOLVED','WONT_FIX'].includes(r.status)).length,resolved:issues.filter(r=>r.status==='RESOLVED').length,accepted_without_fix:issues.filter(r=>r.status==='WONT_FIX').length},null,2);
  files['data_dictionary.json']=JSON.stringify({schema_version:frozen.schema_version,identity_key:['project_id','center_code','patient_code'],record_key:'id',baseline_upcr:'Canonical mg/g only if baseline_upcr_unit is mg/g. Historical missing units require review; do not infer scale.',baseline_scr:'umol/L',visits:{scr_umol_l:'umol/L',upcr:'mg/g',egfr:'Derived per egfr_formula_version; verify provenance'},labs:'Raw value/unit and standard value/unit are separate columns.',missing:'null/empty = unknown or not collected; zero is a value.',csv:'analysis/data CSV preserves exact text for scripts. Use excel_safe CSV when opening in spreadsheets. research_data.json is the exact frozen server content.',patients_baseline_study_status:{consent_status:'知情同意状态：unconfirmed 未确认；consented 已签署知情同意；waiver 伦理委员会批准免除知情同意；declined 拒绝；withdrawn 撤回同意。',consent_date:'签署或确认知情同意的日期，可为空。',consent_version:'知情同意书版本，可为空。',followup_status:'随访状态：active 在访；lost 失访；withdrawn 退出研究；deceased 死亡；kidney_failure 肾衰竭（判定标准以研究方案为准）；transferred 转院。随访状态用于随访管理，不等同于经核实的临床终点事件。',followup_status_date:'随访状态变更日期，可为空。',consent_research:'由 consent_status 自动生成：consented 或 waiver 为 true，declined 或 withdrawn 为 false，unconfirmed 为空值（空值表示尚未确认，不表示“否”）。'},custom_fields:(frozen.content.tables.project_fields||[]).map(f=>Object.fromEntries(PROJECT_FIELD_COLUMNS.slice(4).map(k=>[k,f[k]??null]))),patient_field_values:'自定义入组字段的取值（每位患者每个字段一行）：value_text 存单选代码、是/否（yes/no）和文本，value_codes 存多选代码（分号分隔，按字段定义中的选项顺序），value_num 存数值，value_date 存日期；字段的显示名称、类型、选项含义、单位与范围见 custom_fields。',field_notes:frozen.content.field_notes||null},null,2);
  files['README.md']=['# 科研数据与分析脚本包',`项目：${op.project.name}`,`中心：${op.project.center_code}`,'','这是导出的数据与可运行脚本，不是已完成的统计结果或论文。请先核对字段、单位与缺失，再按 analysis/README.md 运行分析。','数据来自同一次数据库一致性读取，服务器保存不可变版本；research_data.json保留原始冻结字节，可按SHA-256核对。','本ZIP每个文件的SHA-256记录于export_manifest.json。版本列表可重新下载冻结JSON；旧元数据批次不具有此能力。','analysis/data里的CSV供分析脚本使用并保留原始文字，不应直接双击用Excel打开。请用excel_safe目录下做过公式文本防护的CSV供Excel查看。请仅在已批准的协作范围内分享。'].join('\n');
  const manifest={format:'registry-export-v3',project_id:op.project.id,center_code:op.project.center_code,exported_at:new Date().toISOString(),metadata_register_id:metaRecord?.snapshot_id||null,consistency:frozen.consistency,source_content_sha256:frozen.content_sha256,counts,files:{}};
  for(const [name,content]of Object.entries(files)){manifest.files[name]={sha256:await sha256Text(content),utf8_bytes:new TextEncoder().encode(content).length};zip.file(name,content);}
  zip.file('export_manifest.json',JSON.stringify(manifest,null,2));
  const filename=`registry_analysis_${op.project.name.replace(/[^\w\u4e00-\u9fa5-]+/g,'_').slice(0,40)}_${fmtDate(new Date())}.zip`;
  const audit=await sb.rpc('log_project_audit',{p_project_id:op.project.id,p_action:'paper_package',p_snapshot_id:metaRecord?.snapshot_id||null,p_details:{zip_name:filename,counts,source,manifest_sha256:await sha256Text(JSON.stringify(manifest))}});
  if(audit.error)throw new Error('导出留痕记录失败，未生成文件：'+registryErrorMessage(audit.error));
  const blob=await zip.generateAsync({type:'blob'});assertContext(op);
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},400);
  toast(`分析包已下载：${counts.patients_baseline} 位患者、${counts.visits_long} 条随访。请按包内说明运行分析。`);
  return {filename,counts};
}

// ═══════════════════════════════════════════════════════════
// 研究者资料
// ═══════════════════════════════════════════════════════════

async function loadProfile(){
  const identity=captureIdentity();
  const { data, error } = await sb.from("user_profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if(!sameIdentity(identity))return;
  if(error){if(el.profileStatus){el.profileStatus.textContent="资料读取失败，请重试";el.profileStatus.style.display="inline-flex";}return;}
  if (!data) {
    // 新用户，提示引导
    if (el.profileStatus){
      el.profileStatus.textContent = "资料未填写（可选）";
      el.profileStatus.className = "badge warn";
      el.profileStatus.style.display = "inline-flex";
    }
    return;
  }

  // 回填表单
  if (el.profName)     el.profName.value     = data.real_name       || "";
  if (el.profHospital) el.profHospital.value  = data.hospital        || "";
  if (el.profDept)     el.profDept.value      = data.department      || "";
  if (el.profPlan)     el.profPlan.value      = data.interested_plan || "";
  if (el.profContact)  el.profContact.value   = data.contact         || "";
  if (el.profNotes)    el.profNotes.value     = data.notes           || "";

  const hasCore = data.real_name && data.hospital;
  if (el.profileStatus){
    el.profileStatus.textContent = hasCore ? "资料已填写" : "资料未填完（可选）";
    el.profileStatus.className   = `badge ${hasCore ? "ok" : "warn"}`;
    el.profileStatus.style.display = "inline-flex";
  }
}

async function saveProfile(){
  const btn = el.btnSaveProfile;
  btn.dataset.label = "保存资料";
  setBusy(btn, true);
  try {
    const { error } = await sb.rpc("upsert_my_profile", {
      p_real_name:       el.profName?.value.trim()    || null,
      p_hospital:        el.profHospital?.value.trim()|| null,
      p_department:      el.profDept?.value.trim()    || null,
      p_interested_plan: el.profPlan?.value           || null,
      p_contact:         el.profContact?.value.trim() || null,
      p_notes:           el.profNotes?.value.trim()   || null,
    });
    if (error) throw error;
    toast("资料已保存");
    await loadProfile();
  } catch(e) {
    toast("保存失败：" + registryErrorMessage(e));
  } finally {
    setBusy(btn, false);
  }
}

// ═══════════════════════════════════════════════════════════
// 平台管理员功能
// ═══════════════════════════════════════════════════════════

async function adminSearch(){
  const identity=captureIdentity();
  if (!isPlatformAdmin){ toast("无管理员权限"); return; }
  const email = el.adminSearchEmail.value.trim();
  if (!email){ toast("请输入邮箱关键词"); return; }
  const btn = el.btnAdminSearch;
  setBusy(btn, true);
  try {
    const { data, error } = await sb.rpc("admin_list_projects", { p_email: email });
    if(!sameIdentity(identity))return;
  if (error) throw error;
    renderAdminResults(data || []);
  } catch(e) {
    toast("搜索失败：" + registryErrorMessage(e));
  } finally {
    setBusy(btn, false);
  }
}

function planBadgeHtml(plan){
  const map = { partner:"合作伙伴", pro:"Pro", institution:"机构版" };
  const label = map[plan] || "试用";
  const cls   = plan && plan !== "trial" ? "badge ok" : "badge";
  return `<span class="${cls}" style="font-size:11px">${label}</span>`;
}

function renderAdminResults(rows){
  const c = el.adminResults;
  if (!rows.length){
    c.innerHTML = `<div class="muted small">未找到项目。请检查邮箱是否正确。</div>`;
    return;
  }

  // 所有行属于同一用户，资料取第一行
  const first = rows[0];
  const na = v => escapeHtml(v || "—");

  // ── 用户资料区块 ────────────────────────────────────────────
  const profileFilled = first.real_name || first.hospital;
  const profileHtml = `
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 18px;margin-bottom:14px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <b style="font-size:14px">用户资料</b>
        <span class="badge ${profileFilled?"ok":"warn"}" style="font-size:11px">
          ${profileFilled?"已填写":"未填写"}
        </span>
        <span class="muted small" style="margin-left:auto">${na(first.owner_email)}</span>
      </div>
      <div class="kv" style="grid-template-columns:max-content 1fr max-content 1fr;gap:4px 16px">
        <div class="muted small">姓名</div>      <div>${na(first.real_name)}</div>
        <div class="muted small">医院/单位</div>  <div>${na(first.hospital)}</div>
        <div class="muted small">科室</div>       <div>${na(first.department)}</div>
        <div class="muted small">意向套餐</div>   <div>${na(first.interested_plan)}</div>
        <div class="muted small">联系方式</div>   <div>${na(first.contact)}</div>
        <div class="muted small">备注</div>       <div>${na(first.profile_notes)}</div>
      </div>
      ${first.profile_updated_at
        ? `<div class="muted small" style="margin-top:8px">资料更新：${fmtDate(first.profile_updated_at)}</div>`
        : ""}
    </div>`;

  // ── 项目列表表格 ─────────────────────────────────────────────
  const thead = `<thead><tr>
    <th>项目名称</th><th>中心</th><th>模块</th>
    <th>当前计划</th><th>到期时间</th><th>设定到期</th><th>操作</th>
  </tr></thead>`;

  const rows_html = rows.map(r => {
    const pid = escapeHtml(r.project_id);
    const plan = r.subscription_plan || "trial";
    // 显示当前到期时间（付费用 subscription_active_until，试用用 trial_expires_at）
    const currentExpiry = plan !== "trial" && r.subscription_active_until
      ? fmtDate(r.subscription_active_until)
      : r.trial_expires_at ? fmtDate(r.trial_expires_at) : "—";
    // 日期选择器默认值
    const expiryDefault = plan !== "trial" && r.subscription_active_until
      ? r.subscription_active_until.slice(0,10)
      : r.trial_expires_at ? r.trial_expires_at.slice(0,10) : "";

    return `<tr>
      <td>${escapeHtml(r.project_name)}</td>
      <td>${escapeHtml(r.center_code||"—")}</td>
      <td>${escapeHtml(r.module||"—")}</td>
      <td>${planBadgeHtml(plan)}</td>
      <td style="font-size:12px">${currentExpiry}</td>
      <td>
        <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap">
          <select id="pplan_${pid}" style="width:90px;font-size:12px">
            <option value="trial"${plan==="trial"?" selected":""}>试用</option>
            <option value="pro"${plan==="pro"?" selected":""}>Pro</option>
            <option value="institution"${plan==="institution"?" selected":""}>机构版</option>
            <option value="partner"${plan==="partner"?" selected":""}>合作伙伴</option>
          </select>
          <input id="pexp_${pid}" type="date" value="${expiryDefault}" style="width:130px;font-size:12px"/>
          <button class="btn small" onclick="adminSetExpiry('${pid}')">设定</button>
        </div>
      </td>
      <td>
        <div style="display:flex;gap:4px;flex-wrap:wrap">
          <button class="btn small" onclick="adminExtend('${pid}',30)">+30天</button>
          <button class="btn small" onclick="adminExtend('${pid}',90)">+90天</button>
          <button class="btn small primary" onclick="adminPartner('${pid}')">合作伙伴</button>
          <button class="btn small" style="color:#c0392b" onclick="adminReset('${pid}')">撤回</button>
        </div>
      </td>
    </tr>`;
  }).join("");

  c.innerHTML = profileHtml +
    `<b style="font-size:13px">项目列表（${rows.length} 个）</b>
     <table class="table" style="font-size:13px;margin-top:6px">${thead}<tbody>${rows_html}</tbody></table>`;
}

async function adminExtend(projectId, days){
  if (!confirm(`延长试用 ${days} 天？`)) return;
  const { error } = await sb.rpc("admin_adjust_trial", {
    p_project_id: projectId, p_extra_days: days
  });
  if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
  toast(`已延长 ${days} 天`);
  adminSearch();
}

async function adminPartner(projectId){
  if (!confirm("设为合作伙伴（长期免费）？")) return;
  const { error } = await sb.rpc("admin_set_partner", { p_project_id: projectId });
  if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
  toast("已设为合作伙伴");
  adminSearch();
}

async function adminReset(projectId){
  if (!confirm("撤回人工授权并重新计算账户权益？原试用期限和独立付费订单保持有效规则。")) return;
  const { error } = await sb.rpc("admin_reset_to_trial", { p_project_id: projectId });
  if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
  toast("已撤回人工授权并重新计算账户权益");
  adminSearch();
}

// ═══════════════════════════════════════════════════════════
// 合作申请（用户侧）
// ═══════════════════════════════════════════════════════════

const CONTRACT_STATUS_LABEL = {
  pending:  { text:"审批中",   cls:"badge warn" },
  approved: { text:"已批准",   cls:"badge ok"   },
  rejected: { text:"未通过",   cls:"badge bad"  },
  cancelled:{ text:"已取消",   cls:"badge"      },
};

async function loadMyContract(){
  const identity=captureIdentity();
  const { data: rows, error } = await sb.rpc("get_my_contract");
  if(!sameIdentity(identity))return;
  if(error){if(el.contractStatus)el.contractStatus.textContent="合作申请状态读取失败，请重试。";return;}
  const c = el.contractStatus;
  const form = el.contractApplyForm;
  if (!c || !form) return;

  // get_my_contract returns a table → rows is an array
  const data = Array.isArray(rows) ? rows[0] : rows;

  if (!data) {
    // 没有申请记录 → 显示申请表单
    c.innerHTML = `<div class="muted small">暂无申请记录。如贵中心符合条件，请填写后提交。</div>`;
    form.style.display = "block";
    // 预填微信号（如果用户资料里已有联系方式）
    if (el.contractWechat && el.profContact?.value) {
      el.contractWechat.value = el.profContact.value;
    }
    return;
  }

  const s = CONTRACT_STATUS_LABEL[data.status] || { text: data.status, cls:"badge" };
  form.style.display = "none";

  let extra = "";
  if (data.status === "approved" && data.payment_status === "unpaid"){
    extra = `<div class="infobox" style="margin-top:8px">
      <b>审批已通过！</b> 平台将与您联系确认付款方式。付款后由平台核验到账并开通权益。<br/>
      套餐：<b>${escapeHtml(data.plan || data.apply_plan)}</b>
      ${data.annual_price_cny ? `· 协议价：<b>¥${escapeHtml(data.annual_price_cny)}/年</b>` : ""}
      ${data.admin_note ? `<br/>备注：${escapeHtml(data.admin_note)}` : ""}
    </div>`;
  } else if (data.status === "approved" && data.payment_status === "paid"){
    extra = `<div class="infobox" style="margin-top:8px">
      权益已激活，到期：<b>${data.expires_at ? escapeHtml(fmtDate(data.expires_at)) : "—"}</b>
    </div>`;
  } else if (data.status === "rejected"){
    extra = `<div class="warnbox" style="margin-top:8px">
      申请未通过。${data.admin_note ? `原因：${escapeHtml(data.admin_note)}` : ""}
      <br/><a href="#" onclick="resetContractForm(event)" style="color:inherit">重新申请</a>
    </div>`;
  }

  c.innerHTML = `<div style="display:flex;align-items:center;gap:8px">
    <span class="${escapeHtml(s.cls)}">${escapeHtml(s.text)}</span>
    <span class="muted small">申请套餐：${escapeHtml(data.apply_plan)}
      · 提交于 ${escapeHtml(fmtDate(data.applied_at))}</span>
  </div>${extra}`;
}

function resetContractForm(e){
  e.preventDefault();
  if (el.contractStatus) el.contractStatus.innerHTML = "";
  if (el.contractApplyForm) el.contractApplyForm.style.display = "block";
}

async function applyContract(){
  const identity=captureIdentity();
  const plan   = el.contractPlan?.value;
  const wechat = el.contractWechat?.value.trim() || "";
  const note   = el.contractNote?.value.trim() || null;

  if (!wechat) {
    toast("请填写微信号，方便平台联系您");
    el.contractWechat?.focus();
    return;
  }

  const btn  = el.btnApplyContract;
  btn.dataset.label = "提交申请";
  setBusy(btn, true);
  try {
    // 将微信号保存到用户资料的联系方式字段
    const profileResult=await sb.rpc("upsert_my_profile", {
      p_real_name:       el.profName?.value.trim()    || null,
      p_hospital:        el.profHospital?.value.trim()|| null,
      p_department:      el.profDept?.value.trim()    || null,
      p_interested_plan: el.profPlan?.value            || null,
      p_contact:         wechat,
      p_notes:           el.profNotes?.value.trim()   || null,
    });

    if(profileResult.error)throw profileResult.error;
    if(!sameIdentity(identity))throw new Error("登录状态已变化，请重新提交");
    const { error } = await sb.rpc("apply_partner_contract", {
      p_plan: plan, p_note: note
    });
    if (error) throw error;
    if(!sameIdentity(identity))return;
    toast("申请已提交，平台将在 1–2 个工作日内联系您");
    await loadMyContract();
  } catch(e) {
    toast("提交失败：" + registryErrorMessage(e));
  } finally {
    setBusy(btn, false);
  }
}

// ═══════════════════════════════════════════════════════════
// 合同管理（管理员侧）
// ═══════════════════════════════════════════════════════════

const INQUIRY_STATUS_LABEL = {
  pending:   { text: "待联系", cls: "badge warn" },
  contacted: { text: "已联系", cls: "badge" },
  done:      { text: "已完成", cls: "badge ok" },
};
const INQUIRY_TYPE_LABEL = { DEMO:"预约演示", JOIN_PROJECT:"参与研究合作", NEW_PROJECT:"发起新项目", INSTITUTION:"机构合作", INDUSTRY_RWS_CRO:"药企 / RWS / CRO" };

async function adminLoadInquiries(){
  const identity=captureIdentity();
  if (!isPlatformAdmin) return;
  const { data, error } = await sb.from("demo_requests")
    .select("id,created_at,name,institution,department,email,contact,use_case,message,status")
    .order("created_at", { ascending: false })
    .limit(200);
  if(!sameIdentity(identity))return;
  if (error){
    if(el.adminInquiries) el.adminInquiries.innerHTML =
      `<span class="muted small" style="color:#c0392b">加载失败：${escapeHtml(registryErrorMessage(error))}</span>`;
    return;
  }
  renderAdminInquiries(data || []);
}

function renderAdminInquiries(rows){
  const c = el.adminInquiries;
  if (!c) return;
  const pending = rows.filter(r => r.status === "pending");
  if (el.adminInquiriesBadge){
    el.adminInquiriesBadge.textContent = pending.length ? `${pending.length} 待联系` : "";
    el.adminInquiriesBadge.style.display = pending.length ? "inline-flex" : "none";
  }
  if (!rows.length){
    c.innerHTML = `<div class="muted small">暂无咨询。</div>`;
    return;
  }
  const ordered = [...pending, ...rows.filter(r => r.status !== "pending")];
  c.innerHTML = ordered.map(r => {
    const na = v => escapeHtml(v || "—");
    const s = INQUIRY_STATUS_LABEL[r.status] || { text: r.status || "—", cls: "badge" };
    const id = escapeHtml(r.id);
    const actions = [["contacted","标记已联系"],["done","标记已完成"],["pending","改回待联系"]]
      .filter(([status]) => status !== r.status)
      .map(([status,label]) => `<button class="btn small" data-inquiry-id="${id}" data-inquiry-status="${status}">${label}</button>`).join("");
    return `<div data-inquiry-row="${id}" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin-bottom:10px">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
        <span class="${s.cls}" style="font-size:11px">${escapeHtml(s.text)}</span>
        <b style="font-size:13px">${na(r.name)}</b>
        <span class="muted small">${na(r.institution)}${r.department ? " · " + escapeHtml(r.department) : ""}</span>
        <span class="muted small" style="margin-left:auto">${fmtDate(r.created_at)}</span>
      </div>
      <div class="small">
        ${escapeHtml(INQUIRY_TYPE_LABEL[r.use_case] || r.use_case || "未选类型")}
        · ${r.email ? escapeHtml(r.email) : ""}${r.email && r.contact ? " · " : ""}${r.contact ? escapeHtml(r.contact) : ""}${!r.email && !r.contact ? "未留联系方式" : ""}
        ${r.message ? `<div style="margin-top:4px;white-space:pre-wrap;word-break:break-word">${escapeHtml(r.message)}</div>` : ""}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${actions}</div>
    </div>`;
  }).join("");
}

async function onAdminInquiryAction(e){
  const btn = e.target.closest("button[data-inquiry-id]");
  if (!btn || !isPlatformAdmin) return;
  const identity=captureIdentity();
  const id = btn.dataset.inquiryId, status = btn.dataset.inquiryStatus;
  if (!INQUIRY_STATUS_LABEL[status]) return;
  setBusy(btn, true);
  const { data, error } = await sb.from("demo_requests").update({ status }).eq("id", id).select("id,status");
  if(!sameIdentity(identity))return;
  setBusy(btn, false);
  if (error || !data?.length){
    toast(error ? `更新失败：${registryErrorMessage(error)}` : "更新失败：没有找到这条咨询");
    return;
  }
  toast(`已更新为“${INQUIRY_STATUS_LABEL[status].text}”`);
  adminLoadInquiries();
}

async function adminLoadContracts(){
  const identity=captureIdentity();
  if (!isPlatformAdmin) return;
  const { data, error } = await sb.rpc("admin_list_contracts");
  if(!sameIdentity(identity))return;
  if (error){
    if(el.adminContracts) el.adminContracts.innerHTML =
      `<span class="muted small" style="color:#c0392b">加载失败：${escapeHtml(registryErrorMessage(error))}</span>`;
    return;
  }
  renderAdminContracts(data || []);
}

function renderAdminContracts(rows){
  const c = el.adminContracts;
  if (!c) return;

  const pending = rows.filter(r => r.status === "pending");
  const approved = rows.filter(r => r.status === "approved");

  if (el.adminContractsBadge){
    if (pending.length){
      el.adminContractsBadge.textContent = `${pending.length} 待审批`;
      el.adminContractsBadge.style.display = "inline-flex";
    } else {
      el.adminContractsBadge.style.display = "none";
    }
  }

  if (!rows.length){
    c.innerHTML = `<div class="muted small">暂无申请记录。</div>`;
    return;
  }

  const cardHtml = rows.map(r => {
    const na = v => escapeHtml(v || "—");
    const s  = CONTRACT_STATUS_LABEL[r.status] || { text: r.status, cls:"badge" };
    const cid = escapeHtml(r.contract_id);

    // 待审批：显示审批表单
    const reviewForm = r.status === "pending" ? `
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:10px;padding-top:10px;border-top:1px solid #e2e8f0">
        <div>
          <label style="font-size:12px">折扣（%优惠）</label>
          <input id="disc_${cid}" type="number" min="1" max="99" placeholder="如 40 = 6折"
                 style="width:90px" value="${r.discount_pct || ""}"/>
        </div>
        <div>
          <label style="font-size:12px">授予套餐</label>
          <select id="plan_${cid}" style="width:110px">
            <option value="institution" ${r.apply_plan==="institution"?"selected":""}>机构版</option>
            <option value="pro"         ${r.apply_plan==="pro"?"selected":""}>Pro</option>
            <option value="partner">合作伙伴</option>
          </select>
        </div>
        <div>
          <label style="font-size:12px">协议年费（元）</label>
          <input id="price_${cid}" type="number" step="100" placeholder="如 6000"
                 style="width:100px" value="${r.annual_price_cny || ""}"/>
        </div>
        <div style="flex:1;min-width:120px">
          <label style="font-size:12px">备注</label>
          <input id="note_${cid}" placeholder="可选" value="${escapeHtml(r.admin_note??"")}"/>
        </div>
        <div style="display:flex;gap:6px">
          <button class="btn small primary" onclick="adminApproveContract('${cid}')">✅ 批准</button>
          <button class="btn small" style="color:#c0392b" onclick="adminRejectContractPrompt('${cid}')">❌ 拒绝</button>
          <button class="btn small" style="color:#888" onclick="adminCancelContract('${cid}')">取消</button>
        </div>
      </div>` : "";

    // 已批准：显示管理操作（付款状态、到期时间、取消）
    const approvedForm = r.status === "approved" ? `
      <div style="display:flex;gap:8px;align-items:flex-end;margin-top:10px;padding-top:10px;border-top:1px solid #e2e8f0;flex-wrap:wrap">
        <div>
          <label style="font-size:12px">付款状态</label>
          <select id="pay_${cid}" style="width:100px;font-size:12px">
            <option value="unpaid"${r.payment_status==="unpaid"?" selected":""}>未付款</option>
            <option value="paid"${r.payment_status==="paid"?" selected":""}>已付款</option>
            <option value="overdue"${r.payment_status==="overdue"?" selected":""}>逾期</option>
          </select>
        </div>
        <div>
          <label style="font-size:12px">授予套餐</label>
          <select id="cplan_${cid}" style="width:100px;font-size:12px">
            <option value="pro"${(r.plan||r.apply_plan)==="pro"?" selected":""}>Pro</option>
            <option value="institution"${(r.plan||r.apply_plan)==="institution"?" selected":""}>机构版</option>
            <option value="partner"${(r.plan||r.apply_plan)==="partner"?" selected":""}>合作伙伴</option>
          </select>
        </div>
        <div>
          <label style="font-size:12px">到期日</label>
          <input id="cexp_${cid}" type="date" value="${
            r.expires_at ? r.expires_at.slice(0,10) :
            new Date(Date.now()+365*864e5).toISOString().slice(0,10)
          }" style="width:130px;font-size:12px"/>
        </div>
        <div style="flex:1;min-width:100px">
          <label style="font-size:12px">备注</label>
          <input id="cnote_${cid}" placeholder="可选" value="${escapeHtml(r.admin_note??"")}" style="font-size:12px"/>
        </div>
        <div style="display:flex;gap:6px">
          ${r.payment_status !== "paid" ?
            `<button class="btn small primary" onclick="adminActivateContract('${cid}')">💳 确认收款</button>` : ""}
          <button class="btn small" onclick="adminUpdateContract('${cid}')">保存修改</button>
          <button class="btn small" style="color:#c0392b" onclick="adminCancelContract('${cid}')">取消合同</button>
        </div>
      </div>
      ${r.payment_status === "paid" ? `<div class="muted small" style="margin-top:6px">
        已激活 · 到期：${r.expires_at ? fmtDate(r.expires_at) : "—"}
        · 付款：${r.paid_at ? fmtDate(r.paid_at) : "—"}
      </div>` : ""}
    ` : "";

    const activateForm = "";
    const activeInfo = "";

    return `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:10px">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <span class="${s.cls}" style="font-size:11px">${s.text}</span>
        <b style="font-size:13px">${na(r.real_name)}</b>
        <span class="muted small">${na(r.owner_email)}</span>
        <span class="muted small">·</span>
        <span class="muted small">${na(r.hospital)} ${na(r.department)}</span>
        ${r.contact ? `<span class="muted small">· 微信: ${escapeHtml(r.contact)}</span>` : ""}
        <span class="muted small" style="margin-left:auto">${fmtDate(r.applied_at)}</span>
      </div>
      <div class="muted small">
        申请套餐：<b>${r.apply_plan}</b>
        ${r.discount_pct ? ` · 折扣：${100-r.discount_pct}折（优惠${r.discount_pct}%）` : ""}
        ${r.annual_price_cny ? ` · 协议价：¥${r.annual_price_cny}/年` : ""}
        ${r.apply_note ? `<br/>申请说明：${escapeHtml(r.apply_note)}` : ""}
      </div>
      ${activeInfo}${reviewForm}${activateForm}${approvedForm}
    </div>`;
  }).join("");

  c.innerHTML = cardHtml;
}

async function adminApproveContract(cid){
  const disc  = parseInt(qs(`#disc_${cid}`)?.value)  || null;
  const plan  = qs(`#plan_${cid}`)?.value             || null;
  const price = parseFloat(qs(`#price_${cid}`)?.value)|| null;
  const note  = qs(`#note_${cid}`)?.value.trim()      || null;
  const { error } = await sb.rpc("admin_review_contract", {
    p_contract_id: cid, p_discount_pct: disc,
    p_plan: plan, p_annual_price: price, p_admin_note: note
  });
  if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
  toast("已批准，等待用户付款");
  adminLoadContracts();
}

async function adminRejectContractPrompt(cid){
  const note = prompt("拒绝原因（可选，用户可见）：") ?? null;
  if (note === null) return; // cancelled
  const { error } = await sb.rpc("admin_reject_contract", {
    p_contract_id: cid, p_admin_note: note || null
  });
  if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
  toast("已拒绝申请");
  adminLoadContracts();
}

async function adminActivateContract(cid){
  const expInput = qs(`#cexp_${cid}`)?.value;
  const expires  = expInput ? new Date(expInput).toISOString() : null;
  if (!confirm(`确认收款并激活？权益将开通至 ${expInput || "服务器自动计算的日期"}，该用户所有项目自动升级。`)) return;
  const { error } = await sb.rpc("admin_activate_contract", {
    p_contract_id: cid, p_expires_at: expires
  });
  if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
  toast("✅ 已激活，权益已开通");
  adminLoadContracts();
}

// ── 管理员：取消合同 ──────────────────────────────────────────
async function adminCancelContract(cid){
  const note = prompt("取消原因（可选，用户可见）：") ?? null;
  if (note === null) return;
  if (!confirm("确认取消该合同？服务器会重新计算该账号仍有效的全部权益来源。")) return;
  const { error } = await sb.rpc("admin_cancel_contract", {
    p_contract_id: cid, p_admin_note: note || null
  });
  if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
  toast("已取消合同");
  adminLoadContracts();
}

// ── 管理员：修改合同（付款状态、到期时间、套餐等）──────────
async function adminUpdateContract(cid){
  const paymentEl = qs(`#pay_${cid}`);
  const expEl     = qs(`#cexp_${cid}`);
  const planEl    = qs(`#cplan_${cid}`);
  const noteEl    = qs(`#cnote_${cid}`);

  const params = { p_contract_id: cid };
  if (paymentEl) params.p_payment_status = paymentEl.value;
  if (expEl && expEl.value) params.p_expires_at = new Date(expEl.value).toISOString();
  if (planEl) params.p_plan = planEl.value;
  if (noteEl && noteEl.value.trim()) params.p_admin_note = noteEl.value.trim();

  const { error } = await sb.rpc("admin_update_contract", params);
  if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
  toast("合同已更新");
  adminLoadContracts();
}

// ── 管理员：直接设定项目到期日期 ──────────────────────────────
async function adminSetExpiry(projectId){
  const expEl  = qs(`#pexp_${projectId}`);
  const planEl = qs(`#pplan_${projectId}`);
  if (!expEl || !expEl.value){ toast("请选择到期日期"); return; }
  if (!confirm(`确认设定到期日期为 ${expEl.value}？`)) return;

  const params = {
    p_project_id: projectId,
    p_expires_at: new Date(expEl.value).toISOString()
  };
  if (planEl) params.p_plan = planEl.value;

  const { error } = await sb.rpc("admin_set_expiry", params);
  if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
  toast("到期时间已更新");
  adminSearch();
}

// ═══════════════════════════════════════════════════════════
// 订单管理（管理员侧）
// ═══════════════════════════════════════════════════════════

const ORDER_STATUS_LABEL = {
  unpaid:               { text:"待付款",   cls:"badge" },
  pending_verification: { text:"待核验",   cls:"badge warn" },
  paid:                 { text:"已到账",   cls:"badge ok" },
  activated:            { text:"已开通",   cls:"badge ok" },
  rejected:             { text:"已驳回",   cls:"badge bad" },
  cancelled:            { text:"已取消",   cls:"badge" },
  expired:              { text:"已过期",   cls:"badge" },
  refund_pending:       { text:"退款中",   cls:"badge warn" },
  refunded:             { text:"已退款",   cls:"badge" },
};

async function adminLoadOrders(){
  const identity=captureIdentity();
  if (!isPlatformAdmin) return;
  const { data, error } = await sb.rpc("admin_list_orders");
  if(!sameIdentity(identity))return;
  if (error){
    if(el.adminOrders) el.adminOrders.innerHTML =
      `<span class="muted small" style="color:#c0392b">加载失败：${escapeHtml(registryErrorMessage(error))}</span>`;
    return;
  }
  renderAdminOrders(data || []);
}

function renderAdminOrders(rows){
  const c = el.adminOrders;
  if (!c) return;

  const pending = rows.filter(r => r.status === "pending_verification");
  if (el.adminOrdersBadge){
    if (pending.length){
      el.adminOrdersBadge.textContent = `${pending.length} 待核验`;
      el.adminOrdersBadge.style.display = "inline-flex";
    } else {
      el.adminOrdersBadge.style.display = "none";
    }
  }

  if (!rows.length){
    c.innerHTML = `<div class="muted small">暂无订单。</div>`;
    return;
  }

  const planMap = { pro:"Pro", institutional:"机构版" };
  const cycleMap = { monthly:"月付", yearly:"年付" };
  const methodMap = { wechat_qr:"微信", alipay_qr:"支付宝", bank_transfer:"转账" };

  const html = rows.map(r => {
    const na = v => escapeHtml(v || "—");
    const s = ORDER_STATUS_LABEL[r.status] || { text: r.status, cls:"badge" };
    const oid = escapeHtml(r.id);

    const actionHtml = r.status === "pending_verification" ? `
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:10px;padding-top:10px;border-top:1px solid #e2e8f0">
        <div>
          <label style="font-size:12px">生效日</label>
          <input id="ostart_${oid}" type="date" value="" title="留空按当前权益自动顺延" style="width:130px;font-size:12px"/>
        </div>
        <div>
          <label style="font-size:12px">到期日（留空自动顺延）</label>
          <input id="oend_${oid}" type="date" value="" title="留空按当前权益自动顺延" style="width:130px;font-size:12px"/>
        </div>
        <div style="flex:1;min-width:100px">
          <label style="font-size:12px">管理员备注</label>
          <input id="onote_${oid}" placeholder="可选" style="font-size:12px"/>
        </div>
        <div style="display:flex;gap:6px">
          <button class="btn small primary" onclick="adminVerifyOrder('${oid}')">确认到账并开通</button>
          <button class="btn small" style="color:#c0392b" onclick="adminRejectOrder('${oid}')">驳回</button>
          ${r.proof_count > 0 ? `<button class="btn small" onclick="adminViewProofs('${oid}')">查看凭证(${r.proof_count})</button>` : ""}
        </div>
      </div>` : "";

    const activatedInfo = r.status === "activated" ? `
      <div class="muted small" style="margin-top:6px">
        已开通 · ${r.start_at ? fmtDate(r.start_at) : "—"} 至 ${r.end_at ? fmtDate(r.end_at) : "—"}
        · 配额 ${r.project_quota} 个项目
      </div>` : "";

    return `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:10px">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
        <span class="${s.cls}" style="font-size:11px">${s.text}</span>
        <code style="font-size:12px">${na(r.order_no)}</code>
        <span class="muted small">${na(r.owner_email)}</span>
        ${r.real_name ? `<b style="font-size:13px">${na(r.real_name)}</b>` : ""}
        ${r.hospital ? `<span class="muted small">${na(r.hospital)}</span>` : ""}
        <span class="muted small" style="margin-left:auto">${fmtDate(r.created_at)}</span>
      </div>
      <div class="small">
        ${planMap[r.plan_code]||r.plan_code} · ${cycleMap[r.billing_cycle]||r.billing_cycle}
        · ${r.project_quota} 个项目
        · 应付 ¥${r.amount_due}
        ${r.amount_paid ? ` · 实付 ¥${r.amount_paid}` : ""}
        · ${methodMap[r.payment_method]||r.payment_method||"未选"}
        ${r.invoice_needed ? `<br/>发票抬头：${na(r.invoice_title)} · 税号：${na(r.invoice_tax_no)}<br/>收票邮箱：${na(r.invoice_email)} · 发票类型：${na(r.invoice_type)}` : ""}
        ${r.payer_name ? ` · 付款人：${na(r.payer_name)}` : ""}
        ${r.notes ? `<br/>备注：${na(r.notes)}` : ""}
      </div>
      ${activatedInfo}${actionHtml}${r.invoice_needed&&r.status==="activated"?`<p>发票：${r.invoice_status==="issued"?"已开具":"待开具"} <button class="btn small" onclick="adminSetInvoice('${oid}','${r.invoice_status==="issued"?"requested":"issued"}')">${r.invoice_status==="issued"?"标记待开具":"确认已开具"}</button></p>`:""}
    </div>`;
  }).join("");

  c.innerHTML = html;
}

let _adminOrderBusy = false;

async function adminVerifyOrder(orderId){
  if (_adminOrderBusy) return;
  const startEl = qs(`#ostart_${orderId}`);
  const endEl   = qs(`#oend_${orderId}`);
  const noteEl  = qs(`#onote_${orderId}`);

  // 日期校验
  if (startEl?.value && isNaN(new Date(startEl.value).getTime())) { toast("生效日期无效"); return; }
  if (endEl?.value && isNaN(new Date(endEl.value).getTime())) { toast("到期日期无效"); return; }

  if (!confirm(`确认到账并开通？该付款账户创建的项目将按权益使用，到期日 ${endEl?.value || "（服务器按已有期限顺延）"}`)) return;

  _adminOrderBusy = true;
  try {
    const params = { p_order_id: orderId };
    if (startEl?.value) params.p_start_at = new Date(startEl.value).toISOString();
    if (endEl?.value)   params.p_end_at   = new Date(endEl.value).toISOString();
    if (noteEl?.value?.trim()) params.p_admin_notes = noteEl.value.trim();

    const { error } = await sb.rpc("admin_verify_order", params);
    if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
    toast("已确认到账并开通权益");
    adminLoadOrders();
  } finally {
    _adminOrderBusy = false;
  }
}

async function adminRejectOrder(orderId){
  if (_adminOrderBusy) return;
  const reason = prompt("驳回原因（用户可见，必填）：");
  if (reason === null) return;
  if (!reason.trim()) { toast("驳回原因不能为空"); return; }

  _adminOrderBusy = true;
  try {
    const { error } = await sb.rpc("admin_reject_order", {
      p_order_id: orderId, p_reject_reason: reason.trim()
    });
    if (error){ toast("操作失败：" + registryErrorMessage(error)); return; }
    toast("已驳回");
    adminLoadOrders();
  } finally {
    _adminOrderBusy = false;
  }
}

async function adminViewProofs(orderId){
  const identity=captureIdentity();
  try{
    const {data,error}=await sb.rpc('admin_get_order_proofs',{p_order_id:orderId});if(error)throw error;if(!sameIdentity(identity))return;if(!data?.length)return toast('暂无凭证');
    const entries=await Promise.all(data.map(async p=>{
      if(!/^[a-f0-9-]{36}\/[a-f0-9-]{36}\/[^/]+$/i.test(p.file_url||''))return `<p>${escapeHtml(p.file_name||'历史凭证')}：旧格式未通过存储校验。请先驳回待核验订单并注明需重传凭证，再联系付款人重新上传。</p>`;
      const {data:link,error}=await sb.storage.from('payment-proofs').createSignedUrl(p.file_url,120);if(error)throw error;
      const url=new URL(link.signedUrl);if(url.protocol!=='https:'||url.origin!==new URL(window.CONFIG.SUPABASE_URL).origin)throw new Error('凭证签名链接来源异常');
      return `<p><a href="${escapeHtml(link.signedUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.file_name||'付款凭证')}</a> · 2分钟内有效</p>`;
    }));if(!sameIdentity(identity))return;
    const overlay=document.createElement('div');overlay.dataset.registryModal='proof';overlay.style.cssText='position:fixed;inset:0;background:#102d46aa;z-index:9000;display:grid;place-items:center;padding:16px';
    overlay.innerHTML=`<section role="dialog" aria-modal="true" style="padding:24px;background:white;max-width:640px;max-height:80vh;overflow:auto;border-radius:12px"><h2>付款凭证</h2>${entries.join('')}<button class="btn">关闭</button></section>`;
    overlay.querySelector('button').addEventListener('click',()=>overlay.remove());document.body.appendChild(overlay);
  }catch(e){toast('凭证读取失败：'+registryErrorMessage(e));}
}
async function adminSetInvoice(orderId,status){
  if(!isPlatformAdmin)return;if(!confirm(`确认将发票状态设为${status==='issued'?'已开具':'待开具'}？`))return;
  const {error}=await sb.rpc('admin_set_invoice_status',{p_order_id:orderId,p_status:status});if(error)return toast('发票状态更新失败：'+registryErrorMessage(error));toast('发票状态已更新');await adminLoadOrders();
}
window.adminSetInvoice=adminSetInvoice;

// 挂载到 window，供 table inline onclick 调用
window.adminExtend  = adminExtend;
window.adminPartner = adminPartner;
window.adminReset   = adminReset;
window.adminApproveContract        = adminApproveContract;
window.adminRejectContractPrompt   = adminRejectContractPrompt;
window.adminActivateContract       = adminActivateContract;
window.adminCancelContract         = adminCancelContract;
window.adminUpdateContract         = adminUpdateContract;
window.adminSetExpiry              = adminSetExpiry;
window.resetContractForm           = resetContractForm;
window.adminVerifyOrder            = adminVerifyOrder;
window.adminRejectOrder            = adminRejectOrder;
window.adminViewProofs             = adminViewProofs;

// ============================================================
// 批量导入（CSV）
// ============================================================

// Transactional, context-bound imports. Empty cells preserve existing values.
// 基线 / 随访：单批 ≤500 行，沿用原流程。化验 / 用药 / 终点事件：见 /lib/batch-import.js，两级校验后按 500 行分块，
// 每块一个批次编号，成功后登记文件信息（register_import_file）；某块失败即停止，重试沿用同一批次编号。
let _importParsed=null;
let _importBatches=[];let _undoTarget=null;let _lastImportReport=null;
const IMPORT_TEMPLATES={
  baseline:{filename:'template_patients_baseline.csv',columns:BASELINE_IMPORT_FIELDS,example:{patient_code:'0001',sex:'F',birth_year:'1985',baseline_date:'2026-09-01',baseline_scr:'88.4',baseline_upcr:'500',baseline_upcr_unit:'mg/g'}},
  visits:{filename:'template_visits_long.csv',columns:VISIT_IMPORT_FIELDS,example:{patient_code:'0001',visit_date:'2026-09-14',sbp:'128',dbp:'78',scr_umol_l:'92',upcr:'450'}}
};
// 入组字段导入的列随项目的字段定义变化（project-fields.js），预览、分块提交与撤销与其他批量导入相同。
const isBatchKind=type=>BATCH_KINDS.includes(type)||type==='fields';
const UNDOABLE_KINDS=['visits','labs','meds','events','biopsies','imaging','fields'];
const ROW_STATUS_LABELS={ok:'可写入',warn:'警告',block:'阻断',ignored:'不导入'};
const NO_ACTIVE_FIELDS='本项目还没有启用的入组字段，请项目负责人先在“自定义入组字段”中添加。';
function downloadImportTemplate(){
  const type=el.importType.value;
  if(type==='fields'){if(!activeFields(fieldsUi.fields).length)return toast(NO_ACTIVE_FIELDS);return downloadCsvUtf8Bom(`template_fields_${selectedProject?.center_code||'project'}.csv`,fieldsTemplateCsv(fieldsUi.fields));}
  if(isBatchKind(type))return downloadCsvUtf8Bom(BATCH_TEMPLATES[type].filename,templateCsv(type));
  const t=IMPORT_TEMPLATES[type];if(t)downloadCsvUtf8Bom(t.filename,toCsv([t.example],t.columns));
}
function closeImportHelp(){const box=qs('#importHelp');if(box){box.hidden=true;box.replaceChildren();}qs('#btnImportHelp')?.setAttribute('aria-expanded','false');}
function toggleImportHelp(){
  const box=qs('#importHelp');if(!box)return;
  if(!box.hidden)return closeImportHelp();
  const type=el.importType.value;const batch=isBatchKind(type);const custom=type==='fields';
  if(custom&&!activeFields(fieldsUi.fields).length)return toast(NO_ACTIVE_FIELDS);
  const fields=custom?fieldsTemplateHelp(fieldsUi.fields):batch?BATCH_TEMPLATES[type].fields:IMPORT_TEMPLATES[type].columns.map(c=>[c,fieldLabel(c),c==='patient_code'?'必填':'选填','']);
  const example=c=>custom?'':batch?(BATCH_TEMPLATES[type].examples.map(e=>e[c]).find(v=>v)||''):(IMPORT_TEMPLATES[type].example[c]||'');
  box.innerHTML=`<div><b>${escapeHtml(KIND_LABELS[type])}模板填写说明</b>${batch&&!custom?`（${escapeHtml(BATCH_TEMPLATES[type].filename)}）`:''}</div>
    <div class="infobox" style="margin:6px 0" data-pii-notice="help"><b>隐私提示：</b>${escapeHtml(PII_NOTICE)}</div>
    <div class="muted small">${custom?'CSV 编码 UTF-8（可带 BOM）；每位患者一行，首行为 patient_code 和字段代码（也可用字段的显示名称作列名），列顺序可调；不需要的字段可整列删除，空白单元格不导入，也不会清除已有的值；已有不同值的单元格会被阻断，导入不会覆盖。':'CSV 编码 UTF-8（可带 BOM）；首行为英文列名，列顺序可调，列名须与模板逐字一致；日期格式 YYYY-MM-DD；选填列可留空或整列删除。'}</div>
    <table class="table"><thead><tr><th>列名</th><th>中文名</th><th>是否必填</th><th>规则与取值</th><th>示例</th></tr></thead>
    <tbody>${fields.map(([c,cn,req,rule])=>`<tr><td><code>${escapeHtml(c)}</code></td><td>${escapeHtml(cn)}</td><td>${escapeHtml(req)}</td><td>${escapeHtml(rule)}</td><td>${escapeHtml(example(c))}</td></tr>`).join('')}</tbody></table>`;
  box.hidden=false;qs('#btnImportHelp')?.setAttribute('aria-expanded','true');
}
/** 清除预览（保留结果页）。 */
function clearImportPreview(){
  importEpoch++;
  if(el.importPreview)el.importPreview.style.display='none';
  if(el.importFile)el.importFile.value='';
  _importParsed=null;
  ['#importCounts','#importUnmapped'].forEach(s=>{const n=qs(s);if(n){n.hidden=true;n.replaceChildren();}});
  const w=qs('#importWarnConfirmRow');if(w)w.style.display='none';
  const c=qs('#importWarnConfirm');if(c){c.checked=false;c.disabled=false;}
  const d=qs('#btnDownloadImportErrors');if(d)d.style.display='none';
  if(el.btnConfirmImport){el.btnConfirmImport.dataset.label='确认导入';if(!busyButtons.has(el.btnConfirmImport))el.btnConfirmImport.textContent='确认导入';}
}
function resetImportUi(){
  clearImportPreview();
  if(el.importProgress){el.importProgress.style.display='none';el.importProgress.textContent='';}
  const r=qs('#importResult');if(r){r.hidden=true;r.replaceChildren();}
  _lastImportReport=null;
}
function syncImportType(){
  const type=el.importType?.value;const batch=isBatchKind(type);
  qsa('[data-import-rules="legacy"]').forEach(n=>{n.hidden=batch;});
  qsa('[data-import-rules="batch"]').forEach(n=>{n.hidden=!batch;});
  const legacy=qs('#importLegacyOptions');if(legacy)legacy.hidden=batch;
  const units=qs('#importUnitsConfirmRow');if(units)units.style.display=batch?'none':'flex';
  closeImportHelp();resetImportUi();
}
let importEpoch=0;
/** 预览时锁定的基线版本与现在不同（被修改或删除）的研究编号；读取失败时返回 null。 */
async function changedSincePreview(batch){
  try{
    const now=await versionsAtPreview(batch.op,batch.results);
    return [...batch.versions].filter(([code,version])=>now.get(code)!==version).map(([code])=>code);
  }catch{return null;}
}
async function versionsAtPreview(op,results){
  const wanted=new Set(results.map(x=>x.data.patient_code));
  if(wanted.size!==results.length)throw Error('同批基线中研究编号重复，请逐条核实后再预览。');
  const versions=new Map();
  // Short groups also bound the length of the encoded query string.
  const codes=[...wanted];
  for(let i=0;i<codes.length;i+=30){
    assertContext(op);
    const {data,error}=await sb.from('patients_baseline').select('patient_code,updated_at')
      .eq('project_id',op.project.id).in('patient_code',codes.slice(i,i+30));
    assertContext(op);
    if(error||!Array.isArray(data))throw Error('无法核对既有基线，请重新预览。');
    for(const row of data){
      if(!wanted.has(row.patient_code)||versions.has(row.patient_code)||!row.updated_at)throw Error('基线版本不完整，请重新核对。');
      versions.set(row.patient_code,row.updated_at);
    }
  }
  return versions;
}
function versionedImportRows(batch){
  return batch.results.map(({data})=>batch.type==='baseline'&&batch.versions.has(data.patient_code)?
    {...data,expected_updated_at:batch.versions.get(data.patient_code)}:data);
}

async function handleImportFile(evt){
  const request=++importEpoch;
  if(!requireProjectCapability('can_write'))return;
  if(isBatchKind(el.importType.value))return handleBatchFile(evt.target.files?.[0]);
  _importParsed=null;el.importPreview.style.display='none';
  const file=evt.target.files?.[0];if(!file)return;if(!selectedProject)return toast('请先选择项目');
  const op=captureContext(),type=el.importType.value;
  if(file.size>2*1024*1024)return toast('单次 CSV 不超过2MB、500行，请分为明确的导入批次。');
  try{
    const {headers,data,lines}=parseRegistryCsv(await file.text());assertContext(op);
    if(request!==importEpoch||type!==el.importType.value)return;
    if(headers.some(h=>h.trim().toLowerCase()==='expected_updated_at'))throw Error('版本由预览自动读取，不能从表格导入。');
    const piiColumns=piiHeaderColumns(headers);
    if(piiColumns.length)throw new Error(`表头含疑似个人信息列（${piiColumns.join('、')}），整份文件已拒绝。${PII_NOTICE}`);
    if(data.length>500)throw new Error('单次最多500行，防止浏览器中断；请分批准备文件');
    const unit=qs('#importBaselineUnit')?.value||'';
    const results=data.map((row,i)=>{try{assertNoPII(row.patient_code,'研究编号');if(row.notes)assertNoPII(row.notes,'备注');return {row:lines[i],ok:true,data:normalizeImportRow(type,row,unit)};}catch(e){return {row:lines[i],ok:false,error:e.message,data:row};}});
    const errors=results.filter(r=>!r.ok);
    const versions=type==='baseline'&&!errors.length?await versionsAtPreview(op,results):new Map();
    if(request!==importEpoch||type!==el.importType.value)return;
    assertContext(op);
    _importParsed={op,type,results,versions,batchId:crypto.randomUUID(),filename:file.name};
    el.importSummary.textContent=`目标：${op.project.name} / ${op.project.center_code}。${results.length} 行，${errors.length} 行需修正。整批成功或整批拒绝；基线未提供/空白字段保持原值。以下显示前20行及所有错误。`;
    if(versions.size)el.importSummary.textContent+=' 已锁定 '+versions.size+' 条既有基线的版本。预览后如有改动，整批停止，请重新核对。';
    const preview=[...results.slice(0,20),...errors.filter(r=>r.row>results[19]?.row)];const cols=[...new Set(preview.flatMap(r=>Object.keys(r.data)))];
    el.importTable.innerHTML=`${errors.length?`<div class="warnbox">${errors.map(r=>`第${r.row}行：${escapeHtml(r.error)}`).join('<br>')}</div>`:''}<div style="overflow:auto"><table class="table"><thead><tr><th>行号</th>${cols.map(c=>`<th title="${escapeHtml(c)}">${escapeHtml(fieldLabel(c))}</th>`).join('')}</tr></thead><tbody>${preview.map(r=>`<tr><td>${r.row}${r.ok?'':' ✗'}</td>${cols.map(c=>`<td>${escapeHtml(r.data[c]??'')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    el.btnConfirmImport.dataset.blocked=errors.length?'1':'';el.btnConfirmImport.disabled=!!errors.length||!canProject('can_write');el.importPreview.style.display='block';el.importProgress.style.display='none';
  }catch(e){_importParsed=null;toast('无法预览：'+registryErrorMessage(e));}
}
async function sha256Bytes(buffer){
  const bytes=await crypto.subtle.digest('SHA-256',buffer);
  return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function loadImportPatients(op){
  const rows=patientsLoaded?patients:await readKeysetRows(sb,'v_patient_followup_status',op.project.id,{key:'patient_id',select:'patient_id,patient_code,followup_status,baseline_date',pageSize:BOARD_PAGE_SIZE,assertCurrent:()=>assertContext(op)});
  assertContext(op);
  return new Map(rows.map(r=>[r.patient_code,{followup_status:r.followup_status,baseline_date:r.baseline_date}]));
}
async function handleBatchFile(file){
  resetImportUi();
  if(!file)return;if(!selectedProject)return toast('请先选择项目');
  const op=captureContext(),type=el.importType.value;
  if(file.size>MAX_FILE_BYTES)return toast('单个 CSV 不超过 20 MB，请拆分为多个文件。');
  const fileName=baseFileName(file.name);
  if(containsPII(fileName)){if(el.importFile)el.importFile.value='';return toast('文件名疑似包含个人信息（姓名、手机号、身份证号、病案号或 8 位以上连续数字，例如不带分隔符的日期），请重命名后重新选择；日期可写成 2026-10-14。');}
  try{
    const buffer=await file.arrayBuffer();
    const sha256=await sha256Bytes(buffer);
    const {headers,data,lines}=parseRegistryCsv(new TextDecoder('utf-8').decode(buffer));assertContext(op);
    if(data.length>MAX_FILE_ROWS)throw new Error(`单个文件最多 ${MAX_FILE_ROWS} 行，请拆分为多个文件`);
    if(type==='labs'&&!labCatalog.length){await loadLabCatalog();assertContext(op);}
    if(type==='labs'&&!labCatalog.length)throw new Error('化验项目字典读取失败，请刷新页面后重试');
    const patientMap=await loadImportPatients(op);
    // 活检导入：读取已有的基准活检，预览时即可指出“该患者已有另一次基准活检”（数据库仍做最终校验）。
    const indexBiopsies=type==='biopsies'?new Map((await readAllRows(sb,'biopsies_long',op.project.id,()=>assertContext(op),500,{is_index:true},{select:'id,patient_code,biopsy_date,biopsy_kind'})).map(r=>[r.patient_code,r])):null;
    // 入组字段：读取最新的字段定义和已有取值，预览时即可指出“已有不同的值”（数据库仍做最终校验，不会覆盖）。
    let fieldsCtx=null;
    if(type==='fields'){
      const defs=await fieldsUi.load(op);
      if(!activeFields(defs).length)throw new Error(NO_ACTIVE_FIELDS);
      const existing=new Map();
      for(const r of await readAllRows(sb,'patient_field_values',op.project.id,()=>assertContext(op),500,{},{select:'id,patient_code,field_key,value_text,value_codes,value_num,value_date'})){
        if(!existing.has(r.patient_code))existing.set(r.patient_code,new Map());existing.get(r.patient_code).set(r.field_key,r);
      }
      fieldsCtx={fields:defs,existing,fieldLabels:fieldsUi.fieldLabels()};
    }
    _importParsed={op,type,batch:true,headers,data,lines,fileName,sha256,mapping:{},patients:patientMap,indexBiopsies,fieldsCtx,today:beijingToday(),result:null,chunks:null};
    revalidateBatch();
  }catch(e){if(currentContext(op)){_importParsed=null;toast('无法预览：'+registryErrorMessage(e));}}
}
function revalidateBatch(){
  const b=_importParsed;if(!b?.batch)return;
  b.result=b.type==='fields'
    ?validateFieldsBatch(b.fieldsCtx.fields,b.headers,b.data,{patients:b.patients,existing:b.fieldsCtx.existing,today:b.today,containsPII,lines:b.lines,piiHeaders:hs=>piiHeaderColumns(hs)})
    :validateBatch(b.type,b.headers,b.data,{catalog:labCatalog,unitMap,patients:b.patients,indexBiopsies:b.indexBiopsies,today:b.today,mapping:b.mapping,containsPII,lines:b.lines});
  _lastImportReport={type:b.type,result:b.result};
  // 校验结果变化（新文件、处理未映射项目等）后须重新核对警告。
  const warnBox=qs('#importWarnConfirm');if(warnBox)warnBox.checked=false;
  renderBatchPreview();
}
function renderBatchPreview(){
  const b=_importParsed,r=b.result,c=r.counts;const locked=!!b.chunks;
  el.importSummary.textContent=`目标：${b.op.project.name} / ${b.op.project.center_code}。文件：${b.fileName}。${KIND_LABELS[b.type]}共 ${c.total} 行${c.ignored?`，其中 ${c.ignored} 行已标记为不导入`:''}。阻断行不会写入；可写入行按每 500 行一块依次提交。`;
  const counts=qs('#importCounts');
  counts.innerHTML=`<span data-count="total">总行数 ${Number(c.total)}</span><span class="bi-count-ok" data-count="writable">可写入 ${Number(c.writable)}</span><span class="bi-count-warn" data-count="warn">警告 ${Number(c.warn)}</span><span class="bi-count-block" data-count="block">阻断 ${Number(c.block)}</span>`;
  counts.hidden=false;
  const unmappedBox=qs('#importUnmapped');
  if(b.type==='labs'&&r.unmapped.length){
    const options=labCatalog.map(x=>`<option value="${escapeHtml(x.code)}">${escapeHtml(x.name_cn)}（${escapeHtml(x.code)}）</option>`).join('');
    unmappedBox.innerHTML=`<div class="bi-unmapped"><b>未映射项目（${r.unmapped.length} 项）</b><div class="muted small">以下化验项目不在系统字典中，也没有匹配到常见名称或缩写。请逐项选择对应的字典项目，或标记为“不导入”；未处理的行不会写入。</div>
      <table class="table"><thead><tr><th>文件中的编码</th><th>文件中的名称</th><th>行数</th><th>映射到</th></tr></thead><tbody>${r.unmapped.map((u,i)=>`<tr><td>${escapeHtml(u.code)}</td><td>${escapeHtml(u.name)}</td><td>${Number(u.count)}</td><td><select data-unmapped-index="${i}" aria-label="未映射项目 ${i+1} 映射到"><option value="">-- 请选择 --</option><option value="${SKIP_MAPPING}">不导入</option>${options}</select></td></tr>`).join('')}</tbody></table></div>`;
    qsa('select[data-unmapped-index]',unmappedBox).forEach(s=>{s.value=b.mapping[r.unmapped[Number(s.dataset.unmappedIndex)].key]||'';s.disabled=locked;});
    unmappedBox.hidden=false;
  }else{unmappedBox.hidden=true;unmappedBox.replaceChildren();}
  if(r.fileIssues.length){
    el.importTable.innerHTML=`<div class="warnbox">${r.fileIssues.map(f=>`表头问题（${escapeHtml(f.col)}）：${escapeHtml(f.reason)} ${escapeHtml(f.fix)}`).join('<br>')}</div>`;
  }else{
    const problems=r.rows.filter(x=>x.status!=='ok'),fine=r.rows.filter(x=>x.status==='ok');
    const shown=[...problems.slice(0,300),...fine.slice(0,20)].sort((a,b2)=>a.line-b2.line);
    const cols=b.headers;const labelOf=h=>b.fieldsCtx?.fieldLabels?.[h]||fieldLabel(h);
    el.importTable.innerHTML=`<table class="table"><thead><tr><th>行号</th><th>状态</th>${cols.map(h=>`<th title="${escapeHtml(h)}">${escapeHtml(labelOf(h))}</th>`).join('')}<th>问题与提示</th></tr></thead><tbody>${shown.map(x=>`<tr class="bi-row-${x.status}" data-line="${Number(x.line)}"><td>${Number(x.line)}</td><td>${ROW_STATUS_LABELS[x.status]}</td>${cols.map(h=>`<td>${escapeHtml(h==='patient_code'&&x.codePii?MASKED_CODE:(x.cells[h]??''))}</td>`).join('')}<td>${x.issues.map(i=>`<div class="bi-issue-${i.level}">${escapeHtml(labelOf(i.col))}：${escapeHtml(i.reason)}${i.fix?' '+escapeHtml(i.fix):''}</div>`).join('')}</td></tr>`).join('')}</tbody></table>${problems.length>300||fine.length>20?`<div class="muted small" style="padding:6px">仅显示前 300 个问题行与前 20 个正常行；完整清单请下载错误报告。</div>`:''}`;
  }
  const warnRow=qs('#importWarnConfirmRow');warnRow.style.display=c.warn?'flex':'none';
  const warnBox=qs('#importWarnConfirm');warnBox.disabled=locked;if(!c.warn)warnBox.checked=false;
  qs('#btnDownloadImportErrors').style.display=r.fileIssues.length||r.rows.some(x=>x.issues.some(i=>i.level!=='info'))?'':'none';
  el.btnConfirmImport.dataset.blocked=r.fileIssues.length||!c.writable?'1':'';
  el.btnConfirmImport.disabled=busyButtons.has(el.btnConfirmImport)||el.btnConfirmImport.dataset.blocked==='1'||!canProject('can_write');
  el.importPreview.style.display='block';
}
function onUnmappedChange(e){
  const s=e.target.closest('select[data-unmapped-index]');const b=_importParsed;if(!s||!b?.batch||b.chunks)return;
  const entry=b.result.unmapped[Number(s.dataset.unmappedIndex)];if(!entry)return;
  if(s.value)b.mapping[entry.key]=s.value;else delete b.mapping[entry.key];
  revalidateBatch();
}
function downloadImportErrors(){
  const report=_importParsed?.batch?{type:_importParsed.type,result:_importParsed.result}:_lastImportReport;if(!report?.result)return;
  downloadCsvUtf8Bom(`import_errors_${report.type}_${fmtDate(new Date())}.csv`,errorReportCsv(report.result));
}
async function confirmImport(){
  if(_importParsed?.batch)return confirmBatchImport();
  if(!requireProjectCapability('can_write'))return;
  const batch=_importParsed;if(!batch)return;
  const btn=el.btnConfirmImport;
  try{
    assertContext(batch.op);if(batch.results.some(r=>!r.ok))throw new Error('请先修正全部错误');
    if(!qs('#importUnitsConfirm')?.checked)throw new Error('请先确认肌酐与随访UPCR单位');
    if(!await confirmInPage(`将 ${batch.results.length} 行提交到「${batch.op.project.name}」？基线只更新本次非空字段，服务器将整批校验并去重。`))return;
    if(batch!==_importParsed)return;
    assertContext(batch.op);
    setBusy(btn,true);el.importProgress.style.display='block';el.importProgress.textContent='正在事务提交，请保留页面；若断线可用同一预览重试。';
    const {data,error}=await sb.rpc('import_registry_rows',{p_project_id:batch.op.project.id,p_kind:batch.type,p_rows:versionedImportRows(batch),p_batch_id:batch.batchId});
    if(error&&/stale_registry_record|record_version_required/.test(error.message||'')){
      if(currentContext(batch.op)&&_importParsed===batch){
        const stale=/stale_registry_record/.test(error.message||'');
        // 数据库不说明是哪一行：按预览时锁定的版本重新读取一次，列出预览后被修改或删除的研究编号。
        const codes=stale?await changedSincePreview(batch):null;
        if(!currentContext(batch.op)||_importParsed!==batch)return;
        clearImportPreview();qc13?.invalidate();
        el.importProgress.style.display='block';
        el.importProgress.textContent=!stale?'未导入：页面版本较旧或基线版本信息不完整。本批没有写入，请刷新页面后重新选择文件预览。'
          :codes?.length?`未导入：预览后，${codes.length} 位患者的基线已被其他成员或页面修改或删除：${codes.slice(0,20).join('、')}${codes.length>20?` 等（共 ${codes.length} 位）`:''}。本批没有写入任何一行。请在看板中核对这些患者的最新记录（可在“修改记录”中查看是谁改的），再重新选择文件预览。`
          :'未导入：预览后有患者的基线已被其他成员或页面修改，但未能确定是哪几位。本批没有写入任何一行，请重新选择文件预览。';
        toast('基线已变化，本批未导入，请重新预览');
      }
      return;
    }
    if(error)throw error;assertContext(batch.op);if(!data||data.total!==batch.results.length)throw new Error('服务器返回数量不一致，请保留批次并联系管理员核对');
    el.importProgress.textContent=`导入成功：新增 ${data.inserted}，更新 ${data.updated}，去重跳过 ${data.skipped}；批次 ${batch.batchId}`;
    qc13?.invalidate();invalidateAudit('已导入，请重新查看修改记录。');toast('整批导入已完成');_importParsed=null;el.importFile.value='';el.importPreview.style.display='none';
    await Promise.all([refreshFollowup(batch.op),loadExtras(),loadIssueSummary()]);
    if(qs('#importBatchesDetails')?.open)loadImportBatches();
  }catch(e){const rowLine=n=>batch?.results?.[n-1]?.row??null;if(batch&&currentContext(batch.op)){el.importProgress.style.display='block';el.importProgress.textContent=`未确认完成：${registryErrorMessage(e,{rowLine})} 批次 ${batch.batchId} 已保留，可修复后用同一预览重试；不要改用新批次重复提交。`;}toast('导入未完成：'+registryErrorMessage(e,{rowLine}));}
  finally{setBusy(btn,false);}
}
async function confirmBatchImport(){
  if(!requireProjectCapability('can_write'))return;
  const b=_importParsed;if(!b?.result)return;const btn=el.btnConfirmImport;
  try{
    assertContext(b.op);
    const c=b.result.counts;
    if(b.result.fileIssues.length||!c.writable)throw new Error('没有可写入的行，请先按预览修正文件');
    if(c.warn&&!qs('#importWarnConfirm')?.checked)throw new Error('有警告行：请逐行核对后勾选“已核对警告”，再确认导入');
    if(!b.chunks){
      const n=Math.ceil(c.writable/CHUNK_SIZE);
      if(!await confirmInPage(`将 ${c.writable} 行${KIND_LABELS[b.type]}分 ${n} 块提交到「${b.op.project.name}」？${c.block?`阻断的 ${c.block} 行不会写入。`:''}${c.warn?`其中 ${c.warn} 行警告已核对。`:''}`))return;
      b.chunks=buildChunks(b.result,()=>crypto.randomUUID());
      renderBatchPreview();
    }
    setBusy(btn,true);
    await runBatchChunks(b);
  }catch(e){if(currentContext(b.op))toast('导入未完成：'+registryErrorMessage(e));}
  finally{setBusy(btn,false);}
}
async function runBatchChunks(b){
  el.importProgress.style.display='block';
  for(const chunk of b.chunks){
    if(chunk.registered)continue;
    assertContext(b.op);
    el.importProgress.textContent=`正在提交第 ${chunk.index}/${chunk.total} 块（${chunk.rows.length} 行），请保留页面…`;
    try{
      if(!chunk.imported){
        const {data,error}=await sb.rpc('import_registry_rows',{p_project_id:b.op.project.id,p_kind:b.type,p_rows:chunk.rows,p_batch_id:chunk.batchId});
        if(error)throw error;assertContext(b.op);
        if(!data||Number(data.total)!==chunk.rows.length)throw new Error('服务器返回数量不一致，请保留本页并联系管理员核对');
        chunk.imported=true;chunk.reply=data;
      }
      const {error:regError}=await sb.rpc('register_import_file',{p_project_id:b.op.project.id,p_batch_id:chunk.batchId,p_file_sha256:b.sha256,p_file_name:b.fileName,p_chunk_index:chunk.index,p_chunk_total:chunk.total});
      if(regError)throw regError;assertContext(b.op);
      chunk.registered=true;chunk.error=null;
    }catch(e){
      if(!currentContext(b.op))throw e;
      chunk.error=registryErrorMessage(e,{rowLine:n=>chunk.lines[n-1]??null,fieldLabels:b.fieldsCtx?.fieldLabels});
      renderBatchResult(b,false);
      el.importProgress.textContent=`第 ${chunk.index}/${chunk.total} 块未完成，已停止提交后续块。${chunk.imported?'该块数据已写入，但文件信息登记未完成。':''}已成功的块不会重复写入。若是网络或登录问题，可点击“重试未完成的块”（沿用同一批次编号）；若需修改数据，请修正文件后重新上传，与已有记录相同的行会自动跳过。`;
      el.btnConfirmImport.dataset.label='重试未完成的块';
      return;
    }
  }
  renderBatchResult(b,true);
  el.importProgress.textContent='导入完成，结果见下方；可在“导入记录”中按批次查看与撤销。';
  toast(`${KIND_LABELS[b.type]}导入已完成`);
  _lastImportReport={type:b.type,result:b.result};
  clearImportPreview();
  const details=qs('#importBatchesDetails');
  await Promise.allSettled([loadExtras(),loadIssueSummary(),['baseline','visits'].includes(b.type)?refreshFollowup(b.op):loadOverview(b.op),details?.open?loadImportBatches():Promise.resolve()]);
}
function renderBatchResult(b,done){
  const box=qs('#importResult');if(!box)return;
  const num=v=>Number(v)||0;
  const ok=b.chunks.filter(c=>c.registered);
  const inserted=ok.reduce((s,c)=>s+num(c.reply?.inserted),0),skipped=ok.reduce((s,c)=>s+num(c.reply?.skipped),0);
  const blocked=b.result.counts.block;
  const rows=b.chunks.map(c=>{
    const state=c.registered?`成功：新增 ${num(c.reply?.inserted)}，跳过 ${num(c.reply?.skipped)}${c.reply?.replayed?'（重试时确认已写入）':''}`:c.error?`失败：${c.error}`:'未提交';
    return `<tr class="${c.registered?'':c.error?'bi-row-block':''}" data-chunk="${c.index}"><td>${c.index}/${c.total}</td><td>第 ${c.lines[0]}–${c.lines[c.lines.length-1]} 行</td><td>${escapeHtml(state)}</td><td><code title="${escapeHtml(c.batchId)}">${escapeHtml(c.batchId.slice(0,8))}</code></td></tr>`;
  }).join('');
  box.innerHTML=`<div class="${done?'okbox':'warnbox'}" data-import-outcome="${done?'done':'partial'}">${done?`导入完成（${escapeHtml(KIND_LABELS[b.type])}）：新增 ${inserted}，跳过 ${skipped}（与已有记录相同），共 ${b.chunks.length} 块。`:`导入未全部完成：成功 ${ok.length}/${b.chunks.length} 块，已成功的块已写入。`}${blocked?` 预览中阻断的 ${blocked} 行未写入，可下载错误报告修正后重传同一文件。`:''}</div>
    <table class="table"><thead><tr><th>块</th><th>行范围</th><th>结果</th><th>批次</th></tr></thead><tbody>${rows}</tbody></table>
    ${blocked||done===false?'<div class="btnbar"><button class="btn small" data-import-errors>下载错误报告 CSV</button></div>':''}`;
  box.hidden=false;
}
function fmtDateTime(value){
  const d=new Date(value);if(!value||!Number.isFinite(d.getTime()))return String(value??'');
  const p=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
async function loadImportBatches(){
  const box=qs('#importBatchesList');if(!box||!selectedProject)return;
  const op=captureContext();box.textContent='正在读取导入记录…';
  try{
    const {data,error}=await sb.rpc('list_import_batches',{p_project_id:op.project.id,p_limit:100});if(error)throw error;assertContext(op);
    _importBatches=Array.isArray(data)?data:[];renderImportBatches();
  }catch(e){if(currentContext(op))box.textContent='导入记录读取失败：'+registryErrorMessage(e);}
}
function renderImportBatches(){
  const box=qs('#importBatchesList');if(!box)return;
  if(!_importBatches.length){box.textContent='暂无导入记录。';return;}
  const canWrite=canProject('can_write');const num=v=>Number(v)||0;
  box.innerHTML=`<table class="table"><thead><tr><th>类型</th><th>时间</th><th>操作者</th><th>文件名</th><th>块序</th><th>新增 / 跳过</th><th>状态</th><th></th></tr></thead><tbody>${_importBatches.map((r,i)=>`<tr data-batch-row="${i}">
    <td>${escapeHtml(KIND_LABELS[r.kind]||'其他')}</td><td>${escapeHtml(fmtDateTime(r.created_at))}</td><td>${escapeHtml(r.created_by_email||'—')}</td><td>${escapeHtml(r.file_name||'—')}</td>
    <td>${r.chunk_index&&r.chunk_total?`${num(r.chunk_index)}/${num(r.chunk_total)}`:'—'}</td><td>${num(r.inserted)} / ${num(r.skipped)}</td>
    <td>${r.undone_at?`<span class="badge bad">已撤销</span> ${escapeHtml(fmtDateTime(r.undone_at))}${r.undo_reason?`：${escapeHtml(r.undo_reason)}`:''}`:'<span class="badge ok">有效</span>'}</td>
    <td>${!r.undone_at&&UNDOABLE_KINDS.includes(r.kind)?(r.undo_supported===true?(canWrite?`<button class="btn small danger" data-project-capability="can_write" data-undo-index="${i}">撤销本批次</button>`:''):'<span class="muted small" data-undo-unsupported>该批次导入于支持撤销之前，不能自动撤销</span>'):''}</td></tr>`).join('')}</tbody></table>`;
}
function openUndoForm(index){
  const target=_importBatches[index];if(!target||target.undo_supported!==true||!requireProjectCapability('can_write'))return;
  _undoTarget=target;
  const form=qs('#importUndoForm');const label=qs('#importUndoTarget');
  if(label)label.textContent=`撤销批次：${KIND_LABELS[target.kind]||'其他'}，${fmtDateTime(target.created_at)}，${target.file_name||'未记录文件名'}${target.chunk_index&&target.chunk_total?`（第 ${Number(target.chunk_index)}/${Number(target.chunk_total)} 块）`:''}，新增 ${Number(target.inserted)||0} 条。`;
  qs('#importUndoReason').value='';qs('#importUndoResult').textContent='';
  form.hidden=false;qs('#importUndoReason').focus();
}
function closeUndoForm(){_undoTarget=null;const form=qs('#importUndoForm');if(form)form.hidden=true;const r=qs('#importUndoReason');if(r)r.value='';}
async function confirmUndoBatch(){
  if(!requireProjectCapability('can_write'))return;
  const target=_undoTarget;if(!target)return;
  const out=qs('#importUndoResult');const reason=qs('#importUndoReason').value.trim();const n=[...reason].length;
  if(n<2||n>500){out.textContent='请填写 2–500 字的撤销原因（不含身份信息）。';return;}
  if(containsPII(reason)){out.textContent='撤销原因中检测到疑似个人身份信息（手机号、身份证号、住院号、姓名等），请删除后再提交。';return;}
  const op=captureContext();const btn=qs('#btnConfirmUndoBatch');setBusy(btn,true);
  try{
    const {data,error}=await sb.rpc('undo_import_batch',{p_project_id:op.project.id,p_batch_id:target.batch_id,p_reason:reason});if(error)throw error;assertContext(op);
    closeUndoForm();
    out.textContent=data?.already_undone?'该批次此前已撤销，本次未重复操作。':`已撤销本批次：删除 ${Number(data?.deleted)||0} 条记录；因导入后已被更正而保留 ${Number(data?.kept_changed)||0} 条${data?.kept_referenced!=null?`；因其他批次引用而保留 ${Number(data.kept_referenced)||0} 条`:''}。`;
    await Promise.allSettled([loadImportBatches(),loadExtras(),loadIssueSummary(),['baseline','visits'].includes(target.kind)?refreshFollowup(op):loadOverview(op)]);
  }catch(e){if(currentContext(op))out.textContent='撤销未完成：'+registryErrorMessage(e);}
  finally{setBusy(btn,false);}
}

init();
