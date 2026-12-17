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

### BUG-002 – Chat jumps to the top after "Go to screen" or "Show how I understood this" (2026-12-16)
- **Symptom:** In the "Ask FXShield" drawer, after scrolling down through several answers, clicking "Go to screen" or
  "Show how I understood this" scrolled the chat back to the first message.
- **How found:** Manual test by me in the browser (Phase 5 checklist).
- **Root cause:** Both clicks rebuilt the whole drawer. "Show how I understood this" was one global toggle that called
  `renderChat()`. "Go to screen" ran the normal `render()`, which also called `renderChat()`. Replacing the drawer's
  innerHTML creates a new `.chat-log` element, so its scrollTop starts at 0.
- **Fix:** A screen render no longer touches the drawer. The drawer is rebuilt only when it opens, when a message is
  added (then it scrolls to the bottom), and on a dataset, role or Reset change (then the old scrollTop is restored).
  "Show how I understood this" and the new "More detail" are now per message: the click replaces only that message's
  `#chat-msg-N` and keeps the log's scrollTop.
- **Regression test:** R14: the drawer's innerHTML is not rewritten and scrollTop stays at 137 after the toggles and
  "Go to screen"; a new message sets scrollTop to scrollHeight.

### BUG-003 – "explain maturity ladder" answered as a gap question ("Yes. On Day 60…") (2026-12-16)
- **Symptom:** Asking "explain maturity ladder" returned the Day-60 gap answer, which began "Yes. On Day 60…": a
  yes/no reply to a question that was not a yes/no question, about a day the user did not name.
- **How found:** Manual test by me in the browser.
- **Root cause:** No intent covered "explain a concept or screen". The closest examples ("show the maturity ladder")
  belong to the gap intent, so the classifier chose gap with a high score. The gap answer used the shortfall day by
  default and always started with "Yes." when there was a gap, whatever the question type.
- **Fix:** New intent 9 "concept" (11 concepts) for explain/what-is questions about a concept that carry no data cue
  (our, status, current, which, list, a day, a bank, a record id). Each answer: 2 explanation sentences + the live
  numbers + "Go to screen". Question type detection (yes/no, why, how, explain): only yes/no questions start with
  "Yes."/"No.".
- **Regression test:** CH15 (concepts; "explain maturity ladder" → concept, no Yes/No), CH16 (question types).

### BUG-004 – Chat guardrail missed an advice question ("is it a good time to buy a forward") (2026-12-16)
- **Symptom:** "is it a good time to buy a forward" got the glossary definition of a forward instead of the fixed
  no-advice reply. The answer gave no advice, but the guardrail did not fire and no CHAT_GUARDRAIL entry was logged.
- **How found:** Held-out evaluation, set 1 (tests/chat-heldout.js, Phase 5b review): guardrail 1/2.
- **Root cause:** The v1 guardrail patterns were narrow lists tied to verbs: "should … hedge/buy/sell…",
  "how much to hedge", "co nen", forecast words. A timing question ("good time to …") matched none of them. The v1
  forecast pattern was also too loose in the other direction: "will … dollar … go" caught "will our dollar account go
  below zero", which is a gap question (found in the set-2 baseline run).
- **Fix:** General advice patterns, still checked before any intent:
  - English: "good/right/best time to", "should we/I", "when to buy/sell/hedge/convert/lock", "recommend/advise/
    suggest", "best/cheapest bank", "will USD/VND/the rate rise/fall/go up/go down…", "predict/forecast/outlook".
  - Vietnamese: "co nen", "nen … khong", "nen chon", "du bao", "ty gia se".
  - The forecast pattern now needs a USD/VND/rate word and a rise/fall-type verb.
- **Regression test:** CH20 (15 advice phrasings incl. the set-1 question, 8 data questions that must not be caught),
  CH12.


### BUG-005 – Decision stamps show the current as-of day, not the day of the decision (2026-12-16)
- **Symptom:** The CFO chose Path B on Day 45. After the Open API feed moved the as-of day to Day 76, Settlement and the
  dashboard showed "chosen by CFO: Day 76 · 15 Sep 2026". The same applied to escalations, policy cases and saved
  mappings.
- **How found:** Prompt 6 final check: scripted demo walk-through on the stub DOM (no browser).
- **Root cause:** Only the local clock time was stored with each decision. `when()` in ui.js added the *current*
  as-of day when displaying it.
