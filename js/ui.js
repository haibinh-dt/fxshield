// FXShield UI: rendering, roles, events, localStorage. Classic script (no modules), works on file://.
// RULE: this file never computes finance numbers. Every number shown comes from FXEngine (analyse, policyCover,
// validateConfirmation, auditVerify …) and is formatted with FXEngine.fmt. The only arithmetic here is
// chart geometry (pixel heights / bar positions), which is never displayed as a number.
(function () {
  'use strict';
  var E = window.FXEngine, D = window.FXData, OA = window.FXOpenAPI, CH = window.FXChat, fmt = E.fmt;
  var STORE_KEY = 'fxshield.state.v1';

  var SCREENS = [
    { id: 'dashboard', n: 1, label: 'Dashboard' },
    { id: 'import', n: 2, label: 'Import & mapping' },
    { id: 'exposure', n: 3, label: 'Exposure & hedge policy' },
    { id: 'banks', n: 4, label: 'Bank connections' },
    { id: 'settlement', n: 5, label: 'Settlement & variance' },
    { id: 'exceptions', n: 6, label: 'Exceptions' },
    { id: 'audit', n: 7, label: 'Audit log' }
  ];
  var ACCESS = {
    ACCOUNTANT: ['dashboard', 'import', 'exposure', 'banks', 'settlement', 'exceptions', 'audit'],
    CFO: ['dashboard', 'exposure', 'settlement', 'audit']
  };
  // No bank role: the bank is represented by its own system (bank-portal.html), not by a user of FXShield.
  var ROLE_LABEL = { ACCOUNTANT: 'Treasury accountant', CFO: 'CFO' };
  var ACTOR = { ACCOUNTANT: 'acc-01', CFO: 'cfo-01' };
  var PATH_LABEL = { A: 'Path A – spot cover (no action)', B: 'Path B – term-change swap via bank', NONE: 'No mismatch – standard settlement' };
  var PD = E.policyDefaults(null); // shared with chat.js (FXEngine.POLICY_DEFAULTS)
  var DEFAULT_CALC = { horizon: PD.horizon, level: PD.level, lossLimitM: PD.lossLimitM, forwardRate: '', stressedOverride: '', deliverableOverride: '' };

  // ---------------------------------------------------------------- state + storage
  var storageOk = true;
  var state = load();
  if (!ACCESS[state.role]) { state.role = 'ACCOUNTANT'; save(); } // e.g. a saved "Partner bank" role from an older version

  function load() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (raw) { var s = JSON.parse(raw); if (s && s.v === 1) return s; }
    } catch (e) { storageOk = false; }
    return freshState('REF-DELAY', 'ACCOUNTANT', 'dashboard');
  }
  function save() {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { storageOk = false; }
  }
  function freshState(datasetId, role, screen) {
    return { v: 1, datasetId: datasetId, role: role, screen: screen, ds: {} };
  }
  function nowStamp() {
    var d = new Date(), off = -d.getTimezoneOffset(), sign = off >= 0 ? '+' : '-';
    function p(n) { return (n < 10 ? '0' : '') + n; }
    off = Math.abs(off);
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' +
      p(d.getMinutes()) + ':' + p(d.getSeconds()) + sign + p(Math.floor(off / 60)) + ':' + p(off % 60);
  }
  // Each dataset keeps its own working copy, decisions and audit log.
  function slice() {
    var id = state.datasetId;
    if (!state.ds[id]) {
      var data = D.datasets[id]();
      var log = [];
      data.obligations.forEach(function (o) {
        (o.changeHistory || []).forEach(function (c) {
          log = E.auditAppend(log, { timestamp: c.timestamp, actor: 'erp-import', role: 'System', action: 'SCHEDULE_CHANGE_RECORDED',
            details: { id: c.id, obligationId: o.id, source: c.source, before: c.before, after: c.after } });
        });
      });
      log = E.auditAppend(log, { timestamp: nowStamp(), actor: 'system', role: 'System', action: 'DATASET_LOADED',
        details: { dataset: id, asOfDay: data.asOf.day } });
      state.ds[id] = { data: data, choice: null, choiceAt: null, choiceDay: null, escalations: {}, policyCases: [], calc: clone(DEFAULT_CALC), audit: log };
      save();
    }
    return state.ds[id];
  }
  function audit(action, details) {
    var s = slice();
    s.audit = E.auditAppend(s.audit, { timestamp: nowStamp(), actor: ACTOR[state.role], role: ROLE_LABEL[state.role],
      action: action, details: Object.assign({ asOfDay: s.data.asOf.day }, details) });
  }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function view() {
    var s = slice();
    return E.analyse(s.data, { choice: s.choice, bands: D.stressBands });
  }

  // ---------------------------------------------------------------- html helpers
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function badge(text, cls) { return '<span class="badge ' + esc(cls || text) + '">' + esc(text) + '</span>'; }
  function usd(v) { return v == null ? '–' : fmt.usd(v); }
  function vndM(v) { return v == null ? '–' : fmt.vndM(v); }
  function rate(v) {
    if (v == null) return '–';
    var dec = (String(v).split('.')[1] || '').length; // show the rate as stored (max 2 decimals)
    return fmt.num(v, Math.min(dec, 2));
  }
  function day(v) { return v == null ? '–' : 'Day ' + v; }
  function stamp(s) { return s ? esc(String(s).replace('T', ' ')) : '–'; }
  // User decisions: synthetic day + date first, real local time second ("Day 45 · 15 Aug 2026 · 08:31 local").
  // day = the as-of day stored when the decision was made; older saved state has none, so fall back to today's as-of day
  function when(localIso, day) { return localIso ? esc(D.decisionStamp(day != null ? day : slice().data.asOf.day, localIso)) : '–'; }
  function asOfDay() { return slice().data.asOf.day; }
  function statusBadge(st) { return badge(String(st).replace(/_/g, ' '), st); }
  function isOpen(e) { return e.status !== 'RESOLVED'; } // AWAITING_BANK_CONFIRMATION still counts as open
  function calcKey(c) {
    return JSON.stringify([c.horizon, c.level, c.lossLimitM, c.forwardRate, c.stressedOverride, c.deliverableOverride]);
  }
  function sentCase(s) {
    var key = calcKey(s.calc);
    return s.policyCases.filter(function (pc) { return calcKey(pc.calc) === key; })[0] || null;
  }
  function canSee(screen) { return ACCESS[state.role].indexOf(screen) >= 0; }

  // ---------------------------------------------------------------- render root
  function render() {
    var s = slice();
    document.getElementById('sel-dataset').value = state.datasetId;
    document.getElementById('sel-role').value = state.role;
    ['ACCOUNTANT', 'CFO'].forEach(function (r) { // segmented role control in the sidebar mirrors #sel-role
      var b = document.getElementById('role-seg-' + r);
      if (b) b.className = 'seg' + (state.role === r ? ' active' : '');
    });
    document.getElementById('asof').textContent = 'As of Day ' + s.data.asOf.day + ' · ' + s.data.entity;
    if (!canSee(state.screen)) state.screen = 'dashboard';
    renderNav();
    var main = document.getElementById('main');
    var a = view();
    var html = {
      dashboard: dashboardView, import: importView, exposure: exposureView,
      banks: banksView, settlement: settlementView, exceptions: exceptionsView, audit: auditView
    }[state.screen](a);
    html = portalNoticeHtml() + html;
    if (!storageOk) html = '<div class="note">Browser storage is unavailable: changes will be lost when the page closes.</div>' + html;
    main.innerHTML = html;
    if (state.screen === 'exposure') renderCalcResult();
  }
  // Inline 16px icons for the sidebar (stroke = currentColor). Presentation only.
  var NAV_ICON = {
    dashboard: '<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>',
    import: '<path d="M8 2v8M5 7l3 3 3-3M2.5 10.5v3h11v-3"/>',
    exposure: '<path d="M2 13.5h12M3 11l3-3.5 2.5 2L13 4.5M10 4.5h3v3"/>',
    banks: '<path d="M2 6h12L8 2.5 2 6zM3.5 6.5v5M6.5 6.5v5M9.5 6.5v5M12.5 6.5v5M2 13.5h12"/>',
    settlement: '<path d="M2.5 5h10M10 2.5 12.5 5 10 7.5M13.5 11h-10M6 8.5 3.5 11 6 13.5"/>',
    exceptions: '<path d="M8 2.2 14.2 13H1.8L8 2.2zM8 6.5v3M8 11.2v.3"/>',
    audit: '<path d="M4 2.5h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1zM5.5 6h5M5.5 8.5h5M5.5 11h3"/>'
  };
  function navIcon(id) {
    return '<svg class="nav-ico" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (NAV_ICON[id] || '') + '</svg>';
  }
  function renderNav() {
    var nav = document.getElementById('nav');
    nav.innerHTML = SCREENS.filter(function (x) { return canSee(x.id); }).map(function (x) {
      return '<button type="button" data-action="nav" data-screen="' + x.id + '" class="' + (state.screen === x.id ? 'active' : '') + '">' +
        navIcon(x.id) + '<span class="nav-label">' + esc(x.label) + '</span></button>';
    }).join('') + '<div class="role-note">Signed in as <b>' + esc(ROLE_LABEL[state.role]) + '</b> (simulated).' +
      (state.role === 'CFO' ? ' Approvals are on the Dashboard.' : '') + '</div>';
  }

  // ---------------------------------------------------------------- 1 Dashboard
  function dashboardView(a) {
    var k = a.kpis, s = slice();
    var outcomeLabel = k.outcomeKind === 'ACTUAL' ? 'Actual VND (bank-recorded)' : 'Projected VND outcome';
    var mediumOpen = a.exceptions.filter(function (e) { return isOpen(e) && e.severity === 'MEDIUM'; }).length; // a count for display, not a finance number
    var outcomePill = k.outcomeVnd == null ? statusBadge(k.status) : (k.pendingBankConfirmation ? statusBadge('AWAITING_BANK_CONFIRMATION') : badge(k.outcomeKind, k.outcomeKind === 'ACTUAL' ? 'ok' : 'info'));
    var cards = [
      kpi('Net USD exposure', usd(k.netUsd), esc(a.exposure.byObligation.map(function (o) { return o.id; }).join(', ')) || 'No obligations'),
      kpi('Forward cover', fmt.num(k.coverPct, 1) + '%', usd(a.exposure.hedgedUsd) + ' hedged', false,
        '<div class="k-meter" aria-hidden="true"><span style="width:' + Math.max(0, Math.min(100, k.coverPct || 0)) + '%"></span></div>'),
      kpi('Unhedged USD', usd(k.residualUsd), 'Open to market moves'),
      kpi('Budget VND', vndM(k.budgetVnd), 'At budget rate'),
      kpi(k.minBalanceUsd < 0 ? 'USD shortfall' : 'Lowest USD balance', usd(k.minBalanceUsd),
        k.minBalanceDay == null ? 'Opening balance' : 'On ' + day(k.minBalanceDay), k.minBalanceUsd < 0),
      kpi('Open exceptions', String(k.openExceptions),
        badge(k.highExceptions + ' HIGH', k.highExceptions ? 'HIGH' : 'zero') + ' ' + badge(mediumOpen + ' MEDIUM', mediumOpen ? 'MEDIUM' : 'zero'), k.highExceptions > 0),
      k.outcomeVnd == null
        ? kpi('Projected VND outcome', 'Pending', k.status === 'AWAITING_DECISION' ? 'Awaiting CFO decision' : esc(k.status), false, '', outcomePill)
        : (k.swapConfirmationMissing
          ? kpi('Bank-recorded VND', vndM(k.outcomeVnd), 'swap confirmation missing · vs budget ' + fmt.signedM(k.varianceVnd) + 'm', true, '', outcomePill)
        : (k.pendingBankConfirmation
          ? kpi('Projected VND outcome', vndM(k.outcomeVnd), 'Path ' + a.path + ', pending bank confirmation · vs budget ' + fmt.signedM(k.varianceVnd) + 'm', false, '', outcomePill)
          : kpi(outcomeLabel, vndM(k.outcomeVnd), 'vs budget ' + fmt.signedM(k.varianceVnd) + 'm · ' + (a.path === 'NONE' ? 'standard' : 'Path ' + a.path), false, '', outcomePill)))
    ];
    var open = a.exceptions.filter(isOpen);
    var top = open.slice(0, 3);
    var isCfo = state.role === 'CFO';
    return '<h1>Dashboard</h1><p class="lede">' + esc(s.data.name) + '</p>' +
      (isCfo ? approvalsPanel(a) : '') +
      '<div class="kpis">' + cards.join('') + '</div>' +
      '<div class="grid-2 dash-grid">' +
        '<div class="card"><div class="card-head"><h2>USD maturity ladder</h2><span class="muted small">Cumulative USD balance across banks</span></div>' +
          ladderChart(a.ladder) + '</div>' +
        '<div class="card"><div class="card-head"><h2>Top exceptions</h2><span class="muted small">' + open.length + ' open · ' +
          (a.exceptions.length - open.length) + ' resolved</span></div>' +
          (top.length ? '<div class="exlist">' + top.map(function (e) { return exceptionRow(e); }).join('') + '</div>' : '<p class="muted">No open exceptions.</p>') +
          (state.role === 'ACCOUNTANT' && open.length ? '<button type="button" class="btn btn-ghost btn-sm" data-action="nav" data-screen="exceptions">All exceptions</button>' : '') +
        '</div>' +
      '</div>' +
      (isCfo ? '' : approvalsPanel(a)) +
      (isCfo ? bankPlatformCard() : '');
  }
  function kpi(label, value, sub, alert, extra, pill) {
    return '<div class="kpi' + (alert ? ' alert' : '') + '"><div class="k-head"><div class="k-label">' + esc(label) + '</div>' + (pill || '') + '</div>' +
      '<div class="k-value num">' + value + '</div>' + (extra || '') + '<div class="k-sub">' + sub + '</div></div>';
  }
  function ladderChart(l) {
    var cols = [{ label: 'Opening', balanceUsd: l.openingUsd, opening: true }].concat(l.days.map(function (d) {
      return { label: day(d.day), balanceUsd: d.balanceUsd, inflowUsd: d.inflowUsd, outflowUsd: d.outflowUsd };
    }));
    // Geometry only: bars scaled to H px; one shared zero line; LBL px reserved for the value label above/below a bar.
    var H = 150, LBL = 24, maxPos = 0, maxNeg = 0;
    cols.forEach(function (c) { maxPos = Math.max(maxPos, c.balanceUsd); maxNeg = Math.max(maxNeg, -c.balanceUsd); });
    var span = Math.max(maxPos + maxNeg, 1), posH = Math.round(H * maxPos / span), negH = H - posH;
    var top = posH + LBL, bottom = negH + (maxNeg > 0 ? LBL : 6);
    var plot = '<div class="lplot" style="height:' + (top + bottom) + 'px"><div class="lzero" style="top:' + top + 'px"></div>' + cols.map(function (c) {
      var short = c.balanceUsd < 0, zero = c.balanceUsd === 0;
      var h = Math.round(H * Math.abs(c.balanceUsd) / span);
      var bar = '<div class="lbar' + (short ? ' short' : '') + (c.opening ? ' open' : '') + '" style="height:' + h + 'px"></div>';
      var val = zero ? '<div class="lval zero">0</div>'
        : '<div class="lval' + (short ? ' short' : '') + '">' + (short ? 'Shortfall ' : '') + usd(c.balanceUsd) + '</div>';
      return '<div class="lcol">' +
        '<div class="pos" style="height:' + top + 'px">' + (short ? '' : val + (zero ? '' : bar)) + '</div>' +
        '<div class="neg" style="height:' + bottom + 'px">' + (short ? bar + val : '') + '</div></div>';
    }).join('') + '</div>';
    var axis = '<div class="laxis">' + cols.map(function (c) {
      return '<div class="lcol"><div class="llabel">' + esc(c.label) + '</div>' +
        (c.opening ? '<div class="lflows">All banks</div>' :
          '<div class="lflows">In ' + usd(c.inflowUsd) + '<br>Out ' + usd(c.outflowUsd) + '</div>') + '</div>';
    }).join('') + '</div>';
    return '<div class="ladder">' + plot + axis + '</div>' +
      '<div class="legend"><span><i class="sw" style="background:var(--chart-pos)"></i>USD balance</span>' +
      '<span><i class="sw" style="background:var(--chart-short)"></i>Shortfall (negative balance)</span>' +
      '<span>Receipts are counted before deliveries on the same day.</span></div>';
  }

  // ---------------------------------------------------------------- CFO approvals panel
  function approvalsPanel(a) {
    var s = slice(), isCfo = state.role === 'CFO', items = [];
    // Maturity-option case
    if (a.options.mismatchUsd > 0 && !s.data.settledPath) {
      var pa = a.options.paths[0], pb = a.options.paths[1];
      if (!s.choice) {
        items.push('<div class="approval pending"><div class="ex-head">' + badge('PENDING') +
          '<span class="ex-title">Maturity mismatch ' + usd(a.options.mismatchUsd) + ' on ' + day(a.options.day) + '</span></div>' +
          '<div class="ex-msg">The forward delivers before the delayed receipt (' + day(a.options.newReceiptDay) + '). Choose how the gap is covered.</div>' +
          '<div class="table-wrap"><table><tr><th></th><th class="r">Path A (spot)</th><th class="r">Path B (swap)</th></tr>' +
          '<tr><td>Base VND outcome</td><td class="r">' + vndM(pa.baseVnd) + '</td><td class="r">' + vndM(pb.baseVnd) + '</td></tr>' +
          (pa.scenarios.length ? '<tr><td>1m bad move down (−' + fmt.num(pa.scenarios[1].pct, 1) + '%)</td><td class="r">' +
            vndM(pa.scenarios[1].downVnd) + '</td><td class="r">' + vndM(pb.scenarios[1].downVnd) + '</td></tr>' : '') +
          '</table></div>' +
          (isCfo ? '<div class="btn-row"><button type="button" class="btn" data-action="choose-path" data-path="A">Choose Path A (spot)</button>' +
            '<button type="button" class="btn" data-action="choose-path" data-path="B">Choose Path B (request swap from bank)</button></div>'
            : '<div class="note">Waiting for the CFO. Switch role to CFO to decide.</div>') +
          '<div class="note">Numbers only. FXShield does not choose for you; the CFO decides. Path B is requested on the bank\'s own platform – FXShield does not execute trades.</div></div>');
      } else {
        var pend = a.kpis.pendingBankConfirmation, missing = a.kpis.swapConfirmationMissing;
        var swaps = s.data.swapConfirmations || [];
        items.push('<div class="approval' + (pend ? ' pending' : '') + '"><div class="ex-head">' + badge('DECIDED', 'ok') +
          (pend ? statusBadge('AWAITING_BANK_CONFIRMATION') : '') + '<span class="ex-title">' + esc(PATH_LABEL[s.choice]) + '</span></div>' +
          (missing ? '<div class="ex-msg"><b>Bank-recorded ' + vndM(a.kpis.outcomeVnd) + ' – swap confirmation missing.</b> The bank posted the swap legs, but only a validated confirmation from the bank platform closes the mismatch.</div>'
            : (pend ? '<div class="ex-msg">Projected ' + vndM(a.kpis.outcomeVnd) + ' – Path B, pending bank confirmation. The mismatch stays open until a matching swap confirmation is received from the bank platform.</div>' : '')) +
          swaps.map(function (c) {
            return '<div class="ex-msg">' + badge('CONFIRMED', 'ok') + ' Swap confirmation <b>' + esc(c.id) + '</b> (' + esc(c.bank) + ', dealer ref ' + esc(c.dealerRef) + '): buy ' +
              usd(c.usd) + ' ' + day(c.nearDay) + ' @ ' + rate(c.nearRate) + ', sell ' + day(c.farDay) + ' @ ' + rate(c.farRate) + ' – validated and recorded.</div>';
          }).join('') +
          '<div class="ex-meta">Chosen by CFO: ' + when(s.choiceAt, s.choiceDay) + ' · settlement uses this path (' + vndM(a.kpis.outcomeVnd) + ')</div></div>');
      }
    }
    // Policy cases sent by the accountant
    s.policyCases.forEach(function (pc) {
      var r = E.policyCover(E.policyInputs(s.data, calcOpts(pc.calc)));
      var pending = pc.status === 'PENDING';
      items.push('<div class="approval' + (pending ? ' pending' : '') + '"><div class="ex-head">' + badge(pc.status, pending ? 'PENDING' : 'ok') +
        '<span class="ex-title">Policy cover ' + badge(r.status) + ' – ' + esc(pc.id) + '</span></div>' +
        '<div class="ex-msg">' + esc(r.explanation) + '</div>' +
        '<div class="ex-meta">Required ' + usd(r.requiredCoverUsd) + ' · existing ' + usd(r.existingCoverUsd) + ' · deliverable ' +
          usd(r.deliverableUsd) + ' · sent ' + when(pc.sentAt, pc.sentDay) + (pc.decidedAt ? ' · decided ' + when(pc.decidedAt, pc.decidedDay) : '') + '</div>' +
        (isCfo && pending ? '<div class="btn-row"><button type="button" class="btn btn-sm" data-action="policy-decision" data-id="' + esc(pc.id) + '" data-decision="ACKNOWLEDGED">Acknowledge residual risk at cap</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="policy-decision" data-id="' + esc(pc.id) + '" data-decision="RETURNED">Return to accountant</button></div>' : '') +
        '</div>');
    });
    // Exceptions sent to CFO
    Object.keys(s.escalations).forEach(function (id) {
      var esc_ = s.escalations[id], ex = a.exceptions.filter(function (e) { return e.id === id; })[0];
      if (!ex) return;
      var pending = !esc_.ackAt;
      items.push('<div class="approval' + (pending ? ' pending' : '') + '"><div class="ex-head">' + badge(ex.severity) +
        '<span class="ex-title">' + esc(ex.type) + '</span>' + statusBadge(ex.status) + (pending ? badge('PENDING') : badge('ACKNOWLEDGED', 'ok')) + '</div>' +
        '<div class="ex-msg">' + esc(ex.message) + '</div><div class="ex-meta">Sent by Treasury accountant: ' + when(esc_.at, esc_.day) + (esc_.ackAt ? ' · acknowledged ' + when(esc_.ackAt, esc_.ackDay) : '') + '</div>' +
        (isCfo && pending ? '<div class="btn-row"><button type="button" class="btn btn-sm" data-action="ack-exception" data-id="' + esc(id) + '">Acknowledge</button></div>' : '') +
        '</div>');
    });
    return '<div class="card approvals' + (isCfo ? ' approvals-cfo' : '') + '"><div class="card-head"><h2>CFO approvals</h2><span class="muted small">' +
      (isCfo ? 'Decisions are written to the audit log with role and time' : 'Read-only for ' + esc(ROLE_LABEL[state.role])) + '</span></div>' +
      (items.length ? items.join('') : '<p class="muted">Nothing waiting for the CFO.</p>') + '</div>';
  }

  // ---------------------------------------------------------------- 3 Exposure & hedge policy
  function exposureView(a) {
    var s = slice(), d = s.data;
    var staleIds = {};
    a.exceptions.forEach(function (e) { if (e.type === 'STALE_RATE') e.sourceIds.forEach(function (id) { staleIds[id] = true; }); });
    var oblRows = d.obligations.map(function (o) {
      var x = a.exposure.byObligation.filter(function (b) { return b.id === o.id; })[0];
      return '<tr><td><b>' + esc(o.id) + '</b><div class="muted small">' + esc(o.counterparty) + ' · ' + esc(o.erpRef) + '</div></td>' +
        '<td>' + esc(o.direction) + '</td>' +
        '<td>' + o.schedule.map(function (sc) { return day(sc.day) + ': ' + usd(sc.usd) + (sc.receivingBank ? ' <span class="muted small">(' + esc(sc.receivingBank) + ')</span>' : ''); }).join('<br>') + '</td>' +
        '<td class="r">' + usd(x.usd) + '</td><td class="r">' + rate(x.budgetRate) + '</td><td class="r">' + vndM(x.budgetVnd) + '</td>' +
        '<td class="r">' + usd(x.hedgedUsd) + '</td><td class="r">' + fmt.num(x.coverPct, 1) + '%</td><td class="r">' + usd(x.residualUsd) + '</td></tr>' +
        (o.changeHistory || []).map(function (c) {
          return '<tr><td colspan="9" class="small muted">Change ' + esc(c.id) + ' on ' + day(c.day) + ' (' + esc(c.source) + '): ' +
            c.before.map(function (b) { return day(b.day) + ' ' + usd(b.usd); }).join(' + ') + ' → ' +
            c.after.map(function (b) { return day(b.day) + ' ' + usd(b.usd); }).join(' + ') + '</td></tr>';
        }).join('');
    }).join('');

    return '<h1>Exposure &amp; hedge policy</h1><p class="lede">Exposure, policy cover under stress, maturity options, forwards and the rate records behind every number.</p>' +
      '<div class="card"><h2>Exposure</h2><div class="table-wrap"><table><tr><th>Obligation</th><th>Direction</th><th>Payment schedule</th>' +
        '<th class="r">USD</th><th class="r">Budget rate</th><th class="r">Budget VND</th><th class="r">Hedged USD</th><th class="r">Cover</th><th class="r">Unhedged USD</th></tr>' +
        oblRows + '</table></div></div>' +
      calcCard() +
      optionsCard(a) +
      forwardsCard(a) +
      '<div class="card"><h2>Rate records</h2><div class="table-wrap"><table><tr><th>ID</th><th>Type</th><th>Use</th><th class="r">Rate</th><th>Value day</th><th>Bank</th><th>Timestamp</th><th>Source</th><th>Flags</th></tr>' +
        d.rates.map(function (r) {
          return '<tr><td class="mono">' + esc(r.id) + '</td><td>' + badge(r.type.replace(/_/g, ' '), 'type') + '</td><td>' + esc(r.use) + '</td>' +
            '<td class="r">' + rate(r.rate) + '</td><td>' + day(r.day) + '</td><td>' + esc(r.bank || '–') + '</td><td class="small">' + stamp(r.timestamp) + '</td>' +
            '<td class="small">' + esc(r.source) + '</td><td>' + (staleIds[r.id] ? badge('STALE') : '') + (r.scenario ? ' ' + badge('SCENARIO', 'info') : '') + '</td></tr>';
        }).join('') + '</table></div>' +
        '<div class="note">STALE = a rate still in use that is older than its limit (executable quote 15 min, other market rates 24 h). ' +
        'SCENARIO = a future rate from the reference-case path, not yet observed on the as-of day.</div></div>';
  }

  function calcOpts(c) {
    var bandPct = D.stressBands[c.horizon] ? D.stressBands[c.horizon][c.level] : null;
    return {
      stressPct: bandPct,
      stressedRate: E.parseNumber(c.stressedOverride),
      forwardRate: E.parseNumber(c.forwardRate),
      lossLimitVnd: E.parseVndM(c.lossLimitM),
      deliverableUsd: E.parseNumber(c.deliverableOverride)
    };
  }
  function calcCard() {
    var c = slice().calc, d = slice().data;
    var pdf = E.policyDefaults(d);
    if (!c.forwardRate && pdf.forwardRate != null) c.forwardRate = String(pdf.forwardRate);
    function opt(v, label, cur) { return '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + label + '</option>'; }
    var bandOpts = ['typical', 'bad', 'severe'].map(function (lv) {
      return opt(lv, lv.charAt(0).toUpperCase() + lv.slice(1) + ' (' + fmt.num(D.stressBands[c.horizon][lv], 1) + '%)', c.level);
    }).join('');
    return '<div class="card"><div class="card-head"><h2>Policy calculator</h2><span class="muted small">Stress measured from the budget rate</span></div>' +
      '<div class="form-grid">' +
        '<label class="field">Stress horizon<select data-calc="horizon">' + opt('1m', '1 month', c.horizon) + opt('3m', '3 months', c.horizon) + opt('6m', '6 months', c.horizon) + '</select></label>' +
        '<label class="field">Stress band<select data-calc="level">' + bandOpts + '</select></label>' +
        '<label class="field">Override stressed rate (optional)<input data-calc="stressedOverride" inputmode="decimal" placeholder="VND per USD, optional" value="' + esc(c.stressedOverride) + '"></label>' +
        '<label class="field">Loss limit (VND m)<input data-calc="lossLimitM" inputmode="decimal" value="' + esc(c.lossLimitM) + '"></label>' +
        '<label class="field">Forward rate<input data-calc="forwardRate" inputmode="decimal" value="' + esc(c.forwardRate) + '"></label>' +
        '<label class="field">Override deliverable USD (optional)<input data-calc="deliverableOverride" inputmode="decimal" placeholder="receipts by maturity" value="' + esc(c.deliverableOverride) + '"></label>' +
      '</div><div id="calc-result"></div></div>';
  }
  function renderCalcResult() {
    var box = document.getElementById('calc-result');
    if (!box) return;
    var s = slice(), o = calcOpts(s.calc);
    if (o.forwardRate == null || o.lossLimitVnd == null || (o.stressedRate == null && o.stressPct == null)) {
      box.innerHTML = '<div class="note">Enter a forward rate, a loss limit and a stress band (or a stressed rate).</div>';
      return;
    }
    var inp = E.policyInputs(s.data, o), r = E.policyCover(inp);
    function cell(label, value) { return '<div class="cell"><span class="muted small">' + esc(label) + '</span><b class="num">' + value + '</b></div>'; }
    box.innerHTML = '<div class="calc-out">' +
      cell('Budget rate', rate(inp.budgetRate)) +
      cell('Stressed rate' + (o.stressedRate != null ? ' (override)' : ''), rate(inp.stressedRate)) +
      cell('Hedge maturity', day(inp.maturityDay)) +
      cell('Deliverable USD' + (o.deliverableUsd != null ? ' (override)' : ''), usd(inp.deliverableUsd)) +
      cell('Unhedged stressed loss', vndM(r.unhedgedLossVnd)) +
      cell('Required cover', r.hedgeRatio == null ? '–' : fmt.pct(r.hedgeRatio)) +
      cell('Required USD', usd(r.requiredCoverUsd)) +
      cell('Existing cover', usd(r.existingCoverUsd)) +
      cell('Additional cover', usd(r.additionalCoverUsd)) +
      '</div><p>' + badge(r.status) + (r.escalateTo ? ' ' + badge('Escalate to ' + r.escalateTo, 'info') : '') + ' ' + esc(r.explanation) + '</p>' +
      '<div class="formula">' + esc(r.formula) + ' · USD rounded up to 1,000 · capped by deliverable USD</div>' +
      (r.status === 'INFEASIBLE' ? sendPolicyRow(s) : '');
  }

  function sendPolicyRow(s) {
    var pc = sentCase(s);
    if (!pc) {
      return state.role === 'ACCOUNTANT' ? '<div class="btn-row"><button type="button" class="btn" data-action="send-policy">Send to CFO</button></div>' : '';
    }
    return '<div class="btn-row">' + (state.role === 'ACCOUNTANT' ? '<button type="button" class="btn" data-action="send-policy" disabled>Send to CFO</button>' : '') +
      '<span class="sent-label">' + esc(D.sentLabel(pc.sentDay != null ? pc.sentDay : s.data.asOf.day, pc.sentAt)) + ' · ' + esc(pc.id) + ' ' + statusBadge(pc.status) +
      (pc.decidedAt ? ' <span class="muted small">CFO decision: ' + when(pc.decidedAt, pc.decidedDay) + '</span>' : '') + '</span></div>';
  }
  function optionsCard(a) {
    var o = a.options, s = slice();
    if (!o.mismatchUsd) return '<div class="card"><h2>Maturity options</h2><p class="muted">' + esc(o.note) + '</p></div>';
    var pa = o.paths[0], pb = o.paths[1];
    function legs(p) {
      if (!p.available) return '<span class="muted">' + esc(p.message) + '</span>';
      return p.legs.map(function (l) {
        return esc(l.side) + ' ' + usd(l.usd) + ' ' + day(l.day) + ' @ ' + rate(l.rate) + ' <span class="muted small">(' + esc(l.kind) + ', ' + esc(l.bank) + ')</span>';
      }).join('<br>');
    }
    var rows = '<tr><td><b>Base</b></td><td class="r"><b>' + vndM(pa.baseVnd) + '</b></td><td class="r"><b>' + vndM(pb.baseVnd) + '</b></td></tr>';
    pa.scenarios.forEach(function (sc, i) {
      var sb = pb.scenarios[i];
      rows += '<tr><td>1m ' + esc(sc.band) + ' – USD/VND down ' + fmt.num(sc.pct, 1) + '%</td><td class="r">' + vndM(sc.downVnd) + '</td><td class="r">' + vndM(sb.downVnd) + '</td></tr>' +
        '<tr><td>1m ' + esc(sc.band) + ' – USD/VND up ' + fmt.num(sc.pct, 1) + '%</td><td class="r">' + vndM(sc.upVnd) + '</td><td class="r">' + vndM(sb.upVnd) + '</td></tr>';
    });
    var status = s.data.settledPath ? badge('SETTLED – Path ' + s.data.settledPath, 'ok')
      : (s.choice ? badge('CFO chose Path ' + s.choice, 'ok') : badge('Awaiting CFO decision', 'PENDING'));
    return '<div class="card"><div class="card-head"><h2>Maturity options</h2>' + status + '</div>' +
      '<p>Mismatch ' + usd(o.mismatchUsd) + ' on ' + day(o.day) + '; delayed receipt arrives ' + day(o.newReceiptDay) + '.</p>' +
      '<div class="table-wrap"><table><tr><th>Legs</th><th>' + esc(pa.label) + '</th><th>' + esc(pb.label) + '</th></tr>' +
      '<tr><td class="muted small">Trades for the mismatched amount</td><td>' + legs(pa) + '</td><td>' + legs(pb) + '</td></tr></table></div>' +
      '<h3>VND outcome of the whole invoice under 1-month moves</h3>' +
      '<div class="table-wrap"><table><tr><th>Scenario</th><th class="r">Path A (spot)</th><th class="r">Path B (swap)</th></tr>' + rows + '</table></div>' +
      '<div class="note">' + esc(o.assumptions) + ' Bank conversion keeps its spread to the benchmark. Numbers only: FXShield does not choose a path.</div></div>';
  }

  function forwardsCard(a) {
    var d = slice().data;
    return '<div class="card"><h2>Forward portfolio</h2><div class="table-wrap"><table><tr><th>ID</th><th>Bank</th><th>Side</th><th class="r">USD</th><th class="r">Rate</th>' +
      '<th>Trade day</th><th>Value day</th><th>Allocated to</th><th>Confirmation</th><th>Signatory</th><th>Check</th></tr>' +
      d.forwards.map(function (f) {
        var others = {}; for (var k in d) others[k] = d[k];
        others.forwards = d.forwards.filter(function (x) { return x.id !== f.id; });
        var v = E.validateConfirmation(f, others);
        return '<tr><td><b>' + esc(f.id) + '</b></td><td>' + esc(f.bank) + '</td><td>' + esc(f.side) + '</td><td class="r">' + usd(f.usd) + '</td>' +
          '<td class="r">' + rate(f.rate) + '</td><td>' + day(f.tradeDay) + '</td><td>' + day(f.valueDay) + '</td><td>' + esc(f.obligationId) + '</td>' +
          '<td class="mono">' + esc(f.confirmationRef) + '</td><td class="small">' + esc(f.authorisedSignatory) + '</td>' +
          '<td>' + (v.valid ? badge('VALID', 'ok') : badge('INVALID', 'bad') + '<div class="small">' + esc(v.errors.map(function (e) { return e.message; }).join(' ')) + '</div>') + '</td></tr>';
      }).join('') + '</table></div></div>';
  }

  // ---------------------------------------------------------------- 5 Settlement & variance
  function settlementView(a) {
    var head = '<h1>Settlement &amp; variance</h1>';
    if (!a.path) {
      return head + '<div class="card"><h2>Awaiting CFO decision</h2><p>A maturity mismatch of ' + usd(a.options.mismatchUsd) + ' on ' + day(a.options.day) +
        ' is open. Settlement uses the path the CFO chooses on the Dashboard (Path A spot or Path B term-change swap).</p></div>';
    }
    var st = a.settlement;
    if (!st.ok) return head + '<div class="card result-bad">' + esc(st.message) + '</div>';
    var b = a.bridge;
    var source = st.postingsSource === 'bank'
      ? badge('Bank postings', 'info') + ' <span class="muted small">Matched against postings received from the banks</span>'
      : badge('Simulated postings', 'warn') + ' <span class="muted small">No bank postings yet – postings assumed equal to rate × amount</span>';
    var rows = st.postingChecks.map(function (c) {
      return '<tr class="' + (c.status === 'DIFFERENCE' ? 'row-diff' : '') + '"><td class="mono">' + esc(c.ref) + '</td><td>' + esc(c.kind === 'CHARGE' ? 'charge' : c.legKind) + '</td>' +
        '<td>' + esc(c.bank) + '</td><td>' + day(c.day) + '</td><td class="r">' + (c.usd ? usd(c.usd) : '–') + '</td><td class="r">' + rate(c.rate) + '</td>' +
        '<td class="r">' + vndM(c.expectedVnd) + '</td><td class="r">' + (c.postedVnd == null ? 'Missing' : vndM(c.postedVnd)) + '</td>' +
        '<td class="r">' + (c.diffVnd == null ? '–' : fmt.signedM(c.diffVnd)) + '</td><td>' + badge(c.status) + '</td>' +
        '<td class="small">' + esc(c.description || '') + '</td></tr>';
    }).join('');
    var checks = a.exceptions.filter(function (e) { return e.type === 'POSTING_DIFFERENCE' || e.type === 'FEE_REVIEW' || e.type === 'SWAP_POSTED_WITHOUT_CONFIRMATION'; });
    var pendingNote = a.kpis.swapConfirmationMissing
      ? '<div class="card"><div class="ex-head">' + badge('Swap confirmation missing', 'bad') + '<span>Bank-recorded ' + vndM(a.kpis.outcomeVnd) +
        ' – swap confirmation missing. The postings match, but the case stays open until a validated swap confirmation is received.</span></div></div>'
      : a.kpis.pendingBankConfirmation
      ? '<div class="card"><div class="ex-head">' + badge('Projected (pending confirmation)', 'warn') + '<span>Projected ' + vndM(a.kpis.outcomeVnd) +
        ' – Path B, pending bank confirmation. Swap requested from the bank; numbers become final when the swap confirmation is imported.</span></div></div>' : '';
    return head + '<p class="lede">' + esc(PATH_LABEL[a.path]) + (a.kpis.swapConfirmationMissing ? ' · Bank-recorded – swap confirmation missing' : (a.kpis.pendingBankConfirmation ? ' · Projected (pending confirmation)' : '')) +
      (slice().choiceAt && !slice().data.settledPath ? ' · chosen by CFO: ' + when(slice().choiceAt, slice().choiceDay) : '') + '</p>' + pendingNote +
      '<div class="card"><div class="card-head"><h2>Matching</h2><div>' + source + '</div></div>' +
        '<div class="table-wrap"><table><tr><th>Leg / charge</th><th>Type</th><th>Bank</th><th>Day</th><th class="r">USD</th><th class="r">Rate</th>' +
        '<th class="r">Expected VND</th><th class="r">Posted VND</th><th class="r">Diff (m)</th><th>Status</th><th>Bank description</th></tr>' + rows + '</table></div>' +
        (st.unmatchedPostings.length ? '<div class="note">Postings with no matching leg: ' + esc(st.unmatchedPostings.join(', ')) + '</div>' : '') +
      '</div>' +
      '<div class="card"><div class="card-head"><h2>Variance bridge: budget → bank-recorded VND</h2><span class="muted small">Truncated axis: total bars do not start at zero</span></div>' +
        '<div class="wf-summary">Explained ' + vndM(b.explainedVnd) + ' · residual ' + fmt.signedM(b.residualVnd) + 'm</div>' +
        waterfall(a.bridgeSteps) +
        '<div class="note">Residual = bank-recorded VND − explained VND. Market = receipts at benchmark vs budget; Forward/Swap = contract vs benchmark; Bank spread = spot and conversion rates vs benchmark.</div>' +
      '</div>' +
      '<div class="card"><h2>Posting checks</h2>' +
        (checks.length ? checks.map(function (e) { return exceptionCard(e, false); }).join('') : '<p class="result-ok">All postings match rate × amount; no fee labels need review.</p>') +
        '<div class="ex-meta">Explained ' + vndM(b.explainedVnd) + ' · bank-recorded ' + vndM(b.bankRecordedVnd) + ' · residual ' + fmt.signedM(b.residualVnd) + 'm</div>' +
      '</div>';
  }
  function waterfall(steps) {
    if (!steps.length) return '<p class="muted">No bridge available.</p>';
    // Geometry only: map VND values to % heights on a truncated axis (bottom = lo).
    var vals = [];
    steps.forEach(function (s) { vals.push(s.end); if (s.type === 'delta') vals.push(s.start); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pad = (hi - lo) * 0.25 || Math.abs(hi) * 0.01 || 1;
    lo -= pad; hi += pad;
    function pos(v) { return (v - lo) / (hi - lo) * 100; }
    return '<div class="wf">' + steps.map(function (s, i) {
      var bottom, height, cls;
      if (s.type === 'total') { bottom = 0; height = pos(s.end); cls = 'total'; }
      else {
        bottom = pos(Math.min(s.start, s.end)); height = Math.abs(pos(s.end) - pos(s.start));
        cls = s.vnd > 0 ? 'up' : (s.vnd < 0 ? 'down' : 'zero');
      }
      var val = s.type === 'total' ? vndM(s.vnd) : fmt.signedM(s.vnd) + 'm';
      var link = i < steps.length - 1 ? '<div class="wf-link" style="bottom:' + pos(s.end).toFixed(2) + '%"></div>' : '';
      return '<div class="wf-row ' + s.type + '">' +
        '<div class="wf-track"><div class="wf-bar ' + cls + '" style="bottom:' + bottom.toFixed(2) + '%;height:' + height.toFixed(2) + '%">' +
          '<div class="wf-val">' + val + '</div></div>' + link + '</div>' +
        '<div class="wf-label">' + esc(s.label) + '</div></div>';
    }).join('') + '</div>';
  }

  // ---------------------------------------------------------------- 6 Exceptions
  function exceptionCard(e, compact) {
    var s = slice(), escd = s.escalations[e.id];
    var canSend = state.role === 'ACCOUNTANT' && e.status === 'OPEN' && !escd;
    return '<div class="ex ' + esc(e.severity) + (e.status === 'RESOLVED' ? ' resolved' : '') + '">' +
      '<div class="ex-head">' + badge(e.severity) + '<span class="ex-title">' + esc(e.type) + '</span>' + statusBadge(e.status) +
        (escd ? badge(escd.ackAt ? 'CFO ACKNOWLEDGED' : 'SENT TO CFO', escd.ackAt ? 'ok' : 'ESCALATED') : '') + '</div>' +
      '<div class="ex-meta">' + day(e.day) + (e.usd != null ? ' · ' + usd(e.usd) : '') + (e.vnd != null ? ' · ' + vndM(e.vnd) : '') +
        ' · owner ' + esc(e.owner) + ' · sources ' + esc(e.sourceIds.join(', ')) + '</div>' +
      '<div class="ex-msg">' + esc(e.message) + '</div>' +
      (compact ? '' : '<div class="ex-action">Next step: ' + esc(e.action) + '</div>') +
      (canSend ? '<div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-action="send-exception" data-id="' + esc(e.id) + '">Send to CFO</button></div>' : '') +
      (e.type === 'LIQUIDITY_SHORTFALL' && e.status !== 'RESOLVED' && !e.linkedTo && state.role === 'ACCOUNTANT' && !!OA.handoffPayload(s.data, { choice: s.choice })
        ? '<div class="btn-row"><button type="button" class="btn btn-sm" data-action="open-portal" data-from="shortfall">Request term-change swap on SIM-BANK platform</button></div>' : '') +
      '</div>';
  }
  // Dashboard list row: same content and actions as exceptionCard(e, true), laid out as one compact row.
  function exceptionRow(e) {
    var s = slice(), escd = s.escalations[e.id];
    var canSend = state.role === 'ACCOUNTANT' && e.status === 'OPEN' && !escd;
    var portal = e.type === 'LIQUIDITY_SHORTFALL' && e.status !== 'RESOLVED' && !e.linkedTo && state.role === 'ACCOUNTANT' && !!OA.handoffPayload(s.data, { choice: s.choice });
    var amt = (e.usd != null ? '<div>' + usd(e.usd) + '</div>' : '') + (e.vnd != null ? '<div>' + vndM(e.vnd) + '</div>' : '');
    return '<div class="exrow ' + esc(e.severity) + '">' +
      '<div class="exrow-top">' + badge(e.severity, e.severity + ' sev') + '<span class="ex-title">' + esc(e.type) + '</span>' +
        '<span class="exrow-amt num">' + amt + '</span></div>' +
      '<div class="exrow-sub"><div class="ex-meta">' + day(e.day) + ' · owner ' + esc(e.owner) + ' · sources ' + esc(e.sourceIds.join(', ')) + '</div>' +
        '<span class="exrow-status">' + statusBadge(e.status) + (escd ? badge(escd.ackAt ? 'CFO ACKNOWLEDGED' : 'SENT TO CFO', escd.ackAt ? 'ok' : 'ESCALATED') : '') + '</span></div>' +
      '<div class="ex-msg">' + esc(e.message) + '</div>' +
      (canSend || portal ? '<div class="btn-row">' +
        (canSend ? '<button type="button" class="btn btn-ghost btn-sm" data-action="send-exception" data-id="' + esc(e.id) + '">Send to CFO</button>' : '') +
        (portal ? '<button type="button" class="btn btn-sm" data-action="open-portal" data-from="shortfall">Request term-change swap on SIM-BANK platform</button>' : '') +
        '</div>' : '') +
      '</div>';
  }
  function exceptionsView(a) {
    var open = a.exceptions.filter(isOpen);
    var closed = a.exceptions.filter(function (e) { return !isOpen(e); });
    return '<h1>Exceptions</h1><p class="lede">Raised by the engine from the linked records. Severity: HIGH red, MEDIUM amber, LOW grey.</p>' +
      '<div class="card"><h2>Open (' + open.length + ')</h2>' + (open.length ? open.map(function (e) { return exceptionCard(e, false); }).join('') : '<p class="muted">No open exceptions.</p>') + '</div>' +
      (closed.length ? '<div class="card"><h2>Resolved (' + closed.length + ')</h2>' + closed.map(function (e) { return exceptionCard(e, false); }).join('') + '</div>' : '');
  }

  // ---------------------------------------------------------------- 7 Audit log
  var verifyResult = null;
  function auditView() {
    var log = slice().audit;
    var res = '';
    if (verifyResult) {
      res = verifyResult.ok
        ? '<div class="result-ok">' + esc(verifyResult.label) + ': chain intact – ' + verifyResult.checked + ' entries verified (SHA-256).</div>'
        : '<div class="result-bad">' + esc(verifyResult.label) + ': chain broken at entry #' + verifyResult.brokenAt + ' (' + esc(verifyResult.reason) + ').</div>';
    }
    return '<h1>Audit log</h1><p class="lede">Append-only, SHA-256 hash-chained. Each entry stores the hash of the previous one.</p>' +
      '<div class="card"><div class="card-head"><h2>Entries (' + log.length + ')</h2><div class="btn-row" style="margin:0">' +
        '<button type="button" class="btn" data-action="verify-chain">Verify chain</button>' +
        '<button type="button" class="btn btn-ghost btn-danger" data-action="tamper-demo">Tamper demo (not saved)</button></div></div>' + res +
        '<ol class="timeline">' +
        log.slice().reverse().map(function (r) {
          return '<li class="tl-item"><div class="tl-seq" title="#">#' + r.seq + '</div><div class="tl-body">' +
            '<div class="tl-head"><b class="tl-action">' + esc(r.action) + '</b>' +
              '<span class="tl-time"><span class="tl-k">Timestamp</span> ' + (r.details && r.details.asOfDay != null ? esc(D.decisionStamp(r.details.asOfDay, r.timestamp)) : stamp(r.timestamp) + ' <span class="muted">(synthetic)</span>') + '</span></div>' +
            '<div class="tl-who"><span class="tl-k">Role</span> ' + esc(r.role) + '<span class="tl-k">Actor</span> <span class="mono">' + esc(r.actor) + '</span></div>' +
            '<div class="tl-details"><span class="tl-k">Details</span><code class="mono">' + esc(JSON.stringify(r.details)) + '</code></div>' +
            '<div class="tl-hash"><span class="tl-k">Hash</span> <span class="mono" title="' + esc(r.hash) + '">' + esc(r.hash.slice(0, 12)) + '…</span>' +
              '<span class="tl-k">Prev hash</span> <span class="mono" title="' + esc(r.prevHash) + '">' + esc(r.prevHash.slice(0, 12)) + '…</span></div>' +
            '</div></li>';
        }).join('') + '</ol>' +
        '<div class="note">Known limit: deleting the newest entry cannot be detected without an external anchor (see docs/build-log.md).</div></div>';
  }

  // ---------------------------------------------------------------- 2 Import & mapping
  // Parsing, mapping suggestions, validation and merging all happen in FXImport (pure); this only renders and wires events.
  var IM = window.FXImport;
  var stage = null;          // the file being imported (in memory only)
  var importResult = null;   // message after the last import
  var SOURCES = [
    { kind: 'erp', title: 'ERP AR/AP payment schedule', format: 'CSV', accept: '.csv,text/csv', sample: 'erpCsv', sampleName: 'sample-erp-ar-ap.csv',
      desc: 'Invoices and payment schedules exported from the ERP. Headers may be in Vietnamese or any order: FXShield suggests the mapping.' },
    { kind: 'forward', title: 'Forward confirmations', format: 'JSON', accept: '.json,application/json', sample: 'forwardsJson', sampleName: 'sample-forward-confirmations.json',
      desc: 'Confirmations exported from the banks\' platforms – validation only; the sample adds no hedge. Also accepts a confirmation downloaded from the SIM-BANK platform (.json): it is validated and recorded like one sent back by the platform.' },
    { kind: 'camt', title: 'Bank statement', format: 'ISO 20022 camt.053 XML', accept: '.xml,text/xml,application/xml', sample: 'camt053', sampleName: 'sample-camt053.xml',
      desc: 'End-of-day statement per account (account, currency, booking/value date, amount, credit/debit, reference). Becomes bank postings for matching. The sample follows the CFO\'s chosen path.' }
  ];
  function savedMappings() { if (!state.mappings) state.mappings = {}; return state.mappings; }
  function sourceOf(kind) { return SOURCES.filter(function (x) { return x.kind === kind; })[0]; }

  function handleImportText(kind, text, fileName) {
    importResult = null; confirmResult = null;
    stage = { kind: kind, fileName: fileName, error: null };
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
      // A single confirmation downloaded from the SIM-BANK platform takes the same route as one sent back by the platform.
      var one = null;
      try { one = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch (e) { one = null; }
      if (one && typeof one === 'object' && !Array.isArray(one) && one.simulated === true) {
        stage = null; confirmResult = null;
        handleConfirmation(one, 'file', fileName);
        return;
      }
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
    if (stage.kind === 'erp') {
      stage.validation = IM.validate('erp', IM.applyMapping(stage.parsed, stage.fields), ctx);
    } else if (stage.kind === 'forward') {
      stage.validation = IM.validate('forward', stage.records, ctx);
      // Finance checks from the engine (allocation cap / over-hedge) for each new confirmation.
      stage.engineChecks = {};
      stage.validation.rows.forEach(function (r) {
        if (r.status !== 'VALID') return;
        var x = r.value;
        stage.engineChecks[r.rowNo] = E.validateConfirmation({ id: x.id, entity: x.entity, bank: x.bank, side: x.side, usd: x.usd, rate: x.rate,
          tradeDay: x.tradeDate, valueDay: x.valueDate, obligationId: x.obligationId, authorisedSignatory: x.authorisedSignatory }, d);
      });
    } else {
      stage.validation = IM.validate('bankEntry', stage.records, IM.withStatements(ctx, stage.camt.statements));
    }
  }
  function doImport() {
    var s = slice(), v = stage.validation, r, src = stage.fileName;
    var rejectedRows = v.rows.filter(function (x) { return x.status === 'INVALID'; }).map(function (x) {
      return { row: x.rowNo, codes: x.errors.map(function (e) { return e.code; }) };
    });
    if (stage.kind === 'erp') {
      r = IM.importErp(s.data, v, { timestamp: nowStamp(), source: src, recordedBy: ROLE_LABEL[state.role] });
      s.data = r.data;
      audit('IMPORT_ERP_CSV', { file: src, mappingSignature: stage.signature, rows: v.summary.total, imported: v.summary.valid,
        rejected: v.summary.invalid, rejectedRows: rejectedRows, added: r.added, updated: r.updated, unchanged: r.unchanged,
        scheduleChanges: r.changes.map(function (c) { return { id: c.id, before: c.before, after: c.after }; }) });
      importResult = 'ERP import: ' + v.summary.valid + ' rows imported, ' + v.summary.invalid + ' rejected. ' +
        (r.added.length ? 'Added ' + r.added.join(', ') + '. ' : '') + (r.updated.length ? 'Updated ' + r.updated.join(', ') + '. ' : '') +
        (r.unchanged.length ? 'Unchanged ' + r.unchanged.join(', ') + '. ' : '') +
        (r.changes.length ? 'Schedule change recorded: ' + r.changes.map(function (c) { return c.id; }).join(', ') + '. ' : '');
    } else if (stage.kind === 'forward') {
      r = IM.importForwards(s.data, v);
      s.data = r.data;
      audit('IMPORT_FORWARD_CONFIRMATIONS', { file: src, added: r.added, alreadyRecorded: r.skipped, rejected: r.rejected, rejectedRows: rejectedRows });
      importResult = 'Forward confirmations: ' + (r.added.length ? 'added ' + r.added.join(', ') : 'nothing new') + ', ' + r.skipped +
        ' already recorded, ' + r.rejected + ' rejected. ';
    } else {
      r = IM.importBankStatement(s.data, stage.camt, v);
      s.data = r.data;
      audit('IMPORT_BANK_STATEMENT', { file: src, messageId: stage.camt.messageId, statements: stage.camt.statements.length,
        entries: v.summary.total, postingsAdded: r.added, alreadyRecorded: r.skipped, rejected: r.rejected, rejectedRows: rejectedRows,
        asOfDay: r.data.asOf.day });
      importResult = 'Bank statement: ' + r.added.length + ' postings added, ' + r.skipped + ' entries already recorded, ' + r.rejected + ' rejected.' +
        (r.asOfChanged ? ' As-of moved to Day ' + r.data.asOf.day + ' (statement date). ' : ' ');
    }
    importResult += 'All screens recalculated.';
    stage = null;
  }

  function importView() {
    var html = '<h1>Import &amp; mapping</h1><p class="lede">Load the sample files or your own. Every source goes through the same validation layer ' +
      '(schema, types, currency, entity, duplicates, totals) before anything is imported. Imports are written to the audit log.</p>';
    if (importResult) html += '<div class="result-ok" style="margin-bottom:16px">' + esc(importResult) + '</div>';
    if (confirmResult) html += '<div class="' + (confirmResult.ok ? 'result-ok' : 'result-bad') + '" style="margin-bottom:16px">' + esc(confirmResult.text) + '</div>';
    html += '<div class="grid-3">' + SOURCES.map(function (src) {
      return '<div class="card source' + (stage && stage.kind === src.kind ? ' active' : '') + '"><div class="card-head"><h2>' + esc(src.title) + '</h2>' +
        badge(src.format, 'type') + '</div><p class="muted small">' + esc(src.desc) + '</p><div class="btn-row">' +
        '<button type="button" class="btn btn-sm" data-action="load-sample" data-kind="' + src.kind + '">Load sample</button>' +
        '<label class="btn btn-ghost btn-sm filebtn">Choose file…<input type="file" data-file-kind="' + src.kind + '" accept="' + src.accept + '"></label>' +
        '</div></div>';
    }).join('') + '</div>';
    if (stage) html += stageView();
    var maps = Object.keys(savedMappings());
    html += '<div class="card"><div class="card-head"><h2>Approved mappings remembered</h2>' +
      (maps.length ? '<button type="button" class="btn btn-ghost btn-sm" data-action="forget-mappings">Forget saved mappings</button>' : '') + '</div>' +
      (maps.length ? maps.map(function (k) {
        return '<div class="small"><span class="mono">' + esc(k) + '</span> – approved ' + when(savedMappings()[k].at, savedMappings()[k].day) + '</div>';
      }).join('') : '<p class="muted small">None yet. Approving a mapping stores it in this browser; the same headers are mapped automatically next time.</p>') + '</div>';
    return html;
  }

  function stageView() {
    var src = sourceOf(stage.kind);
    var head = '<div class="card"><div class="card-head"><h2>' + esc(src.title) + ': ' + esc(stage.fileName) + '</h2>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="cancel-import">Cancel</button></div>';
    if (stage.error) return head + '<div class="result-bad">' + esc(stage.error) + '</div></div>';
    var html = head;
    if (stage.kind === 'erp') html += mappingView();
    if (stage.kind === 'camt') html += statementsView();
    if (stage.validation) html += validationView();
    return html + '</div>';
  }

  function mappingView() {
    var sg = stage.suggestion, fields = IM.SCHEMAS.erp.fields;
    var counts = {};
    stage.fields.forEach(function (f) { if (f) counts[f] = (counts[f] || 0) + 1; });
    var dupFields = Object.keys(counts).filter(function (f) { return counts[f] > 1; });
    var missing = IM.missingRequired('erp', stage.fields);
    var rows = sg.columns.map(function (c, i) {
      var f = stage.fields[i], manual = stage.manual[i];
      var options = '<option value="">— ignore —</option>' + fields.map(function (sf) {
        return '<option value="' + sf.field + '"' + (sf.field === f ? ' selected' : '') + '>' + esc(sf.label) + (sf.required ? ' *' : '') + '</option>';
      }).join('');
      var score = c.scores.filter(function (x) { return x.field === f; })[0];
      var conf;
      if (manual) conf = badge('MANUAL', 'info');
      else if (c.source === 'saved') conf = badge('SAVED', 'ok') + (score ? ' <span class="small muted">' + fmt.pct(score.confidence) + '</span>' : '');
      else if (f) conf = confBar(c.confidence) + '<div class="small muted">name ' + fmt.num(score.nameScore, 2) + ' · type ' + fmt.num(score.typeScore, 2) + '</div>';
      else conf = badge('NO CONFIDENT MATCH', 'warn') + '<div class="small muted">best: ' + esc(fieldLabel(c.best.field)) + ' ' + fmt.pct(c.best.confidence) + '</div>';
      return '<tr><td><b>' + esc(c.header) + '</b></td><td class="small">' + c.samples.map(esc).join('<br>') + '</td>' +
        '<td><select data-map-col="' + i + '">' + options + '</select></td><td>' + conf + '</td></tr>';
    }).join('');
    var canApprove = !missing.length && !dupFields.length;
    return '<div class="card-head" style="margin-top:6px"><h3 style="margin:0">AI-assisted mapping (heuristic, human-approved)</h3>' +
      (stage.approved ? badge(stage.savedAt ? 'APPROVED · SAVED MAPPING' : 'APPROVED', 'ok') : badge('NEEDS APPROVAL', 'PENDING')) + '</div>' +
      '<p class="small muted">Each header is scored against each FXShield field: name similarity (lower-case, accents removed, synonyms list) × ' +
      fmt.num(IM.NAME_WEIGHT, 1) + ' + data-type check of the first rows (date, number, currency code, id pattern) × ' + fmt.num(IM.TYPE_WEIGHT, 1) +
      '. Below ' + fmt.pct(IM.CONFIDENT) + ' no field is suggested. Change any field, then approve. Nothing is imported before approval.</p>' +
      '<div class="table-wrap"><table><tr><th>File header</th><th>Sample values</th><th>Maps to FXShield field</th><th>Confidence</th></tr>' + rows + '</table></div>' +
      (missing.length ? '<div class="note">Required fields not mapped: ' + esc(missing.map(fieldLabel).join(', ')) + '</div>' : '') +
      (dupFields.length ? '<div class="note">Mapped more than once: ' + esc(dupFields.map(fieldLabel).join(', ')) + '</div>' : '') +
      (stage.approved ? (stage.savedAt ? '<div class="note">Using your saved mapping approved ' + when(stage.savedAt, stage.savedDay) + '. Change a field to re-approve.</div>' : '')
        : '<div class="btn-row"><button type="button" class="btn" data-action="approve-mapping"' + (canApprove ? '' : ' disabled') + '>Approve mapping</button></div>');
  }
  function fieldLabel(f) { var sf = IM.schemaField(IM.SCHEMAS.erp, f); return sf ? sf.label : f; }
  function confBar(c) {
    var cls = c >= 0.85 ? 'ok' : 'warn';
    return '<div class="conf"><div class="conf-bar ' + cls + '" style="width:' + Math.round(c * 100) + '%"></div></div><b class="small">' + fmt.pct(c) + '</b>';
  }

  function statementsView() {
    var c = stage.camt;
    return '<h3>Statements in file ' + esc(c.messageId || '') + '</h3><div class="table-wrap"><table><tr><th>Statement</th><th>Bank</th><th>Account</th><th>Ccy</th>' +
      '<th>Owner</th><th class="r">Opening</th><th class="r">Closing</th><th class="r">Entries</th></tr>' +
      c.statements.map(function (s) {
        return '<tr><td class="mono">' + esc(s.id) + '</td><td>' + esc(s.bank) + '</td><td class="mono">' + esc(s.account) + '</td><td>' + esc(s.currency) + '</td>' +
          '<td>' + esc(s.owner) + '</td><td class="r">' + (s.openingBalance == null ? '–' : fmt.num(s.openingBalance, 0)) + '</td>' +
          '<td class="r">' + (s.closingBalance == null ? '–' : fmt.num(s.closingBalance, 0)) + '</td><td class="r">' + s.entries.length + '</td></tr>';
      }).join('') + '</table></div>';
  }

  function validationView() {
    var v = stage.validation, sm = v.summary;
    var tot = Object.keys(sm.totals).map(function (k) { return k.toUpperCase() + ' ' + fmt.num(sm.totals[k], 0); }).join(' · ');
    var rows = v.rows.map(function (r) {
      var msgs = r.errors.map(function (e) { return '<div class="err"><b>' + esc(e.code) + '</b> ' + esc(e.message) + '</div>'; })
        .concat(r.warnings.map(function (w) { return '<div class="warn-msg"><b>' + esc(w.code) + '</b> ' + esc(w.message) + '</div>'; }));
      var ec = stage.engineChecks && stage.engineChecks[r.rowNo];
      if (ec && ec.allocation) {
        msgs.push('<div class="small muted">Allocation to ' + esc(r.value.obligationId) + ': ' + usd(ec.allocation.allocatedUsd) + ' of ' + usd(ec.allocation.capUsd) + ' unhedged</div>');
        ec.warnings.forEach(function (w) { msgs.push('<div class="warn-msg"><b>' + esc(w.code) + '</b> ' + esc(w.message) + '</div>'); });
      }
      return '<tr class="' + (r.status === 'INVALID' ? 'row-diff' : '') + '"><td>' + r.rowNo + '</td><td>' + rowSummary(r) + '</td>' +
        '<td>' + badge(r.status === 'SKIP' ? 'ALREADY RECORDED' : r.status, r.status === 'VALID' ? 'ok' : (r.status === 'SKIP' ? 'info' : 'bad')) + '</td>' +
        '<td class="small">' + msgs.join('') + '</td></tr>';
    }).join('');
    var label = stage.kind === 'erp' ? 'rows' : (stage.kind === 'forward' ? 'confirmations' : 'entries');
    return '<h3>Validation</h3><p><b>' + sm.total + '</b> ' + label + ' · <b>' + sm.valid + '</b> valid · <b>' + sm.invalid + '</b> rejected · <b>' +
      sm.skipped + '</b> already recorded' + (tot ? ' · valid totals ' + esc(tot) : '') + '</p>' +
      (v.fileErrors.length ? '<div class="result-bad">' + v.fileErrors.map(function (e) { return esc(e.code + ': ' + e.message); }).join('<br>') + '</div>' : '') +
      '<div class="table-wrap"><table><tr><th>' + (stage.kind === 'erp' ? 'Line' : '#') + '</th><th>Record</th><th>Status</th><th>Checks</th></tr>' + rows + '</table></div>' +
      '<div class="btn-row"><button type="button" class="btn" data-action="do-import"' + (sm.valid ? '' : ' disabled') + '>Import ' + sm.valid + ' valid ' + label +
      (sm.invalid ? ' (' + sm.invalid + ' rejected)' : '') + '</button></div>' +
      (sm.invalid ? '<div class="note">Rejected rows are not imported. Fix them in the source system and import again.</div>' : '');
  }
  function rowSummary(r) {
    var x = r.value, raw = r.raw;
    if (stage.kind === 'erp') {
      return esc(raw.id || '–') + ' · ' + esc(raw.direction || '') + ' · ' + esc(raw.counterparty || '') + ' · due ' +
        (x.dueDate != null ? day(x.dueDate) + ' (' + esc(x.dueDateIso) + ')' : esc(raw.dueDate || '–')) + ' · ' + esc(raw.currency || '') + ' ' + esc(raw.amount || '');
    }
    if (stage.kind === 'forward') {
      return esc(raw.id) + ' · ' + esc(raw.bank) + ' · ' + esc(raw.side) + ' USD ' + esc(raw.usd) + ' @ ' + esc(raw.rate) + ' · ' +
        (x.tradeDate != null ? day(x.tradeDate) : esc(raw.tradeDate)) + ' → ' + (x.valueDate != null ? day(x.valueDate) : esc(raw.valueDate)) + ' · for ' + esc(raw.obligationId);
    }
    return '<span class="mono">' + esc(raw.entryRef) + '</span> · ' + esc(raw.bank) + ' ' + esc(raw.account) + ' · ' + esc(raw.creditDebit) + ' ' +
      esc(raw.currency) + ' ' + esc(raw.amount) + ' · ' + (x.valueDate != null ? day(x.valueDate) : esc(raw.valueDate)) + ' · ref ' + esc(raw.reference) +
      (raw.description ? ' · <span class="muted">' + esc(raw.description) + '</span>' : '');
  }

  // ---------------------------------------------------------------- 4 Bank connections (Open API, simulated)
  // Consent, mocked responses, validation and merging all happen in FXOpenAPI / FXImport / FXEngine (pure).
  var pendingConsent = null;   // consent request shown for approval (in memory only)
  var bankResult = null;       // message after the last feed / revoke
  var portalWin = null;        // the bank platform window FXShield opened (only its messages are accepted)
  var portalNotice = null;     // { url, blocked, product, usd, nearDay, farDay } or { error }
  var confirmResult = null;    // { ok, text } after the last confirmation received

  function feedState() {
    var s = slice();
    if (!s.feedScenario) s.feedScenario = 'AS_SCHEDULED';
    if (!s.feedResponses) s.feedResponses = {};
    return s;
  }
  function banksView(a) {
    var s = feedState(), d = s.data, dayNow = d.asOf.day;
    var html = '<h1>Bank connections (Open API, simulated)</h1><p class="lede">FXShield reads consented, read-only data from the banks\' Open APIs ' +
      '(simulated). It never holds bank credentials, never initiates payments and never sends orders: dealing happens inside the bank\'s own channel.</p>';
    if (bankResult) html += '<div class="result-ok" style="margin-bottom:16px">' + esc(bankResult) + '</div>';
    if (pendingConsent) html += consentCard(pendingConsent);
    var rows = D.BANKS.map(function (bank) {
      var c = (d.consents || {})[bank], st = OA.consentStatus(c, dayNow), f = (d.feeds || {})[bank];
      var actions = st === 'CONNECTED'
        ? '<button type="button" class="btn btn-sm" data-action="refresh-feed" data-bank="' + bank + '">Refresh feed</button> ' +
          '<button type="button" class="btn btn-ghost btn-sm btn-danger" data-action="revoke-bank" data-bank="' + bank + '">Revoke</button>'
        : '<button type="button" class="btn btn-sm" data-action="connect-bank" data-bank="' + bank + '">Connect</button>';
      return '<tr><td><b>' + esc(bank) + '</b></td><td>' + statusBadge(st) + '</td><td class="mono">' + esc(c ? c.consentId : '–') + '</td>' +
        '<td class="small">' + (c ? esc(c.scopes.length + ' read-only scopes') : '–') + '</td>' +
        '<td>' + (c ? day(c.expiresDay) + ' <span class="muted small">(' + esc(D.dayDate(c.expiresDay)) + ')</span>' : '–') + '</td>' +
        '<td class="small">' + (f ? 'Through ' + day(f.observedThroughDay) + ' · ' + f.transactions + ' transactions' + (f.scenario !== 'AS_SCHEDULED' ? ' · ' + badge('TEST SCENARIO', 'warn') : '') : '–') + '</td>' +
        '<td>' + actions + '</td></tr>';
    }).join('');
    html += '<div class="card"><div class="card-head"><h2>Partner banks</h2><span class="muted small">Status: Not connected / Connected / Revoked / Expired</span></div>' +
      '<div class="table-wrap"><table><tr><th>Bank</th><th>Status</th><th>Consent</th><th>Scopes</th><th>Expires</th><th>Last feed</th><th></th></tr>' + rows + '</table></div>' +
      '<label class="field" style="max-width:520px;margin-top:10px">Feed scenario for the next Connect / Refresh (synthetic)<select id="sel-feed-scenario">' +
        OA.FEED_SCENARIOS.map(function (x) { return '<option value="' + x.id + '"' + (x.id === s.feedScenario ? ' selected' : '') + '>' + esc(x.label) + '</option>'; }).join('') +
      '</select></label>' +
      '<div class="note">The feed follows the settlement path, like the statement sample. While the Day-60 mismatch has no path, the banks show the as-of-day picture ' +
      '(balances only). Once a path is chosen (or the dataset is already settled), they show Day 60–75 activity up to Day 76. After the CFO decides, click Refresh feed. ' +
      'Every response passes the same validation layer as file imports.</div></div>';
    html += balancesCard(d) + receiptsCard(d) + feedChecksCard(a, s) + quotesCard(d) + bankPlatformCard();
    return html;
  }
  function consentCard(c) {
    return '<div class="modal-backdrop" aria-hidden="true"></div><div class="card consent" role="dialog" aria-modal="true" aria-label="Consent request"><div class="card-head"><h2>Consent request – ' + esc(c.bank) + '</h2>' + badge('READ-ONLY', 'info') + '</div>' +
      '<p>FXShield asks ' + esc(c.bank) + ' for access to ' + esc(c.entity) + '\'s data. You approve inside the bank\'s own app (simulated); ' +
      'FXShield only receives the consent id and never sees your bank sign-in details.</p>' +
      '<ul class="scopes">' + OA.SCOPES.map(function (x) { return '<li>' + esc(x.label) + '</li>'; }).join('') + '</ul>' +
      '<p><b>read-only – no payment initiation</b> · Expires ' + day(c.expiresDay) + ' (' + esc(D.dayDate(c.expiresDay)) + '), ' + OA.CONSENT_DAYS +
      ' days from ' + day(c.requestedDay) + ' · consent id <span class="mono">' + esc(c.consentId) + '</span></p>' +
      '<div class="note">Scopes modelled on the basic Open API service catalogue of Circular 64/2024/TT-NHNN. You can revoke at any time; revoking deletes this bank\'s data from FXShield.</div>' +
      '<div class="btn-row"><button type="button" class="btn" data-action="approve-consent">Approve</button>' +
      '<button type="button" class="btn btn-ghost" data-action="cancel-consent">Cancel</button></div></div>';
  }
  function balancesCard(d) {
    var b = OA.balances(d), fed = d.feeds || {};
    var missing = D.BANKS.filter(function (x) { return !fed[x]; });
    return '<div class="card"><div class="card-head"><h2>Balances across banks</h2><span class="muted small">From connected feeds; used as opening balances for the USD ladder</span></div>' +
      (b.rows.length ? '<div class="table-wrap"><table><tr><th>Bank</th><th>Account</th><th>Ccy</th><th class="r">Balance</th><th>As of</th></tr>' +
        b.rows.map(function (r) {
          return '<tr><td>' + esc(r.bank) + '</td><td class="mono">' + esc(r.accountId) + '</td><td>' + esc(r.currency) + '</td>' +
            '<td class="r">' + (r.currency === 'USD' ? usd(r.balance) : vndM(r.balance)) + '</td><td>' + day(r.balanceDay) + '</td></tr>';
        }).join('') +
        '<tr class="total"><td colspan="3"><b>Total</b></td><td class="r"><b>' + usd(b.totals.USD) + '<br>' + vndM(b.totals.VND) + '</b></td><td></td></tr></table></div>'
        : '<p class="muted">No bank connected yet.</p>') +
      (missing.length ? '<div class="note">Not connected: ' + esc(missing.join(', ')) + ' – the ladder uses the ERP balance for ' + (missing.length > 1 ? 'these banks' : 'this bank') + '.</div>' : '') + '</div>';
  }
  function receiptsCard(d) {
    var rm = E.receiptMatches(d);
    return '<div class="card"><div class="card-head"><h2>Receivable matching</h2><span class="muted small">Scheduled USD receipts vs bank transactions (reference = invoice)</span></div>' +
      '<div class="table-wrap"><table><tr><th>Schedule line</th><th>Invoice</th><th>Bank</th><th>Due</th><th class="r">Expected</th><th class="r">Received</th><th>Status</th><th>Bank data through</th><th>Postings</th></tr>' +
      rm.map(function (r) {
        return '<tr class="' + (r.status === 'MISSING' ? 'row-diff' : '') + '"><td class="mono">' + esc(r.scheduleId) + '</td><td>' + esc(r.obligationId) + '</td><td>' + esc(r.bank || 'any') + '</td>' +
          '<td>' + day(r.day) + '</td><td class="r">' + usd(r.usd) + '</td><td class="r">' + usd(r.receivedUsd) + '</td><td>' + statusBadge(r.status) + '</td>' +
          '<td>' + day(r.observedThroughDay) + '</td><td class="mono small">' + esc(r.postingIds.join(', ') || '–') + '</td></tr>';
      }).join('') + '</table></div>' +
      '<div class="note">MISSING = due on or before the last day the bank data covers and not received → EXPECTED_RECEIPT_MISSING (HIGH). NOT_DUE = after that day. NOT_OBSERVED = no data from the receiving bank.</div></div>';
  }
  function feedChecksCard(a, s) {
    var banks = Object.keys(s.data.feeds || {}).filter(function (b) { return s.feedResponses[b]; });
    if (!banks.length) return '';
    if (!a.settlement || !a.settlement.ok) {
      return '<div class="card"><h2>Posting checks on the feed</h2><p class="muted">Posting checks need a settlement path: the CFO chooses Path A or Path B on the Dashboard.</p></div>';
    }
    var rows = [];
    banks.forEach(function (b) { rows = rows.concat(OA.feedPostingChecks(a.settlement, s.feedResponses[b])); });
    var ex = a.exceptions.filter(function (e) {
      return (e.type === 'POSTING_DIFFERENCE' || e.type === 'FEE_REVIEW' || e.type === 'SWAP_POSTED_WITHOUT_CONFIRMATION') && banks.indexOf(e.bank) >= 0;
    });
    return '<div class="card"><div class="card-head"><h2>Posting checks on the feed</h2><span class="muted small">VND posted in the feed vs rate × amount</span></div>' +
      (rows.length ? '<div class="table-wrap"><table><tr><th>Ref</th><th>Bank</th><th>Day</th><th class="r">USD</th><th class="r">Rate</th><th class="r">Expected VND</th><th class="r">Feed VND</th><th class="r">Diff (m)</th><th>Status</th><th>Bank description</th></tr>' +
        rows.map(function (c) {
          return '<tr class="' + (c.status === 'DIFFERENCE' ? 'row-diff' : '') + '"><td class="mono">' + esc(c.ref) + '</td><td>' + esc(c.bank) + '</td><td>' + day(c.day) + '</td>' +
            '<td class="r">' + (c.usd ? usd(c.usd) : '–') + '</td><td class="r">' + rate(c.rate) + '</td><td class="r">' + vndM(c.expectedVnd) + '</td>' +
            '<td class="r">' + (c.postedVnd == null ? 'Missing' : vndM(c.postedVnd)) + '</td><td class="r">' + (c.diffVnd == null ? '–' : fmt.signedM(c.diffVnd)) + '</td>' +
            '<td>' + badge(c.status) + '</td><td class="small">' + esc(c.description || '') + '</td></tr>';
        }).join('') + '</table></div>' : '<p class="muted">The feed has no settlement legs yet.</p>') +
      ex.map(function (e) { return exceptionCard(e, true); }).join('') + '</div>';
  }
  function quotesCard(d) {
    var q = (d.rates || []).filter(function (r) { return r.use === 'api_quote'; });
    if (!q.length) return '';
    return '<div class="card"><h2>FX rate quotes (Open API rate query)</h2><div class="table-wrap"><table><tr><th>Quote</th><th>Bank</th><th>Type</th><th>For</th><th class="r">Rate</th><th>Value day</th><th>Timestamp</th></tr>' +
      q.map(function (r) {
        return '<tr><td class="mono">' + esc(r.id) + '</td><td>' + esc(r.bank) + '</td><td>' + badge(r.type.replace(/_/g, ' '), 'type') + '</td><td>' + esc(r.quotedUse || '') + '</td>' +
          '<td class="r">' + rate(r.rate) + '</td><td>' + day(r.day) + '</td><td class="small">' + stamp(r.timestamp) + '</td></tr>';
      }).join('') + '</table></div><div class="note">Quotes are information only; FXShield does not deal on them.</div></div>';
  }

  // ---------------------------------------------------------------- bank platform hand-off (separate window) + confirmations
  function bankPlatformCard() {
    var s = slice(), p = OA.handoffPayload(s.data, { choice: s.choice }), swaps = s.data.swapConfirmations || [];
    return '<div class="card"><div class="card-head"><h2>Bank platform (simulated) and confirmations</h2>' + badge('SIMULATED', 'warn') + '</div>' +
      '<p class="small">Deals are made on the bank\'s own platform (bank-portal.html, simulated). FXShield sends a deal request, then validates the confirmation that comes back ' +
      '(signatory, tenor, rates, duplicates) before recording it.</p>' +
      (p ? '<div class="btn-row"><button type="button" class="btn" data-action="open-portal" data-from="' + (state.role === 'CFO' ? 'cfo' : 'banks') + '">Open SIM-BANK platform</button>' +
        '<span class="muted small">Request: term-change swap ' + usd(p.usd) + ', ' + day(p.nearDay) + ' → ' + day(p.farDay) + ' for ' + esc(p.obligationId) + '</span></div>'
        : '<p class="muted small">Nothing to request: the bank platform is opened only for an open maturity mismatch (term-change swap).</p>') +
      '<div class="note">Main path: the bank platform sends the confirmation straight back to FXShield (stands in for the bank\'s API). Fallback: in the bank platform click ' +
      '"Download confirmation (.json)"; the Treasury accountant imports that file on the Import &amp; mapping screen → Forward confirmations. Both routes run the same checks.</div>' +
      (confirmResult ? '<div class="' + (confirmResult.ok ? 'result-ok' : 'result-bad') + '" style="margin-top:10px">' + esc(confirmResult.text) + '</div>' : '') +
      (swaps.length ? '<h3>Recorded confirmations</h3><div class="table-wrap"><table><tr><th>ID</th><th>Product</th><th>Bank</th><th>Dealer ref</th><th class="r">USD</th><th>Dates</th><th>Rates</th><th>Signatory</th></tr>' +
        swaps.map(function (c) {
          return '<tr><td class="mono">' + esc(c.id) + '</td><td>Term-change swap</td><td>' + esc(c.bank) + '</td><td class="mono">' + esc(c.dealerRef) + '</td><td class="r">' + usd(c.usd) + '</td>' +
            '<td>' + day(c.nearDay) + ' → ' + day(c.farDay) + '</td><td>' + rate(c.nearRate) + ' / ' + rate(c.farRate) + '</td><td class="small">' + esc(c.authorisedSignatory) + '</td></tr>';
        }).join('') + '</table></div>' : '') +
      '</div>';
  }
  function portalNoticeHtml() {
    if (!portalNotice) return '';
    if (portalNotice.error) return '<div class="note portal-note">' + esc(portalNotice.error) + '</div>';
    var what = 'term-change swap ' + usd(portalNotice.usd) + ', ' + day(portalNotice.nearDay) + ' → ' + day(portalNotice.farDay);
    var dismiss = ' <button type="button" class="btn btn-ghost btn-sm" data-action="dismiss-notice">Dismiss</button>';
    if (portalNotice.blocked) {
      return '<div class="card portal-note blocked"><b>Pop-up blocked.</b> The browser did not open the SIM-BANK platform window (' + esc(what) + '). ' +
        'Allow pop-ups for this page and click again, or open it with this link: <a href="' + esc(portalNotice.url) + '" target="_blank">Open SIM-BANK platform (' + esc(portalNotice.url) + ')</a>. ' +
        'A window opened from the link cannot send the confirmation back automatically: in the bank platform click "Download confirmation (.json)", then ' +
        (state.role === 'CFO' ? 'the Treasury accountant imports the file' : 'import the file') + ' on the Import &amp; mapping screen → Forward confirmations (Choose file…). ' +
        'It runs the same validation as a confirmation sent back by the platform.' + dismiss + '</div>';
    }
    return '<div class="card portal-note">SIM-BANK platform opened in a separate window: ' + esc(what) + '. When you confirm the deal there, the confirmation comes back here and is validated. ' +
      'If nothing arrives (some browsers block messages between file:// pages), click "Download confirmation (.json)" in the bank window and import the file on the ' +
      'Import &amp; mapping screen → Forward confirmations.' + dismiss + '</div>';
  }
  function openPortal(from) {
    var s = slice(), p = OA.handoffPayload(s.data, { choice: s.choice });
    if (!p) { portalNotice = { error: 'Nothing to request from the bank: there is no open maturity mismatch.' }; return; }
    var url = OA.buildHandoffUrl(p), w = null;
    try { w = window.open(url, 'simbank-platform'); } catch (e) { w = null; }
    portalWin = w || null;
    portalNotice = { url: url, blocked: !w, product: p.product, usd: p.usd, nearDay: p.nearDay, farDay: p.farDay };
    audit('BANK_PLATFORM_OPENED', { from: from, product: p.product, obligationId: p.obligationId, bank: p.bank, usd: p.usd,
      nearDay: p.nearDay, farDay: p.farDay, popupBlocked: !w });
  }
  // channel: 'postMessage' (bank platform window) or 'file' (confirmation downloaded from the platform, imported on screen 2).
  function handleConfirmation(raw, channel, fileName) {
    var s = slice();
    var parsed = OA.parseConfirmationPayload(raw);
    if (!parsed.ok) {
      confirmResult = { ok: false, text: 'Confirmation rejected: ' + parsed.error };
      audit('CONFIRMATION_REJECTED', { channel: channel, file: fileName || null, reason: 'SHAPE', message: parsed.error });
      return;
    }
    var c = parsed.confirmation;
    var r = OA.applyConfirmation(s.data, c, { choice: s.choice });
    if (!r.ok) {
      var errs = r.validation && r.error === 'INVALID' ? r.validation.errors : [{ code: r.error, message: r.message }];
      confirmResult = { ok: false, text: 'Confirmation ' + c.id + ' rejected: ' + errs.map(function (e) { return e.code + ' – ' + e.message; }).join(' ') };
      audit('CONFIRMATION_REJECTED', { channel: channel, file: fileName || null, id: c.id, product: c.product, dealerRef: c.dealerRef, codes: errs.map(function (e) { return e.code; }) });
      return;
    }
    s.data = r.data;
    audit('CONFIRMATION_RECEIVED', { channel: channel, file: fileName || null, id: c.id, product: c.product, dealerRef: c.dealerRef, bank: c.bank, usd: c.usd,
      nearDay: c.nearDay, farDay: c.farDay, rates: [c.nearRate, c.farRate],
      signatory: c.authorisedSignatory, warnings: r.validation.warnings.map(function (w) { return w.code; }) });
    if (r.choice && r.choice !== s.choice) {
      s.choice = r.choice; s.choiceAt = nowStamp(); s.choiceDay = s.data.asOf.day;
      audit('MATURITY_PATH_SET_BY_CONFIRMATION', { path: r.choice, id: c.id });
    }
    if (r.relink) audit('MISMATCH_CLEARED', { id: c.id, obligationId: c.obligationId, relink: r.relink });
    var warn = r.validation.warnings.map(function (w) { return w.code + ' – ' + w.message; }).join(' ');
    confirmResult = { ok: true, text: 'Confirmation ' + c.id + ' validated and recorded' +
      (r.relink ? ': USD ' + fmt.num(r.relink.usd, 0) + ' re-linked from Day ' + r.relink.fromDay + ' to Day ' + r.relink.toDay + ', mismatch cleared.' : '.') +
      (warn ? ' ' + warn : '') + ' All screens recalculated.' };
    portalNotice = null;
  }
  function pullFeed(s, consent) {
    var resp = OA.mockApiResponse(s.data, consent, { path: E.resolvePath(s.data, s.choice), scenario: s.feedScenario });
    var r = OA.applyFeed(s.data, consent, resp, { banks: D.BANKS });
    s.data = r.data;
    s.feedResponses[consent.bank] = resp;
    audit('OPEN_API_FEED_RECEIVED', { bank: consent.bank, consentId: consent.consentId, throughDay: resp.throughDay, scenario: resp.scenario,
      transactions: r.validation.entries.summary.total, postingsAdded: r.added, alreadyRecorded: r.skipped, rejected: r.rejected, quotes: r.quotesAdded,
      errors: r.validation.errors.map(function (e) { return e.code; }) });
    bankResult = consent.bank + ' feed: ' + r.validation.entries.summary.total + ' transactions (' + r.added.length + ' new postings, ' + r.skipped +
      ' already recorded, ' + r.rejected + ' rejected), ' + r.validation.accounts.summary.valid + ' balances, ' + r.quotesAdded + ' rate quotes.' +
      (r.asOfChanged ? ' As-of moved to Day ' + r.data.asOf.day + '.' : '') + ' All screens recalculated.';
  }

  // ---------------------------------------------------------------- chat drawer "Ask FXShield" (answers come from FXChat)
  // History lives in memory only; it is cleared when the dataset changes and on Reset. The drawer is rebuilt only when
  // it opens, a message is added, or the dataset/role/Reset changes it; per-message toggles update that message only.
  var chat = { open: false, log: [] };
  function chatState() {
    var s = slice();
    return { data: s.data, choice: s.choice, bands: D.stressBands, audit: s.audit, calcOpts: calcOpts(s.calc),
      savedMappings: Object.keys(state.mappings || {}).length };
  }
  function lastContext() {
    var m = chat.log[chat.log.length - 1];
    return m ? m.r.context : null;
  }
  // force: a "Did you mean" pick { intent, ctx } re-asks the same question with that intent.
  function chatAsk(q, force) {
    q = String(q || '').trim();
    if (!q) return;
    var ctx = force ? force.ctx : lastContext();
    var r = CH.answer(q, chatState(), ctx, force ? { forceIntent: force.intent } : null);
    if (r.intent === 'guardrail') audit('CHAT_GUARDRAIL', { question: q, category: r.guardrail });
    chat.log.push({ q: q, r: r, ctx: ctx, how: false, more: false });
  }
  function screenOf(id) { return SCREENS.filter(function (x) { return x.id === id; })[0]; }
  function chatMessageInner(m, i) {
    var r = m.r, sc = r.linkScreen ? screenOf(r.linkScreen) : null, btns = [];
    if (r.intent === 'clarify') {
      btns = r.choices.map(function (c) {
        return '<button type="button" class="chip" data-action="chat-pick" data-i="' + i + '" data-intent="' + esc(c.intent) + '">' + esc(c.label) + '</button>';
      });
    }
    if (r.detail) btns.push('<button type="button" class="btn btn-ghost btn-sm" data-action="chat-more" data-i="' + i + '">' + (m.more ? 'Less detail' : 'More detail') + '</button>');
    if (sc) {
      btns.push(canSee(sc.id)
        ? '<button type="button" class="btn btn-ghost btn-sm" data-action="chat-go" data-screen="' + sc.id + '">Go to ' + esc(sc.label) + '</button>'
        : '<span class="muted small">Details are on the ' + esc(sc.label) + ' screen (Treasury accountant).</span>');
    }
    btns.push('<button type="button" class="btn btn-ghost btn-sm" data-action="chat-how" data-i="' + i + '">' + (m.how ? 'Hide' : 'Show') + ' how I understood this</button>');
    var how = m.how ? '<div class="chat-how small">Intent: ' + esc(r.intent) + ' · score ' + esc(r.score) + ' · question type: ' + esc(r.qtype) +
      (r.followUp ? ' · follow-up of the previous question' : '') +
      (r.guardrail ? ' · guardrail: ' + esc(r.guardrail) : '') +
      ' · entities: ' + esc(['days', 'codes', 'banks', 'refs', 'terms', 'concepts'].filter(function (k) { return r.entities[k] && r.entities[k].length; })
        .map(function (k) { return k + ' ' + r.entities[k].join(', '); }).join('; ') || 'none') +
      (r.corrections.length ? ' · typo fixes: ' + esc(r.corrections.map(function (c) { return c.from + ' → ' + c.to; }).join(', ')) : '') +
      ' · top intents: ' + esc(r.ranked.map(function (x) { return x.intent + ' ' + x.score; }).join(', ')) + '</div>' : '';
    return '<div class="chat-q">' + esc(m.q) + '</div>' +
      '<div class="chat-a' + (r.intent === 'guardrail' ? ' guard' : '') + '">' + esc(r.text) +
      (r.sources && r.sources.length ? '<div class="chat-src">' + r.sources.map(function (x) { return '<span class="src-chip">' + esc(x) + '</span>'; }).join('') + '</div>' : '') +
      (m.more && r.detail ? '<div class="chat-detail small">' + esc(r.detail).replace(/\n/g, '<br>') + '</div>' : '') +
      '<div class="btn-row">' + btns.join('') + '</div>' + how + '</div>';
  }
  function renderChat(scrollToEnd) {
    var box = document.getElementById('chat');
    if (!box) return;
    if (!chat.open) {
      box.innerHTML = '<button type="button" class="chat-fab" data-action="chat-toggle">Ask FXShield</button>';
      return;
    }
    var input = document.getElementById('chat-input'), typed = input ? input.value : '';
    var log0 = document.getElementById('chat-log'), keep = log0 ? log0.scrollTop : 0;
    box.innerHTML = '<div class="chat-drawer" role="dialog" aria-label="Ask FXShield">' +
      '<div class="chat-head"><b>Ask FXShield</b><button type="button" class="btn btn-ghost btn-sm" data-action="chat-toggle">Close</button></div>' +
      '<div class="chat-note small">Offline assistant: explains this company\'s FXShield numbers. It gives no advice and makes no decisions.</div>' +
      '<div class="chat-chips">' + CH.CHIPS.map(function (q) {
        return '<button type="button" class="chip" data-action="chat-chip" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div>' +
      '<div class="chat-log" id="chat-log">' + (chat.log.length ? chat.log.map(function (m, i) {
        return '<div class="chat-msg" id="chat-msg-' + i + '">' + chatMessageInner(m, i) + '</div>'; }).join('')
        : '<p class="muted small">Ask about exposure, the USD gap, the variance bridge, exception codes, payment-delay options, bank consent, terms or a screen.</p>') + '</div>' +
      '<div class="chat-input-row"><input type="text" id="chat-input" placeholder="Type a question (English or Vietnamese)" autocomplete="off">' +
      '<button type="button" class="btn btn-sm" data-action="chat-send">Send</button></div></div>';
    input = document.getElementById('chat-input');
    if (input) input.value = typed;
    var log = document.getElementById('chat-log');
    if (log) log.scrollTop = scrollToEnd ? log.scrollHeight : keep; // jump to the bottom only for a new message
  }
  // Update one message in place (toggles): the drawer is not rebuilt and the scroll position is kept.
  function updateChatMessage(i) {
    var m = chat.log[i], node = document.getElementById('chat-msg-' + i), log = document.getElementById('chat-log');
    if (!m || !node) return;
    var keep = log ? log.scrollTop : 0;
    node.innerHTML = chatMessageInner(m, i);
    if (log) log.scrollTop = keep;
  }
  function chatClear() { chat.log = []; }

  // ---------------------------------------------------------------- events
  function act(action, el) {
    if (action === 'role-seg') { setRole(el.getAttribute('data-role')); return; } // sidebar segmented control = same path as #sel-role
    var s = slice(), a, chatRedraw = 0; // 1 = rebuild the drawer, 2 = rebuild and scroll to the new message
    switch (action) {
      case 'nav':
        state.screen = el.getAttribute('data-screen'); verifyResult = null; break;
      case 'reset':
        if (!window.confirm('Reset the demo? All decisions, escalations and audit entries are cleared and the datasets are restored.')) return;
        state = freshState(state.datasetId, state.role, state.screen); // also clears saved mappings
        verifyResult = null; stage = null; importResult = null;
        pendingConsent = null; bankResult = null; portalWin = null; portalNotice = null; confirmResult = null; chatClear(); chatRedraw = 1; break;
      case 'load-sample':
        var srcK = sourceOf(el.getAttribute('data-kind'));
        if (srcK.kind === 'camt') {
          // The statement sample follows the settlement path (CFO choice), or the dataset's own statement.
          var key = D.statementSampleKey(s.data, E.resolvePath(s.data, s.choice));
          if (!key) {
            importResult = null;
            stage = { kind: 'camt', fileName: srcK.sampleName, error: 'Choose a path before loading Day 60–75 statements. ' +
              'The Day-60 maturity mismatch is still open: the CFO chooses Path A or Path B on the Dashboard, and the sample statement then follows that path.' };
            break;
          }
          handleImportText('camt', D.statementXml(s.data, key), 'sample-camt053-' + key.toLowerCase() + '.xml');
        } else {
          handleImportText(srcK.kind, D.samples[srcK.sample], srcK.sampleName);
        }
        break;
      case 'approve-mapping':
        if (!stage || stage.kind !== 'erp') return;
        if (IM.missingRequired('erp', stage.fields).length) return;
        savedMappings()[stage.signature] = { fields: IM.mappingToSaved(stage.parsed.headers, stage.fields), at: nowStamp(), day: asOfDay() };
        audit('MAPPING_APPROVED', { file: stage.fileName, signature: stage.signature, mapping: stage.suggestion.columns.map(function (c, i) {
          return { header: c.header, field: stage.fields[i], confidence: stage.manual[i] ? 'manual' : c.confidence };
        }) });
        stage.approved = true; stage.savedAt = null; runImportValidation(); break;
      case 'do-import':
        if (!stage || !stage.validation || !stage.validation.summary.valid) return;
        if (stage.kind === 'erp' && !stage.approved) return;
        doImport(); break;
      case 'cancel-import':
        stage = null; break;
      case 'forget-mappings':
        state.mappings = {}; break;
      case 'choose-path':
        if (state.role !== 'CFO') return;
        a = view();
        var p = el.getAttribute('data-path'), opt = a.options.paths.filter(function (x) { return x.id === p; })[0];
        s.choice = p; s.choiceAt = nowStamp(); s.choiceDay = s.data.asOf.day;
        audit('MATURITY_PATH_CHOSEN', { path: p, label: PATH_LABEL[p], mismatchUsd: a.options.mismatchUsd, day: a.options.day,
          newReceiptDay: a.options.newReceiptDay, baseVnd: opt ? opt.baseVnd : null });
        if (p === 'B') openPortal('cfo-path-b'); // the swap is requested on the bank's own platform
        break;
      case 'connect-bank':
        var cr = OA.createConsentRequest(s.data, el.getAttribute('data-bank'));
        if (cr.error) return;
        pendingConsent = cr; bankResult = null; break;
      case 'cancel-consent':
        if (pendingConsent) audit('CONSENT_CANCELLED', { bank: pendingConsent.bank, consentId: pendingConsent.consentId });
        pendingConsent = null; break;
      case 'approve-consent':
        if (!pendingConsent) return;
        feedState();
        var granted = OA.approveConsent(pendingConsent, nowStamp());
        pendingConsent = null;
        audit('CONSENT_GRANTED', { bank: granted.bank, consentId: granted.consentId, scopes: granted.scopes, readOnly: true,
          paymentInitiation: false, expiresDay: granted.expiresDay });
        pullFeed(s, granted); break;
      case 'refresh-feed':
        var rc = (s.data.consents || {})[el.getAttribute('data-bank')];
        if (OA.consentStatus(rc, s.data.asOf.day) !== 'CONNECTED') return;
        feedState(); pullFeed(s, rc); break;
      case 'revoke-bank':
        var rb = el.getAttribute('data-bank'), old = (s.data.consents || {})[rb];
        if (!old) return;
        var rv = OA.revokeBank(s.data, rb, nowStamp());
        s.data = rv.data; delete feedState().feedResponses[rb];
        audit('CONSENT_REVOKED', { bank: rb, consentId: old.consentId, removedPostings: rv.removedPostings, removedRates: rv.removedRates,
          removedBalances: rv.removedAccounts });
        bankResult = rb + ' consent revoked: ' + rv.removedPostings + ' postings, ' + rv.removedAccounts + ' balances and ' + rv.removedRates +
          ' rate quotes deleted.' + (rv.asOfChanged ? ' As-of back to Day ' + rv.data.asOf.day + '.' : '') + ' All screens recalculated.';
        break;
      case 'open-portal':
        openPortal(el.getAttribute('data-from') || 'screen'); break;
      case 'dismiss-notice':
        portalNotice = null; break;
      case 'chat-toggle':
        chat.open = !chat.open; renderChat(); return;
      case 'chat-how':
      case 'chat-more':
        var mi = Number(el.getAttribute('data-i')), msg = chat.log[mi];
        if (!msg) return;
        if (action === 'chat-how') msg.how = !msg.how; else msg.more = !msg.more;
        updateChatMessage(mi); return; // no re-render: the scroll position stays where it is
      case 'chat-chip':
        chatAsk(el.getAttribute('data-q')); chatRedraw = 2; break;
      case 'chat-pick':
        var pm = chat.log[Number(el.getAttribute('data-i'))];
        if (!pm || pm.r.intent !== 'clarify') return;
        chatAsk(pm.q, { intent: el.getAttribute('data-intent'), ctx: pm.ctx }); chatRedraw = 2; break;
      case 'chat-send':
        var ci = document.getElementById('chat-input');
        if (!ci || !String(ci.value).trim()) return;
        chatAsk(ci.value); ci.value = ''; chatRedraw = 2; break;
      case 'chat-go':
        var gs = el.getAttribute('data-screen');
        if (!canSee(gs)) return;
        state.screen = gs; verifyResult = null; break;
      case 'send-exception':
        if (state.role !== 'ACCOUNTANT') return;
        a = view();
        var id = el.getAttribute('data-id'), ex = a.exceptions.filter(function (e) { return e.id === id; })[0];
        if (!ex) return;
        s.escalations[id] = { at: nowStamp(), day: s.data.asOf.day };
        audit('EXCEPTION_SENT_TO_CFO', { id: id, type: ex.type, severity: ex.severity, usd: ex.usd, vnd: ex.vnd, day: ex.day });
        break;
      case 'ack-exception':
        if (state.role !== 'CFO') return;
        var eid = el.getAttribute('data-id');
        if (!s.escalations[eid]) return;
        s.escalations[eid].ackAt = nowStamp(); s.escalations[eid].ackDay = s.data.asOf.day;
        audit('EXCEPTION_ACKNOWLEDGED', { id: eid });
        break;
      case 'send-policy':
        if (state.role !== 'ACCOUNTANT' || sentCase(s)) return; // already sent with these inputs
        var r = E.policyCover(E.policyInputs(s.data, calcOpts(s.calc)));
        var pcId = 'PC-' + (s.policyCases.length + 1);
        s.policyCases.push({ id: pcId, calc: clone(s.calc), status: 'PENDING', sentAt: nowStamp(), sentDay: s.data.asOf.day });
        audit('POLICY_CASE_SENT_TO_CFO', { id: pcId, status: r.status, reason: r.reason || null, requiredUsd: r.requiredCoverUsd,
          deliverableUsd: r.deliverableUsd, lossLimitVnd: r.lossLimitVnd, stressedRate: r.stressedRate });
        break;
      case 'policy-decision':
        if (state.role !== 'CFO') return;
        var pid = el.getAttribute('data-id'), dec = el.getAttribute('data-decision');
        var pc = s.policyCases.filter(function (x) { return x.id === pid; })[0];
        if (!pc || pc.status !== 'PENDING') return;
        pc.status = dec; pc.decidedAt = nowStamp(); pc.decidedDay = s.data.asOf.day;
        audit('POLICY_CASE_' + dec, { id: pid });
        break;
      case 'verify-chain':
        var v = E.auditVerify(s.audit);
        verifyResult = { label: 'Saved log', ok: v.ok, checked: v.checked, brokenAt: v.brokenAt, reason: v.reason };
        break;
      case 'tamper-demo':
        var copy = clone(s.audit);
        var target = copy.length > 1 ? 1 : 0;
        copy[target].details = { tampered: true };
        var tv = E.auditVerify(copy);
        verifyResult = { label: 'Tamper demo (copy with entry #' + target + ' edited, nothing saved)', ok: tv.ok, checked: tv.checked, brokenAt: tv.brokenAt, reason: tv.reason };
        break;
      default: return;
    }
    save();
    render();
    if (chatRedraw) renderChat(chatRedraw === 2);
  }

  function setRole(v) { if (!ACCESS[v]) return; state.role = v; verifyResult = null; save(); render(); renderChat(); } // Go links depend on the role
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-action]') : null;
    if (el && !el.disabled) act(el.getAttribute('data-action'), el);
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.id === 'sel-dataset') {
      state.datasetId = t.value; verifyResult = null; stage = null; importResult = null;
      pendingConsent = null; bankResult = null; confirmResult = null; portalNotice = null; chatClear(); save(); render(); renderChat();
    }
    else if (t.getAttribute && t.getAttribute('data-file-kind')) {
      var file = t.files && t.files[0], kind = t.getAttribute('data-file-kind');
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { handleImportText(kind, String(reader.result), file.name); save(); render(); }; // a confirmation file is recorded at once
      reader.onerror = function () { stage = { kind: kind, fileName: file.name, error: 'The file could not be read.' }; render(); };
      reader.readAsText(file);
    }
    else if (t.getAttribute && t.getAttribute('data-map-col') != null) {
      var col = Number(t.getAttribute('data-map-col'));
      stage.fields[col] = t.value || null; stage.manual[col] = true;
      stage.approved = false; stage.savedAt = null; stage.validation = null; render();
    }
    else if (t.id === 'sel-role') setRole(t.value);
    else if (t.id === 'sel-feed-scenario') { feedState().feedScenario = t.value; save(); render(); }
    else if (t.getAttribute && t.getAttribute('data-calc')) {
      slice().calc[t.getAttribute('data-calc')] = t.value; save();
      if (t.getAttribute('data-calc') === 'horizon') render(); else renderCalcResult();
    }
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && ev.target && ev.target.id === 'chat-input') { ev.preventDefault(); act('chat-send', ev.target); }
  });
  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t.tagName === 'INPUT' && t.getAttribute('data-calc')) {
      slice().calc[t.getAttribute('data-calc')] = t.value; save(); renderCalcResult();
    }
  });

  // Confirmations from the bank platform window. Origin is "null" on file://, so the sender is checked by window identity
  // (only the window FXShield opened) and every payload is shape-checked and validated before anything changes.
  window.addEventListener('message', function (ev) {
    if (!portalWin || ev.source !== portalWin) return;
    handleConfirmation(ev.data, 'postMessage');
    save(); render();
  });

  render();
  renderChat();
})();
