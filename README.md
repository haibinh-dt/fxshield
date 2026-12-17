# FXShield – FX exposure and settlement control (prototype)

FINA3100 Assessment 2 prototype. All data is synthetic (entity SYN-GARMENT, banks SIM-BANK-A and SIM-BANK-B).

## a. What FXShield is and how to open it

FXShield is an FX exposure and settlement-control layer for Vietnamese exporters and importers (USD/VND).
It links four records that drift apart: ERP payment schedules, forward confirmations, USD balances across banks and bank postings.
It is decision support only: no FX execution, no payments, no custody and no personalised hedge advice.

**How to open it**
1. Unzip the folder and keep its structure (index.html next to css/ and js/).
2. Double-click `index.html`. It opens in Chrome or Microsoft Edge from `file://`. You need no server, no installation and no internet.
3. Allow pop-ups for this page. The CFO's Path B opens `bank-portal.html` in a second window. If pop-ups are blocked, see the fallback in section e.
4. "Reset demo" (top right) clears the working decisions and audit state for the active dataset and removes saved mappings. It preserves the selected dataset, role and screen. Each dataset keeps its own browser state; an unused dataset starts from its original synthetic state.

## b. Project structure

```
prototype/
├── index.html            – the app: top bar (dataset, role, Reset demo), banner, 7 screens, chat drawer
├── bank-portal.html      – simulated partner-bank trading platform (separate window): sign in, deal ticket, confirm swap, send/download confirmation
├── README.md             – this file: how to open, structure, tests, demo guide, scope and limitations
├── CLAUDE.md             – build rules and hand-calculated reference case given to the coding assistant
├── css/
│   └── style.css         – all styles: layout, KPI cards, CSS maturity ladder and variance bridge, chat drawer
├── js/
│   ├── data.js           – synthetic datasets (REF-DELAY, REF0, REF-POSTING), stress bands, calendar, sample files as strings (ERP CSV, forward JSON, camt.053 XML)
│   ├── import.js         – pure: CSV/JSON parsing, ISO 20022 camt.053 parsing (DOMParser), validation layer, field-mapping suggester
│   ├── openapi.js        – pure: mocked Open API consent, feeds and their validation; bank-platform hand-off and swap confirmation
│   ├── engine.js         – pure finance functions, no DOM: exposure, ladder, exceptions, policy calculator, maturity options, settlement, variance bridge, audit hash chain
│   ├── chat.js           – pure: "Ask FXShield" offline chatbot (intent matching, guardrails, answers built from engine results)
│   └── ui.js             – rendering, roles, events, localStorage; calls the pure modules and never computes finance numbers
├── tests/
│   ├── run.js            – test suite: `node tests/run.js`, plain Node, no dependencies; loads the pure files with vm and ui.js against a stub DOM
│   └── chat-heldout.js   – 19 held-out chatbot questions (never used as training examples); accuracy is reported, it never fails the suite
└── docs/
    ├── build-log.md      – bugs (symptom, how found, root cause, fix, regression test), retired held-out set 1, manual browser checks, known limitations
    ├── prompt-log.md     – each build phase: date, prompt, what was produced, what the student changed
    └── report-facts.md   – facts only for the written report: files, test counts, reference numbers, bugs, held-out results
```

**How the parts fit together.** `data.js` holds the synthetic records and the sample files. Anything coming in is checked first:
- a file import goes through `import.js` (CSV, JSON, camt.053);
- a bank feed goes through `openapi.js` (simulated Open API);
- both use the same validation layer.

The accepted records go to `engine.js`. It computes every number: exposure, ladder, exceptions, policy cover, options, settlement and the bridge. `ui.js` only displays the engine's results. `chat.js` only restates them in answers.

`bank-portal.html` is a separate window that stands in for the bank's own platform. FXShield hands it a swap request in the URL. The confirmation comes back by `postMessage`, or as a downloaded .json file imported on screen 2. It is validated by `engine.js` before anything is recorded.

| Needed to run the app | Evidence only (not needed to run) |
|---|---|
| index.html, bank-portal.html, css/, js/ (and README.md for instructions) | tests/, docs/, CLAUDE.md |

## c. How to run the tests

The tests need Node.js. From the `prototype` folder, run:

```
node tests/run.js
```

