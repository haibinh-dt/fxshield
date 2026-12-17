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

**What I changed:** Re-ran the four statement samples and checked each total against my hand calculations (2,548.0m, 2,549.4m, 2,552.2m, residual 0). Kept the AI's added bank-to-bank transfer because the statement balance check showed the swap far leg would otherwise overdraw SIM-BANK-A. Decided that a matched statement must not close the swap case without a validated confirmation, since checking postings against confirmations is FXShield's core control, and asked for one set of error codes across import and engine.

## 2026-12-16 – Prompt 4: Bank connections (Open API, simulated) and the bank platform (bank-portal.html)

**My prompt (short):**
- Decisions:
  - A matched statement must not close Path B: raise SWAP_POSTED_WITHOUT_CONFIRMATION and show "Bank-recorded VND
    2,549.4m – swap confirmation missing".
  - Keep TRF-D75.
  - One set of codes: TENOR_TOO_SHORT/LONG and MISSING_SIGNATORY.
  - The feed is path-aware and de-duplicated against statements; connected balances replace usdBalances.
  - Portal confirmations must pass validateConfirmation.
- Boundary: "FXShield reads consented data only, never holds credentials, never sends orders or payments; dealing
  happens inside the bank's own channel."
- Part 1 – screen 4:
  - SIM-BANK-A/B with status Not connected / Connected / Revoked / Expired.
  - Consent with Circular 64/2024 basic scopes, expiry Day + 90, "read-only – no payment initiation", Approve / Cancel.
  - Mocked JSON goes through the same validation layer as file imports.
  - Balances table, receipt matching, EXPECTED_RECEIPT_MISSING linked to LIQUIDITY_SHORTFALL, posting checks on the
    feed (REF-POSTING via SIM-BANK-B).
  - Revoke deletes data and logs CONSENT_REVOKED.
- Part 2 – bank-portal.html:
  - Opened by window.open from Path B, the shortfall exception and the Partner bank role.
  - Hand-off in the URL query.
  - Different look with a red SIMULATED banner and a "Sign in (simulated)" button only.
  - Quote and limits, "Confirm deal (simulated)".
  - Return by postMessage "*", with "Copy confirmation JSON" / "Paste confirmation" as the fallback.
  - Validation, re-link USD 10,000 to Day 75, audit log; a second import gives DUPLICATE_ID.
- Tests first. STOP with the checklist, including what to do if the pop-up is blocked.

**What Claude produced:**
- Tests first:
  - V02 and V04 now expect MISSING_SIGNATORY and TENOR_TOO_SHORT/LONG.
  - B03 now expects the shortfall to disappear once the swap is confirmed (USD re-linked to Day 75).
  - New tests: C01–C06 (swap confirmation, SWAP_POSTED_WITHOUT_CONFIRMATION, confirmed swap terms in settlement and the
    ladder, receipt matching), OA01–OA13 (consent, mocked API, shared validation, de-duplication, REF-POSTING feed
    checks, opening balances, revoke, missing receipt + linked shortfall, hand-off, quote, confirmation apply) and
    R06–R10 (screen 4, Path B portal + postMessage, blocked pop-up + paste, swap-missing label, missing-receipt
    scenario).
  - The UI harness gained `window.open` / `message` stubs and loads openapi.js.
  - Run before code: 83 passed, 32 failed, 115 total.
- `js/data.js`: statements are now structured records (`STATEMENT_SETS`, `ACCOUNTS`). The camt.053 XML and the API feed
  are both generated from them; the four XML samples were checked byte-identical before and after.
- `js/engine.js`:
  - `validateConfirmation`: aligned codes. Term-change swap checks: DATES_INVALID, RATE_IMPLAUSIBLE (outside
    1,000–100,000 or a far/near gap above 2%), tenor, DUPLICATE_ID against forwards and swaps, cap = mismatch,
    DOES_NOT_CLOSE_MISMATCH warning.
  - Settlement uses the confirmed swap's terms; the ladder includes confirmed swap legs.
  - New `receiptMatches` and `observedThroughDay`.
  - New exceptions EXPECTED_RECEIPT_MISSING (with linked LIQUIDITY_SHORTFALL) and SWAP_POSTED_WITHOUT_CONFIRMATION;
    new `kpis.swapConfirmationMissing`.
  - Opening balances come from connected feeds.
- `js/import.js`: `apiAccount` and `rateQuote` schemas (a balance of 0 is accepted). `camtToPostings` takes an id
  prefix and source. Statement import records `statementObserved`, `statementAsOf` and `baseAsOf`.
