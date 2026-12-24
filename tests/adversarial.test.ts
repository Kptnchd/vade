// Belge içe aktarma için zorlayıcı denemeler. Beklenen doğru davranışı yazar; düşen her deneme gerçek bir hatadır.
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, type State, type Tx } from '../src/domain/types.ts';
import { applyPayslip, planImport } from '../src/domain/importer.ts';
import { csvLines, parseStatement } from '../src/parsers/statement.ts';
import { parseReceipts, receiptDraft } from '../src/parsers/receipt.ts';
import { guessCategory, monthTotal } from '../src/domain/insights.ts';

const S0 = '2026-01-01';
const base = (): State => ({ ...emptyState(), settings: { mainAccountId: 'b', mealAccountId: 'm' }, accounts: [
  { id: 'b', name: 'Ziraat banka', type: 'bank', startDate: S0, opening: 0 },
  { id: 'k', name: 'Ziraat kredi', type: 'credit', startDate: S0, opening: 0, cutDay: 16, dueDay: 26 },
  { id: 'q', name: 'QNB kredi', type: 'credit', startDate: S0, opening: 0, cutDay: 5, dueDay: 15 },
  { id: 'v', name: 'QNB sanal kredi', type: 'credit', startDate: S0, opening: 0, cutDay: 5, dueDay: 15 },
  { id: 'm', name: 'Setcard', type: 'prepaid', startDate: S0, opening: 0 }] });
const load = (s: State, id: string, lines: string[]) => { const a = s.accounts.find((x) => x.id === id)!; const p = planImport(s, a, parseStatement(lines, a.type)); return { p, s: { ...s, txs: [...s.txs, ...p.filter((x) => x.include).map((x) => x.tx)] } }; };
const credit = (l: string) => parseStatement([l], 'credit');
const T = '2026-12-22';
const manual = (t: Partial<Tx>): Tx => ({ id: 'x', date: '2026-11-10', kind: 'expense', accountId: 'k', amount: 12050, title: 'Migros', installments: 1, source: 'manual', ...t });