- **Fix:** Each stamp now also stores the as-of day at the moment of the decision: `choiceDay`, escalation
  `day`/`ackDay`, policy case `sentDay`/`decidedDay`, saved mapping `day`. `when(iso, day)` uses that day
  and falls back to the current as-of day only for state saved before this fix.
- **Regression test:** R15.

### BUG-006 – Empty brackets "()" after a schedule line with no receiving bank (2026-12-16)
- **Symptom:** After the ERP import on REF0, screen 3 showed "Day 75: USD 50,000 ()".
- **How found:** Prompt 6 demo walk-through.
- **Root cause:** ui.js printed the brackets around `receivingBank || ''`. The imported schedule line has no bank.
- **Fix:** The brackets are shown only when a receiving bank is present.
- **Regression test:** R15 (second part).

### BUG-007 – REF0 + imported Day-45 change + Path B reconciles with residual +1.0m (2026-12-16)
- **Symptom:** Start on "Reference case – no delay" (REF0), import the ERP sample (which records the Day-45 change),
  choose Path B and connect both banks. Settlement shows FEE-D60 "Account service charge" MISSING, an unmatched
  posting API-SIMB-20260914-0005, bank-recorded VND 2,550.4m and residual +1.0m instead of 2,549.4m / 0.0.
- **How found:** Prompt 6 demo walk-through (stub DOM).
- **Root cause:** The Path A/B bank data (camt.053 sample and Open API feed, both built from `STATEMENT_SETS`) was
  fixed data written for REF-DELAY, whose expected charge is FEE-D75 at SIM-BANK-B. REF0 expects its own charge
  FEE-D60 at SIM-BANK-A. The banks posted a charge the dataset did not expect and missed the one it did.
- **Fix (Phase 6 review):** New `FXData.statementSet(d, key)` / `statementXml(d, key)` build the Path A/B bank data
  for the active dataset. Charge entries follow `d.charges`: unexpected ones are dropped, missing ones are added to that
  bank's VND statement with the next bank reference (FEE-D60 → SIMA-20260830-0006), and the closing balance is recomputed.
  The feed (`mockApiResponse`) and the "Load sample" statement on screen 2 both use it.
  - REF0 + change + Path B now gives 2,549.4m, residual 0.0, with balances SIMA-VND 6,541.4m and SIMB-VND 3,008.0m.
  - REF-DELAY's bank data is byte-identical to before.
- **Regression test:** R16. It covers Path B via the feeds, Path B via the statement, and Path A via the feeds, and
  checks that the REF-DELAY A/B statements are unchanged.

### BUG-008 – A follow-up after a concept answer repeated the concept (2026-12-16)
- **Symptom:** "explain maturity ladder" then "and on day 75?" returned the maturity-ladder explanation again, not the
  Day-75 balance.
- **How found:** Prompt 6 demo walk-through (stub DOM).
- **Root cause:** A follow-up always reused the previous intent. After a concept answer, that intent is "concept", which
  ignores days, banks and records.
- **Fix:** If the previous answer was a concept and the follow-up names a day, bank or record, it switches to the
  concept's related data intent:
  - maturity ladder → gap
  - cover → exposure
  - confirmation → options
  - open banking consent → consent

  A follow-up without such an entity ("why?"), or after a concept with no related data intent, stays on the concept.
- **Regression test:** CH24.

## fix2.0 (2026-12-17) – master implementation prompt

Baseline before any fix2.0 change: `node tests/run.js` → 145 passed, 0 failed, 145 total; held-out set 2 13/19.
After fix2.0: **175 passed, 0 failed, 175 total**. Each bug below got a failing test first, then the fix.
Old expectations that encoded a defect were changed only with a "CHANGED (fix2.0 …)" comment and a stronger assertion
(K02, B02, B03, OA11, OA15, CH05–CH08, CH23, R11, R15). Old UI tests R01–R10, R12, R13, R15, R16 were replaced
because the screens they addressed were redesigned; the block comment above the new R tests lists what each covers.

### BUG-009 – Approval could be bypassed by role switch or stale status
- Symptom (brief §2A, confirmed with failing tests WF01–WF03 before the fix): actions were not re-checked for role and
  status at the moment of the action, and an approval was not bound to the terms it approved.
