/** Uydurma belgeler, gerçek bankaların biçiminde. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { joinPages, readBank } from '../src/parsers/banks.ts';
import { meaning, readAccount } from '../src/parsers/account.ts';
import { parseStatement } from '../src/parsers/statement.ts';
import { merchant } from '../src/parsers/merchant.ts';
import { solveGlyphs } from '../src/parsers/glyphs.ts';
import { crop, findTable, solveChain, toGray } from '../src/parsers/raster.ts';
import { importAll, type BatchDoc } from '../src/domain/batch.ts';
import { applyPayslip } from '../src/domain/importer.ts';
import { emptyState, type State } from '../src/domain/types.ts';
import { salvage, validState } from '../src/domain/validate.ts';
import { monthTotal } from '../src/domain/insights.ts';
import { checklist, endingInstallments, tips } from '../src/domain/coach.ts';
import * as L from '../src/domain/ledger.ts';

const en = (k: number) => (k / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }), trk = (k: number) => (k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2 });
type R = [string, string, number, string?, string?];
/** QNB: 1,234.56 biçimi, taksit "2/3", sipariş kodu alt satırda */
const qnb = (cut: string, due: string, prev: number, rows: R[], min = 0) => { const total = prev + rows.reduce((n, r) => n + r[2], 0); return { total, pages: [['QNB Trendyol', `Kredi Kartı Numarası : 1111 22** **** 3333 Son Ödeme Tarihi: ${due}`, `Hesap Kesim Tarihi : ${cut}`, `Dönem Borcu : ${en(total)} TL`, `Asgari Ödeme Tutarı : ${en(min)} TL`, 'İşlem Tarihi İşlem Açıklaması Tutar Taksit ParaPuan', `Önceki Dönem Bakiyeniz ${en(prev)}`, 'ASIL KART: 1111 22** **** 3333 - AD SOYAD', ...rows.flatMap(([d, t, v, i, o]) => [`${d} ${t} ${en(v)}${i ? ` ${i}` : ''}`, ...(o ? [`Bu alışverişinizin sipariş kodu: ${o}`] : [])]), `Genel Toplam - TL Hesap Ekstresi ${en(total)}`, 'Aylık TL %3.50 %4.00']] }; };
const ziraat = (cut: string, due: string, prev: number, rows: [string, string, number][], min = 0) => { const total = prev + rows.reduce((n, r) => n + r[2], 0); return [[`Hesap Kesim Tarihi : ${cut} Nakit Avans Limiti : 1,00 TL`, `Son Ödeme Tarihi : ${due}`, `Dönem Borcu TL : ${trk(total)} TL Sonraki Hesap Kesim Tarihi : 01.01.2030`, `Asgari Ödeme Tutarı TL : ${trk(min)} TL Bugüne Kadar Kazanılan Bankkart Lira : 1,00 TL`, `ÖNCEKİ AYDAN DEVİR ${trk(prev)} 0,00`, 'KART NO : 6502-####-####-4444 / A* S*', ...rows.map(([d, t, v]) => `${d} ${t} ${trk(Math.abs(v))}${v < 0 ? '+' : ' 0,00'}`), 'Faiz ve Ücretler:', 'Aylık Faiz Oranları: Alışveriş Faizi %3,00; Alışveriş Gecikme Faizi %3,30']]; };
const card = (name: string, pages: string[][]): BatchDoc => { const parsed = readBank(pages)!; assert.ok(parsed?.exact, `${name} tutmadı: ${parsed?.diff}`); return { name, type: 'credit', parsed }; };
const bank = (rows: [string, string, number][], opening: number): BatchDoc => { let b = opening; const l = rows.map(([d, t, v]) => { b += v; return `${d}\t${t}\t${trk(v)}\t${trk(b)}`; }).reverse(); const lines = ['Ziraat Bankası', 'Sayın : AD SOYAD Şube Kodu : X', 'Müşteri/Hesap No : 12345678-7009', 'Tarih\tAçıklama\tTutar\tBakiye', ...l], parsed = readAccount(parseStatement(lines, 'bank'), lines); assert.ok(parsed.exact); return { name: 'hesap', type: 'bank', parsed }; };

