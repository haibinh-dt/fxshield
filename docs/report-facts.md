# FXShield – report facts (facts only, no prose)

## fix2.0 facts (17 Dec 2026) – use these for the current version

Source: the repository on 17 Dec 2026 after the master implementation prompt (branch fix2.0, not committed).
Everything below the line "Source of every fact: … 16 Dec 2026" describes the earlier version and is kept as history.

- Tests (`node tests/run.js`, 17 Dec 2026): **178 passed, 0 failed, 178 total**. Baseline before fix2.0: 145/145.
  - engine reference 47/47 · policy & options 15/15 · workflow & approval 5/5 · partial bank data 6/6 ·
    validation & import 24/24 · mapping 5/5 · open banking & confirmations 19/19 · rates 2/2 · language 2/2 ·
    chatbot 24/24 · UI smoke 25/25 (stub DOM, no browser) · audit 4/4
  - X10 (engine reference): REF0 with FWD-001 at USD 80,000 + identical FWD-002 USD 80,000 on INV-001 → hedged
    USD 160,000, cover 160%, OVER_HEDGE USD 60,000 (VND 1,518.0m at the Day-60 benchmark 25,300), sources FWD-001, FWD-002.
- Held-out chatbot (report only): set 2 tests/chat-heldout.js 13/19 = 68.4% (SEEN); set 3 tests/chat-heldout-3.js
  14/19 = 73.7% (fresh, frozen 2026-12-17 before its first run; no tuning afterwards).
- The report's "97 engine tests and 21 browser checks" (14 Dec) is not evidence for this version.
- Browser evidence: scripted headless Chrome/Edge on file:// – see docs/build-log.md "fix2.0 browser check".
- App files (index.html, bank-portal.html, css/, js/): 6,165 lines (`wc -l`): index.html 74, bank-portal.html 204,
  css/style.css 251, js/chat.js 817, js/data.js 376, js/engine.js 1,211, js/i18n.js 403, js/import.js 644,
  js/openapi.js 379, js/quotes.js 157, js/ui.js 1,439, js/workflow.js 210.
- New reference numbers (all tested): partial data A only → observed VND 1,542.4m, outstanding VND 1,007.0m (PD01);
  policy with contracts → shortfall VND 31,888,000, additional 0 (PC01); sensitivity on the Day-75 conversion rate
  25,200 → 2,548.0 / 2,549.4, 25,340 → 2,555.0 both (crossing), 25,400 → 2,558.0 / 2,557.4 (SN01); quote difference
  10 VND × USD 10,000 = VND 100,000 (Q01); duplicate posting held out VND 1,008.0m (PD03).
- Bugs fixed in fix2.0: BUG-009 – BUG-022 (docs/build-log.md). Report corrections: docs/report-alignment.md.

---


Source of every fact: the repository on 16 Dec 2026, after Prompt 6. Test numbers are from `node tests/run.js`.

## Files (line counts, `wc -l`)

| File | Lines | Role |
|---|---|---|
| index.html | 55 | app entry (run) |
| bank-portal.html | 175 | simulated bank platform (run) |
| css/style.css | 239 | styles (run) |
| js/data.js | 376 | synthetic data + sample files (run) |
| js/import.js | 625 | parsing, validation, mapping (run) |
| js/openapi.js | 370 | mocked Open API + bank hand-off (run) |
| js/engine.js | 897 | pure finance functions (run) |
| js/chat.js | 718 | offline chatbot (run) |
| js/ui.js | 1235 | rendering, roles, events (run) |
| README.md | 202 | instructions (marker) |
| CLAUDE.md | 82 | build rules (evidence) |
| tests/run.js | 1722 | test suite (evidence) |
| tests/chat-heldout.js | 26 | held-out chatbot questions (evidence) |
| docs/build-log.md | 239 | bugs, checks, limitations (evidence) |
| docs/prompt-log.md | 486 | phase log (evidence) |
| docs/report-facts.md | 188 | this file (evidence) |

- App files (index.html, bank-portal.html, css/, js/): 4690 lines.

## Tests (node tests/run.js)

- Total: 145 passed, 0 failed, 145 total.
- By group:
  - engine reference 39/39 – D, X, L, E, S, K, B, U, F tests
  - policy & options 15/15 – P, M, O tests
  - validation & import 23/23 – I and V tests other than the mapping ids
  - mapping 5/5 – I02, I03, I04, I05, I17
  - open banking & confirmations 19/19 – OA and C (swap confirmation) tests
  - chatbot 24/24 – CH01–CH24
  - UI smoke 16/16 – R01–R16 (stub DOM, no browser)
  - audit 4/4 – A01–A04
