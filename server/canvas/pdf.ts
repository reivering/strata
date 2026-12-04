/** Tiny dependency-free PDF writer: wraps plain text onto A4 pages using the built-in Helvetica font. */

const escapePdf = (s: string) =>
  s
    .replace(/[^\x20-\x7e]/g, (ch) => (ch === '’' || ch === '‘' ? "'" : ch === '“' || ch === '”' ? '"' : ' '))
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\t/g, '  ');
    if (!line.trim()) {
      out.push('');
      continue;
    }
    let cur = '';
    for (const word of line.split(/\s+/)) {
      if ((cur + ' ' + word).trim().length > max) {
        if (cur) out.push(cur);
        cur = word.length > max ? word.slice(0, max) : word;
      } else cur = (cur + ' ' + word).trim();
    }
    if (cur) out.push(cur);
  }
  return out;
}

export function textToPdf(title: string, body: string): Buffer {
  const lines = wrap(body.replace(/^#+\s*/gm, ''), 92);
  const perPage = 52;
  const pages: string[][] = [];
  for (let i = 0; i < Math.max(1, lines.length); i += perPage) pages.push(lines.slice(i, i + perPage));

  const objects: string[] = [];
  const add = (s: string) => {
    objects.push(s);
    return objects.length;
  };
  const catalogId = add('');
  const pagesId = add('');
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const boldId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pageIds: number[] = [];
  pages.forEach((pageLines, idx) => {
    let stream = 'BT\n';
    let y = 800;
    if (idx === 0) {
      stream += `/F2 16 Tf 56 ${y} Td (${escapePdf(title)}) Tj\n`;
      y -= 30;
      stream += `/F1 10 Tf 0 -30 Td\n`;
    } else {
      stream += `/F1 10 Tf 56 ${y} Td\n`;
    }
    for (const l of pageLines) stream += `(${escapePdf(l)}) Tj 0 -14 Td\n`;
    stream += 'ET';
    const contentId = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    pageIds.push(
      add(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R /F2 ${boldId} 0 R >> >> /Contents ${contentId} 0 R >>`
      )
    );
  });
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
