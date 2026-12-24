import { useSyncExternalStore } from 'react';
import { emptyState, type State } from './domain/types.ts';
import { salvage, validState } from './domain/validate.ts';
export { validState };
const KEY = 'vade-v1', BAD = `${KEY}-bozuk`, PREV = `${KEY}-onceki`;
let state: State = emptyState(), dropped = 0, saveFailed = false, broken: string | null = null, undoTo: State | null = null, toast = '', timer = 0;
/** Okunamayan kayıt silinmez, ayrı bir anahtara kopyalanır ve kullanıcıya bildirilir. */
try {
  const raw = localStorage.getItem(KEY);
  if (raw) { let p: unknown; try { p = JSON.parse(raw); } catch { /* bozuk */ } const s = salvage(p); if (s) state = s.state; if (!s || s.dropped) { broken = raw; dropped = s?.dropped ?? 0; try { localStorage.setItem(BAD, raw); } catch { /* yer yok */ } } }
  else broken = localStorage.getItem(BAD);
} catch { saveFailed = true; }
const snapshot = () => ({ state, saveFailed, broken, dropped, toast, canUndo: !!undoTo });
let snap = snapshot();
const subs = new Set<() => void>();
const emit = () => { snap = snapshot(); subs.forEach((f) => f()); };
function commit(next: State) { state = next; try { localStorage.setItem(KEY, JSON.stringify(state)); saveFailed = false; } catch { saveFailed = true; } }
export const closeToast = () => { toast = ''; undoTo = null; clearTimeout(timer); emit(); };
/** Değişikliği kaydeder. Mesaj verilirse 10 saniye geri alınabilir. Mesajsız ayar değişikliği bekleyen geri almayı bozmaz. */
export function update(f: (s: State) => State, message = '') {
  const before = state, next = f(state);
  // Bozuk bir kayıt asla yazılmaz.
  if (!validState(next)) { clearTimeout(timer); toast = 'Bu değişiklik kaydedilemedi, girdiğin değerleri kontrol et'; undoTo = null; timer = window.setTimeout(closeToast, 10000); emit(); return; }
  commit(next);
  if (message) { clearTimeout(timer); toast = message; undoTo = before; timer = window.setTimeout(closeToast, 10000); }
  else if (undoTo) undoTo = f(undoTo);
  emit();
}
/** Büyük silme ve geri yüklemelerden önce bütün kayıtların bir kopyası ayrıca saklanır. */
export function replaceAll(f: (s: State) => State, message: string) { try { if (state.txs.length || state.accounts.length) localStorage.setItem(PREV, JSON.stringify(state)); } catch { /* yer yok */ } update(f, message); }
export function previous(): State | null { try { const p = JSON.parse(localStorage.getItem(PREV) ?? 'null'); return validState(p) ? p : null; } catch { return null; } }
/** Silinen kayıtların cihazda kalan kopyalarını da yok eder. */
export function purge() { try { localStorage.removeItem(PREV); localStorage.removeItem(BAD); } catch { /* yoksay */ } broken = null; closeToast(); }
export function forgetBroken() { broken = null; try { localStorage.removeItem(BAD); } catch { /* yoksay */ } emit(); }
export function undo() { if (undoTo) commit(undoTo); closeToast(); }
addEventListener('storage', (e) => { if (e.key !== KEY || !e.newValue) return; try { const p = JSON.parse(e.newValue); if (validState(p)) { state = p; undoTo = null; toast = ''; emit(); } } catch { /* yoksay */ } });
export const useStore = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => snap);
