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