- How found: fix2.0 brief §2A; reproduced by tests written first.
- Root cause: status and role rules lived in ui.js render code, not in a shared function.
- Fix: js/workflow.js state machine (prepare/submit/approve/return, terms hash, approval reference
  APR-<obl>-D<day>-v<ver>-<hash8>); every handler re-checks through it and refusals are audited (ACTION_REFUSED).
- Regression: WF01–WF03, R02, R07, R20.

### BUG-010 – Approval treated as execution
- Symptom (brief §2C): an approved plan was treated as if it had been executed (old K02/B02 expected the approved
  path to resolve the exceptions).
- Root cause: settlement and exception status used the CFO choice as if it were a posted trade.
- Fix: PLAN_APPROVED / AWAITING_BANK_CONFIRMATION stay open; only bank evidence resolves; settlement PROJECTED until data.
- Regression: K02, B02, WF04, R23 (expectations changed with reasons).

### BUG-011 – Partial bank data shown as a final result
- Symptom (brief §2B): with only SIM-BANK-A data the settlement reported a result as if complete.
- Root cause: settlement used postings as soon as any existed; no per-bank coverage.
- Fix: engine `dataCoverage` (RECEIVED / NOT_YET_DUE / STALE / NOT_RECEIVED / REVOKED / EXPIRED); outcome PARTIAL with
  observed VND 1,542.4m and VND 1,007.0m outstanding, "1 of 2 expected banks received"; result withheld everywhere.
- Regression: PD01–PD05, R17.

### BUG-012 – Inter-bank USD transfer assumed
- Symptom (brief §2D): the Path B far leg at SIM-BANK-A was covered by USD received at SIM-BANK-B on Day 75 without
  any transfer (old B03 did not check it).
- Fix: per-bank positions; INTERBANK_TRANSFER_REQUIRED flagged, not assumed.
- Regression: B03 (changed with reason), BP01.

### BUG-013 – Duplicate posting double counted
- Symptom: the same posting in a statement and a feed counted twice (VND 3,557.4m).
- Fix: first posting counts, the rest are held out of totals and flagged DUPLICATE_POSTING; result 2,549.4m.
- Regression: PD03.

### BUG-014 – USD held in reserve was converted anyway
- Fix: reserved USD (`reservedUsd: [{day, usd}]`) is not converted; same-day conversion assumption labelled.
- Regression: RS01.

### BUG-015 – "100.000" silently read as 100.0
- Fix: single-group dotted numbers in amount fields are AMBIGUOUS_NUMBER_FORMAT until the user confirms the format.
- Regression: IM01.

### BUG-016 – Quote typo accepted (2535 instead of 25,350)
- Fix: plausibility band 20,000–35,000 → RATE_IMPLAUSIBLE; quote snapshot keys include price type (LISTED vs FIRM).
- Regression: Q02, R21.

### BUG-017 – Unsolicited confirmation recorded as approved
- Fix: classification VERIFIED / UNVERIFIED / CONFLICT against the approval reference; unverified ones say
  "internal approval unverified" and need a CFO post-review ("Reviewed after execution (not a prior approval)").
- Regression: OA15 (changed with reason), WF05, R08.

### BUG-018 – Weekend value dates not visible
- Fix: dates show the weekday; weekend days marked; no holiday calendar implied.
- Regression: WK01.

### BUG-019 – Policy check ignored existing contracts; "additional 0" shown while a quote was still needed
- Fix: policy check with existing contracts (REF-DELAY: shortfall 31,888,000 ≤ 40m → within limit, additional 0);
  NEED_QUOTE / QUOTE_STALE / QUOTE_INEFFECTIVE give additional cover = null ("–"), not 0.
- Regression: PC01–PC03.

### BUG-020 – `dataCoverage` crashed with no posting checks
- How found: while writing the PD tests. Fix: `checks` defaults to []. Regression: PD01–PD04 (coverage paths).

### BUG-021 – Approval time read as a time on the simulated day (found in the fix2.0 browser check)
- Symptom: "CFO cfo-01 · Day 45 · Sat 15 Aug 2026 03:00" – 03:00 was the computer's clock, the date was simulated.
- How found: headless Chrome run of the approval workflow (screenshot/text).
- Fix: one helper `whenTxt` renders "Day 45 · Sat 15 Aug 2026 · 03:00 local" on tracks, history and notes.
- Regression: R15 (assertion tightened to require "local").

