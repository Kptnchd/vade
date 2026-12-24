/** Dosyayı kaydeder. Tarayıcı izin vermezse 'copy' döner, metin ekranda gösterilir. */
export async function saveFile(name: string, data: string, type: string): Promise<'saved' | 'copy' | 'cancel'> {
  const claude = (window as any).claude;
  if (claude?.use) {
    const d = await Promise.race([claude.use('downloads'), new Promise((r) => setTimeout(() => r(null), 4000))]) as any;
    if (!d) return 'copy';
    try { await d.save({ filename: name, data: new Blob([data], { type }) }); return 'saved'; } catch (e: any) { return /cancel|declin|denied/i.test(`${e?.code} ${e?.message}`) ? 'cancel' : 'copy'; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000); return 'saved';
}
