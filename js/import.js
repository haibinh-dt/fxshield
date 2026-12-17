// FXShield import layer: CSV/JSON parsing, ISO 20022 camt.053 parsing (DOMParser), field-mapping suggester,
// one validation layer for every source, and pure merge functions that return a NEW dataset.
// Classic script (no modules): defines window.FXImport. No DOM access except the DOMParser passed in / found on root.
// The mapping suggester is a transparent heuristic (name similarity + data-type sniffing); a human approves it.
(function (root) {
  'use strict';

  var CONFIDENT = 0.6;            // below this a header gets no suggested field
  var NAME_WEIGHT = 0.7, TYPE_WEIGHT = 0.3;
  var SNIFF_ROWS = 5;
  var DAY_MS = 86400000;
  var BASE = (root.FXData && root.FXData.CALENDAR_BASE_UTC) || Date.UTC(2026, 6, 1); // Day 0 = 1 Jul 2026

  // ---------------------------------------------------------------- small helpers
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function isBlank(v) { return v === undefined || v === null || (typeof v === 'string' && v.trim() === ''); }
  function fmtInt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function normaliseName(s) {
    return String(s == null ? '' : s).replace(/[đĐ]/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // ---------------------------------------------------------------- value parsing
  // Amounts: "50,000" / "24,652.8" (US), "1.259.500.000" / "0,5" (VN), "50000.00". Returns a Number or null.
  function parseAmount(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (isBlank(v)) return null;
    var s = String(v).replace(/\s/g, '');
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else if (/^-?\d{1,3}(\.\d{3}){2,}(,\d+)?$/.test(s) || /^-?\d{1,3}\.\d{3},\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    return Number(s);
  }
  // "100.000" or "-1.500" (one dot group of exactly three digits) reads as 100 in US style and as 100,000 in Vietnamese
  // style: it is ambiguous. Validation refuses it until the user confirms the file's number format (ctx.numberFormat).
  function amountAmbiguous(v) { return typeof v === 'string' && /^-?\d{1,3}\.\d{3}$/.test(v.replace(/\s/g, '')); }
  function resolveAmbiguous(v, numberFormat) {
    var s = String(v).replace(/\s/g, '');
    return numberFormat === 'DOT_THOUSANDS' ? Number(s.replace('.', '')) : Number(s);
  }
  // Dates: ISO "2026-09-14" (optionally with time) or Vietnamese day-first "14/09/2026". Returns {iso, day} or null.
  function parseDate(v) {
    if (isBlank(v)) return null;
    var s = String(v).trim(), m, y, mo, d;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
    else return null;
    var t = Date.UTC(y, mo - 1, d), dt = new Date(t);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return { iso: y + '-' + p(mo) + '-' + p(d), day: Math.round((t - BASE) / DAY_MS) };
  }
  var DIRECTION = { ar: 'RECEIVABLE', ap: 'PAYABLE', receivable: 'RECEIVABLE', payable: 'PAYABLE',
    'phai thu': 'RECEIVABLE', 'phai tra': 'PAYABLE', thu: 'RECEIVABLE', tra: 'PAYABLE' };

  // Type sniffers (used for mapping suggestions) and converters (used by validation).
  var TYPES = {
    id: { sniff: function (v) { return /^[A-Za-z]{1,8}[-_\/]?\d{1,10}([-_\/][A-Za-z0-9]+)*$/.test(v.trim()); },
      convert: function (v) { return String(v).trim(); }, label: 'an id such as INV-001' },
    text: { sniff: function (v) { return /[A-Za-zÀ-ỹ]/.test(v) && parseAmount(v) == null && !parseDate(v); },
      convert: function (v) { return String(v).trim(); }, label: 'text' },
    code: { sniff: function (v) { return /^[A-Za-z0-9]+(-[A-Za-z0-9]+)+$/.test(v.trim()); },
      convert: function (v) { return String(v).trim(); }, label: 'a code such as SYN-GARMENT' },
    direction: { sniff: function (v) { return DIRECTION[normaliseName(v)] != null; },
      convert: function (v) { return DIRECTION[normaliseName(v)] || null; }, label: 'AR or AP' },
    date: { sniff: function (v) { return !!parseDate(v); },
      convert: function (v) { var d = parseDate(v); return d ? d.day : null; }, label: 'a date (dd/mm/yyyy or yyyy-mm-dd)' },
    number: { sniff: function (v) { var n = parseAmount(v); return n != null && n > 0; },
      convert: function (v) { var n = parseAmount(v); return n != null && n > 0 ? n : null; }, label: 'a positive amount' },
    balance: { sniff: function (v) { return parseAmount(v) != null; }, // any amount, zero and overdraft included
      convert: function (v) { return parseAmount(v); }, label: 'an amount' },
    rate: { sniff: function (v) { var n = parseAmount(v); return n != null && n >= 1000 && n <= 100000; },
      convert: function (v) { var n = parseAmount(v); return n != null && n >= 1000 && n <= 100000 ? n : null; }, label: 'a USD/VND rate' },
    currency: { sniff: function (v) { return /^[A-Za-z]{3}$/.test(v.trim()); },
      convert: function (v) { var s = String(v).trim().toUpperCase(); return /^[A-Z]{3}$/.test(s) ? s : null; }, label: 'a 3-letter currency code' },
    enum: { sniff: function () { return false; }, convert: function (v, f) {
      var s = String(v).trim().toUpperCase(); return f.values.indexOf(s) >= 0 ? s : null; }, label: 'one of the allowed values' }
  };

  // ---------------------------------------------------------------- schemas (one validation layer for every source)
  var SCHEMAS = {
    erp: {
      label: 'ERP AR/AP payment schedule', key: ['id', 'dueDate'], currencies: ['USD'],
      fields: [
        { field: 'id', label: 'Invoice no.', type: 'id', required: true,
          synonyms: ['invoice no', 'invoice number', 'invoice id', 'document no', 'doc no', 'so hd', 'so hoa don', 'ma hd', 'so chung tu'] },
        { field: 'direction', label: 'AR / AP', type: 'direction', required: true,
          synonyms: ['direction', 'type', 'ar ap', 'loai', 'loai cong no', 'phai thu phai tra'] },
        { field: 'counterparty', label: 'Counterparty', type: 'text', required: true,
          synonyms: ['counterparty', 'customer', 'supplier', 'buyer', 'kh', 'khach hang', 'ncc', 'nha cung cap', 'doi tac'] },
        { field: 'dueDate', label: 'Due date', type: 'date', required: true,
          synonyms: ['due date', 'payment date', 'maturity date', 'ngay den han', 'han thanh toan', 'ngay thanh toan', 'ngay dao han'] },
        { field: 'amount', label: 'Amount (USD)', type: 'number', required: true,
          synonyms: ['amount', 'amount usd', 'usd amount', 'value', 'gia tri', 'gia tri usd', 'so tien', 'so tien usd'] },
        { field: 'currency', label: 'Currency', type: 'currency', required: true,
          synonyms: ['currency', 'ccy', 'cur', 'tien te', 'loai tien', 'ma tien te'] },
        { field: 'budgetRate', label: 'Budget rate', type: 'rate', required: true,
          synonyms: ['budget rate', 'planned rate', 'plan rate', 'ty gia kh', 'ty gia ke hoach', 'ty gia ngan sach'] },
        { field: 'entity', label: 'Entity', type: 'code', required: true, entity: true,
          synonyms: ['entity', 'company', 'legal entity', 'don vi', 'phap nhan', 'cong ty'] },
        { field: 'invoiceTotal', label: 'Invoice total (USD)', type: 'number', required: false,
          synonyms: ['invoice total', 'total', 'total amount', 'tong', 'tong gia tri', 'tong gia tri hd', 'tong tien hd'] }
      ],
      rules: [erpInvoiceRules, pastDueRule]
    },
    forward: {
      label: 'Forward confirmation', key: ['id'], existingKey: ['id'], currencies: null,
      fields: [
        { field: 'id', label: 'Confirmation id', type: 'id', required: true },
        { field: 'entity', label: 'Entity', type: 'code', required: true, entity: true },
        { field: 'bank', label: 'Bank', type: 'code', required: true, bank: true },
        { field: 'side', label: 'Side', type: 'enum', values: ['SELL', 'BUY'], required: true },
        { field: 'usd', label: 'USD amount', type: 'number', required: true },
        { field: 'rate', label: 'Forward rate', type: 'rate', required: true },
        { field: 'tradeDate', label: 'Trade date', type: 'date', required: true },
        { field: 'valueDate', label: 'Value date', type: 'date', required: true },
        { field: 'obligationId', label: 'Allocated to', type: 'id', required: true },
        { field: 'confirmationRef', label: 'Bank reference', type: 'text', required: false },
        { field: 'authorisedSignatory', label: 'Authorised signatory', type: 'text', required: true, missingCode: 'MISSING_SIGNATORY' }
      ],
      compare: ['entity', 'bank', 'side', 'usd', 'rate', 'tradeDate', 'valueDate', 'obligationId', 'authorisedSignatory'],
      rules: [tenorRule]
    },
    bankEntry: {
      label: 'Bank statement entry (camt.053)', key: ['account', 'entryRef'], existingKey: ['bank', 'reference'], currencies: ['USD', 'VND'],
      fields: [
        { field: 'statementId', label: 'Statement', type: 'text', required: true },
        { field: 'account', label: 'Account', type: 'code', required: true },
        { field: 'accountCurrency', label: 'Account currency', type: 'currency', required: true },
        { field: 'owner', label: 'Account owner', type: 'code', required: true, entity: true },
        { field: 'bank', label: 'Bank', type: 'code', required: true, bank: true },
        { field: 'currency', label: 'Amount currency', type: 'currency', required: true },
        { field: 'amount', label: 'Amount', type: 'number', required: true },
        { field: 'creditDebit', label: 'Credit/debit', type: 'enum', values: ['CRDT', 'DBIT'], required: true },
        { field: 'bookingDate', label: 'Booking date', type: 'date', required: true },
        { field: 'valueDate', label: 'Value date', type: 'date', required: true },
        { field: 'reference', label: 'Reference (EndToEndId)', type: 'code', required: true },
        { field: 'entryRef', label: 'Bank entry ref', type: 'code', required: true },
        { field: 'description', label: 'Description', type: 'text', required: false }
      ],
      rules: [accountCurrencyRule, statementTotalsRule]
    },
    // Open API (simulated) responses use the same layer: transactions are validated as bankEntry records,
    // account balances and FX rate quotes with the two schemas below.
    apiAccount: {
      label: 'Open API account balance', key: ['accountId'], currencies: ['USD', 'VND'],
      fields: [
        { field: 'consentId', label: 'Consent', type: 'text', required: true },
        { field: 'accountId', label: 'Account', type: 'code', required: true },
        { field: 'currency', label: 'Currency', type: 'currency', required: true },
        { field: 'owner', label: 'Account owner', type: 'code', required: true, entity: true },
        { field: 'bank', label: 'Bank', type: 'code', required: true, bank: true },
        { field: 'availableBalance', label: 'Available balance', type: 'balance', required: true },
        { field: 'balanceDate', label: 'Balance date', type: 'date', required: true }
      ]
    },
    rateQuote: {
      label: 'Open API FX rate quote', key: ['quoteId'], currencies: null,
      fields: [
        { field: 'quoteId', label: 'Quote id', type: 'code', required: true },
        { field: 'bank', label: 'Bank', type: 'code', required: true, bank: true },
        { field: 'pair', label: 'Currency pair', type: 'enum', values: ['USD/VND'], required: true },
        { field: 'type', label: 'Rate type', type: 'enum', values: ['LISTED', 'INDICATIVE_FORWARD', 'EXECUTABLE_QUOTE'], required: true },
        { field: 'rate', label: 'Rate', type: 'rate', required: true },
        { field: 'valueDate', label: 'Value date', type: 'date', required: true },
        { field: 'timestamp', label: 'Quote time', type: 'date', required: true }
      ]
    }
  };
  function schemaField(schema, name) { return schema.fields.filter(function (f) { return f.field === name; })[0]; }

  // ---------------------------------------------------------------- CSV
  function detectDelimiter(firstLine) {
    var best = ',', bestN = -1;
    [',', ';', '\t'].forEach(function (d) {
      var n = 0, q = false;
      for (var i = 0; i < firstLine.length; i++) { var c = firstLine[i]; if (c === '"') q = !q; else if (!q && c === d) n++; }
      if (n > bestN) { best = d; bestN = n; }
    });
    return best;
  }
  function parseCsv(text) {
    text = String(text == null ? '' : text).replace(/^﻿/, '');
    if (!text.trim()) return { ok: false, error: 'The file is empty.' };
    var delim = detectDelimiter(text.split(/\r?\n/)[0]);
    var records = [], field = '', rec = [], q = false, line = 1, recLine = 1;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else { if (c === '\n') line++; field += c; }
      } else if (c === '"') q = true;
      else if (c === delim) { rec.push(field); field = ''; }
      else if (c === '\r') { /* ignore */ }
      else if (c === '\n') { rec.push(field); records.push({ line: recLine, cells: rec }); rec = []; field = ''; line++; recLine = line; }
      else field += c;
    }
    if (field !== '' || rec.length) { rec.push(field); records.push({ line: recLine, cells: rec }); }
    records = records.filter(function (r) { return r.cells.some(function (x) { return x.trim() !== ''; }); });
    if (!records.length) return { ok: false, error: 'No rows found.' };
    var headers = records[0].cells.map(function (h) { return h.trim(); });
    var rows = records.slice(1).map(function (r) {
      var cells = r.cells.map(function (x) { return x.trim(); });
      while (cells.length < headers.length) cells.push('');
      return cells;
    });
    return { ok: true, delimiter: delim, headers: headers, rows: rows, lineNos: records.slice(1).map(function (r) { return r.line; }) };
  }

  // ---------------------------------------------------------------- mapping suggester (heuristic, human-approved)
  function bigrams(s) { var out = []; for (var i = 0; i < s.length - 1; i++) out.push(s.substr(i, 2)); return out; }
  function dice(a, b) {
    if (a === b) return 1;
    var A = bigrams(a), B = bigrams(b);
    if (!A.length || !B.length) return 0;
    var pool = B.slice(), inter = 0;
    A.forEach(function (g) { var k = pool.indexOf(g); if (k >= 0) { inter++; pool.splice(k, 1); } });
    return 2 * inter / (A.length + B.length);
  }
  function nameSimilarity(h, syn) {
    if (!h || !syn) return 0;
    if (h === syn) return 1;
    var a = h.split(' '), b = syn.split(' ');
    var inter = a.filter(function (t, i) { return a.indexOf(t) === i && b.indexOf(t) >= 0; }).length;
    var union = a.concat(b).filter(function (t, i, all) { return all.indexOf(t) === i; }).length;
    return 0.5 * (inter / union) + 0.5 * dice(h.replace(/ /g, ''), syn.replace(/ /g, ''));
  }
  function nameScore(header, f) {
    var h = normaliseName(header);
    return [f.field, f.label].concat(f.synonyms || []).reduce(function (best, s) {
      return Math.max(best, nameSimilarity(h, normaliseName(s)));
    }, 0);
  }
  function typeScore(values, type) {
    var vals = values.filter(function (v) { return !isBlank(v); }).slice(0, SNIFF_ROWS);
    if (!vals.length) return 0.5;
    return vals.filter(function (v) { return TYPES[type].sniff(String(v)); }).length / vals.length;
  }
  function round3(x) { return Math.round(x * 1000) / 1000; }
  function headerSignature(headers) { return headers.map(normaliseName).join('|'); }
  // Saved mapping = { normalisedHeader: field|null }
  function mappingToSaved(headers, fields) {
    var out = {};
    headers.forEach(function (h, i) { out[normaliseName(h)] = fields[i] || null; });
    return out;
  }
  function suggestMapping(parsed, schemaName, saved) {
    var schema = SCHEMAS[schemaName];
    var cols = parsed.headers.map(function (h, i) {
      var values = parsed.rows.map(function (r) { return r[i]; });
      var scores = schema.fields.map(function (f) {
        var n = nameScore(h, f), t = typeScore(values, f.type);
        return { field: f.field, nameScore: round3(n), typeScore: round3(t), confidence: round3(NAME_WEIGHT * n + TYPE_WEIGHT * t) };
      }).sort(function (a, b) { return b.confidence - a.confidence; });
      return { header: h, index: i, samples: values.filter(function (v) { return !isBlank(v); }).slice(0, 3),
        scores: scores, best: scores[0], field: null, confidence: scores[0].confidence, source: 'suggested' };
    });
    if (saved && cols.every(function (c) { return normaliseName(c.header) in saved; })) {
      cols.forEach(function (c) {
        c.field = saved[normaliseName(c.header)] || null;
        c.source = 'saved';
        var s = c.scores.filter(function (x) { return x.field === c.field; })[0];
        c.confidence = s ? s.confidence : 0;
      });
    } else {
      // Greedy one-to-one assignment, highest confidence first.
      var pairs = [];
      cols.forEach(function (c) { c.scores.forEach(function (s) { pairs.push({ col: c, s: s }); }); });
      pairs.sort(function (a, b) { return b.s.confidence - a.s.confidence; });
      var usedField = {};
      pairs.forEach(function (p) {
        if (p.col.field || usedField[p.s.field] || p.s.confidence < CONFIDENT) return;
        p.col.field = p.s.field; p.col.confidence = p.s.confidence; usedField[p.s.field] = true;
      });
    }
    return { schema: schemaName, columns: cols, missingRequired: missingRequired(schemaName, cols.map(function (c) { return c.field; })) };
  }
  function missingRequired(schemaName, fields) {
    return SCHEMAS[schemaName].fields.filter(function (f) { return f.required && fields.indexOf(f.field) < 0; })
      .map(function (f) { return f.field; });
  }
  // fields[i] = target field for column i (or null to ignore). Returns raw records with the CSV line number.
  function applyMapping(parsed, fields) {
    return parsed.rows.map(function (row, r) {
      var rec = { _row: parsed.lineNos ? parsed.lineNos[r] : r + 2 };
      fields.forEach(function (f, i) { if (f) rec[f] = row[i]; });
      return rec;
    });
  }

  // ---------------------------------------------------------------- JSON (forward confirmations)
  function parseForwardsJson(text) {
    var obj;
    try { obj = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { return { ok: false, error: 'Not valid JSON: ' + e.message }; }
    var list = Array.isArray(obj) ? obj : (obj && Array.isArray(obj.confirmations) ? obj.confirmations : null);
    if (!list) return { ok: false, error: 'Expected an array of confirmations or {"confirmations": [...]}.' };
    return { ok: true, source: obj.source || null, records: list.map(function (c, i) {
      var r = { _row: i + 1 }; for (var k in c) r[k] = c[k]; return r;
    }) };
  }

  // ---------------------------------------------------------------- ISO 20022 camt.053 (DOMParser)
  function kids(el, name) {
    var out = [];
    if (!el || !el.children) return out;
    for (var i = 0; i < el.children.length; i++) if (el.children[i].localName === name) out.push(el.children[i]);
    return out;
  }
  function kid(el, name) { return kids(el, name)[0] || null; }
  function at(el, path) { for (var i = 0; i < path.length && el; i++) el = kid(el, path[i]); return el; }
  function txt(el) { return el ? String(el.textContent).trim() : null; }
  function parseCamt053(xmlText, DOMParserImpl) {
    var P = DOMParserImpl || root.DOMParser;
    if (!P) return { ok: false, error: 'No XML parser available.' };
    var doc;
    try { doc = new P().parseFromString(String(xmlText), 'application/xml'); } catch (e) { return { ok: false, error: 'XML could not be read: ' + e.message }; }
    if (!doc || !doc.documentElement || doc.getElementsByTagName('parsererror').length) return { ok: false, error: 'The file is not well-formed XML.' };
    var rootEl = doc.documentElement;
    var stmtRoot = rootEl.localName === 'BkToCstmrStmt' ? rootEl : kid(rootEl, 'BkToCstmrStmt');
    if (!stmtRoot) return { ok: false, error: 'Not a camt.053 statement (BkToCstmrStmt not found).' };
    var grp = kid(stmtRoot, 'GrpHdr');
    var statements = kids(stmtRoot, 'Stmt').map(function (st) {
      var acct = kid(st, 'Acct'), ccy = txt(kid(acct, 'Ccy'));
      function bal(code) {
        var b = kids(st, 'Bal').filter(function (x) { return txt(at(x, ['Tp', 'CdOrPrtry', 'Cd'])) === code; })[0];
        if (!b) return null;
        var n = parseAmount(txt(kid(b, 'Amt')));
        return n == null ? null : (txt(kid(b, 'CdtDbtInd')) === 'DBIT' ? -n : n);
      }
      var s = {
        id: txt(kid(st, 'Id')), createdAt: txt(kid(st, 'CreDtTm')),
        account: txt(at(acct, ['Id', 'IBAN'])) || txt(at(acct, ['Id', 'Othr', 'Id'])), currency: ccy,
        owner: txt(at(acct, ['Ownr', 'Nm'])), bank: txt(at(acct, ['Svcr', 'FinInstnId', 'Nm'])) || txt(at(acct, ['Svcr', 'FinInstnId', 'BICFI'])),
        openingBalance: bal('OPBD'), closingBalance: bal('CLBD')
      };
      s.entries = kids(st, 'Ntry').map(function (n) {
        var amt = kid(n, 'Amt'), tx = at(n, ['NtryDtls', 'TxDtls']);
        return {
          entryRef: txt(kid(n, 'AcctSvcrRef')) || txt(kid(n, 'NtryRef')),
          amount: txt(amt), currency: amt ? amt.getAttribute('Ccy') : null,
          creditDebit: txt(kid(n, 'CdtDbtInd')), status: txt(at(n, ['Sts', 'Cd'])) || txt(kid(n, 'Sts')),
          bookingDate: txt(at(n, ['BookgDt', 'Dt'])) || txt(at(n, ['BookgDt', 'DtTm'])),
          valueDate: txt(at(n, ['ValDt', 'Dt'])) || txt(at(n, ['ValDt', 'DtTm'])),
          reference: txt(at(tx, ['Refs', 'EndToEndId'])) || txt(kid(n, 'NtryRef')),
          description: txt(at(tx, ['RmtInf', 'Ustrd'])) || txt(kid(n, 'AddtlNtryInf'))
        };
      });
      return s;
    });
    var records = [], row = 0;
    statements.forEach(function (s) {
      s.entries.forEach(function (e) {
        records.push({ _row: ++row, statementId: s.id, account: s.account, accountCurrency: s.currency, owner: s.owner, bank: s.bank,
          currency: e.currency, amount: e.amount, creditDebit: e.creditDebit, bookingDate: e.bookingDate, valueDate: e.valueDate,
          reference: e.reference, entryRef: e.entryRef, description: e.description });
      });
    });
    return { ok: true, messageId: txt(kid(grp, 'MsgId')), createdAt: txt(kid(grp, 'CreDtTm')), statements: statements, records: records };
  }

  // ---------------------------------------------------------------- validation layer
  // ctx: { entity, banks, asOfDay, existing: { key: typedRecord }, statements }
  function validate(schemaName, records, ctx) {
    var schema = SCHEMAS[schemaName];
    ctx = ctx || {};
    var rows = records.map(function (r, i) {
      return { rowNo: r._row != null ? r._row : i + 1, raw: r, value: {}, errors: [], warnings: [], skip: false };
    });
    function err(row, field, code, message) { row.errors.push({ row: row.rowNo, field: field, code: code, message: message }); }
    rows.forEach(function (row) {
      schema.fields.forEach(function (f) {
        var raw = row.raw[f.field];
        if (isBlank(raw)) {
          if (f.required) err(row, f.field, f.missingCode || 'MISSING_FIELD', f.label + ' is missing.');
          return;
        }
        if ((f.type === 'number' || f.type === 'balance') && amountAmbiguous(raw)) {
          if (ctx.numberFormat !== 'DOT_THOUSANDS' && ctx.numberFormat !== 'DOT_DECIMAL') {
            err(row, f.field, 'AMBIGUOUS_NUMBER_FORMAT', f.label + ' "' + raw + '" could be ' + String(resolveAmbiguous(raw, 'DOT_DECIMAL')) +
              ' or ' + fmtInt(resolveAmbiguous(raw, 'DOT_THOUSANDS')) + '. Confirm the file\'s number format before importing.');
            return;
          }
          var nv = resolveAmbiguous(raw, ctx.numberFormat);
          if (f.type === 'number' && !(nv > 0)) { err(row, f.field, 'TYPE_ERROR', f.label + ' "' + raw + '" is not ' + TYPES[f.type].label + '.'); return; }
          row.value[f.field] = nv;
          row.warnings.push({ row: row.rowNo, code: 'NUMBER_FORMAT_CONFIRMED', message: '"' + raw + '" read as ' + fmtInt(nv) + ' (' + (ctx.numberFormat === 'DOT_THOUSANDS' ? 'dot = thousands' : 'dot = decimal') + ').' });
          return;
        }
        var v = TYPES[f.type].convert(raw, f);
        if (v == null) { err(row, f.field, 'TYPE_ERROR', f.label + ' "' + raw + '" is not ' + TYPES[f.type].label + '.'); return; }
        row.value[f.field] = v;
        if (f.type === 'date') row.value[f.field + 'Iso'] = parseDate(raw).iso;
        if (f.type === 'currency' && schema.currencies && schema.currencies.indexOf(v) < 0) {
          err(row, f.field, 'CURRENCY_NOT_SUPPORTED', 'Currency "' + raw + '" is not supported (expected ' + schema.currencies.join(' or ') + ').');
        }
        if (f.entity && ctx.entity && v !== ctx.entity) err(row, f.field, 'ENTITY_MISMATCH', 'Entity "' + v + '" is not ' + ctx.entity + '.');
        if (f.bank && ctx.banks && ctx.banks.indexOf(v) < 0) err(row, f.field, 'UNKNOWN_BANK', 'Bank "' + v + '" is not a connected bank.');
      });
    });
    // duplicates inside the file
    var seen = {};
    rows.forEach(function (row) {
      var parts = schema.key.map(function (k) { return row.value[k]; });
      if (parts.some(function (p) { return p == null; })) return;
      var k = parts.join('|');
      if (seen[k]) err(row, schema.key[0], 'DUPLICATE_IN_FILE', 'Duplicate of row ' + seen[k] + ' (' + schema.key.join(' + ') + ').');
      else seen[k] = row.rowNo;
    });
    // already recorded in FXShield
    if (schema.existingKey && ctx.existing) {
      rows.forEach(function (row) {
        if (row.errors.length) return;
        var k = schema.existingKey.map(function (x) { return row.value[x]; }).join('|');
        var ex = ctx.existing[k];
        if (!ex) return;
        var diff = (schema.compare || []).filter(function (f) { return ex[f] !== row.value[f]; });
        if (!diff.length) { row.skip = true; row.warnings.push({ row: row.rowNo, code: 'ALREADY_RECORDED', message: k + ' is already recorded; skipped.' }); }
        else err(row, schema.existingKey[0], 'DUPLICATE_ID', k + ' is already recorded with different ' + diff.join(', ') + '.');
      });
    }
    var fileErrors = [];
    (schema.rules || []).forEach(function (rule) { rule(rows, ctx, err, fileErrors); });
    rows.forEach(function (row) { row.status = row.errors.length ? 'INVALID' : (row.skip ? 'SKIP' : 'VALID'); });
    var valid = rows.filter(function (r) { return r.status === 'VALID'; });
    var totals = {};
    if (schemaName === 'erp') totals.usd = valid.reduce(function (t, r) { return t + r.value.amount; }, 0);
    if (schemaName === 'forward') totals.usd = valid.reduce(function (t, r) { return t + r.value.usd; }, 0);
    if (schemaName === 'bankEntry') {
      valid.forEach(function (r) {
        var c = r.value.currency, sgn = r.value.creditDebit === 'DBIT' ? -1 : 1;
        totals[c] = (totals[c] || 0) + sgn * r.value.amount;
      });
    }
    var all = [];
    rows.forEach(function (r) { all = all.concat(r.errors); });
    return {
      schema: schemaName, rows: rows, errors: all.concat(fileErrors), fileErrors: fileErrors,
      summary: { total: rows.length, valid: valid.length, invalid: rows.filter(function (r) { return r.status === 'INVALID'; }).length,
        skipped: rows.filter(function (r) { return r.status === 'SKIP'; }).length, totals: totals }
    };
  }

  // ---- schema rules
  function erpInvoiceRules(rows, ctx, err) {
    var groups = {};
    rows.forEach(function (r) { if (r.value.id) (groups[r.value.id] = groups[r.value.id] || []).push(r); });
    Object.keys(groups).forEach(function (id) {
      var g = groups[id];
      function distinct(f) { return g.map(function (r) { return r.value[f]; }).filter(function (v, i, a) { return v != null && a.indexOf(v) === i; }); }
      var totals = distinct('invoiceTotal'), rates = distinct('budgetRate'), dirs = distinct('direction');
      if (totals.length > 1) g.forEach(function (r) { err(r, 'invoiceTotal', 'INCONSISTENT_INVOICE', id + ': lines give different invoice totals.'); });
      else if (totals.length === 1) {
        var linesSum = g.reduce(function (t, r) { return t + (r.value.amount || 0); }, 0);
        if (linesSum !== totals[0]) {
          g.forEach(function (r) {
            err(r, 'invoiceTotal', 'TOTAL_MISMATCH', id + ': schedule lines sum to USD ' + fmtInt(linesSum) + ' but the invoice total is USD ' + fmtInt(totals[0]) + '.');
          });
        }
      }
      if (rates.length > 1) g.forEach(function (r) { err(r, 'budgetRate', 'INCONSISTENT_INVOICE', id + ': lines give different budget rates.'); });
      if (dirs.length > 1) g.forEach(function (r) { err(r, 'direction', 'INCONSISTENT_INVOICE', id + ': lines mix AR and AP.'); });
    });
  }
  function pastDueRule(rows, ctx) {
    if (ctx.asOfDay == null) return;
    rows.forEach(function (r) {
      if (r.value.dueDate != null && r.value.dueDate < ctx.asOfDay) {
        r.warnings.push({ row: r.rowNo, code: 'PAST_DUE_DATE', message: 'Due date is before the as-of day (Day ' + ctx.asOfDay + ').' });
      }
    });
  }
  function tenorRule(rows, ctx, err) {
    rows.forEach(function (r) {
      if (r.value.tradeDate == null || r.value.valueDate == null) return;
      var t = r.value.valueDate - r.value.tradeDate;
      if (t < 3) err(r, 'valueDate', 'TENOR_TOO_SHORT', 'Tenor ' + t + ' days is below the 3-day minimum.');
      else if (t > 365) err(r, 'valueDate', 'TENOR_TOO_LONG', 'Tenor ' + t + ' days is above the 365-day maximum.');
    });
  }
  function accountCurrencyRule(rows, ctx, err) {
    rows.forEach(function (r) {
      if (r.value.currency && r.value.accountCurrency && r.value.currency !== r.value.accountCurrency) {
        err(r, 'currency', 'CURRENCY_MISMATCH', 'Entry in ' + r.value.currency + ' on a ' + r.value.accountCurrency + ' account.');
      }
    });
  }
  function statementTotalsRule(rows, ctx, err, fileErrors) {
    (ctx.statements || []).forEach(function (s) {
      if (s.openingBalance == null || s.closingBalance == null) {
        fileErrors.push({ row: null, field: 'balance', code: 'MISSING_FIELD', message: 'Statement ' + s.id + ' has no opening or closing balance.' });
        return;
      }
      var cents = Math.round(s.openingBalance * 100);
      var mine = rows.filter(function (r) { return r.raw.statementId === s.id; });
      mine.forEach(function (r) {
        var n = parseAmount(r.raw.amount);
        if (n != null) cents += (r.raw.creditDebit === 'DBIT' ? -1 : 1) * Math.round(n * 100);
      });
      if (cents !== Math.round(s.closingBalance * 100)) {
        var msg = 'Statement ' + s.id + ': opening ' + fmtInt(s.openingBalance) + ' + entries = ' + fmtInt(cents / 100) +
          ', but closing balance is ' + fmtInt(s.closingBalance) + ' ' + s.currency + '.';
        if (mine.length) mine.forEach(function (r) { err(r, 'amount', 'TOTAL_MISMATCH', msg); });
        else fileErrors.push({ row: null, field: 'balance', code: 'TOTAL_MISMATCH', message: msg });
      }
    });
  }

  // ---------------------------------------------------------------- context for validation
  function contextFor(d, schemaName, opts) {
    opts = opts || {};
    var ctx = { entity: d.entity, banks: opts.banks || null, asOfDay: d.asOf ? d.asOf.day : null, existing: null };
    if (schemaName === 'forward') {
      ctx.existing = {};
      (d.forwards || []).forEach(function (f) {
        ctx.existing[f.id] = { entity: f.entity, bank: f.bank, side: f.side, usd: f.usd, rate: f.rate, tradeDate: f.tradeDay,
          valueDate: f.valueDay, obligationId: f.obligationId, authorisedSignatory: f.authorisedSignatory };
      });
    }
    if (schemaName === 'bankEntry') {
      ctx.existing = {};
      (d.postings || []).forEach(function (p) { ctx.existing[p.bank + '|' + p.ref] = {}; });
    }
    return ctx;
  }
  function withStatements(ctx, statements) { var c = {}; for (var k in ctx) c[k] = ctx[k]; c.statements = statements; return c; }

  // ---------------------------------------------------------------- import (pure: return a new dataset)
  function validRows(v) { return v.rows.filter(function (r) { return r.status === 'VALID'; }); }
  function sched(list) { return list.map(function (s) { return { day: s.day, usd: s.usd }; }); }
  function sameSchedule(a, b) { return JSON.stringify(sched(a)) === JSON.stringify(sched(b)); }

  function importErp(d, v, ctx) {
    ctx = ctx || {};
    var data = clone(d), groups = {}, order = [];
    validRows(v).forEach(function (r) {
      if (!groups[r.value.id]) { groups[r.value.id] = []; order.push(r.value.id); }
      groups[r.value.id].push(r.value);
    });
    var changeCount = 0;
    data.obligations.forEach(function (o) { changeCount += (o.changeHistory || []).length; });
    var res = { added: [], updated: [], unchanged: [], changes: [] };
    order.forEach(function (id) {
      var lines = groups[id].slice().sort(function (a, b) { return a.dueDate - b.dueDate; });
      var first = lines[0];
      var o = data.obligations.filter(function (x) { return x.id === id; })[0];
      var schedule = lines.map(function (l, i) {
        var old = o ? o.schedule.filter(function (s) { return s.day === l.dueDate; })[0] : null;
        var s = { id: old ? old.id : id + '-S' + (i + 1), day: l.dueDate, usd: Math.round(l.amount) };
        if (old && old.receivingBank) s.receivingBank = old.receivingBank;
        return s;
      });
      var total = schedule.reduce(function (t, s) { return t + s.usd; }, 0);
      if (!o) {
        data.obligations.push({ id: id, entity: first.entity, type: first.direction === 'PAYABLE' ? 'AP_INVOICE' : 'AR_INVOICE',
          direction: first.direction, counterparty: first.counterparty, erpRef: null, currency: first.currency, usd: total,
          issueDay: null, budgetRate: first.budgetRate, budgetRateId: null, schedule: schedule, changeHistory: [], source: ctx.source || 'ERP import' });
        res.added.push(id);
        return;
      }
      var fieldsChanged = o.usd !== total || o.budgetRate !== first.budgetRate || o.counterparty !== first.counterparty || o.direction !== first.direction;
      if (sameSchedule(o.schedule, schedule) && !fieldsChanged) { res.unchanged.push(id); return; }
      if (!sameSchedule(o.schedule, schedule)) {
        changeCount++;
        var chg = { id: 'CHG-' + ('00' + changeCount).slice(-3), day: d.asOf ? d.asOf.day : null, timestamp: ctx.timestamp || null,
          source: 'ERP import: ' + (ctx.source || 'file'), recordedBy: ctx.recordedBy || 'Treasury accountant',
          before: sched(o.schedule), after: sched(schedule) };
        o.changeHistory = (o.changeHistory || []).concat([chg]);
        res.changes.push(chg);
      }
      o.schedule = schedule; o.usd = total; o.budgetRate = first.budgetRate; o.counterparty = first.counterparty;
      o.direction = first.direction; o.type = first.direction === 'PAYABLE' ? 'AP_INVOICE' : 'AR_INVOICE';
      res.updated.push(id);
    });
    res.data = data;
    res.rejected = v.summary.invalid;
    return res;
  }

  function importForwards(d, v) {
    var data = clone(d), added = [];
    validRows(v).forEach(function (r) {
      var x = r.value;
      data.forwards.push({ id: x.id, entity: x.entity, bank: x.bank, side: x.side, usd: Math.round(x.usd), rate: x.rate,
        tradeDay: x.tradeDate, valueDay: x.valueDate, obligationId: x.obligationId, confirmationRef: x.confirmationRef || null,
        authorisedSignatory: x.authorisedSignatory, source: 'import' });
      added.push(x.id);
    });
    return { data: data, added: added, skipped: v.summary.skipped, rejected: v.summary.invalid };
  }

  // Group valid statement entries by bank + reference into postings (USD leg + VND leg of one deal = one posting).
  // opts: { idPrefix (default 'CAMT-'), source (default 'camt.053') } – the Open API feed reuses this grouping.
  function camtToPostings(v, opts) {
    opts = opts || {};
    var groups = {}, order = [];
    validRows(v).forEach(function (r) {
      var x = r.value, k = x.bank + '|' + x.reference;
      if (!groups[k]) { groups[k] = { first: x, usd: 0, vnd: 0, descVnd: null, desc: null }; order.push(k); }
      var g = groups[k], sgn = x.creditDebit === 'DBIT' ? -1 : 1;
      if (x.currency === 'USD') g.usd += sgn * Math.round(x.amount);
      if (x.currency === 'VND') { g.vnd += sgn * Math.round(x.amount); g.descVnd = g.descVnd || x.description; }
      g.desc = g.desc || x.description;
    });
    return order.map(function (k) {
      var g = groups[k], desc = g.descVnd || g.desc || '';
      var kind = (g.usd === 0 && g.vnd < 0 && /fee|charge|phi/i.test(desc)) ? 'CHARGE'
        : (g.vnd === 0 && /transfer|chuyen/i.test(desc)) ? 'TRANSFER'
        : (g.vnd === 0 && g.usd > 0 ? 'RECEIPT' : 'FX');
      return { id: (opts.idPrefix || 'CAMT-') + g.first.entryRef, bank: g.first.bank, day: g.first.valueDate, kind: kind, ref: g.first.reference,
        usd: g.usd, vnd: g.vnd, description: desc, source: opts.source || 'camt.053' };
    });
  }
  function importBankStatement(d, parsed, v) {
    var data = clone(d), postings = camtToPostings(v);
    data.postings = (data.postings || []).concat(postings);
    var asOfChanged = false, created = parseDate(parsed.createdAt);
    if (created && v.summary.valid + v.summary.skipped > 0) {
      // The statement shows each bank's activity up to the day before it was created.
      if (!data.baseAsOf && data.asOf) data.baseAsOf = clone(data.asOf);
      data.statementObserved = data.statementObserved || {};
      (parsed.statements || []).forEach(function (s) {
        if (s.bank) data.statementObserved[s.bank] = Math.max(data.statementObserved[s.bank] || 0, created.day - 1);
      });
    }
    if (postings.length && created && data.asOf && created.day > data.asOf.day) {
      data.asOf = { day: created.day, timestamp: parsed.createdAt }; asOfChanged = true;
      data.statementAsOf = clone(data.asOf);
    }
    return { data: data, added: postings.map(function (p) { return p.id; }), skipped: v.summary.skipped, rejected: v.summary.invalid, asOfChanged: asOfChanged };
  }

  var FXImport = {
    CONFIDENT: CONFIDENT, NAME_WEIGHT: NAME_WEIGHT, TYPE_WEIGHT: TYPE_WEIGHT, SCHEMAS: SCHEMAS,
    normaliseName: normaliseName, parseAmount: parseAmount, parseDate: parseDate, amountAmbiguous: amountAmbiguous,
    parseCsv: parseCsv, parseForwardsJson: parseForwardsJson, parseCamt053: parseCamt053,
    suggestMapping: suggestMapping, missingRequired: missingRequired, applyMapping: applyMapping,
    headerSignature: headerSignature, mappingToSaved: mappingToSaved, schemaField: schemaField,
    validate: validate, contextFor: contextFor, withStatements: withStatements,
    importErp: importErp, importForwards: importForwards, camtToPostings: camtToPostings, importBankStatement: importBankStatement
  };
  root.FXImport = FXImport;
  if (typeof module !== 'undefined' && module.exports) module.exports = FXImport;
})(typeof globalThis !== 'undefined' ? globalThis : this);
