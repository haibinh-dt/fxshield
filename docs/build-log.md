# Build log

Bug reports use this format: symptom, how found, root cause, fix, regression test id.

## Bugs

### BUG-001 – Policy calculator "Send to CFO" gives no feedback (2026-12-16)
- **Symptom:** On Exposure & hedge policy, an INFEASIBLE result shows "Send to CFO". Clicking it changed nothing
  visible on the calculator; the button stayed active, so it looked broken and could be clicked again.
- **How found:** Manual test by me (double-clicking index.html, Treasury accountant role, overrides 24,700 / 30 / 50,000).
- **Root cause:** The click handler did store the case (PC-1) and write the audit entry, but the calculator result
  was rendered only from the engine output and never looked at the stored cases. So there was no confirmation, and
  each extra click created a duplicate case (PC-2, PC-3, …) in the CFO approvals panel.
- **Fix:** The calculator now looks up a case already sent with the same inputs. If one exists, the button is
  disabled and the label "Sent to CFO – Day 45 (15 Aug 2026), hh:mm local" is shown with the case id and status. The
  click handler ignores repeat sends. The case is stored in localStorage; Reset clears it.
- **Regression test:** R01 (UI loaded against a stub DOM in tests/run.js; also checks persistence and Reset), U01
  (label format).


## Known limitations

- **Stress is measured from the budget rate (open decision #2, Phase 1).** The policy calculator applies the stress
  percentage to the budget rate (25,600 × (1 − 3.7%) = 24,652.8), not to the current spot or forward rate. This is
  deliberate: the budget rate is the company's planning baseline and the loss limit is set against budget. Effect: if
  spot has already moved away from budget, the stressed rate does not start from today's market. Recorded in CLAUDE.md
  ("Policy calculator details"); covered by tests P03 and P08.
- **Audit chain cannot detect deletion of the newest entry.** `auditVerify` recomputes every hash and checks each
  `prevHash` link, so editing any entry or deleting any entry except the last is detected (tests A03, A04). Removing
  the newest entry leaves a shorter chain that is still internally valid. Detecting this needs an external anchor
  (e.g. storing the latest hash and entry count somewhere the editor cannot change), which the file:// prototype does
  not have.
- **OVER_HEDGE in `detectExceptions` is portfolio-level only (Phase 1b decision #3, accepted for the single-invoice
  demo).** It compares total forwards with total net exposure. A forward over-allocated to one invoice while another
  invoice is unhedged is not flagged there; it is caught only when the confirmation is checked by
  `validateConfirmation` (ALLOCATION_CAPPED + OVER_HEDGE, test V07).
- **`policyInputs` simplifies multi-invoice inputs (Phase 1b decision #4, accepted for the single-invoice demo).** The
  budget rate is the VND-weighted average across invoices, and the hedge maturity is the latest receipt across all
  invoices + 7 days. With one invoice (INV-001) this is exact; with several invoices a per-invoice calculation would
  be needed.
- **Ladder opening balance (Phase 1b decision #2).** `buildLadder` defaults to 0; the UI passes the dataset's
  `usdBalances` as `openingBalances` until Prompt 4 replaces them with Open Banking balances.
- **Forwards maturing after the last receipt need a timing component in the bridge (Phase 3 review).** `settle`
  converts surplus USD on the day it arrives and does not hold USD for a later delivery. A new hedge on the Day-82 rule
  (latest receipt Day 75 + 7-day buffer) would deliver USD that arrived on Day 75, so settlement reports a Day-82
  shortfall. Supporting it needs: carrying USD between days, a Day-82 benchmark, and a "timing" component in the
  variance bridge (USD valued at the receipt-day benchmark but delivered at the forward value-day benchmark). Until
  then, new hedges are not imported from the forward-confirmation sample (it is validation-only).
- **Single-group numbers like "100.000" are ambiguous (Phase 3 review).** `parseAmount` reads "1.259.500.000" (two or
  more dot groups) as Vietnamese thousands, but a single group such as "100.000" is treated as a decimal (100.0), not
  as 100,000. ERP exports should use "100,000" or "100000"; an ambiguous value in a USD amount column can pass type
  checks with the wrong magnitude, so totals checks (invoice total) are the safety net.