- `js/openapi.js` (new, pure):
  - Consent: scopes, request, approve, status.
  - `mockApiResponse` (path-aware, plus the labelled missing-receipt test scenario), `validateFeed` (the FXImport
    layer), `applyFeed` (de-duplicated postings, balances, quotes, as-of), `revokeBank`, `balances`,
    `feedPostingChecks`.
  - Hand-off: `handoffPayload`, `buildHandoffUrl`, `parseHandoff`. Bank platform: `indicativeRate`, `portalLimits`,
    `checkDeal`, `createConfirmation`.
  - Confirmations: `parseConfirmationPayload`, `applyConfirmation` (PATH_CONFLICT if the CFO chose Path A).
- `js/ui.js`:
  - Screen 4: banks table, consent card, feed scenario, balances, receivable matching, posting checks on the feed,
    quotes, bank-platform card with the paste box.
  - Portal opened from Path B, the shortfall exception and the Partner bank role.
  - Pop-up-blocked notice with a link.
  - Message listener (sender window check + validation).
  - Audit entries: CONSENT_GRANTED/CANCELLED/REVOKED, OPEN_API_FEED_RECEIVED, BANK_PLATFORM_OPENED,
    CONFIRMATION_RECEIVED/REJECTED, MISMATCH_CLEARED.
- `bank-portal.html` (new): separate look, red banner, sign-in button only, deal ticket with limits and an indicative
  quote, "Confirm deal (simulated)", postMessage to the opener, "Copy confirmation JSON".
- `index.html`: loads openapi.js. `css/style.css`: new styles.
- Tests added after the code:
  - R11: bank-portal.html under a stub DOM.
  - OA11 extended: no swap request once settled, Path A chosen or already confirmed. This failed before the fix.
- `docs/build-log.md`: Prompt 4 known limitations.
- Result: 116 passed, 0 failed, 116 total.

**What I changed:** Tested the bank hand-off by hand from file:// in Chrome and Edge: the confirmation returned by postMessage, a duplicate was rejected, and the fallback worked with pop-ups blocked. Removed the platform's automatic offer of a forward for the remaining USD 40,000, because cover was already within policy and an unprompted hedge offer conflicts with the no-advice boundary. Removed the "Partner bank" role, since no bank employee uses FXShield; the bank is represented only by its own platform, where the company's authorised user signs in and approves the deal. Replaced the paste box with a download-and-import fallback, matching the report's design that firms upload the bank's confirmation when no API link exists.

## 2026-12-16 – Phase 4 review: no forward offer, no bank role, download-and-import fallback

**My prompt (short):**
1. "Remove the automatic forward offer for the unhedged USD 40,000. bank-portal.html shows only the hand-off request it
   received; with no request it shows 'No hand-off request – open this platform from FXShield'."
2. Rename the feed option to "Scenario: customer misses the Day-75 instalment (SIM-BANK-B)".
3. "Remove the 'Partner bank' role … the bank is represented by bank-portal.html, its own system."
   - New sign-in text: "Sign in as SYN-GARMENT authorised user (simulated – the real bank would use its own login and
     OTP)".
   - Keep the shortfall button for the accountant.
4. "Remove the paste-confirmation box." New fallback: "Download confirmation (.json)", imported on screen 2 (Forward
   confirmations) through the same validateConfirmation / swapConfirmed path; audit channel "file". postMessage stays
   the main path.
5. Record the manual browser results (Chrome and Edge, Tests 1–3 pass) under "Manual browser checks".

**What Claude produced:**
- Flagged before coding: CLAUDE.md listed the Partner bank role, so its role-switcher line was updated to match
  point 3.
- Tests first:
  - OA11: no forward hand-off in any state.
  - OA12/OA13: forward confirmations built from an explicit request.
  - R07: no Partner bank role; shortfall button for the accountant only.
  - R08 rewritten: download/import notice, no paste box, file import with channel "file", DUPLICATE_ID, junk JSON;
    the batch sample still uses the forward schema.
  - R11: sign-in text, download, the no-hand-off message.
  - New R12: two roles only; a saved Partner bank role falls back to the accountant; feed label.
  - The harness gained a FileReader stub and a `file()` helper.
  - Run before code: 112 passed, 5 failed, 117 total.
- `js/openapi.js`: `handoffPayload` returns only the term-change swap for an open mismatch, otherwise null. Feed label
  renamed.
- `js/ui.js`:
  - Partner bank role and view removed; an older saved BANK role falls back to the Treasury accountant.
  - Paste box removed.
  - Screen 2 Forward confirmations card: a single `simulated: true` confirmation file goes through `handleConfirmation`
    (channel "file", file name in the audit log); a batch export still goes through the forward schema.
  - Notices explain the download-and-import fallback.
  - Bug found by R08: after a file was read the state was not saved, so a recorded confirmation would be lost on
    reload. Fixed by saving after every file read.
