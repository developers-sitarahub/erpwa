import { Fragment, type ReactNode } from "react";
import { LINK_PATTERN, toHref } from "@/lib/messageLinks";

// Links and blanks such as {{first_name}} are kept whole, so symbols inside
// them don't count. Symbols only count at the edge of a word, as in WhatsApp.
// \x60 is a backtick.
const INLINE = new RegExp(
  String.raw`\x60([^\x60\n]+)\x60|(${LINK_PATTERN}|\{\{[^{}]*\}\})|(?<![\p{L}\p{N}])([*_~])(?=\S)(.*?\S)\3(?![\p{L}\p{N}])`,
  "gu",
);

const TAGS = { "*": "strong", _: "em", "~": "s" } as const;

function renderInline(text: string, hasLinks: boolean): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, code, literal, mark, inner] = match;
    if (match.index > last) nodes.push(text.slice(last, match.index));
    last = match.index + whole.length;

    if (code !== undefined) {
      nodes.push(
        <code
          key={match.index}
          className="rounded bg-black/10 px-1 font-mono text-[0.92em] dark:bg-white/15"
        >
          {code}
        </code>,
      );
    } else if (literal !== undefined) {
      nodes.push(
        hasLinks && !literal.startsWith("{{") ? (
          <a
            key={match.index}
            href={toHref(literal)}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-blue-700 hover:underline dark:text-[#53bdeb]"
          >
            {literal}
          </a>
        ) : (
          literal
        ),
      );
    } else {
      const Tag = TAGS[mark as keyof typeof TAGS];
      nodes.push(<Tag key={match.index}>{renderInline(inner, hasLinks)}</Tag>);
    }
  }
  nodes.push(text.slice(last));
  return nodes;
}

function renderLines(text: string, hasLinks: boolean): ReactNode[] {
  const nodes: ReactNode[] = [];
  let plain: string[] = [];

  const flush = (isBeforeBlock: boolean) => {
    if (!plain.length) return;
    // A line break right before a block isn't shown, so an empty line needs two
    const isEmptyLine = isBeforeBlock && !plain[plain.length - 1];
    nodes.push(
      <Fragment key={nodes.length}>
        {renderInline(plain.join("\n") + (isEmptyLine ? "\n" : ""), hasLinks)}
      </Fragment>,
    );
    plain = [];
  };

  for (const line of text.split("\n")) {
    const item = line.match(/^([*-]|\d+\.) (.*\S.*)$/);
    const quote = line.match(/^> (.*\S.*)$/);
    if (!item && !quote) {
      plain.push(line);
      continue;
    }
    flush(true);
    nodes.push(
      item ? (
        <span key={nodes.length} className="flex gap-1.5 pl-1">
          <span className="shrink-0">{/\d/.test(item[1]) ? item[1] : "•"}</span>
          <span className="min-w-0">{renderInline(item[2], hasLinks)}</span>
        </span>
      ) : (
        <span
          key={nodes.length}
          className="my-0.5 block border-l-[3px] border-current/30 pl-2 opacity-80"
        >
          {renderInline(quote![1], hasLinks)}
        </span>
      ),
    );
  }
  flush(false);
  return nodes;
}

/** Whether any of the text is shown differently from how it was typed. */
export const hasFormatting = (text: string) =>
  /```[\s\S]+?```|^(?:[*-]|\d+\.|>) .*\S/m.test(text) ||
  Array.from(text.matchAll(INLINE)).some((match) => match[1] || match[3]);

interface Props {
  text?: string | null;
  /** For one-line places such as the chat list: no lists or quotes. */
  singleLine?: boolean;
  /** Makes web links clickable. Leave out inside buttons. */
  hasLinks?: boolean;
}

/** Shows text the way WhatsApp does. Its parent needs whitespace-pre-wrap. */
export default function WhatsAppText({
  text,
  singleLine,
  hasLinks = false,
}: Props) {
  // Every second part was between ```
  return (text || "").split(/```([\s\S]+?)```/).map((part, i) => {
    if (i % 2) {
      return (
        <code key={i} className="font-mono text-[0.92em]">
          {part}
        </code>
      );
    }
    return (
      <Fragment key={i}>
        {singleLine ? renderInline(part, hasLinks) : renderLines(part, hasLinks)}
      </Fragment>
    );
  });
}