const k1 = qnb('01/10/2026', '12 Ekim 2026, Pazartesi', 0, [['05/09/2026', 'MAGAZA PEŞİN', 334_00, '1/3', 'A1'], ['30/08/2026', 'GEÇ GELEN MARKET', 50_00], ['12/09/2026', 'SU MAKINESI', 15_00], ['12/09/2026', 'SU MAKINESI', 15_00], ['12/09/2026', 'SU MAKINESI', 15_00]], 100_00);
const k2 = qnb('01/11/2026', '11 Kasım 2026, Çarşamba', k1.total, [['09/10/2026', 'Ödeme - Tesekkür Ederiz -', -200_00], ['05/09/2026', 'MAGAZA PEŞİN', 333_00, '2/3', 'A1'], ['10/10/2026', 'MAGAZA PEŞİN', -40_00, undefined, 'A1'], ['01/11/2026', 'Alışveriş faizi', 9_00]], 100_00);
const z1 = ziraat('01.11.2026', '11.11.2026', 0, [['03.10.2026', '05/06 IYZICO/KURS 05.Tak İSTANBUL (1200.00 TL İşlemin 5/12 Taksidi)', 100_00], ['20.10.2026', 'HALK MARKET ANKARA', 80_00]], 60_00);
const h = bank([['09.10.2026', 'QNB Bank A.Ş./TR000000000000000000000000-AD SOYAD/FAST işlemi', -200_00], ['28.10.2026', '12345678 - 7003 Nolu Hesaptan, Ziraat Mobil Virman', 5000_00], ['02.11.2026', 'X Bankası A.Ş./TR000000000000000000000000-ev sahibi/Kasım Kira BedeliFAST işlemi', -1000_00], ['10.11.2026', '6502 **** **** 4444 KK OTOMATİK ÖDEME', -60_00], ['11.11.2026', 'POS ALIŞVERİŞ (YURTİÇİ) KART NO: 5124 **** **** 9999 İŞYERİ: S/TRENDYOL MUTABAKAT: 7711', -30_00], ['12.11.2026', '5124 **** **** 9999 İptal işlemin prepaid vadesiz hesaba iade BSDEN GELEN FT: 1', 30_00]], 300_00);
const DOCS = [card('k1', k1.pages), card('k2', k2.pages), card('z1', z1), h];
const perms = <T,>(l: T[]): T[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => perms([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));
const shape = (s: State) => JSON.stringify([s.txs.map((t) => [t.date, t.kind, t.amount, t.title, t.parts, t.cut, s.accounts.find((a) => a.id === t.accountId)?.name, s.accounts.find((a) => a.id === t.toAccountId)?.name]).map((x) => JSON.stringify(x)).sort()]);

test('belgeler hangi sırayla yüklenirse yüklensin sonuç aynı, ikinci yükleme bir şey eklemez', () => {
  const all = importAll(emptyState(), DOCS).state; assert.ok(validState(JSON.parse(JSON.stringify(all))));
  for (const p of perms(DOCS)) assert.equal(shape(p.reduce((s, d) => importAll(s, [d]).state, emptyState())), shape(all));
  const again = importAll(all, DOCS); assert.equal(shape(again.state), shape(all)); assert.ok(again.results.every((r) => r.repeat && !r.added));
  assert.deepEqual(all.accounts.map((a) => [a.type, a.no]).sort(), [['bank', ['7009']], ['credit', ['3333']], ['credit', ['4444']]].sort());
});
test('ödeme, taksit, iade ve mükerrer satırlar doğru yerleşir', () => {
  const s = importAll(emptyState(), DOCS).state, q = s.accounts.find((a) => a.bank === 'QNB')!, z = s.accounts.find((a) => a.bank === 'Ziraat' && a.type === 'credit')!, b = s.accounts.find((a) => a.type === 'bank')!;
  assert.equal(s.txs.filter((t) => t.kind === 'transfer' && t.toAccountId === q.id).length, 1); // iki belgede de yazan tek ödeme
  assert.equal(s.txs.filter((t) => t.title === 'SU MAKINESI').length, 3); // aynı gün üç ayrı alışveriş
  const inst = s.txs.find((t) => t.installments === 3)!; assert.deepEqual(inst.parts!.map((p) => p.amount), [334_00, 333_00]); assert.equal(inst.amount, 1000_00);
  assert.equal(L.balance(s, b, '2026-11-15'), 4040_00);
  assert.equal(L.statements(s, z, '2026-11-20').find((x) => x.rolled)?.rolled, 120_00); // asgari ödendi, kalanı devreder
  assert.equal(L.statements(s, z, '2026-11-20').find((x) => x.cut === '2026-12-01')?.amount, 220_00); // devreden + 6. taksit
  const next = L.statements(s, q, '2026-11-05').find((x) => x.cut === '2026-12-01')!; assert.equal(next.amount, 333_00);
  assert.equal(s.txs.find((t) => t.installments === 12)!.amount, 1200_00); assert.equal(s.txs.find((t) => t.installments === 12)!.date, '2026-06-05');
  assert.equal(s.txs.find((t) => t.kind === 'refund' && t.accountId === b.id)!.title, 'Trendyol (iptal)');
  assert.equal(s.txs.find((t) => /kira/.test(t.title))!.category, 'Kira ve aidat'); assert.equal(monthTotal(s, '2026-11'), 1009_00); // kira + faiz; kart ödemesi harcama değil
  assert.equal(endingInstallments(s, '2026-11-20').length, 2); assert.ok(tips(s, '2026-11-20', String).some((t) => t.id.startsWith('faiz:')));
});
test('maaş, kendi hesabından gelen satıra bağlanır', () => {
  const pay = { period: '2026-10', calcDate: '2026-10-28', baseNet: 5000_00, overtimeHours: 0, overtimeNet: 0, extras: [], deductions: [], legalDeductions: 0, netPaid: 5000_00, verified: true };
  for (const s of [applyPayslip(importAll(emptyState(), DOCS).state, pay), importAll(applyPayslip(emptyState(), pay), DOCS).state]) { const l = s.txs.filter((t) => t.kind === 'income' && t.amount === 5000_00); assert.equal(l.length, 1); assert.equal(l[0].title, 'Maaş'); assert.equal(l[0].payslip, '2026-10'); }
});
test('eksik ekstre görülür, borç son ekstreye dayanır, eksik gelince araya yerleşir', () => {
  const k0 = qnb('01/08/2026', '11 Ağustos 2026, Salı', 0, [['20/07/2026', 'ESKI MAGAZA', 70_00]]), mid = qnb('01/09/2026', '11 Eylül 2026, Cuma', 70_00, [['11/08/2026', 'Ödeme - Tesekkür Ederiz -', -70_00]]);
  let s = importAll(emptyState(), [DOCS[0], card('k0', k0.pages)]).state; const a = () => s.accounts[0];
  assert.deepEqual(L.gaps(a())[0].months, ['2026-09']); assert.equal(checklist(s, '2026-10-05')[0].done, false); assert.equal(L.statements(s, a(), '2026-10-05')[0].amount, k1.total);
  s = importAll(s, [card('ara', mid.pages)]).state; assert.equal(L.gaps(a()).length, 0); assert.equal(L.statements(s, a(), '2026-10-05')[0].amount, k1.total);
});
test('kesim günü değişen kartta eski tarihler korunur', () => {
  const a = qnb('12/03/2026', '23 Mart 2026, Pazartesi', 0, [['01/03/2026', 'A', 10_00]]), b = qnb('01/04/2026', '13 Nisan 2026, Pazartesi', 10_00, [['20/03/2026', 'B', 5_00]]);
  const s = importAll(emptyState(), [card('a', a.pages), card('b', b.pages)]).state, x = s.accounts[0]; assert.equal(x.cutDay, 1); assert.equal(L.cutFor(x, '2026-03-05'), '2026-03-12'); assert.equal(L.cutFor(x, '2026-03-20'), '2026-04-01'); assert.equal(L.cutFor(x, '2026-04-10'), '2026-05-01');
});
test('önceden elle açılmış hesap ve girilmiş fiş ikinci kez sayılmaz', () => {
  const s0: State = { ...emptyState(), accounts: [{ id: 'q', name: 'QNB kredi', type: 'credit', startDate: '2026-09-01', opening: 0, cutDay: 5, dueDay: 15 }], txs: [{ id: 'fis', date: '2026-08-31', kind: 'expense', accountId: 'q', amount: 50_00, title: 'Geç Gelen', category: 'Market', source: 'manual', items: [{ name: 'Süt', qty: 1, unit: 'adet', total: 50_00 }] }] };
  const s = importAll(s0, [DOCS[0]]).state; assert.equal(s.accounts.length, 1); assert.equal(s.txs.filter((t) => t.amount === 50_00).length, 1); assert.equal(s.txs.find((t) => t.id === 'fis')!.items!.length, 1); assert.equal(s.txs.find((t) => t.id === 'fis')!.cut, '2026-10-01');
});
test('toplamı tutmayan ekstre doğrulanmış sayılmaz, sayfa tekrarı atılır', () => {
  const p = k1.pages.map((x) => x.filter((l) => !/GEÇ GELEN/.test(l))); assert.equal(readBank(p)!.exact, false); assert.equal(readBank(p)!.diff, 50_00);
  const z = z1[0], at = z.length - 3; assert.ok(readBank([z.slice(0, at + 1), z.slice(at)])!.exact);
  assert.deepEqual(joinPages([['a', 'uzun bir satır 1', 'uzun bir satır 2'], ['uzun bir satır 1', 'uzun bir satır 2', 'b']]), ['a', 'uzun bir satır 1', 'uzun bir satır 2', 'b']);
});
test('mağaza adı ve hesap açıklaması ayıklanır', () => {
  for (const [a, b, city] of [['IYZICO/ornek.com   ISTANBUL       TR', 'ornek.com', false], ['LİDİO /GOOGLE TV YURTDISI', 'GOOGLE TV', true], ['MONEYPAY  Mİ/MIGROSONE YE', 'Migros', false], ['20260901TRENDYOL PEŞİN', 'Trendyol', false], ['OPET PETROL RİZE', 'OPET PETROL', true], ['YURT DISI (EUR 3.00)', 'YURT DISI', false]] as const) assert.equal(merchant(a, city), b);
  assert.equal(meaning('Gönd: AYŞE ÖRNEK 0111-X Bank A.Ş. FAST işlemi').title, 'Ayşe Örnek'); assert.equal(meaning('Y Bankası A.Ş./TR000000000000000000000000-ad soyad/FAST işlemi', 'AD SOYAD').own, 'Y Bankası A.Ş.');
});
test('bozuk gömülmüş Türkçe harfler kelimelerden bulunur', () => {
  const w = new Map([['\ue000', 556], ['\ue001', 500], ['\ue002', 778], ['\ue003', 667], ['\ue004', 278], ['\ue005', 722], ['\ue006', 556], ['\ue007', 778]]);
  const fix = solveGlyphs(['M\ue000\ue001teri', 'Al\u0131\ue001veri\ue001', '\ue002deme', 'E\ue006itim', '\ue004\ue003LEM', 'PE\ue003\ue004N'], w);
  assert.equal(fix('\ue002deme'), 'Ödeme'); assert.equal(fix('PE\ue003\ue004N'), 'PEŞİN'); assert.equal(fix('DA\ue007'), 'DAĞ'); assert.equal(fix('E\ue006itim g\ue000n'), 'Eğitim gün');
});
test('resimden yanlış okunan rakamı bakiyeler düzeltir', () => {
  const a = [-37, -1265_00, 500_00, -80_00, -9_99], b = [1000_00]; for (let i = 0; i < 4; i++) b.push(b[i] - a[i]);
  const A = a.map((v) => trk(v)), B = b.map((v) => trk(v)); A[0] = '-0.337'; B[2] = '2.2656,37';
  assert.deepEqual(solveChain(A, B)!.map((x) => x.amount), a); assert.deepEqual(solveChain(A, B)!.map((x) => x.balance), b); assert.equal(solveChain(['1,00', '2,00', '3,00'], ['9,00', '7,77', '5,55']), null);
  const W = 600, H = 200, px = new Uint8Array(W * H).fill(255); for (let y = 40; y < 60; y++) for (let x = 10; x < 590; x++) px[y * W + x] = 211; for (const x0 of [20, 200, 420, 520]) for (let y = 45; y < 55; y++) for (let x = x0; x < x0 + 30; x += 2) px[y * W + x] = 0;
  const t = findTable({ width: W, height: H, px })!; assert.equal(t.columns.length, 4); assert.equal(t.top, 60); assert.equal(findTable({ width: W, height: H, px: new Uint8Array(W * H).fill(255) }), null);
  assert.equal(new TextDecoder().decode(crop({ width: W, height: H, px }, 0, 0, 10, 10, 2, 0).slice(0, 2)), 'P5'); assert.equal(toGray(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1).px[1], 0);
});
test('belge alanları bozuk yedek geçmez', () => {
  const s = importAll(emptyState(), DOCS).state;
  for (const bad of [{ facts: [{ cut: 5 }] }, { facts: 3 }, { no: [{}] }]) assert.equal(validState({ ...s, accounts: [{ ...s.accounts[0], ...bad }, ...s.accounts.slice(1)] }), false);
  for (const bad of [{ parts: [{ no: 1 }] }, { refs: 'x' }, { cut: 'dün' }]) { const x = { ...s, txs: [{ ...s.txs[0], ...bad }, ...s.txs.slice(1)] }; assert.equal(validState(x), false); assert.equal(salvage(x)!.dropped, 1); }
});
