// FXShield synthetic datasets. ALL DATA IS SYNTHETIC. Banks are fictitious (SIM-BANK-A, SIM-BANK-B).
// Classic script (no modules): defines window.FXData. Pure data, no DOM, no network.
// Synthetic calendar: Day 0 = 1 Jul 2026, times are Vietnam time (+07:00).
// Amounts: USD whole dollars, VND whole dong. Rates are VND per USD.
(function (root) {
  'use strict';

  var BASE_UTC = Date.UTC(2026, 6, 1);
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ts(day, hhmm) {
    var d = new Date(BASE_UTC + day * 86400000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + 'T' + hhmm + ':00+07:00';
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // Synthetic day -> calendar date label, e.g. dayDate(45) = "15 Aug 2026".
  function dayDate(day) {
    var d = new Date(BASE_UTC + day * 86400000);
    return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }
  // localIso = real local time "YYYY-MM-DDThh:mm:ss±hh:mm" (as written by the UI).
  function localHm(localIso) { return String(localIso).slice(11, 16); }
  function decisionStamp(day, localIso) { return 'Day ' + day + ' · ' + dayDate(day) + ' · ' + localHm(localIso) + ' local'; }
  function sentLabel(day, localIso) { return 'Sent to CFO – Day ' + day + ' (' + dayDate(day) + '), ' + localHm(localIso) + ' local'; }

  var ENTITY = 'SYN-GARMENT';

  // Month-end USD/VND move bands, either direction, in percent (typical / bad / severe).
  var stressBands = {
    '1m': { typical: 0.5, bad: 1.9, severe: 4.1 },
    '3m': { typical: 0.9, bad: 3.7, severe: 6.5 },
    '6m': { typical: 1.3, bad: 4.9, severe: 8.2 }
  };

  // Rate types: REFERENCE, LISTED, INDICATIVE_FORWARD, EXECUTABLE_QUOTE, CONTRACT, BUDGET.
  // `use` tells the engine what the rate is for; `day` is the value/effective day;
  // `scenario: true` = a future rate taken from the reference-case path (not yet observed at asOf).
  function rate(id, type, use, value, day, bank, timestamp, source, extra) {
    var r = { id: id, type: type, use: use, pair: 'USD/VND', rate: value, day: day, bank: bank,
      timestamp: timestamp, source: source };
    if (extra) for (var k in extra) r[k] = extra[k];
    return r;
  }

  function inv001(schedule, changeHistory) {
    return {
      id: 'INV-001', entity: ENTITY, type: 'AR_INVOICE', direction: 'RECEIVABLE',
      counterparty: 'SYN-BUYER-01', erpRef: 'ERP-SO-1001', currency: 'USD', usd: 100000,
      issueDay: 0, budgetRate: 25600, budgetRateId: 'R-BUD-001',
      schedule: schedule, changeHistory: changeHistory
    };
  }

  function fwd001() {
    return {
      id: 'FWD-001', entity: ENTITY, bank: 'SIM-BANK-A', side: 'SELL', usd: 60000, rate: 25700,
      tradeDay: 0, valueDay: 60, obligationId: 'INV-001', confirmationRef: 'SIMA-CONF-0001',
      authorisedSignatory: 'SIM-BANK-A authorised signatory 01 (synthetic)', rateId: 'R-CON-001'
    };
  }

  function commonRates() {
    return [
      rate('R-BUD-001', 'BUDGET', 'budget', 25600, 0, null, ts(0, '08:00'), 'FY budget rate (ERP)', { ref: 'INV-001' }),
      rate('R-CON-001', 'CONTRACT', 'contract', 25700, 60, 'SIM-BANK-A', ts(0, '10:30'), 'Forward confirmation SIMA-CONF-0001', { ref: 'FWD-001' })
    ];
  }

  // ---------------------------------------------------------------- REF-DELAY (state as of Day 45)
  function refDelay() {
    return {
      id: 'REF-DELAY', name: 'Reference case – customer delay (as of Day 45)', entity: ENTITY,
      asOf: { day: 45, timestamp: ts(45, '10:00') },
      obligations: [inv001(
        [
          { id: 'INV-001-S1', day: 60, usd: 50000, receivingBank: 'SIM-BANK-A' },
          { id: 'INV-001-S2', day: 75, usd: 50000, receivingBank: 'SIM-BANK-B' }
        ],
        [{
          id: 'CHG-001', day: 45, timestamp: ts(45, '09:10'), source: 'Customer delay notice (synthetic email)',
          recordedBy: 'Treasury accountant',
          before: [{ day: 60, usd: 100000 }],
          after: [{ day: 60, usd: 50000 }, { day: 75, usd: 50000 }]
        }]
      )],
      forwards: [fwd001()],
      usdBalances: [
        { bank: 'SIM-BANK-A', usd: 0, day: 45 },
        { bank: 'SIM-BANK-B', usd: 0, day: 45 }
      ],
      rates: commonRates().concat([
        rate('R-REF-060', 'REFERENCE', 'benchmark', 25300, 60, null, ts(60, '08:30'), 'Synthetic market benchmark', { scenario: true }),
        rate('R-REF-075', 'REFERENCE', 'benchmark', 25250, 75, null, ts(75, '08:30'), 'Synthetic market benchmark', { scenario: true }),
        rate('R-EXQ-060', 'EXECUTABLE_QUOTE', 'spot_buy', 25300, 60, 'SIM-BANK-A', ts(60, '09:00'), 'Spot USD purchase quote', { scenario: true }),
        rate('R-IFW-N060', 'INDICATIVE_FORWARD', 'swap_near', 25300, 60, 'SIM-BANK-A', ts(45, '09:45'), 'Term-change swap quote, near leg (buy USD)'),
        rate('R-IFW-F075', 'INDICATIVE_FORWARD', 'swap_far', 25340, 75, 'SIM-BANK-A', ts(45, '09:45'), 'Term-change swap quote, far leg (sell USD)'),
        rate('R-LST-075', 'LISTED', 'conversion', 25200, 75, 'SIM-BANK-B', ts(75, '08:15'), 'Listed USD buying rate', { scenario: true })
      ]),
      charges: [
        { id: 'FEE-D75', bank: 'SIM-BANK-B', day: 75, vnd: 1000000, description: 'Account service charge' }
      ],
      postings: [],
      settledPath: null
    };
  }

  // ---------------------------------------------------------------- REF0 (no delay, as of Day 45)
  function ref0() {
    return {
      id: 'REF0', name: 'Reference case – no delay (as of Day 45)', entity: ENTITY,
      asOf: { day: 45, timestamp: ts(45, '10:00') },
      obligations: [inv001([{ id: 'INV-001-S1', day: 60, usd: 100000, receivingBank: 'SIM-BANK-A' }], [])],
      forwards: [fwd001()],
      usdBalances: [
        { bank: 'SIM-BANK-A', usd: 0, day: 45 },
        { bank: 'SIM-BANK-B', usd: 0, day: 45 }
      ],
      rates: commonRates().concat([
        rate('R-REF-060', 'REFERENCE', 'benchmark', 25300, 60, null, ts(60, '08:30'), 'Synthetic market benchmark', { scenario: true }),
        rate('R-LST-060', 'LISTED', 'conversion', 25280, 60, 'SIM-BANK-A', ts(60, '08:15'), 'Listed USD buying rate', { scenario: true }),
        // Same Day-75 market path as REF-DELAY (unused while there is no delay; needed if a delay arrives via ERP import)
        rate('R-REF-075', 'REFERENCE', 'benchmark', 25250, 75, null, ts(75, '08:30'), 'Synthetic market benchmark', { scenario: true }),
        rate('R-EXQ-060', 'EXECUTABLE_QUOTE', 'spot_buy', 25300, 60, 'SIM-BANK-A', ts(60, '09:00'), 'Spot USD purchase quote', { scenario: true }),
        rate('R-IFW-N060', 'INDICATIVE_FORWARD', 'swap_near', 25300, 60, 'SIM-BANK-A', ts(45, '09:45'), 'Term-change swap quote, near leg (buy USD)'),
        rate('R-IFW-F075', 'INDICATIVE_FORWARD', 'swap_far', 25340, 75, 'SIM-BANK-A', ts(45, '09:45'), 'Term-change swap quote, far leg (sell USD)'),
        rate('R-LST-075', 'LISTED', 'conversion', 25200, 75, 'SIM-BANK-B', ts(75, '08:15'), 'Listed USD buying rate', { scenario: true })
      ]),
      charges: [
        { id: 'FEE-D60', bank: 'SIM-BANK-A', day: 60, vnd: 1000000, description: 'Account service charge' }
      ],
      postings: [],
      settledPath: null
    };
  }

  // ---------------------------------------------------------------- REF-POSTING (after Day 75, Path A settled)
  function refPosting() {
    var d = refDelay();
    d.id = 'REF-POSTING';
    d.name = 'Reference case – Path A settled, bank posting difference (as of Day 76)';
    d.asOf = { day: 76, timestamp: ts(76, '09:00') };
    d.rates.forEach(function (r) { delete r.scenario; }); // all rates now observed
    d.charges = [{ id: 'FEE-D75', bank: 'SIM-BANK-B', day: 75, vnd: 1000000, description: 'FX conversion fee' }];
    d.settledPath = 'A';
    d.statementSample = 'REF-POSTING'; // its own bank statement (with the posting error)
    // Bank postings (VND + = credit to SYN-GARMENT). `ref` links a posting to a settlement leg or charge id.
    d.postings = [
      { id: 'PST-A-001', bank: 'SIM-BANK-A', day: 60, kind: 'RECEIPT', ref: 'INV-001', usd: 50000, vnd: 0, description: 'Incoming USD remittance INV-001' },
      { id: 'PST-A-002', bank: 'SIM-BANK-A', day: 60, kind: 'FX', ref: 'FWD-001', usd: -60000, rate: 25700, vnd: 1542000000, description: 'Forward settlement SIMA-CONF-0001' },
      { id: 'PST-A-003', bank: 'SIM-BANK-A', day: 60, kind: 'FX', ref: 'SPOT-D60', usd: 10000, rate: 25300, vnd: -253000000, description: 'Spot USD purchase' },
      { id: 'PST-B-001', bank: 'SIM-BANK-B', day: 75, kind: 'RECEIPT', ref: 'INV-001', usd: 50000, vnd: 0, description: 'Incoming USD remittance INV-001' },
      { id: 'PST-B-002', bank: 'SIM-BANK-B', day: 75, kind: 'FX', ref: 'CONV-D75', usd: -50000, rate: 25200, vnd: 1259500000, description: 'USD conversion' },
      { id: 'PST-B-003', bank: 'SIM-BANK-B', day: 75, kind: 'CHARGE', ref: 'FEE-D75', usd: 0, vnd: -1000000, description: 'FX conversion fee' }
    ];
    return d;
  }

  // ---------------------------------------------------------------- sample files (strings; no fetch on file://)
  // ERP AR/AP payment schedule export with Vietnamese / odd headers. Row 4 (INV-004) has a deliberate error:
  // currency "UDS" (typo for USD) – the validation layer must catch it.
  var SAMPLE_ERP_CSV = [
    'So HD,Loai CN,KH,Ngay den han,Gia tri USD,Tiền tệ,Tỷ giá KH,Đơn vị,Tổng giá trị HĐ,Ghi chú',
    'INV-001,AR,SYN-BUYER-01,30/08/2026,"50,000",USD,"25,600",SYN-GARMENT,"100,000",Dot 1',
    'INV-001,AR,SYN-BUYER-01,14/09/2026,"50,000",USD,"25,600",SYN-GARMENT,"100,000",Dot 2 - khach bao cham 15 ngay',
    'INV-004,AR,SYN-BUYER-02,30/09/2026,"25,000",UDS,"25,600",SYN-GARMENT,"25,000",Hang mau'
  ].join('\r\n') + '\r\n';

  // Forward confirmations exported from the banks' own platforms (synthetic). Validation demo only – new hedges
  // enter through the bank platform. FWD-001 is already recorded; FWD-003 has a 2-day tenor; FWD-004 has no
  // authorised signatory. Importing this file adds nothing (cover stays 60%).
  var SAMPLE_FORWARDS_JSON = JSON.stringify({
    source: 'SIM-BANK confirmation export (synthetic)',
    generatedAt: '2026-08-15T10:30:00+07:00',
    confirmations: [
      { id: 'FWD-001', entity: 'SYN-GARMENT', bank: 'SIM-BANK-A', side: 'SELL', usd: 60000, rate: 25700,
        tradeDate: '2026-07-01', valueDate: '2026-08-30', obligationId: 'INV-001', confirmationRef: 'SIMA-CONF-0001',
        authorisedSignatory: 'SIM-BANK-A authorised signatory 01 (synthetic)' },
      { id: 'FWD-003', entity: 'SYN-GARMENT', bank: 'SIM-BANK-A', side: 'SELL', usd: 10000, rate: 25420,
        tradeDate: '2026-08-15', valueDate: '2026-08-17', obligationId: 'INV-001', confirmationRef: 'SIMA-CONF-0112',
        authorisedSignatory: 'SIM-BANK-A authorised signatory 02 (synthetic)' },
      { id: 'FWD-004', entity: 'SYN-GARMENT', bank: 'SIM-BANK-B', side: 'SELL', usd: 10000, rate: 25480,
        tradeDate: '2026-08-15', valueDate: '2026-09-21', obligationId: 'INV-001', confirmationRef: 'SIMB-CONF-0107',
        authorisedSignatory: '' }
    ]
  }, null, 2);

  // ISO 20022 camt.053 bank-to-customer statements (USD + VND account at each bank), one sample per settlement path,
  // so the statement always follows the CFO's chosen path. Only the REF-POSTING statement carries the posting error
  // (Day-75 conversion posted at VND 1,259.5m vs 1,260.0m) and the charge labelled "FX conversion fee".
  // The statement data is kept as structured records (STATEMENT_SETS): the camt.053 XML samples and the mocked
  // Open API feed (js/openapi.js) are both generated from the same records, so the two channels always agree.
  function camtEntry(ref, amt, ccy, cd, date, svcrRef, e2e, text) {
    return '      <Ntry>\n' +
      '        <NtryRef>' + ref + '</NtryRef>\n' +
      '        <Amt Ccy="' + ccy + '">' + amt + '</Amt>\n' +
      '        <CdtDbtInd>' + cd + '</CdtDbtInd>\n' +
      '        <Sts><Cd>BOOK</Cd></Sts>\n' +
      '        <BookgDt><Dt>' + date + '</Dt></BookgDt>\n' +
      '        <ValDt><Dt>' + date + '</Dt></ValDt>\n' +
      '        <AcctSvcrRef>' + svcrRef + '</AcctSvcrRef>\n' +
      '        <NtryDtls><TxDtls>\n' +
      '          <Refs><EndToEndId>' + e2e + '</EndToEndId></Refs>\n' +
      '          <RmtInf><Ustrd>' + text + '</Ustrd></RmtInf>\n' +
      '        </TxDtls></NtryDtls>\n' +
      '      </Ntry>\n';
  }
  function camtStmt(s) {
    function bal(code, amt) {
      return '      <Bal><Tp><CdOrPrtry><Cd>' + code + '</Cd></CdOrPrtry></Tp><Amt Ccy="' + s.ccy + '">' + amt +
        '</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>' + s.date + '</Dt></Dt></Bal>\n';
    }
    return '    <Stmt>\n' +
      '      <Id>' + s.id + '</Id>\n' +
      '      <CreDtTm>' + STATEMENT_CREATED + '</CreDtTm>\n' +
      '      <Acct>\n' +
      '        <Id><Othr><Id>' + s.account + '</Id></Othr></Id>\n' +
      '        <Ccy>' + s.ccy + '</Ccy>\n' +
      '        <Ownr><Nm>SYN-GARMENT</Nm></Ownr>\n' +
      '        <Svcr><FinInstnId><Nm>' + s.bank + '</Nm></FinInstnId></Svcr>\n' +
      '      </Acct>\n' +
      bal('OPBD', s.open) + bal('CLBD', s.close) +
      s.entries.map(function (e) { return camtEntry(e.n, e.amt, s.ccy, e.cd, e.date, e.svcrRef, e.ref, e.text); }).join('') +
      '    </Stmt>\n';
  }
  function camtDoc(set) {
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<!-- Synthetic ISO 20022 camt.053 statement. Banks are fictitious. ' + set.comment + ' -->\n' +
      '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">\n' +
      '  <BkToCstmrStmt>\n' +
      '    <GrpHdr><MsgId>' + set.msgId + '</MsgId><CreDtTm>' + set.createdAt + '</CreDtTm></GrpHdr>\n' +
      set.statements.map(camtStmt).join('') + '  </BkToCstmrStmt>\n</Document>\n';
  }
  var STATEMENT_CREATED = '2026-09-15T09:00:00+07:00'; // Day 76, 09:00
  var D60 = '2026-08-30', D75 = '2026-09-14';
  var RCPT = 'Incoming USD remittance INV-001 SYN-BUYER-01', FWDTXT = 'Forward settlement SIMA-CONF-0001';
  // e(n, amount, CRDT|DBIT, date, bank entry ref, end-to-end reference, text)
  function e(n, amt, cd, date, svcrRef, ref, text) { return { n: n, amt: amt, cd: cd, date: date, svcrRef: svcrRef, ref: ref, text: text }; }
  function stmt(id, account, ccy, bank, open, close, date, entries) {
    return { id: id, account: account, ccy: ccy, bank: bank, open: open, close: close, date: date, entries: entries };
  }
  function set(msgId, comment, statements) { return { msgId: msgId, comment: comment, createdAt: STATEMENT_CREATED, statements: statements }; }
  // Path A (spot cover) – Day 75 conversion and fee posted correctly. REF-POSTING variant: conversion 1,259.5m, "FX conversion fee".
  function setPathA(postingError) {
    var convVnd = postingError ? '1259500000.00' : '1260000000.00';
    var closeBVnd = postingError ? '3258500000.00' : '3259000000.00';
    var feeText = postingError ? 'FX conversion fee' : 'Account service charge';
    return set(postingError ? 'SIM-CAMT053-20260915-001' : 'SIM-CAMT053-20260915-A01', postingError ? 'REF-POSTING case.' : 'Path A (spot cover).', [
      stmt('STMT-A-USD-0915', 'SIMA-USD-0001', 'USD', 'SIM-BANK-A', '0.00', '0.00', D75, [
        e('1', '50000.00', 'CRDT', D60, 'SIMA-20260830-0001', 'INV-001', RCPT),
        e('2', '60000.00', 'DBIT', D60, 'SIMA-20260830-0002', 'FWD-001', FWDTXT),
        e('3', '10000.00', 'CRDT', D60, 'SIMA-20260830-0003', 'SPOT-D60', 'Spot USD purchase')]),
      stmt('STMT-A-VND-0915', 'SIMA-VND-0001', 'VND', 'SIM-BANK-A', '5000000000.00', '6289000000.00', D75, [
        e('1', '1542000000.00', 'CRDT', D60, 'SIMA-20260830-0004', 'FWD-001', FWDTXT),
        e('2', '253000000.00', 'DBIT', D60, 'SIMA-20260830-0005', 'SPOT-D60', 'Spot USD purchase')]),
      stmt('STMT-B-USD-0915', 'SIMB-USD-0001', 'USD', 'SIM-BANK-B', '0.00', '0.00', D75, [
        e('1', '50000.00', 'CRDT', D75, 'SIMB-20260914-0001', 'INV-001', RCPT),
        e('2', '50000.00', 'DBIT', D75, 'SIMB-20260914-0002', 'CONV-D75', 'USD conversion 50,000 at 25,200')]),
      stmt('STMT-B-VND-0915', 'SIMB-VND-0001', 'VND', 'SIM-BANK-B', '2000000000.00', closeBVnd, D75, [
        e('1', convVnd, 'CRDT', D75, 'SIMB-20260914-0003', 'CONV-D75', 'USD conversion 50,000 at 25,200'),
        e('2', '1000000.00', 'DBIT', D75, 'SIMB-20260914-0004', 'FEE-D75', feeText)])
    ]);
  }
  // Path B (term-change swap at SIM-BANK-A): near leg buy 10,000 Day 60 at 25,300; far leg sell 10,000 Day 75 at 25,340
  // (funded by a USD 10,000 transfer from SIM-BANK-B); 40,000 converted at SIM-BANK-B Day 75 at 25,200.
  function setPathB() {
    return set('SIM-CAMT053-20260915-B01', 'Path B (term-change swap).', [
      stmt('STMT-A-USD-0915', 'SIMA-USD-0001', 'USD', 'SIM-BANK-A', '0.00', '0.00', D75, [
        e('1', '50000.00', 'CRDT', D60, 'SIMA-20260830-0001', 'INV-001', RCPT),
        e('2', '60000.00', 'DBIT', D60, 'SIMA-20260830-0002', 'FWD-001', FWDTXT),
        e('3', '10000.00', 'CRDT', D60, 'SIMA-20260830-0003', 'SWAP-NEAR-D60', 'FX swap near leg (buy USD)'),
        e('4', '10000.00', 'CRDT', D75, 'SIMA-20260914-0001', 'TRF-D75', 'Transfer from SIM-BANK-B for swap far leg'),
        e('5', '10000.00', 'DBIT', D75, 'SIMA-20260914-0002', 'SWAP-FAR-D75', 'FX swap far leg (sell USD)')]),
      stmt('STMT-A-VND-0915', 'SIMA-VND-0001', 'VND', 'SIM-BANK-A', '5000000000.00', '6542400000.00', D75, [
        e('1', '1542000000.00', 'CRDT', D60, 'SIMA-20260830-0004', 'FWD-001', FWDTXT),
        e('2', '253000000.00', 'DBIT', D60, 'SIMA-20260830-0005', 'SWAP-NEAR-D60', 'FX swap near leg (buy USD)'),
        e('3', '253400000.00', 'CRDT', D75, 'SIMA-20260914-0003', 'SWAP-FAR-D75', 'FX swap far leg (sell USD)')]),
      stmt('STMT-B-USD-0915', 'SIMB-USD-0001', 'USD', 'SIM-BANK-B', '0.00', '0.00', D75, [
        e('1', '50000.00', 'CRDT', D75, 'SIMB-20260914-0001', 'INV-001', RCPT),
        e('2', '10000.00', 'DBIT', D75, 'SIMB-20260914-0002', 'TRF-D75', 'Transfer to SIM-BANK-A for swap far leg'),
        e('3', '40000.00', 'DBIT', D75, 'SIMB-20260914-0003', 'CONV-D75', 'USD conversion 40,000 at 25,200')]),
      stmt('STMT-B-VND-0915', 'SIMB-VND-0001', 'VND', 'SIM-BANK-B', '2000000000.00', '3007000000.00', D75, [
        e('1', '1008000000.00', 'CRDT', D75, 'SIMB-20260914-0004', 'CONV-D75', 'USD conversion 40,000 at 25,200'),
        e('2', '1000000.00', 'DBIT', D75, 'SIMB-20260914-0005', 'FEE-D75', 'Account service charge')])
    ]);
  }
  // REF0 (no delay): 100,000 received Day 60 at SIM-BANK-A, 60,000 delivered on FWD-001, 40,000 converted at 25,280.
  // SIM-BANK-B has no activity: its accounts appear with opening = closing balance.
  function setNoDelay() {
    return set('SIM-CAMT053-20260831-001', 'No delay (REF0).', [
      stmt('STMT-A-USD-0831', 'SIMA-USD-0001', 'USD', 'SIM-BANK-A', '0.00', '0.00', D60, [
        e('1', '100000.00', 'CRDT', D60, 'SIMA-20260830-0001', 'INV-001', RCPT),
        e('2', '60000.00', 'DBIT', D60, 'SIMA-20260830-0002', 'FWD-001', FWDTXT),
        e('3', '40000.00', 'DBIT', D60, 'SIMA-20260830-0003', 'CONV-D60', 'USD conversion 40,000 at 25,280')]),
      stmt('STMT-A-VND-0831', 'SIMA-VND-0001', 'VND', 'SIM-BANK-A', '5000000000.00', '7552200000.00', D60, [
        e('1', '1542000000.00', 'CRDT', D60, 'SIMA-20260830-0004', 'FWD-001', FWDTXT),
        e('2', '1011200000.00', 'CRDT', D60, 'SIMA-20260830-0005', 'CONV-D60', 'USD conversion 40,000 at 25,280'),
        e('3', '1000000.00', 'DBIT', D60, 'SIMA-20260830-0006', 'FEE-D60', 'Account service charge')])
    ]);
  }
  var STATEMENT_SETS = { A: setPathA(false), B: setPathB(), NONE: setNoDelay(), 'REF-POSTING': setPathA(true) };
  // Accounts and opening balances before any Day 60–75 activity (the Day-45 picture every bank feed starts from).
  var ACCOUNTS = [
    { bank: 'SIM-BANK-A', account: 'SIMA-USD-0001', ccy: 'USD', open: '0.00' },
    { bank: 'SIM-BANK-A', account: 'SIMA-VND-0001', ccy: 'VND', open: '5000000000.00' },
    { bank: 'SIM-BANK-B', account: 'SIMB-USD-0001', ccy: 'USD', open: '0.00' },
    { bank: 'SIM-BANK-B', account: 'SIMB-VND-0001', ccy: 'VND', open: '2000000000.00' }
  ];
  var SAMPLE_CAMT053 = {};
  Object.keys(STATEMENT_SETS).forEach(function (k) { SAMPLE_CAMT053[k] = camtDoc(STATEMENT_SETS[k]); });
  // BUG-007: the Path A/B bank data must follow the active dataset. The banks post the charges the dataset expects
  // (`d.charges`): REF-DELAY expects FEE-D75 at SIM-BANK-B (the stored sets, unchanged); REF0 with an imported Day-45
  // change still expects its own FEE-D60 at SIM-BANK-A. Charge entries the dataset does not expect are dropped, missing
  // ones are added to that bank's VND statement, and its closing balance is recomputed (integer VND).
  var SVCR_PREFIX = { 'SIM-BANK-A': 'SIMA', 'SIM-BANK-B': 'SIMB' };
  function amtStr(vnd) { return vnd + '.00'; }
  function amtNum(str) { return Number(String(str).split('.')[0]); }
  function statementSet(d, key) {
    var base = STATEMENT_SETS[key];
    if (!base || (key !== 'A' && key !== 'B') || !d) return base || null;
    var charges = d.charges || [], set = JSON.parse(JSON.stringify(base));
    var isCharge = function (ref) { return /^FEE-/.test(ref); };
    var wanted = {}; charges.forEach(function (c) { wanted[c.id + '|' + c.bank] = c; });
    var present = {}, changed = {};
    set.statements.forEach(function (st) {
      st.entries = st.entries.filter(function (e) {
        if (!isCharge(e.ref)) return true;
        if (wanted[e.ref + '|' + st.bank]) { present[e.ref + '|' + st.bank] = true; return true; }
        changed[st.id] = true; return false;
      });
    });
    charges.forEach(function (c) {
      if (present[c.id + '|' + c.bank]) return;
      var st = set.statements.filter(function (x) { return x.bank === c.bank && x.ccy === 'VND'; })[0];
      if (!st) return;
      var date = ts(c.day, '00:00').slice(0, 10), compact = date.replace(/-/g, ''), prefix = SVCR_PREFIX[c.bank] + '-' + compact + '-';
      var seq = 0;
      set.statements.forEach(function (x) { x.entries.forEach(function (e) {
        if (e.svcrRef.indexOf(prefix) === 0) seq = Math.max(seq, Number(e.svcrRef.slice(prefix.length)));
      }); });
      st.entries.push(e('', amtStr(c.vnd), 'DBIT', date, prefix + String(seq + 1).padStart(4, '0'), c.id, c.description));
      changed[st.id] = true;
    });
    set.statements.forEach(function (st) {
      if (!changed[st.id]) return;
      st.entries.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      st.entries.forEach(function (x, i) { x.n = String(i + 1); });
      st.close = amtStr(st.entries.reduce(function (t, x) { return t + (x.cd === 'DBIT' ? -1 : 1) * amtNum(x.amt); }, amtNum(st.open)));
    });
    return set;
  }
  function statementXml(d, key) { var set = statementSet(d, key); return set ? camtDoc(set) : null; }
  // Which statement sample fits the dataset: its own (REF-POSTING), else the settlement path (null = no path chosen yet).
  function statementSampleKey(d, path) {
    if (d.statementSample) return d.statementSample;
    return path || null;
  }

  var samples = { erpCsv: SAMPLE_ERP_CSV, forwardsJson: SAMPLE_FORWARDS_JSON, camt053: SAMPLE_CAMT053 };

  var FXData = {
    ENTITY: ENTITY,
    BANKS: ['SIM-BANK-A', 'SIM-BANK-B'],
    CALENDAR_BASE_UTC: BASE_UTC,
    samples: samples,
    STATEMENT_SETS: STATEMENT_SETS, ACCOUNTS: ACCOUNTS, STATEMENT_CREATED: STATEMENT_CREATED,
    BANNER: 'Synthetic data – decision support only – no trading, payments or advice',
    statementSampleKey: statementSampleKey, statementSet: statementSet, statementXml: statementXml,
    ts: ts, dayDate: dayDate, decisionStamp: decisionStamp, sentLabel: sentLabel,
    stressBands: stressBands,
    // Factories return a fresh copy each call, so callers can never corrupt the reference data.
    datasets: { 'REF-DELAY': refDelay, 'REF0': ref0, 'REF-POSTING': refPosting }
  };

  root.FXData = FXData;
  if (typeof module !== 'undefined' && module.exports) module.exports = FXData;
})(typeof globalThis !== 'undefined' ? globalThis : this);
