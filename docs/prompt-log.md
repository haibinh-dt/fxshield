# Prompt log

## 2026-12-16 – Phase 1: finance core (no UI)

**My prompt (short):** "Read CLAUDE.md first and confirm the product boundary in 3 lines before coding. Build the finance
core with no UI: js/data.js (REF-DELAY, REF0, REF-POSTING) … js/engine.js pure functions (buildExposure, buildLadder,
detectExceptions, policyCover, maturityOptions, settle, varianceBridge, validateConfirmation, auditAppend/auditVerify) …
tests/run.js: tests first for every number in the Reference case, plus edge cases … Report the test count. STOP."

**What Claude produced:**
- `tests/run.js` written first (50 tests). Run before the engine existed: 0 passed, 50 failed.
- `js/data.js`: three synthetic datasets as factories (fresh copy per call), typed rate records with timestamps
  (REFERENCE, LISTED, INDICATIVE_FORWARD, EXECUTABLE_QUOTE, CONTRACT, BUDGET), INV-001 change history (CHG-001),
  FWD-001, USD balances, charges, bank postings for REF-POSTING, stress bands.
- `js/engine.js`: pure functions listed above, plus plain-JS SHA-256 (checked against Node crypto in tests) and
  display formatters. maturityOptions returns numbers only (no recommendation field).
- Result after implementation: 50 passed, 0 failed, 50 total.

**What I changed:** What I changed: Reviewed the engine's open assumptions and corrected three. (1) Defined the deliverable USD for the policy calculator as receipts due on or before the hedge maturity, and added existing / required / additional cover, so that at Day 45 the engine shows existing 60,000 ≥ required 53,000 (additional 0): the problem is timing, not cover. (2) Fixed the stress logic so the bank conversion keeps a constant 50-point spread instead of scaling with the shock. (3) Made over-allocated confirmations raise OVER_HEDGE, not just a silent cap. Also added an opening-balance input to the ladder for Open Banking, and logged two known limits (stress measured from the budget rate; audit chain cannot detect deletion of the newest entry).

## 2026-12-16 – Phase 1b: policy calculator details, stress spread, over-hedge, opening balances

**My prompt (short):** "CLAUDE.md was updated (see "Policy calculator details" and "Stress scenarios"). Re-read it, then:
deliverable USD = receipts on or before hedge maturity with override … existing / required / additional cover …
keep the conversion at a fixed 50 points below the stressed benchmark … ALLOCATION_CAPPED also raises OVER_HEDGE …
buildLadder accepts openingBalances {USD, VND} … known limitations in build-log. Tests first. STOP."

**What Claude produced:**
- Tests first: added L03, P08, P09, O04, V07 and rewrote P03, P04, O02. Run before code: 47 passed, 8 failed, 55 total.
- `js/engine.js`:
  - `deliverableUsd(d, day, override)`.
  - New `policyInputs(d, opts)`: stress from the budget rate, maturity = latest receipt + 7, deliverable, existing cover.
  - `policyCover` now also returns `existingCoverUsd`, `requiredCoverUsd` and `additionalCoverUsd`.
  - Stressed bank rates keep a fixed point spread to the stressed benchmark.
  - `validateConfirmation` returns an OVER_HEDGE exception for the unallocated excess.
  - `buildLadder(d, { openingBalances })`, also passed through `detectExceptions`.
- `docs/build-log.md` created with "Known limitations" (stress from the budget rate; audit-chain tail deletion).
- Result: 55 passed, 0 failed, 55 total.

**What I changed:** What I changed: Checked the new results by hand (e.g. stressed Day-75 benchmark 25,250 x 0.981 = 24,770.25; Day-45 cover existing 60,000 vs required 53,000). Accepted the AI's choice to keep each bank rate's own spread rather than my hard-coded 50 points, because it also handles REF0's 20-point conversion correctly. Decided that opening balances come from the dataset now and from Open Banking later, and recorded per-invoice over-hedge detection and multi-invoice averaging as known limitations rather than extending scope.

## 2026-12-16 – Phase 2: UI on top of the engine (screens 1, 3, 5, 6, 7; roles; approvals)

**My prompt (short):** "Read CLAUDE.md. Build the UI on top of the engine. Do not change engine numbers. index.html +
css/style.css + js/ui.js … Screens 1, 3, 5, 6, 7 … placeholders for 2 and 4 … Roles … CFO Approvals panel … choice
written to the audit log … Settlement uses the chosen path (2,548.0m vs 2,549.4m) … State in localStorage; Reset
restores the dataset. STOP with the checklist." Plus decisions on Phase 1b questions (added to build-log Known limitations).