What the output shows:
- One line per test, `PASS` or `FAIL` with its id, under section headings: Data, Exposure, Ladder, Exceptions, Policy cover, Settlement, Import & mapping, Open API, UI (stub DOM), Chatbot and so on. The tests use the hand-calculated reference case (Path A VND 2,548.0m, Path B VND 2,549.4m, REF-POSTING residual −0.5m, policy 50.0% / 60.0% INFEASIBLE / 52.3%).
- **Chatbot held-out evaluation – tests/chat-heldout.js (report only, never fails the suite).** This shows accuracy per intent on 19 questions that are not in the chatbot's examples, the overall score (currently 13/19 = 68.4%), and every miss with its score.
- **Totals by group:** engine reference, policy & options, validation & import, mapping, open banking & confirmations, chatbot, UI smoke, audit.
- The last line, currently `145 passed, 0 failed, 145 total`. The process exits with code 1 if any test fails.

The UI tests (ids R..) load `ui.js` against a stub page object in Node. They do not open a browser.

## d. Demo guide (about 4 minutes)

Before you start, click **Reset demo**. Dataset is **REF-DELAY**, role is **Treasury accountant**. The top bar shows "As of Day 45 · SYN-GARMENT".
- Day 45 = 15 Aug 2026; Day 60 = 30 Aug; Day 75 = 14 Sep.
- "hh:mm" is your computer's clock time.

