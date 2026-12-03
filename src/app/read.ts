/** A file whose text cannot be read, with the words for why (an i18n key). */
export class UnreadableFile extends Error {
  constructor(readonly key: 'rubric.wrongKind' | 'rubric.emptyWord') {
    super(key);
  }
}

/** Reads the text of a PDF, Word or plain text file inside the browser (a rubric, or a file for Kalem). Nothing is uploaded. */
export async function readText(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return readPdf(await file.arrayBuffer());
  if (name.endsWith('.docx')) return readDocx(new Uint8Array(await file.arrayBuffer()));
  if (/\.(txt|md|csv|tsv)$/.test(name) || file.type.startsWith('text/')) return file.text();
  throw new UnreadableFile('rubric.wrongKind');
}

interface Word {
  x: number;
  end: number;
  s: string;
}

async function readPdf(data: ArrayBuffer): Promise<string> {
  const pdf = await import('pdfjs-dist');
  pdf.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
  const task = pdf.getDocument({ data });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, 40); n += 1) {
    const content = await (await doc.getPage(n)).getTextContent();
    // Words on the same baseline belong to one line, read from left to right.
    const rows = new Map<number, Word[]>();
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 3);
      const key = [y, y - 1, y + 1].find((k) => rows.has(k)) ?? y;
      rows.set(key, [...(rows.get(key) ?? []), { x: item.transform[4], end: item.transform[4] + item.width, s: item.str.trim() }]);
    }
    const lines = [...rows.entries()]
      .sort((p, q) => q[0] - p[0])
      .map(([, words]) => {
        words.sort((p, q) => p.x - q.x);
        // A wide gap is the border between two columns of a table.
        return words.map((w, i) => (i === 0 ? '' : w.x - words[i - 1].end > 9 ? '\t' : ' ') + w.s).join('');
      });
    pages.push(lines.join('\n'));
  }
  await task.destroy();
  return pages.join('\n');
}

async function readDocx(bytes: Uint8Array): Promise<string> {
  const { unzipSync, strFromU8 } = await import('fflate');
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' });
  const xml = files['word/document.xml'];
  if (!xml) throw new UnreadableFile('rubric.emptyWord');
  const doc = new DOMParser().parseFromString(strFromU8(xml), 'application/xml');
  const text = (el: Element) => [...el.getElementsByTagName('w:t')].map((t) => t.textContent ?? '').join('');
  const out: string[] = [];
  // A table row is one line, so a criterion and its marks stay together.
  for (const row of doc.getElementsByTagName('w:tr')) out.push([...row.getElementsByTagName('w:tc')].map(text).join('\t'));
  for (const p of doc.getElementsByTagName('w:p')) {
    let up: Element | null = p.parentElement;
    while (up && up.tagName !== 'w:tc') up = up.parentElement;
    if (!up) out.push(text(p));
  }
  return out.join('\n');
}
