// FXShield shared translation catalogue (EN | VI) and locale-aware formatting. Classic script: window.FXI18n.
// Pure: no DOM, no network. Used by ui.js, bank-portal.html and chat.js. Canonical codes, record ids, numbers in the
// data and hashes are never translated; only what is displayed around them.
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- formatting
  function group(n, dp, lang) {
    var s = Math.abs(n).toFixed(dp), neg = n < 0 && /[1-9]/.test(s), p = s.split('.');
    var th = lang === 'vi' ? '.' : ',', dec = lang === 'vi' ? ',' : '.';
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, th);
    return (neg ? '−' : '') + p.join(dec);
  }
  var WD = { en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], vi: ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var BASE = Date.UTC(2026, 6, 1); // Day 0 = 1 Jul 2026 (same as js/data.js)
  function fmt(lang) {
    lang = lang === 'vi' ? 'vi' : 'en';
    var f = {
      lang: lang,
      num: function (n, dp) { return n == null ? '–' : group(n, dp || 0, lang); },
      usd: function (u) { return u == null ? '–' : (lang === 'vi' ? group(u, 0, lang) + ' USD' : 'USD ' + group(u, 0, lang)); },
      vndM: function (v) { return v == null ? '–' : (lang === 'vi' ? group(v / 1e6, 1, lang) + ' triệu VND' : 'VND ' + group(v / 1e6, 1, lang) + 'm'); },
      vnd: function (v) { return v == null ? '–' : (lang === 'vi' ? group(v, 0, lang) + ' VND' : 'VND ' + group(v, 0, lang)); },
      signedM: function (v) { if (v == null) return '–'; var s = group(v / 1e6, 1, lang); return (v > 0 && /[1-9]/.test(s) ? '+' : '') + s; },
      pct: function (ratio, dp) { return ratio == null ? '–' : group(ratio * 100, dp == null ? 1 : dp, lang) + '%'; },
      pctN: function (n, dp) { return n == null ? '–' : group(n, dp == null ? 1 : dp, lang) + '%'; },
      rate: function (r) { if (r == null) return '–'; var dp = (String(r).split('.')[1] || '').length; return group(r, Math.min(dp, 2), lang); },
      day: function (d) { return d == null ? '–' : (lang === 'vi' ? 'Ngày ' : 'Day ') + d; },
      date: function (d) {
        if (d == null) return '–';
        var x = new Date(BASE + d * 86400000), w = WD[lang][x.getUTCDay()];
        return lang === 'vi' ? w + ', ' + pad(x.getUTCDate()) + '/' + pad(x.getUTCMonth() + 1) + '/' + x.getUTCFullYear()
          : w + ' ' + x.getUTCDate() + ' ' + MON[x.getUTCMonth()] + ' ' + x.getUTCFullYear();
      },
      weekend: function (d) { var w = new Date(BASE + d * 86400000).getUTCDay(); return w === 0 || w === 6; },
      dayDate: function (d) { return d == null ? '–' : f.day(d) + ' · ' + f.date(d); },
      time: function (iso) { return iso ? String(iso).slice(11, 16) : '–'; }
    };
    return f;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // ---------------------------------------------------------------- catalogue: key -> [English, Vietnamese]
  var C = {
    // shell
    'app.sub': ['FX exposure & settlement control · USD/VND', 'Kiểm soát rủi ro tỷ giá và đối chiếu · USD/VND'],
    'banner': ['Synthetic data – decision support only – no trading, payments or advice', 'Dữ liệu mô phỏng – chỉ hỗ trợ ra quyết định – không giao dịch, thanh toán hay tư vấn'],
    'banner.sim': ['Roles, consent, rates and bank actions are simulations.', 'Vai trò, ủy quyền, tỷ giá và thao tác ngân hàng đều là mô phỏng.'],
    'company': ['Company', 'Công ty'], 'scenario': ['Demo scenario', 'Kịch bản demo'], 'asof': ['As of', 'Tính đến'],
    'role': ['Role (simulated)', 'Vai trò (mô phỏng)'], 'role.ACCOUNTANT': ['Treasury accountant', 'Kế toán ngân quỹ'], 'role.CFO': ['CFO', 'Giám đốc tài chính (CFO)'],
    'role.note': ['Client-side role switch for the demo – not a login.', 'Đổi vai trò trên trình duyệt để demo – không phải đăng nhập.'],
    'reset': ['Reset demo', 'Đặt lại demo'], 'reset.confirm': ['Reset the demo? All decisions, notes and audit entries are cleared and the scenarios are restored.', 'Đặt lại demo? Mọi quyết định, ghi chú và nhật ký sẽ bị xóa và các kịch bản được khôi phục.'],
    'storage.off': ['Browser storage is unavailable: changes will be lost when the page closes.', 'Trình duyệt không cho lưu dữ liệu: thay đổi sẽ mất khi đóng trang.'],
    'coverage.chip': ['Bank data: {r} of {n} expected banks', 'Dữ liệu ngân hàng: {r}/{n} ngân hàng dự kiến'],
    'coverage.none': ['Bank data: none needed yet', 'Dữ liệu ngân hàng: chưa cần'],
    'ref.strip': ['USD/VND reference (simulated)', 'Tỷ giá tham khảo USD/VND (mô phỏng)'],
    'ref.notdeal': ['benchmark, not dealable', 'tham chiếu, không giao dịch được'],
    'ref.compare': ['Compare rates', 'So sánh tỷ giá'],
    'weekend.note': ['{d} is a weekend: a real value date would move to a business day. No holiday calendar is modelled.', '{d} là ngày cuối tuần: ngày giá trị thực tế sẽ chuyển sang ngày làm việc. Chưa mô hình lịch nghỉ lễ.'],
    'days.note': ['Scenario days count calendar days from Day 0 (1 Jul 2026).', 'Ngày kịch bản tính theo ngày lịch từ Ngày 0 (01/07/2026).'],
    // scenarios
    'sc.REF0': ['Day 45 – forward and invoice on plan', 'Ngày 45 – hợp đồng kỳ hạn và hóa đơn đúng kế hoạch'],
    'sc.REF0.changed': ['Day 45 – customer delay imported from the ERP', 'Ngày 45 – đã nhập thông báo khách trả chậm từ ERP'],
    'sc.REF-DELAY': ['Day 45 – customer delays half the payment', 'Ngày 45 – khách hàng trả chậm một nửa'],
    'sc.REF-POSTING': ['Day 76 – settled, bank posting to check', 'Ngày 76 – đã tất toán, cần kiểm tra bút toán'],
    // nav
    'nav.dashboard': ['Overview', 'Tổng quan'], 'nav.import': ['Import', 'Nhập dữ liệu'],
    'nav.exposure': ['Exposure & hedge policy', 'Dòng tiền và phòng ngừa rủi ro'], 'nav.decisions': ['Options & approval', 'So sánh phương án'],
    'nav.banks': ['Bank connections', 'Kết nối ngân hàng'], 'nav.settlement': ['Settlement', 'Đối chiếu thanh toán'],
    'nav.cases': ['Cases', 'Hồ sơ xử lý'], 'nav.audit': ['Audit log', 'Nhật ký kiểm soát'],
    // generic
    'yes': ['Yes', 'Có'], 'no': ['No', 'Không'], 'close': ['Close', 'Đóng'], 'cancel': ['Cancel', 'Hủy'], 'details': ['Details', 'Chi tiết'],
    'show.all': ['Show all', 'Xem tất cả'], 'go': ['Open', 'Mở'], 'owner': ['Owner', 'Phụ trách'], 'due': ['Due', 'Hạn'],
    'status': ['Status', 'Trạng thái'], 'source': ['Source', 'Nguồn'], 'bank': ['Bank', 'Ngân hàng'], 'amount': ['Amount', 'Số tiền'],
    'day': ['Day', 'Ngày'], 'rate': ['Rate', 'Tỷ giá'], 'none': ['None', 'Không có'], 'help.label': ['Explain: {t}', 'Giải thích: {t}'],
    'simulated': ['Simulated', 'Mô phỏng'], 'records': ['Related records', 'Hồ sơ liên quan'],
    // overview
    'ov.title': ['Overview', 'Tổng quan'],
    'ov.sub.acc': ['What changed, what is missing, when it is needed and the next permitted step.', 'Điều gì đã thay đổi, còn thiếu gì, cần khi nào và bước tiếp theo được phép.'],
    'ov.sub.cfo': ['Decisions waiting for you, timing, liquidity and the evidence behind each figure.', 'Quyết định đang chờ, thời hạn, thanh khoản và bằng chứng cho từng số liệu.'],
    'lead.gap': ['USD {usd} short on {day}.', 'Ngày {dayn} dự kiến thiếu {usdv}.'],
    'lead.gap.why': ['Your customer expects to pay {in} by then. You must deliver {out} to the bank. You have {left} days to review the gap.', 'Khách hàng dự kiến trả {in} trước hoặc trong ngày đó. Công ty phải giao {out} cho ngân hàng. Còn {left} ngày để xử lý.'],
    'lead.gap.why.past': ['The customer paid {in} by then; the bank was owed {out}.', 'Khách hàng đã trả {in} trước ngày đó; công ty phải giao {out} cho ngân hàng.'],
    'lead.gap.hist': ['Historical: USD {usd} was short on {day}; covered by {ev}.', 'Đã xảy ra: thiếu {usdv} vào {dayn}; đã bù bằng {ev}.'],
    'lead.ok': ['No USD shortfall expected.', 'Không dự kiến thiếu USD.'],
    'lead.ok.why': ['{in} is due by {day}; the forward delivery that day is {out}.', '{in} dự kiến về trước {day}; hợp đồng kỳ hạn cần giao {out} trong ngày đó.'],
    'lead.recon.ok': ['Reconciled: {v}, {var} against budget.', 'Đã đối chiếu xong: {v}, chênh lệch {var} so với ngân sách.'],
    'lead.recon.items': ['Settled: {n} item(s) still need review before the case can close.', 'Đã tất toán: còn {n} mục cần xem xét trước khi đóng hồ sơ.'],
    'lead.partial': ['{r} of {n} expected banks received. Final result withheld.', 'Đã nhận dữ liệu {r}/{n} ngân hàng dự kiến. Chưa đưa ra kết quả cuối cùng.'],
    'lead.partial.why': ['Observed so far {obs}; still expected from {banks}: {out} net.', 'Đã ghi nhận {obs}; còn chờ từ {banks}: {out} (ròng).'],
    'lead.missing': ['Every expected bank has reported, but {n} expected entr(y/ies) are missing. Final result withheld.', 'Mọi ngân hàng dự kiến đã gửi dữ liệu nhưng còn thiếu {n} bút toán dự kiến. Chưa đưa ra kết quả cuối cùng.'],
    'lead.missing.why': ['Observed so far {obs}; {out} net expected but not posted: {refs}.', 'Đã ghi nhận {obs}; còn {out} (ròng) dự kiến nhưng chưa hạch toán: {refs}.'],
    'stage.line': ['Plan status', 'Tình trạng phương án'],
    'att.title': ['What needs attention', 'Việc cần xử lý'],
    'att.finding': ['Finding', 'Phát hiện'], 'att.impact': ['Financial impact', 'Ảnh hưởng tài chính'], 'att.next': ['Next step', 'Bước tiếp theo'], 'att.owner': ['Owner and due date', 'Phụ trách và hạn'],
    'att.none': ['Nothing needs attention now.', 'Hiện không có việc cần xử lý.'],
    'att.linked': ['{n} linked findings · one case', '{n} phát hiện liên quan · một hồ sơ'],
    'att.funding': ['Funding need {usd} (not a loss)', 'Nhu cầu vốn {usd} (không phải khoản lỗ)'],
    'att.outlay': ['Illustrative gross purchase {v} at {r}', 'Chi phí mua tham khảo {v} theo tỷ giá {r}'],
    'att.data': ['Bank data incomplete', 'Dữ liệu ngân hàng chưa đủ'],
    'att.data.impact': ['{out} still expected; no final variance', 'Còn chờ {out}; chưa có chênh lệch cuối cùng'],
    'att.data.next': ['Connect or refresh {banks}', 'Kết nối hoặc cập nhật {banks}'],
    'att.approval': ['Plan waiting for CFO approval', 'Phương án chờ CFO phê duyệt'],
    'att.by': ['by {d}', 'trước {d}'],
    'pos.expected': ['Expected from customer', 'Dự kiến thu từ khách hàng'], 'pos.contracted': ['Sold forward (contracted)', 'Đã bán kỳ hạn (đã ký)'],
    'pos.gap': ['Delivery gap', 'Thiếu hụt USD khi giao'], 'pos.budget': ['Budget value', 'Giá trị theo ngân sách'], 'pos.result': ['Result', 'Kết quả'],
    'pos.open': ['Open (not yet received)', 'Còn mở (chưa nhận)'],
    'res.pending': ['Pending decision', 'Chờ quyết định'], 'res.projected': ['Projected {v}', 'Dự kiến {v}'], 'res.partial': ['Withheld – data incomplete', 'Chưa có – thiếu dữ liệu'],
    'res.actual': ['Bank-recorded {v}', 'Theo ngân hàng {v}'],
    // chart
    'ch.title': ['Dated USD flows and balance', 'Dòng tiền USD theo ngày và số dư'],
    'ch.revised': ['Revised schedule', 'Lịch đã điều chỉnh'], 'ch.compare': ['Original vs revised', 'So sánh lịch gốc và lịch mới'],
    'ch.original': ['Original schedule', 'Lịch gốc'], 'ch.scheduled': ['Scheduled', 'Theo kế hoạch'], 'ch.confirmed': ['Bank-confirmed only', 'Chỉ dòng tiền ngân hàng đã xác nhận'],
    'ch.in': ['Receipt', 'Tiền về'], 'ch.out': ['Delivery to bank', 'Giao cho ngân hàng'], 'ch.bal': ['Balance after the day', 'Số dư cuối ngày'],
    'ch.zero': ['zero', 'không'], 'ch.short': ['short', 'thiếu'],
    'ch.note': ['Opening usable USD {o} (all banks). Same-day receipts are assumed to arrive before deliveries; if a receipt comes late in the day the gap is larger.', 'Số dư USD đầu kỳ có thể dùng {o} (mọi ngân hàng). Giả định tiền về trước khi giao trong cùng ngày; nếu tiền về muộn trong ngày, thiếu hụt sẽ lớn hơn.'],
    'ch.noflows': ['No dated flows.', 'Không có dòng tiền theo ngày.'],
    // exposure
    'ex.title': ['Exposure & hedge policy', 'Dòng tiền và phòng ngừa rủi ro'],
    'ex.sub': ['Three questions about one invoice. A what-if here never changes the books.', 'Ba câu hỏi cho một hóa đơn. Phép thử ở đây không thay đổi sổ sách.'],
    'ex.invoice': ['Invoice', 'Hóa đơn'],
    'ex.t1': ['What is covered?', 'Đã khóa tỷ giá cho bao nhiêu?'], 'ex.t2': ['Can we deliver on time?', 'Có đủ USD để giao đúng hạn?'], 'ex.t3': ['Test company policy', 'Kiểm tra hạn mức rủi ro'],
    'ex.cov.expected': ['expected', 'dự kiến thu'], 'ex.cov.contracted': ['contracted', 'đã ký kỳ hạn'], 'ex.cov.exposed': ['still exposed', 'còn chịu rủi ro tỷ giá'],
    'ex.cov.text': ['{c} of the {q} expected is sold forward at a fixed rate ({p}). A fall in the dollar affects only the other {r}. This does not tell you whether the USD will be there on the delivery day.', 'Công ty đã khóa tỷ giá cho {c} trong {q} dự kiến thu, tương đương {p}. Biến động tỷ giá chỉ ảnh hưởng phần {r} còn lại. Tỷ lệ này chưa cho biết công ty có đủ USD vào ngày giao hay không.'],
    'ex.cov.rates': ['Budget rate {b} · contracted rate {f} ({id}, {bank}, value {d})', 'Tỷ giá ngân sách {b} · tỷ giá đã ký {f} ({id}, {bank}, giá trị {d})'],
    'ex.del.in': ['Due in by {d}', 'Dự kiến thu đến {d}'], 'ex.del.out': ['Due out on {d}', 'Phải giao ngày {d}'], 'ex.del.open': ['Opening USD', 'Số dư USD đầu kỳ'],
    'ex.del.short': ['Short on {d}', 'Thiếu vào {d}'], 'ex.del.late': ['Late receipt {usd} on {d}', 'Khoản thu trễ {usd} vào {d}'],
    'ex.flag.limit.ok': ['Coverage meets the stress limit', 'Mức phòng ngừa đạt hạn mức chịu lỗ'], 'ex.flag.limit.no': ['Coverage does not meet the stress limit', 'Mức phòng ngừa chưa đạt hạn mức chịu lỗ'],
    'ex.flag.delivery.no': ['Delivery shortfall {usd} on {d}', 'Thiếu USD khi giao {usd} vào {d}'], 'ex.flag.delivery.ok': ['Deliveries are covered by receipts', 'Tiền về đủ để giao'],
    'ex.case.link': ['Open the case', 'Mở hồ sơ'],
    'pol.real': ['Your invoice with its existing hedge', 'Hóa đơn thực tế cùng hợp đồng đã ký'],
    'pol.exercise': ['Exercise: start with no hedge', 'Bài tập: bắt đầu khi chưa phòng ngừa'],
    'pol.exercise.note': ['Isolated exercise matching the report (Section 5, Step 4 "When the policy cannot be met"; Appendix E2). It ignores existing contracts and changes nothing.', 'Bài tập độc lập theo báo cáo (Mục 5, Bước 4 "When the policy cannot be met"; Phụ lục E2). Không tính hợp đồng đã ký và không thay đổi dữ liệu.'],
    'pol.horizon': ['Stress horizon', 'Kỳ kiểm tra'], 'pol.band': ['Stress level', 'Mức biến động'], 'pol.stressOverride': ['Stress rate (optional override)', 'Tỷ giá kiểm tra (tùy chọn)'],
    'pol.limit': ['Approved loss limit (VND m)', 'Hạn mức chịu lỗ đã duyệt (triệu VND)'], 'pol.quote': ['New forward quote for extra cover (only if needed)', 'Báo giá kỳ hạn mới cho phần bổ sung (chỉ khi cần)'],
    'pol.buffer': ['Planning buffer (days)', 'Số ngày dự phòng'], 'pol.deliverable': ['Deliverable USD at maturity (optional override)', 'USD có thể giao khi đáo hạn (tùy chọn)'],
    'pol.fwdExample': ['Example forward rate', 'Tỷ giá kỳ hạn ví dụ'],
    'pol.typical': ['Typical', 'Thông thường'], 'pol.bad': ['Bad (1 in 20)', 'Xấu (1/20)'], 'pol.severe': ['Largest since 2020', 'Lớn nhất từ 2020'],
    'pol.h1m': ['1 month', '1 tháng'], 'pol.h3m': ['3 months', '3 tháng'], 'pol.h6m': ['6 months', '6 tháng'],
    'pol.out.stress': ['Stress rate', 'Tỷ giá kiểm tra'], 'pol.out.before': ['Stress loss before cover', 'Lỗ khi kiểm tra – chưa phòng ngừa'],
    'pol.out.after': ['Stress loss after existing cover', 'Lỗ khi kiểm tra – sau hợp đồng đã ký'], 'pol.out.limit': ['Company limit', 'Hạn mức công ty'],
    'pol.out.existing': ['Existing cover', 'Đã phòng ngừa'], 'pol.out.additional': ['Additional amount implied by policy', 'Số cần phòng ngừa thêm theo chính sách'],
    'pol.out.deliverable': ['Deliverable at {d}', 'Có thể giao vào {d}'], 'pol.out.breach': ['Remaining breach', 'Phần vượt hạn mức còn lại'],
    'pol.out.reqTotal': ['Total cover needed at {r}', 'Tổng mức phòng ngừa cần tại {r}'],
    'pol.st.WITHIN_LIMIT': ['Within the limit: no extra cover needed, so no new quote is needed.', 'Trong hạn mức: không cần phòng ngừa thêm nên không cần báo giá mới.'],
    'pol.st.NEED_QUOTE': ['Extra cover is needed: enter a current forward quote from your bank.', 'Cần phòng ngừa thêm: nhập báo giá kỳ hạn hiện tại của ngân hàng.'],
    'pol.st.QUOTE_STALE': ['The quote is out of date: refresh it before using it.', 'Báo giá đã cũ: cần cập nhật trước khi dùng.'],
    'pol.st.QUOTE_INEFFECTIVE': ['This quote does not reduce the stress loss: the formula has no meaningful answer.', 'Báo giá này không làm giảm lỗ khi kiểm tra: công thức không có kết quả có ý nghĩa.'],
    'pol.st.FEASIBLE': ['Policy can be met with the additional amount shown.', 'Có thể đáp ứng chính sách với số bổ sung nêu trên.'],
    'pol.st.INFEASIBLE': ['Cannot be met within deliverable USD: goes to the CFO.', 'Không thể đáp ứng trong phạm vi USD có thể giao: chuyển CFO.'],
    'pol.st.NO_EXPOSURE': ['No USD exposure.', 'Không có rủi ro USD.'],
    'pol.timing': ['Timing is separate: {usd} short on {d} even though the policy is met. A later hedge cannot cure an earlier delivery date.', 'Thời điểm là vấn đề riêng: thiếu {usd} vào {d} dù đã đạt chính sách. Hợp đồng mới đáo hạn muộn hơn không bù được ngày giao sớm hơn.'],
    'pol.conditional': ['Illustrative and conditional on timely delivery. It applies your approved limit; it is not advice.', 'Chỉ để minh họa, với giả định tiền về đúng hạn. Áp dụng hạn mức công ty đã duyệt; không phải tư vấn.'],
    'pol.formula': ['Formula, sources and rounding', 'Công thức, nguồn và cách làm tròn'],
    'pol.formula.text': ['Shortfall = Q × (B − S) − Σ qᵢ × (Fᵢ − S). Extra USD = (shortfall − limit) ÷ (F_new − S), rounded UP to USD 1,000, capped by unallocated exposure and USD deliverable by the hedge maturity (latest receipt + buffer). Stress is measured from the budget rate. Bands: month-end USD/VND moves Jan 2020–Oct 2026, either direction (ValutaFX; team calculation).', 'Thiếu hụt = Q × (B − S) − Σ qᵢ × (Fᵢ − S). USD bổ sung = (thiếu hụt − hạn mức) ÷ (F_mới − S), làm tròn LÊN 1.000 USD, giới hạn bởi phần chưa phòng ngừa và USD có thể giao đến ngày đáo hạn (ngày thu cuối + số ngày dự phòng). Mức kiểm tra tính từ tỷ giá ngân sách. Dải biến động: tỷ giá USD/VND cuối tháng 01/2020–10/2026, hai chiều (ValutaFX; nhóm tính).'],
    'pol.ex.out.cover': ['Cover needed', 'Mức phòng ngừa cần'], 'pol.ex.out.usd': ['USD needed', 'USD cần'],
    'pol.send': ['Send to CFO', 'Gửi CFO'], 'pol.sent': ['Sent to CFO – {d}, {t} local', 'Đã gửi CFO – {d}, {t} giờ máy'],
    'rates.records': ['Rate records behind these numbers', 'Bản ghi tỷ giá dùng cho các số liệu'],
    'rates.scenario': ['Scenario rate (future, not observed on the as-of day)', 'Tỷ giá kịch bản (tương lai, chưa quan sát vào ngày tính)'],
    // decisions
    'dec.title': ['Options & approval', 'So sánh phương án'],
    'dec.sub': ['The accountant prepares and submits; the CFO approves or returns with a reason; the bank acts only on an approved request. FXShield does not pick a path.', 'Kế toán chuẩn bị và trình; CFO duyệt hoặc trả lại kèm lý do; ngân hàng chỉ thực hiện yêu cầu đã duyệt. FXShield không chọn phương án.'],
    'dec.none': ['No open maturity mismatch: there are no options to compare.', 'Không có chênh lệch kỳ hạn: không có phương án cần so sánh.'],
    'dec.case': ['{inv} · {fwd} · USD {usd} short on {d} · late receipt {r}', '{inv} · {fwd} · thiếu {usdv} vào {dn} · khoản thu trễ {r}'],
    'dec.A': ['Plan a spot purchase on {d}', 'Mua giao ngay USD vào {d}'], 'dec.B': ['Ask the bank to move USD {usd} to {d}', 'Đề nghị ngân hàng dời {usdv} sang {dn}'],
    'dec.A.ref': ['Path A · spot cover', 'Phương án A · mua giao ngay'], 'dec.B.ref': ['Path B · term-change swap', 'Phương án B · hoán đổi đổi kỳ hạn'],
    'dec.row.what': ['What happens', 'Điều gì xảy ra'],
    'dec.row.legs': ['USD legs', 'Các vế USD'], 'dec.row.funding': ['Funding on {d}', 'Vốn cần vào {d}'], 'dec.row.certainty': ['Rate certainty', 'Mức chắc chắn về tỷ giá'],
    'dec.row.again': ['If the buyer delays again', 'Nếu khách lại trả chậm'], 'dec.row.gross': ['Projected VND, whole invoice (gross of unknown costs)', 'VND dự kiến cả hóa đơn (chưa gồm chi phí chưa biết)'],
    'dec.row.vsBudget': ['Against budget', 'So với ngân sách'], 'dec.row.costs': ['Known extra costs', 'Chi phí thêm đã biết'], 'dec.row.bank': ['Bank review needed', 'Cần ngân hàng xem xét'],
    'dec.row.transfer': ['USD between banks', 'Chuyển USD giữa ngân hàng'], 'dec.row.assume': ['Assumptions', 'Giả định'],
    'dec.A.what': ['The forward is delivered in full on {d}. The company buys the missing USD at the spot rate that day.', 'Hợp đồng kỳ hạn được giao đủ vào {d}. Công ty mua số USD còn thiếu theo tỷ giá giao ngay ngày đó.'],
    'dec.B.what': ['The bank buys back USD {usd} on {d} (near leg) and the company sells it again on {r} (far leg), when the late payment arrives.', 'Ngân hàng mua lại {usdv} vào {dn} (vế gần) và công ty bán lại vào {r} (vế xa), khi khoản thanh toán trễ về.'],
    'dec.A.funding': ['VND {v} to buy USD {usd} (illustrative gross outlay)', '{v} để mua {usdv} (chi phí tham khảo)'], 'dec.B.funding': ['VND {v} for the near leg, returned as {f} on {r}', '{v} cho vế gần, nhận lại {f} vào {r}'],
    'dec.A.certainty': ['Spot rate unknown until {d}', 'Chưa biết tỷ giá giao ngay đến {d}'], 'dec.B.certainty': ['Both swap legs fixed when the bank confirms', 'Cả hai vế cố định khi ngân hàng xác nhận'],
    'dec.A.again': ['Day-75 USD still unsold; the company carries the rate risk', 'USD ngày 75 vẫn chưa bán; công ty chịu rủi ro tỷ giá'],
    'dec.B.again': ['The far leg still needs USD on {r}: a new gap would appear then', 'Vế xa vẫn cần USD vào {r}: sẽ phát sinh thiếu hụt mới'],
    'dec.A.bank': ['No change to the forward; a normal spot deal', 'Không đổi hợp đồng kỳ hạn; giao dịch giao ngay thông thường'], 'dec.B.bank': ['Bank must accept the term change and sign a confirmation', 'Ngân hàng phải chấp nhận đổi kỳ hạn và ký xác nhận'],
    'dec.costs.unknown': ['None recorded; account charges equal on both paths', 'Chưa ghi nhận; phí tài khoản như nhau ở hai phương án'],
    'dec.transfer.none': ['None', 'Không'], 'dec.transfer.need': ['USD {usd} from {from} to {to} on {d} (same-day transfer assumed)', '{usdv} từ {from} sang {to} vào {dn} (giả định chuyển trong ngày)'],
    'dec.assume': ['Rates from the synthetic reference path; no hindsight: Day-60/75 rates are scenario assumptions, not known on Day 45.', 'Tỷ giá theo lộ trình tham chiếu mô phỏng; không dùng thông tin tương lai: tỷ giá ngày 60/75 là giả định kịch bản, chưa biết vào ngày 45.'],
    'dec.unavailable': ['Unavailable: {m}', 'Không khả dụng: {m}'],
    'dec.sens.title': ['If the Day {d} conversion rate differs', 'Nếu tỷ giá chuyển đổi ngày {d} khác đi'],
    'dec.sens.note': ['Only the Day {d} rate at which the customer\'s USD is converted varies. Held: Day {s} spot 25,300; swap legs 25,300 / 25,340; forward 25,700; equal account charges. Scenario values, not forecasts.', 'Chỉ thay đổi tỷ giá chuyển đổi USD của khách vào ngày {d}. Giữ nguyên: giao ngay ngày {s} 25.300; hai vế hoán đổi 25.300 / 25.340; kỳ hạn 25.700; phí tài khoản như nhau. Là giá trị kịch bản, không phải dự báo.'],
    'dec.sens.cross': ['Both paths give {v} at {r}. Below it Path B gives more VND; above it Path A does.', 'Hai phương án bằng nhau {v} tại {r}. Dưới mức này phương án B cho nhiều VND hơn; trên mức này là phương án A.'],
    'dec.sens.nocross': ['The two lines do not cross in this range.', 'Hai đường không cắt nhau trong khoảng này.'],
    'dec.stress': ['Joint 1-month moves on every unfixed rate (separate test)', 'Biến động 1 tháng đồng thời trên mọi tỷ giá chưa cố định (phép thử riêng)'],
    'dec.evidence': ['Evidence checklist (illustrative)', 'Danh mục bằng chứng (minh họa)'],
    'ev.originalConfirmation': ['Original forward confirmation (FWD-001)', 'Xác nhận hợp đồng kỳ hạn gốc (FWD-001)'], 'ev.invoice': ['Invoice INV-001', 'Hóa đơn INV-001'],
    'ev.customerNotice': ['Customer delay notice', 'Thông báo trả chậm của khách hàng'], 'ev.revisedSchedule': ['Revised payment schedule (ERP)', 'Lịch thanh toán mới (ERP)'],
    'ev.writtenRequest': ['Written request to the bank (Path B only)', 'Văn bản đề nghị ngân hàng (chỉ phương án B)'],
    'wf.prepare': ['Prepare {p}', 'Chuẩn bị {p}'], 'wf.submit': ['Submit to CFO', 'Trình CFO'], 'wf.approve': ['Approve {p}', 'Phê duyệt {p}'], 'wf.return': ['Return with reason', 'Trả lại kèm lý do'],
    'wf.reason': ['Reason for returning', 'Lý do trả lại'], 'wf.note': ['Investigation note', 'Ghi chú điều tra'], 'wf.addNote': ['Add note', 'Thêm ghi chú'],
    'wf.bank': ['Send the approved request to the SIM-BANK platform', 'Gửi yêu cầu đã duyệt sang nền tảng SIM-BANK'],
    'wf.spot.note': ['Path A has no FXShield bank step: the treasury makes a normal spot purchase on {d}; the case closes when the bank posts it.', 'Phương án A không có bước gửi ngân hàng từ FXShield: phòng ngân quỹ mua giao ngay vào {d}; hồ sơ đóng khi ngân hàng hạch toán.'],
    'wf.waitcfo': ['Waiting for the CFO. Switch the simulated role to CFO to decide.', 'Đang chờ CFO. Đổi vai trò mô phỏng sang CFO để quyết định.'],
    'wf.waitacc': ['Waiting for the treasury accountant to prepare and submit a plan.', 'Đang chờ kế toán ngân quỹ chuẩn bị và trình phương án.'],
    'wf.changed': ['The data changed after submission or approval (amount, dates or contract). The approval no longer applies: review and resubmit.', 'Dữ liệu đã thay đổi sau khi trình hoặc duyệt (số tiền, ngày hoặc hợp đồng). Phê duyệt không còn hiệu lực: cần xem lại và trình lại.'],
    'wf.st.NOT_STARTED': ['Not started', 'Chưa bắt đầu'], 'wf.st.DRAFT': ['Draft', 'Bản nháp'], 'wf.st.SUBMITTED': ['Submitted – waiting for CFO', 'Đã trình – chờ CFO'],
    'wf.st.APPROVED': ['Approved', 'Đã phê duyệt'], 'wf.st.RETURNED': ['Returned', 'Bị trả lại'], 'wf.st.NEEDS_REVIEW': ['Needs review (terms changed)', 'Cần xem lại (điều khoản thay đổi)'],
    'track.approval': ['Plan approval', 'Phê duyệt phương án'], 'track.execution': ['Bank execution', 'Ngân hàng thực hiện'], 'track.settlement': ['Settlement', 'Thanh toán'], 'track.recon': ['Reconciliation', 'Đối chiếu'],
    'tr.PENDING': ['Pending', 'Đang chờ'], 'tr.EXECUTED': ['Executed (posted)', 'Đã thực hiện (đã hạch toán)'], 'tr.CONFIRMED': ['Bank confirmed', 'Ngân hàng đã xác nhận'],
    'tr.NO_PLAN': ['No plan yet', 'Chưa có phương án'], 'tr.NOT_DUE': ['Not due yet', 'Chưa đến hạn'], 'tr.PARTIAL': ['Partial bank data', 'Dữ liệu ngân hàng chưa đủ'], 'tr.SETTLED': ['Settled', 'Đã thanh toán'],
    'tr.OPEN_ITEMS': ['Open items', 'Còn mục cần xử lý'], 'tr.RECONCILED': ['Reconciled', 'Đã đối chiếu'],
    'ap.VERIFIED': ['approval verified', 'đã xác minh phê duyệt'], 'ap.UNVERIFIED': ['internal approval unverified', 'chưa xác minh phê duyệt nội bộ'], 'ap.CONFLICT': ['conflicts with the approved plan', 'mâu thuẫn với phương án đã duyệt'],
    'gap.contract': ['Outstanding contractual gap', 'Thiếu hụt theo hợp đồng còn mở'], 'gap.projected': ['Projected position if the plan succeeds', 'Vị thế dự kiến nếu phương án thành công'],
    'gap.confirmed': ['Confirmed flows', 'Dòng tiền đã xác nhận'], 'gap.settled': ['Settled cash (bank-recorded)', 'Tiền đã thanh toán (theo ngân hàng)'],
    // banks
    'bk.title': ['Bank connections', 'Kết nối ngân hàng'],
    'bk.sub': ['Read-only consent to account data (simulated Open API). FXShield never holds credentials, never pays and never places orders.', 'Ủy quyền chỉ đọc dữ liệu tài khoản (Open API mô phỏng). FXShield không giữ thông tin đăng nhập, không thanh toán và không đặt lệnh.'],
    'bk.connect': ['Connect', 'Kết nối'], 'bk.refresh': ['Retry / refresh', 'Thử lại / cập nhật'], 'bk.revoke': ['Revoke', 'Thu hồi'],
    'bk.scopes': ['Consent scopes', 'Phạm vi ủy quyền'], 'bk.lastSync': ['Last successful sync', 'Lần đồng bộ gần nhất'], 'bk.through': ['Coverage through', 'Dữ liệu đến'],
    'bk.expires': ['Consent expires', 'Ủy quyền hết hạn'], 'bk.missing': ['Missing sources', 'Nguồn còn thiếu'],
    'bk.st.NOT_CONNECTED': ['Not connected', 'Chưa kết nối'], 'bk.st.CONNECTED': ['Connected', 'Đã kết nối'], 'bk.st.REVOKED': ['Revoked', 'Đã thu hồi'], 'bk.st.EXPIRED': ['Expired', 'Hết hạn'],
    'cv.RECEIVED': ['Received', 'Đã nhận'], 'cv.NOT_YET_DUE': ['Not yet due', 'Chưa đến hạn'], 'cv.STALE': ['Stale – data stops before the day needed', 'Cũ – dữ liệu dừng trước ngày cần'],
    'cv.NOT_RECEIVED': ['Not received', 'Chưa nhận'], 'cv.REVOKED': ['Consent revoked', 'Đã thu hồi ủy quyền'], 'cv.EXPIRED': ['Consent expired', 'Ủy quyền hết hạn'],
    'bk.scenario': ['Feed scenario for the next connect / refresh (synthetic test)', 'Kịch bản dữ liệu cho lần kết nối / cập nhật tiếp theo (thử nghiệm mô phỏng)'],
    'consent.title': ['Consent request – {b}', 'Yêu cầu ủy quyền – {b}'],
    'consent.text': ['FXShield asks {b} for read-only access to {e}\'s data. You approve inside the bank\'s own app (simulated); FXShield only receives the consent id.', 'FXShield đề nghị {b} cho phép đọc dữ liệu của {e}. Bạn phê duyệt trong ứng dụng của ngân hàng (mô phỏng); FXShield chỉ nhận mã ủy quyền.'],
    'consent.ro': ['read-only – no payment initiation', 'chỉ đọc – không khởi tạo thanh toán'], 'consent.approve': ['Approve (simulated)', 'Phê duyệt (mô phỏng)'],
    'consent.note': ['Scopes modelled on the basic Open API catalogue of Circular 64/2024/TT-NHNN, which covers individual customers; company data would need a contract with each bank. Revoking deletes this bank\'s data from FXShield.', 'Phạm vi mô phỏng theo danh mục Open API cơ bản của Thông tư 64/2024/TT-NHNN (áp dụng cho khách hàng cá nhân); dữ liệu doanh nghiệp cần hợp đồng với từng ngân hàng. Thu hồi sẽ xóa dữ liệu của ngân hàng này khỏi FXShield.'],
    'scope.ACCOUNT_LIST': ['Account list', 'Danh sách tài khoản'], 'scope.ACCOUNT_DETAILS': ['Account details and balances', 'Chi tiết và số dư tài khoản'],
    'scope.TRANSACTION_HISTORY': ['Transaction history', 'Lịch sử giao dịch'], 'scope.FX_RATE_QUERY': ['FX rate query', 'Tra cứu tỷ giá'],
    'bal.title': ['USD and VND balances', 'Số dư USD và VND'], 'rcv.title': ['Customer receipts against the schedule', 'Tiền khách hàng so với lịch'],
    'rcv.MATCHED': ['Received', 'Đã nhận'], 'rcv.MISSING': ['Not received (overdue)', 'Chưa nhận (quá hạn)'], 'rcv.NOT_DUE': ['Not due', 'Chưa đến hạn'], 'rcv.NOT_OBSERVED': ['No data from this bank', 'Chưa có dữ liệu từ ngân hàng này'],
    // rates
    'cmp.title': ['Compare rates', 'So sánh tỷ giá'],
    'cmp.sub': ['Simulated quotes only. Never a live executable quote, never a recommendation; FXShield does not route orders.', 'Chỉ là báo giá mô phỏng. Không phải giá giao dịch trực tiếp, không phải khuyến nghị; FXShield không chuyển lệnh.'],
    'cmp.purpose': ['What does the company want to do?', 'Công ty muốn làm gì?'],
    'cmp.sell': ['Company sells USD (bank buying rate)', 'Công ty bán USD (tỷ giá mua vào của ngân hàng)'], 'cmp.buy': ['Company buys USD (bank selling rate)', 'Công ty mua USD (tỷ giá bán ra của ngân hàng)'],
    'cmp.amount': ['Amount (USD)', 'Số tiền (USD)'], 'cmp.refresh': ['Load the next simulated snapshot', 'Tải bản giá mô phỏng tiếp theo'],
    'cmp.proceeds': ['VND received', 'VND nhận được'], 'cmp.cost': ['VND paid', 'VND phải trả'],
    'cmp.diff': ['Difference between the quotes on {usd}: {v} (gross – fees unknown).', 'Chênh lệch giữa các báo giá cho {usd}: {v} (chưa trừ phí – phí chưa biết).'],
    'cmp.nocmp': ['Fewer than two comparable quotes: nothing to compare.', 'Có ít hơn hai báo giá tương đương: không có gì để so sánh.'],
    'cmp.excluded': ['Not compared (different terms)', 'Không so sánh (điều kiện khác)'],
    'cmp.changed': ['What changed since {t}', 'Thay đổi so với {t}'],
    'cmp.manual': ['Manual entry or local CSV (validated)', 'Nhập tay hoặc tệp CSV (có kiểm tra)'],
    'cmp.loadcsv': ['Load sample quote CSV', 'Tải tệp CSV mẫu'], 'cmp.add': ['Add quote', 'Thêm báo giá'],
    'cmp.future': ['A future authorised provider would plug into the same local interface (same quote fields, same validation). This offline build makes no network calls.', 'Một nhà cung cấp được cấp phép trong tương lai sẽ dùng cùng giao diện (cùng trường dữ liệu, cùng kiểm tra). Bản ngoại tuyến này không gọi mạng.'],
    'cmp.spotnote': ['Today\'s spot is not a future guaranteed price. Day-45 quotes are kept separate from the Day 60/75 scenario rates and never overwrite contracted values.', 'Tỷ giá giao ngay hôm nay không phải giá đảm bảo cho tương lai. Báo giá ngày 45 tách biệt với tỷ giá kịch bản ngày 60/75 và không ghi đè giá trị đã ký.'],
    'pt.LISTED': ['Listed transfer rate', 'Tỷ giá niêm yết chuyển khoản'], 'pt.INDICATIVE': ['Indicative quote', 'Báo giá tham khảo'], 'pt.FIRM_SIMULATED': ['Firm quote (simulated)', 'Báo giá chắc chắn (mô phỏng)'],
    'why.DIFFERENT_CURRENCY': ['different currency', 'khác loại tiền'], 'why.DIFFERENT_PRODUCT': ['different product', 'khác sản phẩm'], 'why.CASH_NOT_TRANSFER': ['cash, not transfer', 'tiền mặt, không phải chuyển khoản'],
    'why.DIFFERENT_DELIVERY': ['different delivery', 'khác hình thức giao'], 'why.DIFFERENT_VALUE_DATE': ['different value date', 'khác ngày giá trị'], 'why.DIFFERENT_PRICE_TYPE': ['different price type', 'khác loại giá'],
    'why.AMOUNT_OUT_OF_RANGE': ['amount outside range', 'số tiền ngoài khoảng'], 'why.EXPIRED': ['expired', 'đã hết hiệu lực'], 'why.OUTSIDE_TIME_WINDOW': ['outside the 15-minute window', 'ngoài khung 15 phút'],
    // portal card
    'pt.card': ['Bank platform (simulated, separate window)', 'Nền tảng ngân hàng (mô phỏng, cửa sổ riêng)'],
    'pt.card.text': ['Deals happen on the bank\'s own platform (bank-portal.html). The confirmation comes back to FXShield and is validated; if the window cannot reply, download the confirmation there and import it on the Import screen.', 'Giao dịch diễn ra trên nền tảng của ngân hàng (bank-portal.html). Xác nhận gửi về FXShield và được kiểm tra; nếu cửa sổ không gửi lại được, hãy tải xác nhận và nhập ở màn hình Nhập dữ liệu.'],
    'pt.blocked': ['Pop-up blocked. Allow pop-ups and click again, or open the platform with this link. A window opened from the link cannot reply automatically: download the confirmation there (.json) and import it on the Import screen → Forward confirmations.', 'Cửa sổ bật lên bị chặn. Cho phép cửa sổ bật lên và bấm lại, hoặc mở nền tảng bằng liên kết này. Cửa sổ mở từ liên kết không tự gửi lại được: hãy tải xác nhận (.json) và nhập ở màn hình Nhập dữ liệu → Xác nhận kỳ hạn.'],
    'pt.opened': ['SIM-BANK platform opened in a separate window. When the deal is confirmed there, the confirmation comes back here and is validated. If nothing arrives, download it there and import the file.', 'Đã mở nền tảng SIM-BANK ở cửa sổ riêng. Khi xác nhận giao dịch, xác nhận sẽ gửi về đây và được kiểm tra. Nếu không nhận được, hãy tải tệp và nhập.'],
    'pt.link': ['Open SIM-BANK platform', 'Mở nền tảng SIM-BANK'], 'pt.dismiss': ['Dismiss', 'Ẩn'],
    'pt.recorded': ['Recorded bank confirmations', 'Xác nhận ngân hàng đã ghi nhận'],
    'pt.review': ['Record CFO review after execution', 'Ghi nhận CFO xem xét sau khi thực hiện'],
    // settlement
    'st.title': ['Settlement', 'Đối chiếu thanh toán'],
    'st.nopath': ['No approved or executed plan yet: settlement shows nothing final. The mismatch of {usd} on {d} is open.', 'Chưa có phương án được duyệt hoặc đã thực hiện: chưa có kết quả cuối cùng. Chênh lệch {usd} vào {d} vẫn mở.'],
    'st.projected': ['Projected (no bank data due yet): {v}, {var} against budget.', 'Dự kiến (chưa đến hạn dữ liệu ngân hàng): {v}, chênh lệch {var} so với ngân sách.'],
    'st.partial': ['{r} of {n} expected banks received. Observed so far {obs}; {out} net still expected. Final variance and unexplained difference are withheld until every expected bank reports.', 'Đã nhận {r}/{n} ngân hàng dự kiến. Đã ghi nhận {obs}; còn chờ {out} (ròng). Chưa tính chênh lệch cuối cùng và phần chưa giải thích cho đến khi đủ dữ liệu.'],
    'st.missing': ['Every expected bank has reported, but entries are missing: {refs}. Observed {obs}; {out} net not posted. Final variance withheld.', 'Mọi ngân hàng đã gửi dữ liệu nhưng còn thiếu bút toán: {refs}. Đã ghi nhận {obs}; còn {out} (ròng) chưa hạch toán. Chưa tính chênh lệch cuối cùng.'],
    'st.actual.ok': ['Reconciled: the banks recorded {v}, {var} against budget; every entry matches its contract.', 'Đã đối chiếu: ngân hàng ghi nhận {v}, chênh lệch {var} so với ngân sách; mọi bút toán khớp hợp đồng.'],
    'st.actual.items': ['The banks recorded {v} ({var} against budget). {n} item(s) need review: see unmatched items first.', 'Ngân hàng ghi nhận {v} (chênh lệch {var} so với ngân sách). Có {n} mục cần xem xét: xem các mục chưa khớp trước.'],
    'st.coverage': ['Data coverage by bank', 'Mức độ đầy đủ dữ liệu theo ngân hàng'],
    'st.need': ['needed through {d}', 'cần đến {d}'], 'st.have': ['data through {d}', 'có dữ liệu đến {d}'],
    'st.connect': ['Connect {b}', 'Kết nối {b}'],
    'st.bridge': ['From budget to bank-recorded VND', 'Từ ngân sách đến số VND ngân hàng ghi nhận'],
    'st.bridge.partial': ['Bridge to the explained (expected) total only: no bank total while data is incomplete.', 'Chỉ cầu nối đến tổng giải thích được (dự kiến): chưa có tổng ngân hàng khi dữ liệu chưa đủ.'],
    'st.unmatched': ['Items to review first', 'Các mục cần xem trước'], 'st.allEntries': ['All expected entries', 'Toàn bộ bút toán dự kiến'],
    'st.col.ref': ['Leg / charge', 'Vế / phí'], 'st.col.expected': ['Expected VND', 'VND dự kiến'], 'st.col.posted': ['Posted VND', 'VND đã hạch toán'], 'st.col.diff': ['Difference', 'Chênh lệch'],
    'st.fee': ['The VND 1.0m charge is flagged for review, not ruled on: Circular 02/2021/TT-NHNN (Art. 8) bars transaction fees on FX trades, but the bank may describe it as a payment-service fee. Ask the bank and record the answer.', 'Khoản phí 1,0 triệu VND được đánh dấu để xem xét, không kết luận: Thông tư 02/2021/TT-NHNN (Điều 8) không cho thu phí giao dịch ngoại tệ, nhưng ngân hàng có thể coi đây là phí dịch vụ thanh toán. Hãy hỏi ngân hàng và ghi lại câu trả lời.'],
    'pc.MATCHED': ['Matches', 'Khớp'], 'pc.DIFFERENCE': ['Amount differs', 'Số tiền khác'], 'pc.DUPLICATE': ['Posted twice', 'Ghi hai lần'], 'pc.MISSING': ['Missing (data covers the day)', 'Thiếu (đã có dữ liệu ngày đó)'],
    'pc.AWAITING_DATA': ['Awaiting bank data', 'Chờ dữ liệu ngân hàng'], 'pc.NOT_DUE': ['Not due', 'Chưa đến hạn'],
    'br.budget': ['Budget', 'Ngân sách'], 'br.market': ['Market move', 'Biến động thị trường'], 'br.forward': ['Forward', 'Kỳ hạn'], 'br.swap': ['Swap', 'Hoán đổi'],
    'br.spread': ['Bank spread', 'Chênh lệch giá ngân hàng'], 'br.fees': ['Fees', 'Phí'], 'br.explained': ['Explained', 'Đã giải thích'], 'br.residual': ['Unexplained difference', 'Chênh lệch chưa giải thích'], 'br.bankRecorded': ['Bank-recorded', 'Ngân hàng ghi nhận'],
    // cases
    'cs.title': ['Cases', 'Hồ sơ xử lý'], 'cs.search': ['Search references, amounts or days', 'Tìm theo mã, số tiền hoặc ngày'],
    'cs.sub': ['One case per cause. Linked findings stay together; independent causes stay separate.', 'Mỗi nguyên nhân một hồ sơ. Các phát hiện liên quan được gom lại; nguyên nhân độc lập để riêng.'],
    'cs.timeline': ['Status timeline', 'Diễn biến trạng thái'], 'cs.close': ['Close case', 'Đóng hồ sơ'], 'cs.closeNote': ['Closure note', 'Ghi chú đóng hồ sơ'],
    'cs.closed': ['Closed {d} by {a}: {n}', 'Đã đóng {d} bởi {a}: {n}'], 'cs.cannotClose': ['Cannot close yet: every track must be complete.', 'Chưa thể đóng: mọi bước phải hoàn tất.'],
    'cs.open': ['Open', 'Đang mở'], 'cs.resolved': ['Resolved / historical', 'Đã xử lý / lịch sử'], 'cs.empty': ['No cases.', 'Không có hồ sơ.'],
    'cs.send': ['Send to CFO', 'Gửi CFO'], 'cs.sent': ['Sent to CFO', 'Đã gửi CFO'], 'cs.ack': ['Acknowledge', 'Xác nhận đã xem'], 'cs.acked': ['CFO acknowledged', 'CFO đã xem'],
    // audit
    'au.title': ['Audit log', 'Nhật ký kiểm soát'],
    'au.sub': ['Append-only, SHA-256 hash-chained in this browser. Each entry stores the previous entry\'s hash.', 'Chỉ ghi thêm, chuỗi băm SHA-256 trong trình duyệt này. Mỗi mục lưu mã băm của mục trước.'],
    'au.verify': ['Verify chain', 'Kiểm tra chuỗi'], 'au.tamper': ['Tamper demo (not saved)', 'Thử sửa nhật ký (không lưu)'],
    'au.ok': ['{l}: chain intact – {n} entries verified (SHA-256).', '{l}: chuỗi nguyên vẹn – đã kiểm tra {n} mục (SHA-256).'],
    'au.bad': ['{l}: chain broken at entry #{i} ({r}).', '{l}: chuỗi bị phá vỡ ở mục #{i} ({r}).'],
    'au.limit': ['Local integrity only: anyone with this browser can delete the newest entries or the whole store without detection, and the role switch is not authentication. A production log needs a server, sign-on and an external anchor.', 'Chỉ toàn vẹn cục bộ: người dùng trình duyệt này có thể xóa các mục mới nhất hoặc toàn bộ dữ liệu mà không bị phát hiện, và việc đổi vai trò không phải xác thực. Bản thực tế cần máy chủ, đăng nhập và điểm neo bên ngoài.'],
    'au.saved': ['Saved log', 'Nhật ký đã lưu'],
    // import
    'im.title': ['Import', 'Nhập dữ liệu'],
    'im.sub': ['Every file passes the same checks (schema, types, currency, entity, duplicates, totals). Nothing is imported until a person approves it.', 'Mọi tệp qua cùng bước kiểm tra (cấu trúc, kiểu, loại tiền, pháp nhân, trùng lặp, tổng). Không nhập gì cho đến khi có người phê duyệt.'],
    'im.erp': ['ERP payment schedule', 'Lịch thanh toán từ ERP'], 'im.fwd': ['Forward confirmations', 'Xác nhận hợp đồng kỳ hạn'], 'im.camt': ['Bank statement', 'Sao kê ngân hàng'],
    'im.erp.d': ['Invoices and due dates. Headers may be Vietnamese or in any order: FXShield suggests the mapping, you approve it.', 'Hóa đơn và ngày đến hạn. Tiêu đề có thể bằng tiếng Việt, thứ tự bất kỳ: FXShield gợi ý ánh xạ, bạn phê duyệt.'],
    'im.fwd.d': ['Validation-only sample (adds nothing). Also accepts a confirmation downloaded from the SIM-BANK platform (.json), recorded as bank evidence.', 'Tệp mẫu chỉ để kiểm tra (không thêm gì). Cũng nhận xác nhận tải từ nền tảng SIM-BANK (.json), ghi nhận là bằng chứng ngân hàng.'],
    'im.camt.d': ['ISO 20022 camt.053 end-of-day statement; becomes bank postings for matching. The sample follows the approved or executed path.', 'Sao kê cuối ngày ISO 20022 camt.053; dùng để đối chiếu. Tệp mẫu theo phương án đã duyệt hoặc đã thực hiện.'],
    'im.sample': ['Load sample', 'Tải tệp mẫu'], 'im.choose': ['Choose file…', 'Chọn tệp…'],
    'im.accepted': ['accepted', 'hợp lệ'], 'im.rejected': ['rejected', 'bị từ chối'], 'im.already': ['already recorded', 'đã có'], 'im.totals': ['Valid totals', 'Tổng hợp lệ'],
    'im.preview': ['Before / after preview', 'Xem trước / sau'], 'im.before': ['Before', 'Trước'], 'im.after': ['After', 'Sau'],
    'im.do': ['Import {n} accepted row(s)', 'Nhập {n} dòng hợp lệ'], 'im.approveMap': ['Approve mapping', 'Phê duyệt ánh xạ'],
    'im.uncertain': ['Uncertain mappings first', 'Ánh xạ chưa chắc chắn xếp trước'], 'im.expandAll': ['Show all columns', 'Xem mọi cột'],
    'im.numfmt': ['Number format in this file', 'Định dạng số trong tệp'], 'im.numfmt.auto': ['Not confirmed', 'Chưa xác nhận'],
    'im.numfmt.th': ['1.234 = one thousand two hundred thirty-four (dot = thousands)', '1.234 = một nghìn hai trăm ba mươi tư (dấu chấm = hàng nghìn)'],
    'im.numfmt.dec': ['1.234 = one point two three four (dot = decimal)', '1.234 = một phẩy hai ba bốn (dấu chấm = thập phân)'],
    'im.rejectedNote': ['Rejected rows are not imported. Fix them in the source system and import again.', 'Dòng bị từ chối không được nhập. Sửa trong hệ thống gốc rồi nhập lại.'],
    'im.validationOnly': ['Validation-only sample: it records nothing new. New hedges enter only as confirmations from the bank platform.', 'Tệp mẫu chỉ để kiểm tra: không ghi thêm gì. Hợp đồng mới chỉ vào hệ thống qua xác nhận từ nền tảng ngân hàng.'],
    'im.needPath': ['No approved or executed path yet: a Day 60–75 statement cannot be matched. Approve a plan first.', 'Chưa có phương án được duyệt hoặc đã thực hiện: chưa thể đối chiếu sao kê ngày 60–75. Hãy duyệt phương án trước.'],
    'im.done': ['Imported. All screens recalculated.', 'Đã nhập. Mọi màn hình đã tính lại.'],
    'im.mapping': ['Column mapping (suggested, approved by you)', 'Ánh xạ cột (gợi ý, do bạn phê duyệt)'],
    // chat
    'chat.open': ['Ask FXShield', 'Hỏi FXShield'], 'chat.note': ['Offline assistant: explains this company\'s FXShield numbers with sources. No advice, no decisions.', 'Trợ lý ngoại tuyến: giải thích số liệu FXShield của công ty kèm nguồn. Không tư vấn, không quyết định.'],
    'chat.placeholder': ['Type a question (English or Vietnamese)', 'Nhập câu hỏi (tiếng Anh hoặc tiếng Việt)'], 'chat.send': ['Send', 'Gửi'],
    'chat.more': ['More detail', 'Thêm chi tiết'], 'chat.less': ['Less detail', 'Bớt chi tiết'], 'chat.how': ['How I understood this', 'Tôi đã hiểu câu hỏi thế nào'],
    'chat.goto': ['Go to {s}', 'Đến {s}'], 'chat.empty': ['Ask about this screen, or pick a question.', 'Hỏi về màn hình này hoặc chọn một câu hỏi.'],
    // import error codes: meaning + fix (the canonical code is shown next to it)
    'ierr.MISSING_FIELD': ['A required value is empty. Fill it in the source file.', 'Thiếu giá trị bắt buộc. Bổ sung trong tệp gốc.'],
    'ierr.TYPE_ERROR': ['The value has the wrong type (date, amount or code). Correct it in the source.', 'Giá trị sai kiểu (ngày, số tiền hoặc mã). Sửa trong tệp gốc.'],
    'ierr.CURRENCY_NOT_SUPPORTED': ['Currency code not supported (for example "UDS" instead of "USD"). Fix the code.', 'Mã tiền tệ không hỗ trợ (ví dụ "UDS" thay vì "USD"). Sửa lại mã.'],
    'ierr.ENTITY_MISMATCH': ['The record belongs to another company. Import it under that company.', 'Bản ghi thuộc pháp nhân khác. Nhập vào đúng pháp nhân.'],
    'ierr.UNKNOWN_BANK': ['Bank not connected to this company.', 'Ngân hàng chưa kết nối với công ty.'],
    'ierr.DUPLICATE_IN_FILE': ['The same record appears twice in the file. Remove one.', 'Bản ghi xuất hiện hai lần trong tệp. Xóa một dòng.'],
    'ierr.DUPLICATE_ID': ['Already recorded with different terms. Check which version is right.', 'Đã ghi nhận với điều khoản khác. Kiểm tra bản đúng.'],
    'ierr.ALREADY_RECORDED': ['Already recorded with the same terms; skipped.', 'Đã ghi nhận với cùng điều khoản; bỏ qua.'],
    'ierr.TOTAL_MISMATCH': ['Lines do not add up to the stated total. Check the amounts.', 'Các dòng không khớp tổng. Kiểm tra số tiền.'],
    'ierr.INCONSISTENT_INVOICE': ['Lines of one invoice disagree (total, rate or direction).', 'Các dòng của một hóa đơn không thống nhất (tổng, tỷ giá hoặc chiều).'],
    'ierr.PAST_DUE_DATE': ['Due date is before the as-of day.', 'Ngày đến hạn trước ngày tính.'],
    'ierr.TENOR_TOO_SHORT': ['Tenor below 3 days.', 'Kỳ hạn dưới 3 ngày.'], 'ierr.TENOR_TOO_LONG': ['Tenor above 365 days.', 'Kỳ hạn trên 365 ngày.'],
    'ierr.MISSING_SIGNATORY': ['No authorised bank signatory. Ask the bank for a signed confirmation.', 'Thiếu người ký có thẩm quyền của ngân hàng. Đề nghị ngân hàng gửi xác nhận có chữ ký.'],
    'ierr.AMBIGUOUS_NUMBER_FORMAT': ['"100.000" could mean 100 or 100,000. Confirm the number format above.', '"100.000" có thể là 100 hoặc 100.000. Xác nhận định dạng số ở trên.'],
    'ierr.NUMBER_FORMAT_CONFIRMED': ['Read with the confirmed number format.', 'Đọc theo định dạng số đã xác nhận.'],
    'ierr.CURRENCY_MISMATCH': ['Entry currency differs from the account currency.', 'Loại tiền bút toán khác loại tiền tài khoản.'],
    'ierr.ALLOCATION_CAPPED': ['Larger than the unhedged amount: the excess is unallocated.', 'Lớn hơn phần chưa phòng ngừa: phần vượt không được phân bổ.']
  };

  // Plain-language finding titles (canonical code kept in details).
  var EXC = {
    MATURITY_MISMATCH: ['Payment arrives after delivery is due', 'Tiền về sau hạn giao USD'],
    LIQUIDITY_SHORTFALL: ['USD short on the delivery day', 'Thiếu USD vào ngày giao'],
    OVER_HEDGE: ['Forwards exceed the USD expected', 'Hợp đồng kỳ hạn vượt số USD dự kiến thu'],
    POSTING_DIFFERENCE: ['Bank posted a different amount', 'Ngân hàng hạch toán số tiền khác'],
    FEE_REVIEW: ['Charge labelled as an FX fee – review', 'Khoản phí ghi là phí ngoại tệ – cần xem lại'],
    STALE_RATE: ['Rate is out of date', 'Tỷ giá đã cũ'],
    EXPECTED_RECEIPT_MISSING: ['Customer payment not received', 'Chưa nhận được tiền khách hàng'],
    SWAP_POSTED_WITHOUT_CONFIRMATION: ['Swap posted without a confirmation', 'Hạch toán hoán đổi nhưng chưa có xác nhận'],
    DUPLICATE_POSTING: ['Entry posted twice', 'Bút toán bị ghi hai lần'],
    POSTING_MISSING: ['Expected bank entry missing', 'Thiếu bút toán ngân hàng dự kiến'],
    APPROVAL_UNVERIFIED: ['Bank confirmation received · internal approval unverified', 'Đã có xác nhận ngân hàng · chưa xác minh phê duyệt nội bộ'],
    INTERBANK_TRANSFER_REQUIRED: ['USD must move between banks', 'Cần chuyển USD giữa hai ngân hàng']
  };
  var STATUS = {
    OPEN: ['Open', 'Đang mở'], RESOLVED: ['Resolved', 'Đã xử lý'], PLAN_APPROVED: ['Plan approved – not executed', 'Đã duyệt – chưa thực hiện'],
    AWAITING_BANK_CONFIRMATION: ['Waiting for bank confirmation', 'Chờ ngân hàng xác nhận']
  };
  var SEV = { HIGH: ['High', 'Cao'], MEDIUM: ['Medium', 'Trung bình'], LOW: ['Low', 'Thấp'] };
  var OWNER = { 'Treasury accountant': ['Treasury accountant', 'Kế toán ngân quỹ'], CFO: ['CFO', 'CFO'] };

  function pick(entry, lang) { return entry ? (lang === 'vi' ? entry[1] : entry[0]) : null; }
  function t(lang, key, params) {
    var s = pick(C[key], lang);
    if (s == null) s = key;
    if (params) s = s.replace(/\{(\w+)\}/g, function (m, k) { return params[k] == null ? m : params[k]; });
    return s;
  }
  // Short sentence for a finding in the chosen language, from its structured fields (never from English prose).
  function findingText(e, lang) {
    var F = fmt(lang), vi = lang === 'vi';
    switch (e.type) {
      case 'MATURITY_MISMATCH':
        return vi ? (e.sourceIds[1] || 'Hợp đồng') + ' phải giao thêm ' + F.usd(e.usd) + ' vào ' + F.day(e.day) + ' so với số ' + e.obligationId + ' dự kiến thu đến ngày đó; phần còn lại về ' + F.day(e.newReceiptDay) + '.'
          : (e.forwardId || e.sourceIds[1]) + ' delivers ' + F.usd(e.usd) + ' more on ' + F.day(e.day) + ' than ' + e.obligationId + ' brings in by then; the rest arrives on ' + F.day(e.newReceiptDay) + '.';
      case 'LIQUIDITY_SHORTFALL':
        return vi ? 'Số dư USD (mọi ngân hàng) xuống −' + F.num(e.usd) + ' vào ' + F.day(e.day) + '. Đây là nhu cầu vốn, không phải khoản lỗ.'
          : 'USD balance across banks falls to −' + F.num(e.usd) + ' on ' + F.day(e.day) + '. This is a funding need, not a loss.';
      case 'POSTING_DIFFERENCE':
        return vi ? e.bank + ' hạch toán ' + e.sourceIds[0] + ' là ' + F.vndM(e.postedVnd) + '; tỷ giá × số tiền = ' + F.vndM(e.expectedVnd) + ' (chênh ' + F.signedM(e.vnd) + ' triệu).'
          : e.bank + ' posted ' + e.sourceIds[0] + ' at ' + F.vndM(e.postedVnd) + '; rate × amount = ' + F.vndM(e.expectedVnd) + ' (difference ' + F.signedM(e.vnd) + 'm).';
      case 'FEE_REVIEW':
        return vi ? e.bank + ' thu ' + F.vndM(e.vnd) + ' ghi là phí chuyển đổi ngoại tệ. Thông tư 02/2021 Điều 8: không thu phí giao dịch ngoại tệ. Cần xem xét; FXShield không kết luận.'
          : e.bank + ' charged ' + F.vndM(e.vnd) + ' labelled as an FX conversion fee. Circular 02/2021 Art. 8: no transaction fee on FX trades. Flagged for review; FXShield does not rule.';
      case 'APPROVAL_UNVERIFIED':
        return vi ? 'Xác nhận ' + e.sourceIds[0] + ' của ' + e.bank + ' (' + F.usd(e.usd) + ') đã nhận, nhưng ' + (e.approval === 'CONFLICT' ? 'mâu thuẫn với phương án đã duyệt' : 'không khớp phê duyệt nào của CFO') + '. Hợp đồng vẫn được ghi nhận; hồ sơ không tự đóng.'
          : 'Confirmation ' + e.sourceIds[0] + ' from ' + e.bank + ' (' + F.usd(e.usd) + ') was received but ' + (e.approval === 'CONFLICT' ? 'conflicts with the approved plan' : 'matches no CFO approval') + '. The contract is recorded; the case does not close by itself.';
      case 'INTERBANK_TRANSFER_REQUIRED':
        return vi ? e.bank + ' cần ' + F.usd(e.usd) + ' vào ' + F.day(e.day) + ' nhưng tiền về ' + e.fromBanks.join(', ') + '. FXShield không giả định có lệnh chuyển; chưa có bằng chứng chuyển.'
          : e.bank + ' needs ' + F.usd(e.usd) + ' on ' + F.day(e.day) + ' but the USD arrives at ' + e.fromBanks.join(', ') + '. FXShield does not assume a transfer; none is recorded yet.';
      case 'DUPLICATE_POSTING':
        return vi ? e.bank + ' có nhiều bút toán cho ' + e.sourceIds[0] + '; chỉ được tính một lần.' : e.message;
      case 'POSTING_MISSING':
        return vi ? 'Dữ liệu ' + e.bank + ' đã bao gồm ' + F.day(e.day) + ' nhưng chưa có bút toán ' + e.sourceIds[0] + ' (dự kiến ' + F.vndM(e.expectedVnd) + ').' : e.message;
      case 'EXPECTED_RECEIPT_MISSING':
        return vi ? F.usd(e.usd) + ' dự kiến về ' + (e.bank || '') + ' vào ' + F.day(e.day) + ' chưa đến; dữ liệu ngân hàng đến ' + F.day(e.observedThroughDay) + '.' : e.message;
      default: return e.message;
    }
  }

  var FXI18n = { LANGS: ['en', 'vi'], fmt: fmt, t: t, CATALOGUE: C,
    exTitle: function (type, lang) { return pick(EXC[type], lang) || type; },
    statusLabel: function (st, lang) { return pick(STATUS[st], lang) || st; },
    sevLabel: function (s, lang) { return pick(SEV[s], lang) || s; },
    ownerLabel: function (o, lang) { return pick(OWNER[o], lang) || o; },
    findingText: findingText };
  root.FXI18n = FXI18n;
  if (typeof module !== 'undefined' && module.exports) module.exports = FXI18n;
})(typeof globalThis !== 'undefined' ? globalThis : this);