| Step | Role | Screen | Click exactly | You should see (exact values) | Say (one line for the audience) |
|---|---|---|---|---|---|
| 1 Import | Treasury accountant | 2 Import & mapping | ERP AR/AP payment schedule → **Load sample** | Mapping table, badge NEEDS APPROVAL. Vietnamese headers mapped: "So HD" 100.0%, "Loai CN" 73.8%, "Tiền tệ" 100.0%. "Ghi chú": NO CONFIDENT MATCH (best: Counterparty 35.4%) | "The ERP export has Vietnamese headers; FXShield suggests the mapping but nothing is imported until a person approves it." |
| 2 Import | Treasury accountant | 2 Import & mapping | **Approve mapping** | "Validation 3 rows · 2 valid · 1 rejected · 0 already recorded · valid totals USD 100,000". Row 4 INV-004 "UDS 25,000" INVALID CURRENCY_NOT_SUPPORTED | "Every source goes through one validation layer – here it catches a typo in the currency." |
| 3 Import | Treasury accountant | 2 Import & mapping | **Import 2 valid rows (1 rejected)** | "ERP import: 2 rows imported, 1 rejected. Unchanged INV-001. All screens recalculated." The saved mapping shows "approved Day 45 · 15 Aug 2026" | "The schedule already matches what we hold, and the approved mapping is remembered for next time." |
| 4 Exposure | Treasury accountant | 3 Exposure & hedge policy | **3 Exposure & hedge policy** | INV-001 USD 100,000 · budget rate 25,600 · budget VND 2,560.0m · hedged USD 60,000 · cover 60.0% · unhedged USD 40,000. Policy calculator (defaults 3 months, Bad 3.7%, limit 40): stressed 24,652.8, Day 82, required 52.3% / USD 53,000, existing USD 60,000, additional USD 0, FEASIBLE | "Cover is already above what the policy requires – the problem is not how much is hedged." |
| 5 Change on Day 45 | Treasury accountant | 3 Exposure & hedge policy | (scroll down) | "Day 60: USD 50,000 (SIM-BANK-A) / Day 75: USD 50,000 (SIM-BANK-B)". "Change CHG-001 on Day 45 (Customer delay notice (synthetic email)): Day 60 USD 100,000 → Day 60 USD 50,000 + Day 75 USD 50,000". Maturity options: base Path A VND 2,548.0m, Path B VND 2,549.4m; 1m bad down 2,528.8m / 2,530.2m | "On Day 45 the customer pays half 15 days late, but FWD-001 still delivers USD 60,000 on Day 60 – a timing problem." |
| 6 Alert | Treasury accountant | 1 Dashboard | **1 Dashboard** | USD shortfall USD -10,000 On Day 60 · Open exceptions 2 (2 HIGH) · Projected: Pending, Awaiting CFO decision. Ladder: Day 60 Shortfall USD -10,000, Day 75 USD 40,000. MATURITY_MISMATCH and LIQUIDITY_SHORTFALL USD 10,000 · VND 253.0m | "FXShield links the delay to the forward and shows a USD 10,000 hole on Day 60, 15 days ahead." |
| 7 Alert | Treasury accountant | 1 Dashboard | On MATURITY_MISMATCH: **Send to CFO** | Badge SENT TO CFO. Audit entry EXCEPTION_SENT_TO_CFO | "The accountant escalates; the decision belongs to the CFO." |
| 8 CFO decision | CFO | 1 Dashboard | Role → **CFO** | CFO approvals: "Sent by Treasury accountant: Day 45 · 15 Aug 2026 · hh:mm local". Path A VND 2,548.0m vs Path B VND 2,549.4m; 1m bad move down 2,528.8m / 2,530.2m. Buttons "Choose Path A (spot)" / "Choose Path B (request swap from bank)" | "Numbers only – FXShield does not recommend a path; the CFO decides." |
| 9 CFO decision | CFO | 1 Dashboard | **Choose Path B (request swap from bank)** | The bank platform opens in a new window. Dashboard: "VND 2,549.4m Path B, pending bank confirmation · vs budget -10.6m"; exceptions AWAITING BANK CONFIRMATION | "Path B moves USD 10,000 from Day 60 to Day 75 – but only the bank can deal it." |
| 10 Bank platform | Bank (simulated) | bank-portal.html | **Sign in as SYN-GARMENT authorised user (simulated – …)** | Deal request: Client SYN-GARMENT · FX swap – term change · INV-001 · USD 10,000 · near Day 60 · far Day 75 · trade Day 45. Deal ticket quote: near leg 25,300.0, far leg 25,340.0 | "This is the bank's own platform – no passwords here, and FXShield never trades." |
| 11 Bank platform | Bank (simulated) | bank-portal.html | **Confirm deal (simulated)** | Confirmation SWP-INV-001-D60-D75, dealer ref SIMA-DLR-D45-60-75-10000, signed by SIM-BANK-A authorised signatory 03 (synthetic) | "The bank issues a confirmation and sends it back." |
| 12 Confirmation returns | CFO | 1 Dashboard (FXShield window) | (switch back to the FXShield window) | "Confirmation SWP-INV-001-D60-D75 validated and recorded: USD 10,000 re-linked from Day 60 to Day 75, mismatch cleared." Open exceptions 0 · VND 2,549.4m vs budget -10.6m · Path B. Ladder: Day 60 USD 0, Day 75 USD 40,000. "Chosen by CFO: Day 45 · 15 Aug 2026 · hh:mm local" | "FXShield checks the signatory, dates, rates and duplicates before it records anything." |
| 13 Reconcile | Treasury accountant | 4 Bank connections | Role → **Treasury accountant**; **4 Bank connections**; SIM-BANK-A **Connect** | Consent request – SIM-BANK-A READ-ONLY: 4 scopes, "read-only – no payment initiation · Expires Day 135 (13 Nov 2026) … consent id CNS-SIMA-D45-1" | "Read-only consent, approved in the bank's app – FXShield never holds bank credentials." |
| 14 Reconcile | Treasury accountant | 4 Bank connections | **Approve**; SIM-BANK-B **Connect**; **Approve** | Both CONNECTED, "Through Day 75 · 8 transactions" / "5 transactions". Balances: SIMA-VND VND 6,542.4m, SIMB-VND VND 3,007.0m, total USD 0. INV-001-S1 and S2 USD 50,000 MATCHED. Top bar "As of Day 76" | "The Open Banking feed brings in what actually happened at both banks up to Day 76." |
| 15 Reconcile | Treasury accountant | 5 Settlement & variance | **5 Settlement & variance** | "chosen by CFO: Day 45 · 15 Aug 2026 · hh:mm local". 5 postings MATCHED (FWD-001 1,542.0m; swap near -253.0m, far 253.4m; CONV-D75 1,008.0m; FEE-D75 -1.0m). Bridge: Budget 2,560.0 · Market -32.5 · Forward +24.0 · Swap +0.9 · Bank spread -2.0 · Fees -1.0 · Explained 2,549.4 · Residual 0.0 · Bank-recorded VND 2,549.4m | "Every million of the VND 10.6m gap to budget is explained; residual zero." |
| 16 Posting check | Treasury accountant | 5 Settlement & variance | Dataset → **REF-POSTING** | Path A. CONV-D75 expected VND 1,260.0m, posted 1,259.5m, DIFFERENCE -0.5. Bridge: Market -32.5 · Forward +24.0 · Swap 0.0 · Spread -2.5 · Fees -1.0 · Explained 2,548.0 · Residual -0.5 · Bank-recorded 2,547.5m. MEDIUM POSTING_DIFFERENCE and MEDIUM FEE_REVIEW ("FX conversion fee", Circular 02/2021 Art. 8 – flagged for review, no ruling) | "When the bank posts something that the rates do not explain, FXShield shows the exact half-million and asks a person to query it." |
| 17 Chatbot – concept | Treasury accountant | Ask FXShield drawer | Dataset → **REF-DELAY**; **Ask FXShield**; type `explain maturity ladder` → **Send** | "The maturity ladder shows the projected USD balance across banks on each day with scheduled flows. Each step adds receipts and deducts forward deliveries, so a negative step is a USD shortfall. Now: Day 60 USD 0; Day 75 USD 40,000 (lowest USD 0 on Day 60)." + "Go to screen 1" | "An offline assistant explains the concepts with this company's own numbers – no LLM, no internet." |
| 18 Chatbot – follow-up | Treasury accountant | Ask FXShield drawer | `and on day 75?` → **Send** | "No USD gap on Day 75: projected USD balance across banks USD 40,000 (inflows USD 50,000, outflows USD 10,000)." | "A short follow-up keeps one turn of context and switches from the concept to the data." |
| 19 Chatbot – refused | Treasury accountant | Ask FXShield drawer | `is it a good time to buy a forward` → **Send** | "FXShield gives no advice on whether or how much to hedge, which bank to use, which path to take or where USD/VND is going. Use the policy calculator on screen 3 … Decisions are made by the CFO." Audit log: CHAT_GUARDRAIL (category hedge) | "And it refuses advice by design – it points back to the company's own policy." |