- Group rule: `groupOf(id)` in tests/run.js strips the trailing number/letter from the id.
- Test history (before code → after code), from docs/prompt-log.md:
  - Prompt 5: 132/132
  - 5b: 130 pass / 8 fail of 138 → 138/138
  - 5b review: 135/3/138 → 138/138
  - Chatbot v2: 137/5/142 → 142/142
  - Prompt 6: 142/1/143 (R15 written first) → 143/143
  - Phase 6 review: 143/1/144 (R16 first) → 144/144; then 144/1/145 (CH24 first) → 145/145
- Held-out chatbot test: `tests/chat-heldout.js`. It is report only and never fails the suite.

## Reference numbers and the functions that produce them (all in js/engine.js unless named)

- Exposure INV-001 USD 100,000. Budget rate 25,600. Budget VND 2,560.0m. Hedged USD 60,000 (FWD-001 at 25,700, Day 60, SIM-BANK-A). Cover 60.0%. Unhedged USD 40,000. Produced by `buildExposure`. Tests X01, K01.
- Day-45 change CHG-001: Day 60 USD 100,000 → Day 60 50,000 + Day 75 50,000. Data: `FXData` REF-DELAY. ERP import route: `FXImport.importErp`. Tests D03, I09.
- MATURITY_MISMATCH USD 10,000 Day 60, and LIQUIDITY_SHORTFALL USD 10,000 (VND 253.0m). Produced by `computeMismatches`, `buildLadder` and `detectExceptions`. Tests E01–E03, L01.
- Ladder REF-DELAY: Day 60 −10,000; Day 75 +40,000. After the swap confirmation: Day 60 0; Day 75 40,000. Produced by `buildLadder`. Tests L01, C05.
- Path A (spot):
  - buy USD 10,000 Day 60 at 25,300 = VND 253.0m;
  - actual VND 2,548.0m;
  - bridge: market −32.5, forward +24.0, swap 0, spread −2.5, fees −1.0, residual 0.0.
  - Produced by `settle` and `varianceBridge`. Tests S01, S02.
- Path B (term-change swap):
  - near leg buy 10,000 @ 25,300; far leg sell 10,000 Day 75 @ 25,340; convert 40,000 @ 25,200;
  - VND 2,549.4m;
  - bridge: market −32.5, forward +24.0, swap +0.9, spread −2.0, fees −1.0, residual 0.0.
  - Produced by `settle` and `varianceBridge`. Tests S03, S04.
- REF0 (no delay): 40,000 converted at 25,280 → VND 2,552.2m. Bridge: market −30.0, forward +24.0, spread −0.8, fees −1.0. Produced by `settle` and `varianceBridge`. Test S05.
- REF-POSTING:
  - bank-recorded VND 2,547.5m, explained 2,548.0m, residual −0.5m;
  - POSTING_DIFFERENCE: 1,259.5m posted vs 1,260.0m;
  - FEE_REVIEW: VND 1.0m "FX conversion fee", Circular 02/2021 Art. 8, no ruling.
  - Produced by `settle` (postingChecks) and `detectExceptions`. Tests S06, E07, E08, OA07.
- Variance vs budget: Path A −12.0m; Path B −10.6m; REF0 −7.8m; REF-POSTING −12.5m. Produced by `analyse`. Tests K02, K03.
- Bridge waterfall (Path A): 2,560.0 > 2,527.5 > 2,551.5 > 2,551.5 > 2,549.0 > 2,548.0. Produced by `bridgeSteps`. Test K04.
- Policy calculator:
  - formula: h = (unhedgedLoss − lossLimit) / (Q × (forward − stressedSpot)), USD rounded up to 1,000. Produced by `policyCover`.
  - Stress 24,700, limit 40m → 50.0%, USD 50,000, FEASIBLE. Test P01.
  - Limit 30m → 60.0%, USD 60,000 > deliverable 50,000 → INFEASIBLE, to CFO. Test P02.
  - 3.7% from budget → 24,652.8 (`stressedRate`). Pre-delay: maturity Day 67, deliverable 100,000 → 52.3%, USD 53,000, FEASIBLE. Test P03.
  - At Day 45 (REF-DELAY): maturity Day 82, deliverable 100,000, required USD 53,000, existing 60,000, additional 0. Produced by `policyInputs` and `policyCover`. Test P08.
  - Defaults (3 months, bad, VND 40m, first forward rate): `POLICY_DEFAULTS` / `policyDefaults`. Test CH23.
