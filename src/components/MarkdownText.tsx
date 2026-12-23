import React from 'react';

interface MarkdownTextProps {
  text: string;
}

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Match inline code (`...`), bold (**...**), or https:// links without dangerouslySetInnerHTML.
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|https?:\/\/[^\s<>()]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      nodes.push(
        <code key={`${keyPrefix}-c-${idx}`} className="md-inline-code">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**') && token.length >= 4) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx}`}>{token.slice(2, -2)}</strong>
      );
    } else if (/^https?:\/\//.test(token)) {
      const trailingPunct = token.match(/[.,;:!?]+$/)?.[0] ?? '';
      const cleanUrl = trailingPunct ? token.slice(0, -trailingPunct.length) : token;
      nodes.push(
        <a
          key={`${keyPrefix}-a-${idx}`}
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="md-link"
        >
          {cleanUrl}
        </a>
      );
      if (trailingPunct) {
        nodes.push(trailingPunct);
      }
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
    idx += 1;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

export const MarkdownText: React.FC<MarkdownTextProps> = ({ text }) => {
  const blocks: React.ReactNode[] = [];
  const fenceSplit = text.split(/(```[\s\S]*?```)/g);

  fenceSplit.forEach((segment, segIdx) => {
    if (segment.startsWith('```') && segment.endsWith('```')) {
      const inner = segment.slice(3, -3);
      const newlineIdx = inner.indexOf('\n');
      const lang =
        newlineIdx !== -1 && /^[a-z0-9_+-]+$/i.test(inner.slice(0, newlineIdx).trim())
          ? inner.slice(0, newlineIdx).trim()
          : '';
      const code = lang ? inner.slice(newlineIdx + 1) : inner.replace(/^\n/, '');
      blocks.push(
        <pre key={`code-${segIdx}`} className="md-code-block">
          {lang ? <span className="md-code-lang">{lang}</span> : null}
          <code>{code}</code>
        </pre>
      );
      return;
    }

    const lines = segment.split('\n');
    let listItems: string[] = [];
    let ordered = false;
    let paragraphLines: string[] = [];

    const flushParagraph = (key: string) => {
      if (paragraphLines.length === 0) return;
      const content = paragraphLines.join('\n');
      blocks.push(
        <p key={key} className="md-paragraph">
          {paragraphLines.map((ln, i) => (
            <React.Fragment key={`${key}-ln-${i}`}>
              {i > 0 ? <br /> : null}
              {renderInline(ln, `${key}-${i}`)}
            </React.Fragment>
          ))}
        </p>
      );
      paragraphLines = [];
      void content;
    };

    const flushList = (key: string) => {
      if (listItems.length === 0) return;
      const items = listItems.map((item, i) => (
        <li key={`${key}-li-${i}`}>{renderInline(item, `${key}-li-${i}`)}</li>
      ));
      blocks.push(
        ordered ? (
          <ol key={key} className="md-list">
            {items}
          </ol>
        ) : (
          <ul key={key} className="md-list">
            {items}
          </ul>
        )
      );
      listItems = [];
    };

    lines.forEach((rawLine, lineIdx) => {
      const line = rawLine.trimEnd();
      const trimmed = line.trim();
      const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
      const numMatch = trimmed.match(/^\d+\.\s+(.+)$/);

      if (trimmed.length === 0) {
        flushParagraph(`p-${segIdx}-${lineIdx}`);
        flushList(`l-${segIdx}-${lineIdx}`);
      } else if (bulletMatch) {
        flushParagraph(`p-${segIdx}-${lineIdx}`);
        if (listItems.length > 0 && ordered) {
          flushList(`l-${segIdx}-${lineIdx}`);
        }
        ordered = false;
        listItems.push(bulletMatch[1]);
      } else if (numMatch) {
        flushParagraph(`p-${segIdx}-${lineIdx}`);
        if (listItems.length > 0 && !ordered) {
          flushList(`l-${segIdx}-${lineIdx}`);
        }
        ordered = true;
        listItems.push(numMatch[1]);
      } else if (/^#{1,3}\s+/.test(trimmed)) {
        flushParagraph(`p-${segIdx}-${lineIdx}`);
        flushList(`l-${segIdx}-${lineIdx}`);
        blocks.push(
          <h4 key={`h-${segIdx}-${lineIdx}`} className="md-heading">
            {renderInline(trimmed.replace(/^#{1,3}\s+/, ''), `h-${segIdx}-${lineIdx}`)}
          </h4>
        );
      } else {
        flushList(`l-${segIdx}-${lineIdx}`);
        paragraphLines.push(trimmed);
      }
    });

    flushParagraph(`p-end-${segIdx}`);
    flushList(`l-end-${segIdx}`);
  });

  return <div className="md-root">{blocks}</div>;
};
