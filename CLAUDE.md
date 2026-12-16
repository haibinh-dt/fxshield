# FXShield prototype – rules for Claude Code

## What this is
FINA3100 Assessment 2 prototype. FXShield is an FX exposure and settlement-control layer for Vietnamese
exporters/importers (USD/VND). It links four records that drift apart: ERP payment schedules, forward
confirmations, USD balances across banks, and bank postings.
Decision support only: NO FX execution, NO payments, NO custody, NO personalised hedge advice.
All data is synthetic. Bank names are fictitious: SIM-BANK-A, SIM-BANK-B. Entity: SYN-GARMENT.

## Hard constraints (the marker opens index.html by double-clicking)
- Runs from file:// in Chrome and Edge: no server, no build step, no npm install, no network calls.
- Plain HTML/CSS/JavaScript. Classic <script src> tags only (NOT type="module"; modules break on file://).
  No fetch() of local files: sample files live as JS strings in js/data.js, user uploads use FileReader.
- No external libraries at runtime, no CDN, no LLM/API keys, no real bank names or logos,
  no password/OTP inputs anywhere.
- Banner on every screen: "Synthetic data – decision support only – no trading, payments or advice".
- All UI text in English. Money: VND shown in millions with 1 decimal ("VND 2,548.0m"); USD with commas.
  Compute in integers (VND, whole USD) and round only for display.

## Structure (keep it)
- index.html, css/style.css
- js/engine.js   – pure finance functions, no DOM. Everything numeric lives here.
- js/import.js   – CSV/JSON parsing, ISO 20022 camt.053 parsing (DOMParser), field-mapping suggester. Pure.
- js/openapi.js  – mocked Open API consent + responses + their validation. Pure.
- js/chat.js     – chatbot intent matching and answer building. Pure.
- js/data.js     – synthetic datasets and sample files (as strings).
- js/ui.js       – rendering, roles, events, localStorage. Never computes finance numbers.
- bank-portal.html – simulated partner-bank trading platform (separate window).
- tests/run.js   – `node tests/run.js`, plain Node, no dependencies; loads the pure files with vm or require.
                   UI smoke/regression tests (R..) load ui.js against a fake page object (stub DOM), no browser.
- docs/prompt-log.md, docs/build-log.md, README.md

## Screens (7) + extras
1 Dashboard (KPI cards, USD maturity ladder in CSS, top exceptions, CFO approvals panel)
2 Import & mapping   3 Exposure & hedge policy (policy calculator, maturity options, forward portfolio, rate records)
4 Bank connections (Open API, simulated)   5 Settlement & variance (matching, bridge, posting checks)
6 Exceptions   7 Audit log
Role switcher: Treasury accountant / CFO (no bank role: the bank is represented by bank-portal.html, its own system). Chat drawer "Ask FXShield". bank-portal.html.

## Reference case (hand-calculated; tests must reproduce these exactly)
- INV-001: AR USD 100,000 due Day 60, budget rate 25,600 → budget VND 2,560.0m.
- FWD-001: sell USD 60,000 at 25,700 value Day 60, SIM-BANK-A → cover 60%.
- Day 45 delay notice: USD 50,000 Day 60 + USD 50,000 Day 75 → MATURITY_MISMATCH and
  LIQUIDITY_SHORTFALL USD 10,000 on Day 60.
- Benchmark rates: Day 60 25,300; Day 75 25,250. Bank conversion Day 75 at 25,200. Fee VND 1.0m.
- Path A (spot, no action): buy USD 10,000 Day 60 at 25,300 (VND 253.0m) → actual VND 2,548.0m;
  bridge market -32.5, forward +24.0, spread -2.5, fees -1.0, residual 0.0.
- Path B (term-change swap via bank): near leg buy 10,000 Day 60 at 25,300, far leg sell 10,000 Day 75
  at 25,340; convert 40,000 Day 75 at 25,200 → actual VND 2,549.4m;
  bridge market -32.5, forward +24.0, swap +0.9, spread -2.0, fees -1.0, residual 0.0.
- REF0 (no delay): 100,000 Day 60, 40,000 converted at 25,280 → VND 2,552.2m
  (market -30.0, forward +24.0, spread -0.8, fees -1.0).
- REF-POSTING: as Path A but SIM-BANK-B posts the Day-75 conversion at VND 1,259.5m (rate x amount =
  1,260.0m) → POSTING_DIFFERENCE, residual -0.5m; the VND 1.0m charge labelled "FX conversion fee" →
  FEE_REVIEW (Circular 02/2021 Art. 8: no transaction fee on FX trades; flag for review, do not rule).
- Policy calculator: h = (unhedgedLoss - lossLimit) / (Q x (forward - stressedSpot)), USD rounded UP to 1,000.
  Stress 24,700, limit 40m → 50.0%, USD 50,000 feasible; limit 30m → 60.0% > deliverable USD 50,000 →
  INFEASIBLE, goes to CFO. Historical 3-month 95th pct 3.7% → stressed 24,652.8 → 52.3%, USD 53,000.
- Stress bands (month-end USD/VND, either direction): 1m 0.5/1.9/4.1%, 3m 0.9/3.7/6.5%, 6m 1.3/4.9/8.2%
  (typical/bad/severe).
- Policy calculator details: stress is measured from the budget rate (the company's planning baseline).
  Deliverable USD = receipts scheduled on or before the hedge maturity day (user can override).
  Historical 52.3% case is the pre-delay view (maturity Day 67, deliverable 100,000 → feasible).
  Output also: existing cover, required cover, additional cover = max(0, required - existing).
  At Day 45 existing 60,000 >= required 53,000 → additional 0: the problem is timing, not cover.
- Stress scenarios: one move applied to every unfixed rate (spot, benchmark, conversion); bank conversion
  keeps a fixed 50-point spread below benchmark; forward and swap legs keep their contract rates.
- New-hedge maturity rule: latest expected receipt day + 7-day buffer (Day 67 before delay, 82 after).
  Term-change swap far leg = the new receipt day (Day 75). Tenor 3–365 days.

## Working rules
1. Work only on the phase I give you. Do NOT rewrite whole files later; edit only what the phase needs.
2. Finance rule → write the test with the hand-calculated value FIRST, then the code.
3. Run `node tests/run.js` after every change; report the exact pass/fail count. Never claim a result
   you did not run. Never invent test counts, screenshots or outcomes.
4. Do NOT open a browser or take screenshots. I test the UI myself by double-clicking index.html.
5. STOP at the end of each phase and give me: (a) files changed, (b) tests before/after,
   (c) a numbered "How to test" checklist with the exact values I should see, (d) anything you were unsure about.
6. After each phase append to docs/prompt-log.md: date, my prompt (short quote), what you produced,
   and a line "What I changed: ____" that I fill in myself.
7. When I report a bug, append to docs/build-log.md: symptom, how found, root cause, fix, regression test id.
8. If my request conflicts with these rules or the product boundary, say so before coding.
