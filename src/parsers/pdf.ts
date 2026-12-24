import type { TextItem } from './payslip.ts';
/** PDF metnini cihazda okur, dosya hiçbir yere gönderilmez. */
export async function readPdf(data: ArrayBuffer, password?: string): Promise<TextItem[][]> {
  const [lib, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.mjs' as string)]);
  (globalThis as any).pdfjsWorker = worker;
  const doc = await lib.getDocument({ data: new Uint8Array(data), password, verbosity: 0 }).promise;
  if (doc.numPages > 300) throw new Error('çok uzun');
  const pages: TextItem[][] = [];
  for (let n = 1; n <= doc.numPages; n++) pages.push((await (await doc.getPage(n)).getTextContent()).items.flatMap((i: any) => ('str' in i ? [{ x: i.transform[4], y: i.transform[5], w: i.width, str: i.str }] : [])));
  return pages;
}