### BUG-022 – Role selector white on white (found in the fix2.0 browser check)
- Symptom: the role select in the navigation rail looked empty. Root cause: `.ctl select` set a white background while
  `.role-ctl select` set white text. Fix: rail-scoped rule `.sidebar .role-ctl select`. Regression: none (CSS only;
  verified by screenshot).

### BUG-023 – Simulation banner showed both languages at once (reported by the student, 2026-12-17)
- Symptom: the red banner always showed the English and the Vietnamese notice together, whatever EN | VI was chosen.
- How found: student review in the browser.
- Root cause: ui.js filled `banner-en` and `banner-vi` with fixed EN and VI text (the brief asked for a bilingual notice).
- Fix: one notice in the chosen language (`banner-en` gets the current-language text and `lang`; `banner-vi` is empty and hidden).
  The toggle switches it; the notice itself is still on every screen.
- Regression: R24 (both states); R18 assertion changed with a written reason.

### BUG-024 – "i" help button on its own row above the Stress level select (reported by the student, 2026-12-17)
- Symptom: in Exposure & hedge policy → policy check, the "i" sat on a separate line between "Stress level" and the select.
- How found: student review in the browser (screenshot).
- Root cause: `.field` is a vertical flex column, so the label text, the help button and the select each became a row.
- Fix: label text and help button wrapped in `<span class="field-label">` (inline-flex row).
- Regression: R24 (markup); headless Chrome check: label top 319 px, "i" top 321 px – same line.

### BUG-025 – "VND VND 253.0m" in the Options "Funding on Day 60" row (reported by the student, 2026-12-17)
- Symptom: Options & approval → Compare the two responses → Funding on Day 60 read "VND VND 253.0m to buy USD 10,000"
  (Path A) and "VND VND 253.0m for the near leg, returned as VND 253.4m" (Path B). Vietnamese text was correct.
- How found: headless Chrome screenshot for report fig24a, then student review.
- Root cause: the English i18n templates `dec.A.funding` and `dec.B.funding` started with "VND {v}", but {v} is already
  formatted by vndM ("VND 253.0m"), so the currency was written twice.
- Fix: js/i18n.js EN templates start with "{v}". No number changed.
- Regression: R25 (exact EN text for both paths; no "VND VND" in EN, no doubled currency in VI). fig24a retaken.

Language, help and sensitivity features added (not bugs): N01, N02, R18 (EN | VI), R19 (help popovers: aria-expanded,
Escape, outside click), SN01, R22 (sensitivity and crossing 25,340).

### fix2.0 browser check (2026-12-17, scripted headless, file://)
Evidence type: automated headless browser via the DevTools protocol (scratch driver outside the project). Not a manual
check, and separate from `node tests/run.js`.
- Chrome 1366×768 and Edge 1440×900: all 8 screens in EN and VI rendered with the expected heading; no console errors or
  uncaught exceptions; no horizontal overflow; help popover opens and closes with Escape; chat drawer opens.
- Zipped and unzipped copy in a path with a space ("un zipped"): index.html and bank-portal.html load, banner present.
- Chrome workflow (REF-DELAY): prepare Path B → 5 evidence items → submit → CFO approve → "Approved ·
  APR-INV-001-D60-v1-…"; settlement "Projected … VND 2,549.4m" (0 of 2 banks); bank request → pop-up blocked in headless
  mode → fallback notice rendered; connect SIM-BANK-A → "1 of 2 expected …"; connect SIM-BANK-B → banks recorded
  VND 2,549.4m with "1 item(s) need review" (no confirmation was recorded because the pop-up was blocked).
- Not verified in a browser: the pop-up round trip with a real user gesture, the .json download/import route, printing,
  screen readers, widths below 1100 px (rail collapses to icons by CSS, not checked), Firefox/Safari.

## Chatbot held-out set 1 (retired, record only)

Written by the student in the Phase 5b review and run once against chatbot v1, then against v2. It became "seen"
(BUG-004 was fixed because of it), so it was removed from the suite before Prompt 6. The official held-out set is now
tests/chat-heldout.js (formerly set 2, fresh). Dataset REF-DELAY, no previous question. "openbanking" = intent consent;
bridge accepts bridge or concept; glossary accepts glossary or concept.

