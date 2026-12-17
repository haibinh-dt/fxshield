// FXShield UI: rendering, roles, events, localStorage. Classic script (no modules), works on file://.
// RULE: this file never computes finance numbers. Every amount shown comes from FXEngine / FXWorkflow / FXQuotes and is
// formatted with FXI18n.fmt. The only arithmetic here is chart geometry (pixels), never displayed as a number.
// Roles are a client-side simulation for the demo, not authentication. Every action handler re-checks role and case
// status (not only the buttons).
(function () {
  'use strict';
  var E = window.FXEngine, D = window.FXData, OA = window.FXOpenAPI, CH = window.FXChat, IM = window.FXImport;
  var W = window.FXWorkflow, Q = window.FXQuotes, I18 = window.FXI18n;
  var STORE_KEY = 'fxshield.state.v2', STATE_VERSION = 2;

  var SCREENS = ['dashboard', 'import', 'exposure', 'decisions', 'banks', 'settlement', 'cases', 'audit'];
  var ACCESS = {
    ACCOUNTANT: SCREENS.slice(),
    CFO: ['dashboard', 'exposure', 'decisions', 'banks', 'settlement', 'cases', 'audit']
  };
  var ACTOR = { ACCOUNTANT: 'acc-01', CFO: 'cfo-01' };
  var ROLE_EN = { ACCOUNTANT: 'Treasury accountant', CFO: 'CFO' };
  var PD = E.policyDefaults(null);

  // ---------------------------------------------------------------- state + storage (versioned)
  var storageOk = true, migrationNote = false;
  var state = load();
  if (!ACCESS[state.role]) { state.role = 'ACCOUNTANT'; save(); }

  function freshState(datasetId, role, screen, lang) {
    return { v: STATE_VERSION, lang: lang || 'en', datasetId: datasetId || 'REF0', role: role || 'ACCOUNTANT', screen: screen || 'dashboard',
      ds: {}, mappings: {}, drafts: {}, ui: { exTab: 'covered', chart: 'revised', confirmedOnly: false, caseSearch: '', importAll: false, numberFormat: '' } };
  }
  function load() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && s.v === STATE_VERSION && s.ds && s.ui) return s;
      }
      if (window.localStorage.getItem('fxshield.state.v1')) migrationNote = true; // older layout: not loaded, left untouched
    } catch (e) { storageOk = false; }
    return freshState();
  }
  function save() { try { window.localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { storageOk = false; } }
  function nowStamp() {
    var d = new Date(), off = -d.getTimezoneOffset(), sign = off >= 0 ? '+' : '-';
    function p(n) { return (n < 10 ? '0' : '') + n; }
    off = Math.abs(off);
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' +
      p(d.getSeconds()) + sign + p(Math.floor(off / 60)) + ':' + p(off % 60);
  }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function defaultCalc() {
    return { horizon: PD.horizon, level: PD.level, lossLimitM: PD.lossLimitM, stressedOverride: '', quoteRate: '', bufferDays: '7', deliverableOverride: '' };
  }
  function defaultExercise(d) {
    var o = d.obligations[0], first = o ? Math.min.apply(null, o.schedule.map(function (x) { return x.day; })) : 60;
    var n = I18.fmt('en').num;
    return { stressRate: n(PD.exerciseStressRate), fwdRate: n(PD.exerciseForwardRate), lossLimitM: PD.lossLimitM, valueDay: String(first), deliverable: '' };
  }
  function slice() {
    var id = state.datasetId;
    if (!state.ds[id]) {
      var data = D.datasets[id](), log = [];
      data.obligations.forEach(function (o) {
        (o.changeHistory || []).forEach(function (c) {
          log = E.auditAppend(log, { timestamp: c.timestamp, actor: 'erp-import', role: 'System', action: 'SCHEDULE_CHANGE_RECORDED',
            details: { id: c.id, obligationId: o.id, source: c.source, before: c.before, after: c.after, asOfDay: c.day } });
        });
      });
      log = E.auditAppend(log, { timestamp: nowStamp(), actor: 'system', role: 'System', action: 'DATASET_LOADED', details: { dataset: id, asOfDay: data.asOf.day } });
      state.ds[id] = { data: data, cases: {}, findings: {}, policyCases: [], calc: defaultCalc(), exercise: defaultExercise(data), audit: log,
        feedScenario: 'AS_SCHEDULED', feedResponses: {}, quotes: { purpose: 'SELL_USD', amount: '10,000', snap: 0, manual: [], prevSnap: null, csv: null }, invoice: data.obligations[0] ? data.obligations[0].id : null };
      save();
    }
    return state.ds[id];
  }
  function audit(action, details) {
    var s = slice();
    s.audit = E.auditAppend(s.audit, { timestamp: nowStamp(), actor: ACTOR[state.role], role: ROLE_EN[state.role],
      action: action, details: Object.assign({ asOfDay: s.data.asOf.day }, details) });
  }
  function ctxFor(caseId) { return { role: state.role, actor: ACTOR[state.role], at: nowStamp(), day: slice().data.asOf.day, caseId: caseId }; }
  function mainCase() {
    var s = slice(), oc = W.openCases(s.data);
    if (!oc.length) return null;
    return { id: oc[0].id, mismatch: oc[0].mismatch, rec: s.cases[oc[0].id] || null };
  }
  function approvedChoice() { var mc = mainCase(); return mc ? W.approvedPlan(mc.rec, slice().data) : null; }
  function view() { var s = slice(); return E.analyse(s.data, { choice: approvedChoice(), bands: D.stressBands }); }

  // ---------------------------------------------------------------- language + html helpers
  function L() { return state.lang === 'vi' ? 'vi' : 'en'; }
  function T(key, p) { return I18.t(L(), key, p); }
  function F() { return I18.fmt(L()); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function usd(v) { return F().usd(v); }
  function vndM(v) { return F().vndM(v); }
  function day(d) { return F().day(d); }
  function dd(d) { return F().dayDate(d); }
  function rate(v) { return F().rate(v); }
  function tag(text, cls) { return '<span class="tag ' + esc(cls || '') + '">' + esc(text) + '</span>'; }
  function sevTag(s) { return tag(I18.sevLabel(s, L()), 'sev-' + s); }
  function stTag(st) { return tag(I18.statusLabel(st, L()), 'st-' + st); }
  // Simulated day + the real wall-clock time the action was recorded, labelled so the two are not read as one timestamp.
  function whenTxt(iso, dayNo) { return dd(dayNo) + (iso ? ' · ' + F().time(iso) + (L() === 'vi' ? ' giờ máy' : ' local') : ''); }
  function when(iso, dayNo) { return iso ? esc(whenTxt(iso, dayNo)) : '–'; }
  function canSee(screen) { return ACCESS[state.role].indexOf(screen) >= 0; }
  function draft(id, fallback) { return state.drafts[id] != null ? state.drafts[id] : (fallback || ''); }
  var flash = null; // one-line result of the last action

  // Contextual help: a small "i" button opens 2–3 lines (click / Enter / Space); Escape or outside click closes it.
  var helpOpen = null;
  function help(key, a) {
    var open = helpOpen === key, title = helpTitle(key);
    return '<span class="help-wrap"><button type="button" class="help" id="help-btn-' + key + '" data-action="help" data-help="' + key + '" aria-expanded="' + open +
      '" aria-controls="help-pop-' + key + '" aria-label="' + esc(T('help.label', { t: title })) + '">i</button>' +
      (open ? '<span class="help-pop" role="dialog" id="help-pop-' + key + '" aria-label="' + esc(title) + '">' + helpBody(key, a).map(function (l) { return '<span>' + esc(l) + '</span>'; }).join('') + '</span>' : '') + '</span>';
  }
  function helpTitle(key) {
    var en = { cover: 'Hedge coverage', budget: 'Budget rate', stress: 'Stress test', gap: 'Delivery gap', bankside: 'Bank buy / sell', quotetype: 'Quote type',
      validity: 'Quote validity', swap: 'Swap legs', partial: 'Partial bank data', unexplained: 'Unexplained difference' };
    var vi = { cover: 'Tỷ lệ phòng ngừa', budget: 'Tỷ giá ngân sách', stress: 'Kiểm tra biến động', gap: 'Thiếu hụt khi giao', bankside: 'Ngân hàng mua / bán',
      quotetype: 'Loại báo giá', validity: 'Hiệu lực báo giá', swap: 'Hai vế hoán đổi', partial: 'Dữ liệu ngân hàng chưa đủ', unexplained: 'Chênh lệch chưa giải thích' };
    return (L() === 'vi' ? vi : en)[key] || key;
  }
  function helpBody(key, a) {
    var f = F(), vi = L() === 'vi', x = a.exposure, k = a.kpis;
    var o = x.byObligation[0] || { usd: 0, hedgedUsd: 0, budgetRate: 0, budgetVnd: 0 };
    switch (key) {
      case 'cover': return vi
        ? ['Công ty đã khóa tỷ giá cho ' + f.num(o.hedgedUsd) + ' trong ' + f.usd(o.usd) + ' dự kiến thu, tương đương ' + f.pctN(o.coverPct) + '.', 'Tỷ lệ này chưa cho biết công ty có đủ USD vào ngày giao hay không.']
        : ['The company has fixed the rate for ' + f.num(o.hedgedUsd) + ' of the ' + f.usd(o.usd) + ' it expects, ' + f.pctN(o.coverPct) + '.', 'It does not tell you whether the USD will be there on the delivery day.'];
      case 'budget': return vi
        ? ['Tỷ giá kế hoạch của công ty: ' + f.rate(o.budgetRate) + '. ' + f.usd(o.usd) + ' × ' + f.rate(o.budgetRate) + ' = ' + f.vndM(o.budgetVnd) + '.', 'Thấp hơn ngân sách là chênh lệch so với kế hoạch, không phải khoản lỗ kế toán.']
        : ['The company\'s planning rate: ' + f.rate(o.budgetRate) + '. ' + f.usd(o.usd) + ' × ' + f.rate(o.budgetRate) + ' = ' + f.vndM(o.budgetVnd) + '.', 'Below budget is a change from plan, not an accounting loss.'];
      case 'stress': return vi
        ? ['Giả định tỷ giá biến động bất lợi một mức đã xảy ra trong quá khứ, tính từ tỷ giá ngân sách.', 'Ví dụ 3,7% (mức xấu 1/20 trong 3 tháng từ 2020) đưa 25.600 xuống 24.652,8. Không phải dự báo.']
        : ['Assumes the rate moves against you by a move seen before, measured from the budget rate.', 'Example: 3.7% (the 1-in-20 three-month move since 2020) takes 25,600 to 24,652.8. Not a forecast.'];
      case 'gap': return vi
        ? ['Số USD phải giao cho ngân hàng vượt số USD về trước ngày đó: ' + f.usd(k.contractualGapUsd) + (k.contractualGapDay != null ? ' vào ' + f.day(k.contractualGapDay) : '') + '.', 'Đây là nhu cầu vốn ngắn hạn, không phải khoản lỗ.']
        : ['USD owed to the bank exceeds the USD that arrives by that day: ' + f.usd(k.contractualGapUsd) + (k.contractualGapDay != null ? ' on ' + f.day(k.contractualGapDay) : '') + '.', 'It is a short-term funding need, not a loss.'];
      case 'bankside': return vi
        ? ['Tỷ giá MUA của ngân hàng áp dụng khi công ty BÁN USD; tỷ giá BÁN áp dụng khi công ty MUA USD.', 'Chỉ so sánh cùng một chiều, cùng sản phẩm, cùng ngày giá trị.']
        : ['The bank\'s BUY rate applies when the company SELLS USD; its SELL rate applies when the company BUYS USD.', 'Compare only the same side, product and value date.'];
      case 'quotetype': return vi
        ? ['Tham chiếu: không giao dịch được. Niêm yết: bảng giá công bố. Tham khảo: để biết. Chắc chắn (mô phỏng): có thời hạn hiệu lực.', 'Hợp đồng đã ký không phải báo giá.']
        : ['Benchmark: not dealable. Listed: published rate sheet. Indicative: for information. Firm (simulated): has a validity window.', 'A signed contract is not a quote.'];
      case 'validity': return vi
        ? ['Báo giá chỉ dùng được đến thời điểm hết hiệu lực.', 'Báo giá hết hiệu lực không được so sánh.']
        : ['A quote can be used only until it expires.', 'Expired quotes are not compared.'];
      case 'swap': return vi
        ? ['Vế gần: công ty mua lại 10.000 USD ngày 60 để giao đủ hợp đồng. Vế xa: công ty bán 10.000 USD ngày 75 khi tiền khách về.', 'Hai vế cố định khi ngân hàng ký xác nhận.']
        : ['Near leg: the company buys USD 10,000 on Day 60 to complete the forward delivery. Far leg: it sells USD 10,000 on Day 75 when the customer pays.', 'Both legs are fixed when the bank signs the confirmation.'];
      case 'partial': return vi
        ? ['Có ngân hàng dự kiến chưa gửi dữ liệu cho các ngày cần.', 'Số đã ghi nhận chỉ là một phần; chưa có kết quả cuối cùng và chưa có chênh lệch chưa giải thích. Kết nối chưa xong không phải khoản lỗ.']
        : ['An expected bank has not reported the days needed.', 'The observed amount is partial: no final result and no unexplained difference. A pending connection is not a loss.'];
      case 'unexplained': return vi
        ? ['Số ngân hàng ghi nhận trừ đi phần giải thích được (ngân sách, thị trường, kỳ hạn, hoán đổi, chênh lệch giá, phí).', 'Khác 0 nghĩa là cần hỏi ngân hàng, chưa chắc là lỗi.']
        : ['Bank-recorded VND minus everything explained (budget, market, forward, swap, spread, fees).', 'Non-zero means ask the bank; it is not proof of an error.'];
      default: return [key];
    }
  }

  // ---------------------------------------------------------------- render root
  function scenarioTitle(id, d) {
    var changed = d.obligations.some(function (o) { return (o.changeHistory || []).length; });
    if (id === 'REF0' && changed) return T('sc.REF0.changed');
    return T('sc.' + id);
  }
  function render() {
    var s = slice(), d = s.data, a = view(), f = F();
    if (!canSee(state.screen)) state.screen = 'dashboard';
    // header
    var sel = document.getElementById('sel-dataset');
    sel.innerHTML = ['REF0', 'REF-DELAY', 'REF-POSTING'].map(function (id) {
      var dd0 = state.ds[id] ? state.ds[id].data : D.datasets[id]();
      return '<option value="' + id + '"' + (id === state.datasetId ? ' selected' : '') + '>' + esc(scenarioTitle(id, dd0)) + ' (' + id + ')</option>';
    }).join('');
    sel.value = state.datasetId;
    var rs = document.getElementById('sel-role');
    rs.innerHTML = ['ACCOUNTANT', 'CFO'].map(function (r) { return '<option value="' + r + '"' + (r === state.role ? ' selected' : '') + '>' + esc(T('role.' + r)) + '</option>'; }).join('');
    rs.value = state.role;
    setText('lbl-company', T('company')); setText('lbl-scenario', T('scenario')); setText('lbl-role', T('role'));
    setText('role-note', T('role.note')); setText('btn-reset', T('reset')); setText('brand-sub', T('app.sub'));
    // One simulation notice, in the chosen language (user request 2026-12-17); the EN | VI toggle switches it.
    setText('banner-en', T('banner') + ' · ' + T('banner.sim'));
    setText('banner-vi', '');
    var bn = document.getElementById('banner-en'); if (bn && bn.setAttribute) bn.setAttribute('lang', L());
    setHtml('lang-toggle', ['en', 'vi'].map(function (l) {
      return '<button type="button" class="lang' + (L() === l ? ' active' : '') + '" data-action="lang" data-lang="' + l + '" aria-pressed="' + (L() === l) + '">' + l.toUpperCase() + '</button>';
    }).join('<span aria-hidden="true">|</span>'));
    var cov = a.coverage, covTxt = cov && cov.due ? T('coverage.chip', { r: cov.receivedCount, n: cov.expectedCount }) : T('coverage.none');
    setHtml('asof', '<span class="k">' + esc(T('asof')) + '</span> ' + esc(dd(d.asOf.day)) + ' · <span class="' + (cov && cov.due && !cov.complete ? 'warn-text' : '') + '">' + esc(covTxt) + '</span>');
    setHtml('refstrip', refStrip());
    document.documentElement && (document.documentElement.lang = L());
    renderNav();
    var html = {
      dashboard: dashboardView, import: importView, exposure: exposureView, decisions: decisionsView,
      banks: banksView, settlement: settlementView, cases: casesView, audit: auditView
    }[state.screen](a);
    var pre = '';
    if (!storageOk) pre += '<div class="note warn">' + esc(T('storage.off')) + '</div>';
    if (migrationNote) pre += '<div class="note">' + esc(L() === 'vi' ? 'Trạng thái demo của phiên bản cũ không được nạp (định dạng khác).' : 'Saved demo state from an older version was not loaded (different format).') + '</div>';
    if (flash) pre += '<div class="flash ' + (flash.ok ? 'ok' : 'bad') + '" role="status">' + esc(flash.text) + '</div>';
    pre += portalNoticeHtml();
    setHtml('main', pre + html);
  }
  function setText(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; }
  function setHtml(id, v) { var el = document.getElementById(id); if (el) el.innerHTML = v; }
  function refStrip() {
    var snap = Q.PROVIDERS[0].snapshot(slice().quotes.snap), f = F();
    return '<span class="k">' + esc(T('ref.strip')) + '</span> <b class="num">' + esc(rate(snap.reference.rate)) + '</b> · ' + esc(f.time(snap.reference.timestamp)) +
      ' ' + esc(f.date(snap.day)) + ' · <span class="muted">' + esc(T('ref.notdeal')) + '</span>' +
      (canSee('banks') ? ' · <button type="button" class="linkbtn" data-action="goto" data-screen="banks" data-focus="compare">' + esc(T('ref.compare')) + '</button>' : '');
  }
  var NAV_ICON = {
    dashboard: '<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>',
    import: '<path d="M8 2v8M5 7l3 3 3-3M2.5 10.5v3h11v-3"/>',
    exposure: '<path d="M2 13.5h12M3 11l3-3.5 2.5 2L13 4.5M10 4.5h3v3"/>',
    decisions: '<path d="M3 3h10v4H3zM3 9h6v4H3zM11 10.5l1.5 1.5 2.5-3"/>',
    banks: '<path d="M2 6h12L8 2.5 2 6zM3.5 6.5v5M6.5 6.5v5M9.5 6.5v5M12.5 6.5v5M2 13.5h12"/>',
    settlement: '<path d="M2.5 5h10M10 2.5 12.5 5 10 7.5M13.5 11h-10M6 8.5 3.5 11 6 13.5"/>',
    cases: '<path d="M2.5 4.5h11v9h-11zM5.5 4.5v-2h5v2M5 8h6M5 10.5h4"/>',
    audit: '<path d="M4 2.5h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1zM5.5 6h5M5.5 8.5h5M5.5 11h3"/>'
  };
  function renderNav() {
    setHtml('nav', SCREENS.filter(canSee).map(function (id) {
      return '<button type="button" data-action="nav" data-screen="' + id + '" class="' + (state.screen === id ? 'active' : '') + '"' + (state.screen === id ? ' aria-current="page"' : '') + '>' +
        '<svg class="nav-ico" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + NAV_ICON[id] + '</svg>' +
        '<span class="nav-label">' + esc(T('nav.' + id)) + '</span></button>';
    }).join(''));
  }
  function pageHead(title, sub, right) {
    return '<div class="page-head"><div><h1>' + esc(title) + '</h1>' + (sub ? '<p class="lede">' + esc(sub) + '</p>' : '') + '</div>' + (right || '') + '</div>';
  }

  // ---------------------------------------------------------------- findings, cases and attention rows (from engine output)
  function mismatchEx(a) { return a.exceptions.filter(function (e) { return e.type === 'MATURITY_MISMATCH'; })[0] || null; }
  function caseFindings(a, caseId) { return a.exceptions.filter(function (e) { return e.caseId === caseId && (e.type === 'MATURITY_MISMATCH' || e.type === 'LIQUIDITY_SHORTFALL'); }); }
  function spotOutlay(a) {
    var p = a.options.paths && a.options.paths[0];
    var leg = p && p.available ? p.legs.filter(function (l) { return l.kind === 'spot'; })[0] : null;
    return leg ? { vnd: -leg.vnd, rate: leg.rate, usd: leg.usd, day: leg.day } : null;
  }
  function decisionDue(m) { return m ? m.day - OA.LIMITS.spotDays : null; } // spot settles T+2 (calendar days, assumption)
  function nextStep(st, role, plan) {
    var vi = L() === 'vi';
    switch (st) {
      case 'NOT_STARTED': case 'DRAFT': return vi ? 'Kế toán: chọn phương án, kiểm tra bằng chứng, trình CFO' : 'Accountant: choose a plan, check the evidence, submit to the CFO';
      case 'RETURNED': return vi ? 'Kế toán: xem lý do trả lại, sửa và trình lại' : 'Accountant: read the return reason, revise and resubmit';
      case 'NEEDS_REVIEW': return vi ? 'Kế toán: điều khoản đã đổi – xem lại và trình lại' : 'Accountant: terms changed – review and resubmit';
      case 'SUBMITTED': return vi ? 'CFO: phê duyệt hoặc trả lại kèm lý do' : 'CFO: approve or return with a reason';
      case 'APPROVED': return plan === 'B' ? (vi ? 'Kế toán: gửi yêu cầu đã duyệt cho SIM-BANK-A; chờ xác nhận' : 'Accountant: send the approved request to SIM-BANK-A; await its confirmation')
        : (vi ? 'Kế toán: mua giao ngay theo kế hoạch; khoảng thiếu còn mở đến khi ngân hàng hạch toán' : 'Accountant: make the planned spot purchase; the gap stays open until the bank posts it');
      default: return '';
    }
  }
  function attentionRows(a) {
    var s = slice(), rows = [], mc = mainCase(), mx = mismatchEx(a), f = F(), vi = L() === 'vi';
    if (mc && mx && mx.status !== 'RESOLVED') {
      var st = W.effectiveStatus(mc.rec, s.data), out = spotOutlay(a), due = decisionDue(mc.mismatch);
      var linked = caseFindings(a, mc.id);
      rows.push({ id: mc.id, sev: 'HIGH', screen: 'decisions',
        finding: I18.exTitle('MATURITY_MISMATCH', L()) + ' · ' + T('att.linked', { n: linked.length }),
        codes: linked.map(function (e) { return e.type; }).join(' + '),
        impact: [T('att.funding', { usd: usd(mx.usd) })].concat(out ? [T('att.outlay', { v: vndM(out.vnd), r: rate(out.rate) })] : []),
        next: nextStep(st, state.role, mc.rec && mc.rec.plan) + (st === 'APPROVED' && mx.status === 'PLAN_APPROVED' ? '' : ''),
        owner: st === 'SUBMITTED' ? 'CFO' : 'Treasury accountant', due: due });
    }
    var cov = a.coverage;
    if (cov && cov.due && cov.missing.length) {
      rows.push({ id: 'DATA', sev: 'MEDIUM', screen: 'banks', finding: T('att.data') + ' · ' + T('coverage.chip', { r: cov.receivedCount, n: cov.expectedCount }),
        codes: 'COVERAGE', impact: [T('att.data.impact', { out: vndM(a.kpis.outstandingExpectedVnd) })],
        next: T('att.data.next', { banks: cov.missing.join(', ') }), owner: 'Treasury accountant', due: a.asOfDay });
    }
    a.exceptions.forEach(function (e) {
      if (e.status === 'RESOLVED' || e.type === 'MATURITY_MISMATCH' || (e.type === 'LIQUIDITY_SHORTFALL' && e.caseId)) return;
      if (s.findings[e.id] && s.findings[e.id].closure) return;
      rows.push({ id: e.id, sev: e.severity, screen: e.type === 'POSTING_DIFFERENCE' || e.type === 'FEE_REVIEW' || e.type === 'DUPLICATE_POSTING' || e.type === 'POSTING_MISSING' ? 'settlement' : 'cases',
        finding: I18.exTitle(e.type, L()), codes: e.type,
        impact: [e.type === 'FEE_REVIEW' ? f.vndM(e.vnd) + (vi ? ' phí cần xem lại' : ' charge to review') : (e.vnd != null && e.type === 'POSTING_DIFFERENCE' ? f.signedM(e.vnd) + (vi ? ' triệu VND chưa giải thích' : 'm VND unexplained') : (e.usd != null ? usd(e.usd) : '–'))],
        next: actionText(e), owner: e.owner, due: e.day });
    });
    return rows;
  }
  function actionText(e) {
    var vi = L() === 'vi';
    var map = {
      POSTING_DIFFERENCE: ['Ask ' + e.bank + ' for the posting advice and record the answer', 'Hỏi ' + e.bank + ' chứng từ hạch toán và ghi lại câu trả lời'],
      FEE_REVIEW: ['Ask ' + e.bank + ' what the charge is for; do not rule', 'Hỏi ' + e.bank + ' khoản phí dùng cho việc gì; không tự kết luận'],
      APPROVAL_UNVERIFIED: ['CFO: review the deal after execution and record the outcome', 'CFO: xem xét giao dịch sau khi thực hiện và ghi kết quả'],
      INTERBANK_TRANSFER_REQUIRED: ['Arrange and evidence the USD transfer between banks', 'Sắp xếp và lưu bằng chứng chuyển USD giữa ngân hàng'],
      EXPECTED_RECEIPT_MISSING: ['Ask the customer for remittance details; update the ERP schedule', 'Hỏi khách hàng chứng từ chuyển tiền; cập nhật lịch ERP'],
      DUPLICATE_POSTING: ['Ask the bank whether the entry was booked twice', 'Hỏi ngân hàng có ghi trùng bút toán không'],
      POSTING_MISSING: ['Ask the bank whether the deal settled', 'Hỏi ngân hàng giao dịch đã thanh toán chưa'],
      OVER_HEDGE: ['CFO: review the unallocated forward amount', 'CFO: xem xét phần kỳ hạn chưa phân bổ'],
      STALE_RATE: ['Refresh the rate before using it', 'Cập nhật tỷ giá trước khi dùng'],
      SWAP_POSTED_WITHOUT_CONFIRMATION: ['Obtain the signed confirmation from the bank platform', 'Lấy xác nhận có chữ ký từ nền tảng ngân hàng']
    };
    var m = map[e.type];
    return m ? (vi ? m[1] : m[0]) : e.action;
  }
  function attentionTable(rows) {
    if (!rows.length) return '<p class="muted">' + esc(T('att.none')) + '</p>';
    return '<div class="table-wrap"><table class="att"><thead><tr><th>' + esc(T('att.finding')) + '</th><th>' + esc(T('att.impact')) + '</th><th>' +
      esc(T('att.next')) + '</th><th>' + esc(T('att.owner')) + '</th></tr></thead><tbody>' + rows.map(function (r) {
        return '<tr><td>' + sevTag(r.sev) + ' <button type="button" class="linkbtn strong" data-action="goto" data-screen="' + r.screen + '" data-focus="' + esc(r.id) + '">' + esc(r.finding) + '</button>' +
          '<div class="code">' + esc(r.codes) + '</div></td><td class="num-cell">' + r.impact.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') + '</td>' +
          '<td>' + esc(r.next) + '</td><td>' + esc(I18.ownerLabel(r.owner, L())) + '<div class="muted small">' + esc(T('att.by', { d: dd(r.due) })) + '</div></td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // ---------------------------------------------------------------- 1 Overview
  function dashboardView(a) {
    var s = slice(), d = s.data, k = a.kpis, isCfo = state.role === 'CFO', mc = mainCase(), mx = mismatchEx(a), f = F();
    var lead = leadPanel(a, mc, mx);
    var o = a.exposure.byObligation[0];
    var res = k.outcomeKind === 'ACTUAL' ? T('res.actual', { v: vndM(k.outcomeVnd) }) : (k.outcomeKind === 'PARTIAL' ? T('res.partial')
      : (k.outcomeKind === 'PROJECTED' ? T('res.projected', { v: vndM(k.outcomeVnd) }) : T('res.pending')));
    var strip = '<dl class="pos-strip">' +
      item(T('pos.expected'), usd(k.netUsd), a.position.settled ? T('pos.open') + ': ' + usd(k.openUsd) : '') +
      item(T('pos.contracted') + ' ' + help('cover', a), usd(a.exposure.hedgedUsd), f.pctN(k.coverPct)) +
      item(T('pos.gap') + ' ' + help('gap', a), k.contractualGapUsd ? usd(k.contractualGapUsd) : '0', k.contractualGapDay != null ? dd(k.contractualGapDay) : '') +
      item(T('pos.budget') + ' ' + help('budget', a), vndM(k.budgetVnd), o ? rate(o.budgetRate) : '') +
      item(T('pos.result'), res, k.varianceVnd != null ? f.signedM(k.varianceVnd) + (L() === 'vi' ? ' triệu so với ngân sách' : 'm vs budget') : '') + '</dl>';
    var att = '<section class="panel"><div class="panel-head"><h2>' + esc(T('att.title')) + '</h2></div>' + attentionTable(attentionRows(a)) + '</section>';
    var chart = '<section class="panel">' + flowChartBlock(a) + '</section>';
    var main = isCfo ? lead + att + strip + chart : lead + strip + att + chart;
    return pageHead(T('ov.title'), isCfo ? T('ov.sub.cfo') : T('ov.sub.acc')) + main;
    function item(label, value, sub) {
      return '<div class="pos-item"><dt>' + label + '</dt><dd><b class="num">' + esc(value) + '</b>' + (sub ? '<span class="muted small">' + esc(sub) + '</span>' : '') + '</dd></div>';
    }
  }
  function leadPanel(a, mc, mx) {
    var s = slice(), d = s.data, k = a.kpis, f = F(), vi = L() === 'vi', lines = [], head, tone = 'neutral', action = '';
    var cov = a.coverage;
    if (mx && mx.status !== 'RESOLVED') {
      var m = mc.mismatch, o = d.obligations.filter(function (x) { return x.id === m.obligationId; })[0];
      var inBy = o.schedule.filter(function (x) { return x.day <= m.day; }).reduce(function (t, x) { return t.concat([x.usd]); }, []);
      var fwd = d.forwards.filter(function (x) { return x.obligationId === m.obligationId && x.valueDay <= m.day; });
      var pol = E.policyCheck(d, { obligationId: m.obligationId, stressPct: 0, lossLimitVnd: 0 });
      var tm = pol.timing.filter(function (x) { return x.day === m.day; })[0];
      head = T('lead.gap', { usd: f.num(m.usd), day: day(m.day), dayn: m.day, usdv: usd(m.usd) });
      lines.push(T(d.asOf.day < m.day ? 'lead.gap.why' : 'lead.gap.why.past', { in: usd(tm ? tm.arrivingUsd : 0), out: usd(tm ? tm.dueUsd : 0), left: m.day - d.asOf.day }));
      if (F().weekend(m.day)) lines.push(T('weekend.note', { d: dd(m.day) }));
      tone = 'risk';
      var st = W.effectiveStatus(mc.rec, d);
      lines.push(T('stage.line') + ': ' + T('wf.st.' + st) + (mc.rec && mc.rec.plan ? ' · ' + T('dec.' + mc.rec.plan + '.ref') : '') + (mx.status === 'PLAN_APPROVED' ? ' · ' + I18.statusLabel('PLAN_APPROVED', L()) : '') +
        (mx.status === 'AWAITING_BANK_CONFIRMATION' ? ' · ' + I18.statusLabel('AWAITING_BANK_CONFIRMATION', L()) : ''));
      action = '<button type="button" class="btn primary" data-action="goto" data-screen="decisions" data-focus="' + esc(mc.id) + '">' + esc(T('nav.decisions')) + '</button>';
    } else if (k.outcomeKind === 'PARTIAL' && cov && cov.due && !cov.missing.length) {
      var mrefs = missingRefs(a);
      head = T('lead.missing', { n: mrefs.length }); tone = 'warn';
      lines.push(T('lead.missing.why', { obs: vndM(k.observedVnd), out: vndM(k.outstandingExpectedVnd), refs: mrefs.join(', ') }));
      action = '<button type="button" class="btn primary" data-action="goto" data-screen="settlement" data-focus="items">' + esc(T('nav.settlement')) + '</button>';
    } else if (k.outcomeKind === 'PARTIAL' && cov && cov.due) {
      head = T('lead.partial', { r: cov.receivedCount, n: cov.expectedCount }); tone = 'warn';
      lines.push(T('lead.partial.why', { obs: vndM(k.observedVnd), banks: cov.missing.join(', '), out: vndM(k.outstandingExpectedVnd) }));
      action = '<button type="button" class="btn primary" data-action="goto" data-screen="banks" data-focus="DATA">' + esc(T('st.connect', { b: cov.missing.join(', ') })) + '</button>';
    } else if (k.outcomeKind === 'ACTUAL') {
      var lc = W.lifecycle(mc ? mc.rec : null, d, a);
      var items = a.exceptions.filter(function (e) { return e.status !== 'RESOLVED' && !(s.findings[e.id] && s.findings[e.id].closure); });
      head = items.length ? T('lead.recon.items', { n: items.length }) : T('lead.recon.ok', { v: vndM(k.outcomeVnd), var: f.signedM(k.varianceVnd) + (vi ? ' triệu' : 'm') });
      tone = items.length ? 'warn' : 'ok';
      if (items.length) lines.push(T('res.actual', { v: vndM(k.outcomeVnd) }) + ' · ' + f.signedM(k.varianceVnd) + (vi ? ' triệu so với ngân sách' : 'm vs budget'));
      action = '<button type="button" class="btn primary" data-action="goto" data-screen="settlement">' + esc(T('nav.settlement')) + '</button>';
    } else {
      head = T('lead.ok'); tone = 'ok';
      var oo = d.obligations[0], fw = d.forwards[0];
      if (oo && fw) lines.push(T('lead.ok.why', { in: usd(oo.schedule.filter(function (x) { return x.day <= fw.valueDay; }).reduce(function (t, x) { return t.concat([x.usd]); }, []).length ? E.deliverableUsd(d, fw.valueDay) : 0), day: day(fw.valueDay), out: usd(fw.usd) }));
    }
    if (mx && mx.status === 'RESOLVED' && mx.historical) lines.push(T('lead.gap.hist', { usd: f.num(mx.usd), day: day(mx.day), dayn: mx.day, usdv: usd(mx.usd), ev: (mx.evidenceIds || []).join(', ') }));
    return '<section class="lead ' + tone + '"><div class="lead-body"><h2 class="lead-head">' + esc(head) + '</h2>' +
      lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div><div class="lead-act">' + action + '</div></section>';
  }

  function missingRefs(a) {
    return a.settlement && a.settlement.ok ? a.settlement.postingChecks.filter(function (c) { return c.status === 'MISSING' || c.status === 'AWAITING_DATA'; }).map(function (c) { return c.ref; }) : [];
  }
  // Dated cash-flow chart (SVG): receipts up, deliveries down, balance after each day as a marker; zero line visible.
  function flowSeries(d, ladder, confirmedOnly) {
    var days = {};
    ladder.events.forEach(function (e) {
      if (confirmedOnly) {
        var ok = (d.postings || []).some(function (p) { return p.day === e.day && (p.ref === e.sourceId || p.ref === e.obligationId) && p.usd; });
        if (!ok && e.type !== 'SWAP_NEAR' && e.type !== 'SWAP_FAR') return;
      }
      var x = days[e.day] || (days[e.day] = { day: e.day, inUsd: 0, outUsd: 0, labels: [] });
      if (e.usd >= 0) x.inUsd += e.usd; else x.outUsd -= e.usd;
      x.labels.push(e.sourceId);
      x.balanceUsd = e.balanceUsd;
    });
    return Object.keys(days).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return days[k]; });
  }
  function svgFlow(series, opening, opts) {
    opts = opts || {};
    if (!series.length) return '<p class="muted">' + esc(T('ch.noflows')) + '</p>';
    var Wd = opts.width || 620, H = 210, padL = 64, padR = 16, top = 22, bottom = 44, f = F();
    var maxV = 1; series.forEach(function (x) { maxV = Math.max(maxV, x.inUsd, x.outUsd, Math.abs(x.balanceUsd)); });
    var plotH = H - top - bottom, zeroY = top + plotH / 2, scale = (plotH / 2) / maxV;
    var step = (Wd - padL - padR) / series.length, bw = Math.min(26, step / 4);
    var parts = ['<svg class="flow" viewBox="0 0 ' + Wd + ' ' + H + '" role="img" aria-label="' + esc(opts.title || T('ch.title')) + '">'];
    parts.push('<line x1="' + padL + '" x2="' + (Wd - padR) + '" y1="' + zeroY + '" y2="' + zeroY + '" class="zero"/>');
    parts.push('<text x="' + (padL - 6) + '" y="' + (zeroY + 4) + '" class="ax" text-anchor="end">0</text>');
    parts.push('<text x="' + (padL - 6) + '" y="' + (top + 4) + '" class="ax" text-anchor="end">+' + esc(f.num(maxV / 1000)) + 'k</text>');
    parts.push('<text x="' + (padL - 6) + '" y="' + (top + plotH + 4) + '" class="ax" text-anchor="end">−' + esc(f.num(maxV / 1000)) + 'k</text>');
    series.forEach(function (x, i) {
      var cx = padL + step * i + step / 2;
      if (x.inUsd) parts.push('<rect class="in" x="' + (cx - bw - 2) + '" y="' + (zeroY - x.inUsd * scale) + '" width="' + bw + '" height="' + (x.inUsd * scale) + '"><title>' + esc(T('ch.in') + ' ' + usd(x.inUsd)) + '</title></rect>' +
        '<text class="v" x="' + (cx - bw / 2 - 2) + '" y="' + (zeroY - x.inUsd * scale - 4) + '" text-anchor="middle">+' + esc(f.num(x.inUsd / 1000)) + 'k</text>');
      if (x.outUsd) parts.push('<rect class="out" x="' + (cx + 2) + '" y="' + zeroY + '" width="' + bw + '" height="' + (x.outUsd * scale) + '"><title>' + esc(T('ch.out') + ' ' + usd(x.outUsd)) + '</title></rect>' +
        '<text class="v" x="' + (cx + bw / 2 + 2) + '" y="' + (zeroY + x.outUsd * scale + 12) + '" text-anchor="middle">−' + esc(f.num(x.outUsd / 1000)) + 'k</text>');
      var by = zeroY - x.balanceUsd * scale, short = x.balanceUsd < 0;
      parts.push('<line class="bal-tick" x1="' + (cx - bw - 6) + '" x2="' + (cx + bw + 6) + '" y1="' + by + '" y2="' + by + '"/>' +
        '<circle class="bal' + (short ? ' short' : '') + '" cx="' + (cx + bw + 10) + '" cy="' + by + '" r="4"/>' +
        '<text class="bv' + (short ? ' short' : '') + '" x="' + (cx + bw + 17) + '" y="' + (by + 4) + '">' + esc((short ? T('ch.short') + ' ' : '') + f.num(x.balanceUsd / 1000) + 'k') + '</text>');
      parts.push('<text class="ax" x="' + cx + '" y="' + (H - bottom + 18) + '" text-anchor="middle">' + esc(day(x.day)) + '</text>' +
        '<text class="ax small" x="' + cx + '" y="' + (H - bottom + 32) + '" text-anchor="middle">' + esc(x.labels.join(', ')) + '</text>');
    });
    parts.push('</svg>');
    return parts.join('');
  }
  function flowChartBlock(a) {
    var s = slice(), d = s.data, mode = state.ui.chart, conf = state.ui.confirmedOnly;
    var head = '<div class="panel-head"><h2>' + esc(T('ch.title')) + '</h2><div class="seg-row" role="group">' +
      segBtn('chart', 'revised', T('ch.revised'), mode === 'revised') + segBtn('chart', 'compare', T('ch.compare'), mode === 'compare') +
      '<label class="check"><input type="checkbox" data-ui="confirmedOnly"' + (conf ? ' checked' : '') + '> ' + esc(T('ch.confirmed')) + '</label></div></div>';
    var revised = svgFlow(flowSeries(d, a.ladder, conf), a.ladder.openingUsd, { title: T('ch.revised') });
    var body;
    if (mode === 'compare') {
      var o = d.obligations[0], ch = o && o.changeHistory && o.changeHistory[0];
      if (ch) {
        var orig = clone(d); orig.obligations[0].schedule = ch.before.map(function (b, i) { return { id: o.id + '-O' + (i + 1), day: b.day, usd: b.usd, receivingBank: o.schedule[0].receivingBank }; });
        orig.swapConfirmations = [];
        var lo = E.buildLadder(orig, { openingBalances: a.openingBalances });
        body = '<div class="grid-2"><div><h3>' + esc(T('ch.original')) + '</h3>' + svgFlow(flowSeries(orig, lo, false), lo.openingUsd, { width: 420, title: T('ch.original') }) + '</div>' +
          '<div><h3>' + esc(T('ch.revised')) + '</h3>' + svgFlow(flowSeries(d, a.ladder, conf), a.ladder.openingUsd, { width: 420, title: T('ch.revised') }) + '</div></div>';
      } else body = revised + '<p class="muted small">' + esc(L() === 'vi' ? 'Chưa có thay đổi lịch thanh toán.' : 'No schedule change recorded.') + '</p>';
    } else body = revised;
    return head + body + '<div class="legend"><span><i class="sw in"></i>' + esc(T('ch.in')) + '</span><span><i class="sw out"></i>' + esc(T('ch.out')) + '</span><span><i class="sw bal"></i>' + esc(T('ch.bal')) + '</span></div>' +
      '<p class="muted small">' + esc(T('ch.note', { o: usd(a.ladder.openingUsd) })) + ' ' + esc(T('days.note')) + '</p>';
  }
  function segBtn(key, val, label, active) {
    return '<button type="button" class="seg' + (active ? ' active' : '') + '" data-action="ui-set" data-key="' + key + '" data-val="' + val + '" aria-pressed="' + active + '">' + esc(label) + '</button>';
  }

  // ---------------------------------------------------------------- 3 Exposure & hedge policy
  function exposureView(a) {
    var s = slice(), d = s.data, f = F(), tab = state.ui.exTab;
    var inv = d.obligations.filter(function (o) { return o.id === s.invoice; })[0] || d.obligations[0];
    var sel = '<label class="field inline">' + esc(T('ex.invoice')) + ' <select id="sel-invoice">' + d.obligations.map(function (o) {
      return '<option value="' + esc(o.id) + '"' + (o.id === inv.id ? ' selected' : '') + '>' + esc(o.id + ' · ' + o.counterparty + ' · ' + usd(o.usd)) + '</option>'; }).join('') + '</select></label>';
    var tabs = '<div class="tabs" role="tablist">' + [['covered', 'ex.t1'], ['deliver', 'ex.t2'], ['policy', 'ex.t3']].map(function (t) {
      return '<button type="button" role="tab" class="tab' + (tab === t[0] ? ' active' : '') + '" aria-selected="' + (tab === t[0]) + '" data-action="ui-set" data-key="exTab" data-val="' + t[0] + '">' + esc(T(t[1])) + '</button>';
    }).join('') + '</div>';
    var body = tab === 'deliver' ? deliverTab(a, inv) : (tab === 'policy' ? policyTab(a, inv) : coveredTab(a, inv));
    return pageHead(T('ex.title'), T('ex.sub'), sel) + tabs + body + rateRecords(a);
  }
  function coveredTab(a, inv) {
    var x = a.exposure.byObligation.filter(function (o) { return o.id === inv.id; })[0], d = slice().data, f = F();
    var fw = d.forwards.filter(function (y) { return y.obligationId === inv.id; });
    var pctC = Math.max(0, Math.min(100, x.coverPct)), settled = a.position.settled;
    return '<section class="panel"><div class="panel-head"><h2>' + esc(T('ex.t1')) + ' ' + help('cover', a) + '</h2></div>' +
      (settled ? '<div class="note">' + esc(L() === 'vi' ? 'Hóa đơn đã tất toán: hôm nay không còn rủi ro mở. Số liệu dưới đây là lúc ký hợp đồng.' : 'This invoice is settled: nothing is open today. The figures below are as at inception.') + '</div>' : '') +
      '<div class="cover-figs"><div><span class="muted small">' + esc(T('ex.cov.expected')) + '</span><b class="num">' + esc(usd(x.usd)) + '</b></div>' +
      '<div><span class="muted small">' + esc(T('ex.cov.contracted')) + '</span><b class="num">' + esc(usd(x.hedgedUsd)) + '</b></div>' +
      '<div><span class="muted small">' + esc(T('ex.cov.exposed')) + '</span><b class="num">' + esc(usd(x.residualUsd)) + '</b></div></div>' +
      '<div class="cover-bar" role="img" aria-label="' + esc(f.pctN(x.coverPct) + ' / ' + f.pctN(100 - x.coverPct)) + '"><span class="c" style="width:' + pctC + '%">' + esc(f.pctN(x.coverPct, 0) + ' ' + T('ex.cov.contracted')) + '</span>' +
      '<span class="r" style="width:' + (100 - pctC) + '%">' + esc(f.pctN(100 - x.coverPct, 0) + ' ' + T('ex.cov.exposed')) + '</span></div>' +
      '<p>' + esc(T('ex.cov.text', { c: usd(x.hedgedUsd), q: usd(x.usd), p: f.pctN(x.coverPct), r: f.pctN(100 - x.coverPct) })) + '</p>' +
      '<details><summary>' + esc(T('details')) + '</summary>' + fw.map(function (y) {
        return '<p class="small">' + esc(T('ex.cov.rates', { b: rate(inv.budgetRate), f: rate(y.rate), id: y.id, bank: y.bank, d: dd(y.valueDay) })) + '</p>';
      }).join('') + '<p class="small muted">' + esc(L() === 'vi' ? 'Nguồn: ' : 'Sources: ') + esc([inv.id, inv.budgetRateId].concat(fw.map(function (y) { return y.id + ' (' + y.confirmationRef + ')'; })).join(', ')) + '</p></details></section>';
  }
  function deliverTab(a, inv) {
    var s = slice(), d = s.data, f = F();
    var real = E.policyCheck(d, calcOpts(s.calc, inv.id));
    var tm = real.timing[0], late = inv.schedule.filter(function (x) { return tm && x.day > tm.day; });
    var limitOk = real.status === 'WITHIN_LIMIT' || real.status === 'NO_EXPOSURE';
    var mc = mainCase();
    return '<section class="panel"><div class="panel-head"><h2>' + esc(T('ex.t2')) + ' ' + help('gap', a) + '</h2></div>' +
      '<div class="flags">' + tag(limitOk ? T('ex.flag.limit.ok') : T('ex.flag.limit.no'), limitOk ? 'ok' : 'warn') + ' ' +
      tag(tm ? T('ex.flag.delivery.no', { usd: usd(tm.shortUsd), d: day(tm.day) }) : T('ex.flag.delivery.ok'), tm ? 'risk' : 'ok') + '</div>' +
      (tm ? '<dl class="fig-row"><div><dt>' + esc(T('ex.del.in', { d: day(tm.day) })) + '</dt><dd class="num">' + esc(usd(tm.arrivingUsd)) + '</dd></div>' +
        '<div><dt>' + esc(T('ex.del.out', { d: day(tm.day) })) + '</dt><dd class="num">' + esc(usd(tm.dueUsd)) + '</dd></div>' +
        '<div><dt>' + esc(T('ex.del.open')) + '</dt><dd class="num">' + esc(usd(a.ladder.openingUsd)) + '</dd></div>' +
        '<div class="risk"><dt>' + esc(T('ex.del.short', { d: day(tm.day) })) + '</dt><dd class="num">' + esc(usd(tm.shortUsd)) + '</dd></div></dl>' +
        late.map(function (x) { return '<p class="small">' + esc(T('ex.del.late', { usd: usd(x.usd), d: dd(x.day) })) + '</p>'; }).join('') : '') +
      svgFlow(flowSeries(d, a.ladder, false), a.ladder.openingUsd) +
      (mc ? '<div class="btn-row"><button type="button" class="btn" data-action="goto" data-screen="decisions" data-focus="' + esc(mc.id) + '">' + esc(T('ex.case.link')) + '</button></div>' : '') + '</section>';
  }
  function calcOpts(c, invId) {
    var band = D.stressBands[c.horizon] ? D.stressBands[c.horizon][c.level] : null;
    var qr = E.parseNumber(c.quoteRate);
    return { obligationId: invId, stressPct: band, stressedRate: E.parseNumber(c.stressedOverride), lossLimitVnd: E.parseVndM(c.lossLimitM),
      newQuote: qr == null ? null : { rate: qr, stale: false }, bufferDays: E.parseNumber(c.bufferDays) == null ? 7 : E.parseNumber(c.bufferDays),
      deliverableUsd: E.parseNumber(c.deliverableOverride) };
  }
  function policyTab(a, inv) {
    var s = slice(), c = s.calc, f = F();
    function opt(v, label, cur) { return '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + esc(label) + '</option>'; }
    var bands = D.stressBands[c.horizon];
    var form = '<div class="form-grid">' +
      '<label class="field">' + esc(T('pol.horizon')) + '<select data-calc="horizon">' + opt('1m', T('pol.h1m'), c.horizon) + opt('3m', T('pol.h3m'), c.horizon) + opt('6m', T('pol.h6m'), c.horizon) + '</select></label>' +
      '<label class="field"><span class="field-label">' + esc(T('pol.band')) + ' ' + help('stress', a) + '</span><select data-calc="level">' + ['typical', 'bad', 'severe'].map(function (lv) { return opt(lv, T('pol.' + lv) + ' (' + f.pctN(bands[lv]) + ')', c.level); }).join('') + '</select></label>' +
      '<label class="field">' + esc(T('pol.limit')) + '<input data-calc="lossLimitM" inputmode="decimal" value="' + esc(c.lossLimitM) + '"></label>' +
      '<label class="field">' + esc(T('pol.buffer')) + '<input data-calc="bufferDays" inputmode="numeric" value="' + esc(c.bufferDays) + '"></label>' +
      '<details class="field-more"><summary>' + esc(L() === 'vi' ? 'Giả định nâng cao' : 'Advanced assumptions') + '</summary><div class="form-grid">' +
        '<label class="field">' + esc(T('pol.stressOverride')) + '<input data-calc="stressedOverride" inputmode="decimal" value="' + esc(c.stressedOverride) + '"></label>' +
        '<label class="field">' + esc(T('pol.deliverable')) + '<input data-calc="deliverableOverride" inputmode="decimal" value="' + esc(c.deliverableOverride) + '"></label>' +
      '</div></details></div>';
    return '<section class="panel"><div class="panel-head"><h2>' + esc(T('pol.real')) + '</h2><span class="muted small">' + esc(inv.id) + '</span></div>' + form +
      '<div id="calc-result">' + realPolicyResult(a, inv) + '</div></section>' + exercisePanel(a, inv);
  }
  function realPolicyResult(a, inv) {
    var s = slice(), o = calcOpts(s.calc, inv.id), f = F();
    if (o.lossLimitVnd == null || (o.stressPct == null && o.stressedRate == null)) return '<div class="note">' + esc(L() === 'vi' ? 'Nhập hạn mức chịu lỗ và mức kiểm tra.' : 'Enter a loss limit and a stress level.') + '</div>';
    var r = E.policyCheck(s.data, o);
    var quoteField = r.quoteNeeded ? '<label class="field narrow">' + esc(T('pol.quote')) + '<input data-calc="quoteRate" inputmode="decimal" value="' + esc(s.calc.quoteRate) + '"></label>' : '';
    function row(k, v, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th scope="row">' + esc(k) + '</th><td class="r num">' + esc(v) + '</td></tr>'; }
    var tm = r.timing[0];
    return quoteField + '<div class="grid-2"><table class="kv">' +
      row(T('pol.out.stress'), rate(r.stressedRate)) +
      row(T('pol.out.before'), vndM(r.lossNoCoverVnd)) +
      row(T('pol.out.after'), vndM(r.shortfallVnd)) +
      row(T('pol.out.limit'), vndM(r.lossLimitVnd)) +
      row(T('pol.out.existing'), usd(r.existingUsd) + ' @ ' + r.contracts.map(function (x) { return rate(x.rate); }).join(', ')) +
      row(T('pol.out.additional'), usd(r.additionalUsd), r.additionalUsd ? 'hl' : '') +
      row(T('pol.out.deliverable', { d: day(r.maturityDay) }), usd(r.deliverableUsd)) +
      (r.remainingBreachVnd > 0 ? row(T('pol.out.breach'), vndM(r.remainingBreachVnd), 'risk') : '') +
      (r.requiredTotalRatio != null && r.referenceRate ? row(T('pol.out.reqTotal', { r: rate(r.referenceRate) }), f.pct(r.requiredTotalRatio) + ' · ' + usd(r.requiredTotalUsd)) : '') +
      '</table><div><p>' + tag(r.status, 'code') + ' ' + esc(T('pol.st.' + r.status)) + (r.escalateTo ? ' ' + tag('→ CFO', 'warn') : '') + '</p>' +
      (tm ? '<p class="warn-text">' + esc(T('pol.timing', { usd: usd(tm.shortUsd), d: day(tm.day) })) + '</p>' : '') +
      '<p class="muted small">' + esc(T('pol.conditional')) + '</p></div></div>' +
      '<details><summary>' + esc(T('pol.formula')) + '</summary><p class="small">' + esc(T('pol.formula.text')) + '</p></details>';
  }
  function exerciseOpts(s, inv) {
    var x = s.exercise, vday = E.parseNumber(x.valueDay);
    return { exposureUsd: inv.usd, direction: inv.direction, budgetRate: inv.budgetRate, forwardRate: E.parseNumber(x.fwdRate),
      stressedRate: E.parseNumber(x.stressRate), lossLimitVnd: E.parseVndM(x.lossLimitM), maturityDay: vday,
      deliverableUsd: E.parseNumber(x.deliverable) != null ? E.parseNumber(x.deliverable) : (vday == null ? null : E.deliverableUsd(s.data, vday)), existingHedgeUsd: 0 };
  }
  function exercisePanel(a, inv) {
    var s = slice(), x = s.exercise;
    function inp(k, label) { return '<label class="field">' + esc(label) + '<input data-ex="' + k + '" inputmode="decimal" value="' + esc(x[k]) + '"></label>'; }
    return '<section class="panel exercise"><div class="panel-head"><h2>' + esc(T('pol.exercise')) + '</h2>' + tag(L() === 'vi' ? 'Bài tập' : 'Exercise', 'muted') + '</div>' +
      '<p class="muted small">' + esc(T('pol.exercise.note')) + '</p><div class="form-grid">' +
      inp('stressRate', T('pol.out.stress')) + inp('fwdRate', T('pol.fwdExample')) + inp('lossLimitM', T('pol.limit')) +
      inp('valueDay', L() === 'vi' ? 'Ngày giá trị của hợp đồng' : 'Hedge value day') + inp('deliverable', T('pol.deliverable')) +
      '</div><div id="ex-result">' + exerciseResult(inv) + '</div></section>';
  }
  function exerciseResult(inv) {
    var s = slice(), o = exerciseOpts(s, inv), f = F();
    if (o.forwardRate == null || o.stressedRate == null || o.lossLimitVnd == null) return '<div class="note">' + esc(L() === 'vi' ? 'Nhập tỷ giá kiểm tra, tỷ giá kỳ hạn và hạn mức.' : 'Enter a stress rate, a forward rate and a limit.') + '</div>';
    var r = E.policyCover(o);
    function cell(k, v) { return '<div class="cell"><span class="muted small">' + esc(k) + '</span><b class="num">' + esc(v) + '</b></div>'; }
    return '<div class="calc-out">' + cell(T('pol.out.before'), vndM(r.unhedgedLossVnd)) + cell(T('pol.ex.out.cover'), r.hedgeRatio == null ? '–' : f.pct(r.hedgeRatio)) +
      cell(T('pol.ex.out.usd'), usd(r.requiredCoverUsd)) + cell(T('pol.out.deliverable', { d: day(o.maturityDay) }), usd(r.deliverableUsd)) + '</div>' +
      '<p>' + tag(r.status, 'code') + ' ' + esc(T('pol.st.' + r.status)) + '</p>' + (r.status === 'INFEASIBLE' ? sendPolicyRow(s) : '');
  }
  function exKey(x) { return JSON.stringify([x.stressRate, x.fwdRate, x.lossLimitM, x.valueDay, x.deliverable]); }
  function sentCase(s) { var k = exKey(s.exercise); return s.policyCases.filter(function (pc) { return exKey(pc.calc) === k; })[0] || null; }
  function sendPolicyRow(s) {
    var pc = sentCase(s);
    if (!pc) return state.role === 'ACCOUNTANT' ? '<div class="btn-row"><button type="button" class="btn" data-action="send-policy">' + esc(T('pol.send')) + '</button></div>' : '';
    return '<div class="btn-row">' + (state.role === 'ACCOUNTANT' ? '<button type="button" class="btn" data-action="send-policy" disabled>' + esc(T('pol.send')) + '</button>' : '') +
      '<span class="sent-label">' + esc(T('pol.sent', { d: dd(pc.sentDay), t: F().time(pc.sentAt) })) + ' · ' + esc(pc.id) + ' ' + tag(pc.status, 'code') + '</span>' +
      (state.role === 'CFO' && pc.status === 'PENDING' ? ' <button type="button" class="btn sm" data-action="policy-decision" data-id="' + esc(pc.id) + '" data-decision="ACKNOWLEDGED">' + esc(T('cs.ack')) + '</button>' : '') + '</div>';
  }
  function rateRecords(a) {
    var d = slice().data, stale = {};
    a.exceptions.forEach(function (e) { if (e.type === 'STALE_RATE') e.sourceIds.forEach(function (id) { stale[id] = true; }); });
    return '<details class="panel"><summary>' + esc(T('rates.records')) + '</summary><div class="table-wrap"><table><thead><tr><th>ID</th><th>' + esc(T('status')) + '</th><th>Use</th><th class="r">' + esc(T('rate')) + '</th><th>' + esc(T('day')) + '</th><th>' + esc(T('bank')) + '</th><th>Timestamp</th><th>' + esc(T('source')) + '</th></tr></thead><tbody>' +
      d.rates.map(function (r) {
        return '<tr><td class="mono">' + esc(r.id) + '</td><td>' + tag(r.type, 'code') + (r.scenario ? ' ' + tag(L() === 'vi' ? 'kịch bản' : 'scenario', 'muted') : '') + (stale[r.id] ? ' ' + tag('STALE', 'warn') : '') + '</td><td>' + esc(r.use) + '</td>' +
          '<td class="r num">' + esc(rate(r.rate)) + '</td><td>' + esc(day(r.day)) + '</td><td>' + esc(r.bank || '–') + '</td><td class="small">' + esc(String(r.timestamp).replace('T', ' ')) + '</td><td class="small">' + esc(r.source) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="muted small">' + esc(T('rates.scenario')) + '</p></details>';
  }

  // ---------------------------------------------------------------- 4 Options & approval
  function decisionsView(a) {
    var s = slice(), d = s.data, mc = mainCase(), f = F(), vi = L() === 'vi';
    var head = pageHead(T('dec.title'), T('dec.sub'));
    if (!mc) return head + '<section class="panel"><p class="muted">' + esc(T('dec.none')) + '</p></section>' + externalEvidence(a);
    var m = mc.mismatch, rec = mc.rec, st = W.effectiveStatus(rec, d), mx = mismatchEx(a);
    var lc = W.lifecycle(rec, d, a);
    var caseLine = '<p class="case-line" id="focus-' + esc(mc.id) + '"><b>' + esc(mc.id) + '</b> · ' + esc(T('dec.case', { inv: m.obligationId, fwd: m.forwardId, usd: f.num(m.usd), usdv: usd(m.usd), d: day(m.day), dn: day(m.day), r: dd(m.newReceiptDay) })) + '</p>';
    return head + caseLine + tracks(lc, rec, mx, a) + gapFacts(a) + optionsTable(a, m) + sensitivityPanel(a) + workflowPanel(a, mc, st) + externalEvidence(a) + stressDetails(a);
  }
  function tracks(lc, rec, mx, a) {
    var f = F();
    function step(label, state_, detail, done) {
      return '<li class="' + (done ? 'done' : '') + '"><span class="t-label">' + esc(label) + '</span><span class="t-state">' + esc(state_) + '</span>' + (detail ? '<span class="muted small">' + esc(detail) + '</span>' : '') + '</li>';
    }
    var hist = rec ? rec.history.filter(function (h) { return h.stage === 'APPROVED' || h.stage === 'SUBMITTED' || h.stage === 'RETURNED'; }).slice(-1)[0] : null;
    var ex = lc.execution;
    var exDetail = ex.state === 'PENDING' ? '' : (ex.evidence.join(', ') + (ex.approval ? ' · ' + T('ap.' + ex.approval) : '') + (ex.reviewed ? ' · ' + (L() === 'vi' ? 'đã xem xét sau thực hiện' : 'reviewed after execution') : ''));
    return '<ol class="tracks">' +
      step(T('track.approval'), T('wf.st.' + lc.approval.state), hist ? (hist.role + ' ' + hist.actor + ' · ' + whenTxt(hist.at, hist.day) + (hist.reason ? ' · "' + hist.reason + '"' : '') + (lc.approval.approvalRef ? ' · ' + lc.approval.approvalRef : '')) : '', lc.approval.state === 'APPROVED') +
      step(T('track.execution'), T('tr.' + ex.state), exDetail, ex.state !== 'PENDING') +
      step(T('track.settlement'), T('tr.' + lc.settlement.state), '', lc.settlement.state === 'SETTLED') +
      step(T('track.recon'), T('tr.' + lc.reconciliation.state), lc.reconciliation.openItems.join(', '), lc.reconciliation.state === 'RECONCILED') + '</ol>';
  }
  function gapFacts(a) {
    var k = a.kpis, f = F();
    return '<dl class="fig-row four">' +
      '<div class="' + (k.contractualGapUsd ? 'risk' : '') + '"><dt>' + esc(T('gap.contract')) + ' ' + help('gap', a) + '</dt><dd class="num">' + esc(k.contractualGapUsd ? usd(k.contractualGapUsd) + ' · ' + day(k.contractualGapDay) : '0') + '</dd></div>' +
      '<div><dt>' + esc(T('gap.projected')) + '</dt><dd class="num">' + esc(a.planLegs.length ? usd(k.projectedMinBalanceUsd) + (L() === 'vi' ? ' (thấp nhất)' : ' (lowest)') : '–') + '</dd></div>' +
      '<div><dt>' + esc(T('gap.confirmed')) + '</dt><dd class="small">' + esc(((slice().data.swapConfirmations || []).map(function (c) { return c.id; }).concat(slice().data.forwards.map(function (x) { return x.id; }))).join(', ')) + '</dd></div>' +
      '<div><dt>' + esc(T('gap.settled')) + '</dt><dd class="num">' + esc(k.observedVnd ? vndM(k.observedVnd) : '–') + '</dd></div></dl>';
  }
  function optionsTable(a, m) {
    var o = a.options, f = F(), vi = L() === 'vi', s = slice();
    var pa = o.paths[0], pb = o.paths[1];
    var rec = mainCase().rec, ret = rec && rec.status === 'RETURNED' ? rec.history.filter(function (h) { return h.stage === 'RETURNED'; }).slice(-1)[0] : null;
    function legsOf(p) {
      if (!p.available) return T('dec.unavailable', { m: p.message });
      return p.legs.map(function (l) { return (l.side === 'BUY' ? (vi ? 'Mua ' : 'Buy ') : (vi ? 'Bán ' : 'Sell ')) + usd(l.usd) + ' ' + day(l.day) + ' @ ' + rate(l.rate) + ' (' + l.kind + ', ' + l.bank + ')'; }).join('\n');
    }
    var budget = a.exposure.budgetVnd;
    var sA = pa.available ? E.settle(s.data, 'A') : null, sB = pb.available ? E.settle(s.data, 'B') : null;
    var nearLeg = pb.available ? pb.legs.filter(function (l) { return l.kind === 'swap' && l.side === 'BUY'; })[0] : null;
    var farLeg = pb.available ? pb.legs.filter(function (l) { return l.kind === 'swap' && l.side === 'SELL'; })[0] : null;
    var spot = spotOutlay(a);
    var trB = transferFor(a, 'B');
    var rows = [
      [T('dec.row.what'), T('dec.A.what', { d: day(m.day) }), T('dec.B.what', { usd: f.num(m.usd), usdv: usd(m.usd), d: day(m.day), dn: day(m.day), r: day(m.newReceiptDay) })],
      [T('dec.row.legs') + ' ' + help('swap', a), legsOf(pa), legsOf(pb)],
      [T('dec.row.funding', { d: day(m.day) }), spot ? T('dec.A.funding', { v: vndM(spot.vnd), usd: f.num(m.usd), usdv: usd(m.usd) }) : '–',
        nearLeg ? T('dec.B.funding', { v: vndM(-nearLeg.vnd), f: vndM(farLeg.vnd), r: day(farLeg.day) }) : '–'],
      [T('dec.row.certainty'), T('dec.A.certainty', { d: day(m.day) }), T('dec.B.certainty')],
      [T('dec.row.again'), T('dec.A.again'), T('dec.B.again', { r: day(m.newReceiptDay) })],
      [T('dec.row.gross'), pa.available ? vndM(pa.baseVnd) : '–', pb.available ? vndM(pb.baseVnd) : '–'],
      [T('dec.row.vsBudget'), pa.available ? f.signedM(pa.baseVnd - 0 === pa.baseVnd ? sA.expectedVnd - budget : 0) : '–', pb.available ? f.signedM(sB.expectedVnd - budget) : '–'],
      [T('dec.row.costs'), T('dec.costs.unknown'), T('dec.costs.unknown')],
      [T('dec.row.bank'), T('dec.A.bank'), T('dec.B.bank')],
      [T('dec.row.transfer'), T('dec.transfer.none'), trB ? T('dec.transfer.need', { usd: usd(trB.usd), usdv: usd(trB.usd), from: trB.fromBanks.join(', '), to: trB.toBank, d: day(trB.day), dn: day(trB.day) }) : T('dec.transfer.none')],
      [T('dec.row.assume'), T('dec.assume'), T('dec.assume')]
    ];
    return '<section class="panel" id="focus-options"><div class="panel-head"><h2>' + esc(vi ? 'So sánh hai phương án' : 'Compare the two responses') + '</h2>' +
      (ret ? tag((vi ? 'Bị trả lại: ' : 'Returned: ') + ret.reason, 'warn') : '') + '</div><div class="table-wrap"><table class="opts"><thead><tr><th></th>' +
      '<th>' + esc(T('dec.A', { d: day(m.day) })) + '<div class="muted small">' + esc(T('dec.A.ref')) + '</div></th>' +
      '<th>' + esc(T('dec.B', { usd: f.num(m.usd), usdv: usd(m.usd), d: day(m.newReceiptDay), dn: day(m.newReceiptDay) })) + '<div class="muted small">' + esc(T('dec.B.ref')) + '</div></th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><th scope="row">' + r[0] + '</th><td class="pre">' + esc(r[1]) + '</td><td class="pre">' + esc(r[2]) + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="muted small">' + esc(vi ? 'Không có phương án mặc định. FXShield chỉ chuẩn bị số liệu; CFO quyết định; ngân hàng thực hiện.' : 'No default. FXShield prepares the numbers; the CFO decides; the bank executes.') + '</p></section>';
  }
  function transferFor(a, path) {
    if (path !== 'B') return null;
    var s = slice(), d = clone(s.data), p = a.options.paths[1];
    if (!p || !p.available) return null;
    if (!(d.swapConfirmations || []).length) {
      var near = p.legs.filter(function (l) { return l.kind === 'swap' && l.side === 'BUY'; })[0], far = p.legs.filter(function (l) { return l.kind === 'swap' && l.side === 'SELL'; })[0];
      d.swapConfirmations = [{ id: 'WHAT-IF-B', obligationId: a.options.paths[1] ? mainCase().mismatch.obligationId : null, bank: near.bank, usd: near.usd, nearDay: near.day, farDay: far.day, nearRate: near.rate, farRate: far.rate }];
    }
    var t = E.bankPositions(d, { openingBalances: a.openingBalances }).transfersNeeded;
    return t[0] || null;
  }
  function sensitivityPanel(a) {
    var s = slice(), r = E.conversionSensitivity(s.data, {}), f = F();
    if (!r.ok) return '';
    var rows = r.rows.filter(function (x) { return x.aVnd != null && x.bVnd != null; });
    if (!rows.length) return '';
    var Wd = 560, H = 220, pl = 70, pr = 20, pt = 16, pb = 40;
    var xs = rows.map(function (x) { return x.rate; }), ys = []; rows.forEach(function (x) { ys.push(x.aVnd, x.bVnd); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    function X(v) { return pl + (v - x0) / (x1 - x0) * (Wd - pl - pr); }
    function Y(v) { return pt + (1 - (v - y0) / ((y1 - y0) || 1)) * (H - pt - pb); }
    function line(key, cls) { return '<polyline class="' + cls + '" points="' + rows.map(function (x) { return X(x.rate).toFixed(1) + ',' + Y(x[key]).toFixed(1); }).join(' ') + '"/>'; }
    var svg = '<svg class="sens" viewBox="0 0 ' + Wd + ' ' + H + '" role="img" aria-label="' + esc(T('dec.sens.title', { d: r.day })) + '">' +
      '<line class="axis" x1="' + pl + '" x2="' + (Wd - pr) + '" y1="' + (H - pb) + '" y2="' + (H - pb) + '"/>' +
      rows.map(function (x) { return '<text class="ax" x="' + X(x.rate) + '" y="' + (H - pb + 16) + '" text-anchor="middle">' + esc(rate(x.rate)) + '</text>'; }).join('') +
      [y0, y1].map(function (v) { return '<text class="ax" x="' + (pl - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + esc(f.num(v / 1e6, 1)) + '</text>'; }).join('') +
      line('aVnd', 'la') + line('bVnd', 'lb') +
      (r.crossing && r.crossing.rate >= x0 && r.crossing.rate <= x1 ? '<circle class="cross" cx="' + X(r.crossing.rate) + '" cy="' + Y(r.crossing.vnd) + '" r="5"/>' : '') +
      '<text class="ax" x="' + (Wd - pr) + '" y="' + (H - 6) + '" text-anchor="end">' + esc(L() === 'vi' ? 'Tỷ giá chuyển đổi ngày ' + r.day + ' (VND/USD)' : 'Day ' + r.day + ' conversion rate (VND per USD)') + '</text>' +
      '<text class="ax" x="4" y="12">' + esc(L() === 'vi' ? 'triệu VND' : 'VND m') + '</text></svg>';
    var tbl = '<table class="compact"><thead><tr><th>' + esc(T('rate')) + '</th><th class="r">A</th><th class="r">B</th></tr></thead><tbody>' + rows.map(function (x) {
      return '<tr><td class="num">' + esc(rate(x.rate)) + '</td><td class="r num">' + esc(vndM(x.aVnd)) + '</td><td class="r num">' + esc(vndM(x.bVnd)) + '</td></tr>'; }).join('') + '</tbody></table>';
    return '<section class="panel"><div class="panel-head"><h2>' + esc(T('dec.sens.title', { d: r.day })) + '</h2><div class="legend"><span><i class="sw la"></i>A</span><span><i class="sw lb"></i>B</span></div></div>' +
      '<div class="grid-2 sens-grid"><div>' + svg + '</div><div>' + tbl + '</div></div>' +
      '<p>' + esc(r.crossing ? T('dec.sens.cross', { v: vndM(r.crossing.vnd), r: rate(r.crossing.rate) }) : T('dec.sens.nocross')) + '</p>' +
      '<p class="muted small">' + esc(T('dec.sens.note', { d: r.day, s: r.held.spotDay })) + '</p></section>';
  }
  function workflowPanel(a, mc, st) {
    var s = slice(), rec = mc.rec || W.newCase(mc.id), role = state.role, vi = L() === 'vi', editable = W.editable(rec, s.data);
    var plan = rec.plan, html = '<section class="panel" id="focus-workflow"><div class="panel-head"><h2>' + esc(vi ? 'Trình và phê duyệt' : 'Prepare, submit and approve') + '</h2>' + tag(T('wf.st.' + st), 'st-' + st) + '</div>';
    if (st === 'NEEDS_REVIEW') html += '<div class="note warn">' + esc(T('wf.changed')) + '</div>';
    // plan choice + evidence (accountant)
    var req = plan ? W.requiredEvidence(plan) : [];
    html += '<div class="grid-2"><div><h3>' + esc(vi ? 'Phương án đề xuất' : 'Proposed plan') + '</h3>' +
      (role === 'ACCOUNTANT' && editable ? '<div class="seg-row">' + ['A', 'B'].map(function (p) {
        return '<button type="button" class="seg' + (plan === p ? ' active' : '') + '" data-action="wf-prepare" data-plan="' + p + '" aria-pressed="' + (plan === p) + '">' + esc(T('dec.' + p + '.ref')) + '</button>'; }).join('') + '</div>'
        : '<p>' + esc(plan ? T('dec.' + plan + '.ref') : '–') + '</p>') +
      '</div><div><h3>' + esc(T('dec.evidence')) + '</h3><ul class="checklist">' + W.EVIDENCE.map(function (e) {
        var needed = plan ? req.indexOf(e.key) >= 0 : true, on = !!rec.evidence[e.key];
        return '<li class="' + (needed ? '' : 'muted') + '"><label><input type="checkbox" data-ev="' + e.key + '"' + (on ? ' checked' : '') + (role !== 'ACCOUNTANT' || !editable || !needed ? ' disabled' : '') + '> ' + esc(T('ev.' + e.key)) + '</label></li>';
      }).join('') + '</ul></div></div>';
    // actions
    var btns = [];
    if (role === 'ACCOUNTANT') {
      if (editable) btns.push('<button type="button" class="btn primary" data-action="wf-submit"' + (plan && !W.missingEvidence(rec).length ? '' : ' disabled') + '>' + esc(T('wf.submit')) + '</button>');
      else if (st === 'SUBMITTED') btns.push('<span class="muted">' + esc(T('wf.waitcfo')) + '</span>');
      if (st === 'APPROVED' && plan === 'B' && !(s.data.swapConfirmations || []).length) btns.push('<button type="button" class="btn primary" data-action="wf-bank">' + esc(T('wf.bank')) + '</button>');
      if (st === 'APPROVED' && plan === 'A') btns.push('<span class="muted">' + esc(T('wf.spot.note', { d: day(mc.mismatch.day) })) + '</span>');
    } else {
      if (st === 'SUBMITTED') {
        btns.push('<button type="button" class="btn primary" data-action="wf-approve">' + esc(T('wf.approve', { p: T('dec.' + plan + '.ref') })) + '</button>');
        btns.push('<label class="field grow">' + esc(T('wf.reason')) + '<textarea id="wf-reason" data-draft="wf-reason" rows="2">' + esc(draft('wf-reason')) + '</textarea></label>');
        btns.push('<button type="button" class="btn" data-action="wf-return">' + esc(T('wf.return')) + '</button>');
      } else if (st === 'NOT_STARTED' || st === 'DRAFT' || st === 'RETURNED' || st === 'NEEDS_REVIEW') btns.push('<span class="muted">' + esc(T('wf.waitacc')) + '</span>');
    }
    html += '<div class="btn-row">' + btns.join('') + '</div>';
    html += historyList(rec);
    return html + '</section>';
  }
  function historyList(rec) {
    if (!rec || !rec.history.length) return '';
    var f = F();
    return '<details open><summary>' + esc(T('cs.timeline')) + '</summary><ol class="timeline small">' + rec.history.map(function (h) {
      return '<li><b>' + esc(h.stage) + '</b> · ' + esc((h.role || '') + ' ' + (h.actor || '')) + ' · ' + esc(whenTxt(h.at, h.day)) +
        (h.plan ? ' · Path ' + esc(h.plan) : '') + (h.version ? ' · v' + h.version : '') + (h.reason ? ' · "' + esc(h.reason) + '"' : '') + (h.approvalRef ? ' · ' + esc(h.approvalRef) : '') +
        (h.evidence ? ' · ' + esc(h.evidence) : '') + '</li>';
    }).join('') + '</ol></details>';
  }
  function externalEvidence(a) {
    var s = slice(), swaps = s.data.swapConfirmations || [], vi = L() === 'vi';
    if (!swaps.length) return bankPlatformCard(false);
    return '<section class="panel" id="focus-evidence"><div class="panel-head"><h2>' + esc(T('pt.recorded')) + '</h2></div>' + swaps.map(function (c) {
      var label = c.approval === 'VERIFIED' ? T('ap.VERIFIED') : (c.approval === 'CONFLICT' ? T('ap.CONFLICT') : T('ap.UNVERIFIED'));
      return '<div class="evidence ' + (c.approval === 'VERIFIED' ? 'ok' : 'warn') + '"><div><b>' + esc(vi ? 'Đã nhận xác nhận ngân hàng' : 'Bank confirmation received') + ' · ' + esc(label) + '</b></div>' +
        '<div class="small">' + esc(c.id + ' · ' + c.bank + ' · ' + (c.dealerRef || '') + ' · ' + (vi ? 'mua ' : 'buy ') + usd(c.usd) + ' ' + day(c.nearDay) + ' @ ' + rate(c.nearRate) + ', ' + (vi ? 'bán ' : 'sell ') + day(c.farDay) + ' @ ' + rate(c.farRate)) + '</div>' +
        '<div class="small muted">' + esc((vi ? 'Ký bởi ' : 'Signed by ') + c.authorisedSignatory + ' · ' + (c.confirmedAt || '') + ' · ' + (vi ? 'kênh ' : 'channel ') + (c.channel || '–') + ' · ' + (vi ? 'mã phê duyệt ' : 'approval ref ') + (c.clientRef || '–') + (c.approvalNote ? ' · ' + c.approvalNote : '')) + '</div>' +
        (c.postReview ? '<div class="small">' + esc(c.postReview.label + ' – ' + c.postReview.role + ' ' + c.postReview.by + ', ' + dd(c.postReview.day) + ': "' + c.postReview.note + '"') + '</div>' : '') +
        (c.approval !== 'VERIFIED' && !c.postReview && state.role === 'CFO' ? '<div class="btn-row"><label class="field grow">' + esc(T('wf.note')) + '<textarea id="review-' + esc(c.id) + '" data-draft="review-' + esc(c.id) + '" rows="2">' + esc(draft('review-' + c.id)) + '</textarea></label>' +
          '<button type="button" class="btn" data-action="wf-review" data-id="' + esc(c.id) + '">' + esc(T('pt.review')) + '</button></div>' : '') + '</div>';
    }).join('') + '</section>';
  }
  function stressDetails(a) {
    var o = a.options, f = F();
    if (!o.mismatchUsd) return '';
    var pa = o.paths[0], pb = o.paths[1];
    return '<details class="panel"><summary>' + esc(T('dec.stress')) + '</summary><table class="compact"><thead><tr><th></th><th class="r">A</th><th class="r">B</th></tr></thead><tbody>' +
      pa.scenarios.map(function (sc, i) {
        var sb = pb.scenarios[i] || {};
        return '<tr><td>1m ' + esc(sc.band) + ' −' + esc(f.pctN(sc.pct)) + '</td><td class="r num">' + esc(vndM(sc.downVnd)) + '</td><td class="r num">' + esc(vndM(sb.downVnd)) + '</td></tr>' +
          '<tr><td>1m ' + esc(sc.band) + ' +' + esc(f.pctN(sc.pct)) + '</td><td class="r num">' + esc(vndM(sc.upVnd)) + '</td><td class="r num">' + esc(vndM(sb.upVnd)) + '</td></tr>';
      }).join('') + '</tbody></table><p class="muted small">' + esc(o.assumptions) + '</p></details>';
  }

  // ---------------------------------------------------------------- 5 Bank connections + rate comparison
  var pendingConsent = null;
  function banksView(a) {
    var s = slice(), d = s.data, f = F(), dayNow = d.asOf.day, isAcc = state.role === 'ACCOUNTANT';
    var cov = a.coverage;
    var rows = D.BANKS.map(function (bank) {
      var c = (d.consents || {})[bank], st = OA.consentStatus(c, dayNow), fd = (d.feeds || {})[bank];
      var cb = cov ? cov.banks.filter(function (x) { return x.bank === bank; })[0] : null;
      var acts = !isAcc ? '' : (st === 'CONNECTED'
        ? '<button type="button" class="btn sm" data-action="refresh-feed" data-bank="' + bank + '">' + esc(T('bk.refresh')) + '</button> <button type="button" class="btn sm ghost" data-action="revoke-bank" data-bank="' + bank + '">' + esc(T('bk.revoke')) + '</button>'
        : '<button type="button" class="btn sm' + (cb && cb.status !== 'RECEIVED' && cb.status !== 'NOT_YET_DUE' ? ' primary' : '') + '" data-action="connect-bank" data-bank="' + bank + '">' + esc(T('bk.connect')) + '</button>');
      return '<tr><th scope="row">' + esc(bank) + '</th><td>' + tag(T('bk.st.' + st), st === 'CONNECTED' ? 'ok' : (st === 'NOT_CONNECTED' ? 'muted' : 'warn')) + '</td>' +
        '<td class="small">' + (c ? esc(c.scopes.map(function (x) { return T('scope.' + x); }).join(', ')) + '<div class="mono">' + esc(c.consentId) + '</div>' : '–') + '</td>' +
        '<td class="small">' + (fd ? esc(dd(fd.throughDay) + ' · ' + fd.transactions + (L() === 'vi' ? ' giao dịch' : ' transactions')) + (fd.scenario !== 'AS_SCHEDULED' ? ' ' + tag('TEST', 'warn') : '') : '–') + '</td>' +
        '<td class="small">' + (cb ? esc(T('cv.' + cb.status)) + '<div class="muted">' + esc(T('st.need', { d: day(cb.neededThroughDay) }) + (cb.observedThroughDay != null ? ' · ' + T('st.have', { d: day(cb.observedThroughDay) }) : '')) + '</div>' : '–') + '</td>' +
        '<td class="small">' + (c ? esc(dd(c.expiresDay)) : '–') + '</td><td>' + acts + '</td></tr>';
    }).join('');
    var html = pageHead(T('bk.title'), T('bk.sub'));
    if (pendingConsent) html += consentCard(pendingConsent);
    html += '<section class="panel" id="focus-DATA"><div class="table-wrap"><table><thead><tr><th>' + esc(T('bank')) + '</th><th>' + esc(T('status')) + '</th><th>' + esc(T('bk.scopes')) + '</th><th>' + esc(T('bk.lastSync')) + '</th><th>' + esc(T('bk.through')) + ' ' + help('partial', a) + '</th><th>' + esc(T('bk.expires')) + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      (cov && cov.missing.length && cov.due ? '<p class="warn-text">' + esc(T('bk.missing')) + ': ' + esc(cov.missing.join(', ')) + '</p>' : '') +
      (isAcc ? '<label class="field narrow">' + esc(T('bk.scenario')) + '<select id="sel-feed-scenario">' + OA.FEED_SCENARIOS.map(function (x) {
        return '<option value="' + x.id + '"' + (x.id === s.feedScenario ? ' selected' : '') + '>' + esc(x.id === 'AS_SCHEDULED' ? (L() === 'vi' ? 'Đúng lịch (cùng dữ liệu với sao kê)' : x.label) : (L() === 'vi' ? 'Kịch bản: khách không trả đợt ngày 75 (SIM-BANK-B)' : x.label)) + '</option>'; }).join('') + '</select></label>' : '') +
      '</section>';
    html += balancesCard(d) + receiptsCard(d) + compareCard() + bankPlatformCard(true);
    return html;
  }
  function consentCard(c) {
    return '<div class="modal-backdrop" aria-hidden="true"></div><section class="panel consent" role="dialog" aria-modal="true" aria-label="' + esc(T('consent.title', { b: c.bank })) + '">' +
      '<div class="panel-head"><h2>' + esc(T('consent.title', { b: c.bank })) + '</h2>' + tag(T('consent.ro'), 'ok') + '</div>' +
      '<p>' + esc(T('consent.text', { b: c.bank, e: c.entity })) + '</p><ul>' + OA.SCOPES.map(function (x) { return '<li>' + esc(T('scope.' + x.id)) + '</li>'; }).join('') + '</ul>' +
      '<p class="small">' + esc(T('bk.expires') + ': ' + dd(c.expiresDay) + ' · ' + c.consentId) + '</p><p class="muted small">' + esc(T('consent.note')) + '</p>' +
      '<div class="btn-row"><button type="button" class="btn primary" data-action="approve-consent">' + esc(T('consent.approve')) + '</button><button type="button" class="btn ghost" data-action="cancel-consent">' + esc(T('cancel')) + '</button></div></section>';
  }
  function balancesCard(d) {
    var b = OA.balances(d);
    return '<section class="panel"><div class="panel-head"><h2>' + esc(T('bal.title')) + '</h2></div>' + (b.rows.length ? '<table class="compact"><thead><tr><th>' + esc(T('bank')) + '</th><th>Account</th><th class="r">' + esc(T('amount')) + '</th><th>' + esc(T('asof')) + '</th></tr></thead><tbody>' +
      b.rows.map(function (r) { return '<tr><td>' + esc(r.bank) + '</td><td class="mono">' + esc(r.accountId) + '</td><td class="r num">' + esc(r.currency === 'USD' ? usd(r.balance) : vndM(r.balance)) + '</td><td>' + esc(r.balanceDay) + '</td></tr>'; }).join('') +
      '</tbody></table>' : '<p class="muted">' + esc(L() === 'vi' ? 'Chưa kết nối ngân hàng nào; số dư đầu kỳ lấy theo ERP (0 USD).' : 'No bank connected; opening balances come from the ERP (USD 0).') + '</p>') + '</section>';
  }
  function receiptsCard(d) {
    var rm = E.receiptMatches(d);
    return '<section class="panel"><div class="panel-head"><h2>' + esc(T('rcv.title')) + '</h2></div><table class="compact"><thead><tr><th>Line</th><th>' + esc(T('bank')) + '</th><th>' + esc(T('day')) + '</th><th class="r">' + esc(T('amount')) + '</th><th>' + esc(T('status')) + '</th></tr></thead><tbody>' +
      rm.map(function (r) { return '<tr><td class="mono">' + esc(r.scheduleId) + '</td><td>' + esc(r.bank || (L() === 'vi' ? 'chưa nêu' : 'not stated')) + '</td><td>' + esc(day(r.day)) + '</td><td class="r num">' + esc(usd(r.usd)) + '</td><td>' + esc(T('rcv.' + r.status)) + '</td></tr>'; }).join('') +
      '</tbody></table></section>';
  }
  function quotesInUse() {
    var qs = slice().quotes, snap = Q.PROVIDERS[0].snapshot(qs.snap);
    return { snap: snap, all: snap.quotes.concat(qs.manual || []) };
  }
  function compareCard() {
    var s = slice(), qs = s.quotes, f = F(), vi = L() === 'vi', cur = quotesInUse();
    var amt = E.parseNumber(qs.amount);
    var cmp = amt ? Q.compare({ purpose: qs.purpose, amountUsd: amt, product: 'SPOT', delivery: 'TRANSFER', valueDay: cur.snap.day + 2, priceType: 'LISTED', at: cur.snap.timestamp }, cur.all) : null;
    var html = '<section class="panel" id="focus-compare"><div class="panel-head"><h2>' + esc(T('cmp.title')) + ' ' + help('bankside', { exposure: { byObligation: [] }, kpis: {} }) + '</h2>' + tag(T('simulated'), 'warn') + '</div>' +
      '<p class="muted small">' + esc(T('cmp.sub')) + '</p><div class="form-grid">' +
      '<label class="field">' + esc(T('cmp.purpose')) + '<select id="cmp-purpose"><option value="SELL_USD"' + (qs.purpose === 'SELL_USD' ? ' selected' : '') + '>' + esc(T('cmp.sell')) + '</option><option value="BUY_USD"' + (qs.purpose === 'BUY_USD' ? ' selected' : '') + '>' + esc(T('cmp.buy')) + '</option></select></label>' +
      '<label class="field">' + esc(T('cmp.amount')) + '<input id="cmp-amount" data-qamount="1" inputmode="decimal" value="' + esc(qs.amount) + '"></label></div>' +
      '<p class="small">' + esc(cur.snap.id + ' · ' + cur.snap.timestamp.replace('T', ' ') + ' (' + cur.snap.quotes[0].timeZone + ') · ' + (vi ? 'Ngày giá trị ' : 'Value ') + dd(cur.snap.day + 2) + ' · ' + T('pt.LISTED')) + ' ' + help('quotetype', { exposure: { byObligation: [] }, kpis: {} }) + '</p>';
    if (cmp) {
      html += '<table><thead><tr><th>' + esc(T('bank')) + '</th><th>' + esc(T('source')) + '</th><th class="r">' + esc(T('rate')) + '</th><th class="r">' + esc(qs.purpose === 'SELL_USD' ? T('cmp.proceeds') : T('cmp.cost')) + '</th><th>' + esc(vi ? 'Hiệu lực đến' : 'Valid until') + ' ' + help('validity', { exposure: { byObligation: [] }, kpis: {} }) + '</th></tr></thead><tbody>' +
        cmp.rows.map(function (r) { return '<tr><td>' + esc(r.quote.bank) + '</td><td class="small">' + esc(r.quote.source + (r.quote.manual ? (vi ? ' · nhập tay, chưa xác minh' : ' · manual, unverified') : '')) + '</td><td class="r num">' + esc(rate(r.quote.rate)) + '</td><td class="r num">' + esc(F().vnd(r.vnd)) + '</td><td class="small">' + esc(String(r.quote.validUntil || '–').slice(11, 16)) + '</td></tr>'; }).join('') +
        '</tbody></table><p>' + esc(cmp.comparable ? T('cmp.diff', { usd: usd(cmp.amountUsd), v: F().vnd(cmp.differenceVnd) }) : T('cmp.nocmp')) + '</p>' +
        (cmp.excluded.length ? '<details><summary>' + esc(T('cmp.excluded')) + ' (' + cmp.excluded.length + ')</summary><ul class="small">' + cmp.excluded.map(function (x) {
          return '<li>' + esc(x.quote.bank + ' · ' + x.quote.product + ' · ' + x.quote.delivery + ' · ' + day(x.quote.valueDay) + ' · ' + T('pt.' + x.quote.priceType) + ' · ' + rate(x.quote.rate) + ': ' + x.reasons.map(function (w) { return T('why.' + w); }).join(', ')) + '</li>'; }).join('') + '</ul></details>' : '');
    }
    if (qs.prevSnap != null) {
      var prev = Q.PROVIDERS[0].snapshot(qs.prevSnap), ch = Q.diffSnapshots(prev, cur.snap).filter(function (x) { return x.bankSide === (qs.purpose === 'SELL_USD' ? 'BUY' : 'SELL'); });
      html += '<details open><summary>' + esc(T('cmp.changed', { t: prev.timestamp.slice(11, 16) })) + '</summary><ul class="small">' + ch.map(function (x) {
        return '<li>' + esc(x.bank + ' ' + x.product + ' ' + x.delivery + ': ' + rate(x.before) + ' → ' + rate(x.after) + ' (' + (x.change > 0 ? '+' : '') + F().num(x.change) + ')') + '</li>'; }).join('') + '</ul></details>';
    }
    html += '<div class="btn-row"><button type="button" class="btn" data-action="cmp-refresh"' + (qs.snap >= Q.PROVIDERS[0].snapshotCount - 1 ? ' disabled' : '') + '>' + esc(T('cmp.refresh')) + '</button>' +
      '<button type="button" class="btn ghost" data-action="cmp-csv">' + esc(T('cmp.loadcsv')) + '</button></div>';
    if (qs.csv) html += '<p class="small">' + qs.csv.map(function (r) { return esc('L' + r.line + ': ' + (r.ok ? r.quote.bank + ' ' + rate(r.quote.rate) + ' ✓' : r.errors.map(function (e) { return e.code; }).join(', '))); }).join('<br>') + '</p>';
    html += '<details><summary>' + esc(T('cmp.manual')) + '</summary><div class="form-grid">' +
      ['bank', 'timestamp', 'side', 'valueDay', 'priceType', 'rate', 'validUntil', 'source'].map(function (k) {
        return '<label class="field">' + esc(k) + '<input id="mq-' + k + '" data-draft="mq-' + k + '" value="' + esc(draft('mq-' + k, { bank: 'SIM-BANK-A', timestamp: cur.snap.timestamp, side: qs.purpose === 'SELL_USD' ? 'BUY' : 'SELL', valueDay: String(cur.snap.day + 2), priceType: 'LISTED', source: vi ? 'Nhập tay (mô phỏng)' : 'Manual entry (synthetic)' }[k] || '')) + '"></label>';
      }).join('') + '</div><div class="btn-row"><button type="button" class="btn" data-action="cmp-add">' + esc(T('cmp.add')) + '</button></div></details>' +
      '<p class="muted small">' + esc(T('cmp.spotnote')) + ' ' + esc(T('cmp.future')) + '</p></section>';
    return html;
  }

  // ---------------------------------------------------------------- bank platform hand-off (separate window) + confirmations
  var portalWin = null, portalNotice = null;
  function bankPlatformCard(onBanks) {
    var s = slice(), mc = mainCase(), ok = mc ? W.canRequestBank(mc.rec, s.data, state.role) : { ok: false };
    return '<section class="panel subtle"><div class="panel-head"><h3>' + esc(T('pt.card')) + '</h3>' + tag(T('simulated'), 'warn') + '</div><p class="small">' + esc(T('pt.card.text')) + '</p>' +
      (ok.ok && !(s.data.swapConfirmations || []).length ? '<div class="btn-row"><button type="button" class="btn" data-action="wf-bank">' + esc(T('wf.bank')) + '</button></div>' : '') + '</section>';
  }
  function portalNoticeHtml() {
    if (!portalNotice) return '';
    if (portalNotice.error) return '<div class="flash bad">' + esc(portalNotice.error) + '</div>';
    var dismiss = ' <button type="button" class="btn sm ghost" data-action="dismiss-notice">' + esc(T('pt.dismiss')) + '</button>';
    if (portalNotice.blocked) return '<div class="flash warn portal-note">' + esc(T('pt.blocked')) + ' <a href="' + esc(portalNotice.url) + '" target="_blank">' + esc(T('pt.link')) + '</a>' + dismiss + '</div>';
    return '<div class="flash ok portal-note">' + esc(T('pt.opened')) + dismiss + '</div>';
  }
  function openPortal(from) {
    var s = slice(), mc = mainCase();
    var perm = mc ? W.canRequestBank(mc.rec, s.data, state.role) : { ok: false, message: T('dec.none') };
    if (!perm.ok) { flash = { ok: false, text: perm.message }; audit('BANK_REQUEST_REFUSED', { from: from, reason: perm.error || 'NO_CASE' }); return; }
    var p = OA.handoffPayload(s.data, { choice: 'B', approvalRef: perm.approvalRef, version: perm.version, lang: L() });
    if (!p) { flash = { ok: false, text: T('dec.none') }; return; }
    var url = OA.buildHandoffUrl(p), w = null;
    try { w = window.open(url, 'simbank-platform'); } catch (e) { w = null; }
    portalWin = w || null;
    portalNotice = { url: url, blocked: !w };
    audit('BANK_REQUEST_SENT', { from: from, product: p.product, obligationId: p.obligationId, bank: p.bank, usd: p.usd, nearDay: p.nearDay, farDay: p.farDay,
      approvalRef: p.approvalRef, version: p.version, popupBlocked: !w });
  }
  // channel: 'postMessage' (bank platform window) or 'file' (confirmation downloaded there, imported on the Import screen).
  function handleConfirmation(raw, channel, fileName) {
    var s = slice(), parsed = OA.parseConfirmationPayload(raw);
    if (!parsed.ok) { flash = { ok: false, text: (L() === 'vi' ? 'Xác nhận bị từ chối: ' : 'Confirmation rejected: ') + parsed.error }; audit('CONFIRMATION_REJECTED', { channel: channel, file: fileName || null, reason: 'SHAPE', message: parsed.error }); return; }
    var c = parsed.confirmation, cls = W.classifyConfirmation(c, s.cases, s.data);
    var r = OA.applyConfirmation(s.data, c, { approval: cls.approval, approvalNote: cls.note, channel: channel });
    if (!r.ok) {
      var errs = r.validation && r.error === 'INVALID' ? r.validation.errors : [{ code: r.error, message: r.message }];
      flash = { ok: false, text: (L() === 'vi' ? 'Xác nhận ' : 'Confirmation ') + c.id + (L() === 'vi' ? ' bị từ chối: ' : ' rejected: ') + errs.map(function (e) { return e.code + ' – ' + e.message; }).join(' ') };
      audit('CONFIRMATION_REJECTED', { channel: channel, file: fileName || null, id: c.id, codes: errs.map(function (e) { return e.code; }) });
      return;
    }
    s.data = r.data;
    audit('BANK_CONFIRMATION_RECEIVED', { channel: channel, file: fileName || null, id: c.id, dealerRef: c.dealerRef, bank: c.bank, usd: c.usd, nearDay: c.nearDay, farDay: c.farDay,
      rates: [c.nearRate, c.farRate], signatory: c.authorisedSignatory, confirmedAt: c.confirmedAt || null, clientRef: c.clientRef || null, approval: cls.approval, approvalNote: cls.note });
    var rec = s.cases[cls.caseId];
    if (rec) rec.history.push({ stage: 'BANK_CONFIRMED', actor: c.authorisedSignatory, role: 'Bank (simulated)', at: c.confirmedAt || null, day: c.tradeDay, evidence: c.id + ' · ' + cls.approval });
    flash = { ok: cls.approval === 'VERIFIED', text: (L() === 'vi' ? 'Đã nhận xác nhận ngân hàng ' : 'Bank confirmation received ') + c.id + ' · ' + T('ap.' + cls.approval) + (r.relink ? ' · USD ' + r.relink.usd + ' Day ' + r.relink.fromDay + ' → ' + r.relink.toDay : '') };
    portalNotice = null;
  }
  function pullFeed(s, consent) {
    var resp = OA.mockApiResponse(s.data, consent, { path: E.resolvePath(s.data, approvedChoice()), scenario: s.feedScenario });
    var r = OA.applyFeed(s.data, consent, resp, { banks: D.BANKS });
    s.data = r.data; s.feedResponses[consent.bank] = resp;
    audit('OPEN_API_FEED_RECEIVED', { bank: consent.bank, consentId: consent.consentId, throughDay: resp.throughDay, scenario: resp.scenario,
      transactions: r.validation.entries.summary.total, postingsAdded: r.added, alreadyRecorded: r.skipped, rejected: r.rejected, quotes: r.quotesAdded });
    flash = { ok: true, text: consent.bank + ': ' + r.validation.entries.summary.total + (L() === 'vi' ? ' giao dịch, ' : ' transactions, ') + r.added.length + (L() === 'vi' ? ' bút toán mới. Đã tính lại.' : ' new postings. Recalculated.') };
  }

  // ---------------------------------------------------------------- 6 Settlement
  function settlementView(a) {
    var s = slice(), k = a.kpis, f = F(), vi = L() === 'vi', head = pageHead(T('st.title'), '');
    if (!a.path) return head + '<section class="lead neutral"><div class="lead-body"><p>' + esc(T('st.nopath', { usd: usd(a.options.mismatchUsd), d: day(a.options.day) })) + '</p></div></section>';
    var st = a.settlement;
    if (!st.ok) return head + '<div class="flash bad">' + esc(st.message) + '</div>';
    var cov = st.coverage, b = a.bridge;
    var items = st.postingChecks.filter(function (c) { return c.status !== 'MATCHED' && c.status !== 'NOT_DUE'; });
    var openEx = a.exceptions.filter(function (e) { return e.status !== 'RESOLVED' && ['POSTING_DIFFERENCE', 'FEE_REVIEW', 'DUPLICATE_POSTING', 'POSTING_MISSING', 'APPROVAL_UNVERIFIED', 'SWAP_POSTED_WITHOUT_CONFIRMATION'].indexOf(e.type) >= 0; });
    var sentence, tone;
    if (st.outcomeKind === 'PROJECTED') { sentence = T('st.projected', { v: vndM(st.expectedVnd), var: f.signedM(st.expectedVnd - a.exposure.budgetVnd) + (vi ? ' triệu' : 'm') }); tone = 'neutral'; }
    else if (st.outcomeKind === 'PARTIAL' && !cov.missing.length) { sentence = T('st.missing', { refs: missingRefs(a).join(', '), obs: vndM(st.observedVnd), out: vndM(st.outstandingExpectedVnd) }); tone = 'warn'; }
    else if (st.outcomeKind === 'PARTIAL') { sentence = T('st.partial', { r: cov.receivedCount, n: cov.expectedCount, obs: vndM(st.observedVnd), out: vndM(st.outstandingExpectedVnd) }); tone = 'warn'; }
    else if (!openEx.length) { sentence = T('st.actual.ok', { v: vndM(k.outcomeVnd), var: f.signedM(k.varianceVnd) + (vi ? ' triệu' : 'm') }); tone = 'ok'; }
    else { sentence = T('st.actual.items', { v: vndM(k.outcomeVnd), var: f.signedM(k.varianceVnd) + (vi ? ' triệu' : 'm'), n: openEx.length }); tone = 'warn'; }
    var html = head + '<section class="lead ' + tone + '"><div class="lead-body"><h2 class="lead-head">' + esc(sentence) + '</h2>' +
      '<p class="small">' + esc((a.path === 'NONE' ? (vi ? 'Thanh toán thông thường' : 'Standard settlement') : T('dec.' + a.path + '.ref'))) + (st.outcomeKind === 'PARTIAL' ? ' ' + help('partial', a) : '') + '</p></div>' +
      (st.outcomeKind === 'PARTIAL' && cov.missing.length && state.role === 'ACCOUNTANT' ? '<div class="lead-act"><button type="button" class="btn primary" data-action="goto" data-screen="banks" data-focus="DATA">' + esc(T('st.connect', { b: cov.missing.join(', ') })) + '</button></div>' : '') + '</section>';
    // coverage
    html += '<section class="panel"><div class="panel-head"><h2>' + esc(T('st.coverage')) + '</h2><span class="muted small">' + esc(T('coverage.chip', { r: cov.receivedCount, n: cov.expectedCount })) + '</span></div><ul class="cov">' +
      cov.banks.map(function (x) { return '<li class="' + (x.status === 'RECEIVED' ? 'ok' : (x.status === 'NOT_YET_DUE' ? '' : 'warn')) + '"><b>' + esc(x.bank) + '</b> · ' + esc(T('cv.' + x.status)) + ' · ' + esc(T('st.need', { d: day(x.neededThroughDay) })) +
        (x.observedThroughDay != null ? ' · ' + esc(T('st.have', { d: day(x.observedThroughDay) })) : '') + (x.source ? ' · ' + esc(x.source) : '') + (x.awaitingRefs.length ? '<div class="small muted">' + esc((vi ? 'Đang chờ: ' : 'Awaiting: ') + x.awaitingRefs.join(', ')) + '</div>' : '') + '</li>'; }).join('') + '</ul></section>';
    // waterfall
    html += '<section class="panel"><div class="panel-head"><h2>' + esc(T('st.bridge')) + ' ' + help('unexplained', a) + '</h2><span class="muted small">' + esc(vi ? 'Trục bị cắt: cột tổng không bắt đầu từ 0' : 'Truncated axis: total bars do not start at zero') + '</span></div>' +
      (b.complete ? '' : '<p class="note">' + esc(T('st.bridge.partial')) + '</p>') + waterfall(a.bridgeSteps.filter(function (x) { return b.complete || (x.key !== 'residual' && x.key !== 'bankRecorded'); })) +
      '<p class="small">' + esc((vi ? 'Đã giải thích ' : 'Explained ') + vndM(b.explainedVnd) + (b.complete ? ' · ' + T('br.residual') + ' ' + f.signedM(b.residualVnd) + (vi ? ' triệu' : 'm') : '')) + '</p></section>';
    // unmatched first, then all entries
    html += '<section class="panel" id="focus-items"><div class="panel-head"><h2>' + esc(T('st.unmatched')) + '</h2></div>' +
      (items.length || openEx.length ? postingTable(items) + openEx.map(function (e) { return findingCard(e); }).join('') : '<p class="muted">' + esc(T('att.none')) + '</p>') +
      (openEx.some(function (e) { return e.type === 'FEE_REVIEW'; }) ? '<p class="note">' + esc(T('st.fee')) + '</p>' : '') +
      '<details><summary>' + esc(T('st.allEntries')) + ' (' + st.postingChecks.length + ')</summary>' + postingTable(st.postingChecks) + '</details></section>';
    return html;
  }
  function postingTable(list) {
    if (!list.length) return '';
    var f = F();
    return '<div class="table-wrap"><table><thead><tr><th>' + esc(T('st.col.ref')) + '</th><th>' + esc(T('bank')) + '</th><th>' + esc(T('day')) + '</th><th class="r">USD</th><th class="r">' + esc(T('rate')) + '</th><th class="r">' + esc(T('st.col.expected')) + '</th><th class="r">' + esc(T('st.col.posted')) + '</th><th class="r">' + esc(T('st.col.diff')) + '</th><th>' + esc(T('status')) + '</th></tr></thead><tbody>' +
      list.map(function (c) {
        return '<tr class="' + (c.status === 'DIFFERENCE' || c.status === 'DUPLICATE' || c.status === 'MISSING' ? 'row-diff' : '') + '"><td class="mono">' + esc(c.ref) + '<div class="small muted">' + esc(c.description || c.legKind || '') + '</div></td><td>' + esc(c.bank) + '</td><td>' + esc(day(c.day)) + '</td>' +
          '<td class="r num">' + esc(c.usd ? f.num(c.usd) : '–') + '</td><td class="r num">' + esc(rate(c.rate)) + '</td><td class="r num">' + esc(vndM(c.expectedVnd)) + '</td>' +
          '<td class="r num">' + esc(c.postedVnd == null ? '–' : vndM(c.postedVnd)) + '</td><td class="r num">' + esc(c.diffVnd == null ? '–' : f.signedM(c.diffVnd)) + '</td><td>' + esc(T('pc.' + c.status)) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function waterfall(steps) {
    if (!steps.length) return '';
    var vals = [];
    steps.forEach(function (s) { vals.push(s.end); if (s.type === 'delta') vals.push(s.start); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), pad = (hi - lo) * 0.25 || Math.abs(hi) * 0.01 || 1;
    lo -= pad; hi += pad;
    function pos(v) { return (v - lo) / (hi - lo) * 100; }
    var f = F();
    return '<div class="wf">' + steps.map(function (s, i) {
      var bottom, height, cls;
      if (s.type === 'total') { bottom = 0; height = pos(s.end); cls = 'total'; }
      else { bottom = pos(Math.min(s.start, s.end)); height = Math.abs(pos(s.end) - pos(s.start)); cls = s.vnd > 0 ? 'up' : (s.vnd < 0 ? 'down' : 'zero'); }
      var val = s.type === 'total' ? f.num(s.vnd / 1e6, 1) : f.signedM(s.vnd);
      return '<div class="wf-row ' + s.type + '"><div class="wf-track"><div class="wf-bar ' + cls + '" style="bottom:' + bottom.toFixed(2) + '%;height:' + height.toFixed(2) + '%"><div class="wf-val">' + esc(val) + '</div></div>' +
        (i < steps.length - 1 ? '<div class="wf-link" style="bottom:' + pos(s.end).toFixed(2) + '%"></div>' : '') + '</div><div class="wf-label">' + esc(T('br.' + s.key)) + '</div></div>';
    }).join('') + '</div><p class="muted small">' + esc(L() === 'vi' ? 'Đơn vị: triệu VND' : 'VND millions') + '</p>';
  }
  function findingCard(e) {
    var s = slice(), fc = s.findings[e.id] || {}, f = F(), canSend = state.role === 'ACCOUNTANT' && e.status === 'OPEN' && !fc.sentAt;
    return '<div class="finding sev-' + esc(e.severity) + '" id="focus-' + esc(e.id) + '"><div class="f-head">' + sevTag(e.severity) + ' <b>' + esc(I18.exTitle(e.type, L())) + '</b> ' + stTag(e.status) +
      (fc.sentAt ? ' ' + tag(fc.ackAt ? T('cs.acked') : T('cs.sent'), fc.ackAt ? 'ok' : 'warn') : '') + '</div>' +
      '<p>' + esc(I18.findingText(e, L())) + '</p><div class="small muted">' + esc(e.type + ' · ' + day(e.day) + ' · ' + I18.ownerLabel(e.owner, L()) + ' · ' + e.sourceIds.join(', ')) + '</div>' +
      '<div class="small">' + esc(T('att.next')) + ': ' + esc(actionText(e)) + '</div>' +
      (canSend ? '<div class="btn-row"><button type="button" class="btn sm ghost" data-action="send-exception" data-id="' + esc(e.id) + '">' + esc(T('cs.send')) + '</button></div>' : '') +
      (state.role === 'CFO' && fc.sentAt && !fc.ackAt ? '<div class="btn-row"><button type="button" class="btn sm" data-action="ack-exception" data-id="' + esc(e.id) + '">' + esc(T('cs.ack')) + '</button></div>' : '') + '</div>';
  }

  // ---------------------------------------------------------------- 7 Cases
  function casesView(a) {
    var s = slice(), d = s.data, q = String(state.ui.caseSearch || '').toLowerCase().trim(), mc = mainCase(), f = F(), vi = L() === 'vi';
    var list = [];
    if (mc) {
      var fs = caseFindings(a, mc.id);
      list.push({ id: mc.id, title: I18.exTitle('MATURITY_MISMATCH', L()), findings: fs, rec: mc.rec || null, owner: 'Treasury accountant',
        amount: usd(mc.mismatch.usd), day: mc.mismatch.day, refs: [mc.mismatch.obligationId, mc.mismatch.forwardId].concat(fs.map(function (e) { return e.id; })), main: true });
    }
    a.exceptions.forEach(function (e) {
      if (e.caseId && (e.type === 'MATURITY_MISMATCH' || e.type === 'LIQUIDITY_SHORTFALL')) return;
      list.push({ id: e.id, title: I18.exTitle(e.type, L()), findings: [e], rec: null, owner: e.owner, amount: e.vnd != null ? vndM(e.vnd) : usd(e.usd), day: e.day, refs: e.sourceIds.concat([e.type]) });
    });
    var shown = list.filter(function (c) { return !q || (c.id + ' ' + c.refs.join(' ') + ' ' + c.amount + ' ' + day(c.day) + ' ' + c.title).toLowerCase().indexOf(q) >= 0; });
    var html = pageHead(T('cs.title'), T('cs.sub'), '<label class="field inline">' + esc(T('cs.search')) + ' <input id="case-search" value="' + esc(state.ui.caseSearch || '') + '" placeholder="INV-001, FEE-D75, 10,000…"></label>');
    if (!shown.length) return html + '<p class="muted">' + esc(T('cs.empty')) + '</p>';
    return html + shown.map(function (c) { return caseCard(c, a); }).join('');
  }
  function caseCard(c, a) {
    var s = slice(), d = s.data, f = F(), vi = L() === 'vi';
    var open = c.findings.some(function (e) { return e.status !== 'RESOLVED'; });
    var fc = s.findings[c.id] || { notes: [] };
    var notes = c.main ? (c.rec ? c.rec.notes : []) : (fc.notes || []);
    var closure = c.main ? (c.rec && c.rec.closure) : fc.closure;
    var lc = c.main ? W.lifecycle(c.rec, d, a) : null;
    var canClose = c.main ? (lc && lc.resolved && !closure) : (!closure);
    return '<section class="panel case" id="focus-' + esc(c.id) + '"><div class="panel-head"><h2>' + esc(c.title) + '</h2>' + tag(open ? T('cs.open') : T('cs.resolved'), open ? 'warn' : 'ok') + '</div>' +
      '<dl class="fig-row four"><div><dt>' + esc(T('records')) + '</dt><dd class="mono small">' + esc(c.refs.join(', ')) + '</dd></div><div><dt>' + esc(T('amount')) + '</dt><dd class="num">' + esc(c.amount) + '</dd></div>' +
      '<div><dt>' + esc(T('day')) + '</dt><dd>' + esc(dd(c.day)) + '</dd></div><div><dt>' + esc(T('owner')) + '</dt><dd>' + esc(I18.ownerLabel(c.owner, L())) + '</dd></div></dl>' +
      (c.main ? tracks(lc, c.rec, c.findings.filter(function (e) { return e.type === 'MATURITY_MISMATCH'; })[0], a) : '') +
      c.findings.map(function (e) { return findingCard(e); }).join('') +
      (c.main ? historyList(c.rec) : '') +
      '<div class="notes"><h3>' + esc(T('wf.note')) + '</h3>' + (notes.length ? '<ul class="small">' + notes.map(function (n) { return '<li>' + esc(whenTxt(n.at, n.day) + ' · ' + n.role + ' ' + n.actor + ': ' + n.text) + '</li>'; }).join('') + '</ul>' : '') +
      '<div class="btn-row"><label class="field grow"><textarea id="note-' + esc(c.id) + '" data-draft="note-' + esc(c.id) + '" rows="2" aria-label="' + esc(T('wf.note')) + '">' + esc(draft('note-' + c.id)) + '</textarea></label>' +
      '<button type="button" class="btn sm" data-action="case-note" data-id="' + esc(c.id) + '"' + (c.main ? ' data-main="1"' : '') + '>' + esc(T('wf.addNote')) + '</button></div></div>' +
      (closure ? '<p class="ok-text">' + esc(T('cs.closed', { d: dd(closure.day), a: closure.role + ' ' + closure.by, n: closure.note })) + '</p>'
        : '<div class="btn-row"><label class="field grow">' + esc(T('cs.closeNote')) + '<textarea id="close-' + esc(c.id) + '" data-draft="close-' + esc(c.id) + '" rows="1">' + esc(draft('close-' + c.id)) + '</textarea></label>' +
          '<button type="button" class="btn sm" data-action="case-close" data-id="' + esc(c.id) + '"' + (c.main ? ' data-main="1"' : '') + (canClose ? '' : ' disabled') + '>' + esc(T('cs.close')) + '</button>' +
          (canClose ? '' : '<span class="muted small">' + esc(T('cs.cannotClose')) + '</span>') + '</div>') + '</section>';
  }

  // ---------------------------------------------------------------- 8 Audit log
  var verifyResult = null;
  function auditView() {
    var log = slice().audit, f = F();
    var res = verifyResult ? '<div class="flash ' + (verifyResult.ok ? 'ok' : 'bad') + '">' + esc(verifyResult.ok ? T('au.ok', { l: verifyResult.label, n: verifyResult.checked }) : T('au.bad', { l: verifyResult.label, i: verifyResult.brokenAt, r: verifyResult.reason })) + '</div>' : '';
    return pageHead(T('au.title'), T('au.sub'), '<div class="btn-row"><button type="button" class="btn" data-action="verify-chain">' + esc(T('au.verify')) + '</button><button type="button" class="btn ghost" data-action="tamper-demo">' + esc(T('au.tamper')) + '</button></div>') + res +
      '<section class="panel"><ol class="timeline">' + log.slice().reverse().map(function (r) {
        var dayNo = r.details && r.details.asOfDay != null ? r.details.asOfDay : null;
        return '<li class="tl-item"><div class="tl-seq">#' + r.seq + '</div><div class="tl-body"><div class="tl-head"><b class="mono">' + esc(r.action) + '</b><span class="small">' +
          esc(dayNo != null ? dd(dayNo) + ' · ' + f.time(r.timestamp) + (L() === 'vi' ? ' giờ máy' : ' local') : String(r.timestamp).replace('T', ' ')) + '</span></div>' +
          '<div class="small">' + esc(r.role) + ' · <span class="mono">' + esc(r.actor) + '</span></div><details><summary class="small">' + esc(T('details')) + '</summary><code class="mono small">' + esc(JSON.stringify(r.details)) + '</code></details>' +
          '<div class="small muted mono" title="' + esc(r.hash) + '">' + esc(r.hash.slice(0, 12)) + '… ← ' + esc(r.prevHash.slice(0, 12)) + '…</div></div></li>';
      }).join('') + '</ol><p class="note">' + esc(T('au.limit')) + '</p></section>';
  }

  // ---------------------------------------------------------------- 2 Import
  var stage = null, importResult = null;
  var SOURCES = [
    { kind: 'erp', title: 'im.erp', desc: 'im.erp.d', format: 'CSV', accept: '.csv,text/csv', sample: 'erpCsv', sampleName: 'sample-erp-ar-ap.csv' },
    { kind: 'forward', title: 'im.fwd', desc: 'im.fwd.d', format: 'JSON', accept: '.json,application/json', sample: 'forwardsJson', sampleName: 'sample-forward-confirmations.json' },
    { kind: 'camt', title: 'im.camt', desc: 'im.camt.d', format: 'camt.053 XML', accept: '.xml,text/xml,application/xml', sample: 'camt053', sampleName: 'sample-camt053.xml' }
  ];
  function savedMappings() { if (!state.mappings) state.mappings = {}; return state.mappings; }
  function sourceOf(kind) { return SOURCES.filter(function (x) { return x.kind === kind; })[0]; }
  function handleImportText(kind, text, fileName) {
    importResult = null; flash = null;
    stage = { kind: kind, fileName: fileName, error: null, text: text };
    if (kind === 'erp') {
      var p = IM.parseCsv(text);
      if (!p.ok) { stage.error = p.error; return; }
      var sig = IM.headerSignature(p.headers), saved = savedMappings()[sig];
      var sg = IM.suggestMapping(p, 'erp', saved ? saved.fields : null);
      stage.parsed = p; stage.signature = sig; stage.suggestion = sg; stage.manual = {};
      stage.fields = sg.columns.map(function (c) { return c.field; });
      stage.approved = !!(saved && sg.columns.length && sg.columns[0].source === 'saved');
      stage.savedAt = saved ? saved.at : null; stage.savedDay = saved ? saved.day : null;
      if (stage.approved) runImportValidation();
    } else if (kind === 'forward') {
      var one = null;
      try { one = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { one = null; }
      if (one && typeof one === 'object' && !Array.isArray(one) && one.simulated === true) { stage = null; handleConfirmation(one, 'file', fileName); return; }
      var j = IM.parseForwardsJson(text);
      if (!j.ok) { stage.error = j.error; return; }
      stage.records = j.records; runImportValidation();
    } else {
      var c = IM.parseCamt053(text);
      if (!c.ok) { stage.error = c.error; return; }
      stage.camt = c; stage.records = c.records; runImportValidation();
    }
  }
  function runImportValidation() {
    var d = slice().data, ctx = IM.contextFor(d, stage.kind === 'camt' ? 'bankEntry' : stage.kind, { banks: D.BANKS });
    if (state.ui.numberFormat) ctx.numberFormat = state.ui.numberFormat;
    if (stage.kind === 'erp') {
      stage.validation = IM.validate('erp', IM.applyMapping(stage.parsed, stage.fields), ctx);
      if (stage.validation.summary.valid) stage.preview = IM.importErp(d, stage.validation, { source: stage.fileName });
    } else if (stage.kind === 'forward') stage.validation = IM.validate('forward', stage.records, ctx);
    else stage.validation = IM.validate('bankEntry', stage.records, IM.withStatements(ctx, stage.camt.statements));
  }
  function doImport() {
    var s = slice(), v = stage.validation, r, src = stage.fileName;
    var rejectedRows = v.rows.filter(function (x) { return x.status === 'INVALID'; }).map(function (x) { return { row: x.rowNo, codes: x.errors.map(function (e) { return e.code; }) }; });
    if (stage.kind === 'erp') {
      r = IM.importErp(s.data, v, { timestamp: nowStamp(), source: src, recordedBy: ROLE_EN[state.role] });
      s.data = r.data;
      audit('IMPORT_ERP_CSV', { file: src, mappingSignature: stage.signature, rows: v.summary.total, imported: v.summary.valid, rejected: v.summary.invalid, rejectedRows: rejectedRows,
        added: r.added, updated: r.updated, unchanged: r.unchanged, numberFormat: state.ui.numberFormat || null,
        scheduleChanges: r.changes.map(function (c) { return { id: c.id, before: c.before, after: c.after }; }) });
      importResult = 'ERP: ' + v.summary.valid + ' ' + T('im.accepted') + ', ' + v.summary.invalid + ' ' + T('im.rejected') + '. ' + (r.updated.length ? 'Updated ' + r.updated.join(', ') + '. ' : '') +
        (r.unchanged.length ? 'Unchanged ' + r.unchanged.join(', ') + '. ' : '') + (r.changes.length ? 'Schedule change ' + r.changes.map(function (c) { return c.id; }).join(', ') + '. ' : '');
    } else if (stage.kind === 'forward') {
      r = IM.importForwards(s.data, v); s.data = r.data;
      audit('IMPORT_FORWARD_CONFIRMATIONS', { file: src, added: r.added, alreadyRecorded: r.skipped, rejected: r.rejected, rejectedRows: rejectedRows });
      importResult = (r.added.length ? 'Added ' + r.added.join(', ') : T('im.validationOnly')) + ' ';
    } else {
      r = IM.importBankStatement(s.data, stage.camt, v); s.data = r.data;
      audit('IMPORT_BANK_STATEMENT', { file: src, messageId: stage.camt.messageId, entries: v.summary.total, postingsAdded: r.added, alreadyRecorded: r.skipped, rejected: r.rejected, rejectedRows: rejectedRows, asOfDay: r.data.asOf.day });
      importResult = (L() === 'vi' ? 'Sao kê: ' : 'Statement: ') + r.added.length + (L() === 'vi' ? ' bút toán mới, ' : ' postings added, ') + r.skipped + ' ' + T('im.already') + '. ';
    }
    importResult += T('im.done');
    stage = null;
  }
  function importView() {
    var html = pageHead(T('im.title'), T('im.sub'));
    if (importResult) html += '<div class="flash ok">' + esc(importResult) + '</div>';
    html += '<div class="grid-3">' + SOURCES.map(function (src) {
      return '<section class="panel source' + (stage && stage.kind === src.kind ? ' active' : '') + '"><div class="panel-head"><h2>' + esc(T(src.title)) + '</h2>' + tag(src.format, 'code') + '</div><p class="small muted">' + esc(T(src.desc)) + '</p>' +
        '<div class="btn-row"><button type="button" class="btn sm" data-action="load-sample" data-kind="' + src.kind + '">' + esc(T('im.sample')) + '</button>' +
        '<label class="btn sm ghost filebtn">' + esc(T('im.choose')) + '<input type="file" data-file-kind="' + src.kind + '" accept="' + src.accept + '"></label></div></section>';
    }).join('') + '</div>';
    if (stage) html += stageView();
    return html;
  }
  function stageView() {
    var src = sourceOf(stage.kind);
    var head = '<section class="panel"><div class="panel-head"><h2>' + esc(T(src.title)) + ': ' + esc(stage.fileName) + '</h2><button type="button" class="btn sm ghost" data-action="cancel-import">' + esc(T('cancel')) + '</button></div>';
    if (stage.error) return head + '<div class="flash bad">' + esc(stage.error) + '</div></section>';
    var html = head;
    if (stage.kind === 'erp') html += mappingView();
    if (stage.validation) html += validationView();
    return html + '</section>';
  }
  function mappingView() {
    var sg = stage.suggestion, fields = IM.SCHEMAS.erp.fields, f = F();
    var missing = IM.missingRequired('erp', stage.fields);
    var order = sg.columns.map(function (c, i) { return i; });
    order.sort(function (x, y) { return (sg.columns[x].confidence || 0) - (sg.columns[y].confidence || 0); }); // uncertain first
    var showAll = state.ui.importAll, shown = showAll ? order : order.filter(function (i) { return !stage.fields[i] || (sg.columns[i].confidence || 0) < 0.85 || stage.manual[i]; });
    var rows = shown.map(function (i) {
      var c = sg.columns[i], fl = stage.fields[i];
      var options = '<option value="">— ignore —</option>' + fields.map(function (sf) { return '<option value="' + sf.field + '"' + (sf.field === fl ? ' selected' : '') + '>' + esc(sf.label) + (sf.required ? ' *' : '') + '</option>'; }).join('');
      return '<tr><td><b>' + esc(c.header) + '</b></td><td class="small">' + c.samples.map(esc).join('<br>') + '</td><td><select data-map-col="' + i + '">' + options + '</select></td><td class="num">' +
        (stage.manual[i] ? 'manual' : (c.source === 'saved' ? 'saved' : f.pct(c.confidence || 0))) + '</td></tr>';
    }).join('');
    return '<h3>' + esc(T('im.mapping')) + ' ' + (stage.approved ? tag('APPROVED', 'ok') : tag('NEEDS APPROVAL', 'warn')) + '</h3>' +
      '<p class="small muted">' + esc(T('im.uncertain')) + ' · ' + shown.length + '/' + sg.columns.length + ' <button type="button" class="linkbtn" data-action="ui-set" data-key="importAll" data-val="' + (showAll ? '' : '1') + '">' + esc(T('im.expandAll')) + '</button></p>' +
      (rows ? '<div class="table-wrap"><table><thead><tr><th>Header</th><th>Sample</th><th>Field</th><th>Confidence</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '') +
      (missing.length ? '<div class="note warn">Required: ' + esc(missing.join(', ')) + '</div>' : '') +
      (stage.approved ? '' : '<div class="btn-row"><button type="button" class="btn primary" data-action="approve-mapping"' + (missing.length ? ' disabled' : '') + '>' + esc(T('im.approveMap')) + '</button></div>');
  }
  function validationView() {
    var v = stage.validation, sm = v.summary, f = F();
    var ambiguous = v.rows.some(function (r) { return r.errors.concat(r.warnings).some(function (e) { return e.code === 'AMBIGUOUS_NUMBER_FORMAT' || e.code === 'NUMBER_FORMAT_CONFIRMED'; }); });
    var tot = Object.keys(sm.totals).map(function (k) { return k.toUpperCase() + ' ' + f.num(sm.totals[k]); }).join(' · ');
    var rows = v.rows.slice().sort(function (a, b) { return (a.status === 'INVALID' ? 0 : 1) - (b.status === 'INVALID' ? 0 : 1); }).map(function (r) {
      var msgs = r.errors.concat(r.warnings).map(function (e) { return '<div class="' + (r.errors.indexOf(e) >= 0 ? 'err' : 'warn-msg') + '"><b class="mono">' + esc(e.code) + '</b> ' + esc(T('ierr.' + e.code) !== 'ierr.' + e.code ? T('ierr.' + e.code) : e.message) + '</div>'; });
      return '<tr class="' + (r.status === 'INVALID' ? 'row-diff' : '') + '"><td>' + r.rowNo + '</td><td class="small">' + esc(rowSummary(r)) + '</td><td>' + tag(r.status === 'SKIP' ? T('im.already') : (r.status === 'VALID' ? T('im.accepted') : T('im.rejected')), r.status === 'VALID' ? 'ok' : (r.status === 'SKIP' ? 'muted' : 'risk')) + '</td><td class="small">' + msgs.join('') + '</td></tr>';
    }).join('');
    var html = '<h3>' + esc(L() === 'vi' ? 'Kiểm tra' : 'Validation') + '</h3>' +
      '<p><b>' + sm.valid + '</b> ' + esc(T('im.accepted')) + ' · <b>' + sm.invalid + '</b> ' + esc(T('im.rejected')) + ' · <b>' + sm.skipped + '</b> ' + esc(T('im.already')) + (tot ? ' · ' + esc(T('im.totals')) + ' ' + esc(tot) : '') + '</p>' +
      (ambiguous || state.ui.numberFormat ? '<label class="field narrow">' + esc(T('im.numfmt')) + '<select id="im-numfmt"><option value="">' + esc(T('im.numfmt.auto')) + '</option><option value="DOT_THOUSANDS"' + (state.ui.numberFormat === 'DOT_THOUSANDS' ? ' selected' : '') + '>' + esc(T('im.numfmt.th')) + '</option><option value="DOT_DECIMAL"' + (state.ui.numberFormat === 'DOT_DECIMAL' ? ' selected' : '') + '>' + esc(T('im.numfmt.dec')) + '</option></select></label>' : '') +
      (v.fileErrors.length ? '<div class="flash bad">' + v.fileErrors.map(function (e) { return esc(e.code + ': ' + e.message); }).join('<br>') + '</div>' : '') +
      '<div class="table-wrap"><table><thead><tr><th>#</th><th>Record</th><th>' + esc(T('status')) + '</th><th>Checks</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    if (stage.kind === 'erp' && stage.preview) html += previewView(stage.preview);
    if (stage.kind === 'forward' && !sm.valid) html += '<p class="note">' + esc(T('im.validationOnly')) + '</p>';
    if (stage.kind === 'camt' && !E.resolvePath(slice().data, approvedChoice())) html += '<p class="note warn">' + esc(T('im.needPath')) + '</p>';
    html += '<div class="btn-row"><button type="button" class="btn primary" data-action="do-import"' + (sm.valid ? '' : ' disabled') + '>' + esc(T('im.do', { n: sm.valid })) + '</button></div>' +
      (sm.invalid ? '<p class="muted small">' + esc(T('im.rejectedNote')) + '</p>' : '');
    return html;
  }
  function previewView(p) {
    var d = slice().data;
    function sched(o) { return o ? o.schedule.map(function (x) { return day(x.day) + ' ' + usd(x.usd); }).join(' + ') : '–'; }
    var ids = p.added.concat(p.updated).concat(p.unchanged);
    return '<h3>' + esc(T('im.preview')) + '</h3><table class="compact"><thead><tr><th></th><th>' + esc(T('im.before')) + '</th><th>' + esc(T('im.after')) + '</th></tr></thead><tbody>' + ids.map(function (id) {
      var before = d.obligations.filter(function (o) { return o.id === id; })[0], after = p.data.obligations.filter(function (o) { return o.id === id; })[0];
      return '<tr><th scope="row">' + esc(id) + '</th><td>' + esc(sched(before)) + '</td><td>' + esc(sched(after)) + '</td></tr>';
    }).join('') + '</tbody></table>';
  }
  function rowSummary(r) {
    var x = r.value, raw = r.raw;
    if (stage.kind === 'erp') return (raw.id || '–') + ' · ' + (raw.direction || '') + ' · ' + (raw.counterparty || '') + ' · ' + (x.dueDate != null ? day(x.dueDate) : (raw.dueDate || '–')) + ' · ' + (raw.currency || '') + ' ' + (raw.amount || '');
    if (stage.kind === 'forward') return raw.id + ' · ' + raw.bank + ' · ' + raw.side + ' USD ' + raw.usd + ' @ ' + raw.rate + ' · ' + raw.tradeDate + ' → ' + raw.valueDate;
    return raw.entryRef + ' · ' + raw.bank + ' ' + raw.account + ' · ' + raw.creditDebit + ' ' + raw.currency + ' ' + raw.amount + ' · ' + raw.valueDate + ' · ' + raw.reference;
  }

  // ---------------------------------------------------------------- chat drawer "Ask FXShield" (answers come from FXChat)
  var chat = { open: false, log: [] };
  function chatState() {
    var s = slice();
    return { data: s.data, choice: approvedChoice(), bands: D.stressBands, audit: s.audit, calcOpts: { obligationId: s.invoice, stressPct: (D.stressBands[s.calc.horizon] || {})[s.calc.level], lossLimitVnd: E.parseVndM(s.calc.lossLimitM) },
      savedMappings: Object.keys(state.mappings || {}).length, lang: L(), screen: state.screen,
      caseStatus: mainCase() ? W.effectiveStatus(mainCase().rec, s.data) : null };
  }
  function lastContext() { var m = chat.log[chat.log.length - 1]; return m ? m.r.context : null; }
  function chatAsk(q, force) {
    q = String(q || '').trim();
    if (!q) return;
    var ctx = force ? force.ctx : lastContext();
    var r = CH.answer(q, chatState(), ctx, force ? { forceIntent: force.intent, lang: L() } : { lang: L() });
    if (r.intent === 'guardrail') audit('CHAT_GUARDRAIL', { question: q, category: r.guardrail });
    chat.log.push({ q: q, r: r, ctx: ctx, how: false, more: false });
  }
  function chatMessageInner(m, i) {
    var r = m.r, sc = r.linkScreen, btns = [];
    if (r.intent === 'clarify') btns = r.choices.map(function (c) { return '<button type="button" class="chip" data-action="chat-pick" data-i="' + i + '" data-intent="' + esc(c.intent) + '">' + esc(c.label) + '</button>'; });
    if (r.detail) btns.push('<button type="button" class="btn sm ghost" data-action="chat-more" data-i="' + i + '">' + esc(m.more ? T('chat.less') : T('chat.more')) + '</button>');
    if (sc && SCREENS.indexOf(sc) >= 0) btns.push(canSee(sc) ? '<button type="button" class="btn sm ghost" data-action="chat-go" data-screen="' + sc + '">' + esc(T('chat.goto', { s: T('nav.' + sc) })) + '</button>' : '<span class="muted small">' + esc(T('nav.' + sc)) + '</span>');
    btns.push('<button type="button" class="btn sm ghost" data-action="chat-how" data-i="' + i + '">' + esc(T('chat.how')) + '</button>');
    var how = m.how ? '<div class="chat-how small">Intent: ' + esc(r.intent) + ' · score ' + esc(r.score) + ' · ' + esc(r.qtype) + (r.followUp ? ' · follow-up' : '') + (r.guardrail ? ' · guardrail ' + esc(r.guardrail) : '') +
      (r.corrections.length ? ' · typo fixes: ' + esc(r.corrections.map(function (c) { return c.from + ' → ' + c.to; }).join(', ')) : '') + ' · ' + esc(r.ranked.map(function (x) { return x.intent + ' ' + x.score; }).join(', ')) + '</div>' : '';
    return '<div class="chat-q">' + esc(m.q) + '</div><div class="chat-a' + (r.intent === 'guardrail' ? ' guard' : '') + '">' + esc(r.text) +
      (r.sources && r.sources.length ? '<div class="chat-src">' + r.sources.map(function (x) { return '<span class="src-chip">' + esc(x) + '</span>'; }).join('') + '</div>' : '') +
      (m.more && r.detail ? '<div class="chat-detail small">' + esc(r.detail).replace(/\n/g, '<br>') + '</div>' : '') + '<div class="btn-row">' + btns.join('') + '</div>' + how + '</div>';
  }
  function renderChat(scrollToEnd) {
    var box = document.getElementById('chat');
    if (!box) return;
    if (!chat.open) { box.innerHTML = '<button type="button" class="chat-fab" data-action="chat-toggle" aria-label="' + esc(T('chat.open')) + '">' + esc(T('chat.open')) + '</button>'; return; }
    var input = document.getElementById('chat-input'), typed = input ? input.value : '';
    var log0 = document.getElementById('chat-log'), keep = log0 ? log0.scrollTop : 0;
    var chips = CH.chipsFor ? CH.chipsFor(state.screen, L()) : CH.CHIPS;
    box.innerHTML = '<div class="chat-drawer" role="dialog" aria-label="' + esc(T('chat.open')) + '"><div class="chat-head"><b>' + esc(T('chat.open')) + '</b><button type="button" class="btn sm ghost" data-action="chat-toggle">' + esc(T('close')) + '</button></div>' +
      '<div class="chat-note small">' + esc(T('chat.note')) + '</div><div class="chat-chips">' + chips.map(function (q) { return '<button type="button" class="chip" data-action="chat-chip" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div>' +
      '<div class="chat-log" id="chat-log">' + (chat.log.length ? chat.log.map(function (m, i) { return '<div class="chat-msg" id="chat-msg-' + i + '">' + chatMessageInner(m, i) + '</div>'; }).join('') : '<p class="muted small">' + esc(T('chat.empty')) + '</p>') + '</div>' +
      '<div class="chat-input-row"><input type="text" id="chat-input" aria-label="' + esc(T('chat.placeholder')) + '" placeholder="' + esc(T('chat.placeholder')) + '" autocomplete="off"><button type="button" class="btn sm primary" data-action="chat-send">' + esc(T('chat.send')) + '</button></div></div>';
    input = document.getElementById('chat-input'); if (input) input.value = typed;
    var log = document.getElementById('chat-log'); if (log) log.scrollTop = scrollToEnd ? log.scrollHeight : keep;
  }
  function updateChatMessage(i) {
    var m = chat.log[i], node = document.getElementById('chat-msg-' + i), log = document.getElementById('chat-log');
    if (!m || !node) return;
    var keep = log ? log.scrollTop : 0;
    node.innerHTML = chatMessageInner(m, i);
    if (log) log.scrollTop = keep;
  }

  // ---------------------------------------------------------------- events
  function val(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function act(action, el) {
    var s = slice(), chatRedraw = 0, mc, r, ctx;
    function attr(k) { return el.getAttribute(k); }
    if (action !== 'help') helpOpen = null;
    switch (action) {
      case 'nav': state.screen = attr('data-screen'); verifyResult = null; flash = null; break;
      case 'goto':
        var gs = attr('data-screen'); if (!canSee(gs)) gs = 'cases';
        state.screen = gs; state.focus = attr('data-focus'); flash = null; break;
      case 'lang': state.lang = attr('data-lang') === 'vi' ? 'vi' : 'en'; chatRedraw = 1; break;
      case 'role-seg': setRole(attr('data-role')); return;
      case 'help': var hk = attr('data-help'); helpOpen = helpOpen === hk ? null : hk; state.helpReturn = hk; break;
      case 'ui-set': state.ui[attr('data-key')] = attr('data-val'); break;
      case 'reset':
        if (!window.confirm(T('reset.confirm'))) return;
        state = freshState(state.datasetId, state.role, state.screen, state.lang);
        verifyResult = null; stage = null; importResult = null; pendingConsent = null; portalWin = null; portalNotice = null; flash = null; chat.log = []; chatRedraw = 1; break;
      // ---- workflow (handlers re-check role and status through FXWorkflow)
      case 'wf-prepare':
        mc = mainCase(); if (!mc) return;
        r = W.prepare(mc.rec, s.data, attr('data-plan'), ctxFor(mc.id));
        if (!r.ok) { flash = { ok: false, text: r.message }; break; }
        s.cases[mc.id] = r.case; audit('PLAN_PREPARED', { caseId: mc.id, plan: r.case.plan }); break;
      case 'wf-submit':
        mc = mainCase(); if (!mc) return;
        r = W.submit(mc.rec, s.data, ctxFor(mc.id));
        if (!r.ok) { flash = { ok: false, text: r.message }; audit('ACTION_REFUSED', { action: 'SUBMIT', caseId: mc.id, reason: r.error }); break; }
        s.cases[mc.id] = r.case; audit('PLAN_SUBMITTED', { caseId: mc.id, plan: r.case.plan, version: r.case.version, termsHash: r.case.termsHash, terms: r.case.terms, evidence: r.case.evidence });
        flash = { ok: true, text: T('wf.st.SUBMITTED') }; break;
      case 'wf-approve':
        mc = mainCase(); if (!mc) return;
        r = W.approve(mc.rec, s.data, ctxFor(mc.id));
        if (!r.ok) { flash = { ok: false, text: r.message }; audit('ACTION_REFUSED', { action: 'APPROVE', caseId: mc.id, reason: r.error }); break; }
        s.cases[mc.id] = r.case; audit('PLAN_APPROVED', { caseId: mc.id, plan: r.case.plan, version: r.case.version, termsHash: r.case.termsHash, approvalRef: r.case.approvalRef });
        flash = { ok: true, text: T('wf.st.APPROVED') + ' · ' + r.case.approvalRef }; break;
      case 'wf-return':
        mc = mainCase(); if (!mc) return;
        r = W.returnPlan(mc.rec, s.data, val('wf-reason'), ctxFor(mc.id));
        if (!r.ok) { flash = { ok: false, text: r.message }; audit('ACTION_REFUSED', { action: 'RETURN', caseId: mc.id, reason: r.error }); break; }
        s.cases[mc.id] = r.case; delete state.drafts['wf-reason']; audit('PLAN_RETURNED', { caseId: mc.id, plan: r.case.plan, version: r.case.version, reason: r.case.history[r.case.history.length - 1].reason }); break;
      case 'wf-bank': openPortal(state.screen); break;
      case 'wf-review':
        var cid = attr('data-id'), conf = (s.data.swapConfirmations || []).filter(function (x) { return x.id === cid; })[0];
        if (!conf) return;
        r = W.postReview(conf, ctxFor(null), val('review-' + cid));
        if (!r.ok) { flash = { ok: false, text: r.message }; break; }
        conf.postReview = r.review; delete state.drafts['review-' + cid];
        audit('CFO_REVIEW_AFTER_EXECUTION', { id: cid, note: r.review.note, approval: conf.approval }); break;
      case 'case-note':
        var nid = attr('data-id'), text = val('note-' + nid);
        if (attr('data-main')) { mc = mainCase(); r = W.addNote(mc && mc.rec, text, ctxFor(nid)); if (!r.ok) { flash = { ok: false, text: r.message }; break; } s.cases[nid] = r.case; }
        else { if (!String(text).trim()) { flash = { ok: false, text: 'The note is empty.' }; break; } var fc = s.findings[nid] || (s.findings[nid] = { notes: [] }); fc.notes = fc.notes || []; fc.notes.push({ text: String(text).trim(), actor: ACTOR[state.role], role: ROLE_EN[state.role], at: nowStamp(), day: s.data.asOf.day }); }
        delete state.drafts['note-' + nid]; audit('CASE_NOTE_ADDED', { caseId: nid, text: String(text).trim() }); break;
      case 'case-close':
        var xid = attr('data-id'), note = val('close-' + xid);
        if (attr('data-main')) {
          mc = mainCase(); r = W.closeCase(mc && mc.rec, s.data, view(), note, ctxFor(xid));
          if (!r.ok) { flash = { ok: false, text: r.message }; audit('ACTION_REFUSED', { action: 'CLOSE', caseId: xid, reason: r.error }); break; }
          s.cases[xid] = r.case;
        } else {
          if (String(note).trim().length < 3) { flash = { ok: false, text: L() === 'vi' ? 'Cần ghi lý do đóng hồ sơ.' : 'Record why the case is closed.' }; break; }
          var fx = s.findings[xid] || (s.findings[xid] = { notes: [] });
          fx.closure = { by: ACTOR[state.role], role: ROLE_EN[state.role], at: nowStamp(), day: s.data.asOf.day, note: String(note).trim() };
        }
        delete state.drafts['close-' + xid]; audit('CASE_CLOSED', { caseId: xid, note: String(note).trim() }); break;
      // ---- import
      case 'load-sample':
        var srcK = sourceOf(attr('data-kind'));
        if (state.role !== 'ACCOUNTANT') return;
        if (srcK.kind === 'camt') {
          var key = D.statementSampleKey(s.data, E.resolvePath(s.data, approvedChoice()));
          if (!key) { stage = { kind: 'camt', fileName: srcK.sampleName, error: T('im.needPath') }; break; }
          handleImportText('camt', D.statementXml(s.data, key), 'sample-camt053-' + key.toLowerCase() + '.xml');
        } else handleImportText(srcK.kind, D.samples[srcK.sample], srcK.sampleName);
        break;
      case 'approve-mapping':
        if (!stage || stage.kind !== 'erp' || state.role !== 'ACCOUNTANT' || IM.missingRequired('erp', stage.fields).length) return;
        savedMappings()[stage.signature] = { fields: IM.mappingToSaved(stage.parsed.headers, stage.fields), at: nowStamp(), day: s.data.asOf.day };
        audit('MAPPING_APPROVED', { file: stage.fileName, signature: stage.signature, mapping: stage.suggestion.columns.map(function (c, i) { return { header: c.header, field: stage.fields[i], confidence: stage.manual[i] ? 'manual' : c.confidence }; }) });
        stage.approved = true; stage.savedAt = null; runImportValidation(); break;
      case 'do-import':
        if (state.role !== 'ACCOUNTANT' || !stage || !stage.validation || !stage.validation.summary.valid) return;
        if (stage.kind === 'erp' && !stage.approved) return;
        doImport(); break;
      case 'cancel-import': stage = null; break;
      // ---- banks
      case 'connect-bank':
        if (state.role !== 'ACCOUNTANT') return;
        var cr = OA.createConsentRequest(s.data, attr('data-bank')); if (cr.error) return;
        pendingConsent = cr; break;
      case 'cancel-consent': if (pendingConsent) audit('CONSENT_CANCELLED', { bank: pendingConsent.bank, consentId: pendingConsent.consentId }); pendingConsent = null; break;
      case 'approve-consent':
        if (!pendingConsent || state.role !== 'ACCOUNTANT') return;
        var granted = OA.approveConsent(pendingConsent, nowStamp()); pendingConsent = null;
        audit('CONSENT_GRANTED', { bank: granted.bank, consentId: granted.consentId, scopes: granted.scopes, readOnly: true, paymentInitiation: false, expiresDay: granted.expiresDay });
        pullFeed(s, granted); break;
      case 'refresh-feed':
        var rc = (s.data.consents || {})[attr('data-bank')];
        if (state.role !== 'ACCOUNTANT' || OA.consentStatus(rc, s.data.asOf.day) !== 'CONNECTED') return;
        pullFeed(s, rc); break;
      case 'revoke-bank':
        var rb = attr('data-bank'), old = (s.data.consents || {})[rb];
        if (!old || state.role !== 'ACCOUNTANT') return;
        var rv = OA.revokeBank(s.data, rb, nowStamp()); s.data = rv.data; delete s.feedResponses[rb];
        audit('CONSENT_REVOKED', { bank: rb, consentId: old.consentId, removedPostings: rv.removedPostings, removedRates: rv.removedRates, removedBalances: rv.removedAccounts });
        flash = { ok: true, text: rb + ': ' + T('bk.st.REVOKED') }; break;
      case 'dismiss-notice': portalNotice = null; break;
      case 'cmp-refresh': s.quotes.prevSnap = s.quotes.snap; s.quotes.snap = Math.min(Q.PROVIDERS[0].snapshotCount - 1, s.quotes.snap + 1); audit('RATE_SNAPSHOT_LOADED', { snapshot: s.quotes.snap, simulated: true }); break;
      case 'cmp-csv':
        var pc = Q.parseQuotesCsv(Q.SAMPLE_CSV);
        s.quotes.csv = pc.rows.map(function (x) { return { line: x.line, ok: x.ok, quote: x.quote, errors: x.errors }; });
        s.quotes.manual = (s.quotes.manual || []).concat(pc.rows.filter(function (x) { return x.ok; }).map(function (x) { return x.quote; })); break;
      case 'cmp-add':
        var mq = {}; ['bank', 'timestamp', 'side', 'valueDay', 'priceType', 'rate', 'validUntil', 'source'].forEach(function (k) { mq[k] = val('mq-' + k); });
        var vq = Q.validateQuote(mq);
        if (!vq.ok) { flash = { ok: false, text: vq.errors.map(function (e) { return e.field + ': ' + e.code; }).join(', ') }; break; }
        s.quotes.manual = (s.quotes.manual || []).concat([vq.quote]); flash = { ok: true, text: vq.quote.id }; break;
      // ---- findings
      case 'send-exception':
        if (state.role !== 'ACCOUNTANT') return;
        var eid = attr('data-id'), fe = s.findings[eid] || (s.findings[eid] = { notes: [] });
        if (fe.sentAt) return;
        fe.sentAt = nowStamp(); fe.sentDay = s.data.asOf.day; audit('EXCEPTION_SENT_TO_CFO', { id: eid }); break;
      case 'ack-exception':
        if (state.role !== 'CFO') return;
        var ak = s.findings[attr('data-id')]; if (!ak || !ak.sentAt) return;
        ak.ackAt = nowStamp(); ak.ackDay = s.data.asOf.day; audit('EXCEPTION_ACKNOWLEDGED', { id: attr('data-id') }); break;
      case 'send-policy':
        if (state.role !== 'ACCOUNTANT' || sentCase(s)) return;
        var inv = s.data.obligations.filter(function (o) { return o.id === s.invoice; })[0] || s.data.obligations[0];
        var pr = E.policyCover(exerciseOpts(s, inv)), pcId = 'PC-' + (s.policyCases.length + 1);
        s.policyCases.push({ id: pcId, calc: clone(s.exercise), status: 'PENDING', sentAt: nowStamp(), sentDay: s.data.asOf.day });
        audit('POLICY_CASE_SENT_TO_CFO', { id: pcId, status: pr.status, reason: pr.reason || null, requiredUsd: pr.requiredCoverUsd, deliverableUsd: pr.deliverableUsd, lossLimitVnd: pr.lossLimitVnd, stressedRate: pr.stressedRate, exercise: true }); break;
      case 'policy-decision':
        if (state.role !== 'CFO') return;
        var pid = attr('data-id'), pcase = s.policyCases.filter(function (x) { return x.id === pid; })[0];
        if (!pcase || pcase.status !== 'PENDING') return;
        pcase.status = attr('data-decision'); pcase.decidedAt = nowStamp(); pcase.decidedDay = s.data.asOf.day; audit('POLICY_CASE_' + pcase.status, { id: pid }); break;
      case 'verify-chain':
        var v = E.auditVerify(s.audit); verifyResult = { label: T('au.saved'), ok: v.ok, checked: v.checked, brokenAt: v.brokenAt, reason: v.reason }; break;
      case 'tamper-demo':
        var copy = clone(s.audit), target = copy.length > 1 ? 1 : 0; copy[target].details = { tampered: true };
        var tv = E.auditVerify(copy); verifyResult = { label: 'Tamper demo (copy, #' + target + ')', ok: tv.ok, checked: tv.checked, brokenAt: tv.brokenAt, reason: tv.reason }; break;
      // ---- chat
      case 'chat-toggle': chat.open = !chat.open; renderChat(); return;
      case 'chat-how': case 'chat-more':
        var mi = Number(attr('data-i')), msg = chat.log[mi]; if (!msg) return;
        if (action === 'chat-how') msg.how = !msg.how; else msg.more = !msg.more;
        updateChatMessage(mi); return;
      case 'chat-chip': chatAsk(attr('data-q')); chatRedraw = 2; break;
      case 'chat-pick':
        var pm = chat.log[Number(attr('data-i'))]; if (!pm || pm.r.intent !== 'clarify') return;
        chatAsk(pm.q, { intent: attr('data-intent'), ctx: pm.ctx }); chatRedraw = 2; break;
      case 'chat-send':
        var ci = document.getElementById('chat-input'); if (!ci || !String(ci.value).trim()) return;
        chatAsk(ci.value); ci.value = ''; chatRedraw = 2; break;
      case 'chat-go': var cg = attr('data-screen'); if (!canSee(cg)) return; state.screen = cg; break;
      default: return;
    }
    save(); render();
    if (chatRedraw) renderChat(chatRedraw === 2);
    if (action === 'help' && !helpOpen) focusId('help-btn-' + state.helpReturn);
  }
  function focusId(id) { var el = document.getElementById(id); if (el && el.focus) { try { el.focus(); } catch (e) { /* ignore */ } } }
  function setRole(v) { if (!ACCESS[v]) return; state.role = v; verifyResult = null; flash = null; pendingConsent = null; save(); render(); renderChat(); }

  document.addEventListener('click', function (ev) {
    var t = ev.target, el = t && t.closest ? t.closest('[data-action]') : null;
    if (helpOpen && !(t && t.closest && t.closest('.help-wrap'))) { var was = helpOpen; helpOpen = null; if (!el) { render(); focusId('help-btn-' + was); return; } }
    if (el && !el.disabled) act(el.getAttribute('data-action'), el);
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target, s = slice();
    if (t.id === 'sel-dataset') { state.datasetId = t.value; verifyResult = null; stage = null; importResult = null; pendingConsent = null; portalNotice = null; flash = null; chat.log = []; save(); render(); renderChat(); }
    else if (t.id === 'sel-role') setRole(t.value);
    else if (t.id === 'sel-invoice') { s.invoice = t.value; save(); render(); }
    else if (t.id === 'sel-feed-scenario') { s.feedScenario = t.value; save(); render(); }
    else if (t.id === 'cmp-purpose') { s.quotes.purpose = t.value === 'BUY_USD' ? 'BUY_USD' : 'SELL_USD'; save(); render(); }
    else if (t.id === 'im-numfmt') { state.ui.numberFormat = t.value || ''; if (stage && (stage.approved || stage.kind !== 'erp')) runImportValidation(); save(); render(); }
    else if (t.getAttribute && t.getAttribute('data-ui') === 'confirmedOnly') { state.ui.confirmedOnly = !!t.checked; save(); render(); }
    else if (t.getAttribute && t.getAttribute('data-ev')) {
      var mc = mainCase(); if (!mc) return;
      var r = W.setEvidence(mc.rec, s.data, t.getAttribute('data-ev'), !!t.checked, ctxFor(mc.id));
      if (!r.ok) flash = { ok: false, text: r.message }; else s.cases[mc.id] = r.case;
      save(); render();
    }
    else if (t.getAttribute && t.getAttribute('data-file-kind')) {
      var file = t.files && t.files[0], kind = t.getAttribute('data-file-kind');
      if (!file || state.role !== 'ACCOUNTANT') return;
      var reader = new FileReader();
      reader.onload = function () { handleImportText(kind, String(reader.result), file.name); save(); render(); };
      reader.onerror = function () { stage = { kind: kind, fileName: file.name, error: 'The file could not be read.' }; render(); };
      reader.readAsText(file);
    }
    else if (t.getAttribute && t.getAttribute('data-map-col') != null) {
      var col = Number(t.getAttribute('data-map-col'));
      stage.fields[col] = t.value || null; stage.manual[col] = true; stage.approved = false; stage.savedAt = null; stage.validation = null; render();
    }
    else if (t.getAttribute && t.getAttribute('data-calc')) { s.calc[t.getAttribute('data-calc')] = t.value; save(); render(); }
  });
  document.addEventListener('input', function (ev) {
    var t = ev.target, s = slice();
    if (!t.getAttribute) return;
    if (t.getAttribute('data-draft')) { state.drafts[t.getAttribute('data-draft')] = t.value; save(); return; }
    if (t.id === 'case-search') { state.ui.caseSearch = t.value; save(); render(); focusId('case-search'); return; }
    if (t.getAttribute('data-qamount')) { s.quotes.amount = t.value; save(); return; }
    if (t.tagName === 'INPUT' && t.getAttribute('data-calc')) {
      s.calc[t.getAttribute('data-calc')] = t.value; save();
      var inv = s.data.obligations.filter(function (o) { return o.id === s.invoice; })[0] || s.data.obligations[0];
      setHtml('calc-result', realPolicyResult(view(), inv));
    }
    if (t.tagName === 'INPUT' && t.getAttribute('data-ex')) {
      s.exercise[t.getAttribute('data-ex')] = t.value; save();
      var inv2 = s.data.obligations.filter(function (o) { return o.id === s.invoice; })[0] || s.data.obligations[0];
      setHtml('ex-result', exerciseResult(inv2));
    }
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && helpOpen) { var k = helpOpen; helpOpen = null; render(); focusId('help-btn-' + k); return; }
    if (ev.key === 'Enter' && ev.target && ev.target.id === 'chat-input') { ev.preventDefault && ev.preventDefault(); act('chat-send', ev.target); }
    if (ev.key === 'Enter' && ev.target && ev.target.id === 'cmp-amount') { save(); render(); }
  });
  // Confirmations from the bank platform window. Origin is "null" on file://, so the sender is checked by window identity
  // (only the window FXShield opened); the payload is shape-checked, validated and classified against the approval.
  window.addEventListener('message', function (ev) {
    if (!portalWin || ev.source !== portalWin) return;
    handleConfirmation(ev.data, 'postMessage');
    save(); render();
  });

  window.FXUIState = function () { return JSON.parse(JSON.stringify(state)); }; // read-only snapshot for debugging
  render();
  renderChat();
})();