/* ---------- ekstre okuyucu ---------- */
test('içinde ödeme geçen satıcı kart ödemesi sanılmaz', () => {
  for (const l of ['12.11.2026 IYZICO/ODEME HIZMETLERI 200,00', '12.11.2026 PAYTR ODEME VE ELK PARA 200,00', '12.11.2026 OTOMATIK ODEME TURKCELL 500,00']) assert.equal(credit(l).rows[0].kind, 'expense', l);
});
test('eksi işaretli KREDİ KARTI ÖDEMESİ iade değil ödemedir', () => assert.equal(credit('12.11.2026 KREDİ KARTI ÖDEMESİ 5.000,00-').rows[0].kind, 'payment'));
test('dövizli harcamada TL tutarı alınır', () => { for (const l of ['12.11.2026 AMAZON.COM US 25,99 USD 1.104,58', '12.11.2026 OPENAI USD 25,99 1.104,58']) assert.equal(credit(l).rows[0].amount, 110458, l); });
test('tutardan sonra gelen taksit bilgisi kaçmaz', () => assert.deepEqual(credit('12.11.2026 TEKNOSA 1.234,56 3/6').rows[0].installment, { no: 3, total: 6 }));
test('taksit cümlesinde toplam değil aylık tutar alınır', () => { const r = credit('12.11.2026 TEKNOSA 6.000,00 TL İşlemin 2/6 Taksidi 1.000,00').rows[0]; assert.equal(r.amount, 100000); assert.deepEqual(r.installment, { no: 2, total: 6 }); });
test('alt satırdaki taksit bilgisi kaçmaz', () => assert.deepEqual(parseStatement(['12.10.2026 TEKNOSA 1.000,00 5,00', '6.000,00 TL işlemin 2/6 taksidi'], 'credit').rows[0].installment, { no: 2, total: 6 }));
test('7/24, fatura dönemi ve adres taksit sanılmaz', () => { for (const l of ['12.11.2026 SHELL 7/24 1.500,00', '12.11.2026 TURKCELL 10/26 FATURA 300,00', '12.11.2026 CADDE NO 5/12 KAFE 90,00']) assert.equal(credit(l).rows[0].installment, undefined, l); });
test('tarihli özet satırları işlem olmaz', () => { for (const t of ['DÖNEM BORCU', 'ÖNCEKİ DÖNEM BORCU', 'ASGARİ ÖDEME TUTARI', 'DEVREDEN BAKİYE', 'TOPLAM']) assert.equal(credit(`12.11.2026 ${t} 9.000,00`).rows.length, 0, t); });
test('okunamayan tarihli satır sessizce düşmez', () => { for (const l of ['12.11 MIGROS 100,00', '12 KAS MIGROS 100,00', '12.11.2026MIGROS 100,00', '1 12.11.2026 MIGROS 100,00', '12.11.2026 MIGROS 0,00 1.234,56']) { const p = credit(l); assert.ok(p.rows.length + p.skipped.length > 0, l); } });
test('dip bakiye satırı bakiye zincirini bozmaz', () => {
  const p = parseStatement(['02.11.2026 S1 MIGROS -500,00 9.500,00', '03.11.2026 S2 Gönd: ALİ VELİ 2.000,00 11.500,00', '30.11.2026 tarihi itibarıyla bakiye 11.500,00 TL'], 'bank');
  assert.deepEqual(p.rows.map((r) => [r.kind, r.amount]), [['expense', 50000], ['income', 200000]]);
});
test('borç/alacak sütunlu belgede ilk satır düşmez', () => {
  const p = parseStatement(['01.11.2026 A 500,00 0,00 1.500,00', '02.11.2026 B 0,00 300,00 1.800,00'], 'bank'); assert.equal(p.rows.length + p.skipped.length, 2);
});
test('CSV Alacak sütunu harcama olmaz', () => {
  const p = parseStatement(csvLines('Tarih;Açıklama;Borç;Alacak\n12.11.2026;MIGROS;100,00;\n12.11.2026;LCW;;50,00'), 'credit'); assert.deepEqual(p.rows.map((r) => r.kind), ['expense', 'refund']);
});
test('CSV noktalı ondalık okunur', () => { const p = parseStatement(csvLines('Tarih,Açıklama,Tutar\n2026-11-12,MIGROS,1234.56'), 'credit'); assert.equal(p.rows[0]?.amount, 123456); });
test('CSV hücresindeki satır sonu işlemi bölmez', () => assert.equal(csvLines('Tarih;Açıklama;Tutar\n12.11.2026;"MIGROS\nSUBE";100,00').length, 2));
test('tam sayı tutarda bakiye tutar sanılmaz', () => { const p = parseStatement(csvLines('Tarih;A;T;B\n12.11.2026;MIGROS;-100;900,50'), 'bank'); assert.ok(!p.rows.some((r) => r.amount === 90050)); });
test('fiş numarası satıcı adına karışmaz', () => { const p = parseStatement(['01.11.2026 S00123 MIGROS -10,00 90,00', '02.11.2026 S00124 MIGROS -10,00 80,00'], 'bank'); assert.equal(p.rows[0].title, p.rows[1].title); });
test('ön ödemeli kartta iade gelir ya da iadedir', () => assert.notEqual(parseStatement(['04.11.2026 İADE KAFE B 80,00'], 'prepaid').rows[0].kind, 'expense'));

/* ---------- mükerrer ---------- */
test('hangi karta olduğu belli olmayan kart ödemesi harcama sayılmaz', () => {
  let s = load(base(), 'k', ['02.12.2026 ÖDEMENİZ İÇİN TEŞEKKÜRLER 700,00-']).s; s = load(s, 'b', ['01.12.2026 KREDİ KARTI ÖDEME -700,00']).s; assert.equal(monthTotal(s, '2026-12'), 0);
});
test('ödeme doğru karta gider', () => {
  assert.equal(load(base(), 'b', ['01.12.2026 QNB SANAL KREDI KARTI ODEME -700,00']).p[0].tx.toAccountId, 'v');
  assert.equal(load(base(), 'b', ['01.12.2026 ZİRAAT MOBİL QNB KREDİ KARTI ÖDEME -700,00']).p[0].tx.toAccountId, 'q');
});
test('küsuratlı taksit ikinci ayda yeniden eklenmez', () => {
  const s = load(base(), 'k', ['10.10.2026 T 1/12 83,37', '12.10.2026 M 5,00']).s; assert.equal(load(s, 'k', ['10.10.2026 T 2/12 83,33', '12.11.2026 M 5,00']).p[0].include, false);
});
test('ekstrede yeni harcama yoksa taksit yine eşleşir', () => {
  const s = load(base(), 'q', ['Hesap Kesim Tarihi 05.10.2026', '20.09.2026 TEKNOSA 2/6 100,00', '30.09.2026 M 5,00']).s;
  assert.equal(load(s, 'q', ['Hesap Kesim Tarihi 05.11.2026', '20.09.2026 TEKNOSA 3/6 100,00']).p[0].include, false);
});
test('fiş sonra taksitli ekstre: tek harcama', () => {
  const s = { ...base(), txs: [manual({ amount: 600000 })] }; assert.equal(load(s, 'k', ['10.11.2026 MIGROS 1/6 1.000,00']).p[0].include, false);
});
test('fiş yanlış karta yazıldıysa ekstre en azından uyarır', () => {
  const s = { ...base(), txs: [manual({ accountId: 'k' })] }; const [p] = load(s, 'q', ['10.11.2026 MIGROS 120,50']).p; assert.ok(!p.include || p.note);
});
test('aynı tutarlı farklı satıcı sessizce atlanmaz', () => {
  const s = load(base(), 'k', ['10.11.2026 KAHVE DUNYASI 100,00']).s; assert.equal(load(s, 'k', ['12.11.2026 ECZANE 100,00']).p[0].include, true);
});
test('bordro ile banka maaşı arası 4 gün: iki sırada da tek maaş', () => {
  const p = { period: '2026-11', calcDate: '2026-11-27', baseNet: 1, overtimeHours: 0, overtimeNet: 0, extras: [], deductions: [], legalDeductions: 0, netPaid: 5000_00, verified: true }, bank = ['01.12.2026 MAAS 5.000,00+'];
  assert.equal(applyPayslip(load(base(), 'b', bank).s, p).txs.length, 1); assert.equal(load(applyPayslip(base(), p), 'b', bank).s.txs.length, 1);
});