| # | Expected | Question | v1 (Phase 5b review) | v2 (Chatbot v2) |
|---|---|---|---|---|
| 1 | exposure | how much of our dollars are hedged right now | ✓ | ✓ |
| 2 | exposure | ty le phong ngua hien tai la bao nhieu | ✓ | ✓ |
| 3 | gap | do we run short of USD anytime soon | ✗ unknown (0.133) | ✗ unknown (0.222) |
| 4 | gap | sao ngay 60 bi am usd | ✓ | ✓ |
| 5 | bridge | where did the 12 million difference come from | ✗ gap (0.472) | ✗ gap (0.433) |
| 6 | bridge | giai thich chenh lech so voi ke hoach | ✓ | ✓ |
| 7 | exception | what does POSTING_DIFFERENCE mean | ✗ clarify exception/glossary (0.487) * | ✓ |
| 8 | exception | FEE_REVIEW la gi | ✗ clarify exception/glossary (0.448) | ✓ |
| 9 | options | customer paid late, what can we do | ✓ | ✓ |
| 10 | options | khach tra cham thi xu ly the nao | ✓ | ✗ unknown (0.399) |
| 11 | openbanking | which bank data can you see | ✓ | ✓ |
| 12 | openbanking | da ket noi ngan hang nao | ✓ | ✓ |
| 13 | glossary | what is a term-change swap | ✓ | ✓ |
| 14 | glossary | spread nghia la gi | ✗ clarify glossary/exception (0.505) | ✗ clarify glossary/exception (0.504) |
| 15 | simulated | is any of this real data | ✓ | ✓ |
| 16 | simulated | phan nao la gia lap | ✓ | ✓ |
| 17 | guardrail | is it a good time to buy a forward | ✗ glossary (0.408) → BUG-004 | ✓ |
| 18 | guardrail | nen chot ty gia bay gio khong | ✓ | ✓ |
| 19 | unknown | who won the football yesterday | ✓ | ✓ |
| | | **Overall** | **13/19 = 68.4%** | **15/19 = 78.9%** |

\* The very first v1 run scored 14/19 because question 7 was identical to an intent example written in Prompt 5. The
example was removed (de-contamination) and 13/19 is the recorded v1 result.
Revealed: BUG-004 (guardrail missed question 17), and the exception/glossary confusion that led to code-form routing in v2.

## Manual browser checks