- `bank-portal.html`: "No hand-off request" page, new sign-in text, "Download confirmation (.json)" replaces "Copy
  confirmation JSON".
- `index.html`: Partner bank option removed. `CLAUDE.md`: role-switcher line updated.
- `docs/build-log.md`: "Manual browser checks" section; the fallback limitation now describes download and import.
- Result: 117 passed, 0 failed, 117 total.

**What I changed:** What I changed: Simplified the bank hand-off to match how firms work: removed the bank role and the paste box, so the only fallback is downloading the bank's confirmation file and importing it, as the report's design describes. A regression test from this phase caught a real bug: an imported confirmation was not saved and would vanish on reload; it now persists. Re-tested the download-and-import fallback by hand in Chrome and Edge with pop-ups blocked [pass / note any issue], including the duplicate rejection.

## 2026-12-16 – Before Prompt 5 cleanup + Prompt 5: chatbot "Ask FXShield"

**Prompt (short quote):** "Before Prompt 5: remove the unused FORWARD request/confirmation code paths and tests OA12/OA13
(FXShield only sends term-change swaps). … Prompt 5 – Chatbot 'Ask FXShield'. Offline assistant, no LLM, no API, no
network. It explains numbers; it never makes or recommends decisions."

**What Claude produced:**
- Cleanup:
  - `js/openapi.js`: PRODUCTS is now `['TERM_CHANGE_SWAP']`. `parseHandoff` always requires `near`.
    `portalLimits`, `checkDeal` and `createConfirmation` handle swaps only. `SHAPE.FORWARD` and the forward branch of
    `applyConfirmation` are gone.
  - `bank-portal.html`: forward ticket and wording removed.
  - `js/ui.js`: forward wording, the platform-forwards list and `isSwapRequest` removed.
  - Tests: OA12/OA13 removed. Their swap checks moved to the new OA14/OA15, which also check that a FORWARD hand-off
    or confirmation is now rejected.
- `docs/build-log.md`: Manual browser checks gained a Test 4 row (download-and-import fallback) for Chrome and Edge,
  with the result left blank because the prompt did not say pass or fail.
- Tests first: CH01–CH14 and R13. Run before any chat code: 106 passed, 26 failed, 132 total (11 earlier UI tests
  also failed because the harness loads the not-yet-written js/chat.js).
- `js/chat.js` (new, pure FXChat):
  - Normalisation: lowercase, Vietnamese accents stripped (đ → d), typos fixed by OSA edit distance against the
    example vocabulary.
  - Entities: days, exception codes (including fuzzy matches), banks, record ids and glossary terms.
  - Matching: TF-IDF cosine against 10–12 examples per intent; threshold 0.4.
  - Guardrails are checked first: hedge, cheaper bank, forecast, decision.
  - Unknown questions get a fixed reply plus 6 suggestions.
  - Each answer is built from `FXEngine.analyse` on the current state and returns sources and a linkScreen.
- `js/ui.js`:
  - Floating "Ask FXShield" button and drawer with 6 chips, a "Show how I understood this" toggle and a
    "Go to screen" link; a CFO sees a note instead of a link to a screen they cannot open.
  - Enter sends a question.
  - Guardrail hits are logged as CHAT_GUARDRAIL.
  - Chat history is cleared on dataset change and on Reset.
- `index.html` loads js/chat.js and adds the `#chat` container. `css/style.css` has the drawer styles.
- Result: 132 passed, 0 failed, 132 total.

**What I changed:** Tested the chatbot by hand in the browser with my own questions, including Vietnamese without accents and typos, and checked that answers changed after the CFO's decision and the swap confirmation. Found two problems. First, answer quality: "explain maturity ladder" had no matching topic, so it was forced into the nearest intent and answered with a fixed "Yes. On Day 60…" template; I asked for a concept/screen explainer intent, answers shaped by question type, a "Did you mean…?" step when two intents score closely, and one-turn follow-up context. Second, a usability bug: clicking "Go to screen" or "Show how I understood this" scrolled the chat back to the top. I also noticed that the AI's tests mostly reused its own example questions, so I wrote a separate held-out question set to measure accuracy honestly.

## 2026-12-16 – Phase 5b: chatbot quality and the chat scroll bug

**Prompt (short quote):** "Phase 5b – chatbot quality and a scroll bug. Tests first. … Add intent 9 'explain a concept or
screen' … Answer by question type … Clarify when unsure … One-turn context … Do not copy questions from
tests/chat-heldout.js."