**What Claude produced:**
- `docs/build-log.md`: Known limitations for decisions #3 (portfolio-level OVER_HEDGE) and #4 (`policyInputs` with
  several invoices), plus #2 (the UI passes `usdBalances` as opening balances until Prompt 4).
- Tests first for the UI view model, K01–K06. Run before code: 55 passed, 6 failed, 61 total.
- `js/engine.js`, new functions only (existing numbers unchanged):
  - `analyse()`: one view model for the UI, including the 7 KPIs, outcome and variance vs budget.
  - `bridgeSteps()` (waterfall running totals), `resolvePath()`, `openingBalancesFromDataset()`, `parseNumber()`/`parseVndM()`.
- `index.html`, `css/style.css`, `js/ui.js`:
  - Header with dataset/role selectors, "As of Day N", banner and Reset.
  - Dashboard: 7 KPIs, CSS ladder with the black shortfall bar, top exceptions, CFO approvals.
  - Exposure & hedge policy: policy calculator with band picker and overrides, maturity options A vs B, forwards, rate records with STALE flag.
  - Settlement: matching, CSS waterfall, posting checks.
  - Exceptions with "Send to CFO"; audit log with "Verify chain" and a tamper demo.
  - Partner bank card; placeholders for screens 2 and 4.
- Result: 61 passed, 0 failed, 61 total. A Node smoke render with a stub DOM (not a browser) ran all screens, roles
  and datasets without errors.

**What I changed:** Tested every screen by double-clicking index.html. Found that "Send to CFO" in the calculator gave no feedback, and asked for a sent-state message and a disabled button. Caught a logic error: choosing Path B cleared all exceptions although the swap had only been requested, so the bank step would have been meaningless; the mismatch now stays open as AWAITING_BANK_CONFIRMATION until a confirmation is imported. Also made audit entries show the synthetic scenario date alongside real time so the log reads consistently.

## 2026-12-16 – Phase 2b: Send-to-CFO feedback, Path B pending confirmation, decision timestamps

**My prompt (short):** "Two fixes and one small change. Tests first where logic changes. 1. Bug: policy calculator
'Send to CFO' gives no feedback … 2. Choosing Path B must NOT clear MATURITY_MISMATCH or the liquidity shortfall yet …
AWAITING_BANK_CONFIRMATION … 3. Audit entries show the synthetic day and date first and the real local time second …
tidy the waterfall total label … Add the manual-test bug to docs/build-log.md. Run all tests and STOP."

**What Claude produced:**
- Tests first: B01–B03 (Path A resolved / Path B awaiting / Path B + matching swap confirmation resolved), U01
  (calendar labels), and R01–R02 (ui.js against a stub DOM: send feedback, persistence, Reset, Path B labels,
  waterfall label, audit stamp). Run before code: 61 passed, 6 failed, 67 total.
- `js/engine.js`:
  - Path B sets the mismatch and shortfall to AWAITING_BANK_CONFIRMATION (MEDIUM) unless `swapConfirmations` covers
    the mismatch (same obligation, near day = forward day, far day = new receipt day, USD ≥ mismatch).
  - `analyse()` counts AWAITING as open and adds `kpis.pendingBankConfirmation`.
  - No VND numbers changed.
- `js/data.js`: `dayDate`, `decisionStamp` and `sentLabel` for the synthetic calendar.
- `js/ui.js` + `css/style.css`:
  - The Send-to-CFO button is disabled after sending and shows the sent label.
  - Path B shows "Projected … pending bank confirmation" on the Dashboard and "Projected (pending confirmation)" on Settlement.
  - Decision times use the "Day 45 · 15 Aug 2026 · 08:31 local" format.
  - Waterfall summary "Explained VND … · residual …m".
- `docs/build-log.md`: BUG-001.
- Result: 67 passed, 0 failed, 67 total.

**What I changed:** Re-tested the Send-to-CFO flow and the Path B states by hand (button disabled, label persists after reload, exceptions stay open). Accepted the AI's point that my instruction had wrongly downgraded the liquidity shortfall: while the swap is only requested, the funding risk is unchanged, so the shortfall stays HIGH and only the mismatch drops to MEDIUM. Kept the UI smoke tests in the main suite as extra evidence.

## 2026-12-16 – Phase 3: Import & mapping (screen 2, js/import.js)

