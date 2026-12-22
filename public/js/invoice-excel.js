/* =====================================================================
   Xuất hóa đơn đọc từ PDF ra Excel theo mẫu chuẩn (HD_<số>_<người bán>.xlsx):
   14 dòng thông tin · bảng hàng hóa có công thức · Cộng · Tổng hợp theo thuế suất (đối chiếu số in)
   · Bằng chữ · Tổng hợp theo mã chi phí (nếu PDF có ghi chú mã).
   Cần ExcelJS (window.ExcelJS). r = kết quả parseInvoiceLines (pdf-invoice.js).
   ===================================================================== */
(function (g) {
  const F = 'Arial', MONEY = '#,##0;(#,##0);-';
  const thin = { style: 'thin', color: { argb: 'FFBFBFBF' } };
  const BOX = { left: thin, right: thin, top: thin, bottom: thin };
  const HFILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
  const base = { name: F }, bold = { name: F, bold: true }, blue = { name: F, color: { argb: 'FF0000FF' } };
  const dmy = d => d ? d.split('-').reverse().join('/') : '';

  function hdr(ws, row, col, text, wrap = true) {
    const c = ws.getCell(row, col); c.value = text; c.font = { name: F, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = HFILL; c.border = BOX; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: wrap };
  }
  function put(ws, row, col, value, opt = {}) {
    const c = ws.getCell(row, col); c.value = value; c.font = opt.font || base;
    if (opt.fmt) c.numFmt = opt.fmt; if (opt.box !== false) c.border = BOX; if (opt.center) c.alignment = { horizontal: 'center' };
    return c;
  }

  function addInvoiceSheet(wb, r, name) {
    const ws = wb.addWorksheet(name, {
      views: [{ state: 'frozen', xSplit: 0, ySplit: 16, topLeftCell: 'A17' }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    const info = [
      ['HÓA ĐƠN GIÁ TRỊ GIA TĂNG', null],
      ['Ký hiệu', (r.khms || '') + (r.kyhieu || '')], ['Số', String(r.so || '')], ['Ngày', dmy(r.ngay)],
      ['Mã của cơ quan thuế', r.mccqt || ''],
      ['Đơn vị bán', r.ten || ''], ['MST người bán', r.mst || ''], ['Địa chỉ người bán', r.ndchi || ''],
      ['Người mua hàng', r.nmNguoi || ''],
      ['Đơn vị mua', r.nmTen || ''], ['MST người mua', r.nmMst || ''], ['Địa chỉ người mua', r.nmDchi || ''],
      ['Hình thức thanh toán', r.httRaw || r.httt || ''],
      ['Tra cứu', [r.website, r.maTraCuu ? 'Mã tra cứu: ' + r.maTraCuu : ''].filter(Boolean).join(' — ')],
    ];
    info.forEach(([k, v], i) => {
      const c = ws.getCell(i + 1, 1); c.value = k; c.font = { name: F, bold: true, size: i ? 10 : 14 };
      if (v !== null) { const d = ws.getCell(i + 1, 3); d.value = v; d.font = base; }
    });

    const H = info.length + 2, first = H + 1, rows = r.lines, last = first + rows.length - 1;
    ['STT', 'Tên hàng hóa, dịch vụ', 'ĐVT', 'Số lượng', 'Đơn giá', 'Thành tiền trước thuế', 'Thuế suất', 'Tiền thuế GTGT', 'Thành tiền có thuế', 'Mã chi phí']
      .forEach((h, j) => hdr(ws, H, j + 1, h));
    ws.getRow(H).height = 32;
    rows.forEach((l, k) => {
      const R = first + k, tt = l.sl * l.dg, thue = Math.round(tt * l.ts / 100);
      put(ws, R, 1, k + 1, { center: true });
      put(ws, R, 2, l.ten);
      put(ws, R, 3, l.dvt, { center: true });
      put(ws, R, 4, l.sl, { font: blue, fmt: MONEY });
      put(ws, R, 5, l.dg, { font: blue, fmt: MONEY });
      put(ws, R, 6, { formula: `D${R}*E${R}`, result: tt }, { fmt: MONEY });
      put(ws, R, 7, l.ts / 100, { font: blue, fmt: '0%' }).alignment = { horizontal: 'center' };
      put(ws, R, 8, { formula: `ROUND(F${R}*G${R},0)`, result: thue }, { fmt: MONEY });
      put(ws, R, 9, { formula: `F${R}+H${R}`, result: tt + thue }, { fmt: MONEY });
      put(ws, R, 10, l.code || '', { center: true });
    });
    const sumTT = rows.reduce((t, l) => t + l.sl * l.dg, 0), sumThue = rows.reduce((t, l) => t + Math.round(l.sl * l.dg * l.ts / 100), 0);
    const T = last + 1;
    ws.getCell(T, 2).value = 'Cộng'; ws.getCell(T, 2).font = bold;
    [[6, 'F', sumTT], [8, 'H', sumThue], [9, 'I', sumTT + sumThue]].forEach(([c, col, v]) =>
      put(ws, T, c, { formula: `SUM(${col}${first}:${col}${last})`, result: v }, { font: bold, fmt: MONEY }));
    if (r.codes?.length) ws.getCell(first, 10).note = 'Mã chi phí lấy từ ghi chú trên PDF (' + r.codes.map(c => c.code).join(', ') + '). Gán cho các nhóm dòng liền nhau có tổng trước thuế khớp đúng số ghi trên PDF.';

    // Tổng hợp theo thuế suất
    const S = T + 2, rates = [...new Set(rows.map(l => l.ts))].sort((a, b) => a - b);
    ws.getCell(S, 2).value = 'TỔNG HỢP THEO THUẾ SUẤT'; ws.getCell(S, 2).font = bold;
    ['Thuế suất', 'Trước thuế', 'Tiền thuế', 'Thanh toán', 'Theo hóa đơn (thanh toán)', 'Chênh lệch'].forEach((h, j) => hdr(ws, S + 1, j + 2, h));
    const rng = col => `$${col}$${first}:$${col}$${last}`;
    rates.forEach((ts, i) => {
      const R = S + 2 + i, ls = rows.filter(l => l.ts === ts);
      const a = ls.reduce((t, l) => t + l.sl * l.dg, 0), b = ls.reduce((t, l) => t + Math.round(l.sl * l.dg * ts / 100), 0), p = r.ratePaid?.[ts];
      put(ws, R, 2, ts / 100, { fmt: '0%' });
      put(ws, R, 3, { formula: `SUMIF(${rng('G')},B${R},${rng('F')})`, result: a }, { fmt: MONEY });
      put(ws, R, 4, { formula: `SUMIF(${rng('G')},B${R},${rng('H')})`, result: b }, { fmt: MONEY });
      put(ws, R, 5, { formula: `C${R}+D${R}`, result: a + b }, { fmt: MONEY });
      put(ws, R, 6, p ?? null, { font: blue, fmt: MONEY });
      put(ws, R, 7, p == null ? { formula: `IF(F${R}="","",E${R}-F${R})`, result: '' } : { formula: `E${R}-F${R}`, result: a + b - p }, { fmt: MONEY });
    });
    const R2 = S + 2 + rates.length, fr = S + 2, lr = R2 - 1;
    ws.getCell(R2, 2).value = 'Cộng'; ws.getCell(R2, 2).font = bold;
    const paidSum = rates.reduce((t, ts) => t + (r.ratePaid?.[ts] || 0), 0);
    [['C', sumTT], ['D', sumThue], ['E', sumTT + sumThue], ['F', paidSum], ['G', sumTT + sumThue - paidSum]].forEach(([col, v], j) =>
      put(ws, R2, 3 + j, { formula: `SUM(${col}${fr}:${col}${lr})`, result: v }, { font: bold, fmt: MONEY }));
    if (rates.length) ws.getCell(S + 2, 6).note = 'Số in trên hóa đơn, dòng "Trị giá thanh toán". Cột Chênh lệch phải bằng 0.';
    if (r.bangChu) { const c = ws.getCell(R2 + 1, 2); c.value = 'Bằng chữ: ' + r.bangChu; c.font = { name: F, italic: true }; }

    // Tổng hợp theo mã chi phí
    if (r.codes?.length) {
      const C = R2 + 3;
      ws.getCell(C, 2).value = 'TỔNG HỢP THEO MÃ CHI PHÍ'; ws.getCell(C, 2).font = bold;
      ['Mã chi phí', 'Trước thuế', 'Ghi trên PDF', 'Chênh lệch'].forEach((h, j) => hdr(ws, C + 1, j + 2, h, false));
      r.codes.forEach((cd, i) => {
        const R = C + 2 + i, a = rows.filter(l => l.code === cd.code).reduce((t, l) => t + l.sl * l.dg, 0);
        put(ws, R, 2, cd.code, { center: true });
        put(ws, R, 3, { formula: `SUMIF(${rng('J')},B${R},${rng('F')})`, result: a }, { fmt: MONEY });
        put(ws, R, 4, cd.amount, { font: blue, fmt: MONEY });
        put(ws, R, 5, { formula: `C${R}-D${R}`, result: a - cd.amount }, { fmt: MONEY });
      });
      ws.getCell(C + 2, 4).note = 'Ghi chú trên PDF: ' + r.codes.map(c => `"${c.code} : ${c.amount.toLocaleString('vi-VN')}"`).join(', ') + '.';
    }
    [6, 52, 8, 11, 13, 18, 10, 16, 18, 12].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    return ws;
  }

  /* list = [{name, r}] — 1 hóa đơn: một sheet "Hoa don"; nhiều hóa đơn: "Tong hop" + mỗi hóa đơn một sheet cùng mẫu */
  async function exportInvoicesXlsx(list) {
    const wb = new g.ExcelJS.Workbook();
    if (list.length === 1) addInvoiceSheet(wb, list[0].r, 'Hoa don');
    else {
      const ws = wb.addWorksheet('Tong hop', { views: [{ state: 'frozen', ySplit: 1 }] });
      ['File', 'Ký hiệu', 'Số', 'Ngày', 'Người bán', 'MST người bán', 'Số dòng', 'Trước thuế', 'Tiền thuế', 'Tổng cộng', 'Tổng in trên hóa đơn', 'Chênh lệch', 'Sheet']
        .forEach((h, j) => hdr(ws, 1, j + 1, h));
      const used = new Set();
      list.forEach(({ name, r }, i) => {
        let sn = `${r.kyhieu || 'HD'}-${r.so || i + 1}`.replace(/[\\/?*[\]:]/g, '').slice(0, 28), k = 2;
        while (used.has(sn)) sn = `${sn.slice(0, 26)}_${k++}`; used.add(sn);
        addInvoiceSheet(wb, r, sn);
        const a = r.lines.reduce((t, l) => t + l.sl * l.dg, 0), b = r.lines.reduce((t, l) => t + Math.round(l.sl * l.dg * l.ts / 100), 0), R = i + 2;
        [name, (r.khms || '') + (r.kyhieu || ''), String(r.so || ''), dmy(r.ngay), r.ten, r.mst, r.lines.length].forEach((v, j) => put(ws, R, j + 1, v));
        put(ws, R, 8, a, { fmt: MONEY }); put(ws, R, 9, b, { fmt: MONEY });
        put(ws, R, 10, { formula: `H${R}+I${R}`, result: a + b }, { fmt: MONEY });
        put(ws, R, 11, r.printedTotal || null, { font: blue, fmt: MONEY });
        put(ws, R, 12, { formula: `IF(K${R}="","",J${R}-K${R})`, result: r.printedTotal ? a + b - r.printedTotal : '' }, { fmt: MONEY });
        put(ws, R, 13, sn);
      });
      [24, 10, 9, 11, 38, 13, 8, 16, 14, 16, 16, 11, 16].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    }
    return new Uint8Array(await wb.xlsx.writeBuffer());
  }

  g.exportInvoicesXlsx = exportInvoicesXlsx;
})(typeof window !== 'undefined' ? window : globalThis);
