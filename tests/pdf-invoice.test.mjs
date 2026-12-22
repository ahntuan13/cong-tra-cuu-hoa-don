// Kiểm thử bộ đọc PDF hóa đơn (public/js/pdf-invoice.js).
// Chạy: node --test pdf-invoice.test.mjs  (đặt INVOICE_PDF=đường-dẫn-hóa-đơn.pdf để thử thêm một file thật)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import '../public/js/pdf-invoice.js';
import { createRequire } from 'node:module';
globalThis.ExcelJS = createRequire(import.meta.url)('exceljs');
await import('../public/js/invoice-excel.js');
const m = await import('pdfjs-dist/legacy/build/pdf.js'); const pdfjs = m.default || m;

test('Tách dòng hàng: tên xuống dòng, đơn vị, thuế suất', () => {
  const r = parseInvoiceLines([
    'Ký hiệu (Serial): 1C26TAA', 'Số (No):    0000123', 'Ngày 05 tháng 11 năm 2026',
    'Đơn vị bán hàng (Seller): CÔNG TY TNHH A', 'Mã số thuế (Tax Code):   0312345678', 'Địa chỉ (Address):   1 Lê Lợi, TP HCM',
    'Tên đơn vị (Company\'s name): CÔNG TY TNHH B', 'Mã số thuế (Tax Code): 0300000000', 'Địa chỉ (Address): 2 Nguyễn Huệ, TP HCM',
    'Hình thức thanh toán (Payment method): TM/CK',
    ' 1    Ống đồng phi 9,52     Mét      50     118.000     5.900.000    10%     590.000     6.490.000',
    '      Bảo ôn cách nhiệt phi 10 dày 19mm',
    ' 2                              Cuộn     12     150.500     1.806.000     8%     144.480     1.950.480',
    '      phủ nhôm',
    ' 3    Phí vận chuyển nội thành   Chuyến   1   300.000   300.000   KCT   300.000',
    'Tổng tiền thanh toán (Total of payment):        8.740.480',
    '   (Khởi tạo từ Phần mềm M-INVOICE - Công ty TNHH Hóa đơn điện tử M-invoice)',
  ]);
  assert.equal(r.kyhieu, 'C26TAA'); assert.equal(r.khms, '1'); assert.equal(r.so, '123'); assert.equal(r.ngay, '2026-11-05');
  assert.equal(r.mst, '0312345678'); assert.equal(r.nmMst, '0300000000'); assert.equal(r.ten, 'CÔNG TY TNHH A'); assert.equal(r.nmTen, 'CÔNG TY TNHH B');
  assert.equal(r.httt, 'CK'); assert.equal(r.printedTotal, 8740480); assert.equal(r.prov, 'M-INVOICE');
  assert.equal(r.lines.length, 3);
  assert.deepEqual([r.lines[0].ten, r.lines[0].dvt, r.lines[0].sl, r.lines[0].ts], ['Ống đồng phi 9,52', 'Mét', 50, 10]);
  assert.equal(r.lines[1].ten, 'Bảo ôn cách nhiệt phi 10 dày 19mm phủ nhôm'); assert.equal(r.lines[1].ts, 8);
  assert.equal(r.lines[2].ts, 0); assert.equal(r.lines[2].thue, 0);
});

const file = process.env.INVOICE_PDF;
test('Hóa đơn PDF thật (nếu có INVOICE_PDF)', { skip: !file || !existsSync(file) }, async () => {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), disableWorker: true }).promise;
  const r = parseInvoiceLines(await pdfTextLines(pdf));
  const sum = r.lines.reduce((s, l) => s + l.tt + l.thue, 0);
  console.log(JSON.stringify({ ...r, lines: r.lines.length, sum, bad: r.lines.filter(l => !l.ok || !l.ten || !l.dvt).map(l => l.stt) }));
  assert.ok(r.lines.length > 0);
  assert.equal(sum, r.printedTotal);
  assert.ok(r.lines.every(l => l.ok && l.ten && l.dvt), 'mọi dòng có tên, ĐVT và SL × đơn giá = thành tiền');
});

test('Xuất Excel theo mẫu: bố cục, công thức, mã chi phí', async () => {
  const r = parseInvoiceLines([
    'Ký hiệu (Serial): 1C26TAA', 'Số (No): 5', 'Ngày 05 tháng 11 năm 2026', 'Đơn vị bán hàng (Seller): CÔNG TY A', 'Mã số thuế (Tax Code): 0312345678',
    ' 1    Ống đồng     Mét      50     100.000     5.000.000    10%     500.000     5.500.000',
    ' 2    Cút đồng     Cái      10      20.000       200.000     8%      16.000       216.000',
    'Trị giá thanh toán (Amount including VAT)      216.000      5.500.000      5.716.000',
    'B0304 : 5.000.000', 'B0501 : 200.000',
  ]);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await exportInvoicesXlsx([{ name: 'a.pdf', r }]));
  const ws = wb.getWorksheet('Hoa don');
  assert.equal(ws.getCell('A16').value, 'STT'); assert.equal(ws.getCell('J16').value, 'Mã chi phí');
  assert.equal(ws.getCell('F17').value.formula, 'D17*E17'); assert.equal(ws.getCell('J17').value, 'B0304'); assert.equal(ws.getCell('J18').value, 'B0501');
  assert.equal(ws.getCell('B19').value, 'Cộng'); assert.equal(ws.getCell('B21').value, 'TỔNG HỢP THEO THUẾ SUẤT');
  assert.equal(ws.getCell('F23').value, 216000); assert.equal(ws.getCell('F24').value, 5500000); assert.equal(ws.getCell('G23').value.formula, 'E23-F23');
  assert.equal(ws.getCell('B28').value, 'TỔNG HỢP THEO MÃ CHI PHÍ'); assert.equal(ws.getCell('D30').value, 5000000);
});