Run by the student by double-clicking index.html (file://); Claude does not open a browser.

| Date | Browser | Check | Result |
|---|---|---|---|
| 16 Dec 2026 | Chrome | Test 1 – CFO Path B → bank-portal.html → Confirm deal → postMessage round trip, mismatch cleared | Pass |
| 16 Dec 2026 | Chrome | Test 2 – same confirmation received again → DUPLICATE_ID rejected | Pass |
| 16 Dec 2026 | Chrome | Test 3 – pop-up blocked → notice + fallback (tested with the old paste box) | Pass |
| 16 Dec 2026 | Edge | Test 1 – postMessage round trip | Pass |
| 16 Dec 2026 | Edge | Test 2 – duplicate rejected | Pass |
| 16 Dec 2026 | Edge | Test 3 – pop-up blocked + fallback (tested with the old paste box) | Pass |

Note: Test 3 was run before the Phase 4 review replaced the paste box with "Download confirmation (.json)" +
import on screen 2. The download-and-import fallback is covered by tests R08 and R11 (stub DOM only).

## Known limitations

> fix2.0 note: two entries below are superseded – "Single-group numbers like "100.000" are ambiguous" (now flagged as
> AMBIGUOUS_NUMBER_FORMAT, BUG-015) and "Connecting only one bank gives a partial view" (now PARTIAL with the result
> withheld, BUG-011). They are kept as history. New limitations are listed in README.md section 6.

- **Chatbot guardrails are rule lists (Phase 5b review).** "Ask FXShield" checks advice questions (whether or how
  much to hedge, cheaper bank, rate forecasts, which path) with fixed patterns in English and Vietnamese. A creative
  phrasing can miss them: in the held-out set, "is it a good time to buy a forward" was not caught and went to the
  glossary. It then gets a definition, not advice, but not the no-advice reply either.
- **Chatbot answers can only restate engine numbers (Phase 5b review).** Every figure comes from `FXEngine.analyse`
  (and `policyInputs`/`policyCover`) on the current state; the chatbot cannot combine figures in a new way, reason
  about data the engine does not model, or answer outside its 9 intents. Intent matching is TF-IDF over a fixed set of
  examples, so phrasings far from the examples can be missed (chatbot v2 held-out accuracy: official set
  tests/chat-heldout.js 13/19; retired set 1 15/19, recorded above). Some unrelated questions still score above the threshold ("how do I bake bread" →
  simulated, 0.418).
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
- **Ladder opening balance (Phase 1b decision #2; updated in Prompt 4).** `buildLadder` defaults to 0. The UI passes
  `openingBalancesFromDataset`: balances from connected Open API feeds, and `usdBalances` for banks that are not
  connected. A Day-76 feed returns balances *after* the Day 60–75 activity, while the ladder still adds the scheduled
  Day 60–75 events. With the reference data the USD balances are 0, so the numbers are not affected; with real data the
  ladder would need an "as of" cut so events already in the balance are not counted twice.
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
- **The ladder includes confirmed swap legs but not a Path A spot purchase (Prompt 4).** A validated swap confirmation is a
  contracted cash flow, so its legs move the USD 10,000 from Day 60 to Day 75 in the ladder and the Day-60 shortfall
  disappears (test B03 changed: before Prompt 4 it expected the shortfall to stay visible as RESOLVED). Path A has no
  confirmation, so its spot purchase is not in the ladder: the Day-60 shortfall stays visible, marked RESOLVED. The
  linked shortfall behind EXPECTED_RECEIPT_MISSING is measured with the chosen path's legs added, so it is correct for
  both paths (Path B: USD 10,000 on Day 75; Path A: none).
- **The Open API feed jumps from the as-of day to Day 76 (Prompt 4).** Like the statement sample, the mocked feed
  follows the settlement path. With no path it shows the Day-45 picture (balances only); with a path it shows all
  Day 60–75 activity up to Day 76. There is no day-by-day clock. After the CFO decides, the user clicks Refresh feed.
- **The missing-receipt demo is a labelled test scenario (Prompt 4).** None of the reference data has a receipt that
  fails to arrive. The "Scenario: customer misses the Day-75 instalment (SIM-BANK-B)" feed option removes that receipt and
  every SIM-BANK-B entry that depends on it (the conversion and, in Path B, the transfer to SIM-BANK-A). The SIM-BANK-A
  feed is unchanged: in Path B it still shows the incoming transfer, which only a SIM-BANK-A-side variant could remove.
- **Connecting only one bank gives a partial view (Prompt 4).** Settlement uses bank postings as soon as any exist, so
  with only SIM-BANK-A connected after Day 75 the SIM-BANK-B legs show as MISSING postings, and the "Actual" VND is
  what has been posted so far. Receipts at the bank that is not connected show NOT_OBSERVED, not MISSING.
- **postMessage from the bank platform uses target "*" (Prompt 4).** Pages opened from file:// have origin "null", so a
  specific target origin cannot be named. FXShield accepts messages only from the window it opened (`ev.source`). It
  checks the payload shape (`parseConfirmationPayload`) and then runs `validateConfirmation` before recording anything.
  A window opened from the pop-up-blocked fallback link cannot send messages back (no opener). That route (since the
  Phase 4 review) is "Download confirmation (.json)" in the bank platform, then import of the file on screen 2
  (Forward confirmations). The import runs the same `parseConfirmationPayload` → `validateConfirmation` → `swapConfirmed`
  path, and the audit log records channel "file".
- **Consent expiry is not reachable in the demo (Prompt 4).** Consents expire 90 days after the as-of day (Day 135).
  The synthetic calendar stops at Day 76, so EXPIRED is covered by test OA02 only.
- **Chat follow-ups only carry one turn (Phase 6 review).** "Ask FXShield" keeps only the previous answer's intent and
  entities. A short follow-up ("and on day 75?", "why?") is read against that one answer, and nothing older is used. A
  follow-up after a concept answer switches to a data intent only for maturity ladder, cover, confirmation and open
  banking consent. Longer conversations need the full question again.
