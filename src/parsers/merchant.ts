import { norm } from '../domain/ledger.ts';
/** Sondaki şehir adı mağaza adından ayrılır. */
const CITY = new Set('adana adiyaman afyon afyonkarahisar agri amasya ankara antalya artvin aydin balikesir bilecik bingol bitlis bolu burdur bursa canakkale cankiri corum denizli diyarbakir edirne elazig erzincan erzurum eskisehir gaziantep giresun gumushane hakkari hatay isparta mersin istanbul izmir kars kastamonu kayseri kirklareli kirsehir kocaeli konya kutahya malatya manisa kahramanmaras mardin mugla mus nevsehir nigde ordu rize sakarya samsun siirt sinop sivas tekirdag tokat trabzon tunceli sanliurfa usak van yozgat zonguldak aksaray bayburt karaman kirikkale batman sirnak bartin ardahan igdir yalova karabuk kilis osmaniye duzce yurtdisi'.split(' '));
/** Ödeme aracıları: asıl mağaza adı bölü işaretinden sonradır. */
const VIA = /^(?:iyzico|paytr(?: odeme)?|lidio|l[iİ]d[iİ]o|paycell|param|sipay|moneypay\w*(?:\s+m[iİ]?)?|n ?kolay(?: ?\d)?|yemekpay|[öo]deal\/?|qpay a\.?[sş]?\.?|halk[öo]de [öo]d|s|craftgate|masterpass|tosla|papara|hepsipay|bkm)\s*\/\s*/i;
const KNOWN: [RegExp, string][] = [[/^trendyol( pesin)?$/, 'Trendyol'], [/^migros|^migrosone/, 'Migros'], [/^(uber ?trendyolgo getir|getir\d*)\b/, 'Getir'], [/^trendyol yemek|^uber eats (yemek|trendyolgo)/, 'Uber Eats Yemek'], [/^uber eats market/, 'Uber Eats Market'], [/^yemek sepet/, 'Yemeksepeti'], [/^cicek ?sepeti/, 'Çiçeksepeti'], [/^hepsiburada/, 'Hepsiburada'], [/^su ?maticasya/, 'Sumatik'], [/^amazonprime/, 'Amazon Prime'], [/^superonline/, 'Superonline'], [/^(tv ?plus|tv mp)\b/, 'TV+'], [/^anthropic/, 'Anthropic Claude'], [/^istanbulkart|^belbim/, 'İstanbulkart']];
/** Ekstre açıklamasından mağaza adını çıkarır. city: satırın sonunda şehir sütunu varsa true. */
export function merchant(raw: string, city = false): string {
  let s = raw.replace(/\u00ad/g, '-').replace(/^20\d{6}(?=[A-Za-zÇĞİÖŞÜ])/, '').trim();
  const foreign = /\s(TR|TRTR|\d{2,}\s+TR)$/.test(s); s = s.replace(/\s+(?:\d{2,}\s+)?(?:TRTR|TR)$/, '').trim();
  const via = VIA.test(s);
  if (city || foreign || via) { const w = s.split(/\s+/); if (w.length > 1 && CITY.has(norm(w.at(-1)!))) s = w.slice(0, -1).join(' '); else if (foreign || via) s = s.replace(/(\S)[Iİ]STANBUL$/, '$1'); }
  s = s.replace(/\s*\((?:EUR|USD|GBP)[^)]*\)$/, '').replace(/^\d{7,}\s+(?=[A-ZÇĞİÖŞÜ]{3,}(?!.*(?:FATURA)))/, '').replace(/^\d{4}-?\d{4}-?(?=[A-ZÇĞİÖŞÜ])/, '').replace(VIA, '').replace(/\s+/g, ' ').replace(/[\s\-/,.]+$/, '').trim();
  const n = norm(s); return KNOWN.find(([r]) => r.test(n))?.[1] ?? (s || raw.trim());
}
