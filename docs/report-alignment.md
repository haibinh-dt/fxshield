# Report alignment notes – fix2.0 prototype vs Final Report (17 Dec 2026)

Purpose: a short list of report corrections so the report describes what this version actually does. The report itself
was not rewritten. Sections and figures refer to the Final Report PDF (Sections 4 and 5, Appendices A, B and E; the
report has no Appendices H or I). "Keep" = still true; "Change" = text or figure no longer matches; "Check" = could not
be confirmed from the prototype or tests, so the group should verify before submission.

## Test evidence (applies to Section 5, Fig.30, Appendix A, Appendix B row 8, Appendix E3 footer)

- **Change.** "97 engine tests and 21 browser checks" describes the 14 Dec 2026 version. It is **not** evidence for
  fix2.0. Current result, run 17 Dec 2026: `node tests/run.js` → **178 passed, 0 failed, 178 total** (includes 25 UI
  tests that run ui.js against a stub DOM in Node – these are not browser checks).
- **Change.** Browser evidence for fix2.0 is separate: a scripted headless Chrome and Edge run on `file://`
  (1366×768 and 1440×900, EN and VI, all 8 screens, console errors captured; plus a Chrome run of the approval workflow,
  blocked-pop-up fallback and partial/complete bank data). See docs/build-log.md "fix2.0 browser check". Do not count it
  as "21 browser checks"; it is a different, smaller kind of evidence.
- **Change (E3).** The ids B02, B10, B14a, B14b, B15, B16, B18, B20 are old browser-check ids. Current test ids for the
  same rules: late receipt gap → E01/E02/K01; all forwards on an invoice added → E05, V07, X10; cover never exceeds deliverable
  → P02, V06; no quote, no calculation → PC02 (NEED_QUOTE); policy result 52.3% / USD 53,000 / Day 67 → P03; a
  confirmation counts once → V03, I11, R08; posting equals contract (0.5m) → E07; old rates marked → E06, Q01/Q02.
  "Uncertain receipts wait for a person" → **Check** (no current test located by title).
- **Change (chatbot).** Held-out accuracy now reported on two sets: set 2 13/19 (SEEN), set 3 14/19 (fresh, frozen
  2026-12-17). If the report quotes a chatbot figure, use these.

## Section 4 – Product and business model

- **Keep.** "FXShield does not quote, trade, hold money or tell a firm whether to hedge. The firm sets its own limit and
  the bank executes (Fig.13)." Still true; the prototype now also enforces it in a workflow.
- **Change (What it does).** Add one sentence: plans go through a two-role approval (Treasury accountant prepares and
  submits with evidence; CFO approves or returns with a reason). The approval carries a reference
  (APR-INV-001-D60-v1-…); if the terms change afterwards the approval no longer applies (NEEDS_REVIEW). Approval is not
  execution: results stay *projected* until bank data arrives.
- **Change (Technology).** "AI would only suggest how to match a client's file columns … (proposed)". The prototype has a
  **rule-based** (heuristic) mapping suggester with human approval – implemented, not AI. Fig.28 box 2 "AI column
  matching" should be dashed (proposed) or renamed "column-matching suggestions (rule-based)".
- **Change (Technology).** Add: the interface is bilingual (EN | VI) and an offline assistant explains figures with
  their sources; it refuses advice questions.

## Section 5 – Prototype and development process

- **Change (Fig.19, Steps 1–3).** The screenshot shows the old dashboard. Retake it from the new Overview (scenario
  REF-DELAY): lead "USD 10,000 short on Day 60.", position strip, "What needs attention" table, dated USD flows chart.
  Callouts: (1) cover 60% – keep; (2) "funding need, not a loss" – keep (the table says "Funding need USD 10,000 (not a
  loss)"); (3) balance +50,000 / −10,000 / +40,000 – keep; (4) "Two high-priority items" → now **one case with two
  linked findings** (MATURITY_MISMATCH + LIQUIDITY_SHORTFALL), owner Treasury accountant, due by Day 58.
- **Add (Steps 1–3).** Day 60 (Sun 30 Aug 2026) is marked as a weekend; no holiday calendar is modelled. This also
  answers the Limitations sentence "Calendar days stand in for working days" (keep it, add "weekends are marked").