**My prompt (short):** "Read CLAUDE.md. Build screen 2 'Import & mapping' and js/import.js (pure, tested). Sources: ERP AR/AP
CSV, forward confirmations JSON, bank statement camt.053 XML (DOMParser) … 'Load sample' + file picker … field-mapping
suggester (normalised name similarity, synonyms, data-type sniffing) with confidence %, user can change, import only
after 'Approve mapping', remembered in localStorage, labelled 'AI-assisted mapping (heuristic, human-approved)' …
one validation layer … sample CSV has one deliberate error … Import writes to the audit log and recalculates
everything … STOP." Plus Phase 2b decisions (shortfall stays HIGH while Path B awaits; CLAUDE.md structure note).

**What Claude produced:**
- Phase 2b decisions:
  - B01 updated first, then the engine changed: LIQUIDITY_SHORTFALL stays HIGH while Path B awaits the bank.
  - CLAUDE.md structure note: UI tests use a fake page.
- Tests first: I01–I18 (parsers, mapping, validation, imports) and R03 (UI import flow). Run before code: 65 passed,
  21 failed, 86 total. The camt.053 tests use a small DOMParser stand-in written in tests/run.js; the browser uses the
  real DOMParser.
- `js/data.js`:
  - Sample files as strings: ERP CSV with Vietnamese headers and a deliberate error (row 4, currency "UDS"),
    forward confirmations JSON (FWD-001 already recorded + FWD-002), and a camt.053 file with 4 statements.
  - REF0 gets the same Day-75 rate path as REF-DELAY (unused by REF0's own numbers).
  - REF-POSTING receipts reference "INV-001", as a bank would.
- `js/import.js` (pure):
  - Parsers: CSV, JSON, camt.053.
  - Mapping suggester: confidence = 0.7 × name similarity + 0.3 × type sniff; no suggestion below 0.6.
  - One validation layer for all sources: schema, types, currency, entity, bank, duplicates, already recorded, totals.
  - Pure import/merge functions; an ERP schedule change creates a change record (CHG-xxx).
- `js/ui.js`, `css/style.css`, `index.html`: screen 2 with source cards, mapping table, approve, validation table,
  import, and remembered mappings. Imports and mapping approvals go to the audit log.
- Result: 86 passed, 0 failed, 86 total.

**What I changed:** Tested the mapping with the Vietnamese-header sample, corrected one field by hand and confirmed the deliberate "UDS" currency error was rejected. Rejected two sample designs that broke the demo story: a new 30,000 forward in the confirmation sample (cover would jump to 90% when the case is about timing, not cover), and a bank statement fixed to Path A with a built-in posting error. Statements now follow the CFO's chosen path and reconcile to zero; the posting error stays in its own dataset. Made Reset clear saved mappings so the approval step can be shown live.

## 2026-12-16 – Phase 3 review: validation-only forward sample, path-specific bank statements, Reset clears mappings

**My prompt (short):** "Phase 3 review – fixes, tests first: 1. Forward-confirmation sample: remove FWD-002 … FWD-001
ALREADY RECORDED, one TENOR_TOO_SHORT (2 days), one MISSING_SIGNATORY … cover must stay 60% … 2. Bank-statement sample
must follow the CFO's chosen path … both reconcile cleanly 2,548.0m / 2,549.4m, residual 0.0 … if no path: 'Choose a
path before loading Day 60–75 statements' … posting error stays only in REF-POSTING. 3. Reset also clears saved
mappings. 4. Known limitations … STOP."

**What Claude produced:**
- Tests first:
  - Rewrote I10–I12 and I15.
  - Added I15B (Path B), I15C (REF0), I15D (which sample is used), R04 (UI: path needed, then Path B reconciles) and
    R05 (Reset clears mappings).
  - Run before code: 79 passed, 12 failed, 91 total.
- `js/data.js`:
  - Forward sample is now FWD-001 / FWD-003 (2-day tenor) / FWD-004 (no signatory).
  - camt.053 samples per path:
    - Path A (spot): 2,548.0m.
    - Path B (swap legs at SIM-BANK-A, USD 10,000 transfer B→A on Day 75, 40,000 converted at 25,200): 2,549.4m.
    - REF0 (no delay): 2,552.2m.
    - REF-POSTING: its own statement with the −0.5m posting and the "FX conversion fee" label.
  - `statementSampleKey()` picks the sample.
- `js/import.js`:
  - Codes TENOR_TOO_SHORT / TENOR_TOO_LONG and MISSING_SIGNATORY (the engine's `validateConfirmation` codes are unchanged).
  - TRANSFER posting kind.
- `js/ui.js`:
  - The bank statement sample follows the chosen path; with no path chosen, the screen shows "Choose a path before
    loading Day 60–75 statements".
  - Reset clears saved mappings.
- `tests/run.js`: the fake page now gets the DOMParser stand-in.
- `docs/build-log.md`: two known limitations.
- Result: 91 passed, 0 failed, 91 total.

**What I changed:** ____
