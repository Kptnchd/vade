/** Bazı bankalar Türkçe harfleri, hangi harf olduğunu yazmadan gömer. Harfler, bilinen kelimelerdeki yerinden ve genişliğinden bulunur. */
const WORDS = 'Önceki önceki Dönem dönem Özetiniz Ödeme ödeme Ödemeler Müşteri müşterimiz Açıklaması Alışveriş alışveriş Alışverişinizin Sipariş sipariş İşlem işlem İşlemin İşlemleriniz işlemlerine Teşekkür Tesekkür Karşılığı Eğitim Sağlık Ücreti ücreti Ücretler Çekim çekim Yükleme güncellenmiştir Değerli gereği içinde düzenleme üst üste ödenmeyen Ağustos Eylül Büyük Mükellefler Şişli Bankacılığı için gün göre SÖZLEŞME DEĞİŞİKLİĞİ BİLDİRİMİ İSTANBUL PEŞİN HİLAL ÇELİK ŞUBE ŞUBESİ KOÇTAŞ ŞEHZADE GEMLİK SİGORTA MAMÜLLERİ MAĞAZACILIK SAĞLIK ECZANESİ BİLGİSAYAR MEDİPOL GÜVEN DİŞ TİCARET ŞOK BURULAŞ ULAŞIM BÖREK ŞTİ ŞİRKETİ İLETİŞİM GÜZEL ENERJİ GÜNEY GÜLERYÜZ BÜFE TURİZM ÇİÇEKSEPETİ ÇARŞI ÖZEL ÜRÜN PETROLLERİ PASTANESİ GÜZELLİK MÜZİK ÇOCUK OĞLU TÜRK TÜRKİYE'.split(' ');
/** Arial genişliği → olası harfler (ilki en sık görülen) */
const BY_WIDTH: Record<number, string> = { 278: 'İ', 667: 'Ş', 778: 'ÖĞ', 722: 'ÜÇ', 500: 'şç', 556: 'öüğşç', 611: 'öüğ' };
export const isUnknown = (c: string) => c >= '\ue000' && c <= '\uf8ff';
/** widths: bilinmeyen işaret → genişlik. Dönen işlev metindeki işaretleri harfe çevirir. */
export function solveGlyphs(texts: string[], widths: Map<string, number>): (s: string) => string {
  const can = (c: string, l: string) => (BY_WIDTH[Math.round(widths.get(c) ?? 0)] ?? '').includes(l), map = new Map<string, string>(), votes = new Map<string, Map<string, number>>();
  const tokens = new Map<string, number>(); for (const t of texts) for (const w of t.split(/[\s:.,()\/*-]+/)) if ([...w].some(isUnknown)) tokens.set(w, (tokens.get(w) ?? 0) + 1);
  const byLength = new Map<number, string[]>(); for (const w of WORDS) byLength.set(w.length, [...(byLength.get(w.length) ?? []), w]);
  for (const [t] of tokens) {
    const fit = (byLength.get(t.length) ?? []).filter((w) => [...t].every((c, i) => (isUnknown(c) ? can(c, w[i]) : c === w[i])) && [...t].filter((c) => !isUnknown(c)).length >= 1);
    // Birden çok kelimeye uyuyorsa yalnızca hepsinde aynı olan harf sayılır.
    [...t].forEach((c, i) => { if (isUnknown(c) && fit.length && fit.every((w) => w[i] === fit[0][i])) { const v = votes.get(c) ?? new Map<string, number>(); v.set(fit[0][i], (v.get(fit[0][i]) ?? 0) + 1); votes.set(c, v); } });
  }
  for (const [c, v] of votes) map.set(c, [...v].sort((a, b) => b[1] - a[1])[0][0]);
  // Kalanlar: aynı genişlikte sahibi çıkmamış harf
  for (const [c, w] of widths) if (!map.has(c)) {
    // (kalın ve ince yazıda aynı harf iki kez bulunabilir, en az kullanılmış olan seçilir)
    const all = [...(BY_WIDTH[Math.round(w)] ?? '')], count = (l: string) => [...map].filter(([k, x]) => x === l && Math.round(widths.get(k) ?? 0) === Math.round(w)).length;
    map.set(c, all.sort((x, y) => count(x) - count(y))[0] ?? '');
  }
  return (s) => [...s].map((c) => (isUnknown(c) ? map.get(c) ?? '' : c)).join('');
}
