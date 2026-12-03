"use client";

import type { ReactNode } from "react";

// =============================================================================
// FormattedBrief — Clean, XSS-safe Markdown Renderer for Analyst Briefs
// =============================================================================
// Renders headings (##, ###), bullet & nested lists, numbered lists, Markdown
// tables, horizontal rules, inline **bold**, *italic*, and `code` spans into
// scannable institutional typography.

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Matches `code`, **bold**, or *italic* (non-greedy)
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code key={`c-${key++}`} className="liq-md-code liq-mono">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      const inner = token.slice(2, -2);
      const upper = inner.trim().toUpperCase();
      if (
        upper === "VERIFIED" ||
        upper === "REPORTED" ||
        upper === "ESTIMATED" ||
        upper === "UNAVAILABLE"
      ) {
        nodes.push(
          <span
            key={`t-${key++}`}
            className={`liq-md-status liq-md-status-${upper.toLowerCase()} liq-mono`}
          >
            {upper}
          </span>,
        );
      } else {
        nodes.push(
          <strong key={`b-${key++}`} className="liq-md-strong">
            {renderInline(inner)}
          </strong>,
        );
      }
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(<em key={`i-${key++}`}>{token.slice(1, -1)}</em>);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

interface BulletItem {
  text: string;
  children: string[];
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]*$/.test(line.trim());
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function FormattedBrief({ content }: { content: string }) {
  const safeContent = typeof content === "string" ? content : "";
  const lines = safeContent.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const rawLine = lines[i] ?? "";
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${blockKey++}`} className="liq-md-hr" />);
      i++;
      continue;
    }

    // Headings (#, ##, ###, ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch && headingMatch[1] && headingMatch[2]) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim();
      blocks.push(
        <div
          key={`h-${blockKey++}`}
          className={level <= 2 ? "liq-md-h2" : "liq-md-h3"}
          role="heading"
          aria-level={Math.min(level + 2, 6)}
        >
          {renderInline(headingText)}
        </div>,
      );
      i++;
      continue;
    }

    // Markdown table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1] ?? "")
    ) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").trim().includes("|")) {
        rows.push(splitTableRow(lines[i] ?? ""));
        i++;
      }
      blocks.push(
        <div key={`tbl-${blockKey++}`} className="liq-md-table-wrap">
          <table className="liq-md-table">
            <thead>
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi}>{renderInline(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => (
                    <td key={ci}>{renderInline(r[ci] ?? "")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Unordered list (-, *, •) with optional 1-level indented sub-bullets
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: BulletItem[] = [];
      while (i < lines.length) {
        const curRaw = lines[i] ?? "";
        const curTrim = curRaw.trim();
        if (!curTrim) {
          i++;
          break;
        }
        const indentMatch = curRaw.match(/^(\s*)[-*•]\s+(.+)$/);
        if (!indentMatch || indentMatch[1] === undefined || !indentMatch[2]) break;
        const indentLen = indentMatch[1].length;
        const itemText = indentMatch[2].trim();
        const prevItem = items[items.length - 1];
        if (indentLen >= 2 && prevItem) {
          prevItem.children.push(itemText);
        } else {
          items.push({ text: itemText, children: [] });
        }
        i++;
      }

      blocks.push(
        <ul key={`ul-${blockKey++}`} className="liq-md-ul">
          {items.map((item, idx) => (
            <li key={idx} className="liq-md-li">
              <span>{renderInline(item.text)}</span>
              {item.children.length > 0 && (
                <ul className="liq-md-sub-ul">
                  {item.children.map((child, cIdx) => (
                    <li key={cIdx} className="liq-md-sub-li">
                      {renderInline(child)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list (1. 2. 3.)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const curTrim = (lines[i] ?? "").trim();
        const numMatch = curTrim.match(/^\d+\.\s+(.+)$/);
        if (!numMatch || !numMatch[1]) break;
        items.push(numMatch[1].trim());
        i++;
      }
      blocks.push(
        <ol key={`ol-${blockKey++}`} className="liq-md-ol">
          {items.map((item, idx) => (
            <li key={idx} className="liq-md-li">
              {renderInline(item)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph (coalesce consecutive plain lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const nextRaw = lines[i] ?? "";
      const nextTrim = nextRaw.trim();
      if (
        !nextTrim ||
        /^(#{1,4}\s+|[-*•]\s+|\d+\.\s+|-{3,}|\*{3,})/.test(nextTrim) ||
        (nextTrim.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(nextTrim);
      i++;
    }

    blocks.push(
      <p key={`p-${blockKey++}`} className="liq-md-p">
        {renderInline(paraLines.join(" "))}
      </p>,
    );
  }

  return <div className="liq-md-body">{blocks}</div>;
}
