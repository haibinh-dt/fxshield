// FXShield case workflow (pure). Classic script: defines window.FXWorkflow. No DOM, no clock, no network.
// One case per maturity mismatch (CASE-<invoice>-D<forward day>). Stages are tracked independently:
//   plan approval (accountant prepares + submits, CFO approves or returns with a reason),
//   bank execution (spot posting for Path A / validated swap confirmation for Path B),
//   settlement (bank data complete) and reconciliation (no material exception open).
// An approval is bound to the material terms (entity, invoice, contract, bank, direction, amount, dates, plan, case
// version) through a SHA-256 hash; if the terms change the approval no longer applies (NEEDS_REVIEW).
// Roles are a client-side simulation for the demo, not authentication.
(function (root) {
  'use strict';
  function E() { return root.FXEngine; }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

  var EVIDENCE = [
    { key: 'originalConfirmation', plans: ['A', 'B'] },
    { key: 'invoice', plans: ['A', 'B'] },
    { key: 'customerNotice', plans: ['A', 'B'] },
    { key: 'revisedSchedule', plans: ['A', 'B'] },
    { key: 'writtenRequest', plans: ['B'] }   // written request to the bank to change the forward's term
  ];
  var MATERIAL_EXCEPTIONS = ['POSTING_DIFFERENCE', 'DUPLICATE_POSTING', 'POSTING_MISSING', 'FEE_REVIEW', 'APPROVAL_UNVERIFIED',
    'SWAP_POSTED_WITHOUT_CONFIRMATION', 'EXPECTED_RECEIPT_MISSING', 'INTERBANK_TRANSFER_REQUIRED'];

  function caseIdFor(m) { return 'CASE-' + m.obligationId + '-D' + m.day; }
  function mismatchFor(d, caseId) {
    return E().computeMismatches(d).filter(function (m) { return caseIdFor(m) === caseId; })[0] || null;
  }
  function openCases(d) { return E().computeMismatches(d).map(function (m) { return { id: caseIdFor(m), mismatch: m }; }); }

  // Material terms of the plan for the current data. null when the mismatch no longer exists.
  function terms(d, caseId, plan) {
    var m = mismatchFor(d, caseId);
    if (!m) return null;
    var t = { entity: d.entity, obligationId: m.obligationId, forwardId: m.forwardId, bank: m.bank, usd: m.usd,
      gapDay: m.day, receiptDay: m.newReceiptDay, plan: plan || null };
    t.direction = plan === 'B' ? 'SWAP_BUY_NEAR_SELL_FAR' : (plan === 'A' ? 'SPOT_BUY_USD' : null);
    return t;
  }
  function hashTerms(t) { return t ? E().sha256(E().canonicalJson(t)) : null; }

  function newCase(caseId) {
    return { id: caseId, version: 0, plan: null, status: 'NOT_STARTED', evidence: {}, notes: [], history: [],
      terms: null, termsHash: null, approvalRef: null, closure: null };
  }
  function stamp(c, stage, ctx, extra) {
    var h = { stage: stage, actor: ctx.actor || null, role: ctx.role || null, at: ctx.at || null, day: ctx.day != null ? ctx.day : null };
    for (var k in (extra || {})) h[k] = extra[k];
    c.history.push(h);
  }
  function deny(code, message) { return { ok: false, error: code, message: message }; }
  function done(c) { return { ok: true, case: c }; }

  // Status after checking the bound terms against today's data.
  function effectiveStatus(c, d) {
    if (!c) return 'NOT_STARTED';
    if (c.status === 'APPROVED' || c.status === 'SUBMITTED') {
      var now = hashTerms(terms(d, c.id, c.plan));
      if (now !== c.termsHash) return 'NEEDS_REVIEW';
    }
    return c.status;
  }
  function requiredEvidence(plan) { return EVIDENCE.filter(function (e) { return e.plans.indexOf(plan) >= 0; }).map(function (e) { return e.key; }); }
  function missingEvidence(c) { return c.plan ? requiredEvidence(c.plan).filter(function (k) { return !c.evidence[k]; }) : []; }
  function editable(c, d) { var st = effectiveStatus(c, d); return st === 'NOT_STARTED' || st === 'DRAFT' || st === 'RETURNED' || st === 'NEEDS_REVIEW'; }

  // ---- actions (each returns { ok, case } or { ok:false, error, message }; the input case is never mutated)
  function prepare(c0, d, plan, ctx) {
    if (ctx.role !== 'ACCOUNTANT') return deny('ROLE', 'Only the treasury accountant prepares a plan.');
    if (plan !== 'A' && plan !== 'B') return deny('PLAN', 'Choose Path A or Path B.');
    var c = clone(c0) || newCase(ctx.caseId);
    if (!mismatchFor(d, c.id)) return deny('NO_CASE', 'There is no open mismatch for this case.');
    if (!editable(c, d)) return deny('LOCKED', 'The plan is ' + effectiveStatus(c, d) + '; it cannot be changed now.');
    c.plan = plan; c.status = 'DRAFT';
    stamp(c, 'PREPARED', ctx, { plan: plan });
    return done(c);
  }
  function setEvidence(c0, d, key, value, ctx) {
    if (ctx.role !== 'ACCOUNTANT') return deny('ROLE', 'Only the treasury accountant records evidence.');
    var c = clone(c0) || newCase(ctx.caseId);
    if (!editable(c, d)) return deny('LOCKED', 'Evidence is locked while the plan is ' + effectiveStatus(c, d) + '.');
    if (!EVIDENCE.some(function (e) { return e.key === key; })) return deny('EVIDENCE', 'Unknown evidence item.');
    c.evidence[key] = !!value;
    return done(c);
  }
  function submit(c0, d, ctx) {
    if (ctx.role !== 'ACCOUNTANT') return deny('ROLE', 'Only the treasury accountant submits a plan.');
    var c = clone(c0);
    if (!c || !c.plan) return deny('PLAN', 'Prepare a plan first.');
    if (!editable(c, d)) return deny('LOCKED', 'The plan is ' + effectiveStatus(c, d) + '.');
    var miss = missingEvidence(c);
    if (miss.length) return deny('EVIDENCE', 'Evidence not yet checked: ' + miss.join(', ') + '.');
    var t = terms(d, c.id, c.plan);
    if (!t) return deny('NO_CASE', 'There is no open mismatch for this case.');
    c.version += 1; c.terms = t; c.termsHash = hashTerms(t); c.status = 'SUBMITTED'; c.approvalRef = null;
    stamp(c, 'SUBMITTED', ctx, { plan: c.plan, version: c.version, termsHash: c.termsHash });
    return done(c);
  }
  function approve(c0, d, ctx) {
    if (ctx.role !== 'CFO') return deny('ROLE', 'Only the CFO approves a plan.');
    var c = clone(c0);
    if (!c || c.status !== 'SUBMITTED') return deny('STATUS', 'Nothing is waiting for approval.');
    if (hashTerms(terms(d, c.id, c.plan)) !== c.termsHash) {
      return deny('TERMS_CHANGED', 'The data changed after submission (amount, dates or contract). The accountant must review and resubmit.');
    }
    c.status = 'APPROVED';
    c.approvalRef = 'APR-' + c.terms.obligationId + '-D' + c.terms.gapDay + '-v' + c.version + '-' + c.termsHash.slice(0, 8);
    stamp(c, 'APPROVED', ctx, { plan: c.plan, version: c.version, termsHash: c.termsHash, approvalRef: c.approvalRef });
    return done(c);
  }
  function returnPlan(c0, d, reason, ctx) {
    if (ctx.role !== 'CFO') return deny('ROLE', 'Only the CFO returns a plan.');
    var c = clone(c0);
    if (!c || c.status !== 'SUBMITTED') return deny('STATUS', 'Nothing is waiting for approval.');
    var r = String(reason == null ? '' : reason).trim();
    if (r.length < 3) return deny('REASON', 'A reason is required to return a plan.');
    c.status = 'RETURNED';
    stamp(c, 'RETURNED', ctx, { plan: c.plan, version: c.version, reason: r });
    return done(c);
  }
  function addNote(c0, text, ctx) {
    var t = String(text == null ? '' : text).trim();
    if (!t) return deny('NOTE', 'The note is empty.');
    var c = clone(c0) || newCase(ctx.caseId);
    c.notes.push({ text: t, actor: ctx.actor, role: ctx.role, at: ctx.at, day: ctx.day });
    return done(c);
  }
  // CFO review after an unapproved bank deal: records what happened; it never turns into a prior approval.
  function postReview(conf, ctx, note) {
    if (ctx.role !== 'CFO') return deny('ROLE', 'Only the CFO reviews a deal made without approval.');
    var r = String(note == null ? '' : note).trim();
    if (r.length < 3) return deny('REASON', 'Record what the review found.');
    return { ok: true, review: { by: ctx.actor, role: ctx.role, at: ctx.at, day: ctx.day, note: r, label: 'Reviewed after execution (not a prior approval)' } };
  }

  // Path the books may project: only an approved plan whose terms still match.
  function approvedPlan(c, d) { return c && effectiveStatus(c, d) === 'APPROVED' ? c.plan : null; }
  function canRequestBank(c, d, role) {
    if (role !== 'ACCOUNTANT') return deny('ROLE', 'The treasury accountant sends the approved request to the bank.');
    var st = effectiveStatus(c, d);
    if (st !== 'APPROVED') return deny('NOT_APPROVED', st === 'NEEDS_REVIEW' ? 'The terms changed after approval: review and resubmit.' : 'The CFO has not approved a plan.');
    if (c.plan !== 'B') return deny('PLAN', 'Path A needs no bank request from FXShield: the spot purchase is made on Day ' + c.terms.gapDay + '.');
    return { ok: true, approvalRef: c.approvalRef, version: c.version };
  }

  // Classify a bank confirmation against the approved plan. Never creates or changes an approval.
  function classifyConfirmation(conf, cases, d) {
    var id = 'CASE-' + conf.obligationId + '-D' + conf.nearDay, c = cases && cases[id];
    var st = effectiveStatus(c, d);
    if (!c || st !== 'APPROVED') return { approval: 'UNVERIFIED', caseId: id, note: !c || st === 'NOT_STARTED' || st === 'DRAFT' ? 'no plan approved by the CFO' : 'plan status ' + st };
    if (c.plan !== 'B') return { approval: 'CONFLICT', caseId: id, note: 'the CFO approved Path ' + c.plan };
    var t = c.terms, diffs = [];
    if (conf.usd !== t.usd) diffs.push('amount');
    if (conf.nearDay !== t.gapDay) diffs.push('near day');
    if (conf.farDay !== t.receiptDay) diffs.push('far day');
    if (conf.bank !== t.bank) diffs.push('bank');
    if (conf.entity !== t.entity) diffs.push('entity');
    if (diffs.length) return { approval: 'CONFLICT', caseId: id, note: 'terms differ from the approval: ' + diffs.join(', ') };
    if (conf.clientRef !== c.approvalRef) return { approval: 'UNVERIFIED', caseId: id, note: 'approval reference missing or different' };
    return { approval: 'VERIFIED', caseId: id, note: c.approvalRef };
  }

  // Independent tracks for one case, from the plan record and the engine's view model.
  function lifecycle(c, d, a) {
    var id = c ? c.id : null, st = effectiveStatus(c, d);
    var exs = (a.exceptions || []).filter(function (e) { return !id || !e.caseId || e.caseId === id; });
    var mism = exs.filter(function (e) { return e.type === 'MATURITY_MISMATCH'; })[0];
    var swaps = (d.swapConfirmations || []).filter(function (s) { return !id || 'CASE-' + s.obligationId + '-D' + s.nearDay === id; });
    var spot = mism ? (d.postings || []).filter(function (p) { return p.ref === 'SPOT-D' + mism.day && p.usd > 0; }) : [];
    var execution = { state: 'PENDING', evidence: [] };
    if (spot.length) execution = { state: 'EXECUTED', path: 'A', evidence: spot.map(function (p) { return p.id; }), day: spot[0].day, bank: spot[0].bank };
    else if (swaps.length) execution = { state: 'CONFIRMED', path: 'B', evidence: swaps.map(function (s) { return s.id; }),
      approval: swaps[0].approval || null, reviewed: !!swaps[0].postReview, signatory: swaps[0].authorisedSignatory, at: swaps[0].confirmedAt || null };
    var s = a.settlement && a.settlement.ok ? a.settlement : null;
    var settlement = { state: !s ? 'NO_PLAN' : (s.outcomeKind === 'ACTUAL' ? 'SETTLED' : (s.outcomeKind === 'PARTIAL' ? 'PARTIAL' : 'NOT_DUE')) };
    var material = (a.exceptions || []).filter(function (e) { return e.status !== 'RESOLVED' && MATERIAL_EXCEPTIONS.indexOf(e.type) >= 0; });
    var recon = { state: settlement.state !== 'SETTLED' ? 'PENDING' : (material.length ? 'OPEN_ITEMS' : 'RECONCILED'),
      openItems: material.map(function (e) { return e.id; }) };
    // A deal made without approval can be closed only after a recorded CFO review (never turned into a prior approval).
    var approvalOk = st === 'APPROVED' || (execution.state !== 'PENDING' && (execution.approval === 'VERIFIED' || execution.reviewed));
    var historicalOnly = mism && mism.status === 'RESOLVED' && !c; // a settled dataset with no plan record in this session
    return {
      caseId: id, approval: { state: st, version: c ? c.version : 0, approvalRef: c ? c.approvalRef : null },
      execution: execution, settlement: settlement, reconciliation: recon,
      resolved: (approvalOk || historicalOnly) && execution.state !== 'PENDING' && recon.state === 'RECONCILED',
      historicalOnly: !!historicalOnly
    };
  }
  function closeCase(c0, d, a, note, ctx) {
    var c = clone(c0);
    if (!c) return deny('NO_CASE', 'No case record.');
    var lc = lifecycle(c, d, a);
    if (!lc.resolved) return deny('NOT_RESOLVED', 'The case cannot be closed: approval, execution, settlement and reconciliation must all be complete.');
    var r = String(note == null ? '' : note).trim();
    if (r.length < 3) return deny('REASON', 'Record why the case is closed.');
    c.closure = { by: ctx.actor, role: ctx.role, at: ctx.at, day: ctx.day, note: r };
    stamp(c, 'CLOSED', ctx, { note: r });
    return done(c);
  }

  var FXWorkflow = {
    EVIDENCE: EVIDENCE, MATERIAL_EXCEPTIONS: MATERIAL_EXCEPTIONS,
    caseIdFor: caseIdFor, openCases: openCases, terms: terms, hashTerms: hashTerms, newCase: newCase,
    effectiveStatus: effectiveStatus, requiredEvidence: requiredEvidence, missingEvidence: missingEvidence, editable: editable,
    prepare: prepare, setEvidence: setEvidence, submit: submit, approve: approve, returnPlan: returnPlan, addNote: addNote,
    postReview: postReview, approvedPlan: approvedPlan, canRequestBank: canRequestBank, classifyConfirmation: classifyConfirmation,
    lifecycle: lifecycle, closeCase: closeCase
  };
  root.FXWorkflow = FXWorkflow;
  if (typeof module !== 'undefined' && module.exports) module.exports = FXWorkflow;
})(typeof globalThis !== 'undefined' ? globalThis : this);
