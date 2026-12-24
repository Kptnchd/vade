import { toKurus } from './number.ts';

/** PDF'ten gelen metin parçası: sol alt köşe ve genişlik, punto cinsinden. */
export interface TextItem { x: number; y: number; w: number; str: string }
export interface Line { name: string; net: number }
export interface Check { id: string; label: string; ok: boolean; diff: number }
export interface Payslip {
  period: string; // YYYY-MM
  calcDate: string; // YYYY-MM-DD
  baseNet: number;
  overtime: { weekendHours: number; weekdayHours: number; otherHours: number; net: number };
  extras: Line[];
  privateDeductions: Line[];
  legalDeductions: number;
  incomeTax: number;
  taxBase: number;
  taxBaseYtd: number;
  netPaid: number;
  checks: Check[];
  /** Bütün denetimler tuttuysa true. False ise kayıt onaysız yapılmamalı. */
  verified: boolean;
}
export class PayslipError extends Error {}

/** Tutarların tamamı kuruş, tam sayıdır. T.C. kimlik no, sicil no ve ad okunmaz ve döndürülmez. */
export function parsePayslip(input: TextItem[]): Payslip {
  const items = input.filter((i) => i.str.trim()).map((i) => ({ ...i, str: i.str.trim() }));
  const near = (a: number, b: number) => Math.abs(a - b) <= 3;
  const need = <T,>(v: T | null | undefined, what: string): T => {
    if (v === null || v === undefined) throw new PayslipError(`Bordroda bulunamadı: ${what}`);
    return v;
  };
  const head = (s: string) => need(items.find((i) => i.str === s), s);
  const mid = (i: TextItem) => i.x + i.w / 2;

  const pm = need(items.map((i) => /^(\d{4})\s*\/\s*(\d{1,2})$/.exec(i.str)).find(Boolean), 'dönem');
  const month = Number(pm[2]);
  if (month < 1 || month > 12) throw new PayslipError('Dönem geçersiz');
  const period = `${pm[1]}-${pm[2].padStart(2, '0')}`;
  const top = need(items.find((i) => i.str.startsWith('Bordro Hesap')), 'hesap tarihi');
  const dm = need(items.filter((i) => i.x > top.x + top.w - 2 && i.y <= top.y + 3).sort((a, b) => b.y - a.y)
    .map((i) => /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(i.str)).find(Boolean), 'hesap tarihi');

  // Çalışma tablosu: her değer, ortası en yakın olan sütun başlığına aittir.
  const cols = ['Normal', 'Hftl. Tatil', 'Gnl. Tatil', 'Rapor', 'Yıllık', 'Ücretsiz İzin', 'Hft. Sonu', 'Hft. İçi', 'Diğer'];
  const headY = head('Hft. Sonu').y;
  const headers = cols.map((c) => need(items.find((i) => i.str === c && near(i.y, headY)), c));
  const row = (label: string) => {
    const l = need(items.find((i) => i.str === label && i.y < headY && i.y > headY - 80), label);
    const cells = items.filter((i) => near(i.y, l.y) && i.x > l.x + l.w);
    return cols.map((_, k) => cells.find((v) => headers.every((h) => Math.abs(mid(v) - mid(headers[k])) <= Math.abs(mid(v) - mid(h))))?.str ?? '0'); // boş hücre sıfırdır, eksik tutarı denetim yakalar
  };
  const hours = row('Genel Toplam').slice(6).map((s) => need(/^\d+:\d{2}$/.test(s) ? Number(s.split(':')[0]) + Number(s.split(':')[1]) / 60 : /^\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : null, 'mesai saati'));
  const net = row('Net').map((s) => need(toKurus(s), 'net tutar'));
  const baseNet = net.slice(0, 6).reduce((a, b) => a + b, 0);
  const otNet = net.slice(6).reduce((a, b) => a + b, 0);

  /** İsmi birkaç satıra bölünebilen liste: satırlar tutara göre ayrılır, araya düşen metin üstteki isme eklenir. */
  const list = (x0: number, x1: number, amountX0: number, amountX1: number, yTop: number, yBottom: number): Line[] => {
    const inside = items.filter((i) => i.y < yTop - 3 && i.y > yBottom);
    const amounts = inside.filter((i) => i.x >= amountX0 && i.x < amountX1).sort((a, b) => b.y - a.y);
    const names = inside.filter((i) => i.x >= x0 && i.x < x1).sort((a, b) => b.y - a.y);
    return amounts.map((a, k) => {
      const next = amounts[k + 1]?.y ?? -Infinity;
      const name = names.filter((n) => n.y <= a.y + 3 && n.y > next + 3).map((n) => n.str).join(' ');
      if (!name) throw new PayslipError('İsimsiz kalem bulundu');
      return { name, net: need(toKurus(a.str), `${name} tutarı`) };
    });
  };
  const legal = head('Yasal Kesintiler - I');
  const priv = need(items.find((i) => /^Özel Kes/.test(i.str)), 'özel kesintiler');
  const ek = need(items.find((i) => i.str.startsWith('Ek Gelir')), 'ek gelir başlığı');
  const colNet = need(items.find((i) => i.str === 'Net' && near(i.y, ek.y)), 'ek gelir net sütunu');
  const colGross = need(items.find((i) => i.str === 'Brüt' && near(i.y, ek.y)), 'ek gelir brüt sütunu');
  const split = (mid(colNet) + mid(colGross)) / 2;
  const extras = list(head('Genel Toplam').x - 5, colNet.x - 20, colNet.x - 20, split, ek.y, -Infinity);

  const summary = (label: string) => {
    const l = head(label);
    const v = items.filter((i) => near(i.y, l.y) && i.x > l.x + l.w && i.x < priv.x - 20).sort((a, b) => a.x - b.x)[0];
    return need(v && toKurus(v.str), label);
  };
  const footer = need(items.find((i) => i.str === 'İşletme Bilgileri'), 'işletme bilgileri');
  const legalValueX = need(items.find((i) => near(i.y, head('Net Ödenen').y) && i.x > head('Net Ödenen').x + 50), 'net ödenen').x;
  const privX0 = legalValueX + 55;
  const privateDeductions = list(privX0, mid(priv) + 20, mid(priv) + 20, Infinity, priv.y, footer.y);

  // Vergi bölümü: "Damga" satırından yukarı doğru okunur.
  const damga = head('Damga');
  const label = (s: string, above: number) => need(items.filter((i) => i.str === s && near(i.x, damga.x) && i.y > above).sort((a, b) => a.y - b.y)[0], s);
  const valueAt = (y: number, what: string) => need(toKurus(items.find((i) => near(i.y, y) && near(i.x, legalValueX))?.str ?? ''), what);
  const vergi = label('Vergi', damga.y);
  const matrah = label('Matrah', vergi.y);
  const ytd = label('Yıl İçi', damga.y);

  const totalEarnings = summary('Kazanç Toplamı');
  const legalDeductions = summary('Yasal Ks. Top.');
  const privTotal = summary('Özel Ks. Top.');
  const allDeductions = summary('Kesintiler Toplamı I + II');
  const netPaid = summary('Net Ödenen');
  const exemptions = summary('Gelir Vergisi İstisnası') + summary('Damga Vergisi İstisnası');
  const sum = (l: Line[]) => l.reduce((a, b) => a + b.net, 0);

  const check = (id: string, text: string, got: number, want: number): Check => ({ id, label: text, diff: got - want, ok: Math.abs(got - want) <= 2 });
  const checks = [
    check('net', 'Net kalemler, özel kesintiler düşülünce ödenen tutarı veriyor', baseNet + otNet + sum(extras) - sum(privateDeductions), netPaid),
    check('gross', 'Brüt kazançtan kesintiler düşülünce ödenen tutar çıkıyor', totalEarnings - allDeductions + exemptions, netPaid),
    check('private', 'Özel kesinti kalemleri toplama eşit', sum(privateDeductions), privTotal),
    check('deductions', 'Yasal ve özel kesintiler genel toplama eşit', legalDeductions + privTotal, allDeductions),
  ];
  return {
    period, calcDate: `${dm[3]}-${dm[2]}-${dm[1]}`, baseNet,
    overtime: { weekendHours: hours[0], weekdayHours: hours[1], otherHours: hours[2], net: otNet },
    extras, privateDeductions, legalDeductions,
    incomeTax: valueAt(vergi.y, 'gelir vergisi'), taxBase: valueAt(matrah.y, 'vergi matrahı'), taxBaseYtd: valueAt(ytd.y, 'yıl içi matrah'),
    netPaid, checks, verified: checks.every((c) => c.ok),
  };
}
