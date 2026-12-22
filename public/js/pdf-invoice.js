/* =====================================================================
   Đọc hóa đơn từ PDF có lớp chữ (bản thể hiện của hóa đơn điện tử) — không dùng AI.
   pdfTextLines(pdf)        → các dòng chữ đã dựng lại theo vị trí trên trang (giống pdftotext -layout)
   parseInvoiceLines(lines) → thông tin hóa đơn + từng dòng hàng + tổng thanh toán in trên hóa đơn
   Dùng chung cho trình duyệt (app.js) và test Node (tests/pdf-invoice.test.mjs).
   ===================================================================== */
(function (g) {
  const vn = s => +String(s).replace(/\./g, '').replace(',', '.') || 0;

  /* Gom các mẩu chữ cùng hàng (cùng tọa độ y), nối theo x; khoảng trống lớn → 3 dấu cách để tách cột */
  async function pdfTextLines(pdf) {
    const out = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const items = (await page.getTextContent()).items
        .filter(i => i.str && i.str.trim())
        .map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[3]) || 8 }))
        .sort((a, b) => b.y - a.y || a.x - b.x);
      const rows = [];
      for (const it of items) {
        const r = rows[rows.length - 1];
        if (r && Math.abs(r.y - it.y) <= Math.max(2, it.h * 0.35)) r.items.push(it); else rows.push({ y: it.y, items: [it] });
      }
      for (const r of rows) {
        r.items.sort((a, b) => a.x - b.x);
        let line = '', end = null;
        for (const it of r.items) {
          if (end !== null) { const gap = it.x - end; line += gap > it.h * 0.9 ? '   ' : gap > it.h * 0.12 ? ' ' : ''; }
          line += it.s; end = it.x + it.w;
        }
        out.push(line);
      }
      // Ghi chú dán lên PDF (FreeText/Text), ví dụ mã chi phí kế toán ghi thêm
      for (const an of await page.getAnnotations().catch(() => []))
        if (/FreeText|Text/.test(an.subtype)) out.push(...String(an.contentsObj?.str || an.contents || '').split(/[\r\n]+/).filter(Boolean));
    }
    return out;
  }

  const NUM = /^-?\d[\d.,]*$/, PCT = /^(\d+(?:[.,]\d+)?)%$/, NOTAX = /^(KCT|KKKNT|\\|-)$/i;
  const UNIT = /^(cái|chiếc|bộ|cuộn|cây|sợi|mét|m|md|m2|m²|m3|m³|kg|g|lít|l|hộp|thùng|gói|tháng|năm|lần|chuyến|tấn|tờ|ram|đôi|cặp|viên|bao|tuýp|lô|hệ|ngày|giờ|công|ca|kwh|chai|lon|can|bình|quyển|cuốn|tấm|thanh|ống|khối|xe|người|suất|phần|dịch vụ|gói dv)$/i;
  const STOP = /chuyển sang|tiếp theo|cộng tiền|tổng|thuế suất|tra cứu|khởi tạo|trang \d|bằng chữ|người mua|người bán|chiết khấu|ghi chú|^\s*\(|summary/i;

  /* Tách một dòng có STT ở đầu thành dòng hàng; null nếu không phải dòng hàng */
  function rowOf(line) {
    const m = line.match(/^\s*(\d{1,3})\s+(.*\S)\s*$/);
    if (!m) return null;
    const toks = m[2].split(/\s+/);
    let k = toks.length;
    while (k > 0 && (NUM.test(toks[k - 1]) || PCT.test(toks[k - 1]) || NOTAX.test(toks[k - 1]))) k--;
    const tail = toks.slice(k);
    if (tail.filter(t => NUM.test(t)).length < 3) return null;
    // Phần chữ đứng trước các cột số: tên hàng + ĐVT (ĐVT là cột tách bằng khoảng trống lớn, hoặc chữ cuối là đơn vị quen thuộc)
    const head = k ? m[2].replace(new RegExp('(\\s+\\S+){' + tail.length + '}\\s*$'), '') : '';
    let parts = head ? head.split(/\s{3,}/) : [], ten = '', dvt = '';
    if (parts.length >= 2 && parts[parts.length - 1].length <= 12) { dvt = parts.pop(); ten = parts.join(' '); }
    else { const w = head.split(/\s+/); if (w.length > 1 && UNIT.test(w[w.length - 1])) { dvt = w.pop(); } else if (w.length === 1 && UNIT.test(w[0])) { dvt = w.pop(); } ten = w.join(' '); }
    // Cột số: SL, Đơn giá, (…), Thành tiền, Thuế suất, Tiền thuế, (Tổng)
    const p = tail.findIndex(t => PCT.test(t) || NOTAX.test(t));
    const before = (p < 0 ? tail : tail.slice(0, p)).filter(t => NUM.test(t)).map(vn);
    const after = p < 0 ? [] : tail.slice(p + 1).filter(t => NUM.test(t)).map(vn);
    if (before.length < 3) return null;
    const pm = p >= 0 ? tail[p].match(PCT) : null;
    const ts = pm ? vn(pm[1]) : 0;
    const sl = before[0], dg = before[1], tt = before[before.length - 1];
    const thue = !pm ? 0 : after.length ? after[0] : Math.round(tt * ts / 100); // KCT/KKKNT: không có thuế
    return { stt: +m[1], ten: ten.trim(), dvt: dvt.trim(), sl, dg, tt, ts, thue, ok: Math.abs(sl * dg - tt) <= Math.max(2, tt * 0.002) };
  }
  const textOnly = l => l.trim() && !/^\s*\d{1,3}\s/.test(l) && !/:/.test(l) && !STOP.test(l) && !/\d[\d.]{4,}/.test(l);

  function parseInvoiceLines(lines) {
    const rows = new Map();
    for (let i = 0; i < lines.length; i++) {
      const r = rowOf(lines[i]); if (!r) continue;
      if (!r.ten) {
        // Tên hàng dài: phần đầu ở dòng trên, phần cuối ở dòng dưới
        const up = textOnly(lines[i - 1] || '') ? lines[i - 1].trim() : '';
        const down = textOnly(lines[i + 1] || '') ? lines[i + 1].trim() : '';
        r.ten = [up, down].filter(Boolean).join(' ');
      } else if (textOnly(lines[i + 1] || '') && !(rowOf(lines[i + 2] || '') && !rowOf(lines[i + 2]).ten) && lines[i + 1].trim().length < 60) {
        r.ten += ' ' + lines[i + 1].trim(); // phần tên tràn xuống dòng dưới
      }
      if (!rows.has(r.stt)) rows.set(r.stt, r); // hóa đơn nhiều trang lặp lại phần đầu, giữ lần đầu
    }
    const all = lines.join('\n');
    const pick = re => { const m = all.match(re); return m ? m[1].trim() : ''; };
    const afterColon = (re, nth = 0) => { const ls = lines.filter(l => re.test(l)); const l = ls[nth]; if (!l) return ''; return l.slice(l.indexOf(':') + 1).trim().split(/\s{3,}/)[0].trim(); };
    const kh = pick(/K[ýy] hi[ệe]u[^:\n]*:\s*([0-9A-Z]{6,8})/i).toUpperCase();
    const d = all.match(/Ng[àa]y\s*(\d{1,2})\s*th[áa]ng\s*(\d{1,2})\s*n[ăa]m\s*(\d{4})/i);
    const MST = /M[ãa] s[ốo] thu[ếe]/i;
    const totals = lines.filter(l => /t[ổo]ng (c[ộo]ng )?ti[ềe]n thanh to[áa]n|tr[ịi] gi[áa] thanh to[áa]n|total (amount|of payment)/i.test(l))
      .flatMap(l => (l.match(/\d{1,3}(?:\.\d{3})+/g) || []).map(vn));
    const ht = afterColon(/h[ìi]nh th[ứu]c thanh to[áa]n/i).toUpperCase();
    // Trị giá thanh toán theo từng thuế suất (các số trước số tổng cuối dòng), theo thứ tự thuế suất tăng dần
    const payLine = lines.find(l => /tr[ịi] gi[áa] thanh to[áa]n|amount including vat/i.test(l)) || '';
    const payNums = (payLine.match(/\d{1,3}(?:\.\d{3})+/g) || []).map(vn);
    const rates = [...new Set([...rows.values()].map(r => r.ts))].sort((a, b) => a - b);
    const ratePaid = payNums.length === rates.length + 1 ? Object.fromEntries(rates.map((t, i) => [t, payNums[i]])) : {};
    // Mã chi phí ghi trên PDF, dạng "B0304 : 752.022.000" → gán cho các nhóm dòng liền nhau có tổng trước thuế đúng bằng số đó
    const codes = [...all.matchAll(/\b([A-Z]\d{3,5})\s*:\s*(\d{1,3}(?:\.\d{3})+)/g)].map(m => ({ code: m[1], amount: vn(m[2]) }));
    const sorted = [...rows.values()].sort((a, b) => a.stt - b.stt);
    if (codes.length && codes.length <= 6) assignCodes(sorted, codes);
    return {
      khms: /^\d/.test(kh) ? kh[0] : '1', kyhieu: /^\d/.test(kh) ? kh.slice(1) : kh,
      so: pick(/S[ốo]\s*(?:\([^)\n]*\))?\s*:\s*0*(\d{1,8})/i),
      ngay: d ? `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}` : '',
      mccqt: pick(/M[ãa] (?:c[ủu]a )?(?:c[ơo] quan thu[ếe]|CQT)[^:\n]*:\s*([0-9A-F]{20,})/i),
      ten: afterColon(/đ[ơo]n v[ịi] b[áa]n|t[êe]n ng[ưu][ờo]i b[áa]n|\(seller\)/i),
      mst: afterColon(MST, 0).replace(/\s/g, ''),
      nmTen: afterColon(/t[êe]n đ[ơo]n v[ịi]|company'?s name/i) || afterColon(/h[ọo] (v[àa] )?t[êe]n ng[ưu][ờo]i mua/i),
      nmMst: afterColon(MST, 1).replace(/\s/g, ''),
      nmDchi: afterColon(/đ[ịi]a ch[ỉi]/i, 1),
      httt: ht.includes('CK') || ht.includes('CHUYỂN') ? 'CK' : ht ? 'TM' : 'CK',
      lines: [...rows.values()].sort((a, b) => a.stt - b.stt),
      printedTotal: totals.length ? Math.max(...totals) : 0,
      ndchi: afterColon(/đ[ịi]a ch[ỉi]/i, 0),
      nmNguoi: afterColon(/h[ọo] (v[àa] )?t[êe]n ng[ưu][ờo]i mua/i),
      httRaw: afterColon(/h[ìi]nh th[ứu]c thanh to[áa]n/i),
      website: pick(/website:\s*(\S+)/i), maTraCuu: pick(/M[ãa] tra c[ứu]u[^:\n]*:\s*([0-9A-Za-z]+)/i),
      bangChu: pick(/B[ằa]ng ch[ữu][^:\n]*:\s*([^\n]+?)\s*$/im),
      ratePaid, codes,
      prov: pick(/Kh[ởo]i t[ạa]o t[ừu]\s+(?:Ph[ầa]n m[ềe]m\s+)?([^\n(]+?)\s+(?:-\s|\(|$)/im),
    };
  }

  /* Chia dãy dòng hàng thành các đoạn liền nhau khớp tổng của từng mã (thử mọi thứ tự mã); không khớp thì để trống */
  function assignCodes(lines, codes) {
    const perms = a => a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]));
    for (const order of perms(codes)) {
      let i = 0; const cut = [];
      for (const c of order) {
        let s = 0; const st = i;
        while (i < lines.length && s < c.amount) s += lines[i++].tt;
        if (s !== c.amount) break;
        cut.push([st, i, c.code]);
      }
      if (cut.length === order.length && i === lines.length) { cut.forEach(([a, b, c]) => { for (let k = a; k < b; k++) lines[k].code = c; }); return true; }
    }
    return false;
  }

  g.pdfTextLines = pdfTextLines;
  g.parseInvoiceLines = parseInvoiceLines;
})(typeof window !== 'undefined' ? window : globalThis);