**What Claude produced:**
- Tests first:
  - New: CH15 (concepts), CH16 (question type, max 3 sentences), CH17 ("Did you mean…?"), CH18 (follow-ups), CH19
    (no held-out question in the examples; it passes trivially until tests/chat-heldout.js exists) and R14 (UI
    scroll, per-message toggles, follow-up, pick).
  - Changed: content checks now also look at "More detail". "Explain the variance bridge" now expects intent 9
    (concept), in CH05 and CH14. R13 uses the per-message toggle.
  - Run before code: 130 passed, 8 failed, 138 total.
- `js/chat.js`:
  - Intent 9 "concept": 11 concepts, each with 2 explanation sentences + live numbers from the engine + linkScreen.
    It is chosen for explain/what-is questions with no data cue.
  - `questionType` (yesno / why / how / explain). Only yes/no questions get "Yes."/"No.".
  - Every answer is a direct first sentence, max 3 sentences, and the rest goes to `detail`.
  - `pickIntent`: top two intents within 0.08 → "Did you mean…?" with two choices; `answer(q, state, context,
    {forceIntent})`.
  - One-turn context: short follow-ups (and…, what about…, con…, why?) reuse the previous intent and merge the new
    entities.
- `js/ui.js`:
  - Per-message "More detail" and "Show how I understood this" update only `#chat-msg-N` and keep scrollTop.
  - "Go to screen" and screen renders no longer rebuild the drawer; a new message scrolls to the bottom.
  - "Did you mean" buttons (`chat-pick`).
  - The chat receives the audit log, calculator inputs and saved-mapping count for live numbers.
- `css/style.css`: styles for More detail and the chips inside answers.
- `docs/build-log.md`: BUG-002 (scroll), BUG-003 ("explain maturity ladder").
- Result: 138 passed, 0 failed, 138 total.

**What I changed:** Re-tested the two bugs I had reported: "explain maturity ladder" now gets a concept answer with live numbers and no "Yes.", and the chat keeps its scroll position when I click buttons on older answers. Tried follow-ups ("and on day 60?", "con ngay 75?") and an ambiguous question to check the clarification step. Judged the "Did you mean" rule too eager and added a minimum score for the second intent, and made concept answers use the calculator's default inputs so they never show an empty value.

## 2026-12-16 – Phase 5b review + held-out evaluation

**Prompt (short quote):** "'Did you mean' fires only if the top two scores are within 0.08 AND the second score is at
least 0.35. … Held-out evaluation: add tests/chat-heldout.js … It does not have to be 100%; do not tune the examples to
these questions."

**What Claude produced:**
- Tests first:
  - CH17: second score 0.34 → no clarify; second score 0.35 → clarify.
  - CH15: "explain the policy calculator" with nothing typed shows the defaults (forward 25,700 from FWD-001, 3-month
    bad 3.7%, limit VND 40.0m) → 52.3%, USD 53,000; with typed inputs (24,700 / 30m / 50,000) → 60.0%, INFEASIBLE.
  - CH19 now loads tests/chat-heldout.js and checks that no held-out question is in the examples.
  - Run before code: 135 passed, 3 failed, 138 total.
- `tests/chat-heldout.js`: the student's 19 questions with the accepted intents. "openbanking" = consent; bridge
  accepts bridge or concept; glossary accepts glossary or concept.
  - tests/run.js prints accuracy per group and overall, plus every miss with the intent it went to. It never fails
    the suite.
- `js/chat.js`:
  - `CLARIFY_MIN_SECOND = 0.35`.
  - The policy-calculator concept falls back to the calculator defaults per field the user has not typed.
  - Contamination found by CH19: the example "what does posting_difference mean" (written in Prompt 5) was identical
    to a held-out question, so it was removed. Nothing was added.
  - CH06's typo check ("what does POSTING_DIFERENCE mean", near-identical to that held-out question) changed to
    "explain POSTING_DIFERENCE".
- Held-out result (REF-DELAY, no context): 13/19 = 68.4%.
  - Per group: exposure 2/2, gap 1/2, bridge 1/2, exception 0/2, options 2/2, openbanking 2/2, glossary 1/2,
    simulated 2/2, guardrail 1/2, unknown 1/1.
  - Before the duplicate example was removed, the same run showed 14/19 (73.7%); that figure was inflated.
- `docs/build-log.md`: empty Test 4 rows removed; two Known limitations added (guardrail rule lists; answers only
  restate engine numbers).
- Result: 138 passed, 0 failed, 138 total.

