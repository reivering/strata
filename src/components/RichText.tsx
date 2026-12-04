import React from 'react';

/** Inline spans: **bold**, `code`. */
function inline(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    out.push(
      tok.startsWith('**') ? (
        <strong key={`${keyBase}-${i++}`} className="font-medium text-primary">
          {tok.slice(2, -2)}
        </strong>
      ) : (
        <code key={`${keyBase}-${i++}`} className="px-1 rounded-[4px] bg-subtle font-mono text-[12.5px] text-primary">
          {tok.slice(1, -1)}
        </code>
      )
    );
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * Light Markdown for agent replies: headings, bullet and numbered lists, fenced code, bold and
 * inline code. Anything else stays plain text, so nothing is ever injected as HTML.
 */
export const RichText: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let code: string[] | null = null;
  let para: string[] = [];
  const flush = () => {
    if (para.length) {
      blocks.push(<p key={`p-${blocks.length}`}>{inline(para.join(' '), `p${blocks.length}`)}</p>);
      para = [];
    }
  };
  lines.forEach((line, idx) => {
    if (line.trim().startsWith('```')) {
      if (code) {
        blocks.push(
          <pre key={`c-${idx}`} className="p-3 rounded-[8px] bg-canvas border border-hairline font-mono text-[12px] text-secondary overflow-x-auto whitespace-pre">
            {code.join('\n')}
          </pre>
        );
        code = null;
      } else {
        flush();
        code = [];
      }
      return;
    }
    if (code) {
      code.push(line);
      return;
    }
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    const bullet = line.match(/^\s*(?:[-*]|\d+[.)])\s+(.*)$/);
    if (!line.trim()) flush();
    else if (heading) {
      flush();
      blocks.push(
        <div key={`h-${idx}`} className="font-medium text-primary">
          {inline(heading[1], `h${idx}`)}
        </div>
      );
    } else if (bullet) {
      flush();
      blocks.push(
        <div key={`b-${idx}`} className="flex gap-2 pl-1">
          <span className="text-muted select-none">{/^\s*\d/.test(line) ? line.trim().match(/^\d+/)?.[0] + '.' : '·'}</span>
          <span className="min-w-0">{inline(bullet[1], `b${idx}`)}</span>
        </div>
      );
    } else para.push(line.trim());
  });
  if (code) para.push(...(code as string[]));
  flush();
  return <div className="space-y-2">{blocks}</div>;
};