- **Change (Fig.21, Step 4).** The policy screen now checks the policy **with existing contracts**: REF-DELAY, 3-month
  bad case → stress shortfall VND 31.9m (31,888,000) ≤ limit 40m → within limit, additional cover USD 0; the timing gap
  of USD 10,000 on Day 60 is shown separately. The 52.3% / USD 53,000 figure is the pre-delay, no-contract view
  (still reproduced by test P03, as in Appendix E2). Callout 2 "Without a quote, the screen gives no result" – keep
  (NEED_QUOTE, additional cover shown as "–"). Callout 4 "A severe move would need USD 12,000 more" – **Check** against
  the new screen before keeping it.
- **Keep (When the policy cannot be met).** Implemented as the dashed "Exercise: start with no hedge" box, which cites
  "Section 5, Step 4; Appendix E2" and reproduces 50.0% / USD 50,000 (limit 40m) and 60.0% INFEASIBLE → CFO (limit 30m)
  (tests PC03, R01).
- **Add (Step 4 or a new paragraph).** The CFO compares Path A (spot purchase on Day 60, VND 2,548.0m) and Path B
  (term-change swap, VND 2,549.4m) with a sensitivity to the Day-75 conversion rate: 25,200 → 2,548.0 / 2,549.4;
  25,340 → both 2,555.0 (crossing); 25,400 → 2,558.0 / 2,557.4. No path is recommended.
- **Change (Fig.24, Step 5).** The bank window now opens only after CFO approval, from the accountant, and shows the
  client approval reference. A confirmation that echoes the reference is VERIFIED; one without it is recorded as
  "internal approval unverified" and needs a CFO post-review. If pop-ups are blocked, the confirmation is downloaded as
  .json and imported (Import → Forward confirmations). Retake the screenshot.
- **Check (Fig.24, "A separate example": sell USD 40,000 for Day 82).** The forward-confirmation sample is
  validation-only; confirm the screen still shows this example before keeping the sentence.
- **Keep (Figs 25–27, settlement).** Path A values are unchanged: 2,548.0m; market −32.5, forward +24.0, spread −2.5,
  fee −1.0; REF-POSTING 1,259.5m vs 1,260.0m → −0.5m and fee review (Circular 02/2021 Art. 8, flag only).
  **Change (Fig.25 screenshot):** retake – settlement now shows *Projected / Partial / Actual* and per-bank data coverage.
- **Add (Step 6).** Partial data: with only SIM-BANK-A data, the final result is withheld ("1 of 2 expected banks
  received"; observed VND 1,542.4m, VND 1,007.0m still expected). A duplicate posting is counted once and flagged.
- **Keep (Limitations)**, and add: chatbot answers in Vietnamese only for core intents; one-turn follow-ups.

## Appendix A – AI-use statement

- **Change.** Add: on 17 Dec 2026 Claude Code also implemented the fix2.0 changes (approval workflow, partial-data
  handling, bilingual interface, redesign, simulated quote comparison) under a written master prompt; the group reviews
  the diff and commits.
- **Change.** "The last recorded run, on 14 December, passed 97 engine tests and 21 browser checks" → keep as history if
  wanted, but add the fix2.0 run: 178/178 on 17 Dec 2026, plus a separate headless browser check.

## Appendix B – Prompt log

- **Change.** Add a row 9: 17 Dec 2026 · "FXSHIELD | MASTER IMPLEMENTATION PROMPT" (financial controls, redesign, EN|VI,
  quotes, import/banks/settlement/cases) · produced: fix2.0 code, 178 tests, docs · "What the group changed: ____"
  (student completion). Row 8's "97 tests, 21 browser checks" stays as the 14 Dec record.

## Appendix E – Financial logic and prototype testing

- **Keep (E1).** Budget 2,560.0; market −32.5 / −32.5 / −30.0; forward +24.0; spread −2.5 / −2.5 / −0.8; fee −1.0;
  unexplained −0.5 / 0.0 / 0.0; actual 2,547.5 / 2,548.0 / 2,552.2. All reproduced by the engine reference tests.
- **Keep (E2).** 50.0% / USD 50,000 feasible; 60.0% infeasible → CFO; 52.3% / USD 53,000 / Day 67. **Check** the
  severe row (71.7%, USD 72,000, "USD 12,000 beyond the existing 60,000") – not re-verified in this pass.
  **Add:** "with existing contracts (Day 45): stress shortfall VND 31.9m ≤ 40m → additional 0".
- **Change (E3).** Replace the old ids and the footer as described under "Test evidence".
- **Keep (E4).** Cost of the 15-day gap (0.83 + 1.00 = 1.83) is a report calculation, not a prototype output.
