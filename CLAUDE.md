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
- Banner on every screen, in the chosen language only (EN | VI toggle; student request 2026-12-17): "Synthetic data –
  decision support only – no trading, payments or advice" / VI equivalent. Must also work after the folder is zipped/unzipped and from paths with spaces.
- UI is bilingual (EN | VI toggle, fix2.0). All strings go through js/i18n.js (FXI18n.t / CATALOGUE); no
  hard-coded UI text in ui.js. Money EN: "VND 2,548.0m", "USD 10,000"; VI: "2.548,0 triệu VND", "10.000 USD".
  Negative signs use U+2212. Compute in integers (VND, whole USD) and round only for display.
- Palette (from the report): #CA2028 brand, #232428/#313236 rail, #585E65 secondary, #E0E2E4 lines,
  #F3F4F5/#FAFAFA surfaces, #FBEAEB risk tint; system fonts Segoe UI / Calibri / Arial; tabular numerals.

## Structure (keep it)
- index.html, css/style.css
- js/engine.js   – pure finance functions, no DOM. Everything numeric lives here.
- js/import.js   – CSV/JSON parsing, ISO 20022 camt.053 parsing (DOMParser), field-mapping suggester. Pure.
- js/openapi.js  – mocked Open API consent + responses + their validation. Pure.
- js/workflow.js – case/approval state machine (prepare, submit, approve, return, terms hash, approval ref,
                   confirmation classification, lifecycle tracks). Pure; every UI handler re-checks through it.
- js/quotes.js   – simulated USD/VND quote snapshots, comparison, plausibility band 20,000–35,000. Pure.
- js/i18n.js     – EN/VI catalogue and number/date formatters. Pure.
- js/chat.js     – chatbot intent matching and answer building (EN; VI for core intents). Pure.
- js/data.js     – synthetic datasets and sample files (as strings).
- js/ui.js       – rendering, roles, events, localStorage. Never computes finance numbers.
- bank-portal.html – simulated partner-bank trading platform (separate window).
- tests/run.js   – `node tests/run.js`, plain Node, no dependencies; loads the pure files with vm or require.
                   UI smoke/regression tests (R..) load ui.js against a fake page object (stub DOM), no browser.
- tests/chat-heldout.js (set 2, now SEEN) and tests/chat-heldout-3.js (set 3, frozen 2026-12-17): report only,
  never tune the chatbot against them.
- docs/prompt-log.md, docs/build-log.md, docs/report-facts.md, docs/report-alignment.md, README.md (EN + VI)
- Script order in both pages matters: data, engine, import, openapi, workflow, quotes, i18n, chat, ui.

## Screens (8, fix2.0) + extras
1 Overview (urgent sentence, position strip, "What needs attention" table, dated USD flow chart in SVG)
2 Import   3 Exposure & hedge policy (tabs: covered / deliver on time / policy check; "start with no hedge" exercise)
4 Options & approval (Path A vs B, sensitivity + crossing rate, case tracks, evidence, submit/approve/return)
5 Bank connections (Open API consent, compare simulated quotes, bank platform card)
6 Settlement (projected/partial/actual, per-bank coverage, waterfall, posting checks)   7 Cases   8 Audit log
Role switcher: Treasury accountant / CFO (client-side, not a login). Approval is not execution: settlement stays
PROJECTED until bank data arrives, PARTIAL while any expected bank is missing. Chat drawer "Ask FXShield".
bank-portal.html (its own EN/VI strings; shows the client approval reference; blocked-popup JSON fallback).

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
  Term-change swap far leg = the new receipt day (Day 75). Tenor 3–365 days. The 7-day buffer is editable.
- fix2.0 additions: REF-DELAY + approved/confirmed Path B + only SIM-BANK-A data → PARTIAL, observed VND 1,542.4m,
  outstanding VND 1,007.0m, "1 of 2 expected banks received" (both banks → ACTUAL 2,549.4m, residual 0).
  Policy check with existing contracts (REF-DELAY): stress shortfall VND 31,888,000 → within limit, additional 0.
  Sensitivity on the Day-75 conversion rate: 25,200 → A 2,548.0 / B 2,549.4; 25,340 → both 2,555.0 (crossing);
  25,400 → A 2,558.0 / B 2,557.4. Duplicate posting counted once (DUPLICATE_POSTING). Weekend days are marked,
  no holiday calendar. "100.000" in an amount field is AMBIGUOUS_NUMBER_FORMAT, never guessed.

## Working rules
(Updated for fix2.0: the master implementation prompt replaced the old English-only, stop-after-each-phase and
no-browser rules. Headless Chrome/Edge checks on file:// are allowed; keep their evidence separate from unit tests.)
1. Edit only what the task needs; do not commit or push – the student reviews the diff and commits.
2. Finance rule → write the test with the hand-calculated value FIRST, then the code.
3. Run `node tests/run.js` after every change; report the exact pass/fail count. Never claim a result
   you did not run. Never invent test counts, screenshots or outcomes.
4. Browser checks (headless, file://) are allowed; scratch drivers live outside the project. Report what a
   browser run did and did not verify, separately from `node tests/run.js` results.
5. At the end of a task give: (a) files changed, (b) tests before/after,
   (c) a numbered "How to test" checklist with the exact values I should see, (d) anything you were unsure about.
   An expectation that encodes a defect may change only with a written reason and a stronger assertion.
6. After each phase append to docs/prompt-log.md: date, my prompt (short quote), what you produced,
   and a line "What I changed: ____" that I fill in myself.
7. When I report a bug, append to docs/build-log.md: symptom, how found, root cause, fix, regression test id.
8. If my request conflicts with these rules or the product boundary, say so before coding.