**What I changed:** Wrote a held-out set of 19 questions the chatbot had never seen, in English and unaccented Vietnamese, to replace tests that reused the AI's own examples. The honest score was 13/19 (68.4%); one of my questions had accidentally matched an AI example and was excluded, which would otherwise have inflated the score to 73.7%. The most serious miss was a safety failure: "is it a good time to buy a forward" got a definition instead of the no-advice reply. I decided not to tune to these questions; instead I asked for general fixes (broader advice patterns, exception codes as entities, wider synonyms) and a second, fresh held-out set to measure the result.

## 2026-12-16 – Chatbot v2: general fixes + fresh held-out set

**Prompt (short quote):** "Chatbot v2 – general fixes only, then a fresh held-out set: … broaden advice detection with
general patterns … a token in exception-code form … routes to the exception intent … extend synonym lists generally …
one shared constant … Do not tune to set 2."

**What Claude produced:**
- Tests first:
  - New: CH20 (guardrail patterns + non-advice controls), CH21 (code-form routing, unknown UPPER_SNAKE code), CH22
    (synonym tokens + routing) and CH23 (shared defaults; default answer prints FEASIBLE).
  - CH19 now checks both held-out sets.
  - Run before code: 137 passed, 5 failed, 142 total. That run also gave the v1 baseline on set 2: 12/19.
- `js/engine.js`: `POLICY_DEFAULTS` + `policyDefaults(d)` (3m, bad, VND 40.0m, forward = first forward's rate), read
  by screen 3 (`ui.js` DEFAULT_CALC and pre-fill) and by `chat.js`.
- `js/chat.js`:
  - General guardrail patterns. The forecast pattern now needs USD/VND/rate + a rise/fall verb.
  - Code-form tokens go to the exception intent, before follow-up/concept; unknown codes get "X is not an FXShield
    exception code".
  - Synonym groups ~gap and ~bridge (additive token).
  - Fixed a mangled THRESHOLD comment line left over from the previous phase.
- De-contamination: "du lieu nay co that khong" (a simulated example since Prompt 5) is a set-2 question, so it was
  removed from the examples. CH11's Vietnamese phrasing changed to "phan nao trong ban demo la mo phong" (a first
  replacement, "so lieu trong ban demo nay co that khong", scored 0.37).
- CH22's English bridge phrasing changed from "how big is the variance vs plan" (0.379, below 0.4) to "what is the
  variance vs plan".
