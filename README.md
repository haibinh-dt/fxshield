# FXShield – FX exposure and settlement control (prototype)

FINA3100 Assessment 2 prototype, version **fix2.0**. All data is synthetic (entity SYN-GARMENT, banks SIM-BANK-A and SIM-BANK-B).
*Tiếng Việt: xem phần [VI](#vi--hướng-dẫn-tiếng-việt) ở cuối tệp.*

## 1. What it is and how to open it

FXShield links four records that drift apart for a Vietnamese exporter: ERP payment schedules, forward confirmations, USD balances across banks and bank postings (USD/VND).
It is **decision support only**: no FX execution, no payments, no custody, no investment or hedge advice, no forecasts, no bank recommendations, no automatic orders.
Consent, rates, roles and bank actions are **simulations**; the banner on every screen says so, in the language chosen with EN | VI.

1. Unzip the folder and keep its structure (index.html next to css/ and js/). Paths with spaces are fine.
2. Double-click `index.html`. It runs in Chrome or Microsoft Edge from `file://`: no server, no install, no internet, no login.
3. Allow pop-ups for the page if you want the bank platform to open in its own window. If they are blocked, see section 5.
4. **Reset demo** (top bar) clears what this browser saved and returns every scenario to Day 45.
5. **EN | VI** (top bar) switches the interface language. The choice is saved.

## 2. Project structure

```
prototype/
├── index.html          – app shell: navigation rail (8 screens), scenario, as-of, EN|VI, banner, chat drawer
├── bank-portal.html    – simulated partner-bank platform (separate window, EN/VI): sign in (simulated), ticket, confirm, send/download confirmation
├── css/style.css       – report palette (#CA2028, #232428 …), system fonts, tabular numerals, compact rail
├── js/data.js          – synthetic datasets (REF0, REF-DELAY, REF-POSTING), stress bands, calendar, sample files as strings
├── js/engine.js        – pure finance: exposure, flows, exceptions, policy check, options + sensitivity, settlement, coverage, bridge, audit chain
├── js/import.js        – pure: CSV/JSON/camt.053 parsing, mapping suggester, validation (incl. ambiguous "100.000")
├── js/openapi.js       – pure: simulated Open API consent and feeds, bank hand-off, confirmation checks
├── js/workflow.js      – pure: case and approval state machine, terms hash, approval reference, confirmation classification
├── js/quotes.js        – pure: simulated quote snapshots and comparison (no "best bank")
├── js/i18n.js          – pure: EN/VI strings and number/date formats
├── js/chat.js          – pure: offline "Ask FXShield" (intent matching, guardrails, answers from engine numbers)
├── js/ui.js            – rendering, roles, events, localStorage (key fxshield.state.v2); never computes finance numbers
├── tests/run.js        – `node tests/run.js` (plain Node, no dependencies; UI tests use a stub DOM)
├── tests/chat-heldout.js, tests/chat-heldout-3.js – held-out chatbot questions (report only)
└── docs/               – build-log, prompt-log, report-facts, report-alignment
```

Needed to run: `index.html`, `bank-portal.html`, `css/`, `js/`. Evidence only: `tests/`, `docs/`, `CLAUDE.md`.

## 3. Tests

```
node tests/run.js
```

Result for this version (run 2026-12-17): **175 passed, 0 failed, 175 total**. Baseline before fix2.0: 145/145.
Held-out chatbot accuracy (report only, never fails the suite): set 2 13/19 (68.4%, now marked SEEN); set 3 – fresh, frozen before its first run – 14/19 (73.7%).
The report's earlier counts (97 tests, 21 held-out questions) describe an earlier version and are **not** evidence for this one.

Browser evidence is separate from these tests: see `docs/build-log.md` → "fix2.0 browser check".

## 4. Four-minute walkthrough

Start: **Reset demo**, scenario **"Day 45 – customer delays half the payment (REF-DELAY)"**, role **Treasury accountant**, EN.
Calendar: Day 0 = 1 Jul 2026; Day 45 = Sat 15 Aug; Day 60 = Sun 30 Aug (weekend, marked); Day 75 = Mon 14 Sep. "hh:mm local" is your computer's clock.

| # | Screen · role | Do | You should see |
|---|---|---|---|
| 1 | Overview · accountant | – | Lead "USD 10,000 short on Day 60." Strip: expected USD 100,000 · sold forward USD 60,000 (60.0%) · gap USD 10,000 · budget VND 2,560.0m · Result "Pending decision". One attention row: 2 linked findings, one case (MATURITY_MISMATCH + LIQUIDITY_SHORTFALL). Click an **i** for a plain-language explanation (Esc closes). |
| 2 | Exposure & hedge policy | Tabs *covered* → *deliver on time* → *policy check* | Covered 60,000 / open 40,000. Policy check with existing contracts: stress shortfall VND 31.9m ≤ limit 40m → within limit, additional cover USD 0; the timing gap of USD 10,000 on Day 60 is a separate problem. The dashed **"Exercise: start with no hedge"** box (report Section 5 Step 4 / Appendix E2) reproduces 50.0% / USD 50,000 at limit 40m and INFEASIBLE at 30m. |
| 3 | Options & approval · accountant | **Path B** → tick the 5 evidence items → **Submit to CFO** | Path A (spot purchase Day 60) vs Path B (term-change swap). Sensitivity to the Day-75 conversion rate: 25,200 → A 2,548.0 / B 2,549.4; 25,340 → both 2,555.0 (the crossing); 25,400 → A 2,558.0 / B 2,557.4. No path is recommended. |
| 4 | Options & approval · CFO | Role → **CFO** → **Approve Path B** | "Approved · APR-INV-001-D60-v1-…". Tracks: Plan approval *Approved*; Bank execution *Pending*. Settlement still says **Projected** VND 2,549.4m: approval is not execution. |
| 5 | Options & approval · accountant | Role → accountant → **Send the approved request to the SIM-BANK platform** | bank-portal.html opens with the client approval reference. Sign in (simulated) → Confirm → Send. Back in FXShield the confirmation is VERIFIED against the reference. Pop-up blocked? See section 5. |
| 6 | Bank connections · accountant | **Connect SIM-BANK-A** → Approve consent (read-only, 4 scopes, expires Day 135) | Overview/Settlement: **"1 of 2 expected banks received. Final result withheld."** Observed VND 1,542.4m; VND 1,007.0m net still expected from SIM-BANK-B. |
| 7 | Bank connections → Settlement | **Connect SIM-BANK-B** → Approve | Actual VND 2,549.4m; bridge Budget 2,560.0 · market −32.5 · forward +24.0 · swap +0.9 · spread −2.0 · fees −1.0 · residual 0.0. |
| 8 | Bank connections → Compare rates | – | Simulated quotes, purpose first (company sells USD → bank BUY rates). A 10-VND difference on USD 10,000 = VND 100,000 gross. No "best bank". |
| 9 | Ask FXShield | Chip *"Why is there a USD gap on Day 60?"*; then type *is it a good time to buy a forward* | An answer with sources and "Go to …"; the advice question is refused (logged as CHAT_GUARDRAIL). Switch to VI: core answers come in Vietnamese. |
| 10 | Audit log | **Verify chain** | "…: chain intact – N entries verified (SHA-256)." |

Optional: scenario **REF-POSTING** shows a posting difference of −0.5m (1,259.5m posted vs 1,260.0m) and FEE_REVIEW (flagged for review under Circular 02/2021 Art. 8, no ruling).

## 5. If pop-ups are blocked

FXShield shows: "Pop-up blocked. Allow pop-ups and click again, or open the platform with this link…". A window opened from that link cannot reply automatically:
1. In the bank platform: **Sign in (simulated)** → **Confirm** → **Download confirmation (.json)**.
2. In FXShield (accountant): **Import → Forward confirmations** → choose the file.
The file goes through the same checks. A confirmation that does not echo an approval reference is recorded as **"internal approval unverified"** and needs a CFO post-review – it is never treated as a prior approval.

## 6. Scope and limitations

| Area | Implemented | Simulated | Not built |
|---|---|---|---|
| ERP data | CSV import, mapping with human approval, validation | synthetic ERP export | ERP connectors |
| Forwards/swaps | confirmation checks, approval reference echo | bank platform and its quotes | real bank messages (MT300/FpML) |
| Bank data | camt.053 parsing, matching, per-bank coverage, duplicates counted once | Open API consent and feeds | live Open API |
| Decisions | two-role workflow, terms hash, NEEDS_REVIEW on change | role switch (not a login) | real sign-in and permissions |
| Assistant | offline intents, guardrails, EN + VI for core intents | – | – |

Known limitations:
- **Chatbot.** Fixed intents and rule-based guardrails; held-out accuracy 13/19 and 14/19. Vietnamese answers exist for exposure, gap, bridge, options and guardrails; other intents answer in English with a VI notice.
- **Calendar.** Weekends are marked; no holiday calendar; value dates are not moved. The as-of day jumps from 45 to 76 when bank feeds arrive (no day-by-day clock).
- **Same-day conversion.** Settlement assumes USD received is converted the same day unless reserved; the UI labels this assumption. No inter-bank USD transfer is assumed: a needed transfer is flagged (INTERBANK_TRANSFER_REQUIRED).
- **Audit chain** cannot detect deletion of the newest entry (needs an external anchor).
- **Stress is measured from the budget rate**, the company's planning baseline, not today's spot.
- **Single invoice.** Policy inputs are exact for INV-001; many invoices would need a per-invoice calculation.
- **postMessage uses target "*"** because file:// pages have origin "null"; FXShield only listens to the window it opened and validates every payload.
- **Consent expiry** (Day 135) is beyond the synthetic calendar; covered by unit test only.

---

## VI – Hướng dẫn tiếng Việt

**FXShield** là lớp kiểm soát rủi ro tỷ giá và đối chiếu thanh toán USD/VND cho doanh nghiệp xuất nhập khẩu. Bản mẫu chỉ **hỗ trợ ra quyết định**: không giao dịch ngoại tệ, không thanh toán, không lưu ký, không tư vấn đầu tư hay phòng ngừa rủi ro, không dự báo, không gợi ý ngân hàng. Mọi dữ liệu là **mô phỏng** (SYN-GARMENT, SIM-BANK-A, SIM-BANK-B).

**Cách mở:** giải nén, giữ nguyên cấu trúc thư mục, nhấp đúp `index.html` (Chrome hoặc Edge, chạy từ `file://`, không cần mạng, máy chủ hay đăng nhập). Nút **EN | VI** trên thanh trên cùng đổi ngôn ngữ. **Đặt lại demo** đưa mọi kịch bản về Ngày 45.

**Kiểm thử:** `node tests/run.js` → **175 đạt, 0 lỗi, 175 tổng** (ngày 17/12/2026). Số liệu 97/21 trong báo cáo thuộc phiên bản cũ, không dùng làm bằng chứng cho phiên bản này.

**Trình diễn 4 phút** (kịch bản REF-DELAY, vai trò Kế toán ngân quỹ):
1. **Tổng quan:** "Ngày 60 dự kiến thiếu 10.000 USD." – một hồ sơ gồm 2 phát hiện liên kết. Nhấn **i** để xem giải thích.
2. **Dòng tiền và phòng ngừa rủi ro:** đã ký kỳ hạn 60.000 USD (60,0%); kiểm tra hạn mức với hợp đồng hiện có: thiệt hại khi căng thẳng 31,9 triệu VND ≤ 40 triệu → không cần thêm; vấn đề là thời điểm, không phải tỷ lệ phòng ngừa.
3. **So sánh phương án:** chọn Phương án B, đánh dấu 5 chứng từ, **Trình CFO**. Độ nhạy theo tỷ giá chuyển đổi Ngày 75: hai phương án bằng nhau tại 25.340.
4. Đổi vai trò sang **Giám đốc tài chính (CFO)** → **Phê duyệt**. Kết quả vẫn là **dự kiến** 2.549,4 triệu VND: phê duyệt chưa phải là thực hiện.
5. Kế toán → **Gửi yêu cầu đã duyệt sang nền tảng SIM-BANK** → cổng ngân hàng mô phỏng hiển thị mã phê duyệt → Xác nhận → Gửi.
6. **Kết nối ngân hàng:** kết nối SIM-BANK-A → "đã nhận 1/2 ngân hàng", đã ghi nhận 1.542,4 triệu VND, còn chờ 1.007,0 triệu VND. Kết nối SIM-BANK-B → thực tế 2.549,4 triệu VND, chênh lệch chưa giải thích 0,0.
7. **Hỏi FXShield:** câu hỏi về khoản thiếu USD được trả lời kèm nguồn; câu hỏi xin lời khuyên bị từ chối.
8. **Nhật ký kiểm soát → Kiểm tra chuỗi:** chuỗi băm SHA-256 nguyên vẹn.

**Nếu trình duyệt chặn cửa sổ bật lên:** mở cổng ngân hàng bằng đường liên kết, tải tệp xác nhận (.json), rồi nhập ở **Nhập dữ liệu → Xác nhận hợp đồng kỳ hạn**. Xác nhận không kèm mã phê duyệt được ghi là "chưa xác minh phê duyệt nội bộ" và cần Giám đốc tài chính xem xét sau.
