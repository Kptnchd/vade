const p2 = (n: number) => String(n).padStart(2, '0');
export const iso = (y: number, m: number, d: number) => `${y}-${p2(m)}-${p2(d)}`;
export const todayIso = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
export const monthOf = (d: string) => d.slice(0, 7);
export const dayOf = (d: string) => Number(d.slice(8, 10));
export const daysIn = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); };
/** Ayda olmayan gün (31 gibi) ayın son gününe çekilir. */
export const dateIn = (month: string, day: number) => `${month}-${p2(Math.min(day, daysIn(month)))}`;
export const addMonths = (month: string, n: number) => { const [y, m] = month.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${p2((t % 12) + 1)}`; };
export const addDays = (d: string, n: number) => { const [y, m, dd] = d.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, dd + n)); return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
export const diffDays = (a: string, b: string) => { const u = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((u(b) - u(a)) / 864e5); };
export const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number(s.slice(5, 7)) >= 1 && Number(s.slice(5, 7)) <= 12 && dayOf(s) >= 1 && dayOf(s) <= daysIn(monthOf(s));
export const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export const monthName = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
export const monthShort = (m: string) => monthName(m).slice(0, 3);
export const monthLabel = (m: string) => `${monthName(m)} ${m.slice(0, 4)}`;
export const dateLabel = (d: string) => `${dayOf(d)} ${monthName(monthOf(d))}`;