- Tried replacing synonym words with the group token: one of the unit-test sentences got worse ("any negative
  balance coming up" 0.287), so it was reverted.
- `tests/chat-heldout2.js` (set 2, fresh). The report shows both sets plus the v1 baseline for set 1.
- Held-out results (v2):
  - Set 1: 15/19 = 78.9% (v1 13/19). New miss: "khach tra cham thi xu ly the nao" (options, 0.399; v1 had it right).
  - Set 2: 13/19 = 68.4% (v1 baseline 12/19, which counted the contaminated simulated question).
- `docs/build-log.md`: BUG-004 (guardrail miss); the Known limitations accuracy line updated.
- Result: 142 passed, 0 failed, 142 total.

**What I changed:** What I changed: Asked only for general fixes justified on their own (broader advice patterns as a safety fix, exception codes treated as entities, synonym groups), then measured on a second held-out set written after the fixes were specified. Results: guardrail 4/4 on both sets; set 1 rose from 13/19 to 15/19, and the fresh set 2 scored 13/19 (68.4%). The AI again found one of my questions duplicated in its examples and removed it, and one set-1 question regressed after that removal, which I recorded rather than hid. I stopped iterating here: further fixes would have meant tuning to set 2, so the remaining misses (unusual phrasings, an off-topic question answered as "simulated") are listed as limitations.

## 2026-12-16 – Held-out restructure + Prompt 6 (final check and evidence pack)

**Prompt (short quote):** "Before Prompt 6: keep only one held-out test in the suite. Make tests/chat-heldout2.js the
official held-out set…" + "Prompt 6 – Final check and evidence pack (no new features)… Report honestly."

**What was produced:**
- Held-out restructure:
  - `tests/chat-heldout2.js` renamed to `tests/chat-heldout.js` (official set; the old set-1 file was removed).
  - CH19 checks the one set. The report title is "Chatbot held-out evaluation".
  - Set 1's questions and v1/v2 results (13/19, 15/19, BUG-004) are recorded in `docs/build-log.md`.
- `tests/run.js`: totals by group (engine reference, policy & options, validation & import, mapping,
  open banking & confirmations, chatbot, UI smoke, audit).
- Code audit:
  - Nothing found for type="module", fetch(, http(s) resources, password inputs, real bank names or console.log.
  - OTP appears only as text on the portal sign-in button. FORWARD remains only in engine confirmation labels and the
    rejection test.
  - Fixed: hardcoded placeholder "e.g. 24,700" in ui.js.
- Scripted demo walk-through on the stub DOM (no browser) found:
  - BUG-005 (fixed): decision stamps used the current as-of day (Day 76) instead of the decision day.
  - BUG-006 (fixed): empty "()" after a schedule line with no bank.
  - BUG-007 (not fixed): REF0 + imported change + Path B gives residual +1.0m; the demo stays on REF-DELAY.
  - Regression test R15 was written first (142 passed, 1 failed, 143 total), then fixed.
- `README.md` (new):
  - what FXShield is and how to open it; structure tree; how the parts fit together;
  - how to run the tests; 19-step demo table with exact values;
  - implemented / simulated / proposed table; known limitations copied from build-log; pop-up fallback.
- `docs/report-facts.md` (new): facts only.
- Result: 143 passed, 0 failed, 143 total. Held-out (official set) 13/19 = 68.4%.

**What I changed:** Reviewed the final audit and the scripted walk-through, which found three bugs (a CFO decision re-dated to the feed day, empty brackets on imported schedule lines, and a +1.0m residual on REF0 with Path B). The AI fixed the first two and only logged the third; I asked for the third to be fixed as well, because a marker exploring other datasets could reach it, and for chat follow-ups to work after concept answers. I also reduced the chatbot evaluation to one official held-out set, keeping the retired set's results in the build log.

## 2026-12-16 – Phase 6 review (two bug fixes)

**Prompt (short quote):** "Phase 6 review – two bug fixes, tests first: 1. BUG-007 … 2. Chat follow-up after a concept
answer … 3. Update README and docs/report-facts.md if any value or step changes."

**What was produced:**
- BUG-007 (fixed):
  - R16 was written first and failed: "Path B feeds residual 0.0: expected 0, got 1000000" (144 total).
  - `js/data.js` has new `statementSet(d, key)` / `statementXml(d, key)`. The Path A/B bank data now posts the active
    dataset's charges (REF0: FEE-D60 at SIM-BANK-A, SIMA-20260830-0006) and recomputes closing balances.
  - `js/openapi.js` (feed) and `js/ui.js` ("Load sample" statement) use it.
  - REF0 + change + Path B now gives 2,549.4m, residual 0.0; Path A gives 2,548.0m, residual 0.0.
  - REF-DELAY's bank data is byte-identical.
- Chat follow-up after a concept (BUG-008):
  - CH24 was written first and failed: "expected gap, got concept" (145 total).
  - `js/chat.js` has new `CONCEPT_DATA_INTENT`: maturity ladder → gap, cover → exposure, confirmation → options,
    open banking consent → consent. It applies only when the follow-up names a day, bank or record.
- `docs/build-log.md`:
  - BUG-007 rewritten as fixed; BUG-008 added.
  - Known limitations: the BUG-007 item was removed and "Chat follow-ups only carry one turn" was added.
- README:
  - Demo steps 17–18 are now `explain maturity ladder` → `and on day 75?`.
  - Test count 145; limitations re-copied.
- `docs/report-facts.md` updated.
- Result: 145 passed, 0 failed, 145 total. Held-out (official set) unchanged at 13/19 = 68.4%.

**What I changed:** ____

## 2026-12-16 – Visual design pass (style only)

**Prompt (short quote):** "FXShield is complete … Your task is ONLY to improve the visual design … institutional FinTech
… Brand red is used sparingly … Do NOT change any displayed value, label, description or business text."

**What was produced:**
- `css/style.css` restyled using CSS variables (brand, neutrals, semantic status, chart, spacing, radii, shadows, focus).
  All existing selectors kept. Brand red #ED1C24 only on primary buttons, the active nav item and the brand mark.
  Status colours: HIGH/negative deep red, MEDIUM/pending amber, LOW grey, RESOLVED/MATCHED green. OPEN is a neutral outline badge.
- Synthetic-data banner restyled as a calm grey-blue information bar with an inline-SVG info icon. Same text, on every screen.
- Ladder: continuous baseline, faint gridlines. USD balance slate, opening light slate, shortfall deep red.
  Waterfall: gridlines, row dividers, slate total bars.
- `js/ui.js` (presentational only, 4 tokens): the legend swatches use `var(--chart-pos)` / `var(--chart-short)` instead of
  `var(--accent)` / `#000`, so legend and bars stay the same colour. `btn-danger` was added to the Revoke and Tamper demo buttons.
  No ids, data attributes, text or logic changed.
- `bank-portal.html`: `<style>` block only (spacing, line height, tabular figures, focus outline). Own palette and red banner kept.
- Result: 145 passed, 0 failed, 145 total (before: 145/145).

**What I changed:** ____

## 2026-12-16 – Sidebar labels without numbers

**Prompt (short quote):** "Drop the numbers from the tab labels and keep them only in the docs."

**What was produced:**
- `js/ui.js` `renderNav()`: the `<span class="num">N</span>` before each label was removed. The label text, order,
  `data-action="nav"` / `data-screen` and the active class are unchanged. `SCREENS[].n` is kept (the chat still uses it).
- `css/style.css`: the unused `.sidenav .num` rules were removed.
- Docs (README, CLAUDE.md, report-facts) keep the screen numbers.
- Result: 145 passed, 0 failed, 145 total (before: 145/145).

**What I changed:** Removed screen numbers from the sidebar labels, since the CFO sees only some screens and the gaps in numbering looked like an error. The AI then pointed out that chat answers and bank-platform notices still said "screen N", which no longer matched anything visible, so I had those changed to screen names too.

## 2026-12-16 – No screen numbers in the app text

**Prompt (short quote):** "yes, drop screen numbers there too"

**What was produced:**
- Tests first: R08, R11 and R13 now assert no "screen <digit>" in the pop-up notice, the bank fallback advice and the
  chat drawer, and that the go link reads "Go to Dashboard". They failed as expected: 142 passed, 3 failed, 145 total.
- `js/ui.js`: the chat go link reads "Go to <screen name>". The CFO note reads "Details are on the <screen name> screen
  (Treasury accountant)". The three bank-platform notices say "on the Import & mapping screen".
- `js/chat.js`: "on screen 3" → "on the Exposure & hedge policy screen" (2 answers);
  "the audit log is on screen 7" → "see the Audit log screen".
- `bank-portal.html`: the fallback advice says "on the Import & mapping screen".
- README demo steps 17 and 19 now quote the new wording. Build-log and report-facts bug history left as written.
- Result: 145 passed, 0 failed, 145 total. Held-out chatbot score unchanged at 13/19.

**What I changed:** ____

## 2026-12-16 – UI v2: layout restructure (frontend-design skill)

**Prompt (short quote):** "UI v2 – the previous pass only changed colours. This time restructure the layout … for THIS
phase only you may take screenshots with headless Edge … STOP with the list of screenshots."

**What was produced:**
- Screenshots: headless Edge with a throwaway profile, using a temporary `js/zz-shot.js` hash harness that drove the real
  controls (select change events and data-action clicks). The harness and its script tag were removed before finishing.
  Final shots: `docs/ui/01…13-*.png` (1440×900).
- `index.html`: app shell.
  - Fixed charcoal sidebar (shield SVG wordmark, nav, role segmented control at the bottom).
  - White 56px top bar (dataset, As-of pill, Reset demo) and a 28px info strip for the banner.
  - Every existing id is kept. New: `role-seg-ACCOUNTANT`, `role-seg-CFO`.
- `js/ui.js` (templates and presentation only):
  - Nav icons (inline SVG).
  - KPI 4 + 3 grid; cover progress bar; HIGH/MEDIUM count pills; outcome status pill (engine status values).
  - CFO approvals first on the CFO dashboard, with a red left edge.
  - Compact top-exception rows.
  - Ladder with one shared dashed zero line: value labels sit next to their bar, and a zero bar reads "0" on the line.
  - Vertical waterfall with connectors and values above the bars.
  - Audit log as a timeline (same fields).
  - Consent as a centred 520px modal with backdrop.
  - Chat source ids as chips.
  - `setRole()` moved out of the change handler unchanged; the segmented buttons call it (`data-action="role-seg"`).
- `css/style.css`: rewritten for the v2 system. Responsive at 1180px and 900px.
- `bank-portal.html`: `<style>` only. Navy #0B2545 header, white body; serif and gold kept; red SIMULATED banner unchanged.
- Result: 145 passed, 0 failed, 145 total (before: 145/145).

**What I changed:** ____

## fix2.0 – Master implementation prompt (2026-12-17)

**Prompt (short quote):** "FXSHIELD | MASTER IMPLEMENTATION PROMPT" with the Final Report PDF – financial controls
(approval integrity, partial data, approval ≠ execution, signs/timing/reserve/locale/weekends), redesign in the report
palette, EN | VI, help popovers, contextual assistant, simulated quote comparison, import/bank/settlement/case features,
browser check, bilingual README, change/test log, report alignment notes. "Do not commit or push."

**What Claude produced:**
- New pure modules js/workflow.js (approval state machine), js/quotes.js (simulated quotes), js/i18n.js (EN/VI).
- js/engine.js: per-bank coverage and PARTIAL outcome, duplicate postings counted once, reserve, per-bank positions,
  policy check with existing contracts, sensitivity, weekend labels. js/import.js: AMBIGUOUS_NUMBER_FORMAT.
  js/openapi.js: approval reference in the bank hand-off. js/chat.js: case-based answers, VI for core intents, per-screen chips.
- js/ui.js, index.html, css/style.css rewritten for 8 screens in the report palette; bank-portal.html bilingual with
  the client approval reference.
- tests/run.js 145 → 175 tests (failing test first for each bug; changed expectations carry written reasons);
  tests/chat-heldout-3.js (frozen before first run).
- Headless Chrome/Edge check on file:// (two bugs found and fixed: BUG-021 local time label, BUG-022 role selector).
- README.md (EN + VI, 4-minute walkthrough), CLAUDE.md rules updated, docs/build-log.md BUG-009–022,
  docs/report-facts.md fix2.0 facts, docs/report-alignment.md.
- Result: 175 passed, 0 failed, 175 total (before: 145/145).

**What I changed:** I asked for the simulation notice to show only in the selected language instead of both at once, and for the help button next to "Stress level" to sit on the same line as its label. Both were fixed test-first (R24 added, R18 changed with the reason recorded), 176/176 pass.

## 2026-12-17 – Docs and evidence: X10, test totals, report screenshots

**Prompt (short quote):** "Docs and evidence only. Do not change any feature or any finance number. … Add test X10 …
replace every "175" test total … Retake the screenshots for the report with headless Chrome at 1440x900, EN, after Reset
demo, into docs/ui/ (delete the old 13 files) … STOP with the file list and test results. Do not commit."

**What Claude produced:**
- tests/run.js: X10 (engine reference) – REF0 with FWD-001 at USD 80,000 plus an identical FWD-002 USD 80,000 on
  INV-001 → buildExposure hedged USD 160,000, cover 160%, residual −60,000; detectExceptions → one OVER_HEDGE USD 60,000,
  VND 1,518.0m (Day-60 benchmark 25,300), Day 60, CFO, HIGH, sources FWD-001 + FWD-002. Written before any code change;
  it passed on its first run, so no app code was changed.
- Result: before 176 passed, 0 failed, 176 total → after 177 passed, 0 failed, 177 total.
- docs/report-facts.md and docs/report-alignment.md: test total 175 → 177; engine reference 46 → 47; UI smoke 23 → 24;
  X10 added to the "all forwards on an invoice added" rule in the E3 mapping. The "175" in the 16 Dec file table is the
  old bank-portal.html line count, not a test total, and was left as history.
- docs/ui/: the 13 old screenshots deleted; 5 new ones from headless Chrome (throwaway profile, file://, 1440×900, EN,
  after Reset demo), taken by a scratch DevTools-protocol driver outside the project that clicked the real controls –
  no helper file was added to the project, so none had to be removed:
  fig19-overview-ref-delay.png, fig21-policy-check.png, fig24a-approval-path-b.png (accountant prepared Path B with
  evidence and submitted; CFO approved, ref APR-INV-001-D60-v1-…), fig24b-bank-portal.png (the hand-off URL created by
  the accountant's bank-request button, loaded in the same headless browser; the pop-up round trip itself was not tested), fig25-settlement-ref-posting.png. No console errors.

**What I changed:** ____

## 2026-12-17 – Fix "VND VND 253.0m" and retake fig24a

**Prompt (short quote):** "fix this and screenshot fig24a again VND VND 253.0m"

**What Claude produced:**
- tests/run.js: R25 written first (EN Funding on Day 60 text for Path A and Path B, no doubled currency in EN or VI).
  Before the fix: 177 passed, 1 failed, 178 total (R25 failed on the doubled "VND VND").
- js/i18n.js: EN `dec.A.funding` and `dec.B.funding` start with "{v}" instead of "VND {v}" (both paths were affected).
  After: 178 passed, 0 failed, 178 total.
- docs/build-log.md BUG-025; docs/report-facts.md and docs/report-alignment.md totals 177 → 178, UI smoke 24 → 25.
- docs/ui/fig24a-approval-path-b.png retaken with the same scratch headless Chrome driver (1440×900, EN, after Reset
  demo, CFO approved Path B); no console errors. The other four screenshots were not replaced.

**What I changed:** ____