/* ---------- fiş ---------- */
const rc = (o: object) => parseReceipts(JSON.stringify({ fisler: [{ magaza: 'M', tarih: '2026-12-08', toplam: 100, urunler: [['A', 1, 'adet', 100]], ...o }] }), T);
test('eksi satır fişi okunmaz yapmaz', () => assert.equal(rc({ urunler: [['A', 1, 'adet', 120], ['İndirim', 1, 'adet', -20]] })[0].diff, 0));
test('bedelsiz ürün fişi okunmaz yapmaz', () => assert.equal(rc({ urunler: [['A', 1, 'adet', 100], ['Hediye', 1, 'adet', 0]] })[0].total, 10000));
test('fislerdeki null açık mesaj verir', () => assert.throws(() => parseReceipts('{"fisler":[null]}', T), { message: /fiş/i }));
test('yarım kalan ikinci fiş sessizce kaybolmaz', () => { const a = JSON.stringify({ fisler: [{ magaza: 'A', toplam: 5 }] }), f = a + '\n' + a.slice(0, 25); assert.throws(() => parseReceipts(f, T)); });
test('bozuk uzun metin arayüzü kilitlemez', () => { const t = performance.now(); assert.throws(() => parseReceipts('{'.repeat(10000), T)); assert.ok(performance.now() - t < 200); });
test('birim nesne adıyla kandırılamaz', () => assert.throws(() => rc({ urunler: [['A', 1, '__proto__', 100]] })));
test('okunan indirim sayı değilse durur', () => assert.throws(() => rc({ indirim: 'yirmi' })));
test('fişteki kart adı doğru hesaba gider', () => {
  const s = base(), [r] = rc({}); const acc = (payment: string) => receiptDraft(s, { ...r, payment }, T, 'z').tx.accountId;
  assert.equal(acc('Ziraat kredi kartı'), 'k'); assert.equal(acc('QNB sanal'), 'v'); assert.equal(acc('QNB Kredi Kartı'), 'q'); assert.equal(acc('Setcard'), 'm');
});

/* ---------- kategori ---------- */
test('kategori kelimeleri başka kelimenin içinde yakalanmaz', () => {
  const s = base(), not: [string, string][] = [['PROFILE BERBER', 'Market'], ['TAKSITLI ALISVERIS', 'Ulaşım'], ['OGSAN MAKINA', 'Ulaşım'], ['THYSSEN ASANSOR', 'Ulaşım'], ['UCRETSIZ KARGO', 'Vergi ve ücret'], ['VAKFIKEBIR EKMEK', 'Bağış'], ['MAVI SEHIR BALIKCISI', 'Giyim'], ['TOTAL GIYIM', 'Ulaşım'], ['ERIKLI SU', 'Faturalar'], ['VATAN KASABI', 'Ev ve eşya']];
  assert.deepEqual(not.filter(([t, c]) => guessCategory(s, t) === c).map(([t]) => t), []);
  assert.equal(typeof guessCategory(s, 'constructor'), 'string');
});
