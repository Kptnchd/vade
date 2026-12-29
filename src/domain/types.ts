/** Bütün tutarlar kuruş cinsinden tam sayıdır. Bütün tarihler YYYY-MM-DD metnidir. */
export type AccountType = 'bank' | 'credit' | 'prepaid';
export interface Account {
  id: string; name: string; type: AccountType;
  /** Açılış tutarlarının geçerli olduğu gün. Bundan önceki işlemler bakiyeyi ve borcu etkilemez. */
  startDate: string;
  opening: number;
  /** Yalnızca kredi kartı */
  cutDay?: number; dueDay?: number; openingStatement?: number; openingPeriod?: number;
  bank?: string; /** Kart ya da hesap numarasının son dört hanesi */ no?: string[]; facts?: Fact[];
}
/** Belgede yazan gerçek: kart ekstresinin borcu ya da hesap dökümünün son bakiyesi. Hesaplar en son belgeye dayanır. */
export interface Fact { cut: string; prev: number; total: number; due?: string; min?: number; /** Aylık faiz, yüzde */ rate?: number; /** Hesap dökümünün ilk günü */ from?: string }
export type Unit = 'adet' | 'kg' | 'lt';
export interface Item { name: string; qty: number; unit: Unit; total: number }
export type Context = 'Kişisel' | 'Ev' | 'Aile' | 'İş';
export type TxKind = 'expense' | 'refund' | 'income' | 'transfer';
export interface Tx {
  id: string; date: string; kind: TxKind; accountId: string; toAccountId?: string;
  amount: number; title: string; category?: string; context?: Context;
  installments?: number;
  /** Ekstreden gelen taksitlerde ilk taksitin girdiği hesap kesim tarihi */
  firstCut?: string;
  items?: Item[]; discount?: number;
  fixed?: { id: string; month: string };
  statement?: string; // "kartId|kesim": Ödedim düğmesiyle yapılan kart ödemesi
  payslip?: string; // dönem
  /** Bu satırın yazdığı kart ekstresinin kesim tarihi */
  cut?: string;
  /** Ekstrelerde görülen taksitler: gerçek kesim tarihi ve tutarı */
  parts?: { no: number; cut: string; amount: number }[];
  /** Belgedeki izler. Aynı satır ikinci kez kaydedilmez. */
  refs?: string[]; card?: string; order?: string;
  /** Karşı hesap henüz eklenmemişse kartın son dört hanesi ya da banka adı */
  toward?: string;
  reimbursed?: boolean; // iş harcaması geri alındı
  /** Araç masrafı: tutar bu işlemin kendisidir, ayrıca sayılmaz */
  car?: { id: string; kind: CarKind; km?: number; litres?: number; /** Depo tam doldu */ full?: boolean };
  source: 'manual' | 'statement' | 'payslip' | 'fixed';
}
export type CarKind = 'Yakıt' | 'Bakım' | 'Onarım' | 'Lastik' | 'Sigorta' | 'Muayene' | 'Vergi' | 'Otopark ve geçiş' | 'Yıkama' | 'Ceza' | 'Diğer';
export type HoldingKind = 'gram' | 'ceyrek' | 'usd' | 'eur' | 'tl' | 'diger';
/** Birikim kalemi. Kurla çevrilenlerde miktar adet ya da gramdır; TL türlerinde miktar TL tutarıdır. */
export interface Holding { id: string; name: string; kind: HoldingKind; qty: number }
export interface Rate { price: number; date: string }
export const CAR_KINDS: CarKind[] = ['Yakıt', 'Bakım', 'Onarım', 'Lastik', 'Sigorta', 'Muayene', 'Vergi', 'Otopark ve geçiş', 'Yıkama', 'Ceza', 'Diğer'];
export interface Car {
  id: string; name: string; readings?: { date: string; km: number }[];
  service?: { km?: number; months?: number; lastDate?: string; lastKm?: number };
  dates?: { inspection?: string; traffic?: string; casco?: string }; mtv?: boolean;
}
export interface Fixed { id: string; name: string; amount: number; day: number; accountId: string; category: string; context: Context; startDate: string; endMonth?: string }
export interface PayslipRecord {
  period: string; calcDate: string; baseNet: number; overtimeHours: number; overtimeNet: number;
  extras: { name: string; net: number }[]; deductions: { name: string; net: number }[];
  legalDeductions: number; netPaid: number; verified: boolean;
}
export interface State {
  v: 1; accounts: Account[]; txs: Tx[]; fixed: Fixed[]; payslips: PayslipRecord[];
  rules: Record<string, string>; // satıcı → kategori
  settings: { mainAccountId?: string; mealAccountId?: string; theme?: 'light' | 'dark'; lastBackup?: string; dismissed?: string[] };
  budgets?: Record<string, number>; // kategori → aylık sınır
  shopping?: string[]; // alışveriş listesindeki ürün anahtarları
  aliases?: Record<string, string>; // birleştirilen ürün → asıl ürün
  holdings?: Holding[]; rates?: Partial<Record<HoldingKind, Rate>>;
  cars?: Car[]; carSkip?: string[]; // carSkip: araca ait olmadığı söylenen işlemler
  demo?: boolean;
}
export const emptyState = (): State => ({ v: 1, accounts: [], txs: [], fixed: [], payslips: [], rules: {}, settings: {} });
export const CATEGORIES = ['Market', 'Yeme içme', 'Faturalar', 'Kira ve aidat', 'Ulaşım', 'Sağlık', 'Giyim', 'Ev ve eşya', 'Eğitim', 'Abonelik', 'Eğlence', 'Bağış', 'İnternet alışverişi', 'Çocuk', 'Sigorta', 'Tatil ve konaklama', 'Vergi ve ücret', 'Faiz ve kart masrafı', 'Kişilere gönderilen', 'Diğer'];
export const CONTEXTS: Context[] = ['Kişisel', 'Ev', 'Aile', 'İş'];