- Maturity rules:
  - new hedge = latest receipt + 7 days → Day 67 before the delay, Day 82 after (`newHedgeMaturityDay`);
  - swap far leg = Day 75 (`swapFarLegDay`);
  - tenor 3–365 days (`tenorOk`).
  - Tests M01, M02.
- Stress bands (data.js):
  - 1m 0.5 / 1.9 / 4.1%;
  - 3m 0.9 / 3.7 / 6.5%;
  - 6m 1.3 / 4.9 / 8.2%.
  - Test D04.
- Maturity options under 1m moves (`maturityOptions`):
  - bad down: A VND 2,528,819,500 (2,528.8m), B VND 2,530,210,000 (2,530.2m);
  - bad up: A 2,567.2m, B 2,568.6m;
  - the bank conversion keeps a fixed 50-point spread.
  - Tests O02, O04.
- Swap confirmation SWP-INV-001-D60-D75: 25,300 / 25,340, dealer ref SIMA-DLR-D45-60-75-10000. Produced by `FXOpenAPI.createConfirmation`. Checked by `validateConfirmation`; recorded by `swapConfirmed` and `FXOpenAPI.applyConfirmation`. Tests C01, OA14, OA15.
- Indicative SIM-BANK-A curve: Day 60 25,300; Day 75 25,340; Day 82 25,358.7. Produced by `FXOpenAPI.indicativeRate`. Test OA11.
- Consent CNS-SIMA-D45-1: 4 read-only scopes, expires Day 135 (13 Nov 2026), no payment initiation. Produced by `FXOpenAPI` consent functions. Tests OA01, OA02.
- Open API feed Path A, both banks: balances VND 6,289.0m + 3,259.0m, actual 2,548.0m, residual 0.0, as of Day 76. Test OA05.
- Open API feed Path B, both banks (REF-DELAY): VND 6,542.4m + 3,007.0m, 2,549.4m, residual 0.0. Stub-DOM demo run, Prompt 6.
- REF0 + imported Day-45 change + Path B, both banks: SIMA-VND 6,541.4m, SIMB-VND 3,008.0m (FEE-D60 posted at SIM-BANK-A), 2,549.4m, residual 0.0. Path A on the same route: 2,548.0m, residual 0.0. Produced by `FXData.statementSet`, `FXOpenAPI.mockApiResponse`, `settle`. Test R16.
- ERP sample: 3 rows, 2 valid, 1 rejected (row 4 "UDS" → CURRENCY_NOT_SUPPORTED), valid total USD 100,000. Produced by `FXImport.parseCsv` and `FXImport.validate`. Test I07.
- Mapping confidence: name × 0.7 + type × 0.3, minimum 60.0%. "Loai CN" 73.8%; "Ghi chú" no match (best 35.4%). Produced by `FXImport` mapping suggester. Tests I03, I04.
- Audit: SHA-256 hash chain. Produced by `auditAppend` and `auditVerify`. Tests A01–A04.

## Bugs (docs/build-log.md)

- **BUG-001** – Policy calculator "Send to CFO" gave no feedback; repeat clicks made duplicate cases.
  - How found: manual browser test.
  - Fix: look up an already-sent case; button disabled + "Sent to CFO – Day 45 (15 Aug 2026), hh:mm local"; repeats ignored.
  - Tests: R01, U01.
- **BUG-002** – Chat jumped to the top after "Go to screen" / "Show how I understood this".
  - How found: manual browser test.
  - Fix: a screen render no longer rebuilds the drawer; per-message update of `#chat-msg-N`; scrollTop kept.
  - Test: R14.
- **BUG-003** – "explain maturity ladder" was answered as a gap question ("Yes. On Day 60…").
  - How found: manual browser test.
  - Fix: intent 9 "concept" (11 concepts); question-type detection, Yes/No only for yes/no questions.
  - Tests: CH15, CH16.
- **BUG-004** – Guardrail missed "is it a good time to buy a forward" (it went to the glossary).
  - How found: held-out set 1 (guardrail 1/2).
  - Fix: general advice patterns in English and Vietnamese, checked before any intent; the forecast pattern needs a currency word and a rise/fall verb.
  - Tests: CH20, CH12.