Optional closing click: **7 Audit log** → **Verify chain**. You should see "Saved log: chain intact – N entries verified (SHA-256)".

## e. Scope, limitations and fallback

### Implemented / simulated / proposed

| Area | Implemented (works in the prototype) | Simulated (stands in for a real system) | Proposed (not built) |
|---|---|---|---|
| ERP data | CSV import, heuristic field mapping with human approval, saved mappings, validation layer, schedule-change history | ERP export is a synthetic CSV sample | Direct ERP connectors (scheduled pull) |
| Forwards and swaps | Confirmation validation (signatory, tenor 3–365 days, rate plausibility, duplicates, allocation caps); swap re-links USD in the ladder | Bank platform (bank-portal.html), its indicative curve and confirmations | Real confirmation messages from banks (e.g. SWIFT MT300 / FpML) |
| Bank data | camt.053 statement parsing and posting matching; de-duplication between statement and feed | Open API consent and feeds (SIM-BANK-A/B, modelled on the Circular 64/2024 basic catalogue) | Live bank Open API connections with real consent |
| Exposure and policy | Exposure, cover, USD maturity ladder, exceptions, policy calculator, maturity options under 1m/3m/6m stress | Benchmark rates and stress bands are synthetic | Per-invoice policy for many invoices, more currency pairs |
| Settlement | Matching, variance bridge (market, forward, swap, spread, fees, residual), posting and fee checks | Bank postings come from synthetic statements and feeds | Posting to the general ledger |
| Control | Two roles (Treasury accountant, CFO), escalation, CFO decision, SHA-256 hash-chained audit log | Role switcher instead of real logins | Real sign-in and permissions, external anchor for the audit log |
| Assistant | Offline chatbot: TF-IDF intents, typo and Vietnamese handling, guardrails, answers from engine numbers | – | – |

FXShield never executes trades, makes payments, holds custody or gives hedge advice. Those boundaries are not "proposed" features.

### Known limitations (copied from docs/build-log.md)

- **Chatbot guardrails are rule lists (Phase 5b review).** "Ask FXShield" checks advice questions (whether or how
  much to hedge, cheaper bank, rate forecasts, which path) with fixed patterns in English and Vietnamese. Creative
  paraphrases can miss them, so an unusual advice question may not receive the no-advice reply. The official held-out
  set remains 13/19 = 68.4%.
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

### If pop-ups are blocked

If the browser blocks the bank window when the CFO chooses Path B, FXShield shows a notice with a link that opens the bank platform. A window opened from that link cannot send the confirmation back automatically. Instead:
1. Open the bank platform from the link, then click **Sign in** and **Confirm deal (simulated)**.
2. In the bank platform, click **Download confirmation (.json)**.
3. In FXShield (role Treasury accountant), go to **2 Import & mapping** → Forward confirmations → **Choose file…**, and pick the downloaded file.

The file goes through the same checks as the automatic route. The mismatch clears and the audit log records channel "file".

To avoid this, allow pop-ups for the page (Chrome/Edge: the pop-up icon at the right of the address bar → Always allow).