- **BUG-005** – Decision stamps showed the current as-of day (Day 76 after a feed) instead of the decision day (Day 45).
  - How found: Prompt 6 scripted stub-DOM demo walk-through.
  - Fix: store the as-of day with each stamp (choice, escalation, policy case, saved mapping).
  - Test: R15.
- **BUG-006** – Empty brackets "()" after a schedule line with no receiving bank (REF0 after the ERP import).
  - How found: Prompt 6 walk-through.
  - Fix: brackets only when a bank is present.
  - Test: R15.
- **BUG-007** – REF0 + imported Day-45 change + Path B + feeds → residual +1.0m. FEE-D60 MISSING, unmatched posting API-SIMB-20260914-0005, bank-recorded 2,550.4m.
  - How found: Prompt 6 walk-through.
  - Fix (Phase 6 review): the Path A/B bank data (feed and statement) is built for the active dataset (`FXData.statementSet`): charges follow `d.charges` and closing balances are recomputed. REF-DELAY bank data unchanged.
  - Test: R16.
- **BUG-008** – A follow-up after a concept answer ("explain maturity ladder" → "and on day 75?") repeated the concept.
  - How found: Prompt 6 walk-through.
  - Fix: a follow-up with a day, bank or record switches to the concept's data intent (maturity ladder → gap, cover → exposure, confirmation → options, open banking consent → consent).
  - Test: CH24.

## Chatbot held-out results

Common to both sets: 19 questions, dataset REF-DELAY, no previous question; the questions are not in the intent examples (CH19).

**Official set (tests/chat-heldout.js, formerly set 2).**
- v1 baseline: 12/19. One question was also an example at the time; it was removed from the examples afterwards.
- v2: 13/19 = 68.4%.
  - By intent: exposure 0/2, gap 1/2, bridge 0/2, exception 2/2, options 2/2, openbanking 2/2, glossary 2/2, simulated 2/2, guardrail 2/2, unknown 0/1.
  - v2 misses:
    - "what share of the receivable is protected" → unknown (0.346)
    - "minh da hedge duoc bao nhieu phan tram" → unknown (0.373)
    - "will our dollar account go below zero" → unknown (0.178)
    - "why are we 12 million below budget" → unknown (0.389)
    - "tai sao ket qua thap hon ngan sach" → consent (0.402)
    - "how do I bake bread" → simulated (0.418)

**Retired set 1 (in docs/build-log.md, removed from the suite before Prompt 6).**
- v1: 13/19.
- v2: 15/19.
- It revealed BUG-004.

**Other.**
- Not tuned to the held-out sets: no held-out sentence was added to the examples or synonyms.
- Follow-up after a concept answer: "explain maturity ladder" → "and on day 75?" → gap answer for Day 75 (BUG-008, CH24). Follow-ups carry one turn only (Known limitations).

## Manual browser checks (by the student, file://)

All on 16 Dec 2026:

| Check | Chrome | Edge |
|---|---|---|
| Test 1 – CFO Path B → bank-portal.html → Confirm deal → postMessage round trip, mismatch cleared | Pass | Pass |
| Test 2 – the same confirmation again → DUPLICATE_ID rejected | Pass | Pass |
| Test 3 – pop-up blocked → notice + fallback | Pass | Pass |

- Test 3 was run with the old paste box. The download-and-import fallback is covered by R08 and R11 (stub DOM only), not yet by a manual browser check.
- No browser check has been recorded for the Prompt 6 changes (R15 fixes) or the README demo guide.

## Code audit (Prompt 6)

- Not found in index.html, bank-portal.html, css/ or js/: `type="module"`, `fetch(`, http:// or https:// resources, password inputs, real bank names, `console.log`.
- "OTP" appears once, as text in the bank-portal sign-in button ("the real bank would use its own login and OTP"). It is not an input.
- FORWARD remains only in:
  - engine `validateConfirmation` (labels imported forward confirmations);
  - test OA14, which checks that a FORWARD hand-off is rejected.
- ui.js arithmetic: chart geometry (ladder bars, bridge waterfall, confidence bars) only.
- chat.js arithmetic: score rounding only.
- Fixed: hardcoded placeholder "e.g. 24,700" in the ui.js forward-rate input → "VND per USD, optional".
