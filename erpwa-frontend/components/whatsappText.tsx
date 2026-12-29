import { Fragment, type ReactNode } from "react";
import { splitEmojis } from "@/lib/emoji";
import { LINK_PATTERN, toHref } from "@/lib/messageLinks";

// Links and blanks such as {{first_name}} are kept whole, so symbols inside
// them don't count. Symbols only count at the edge of a word, as in WhatsApp.
// \x60 is a backtick.
const INLINE = new RegExp(
  String.raw`\x60([^\x60\n]+)\x60|(${LINK_PATTERN}|\{\{[^{}]*\}\})|(?<![\p{L}\p{N}])([*_~])(?=\S)(.*?\S)\3(?![\p{L}\p{N}])`,
  "gu",
);

const TAGS = { "*": "strong", _: "em", "~": "s" } as const;

/** Emojis are hard to make out at the size of the words around them. */
const enlargeEmojis = (text: string) =>
  splitEmojis(text).map((part, i) =>
    i % 2 ? (
      <span key={i} className="align-[-0.1em] text-[1.35em] leading-none">
        {part}
      </span>
    ) : (
      part
    ),
  );

function renderInline(text: string, isMessage: boolean): ReactNode[] {
  const nodes: ReactNode[] = [];
  const addText = (part: string) =>
    nodes.push(
      isMessage ? (
        <Fragment key={`text-${nodes.length}`}>{enlargeEmojis(part)}</Fragment>
      ) : (
        part
      ),
    );
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, code, literal, mark, inner] = match;
    if (match.index > last) addText(text.slice(last, match.index));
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
        isMessage && !literal.startsWith("{{") ? (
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
      nodes.push(<Tag key={match.index}>{renderInline(inner, isMessage)}</Tag>);
    }
  }
  addText(text.slice(last));
  return nodes;
}

function renderLines(text: string, isMessage: boolean): ReactNode[] {
  const nodes: ReactNode[] = [];
  let plain: string[] = [];

  const flush = (isBeforeBlock: boolean) => {
    if (!plain.length) return;
    // A line break right before a block isn't shown, so an empty line needs two
    const isEmptyLine = isBeforeBlock && !plain[plain.length - 1];
    nodes.push(
      <Fragment key={nodes.length}>
        {renderInline(plain.join("\n") + (isEmptyLine ? "\n" : ""), isMessage)}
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
          <span className="min-w-0">{renderInline(item[2], isMessage)}</span>
        </span>
      ) : (
        <span
          key={nodes.length}
          className="my-0.5 block border-l-[3px] border-current/30 pl-2 opacity-80"
        >
          {renderInline(quote![1], isMessage)}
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
  /** For chat messages: links are clickable and emojis a little bigger. */
  isMessage?: boolean;
}

/** Shows text the way WhatsApp does. Its parent needs whitespace-pre-wrap. */
export default function WhatsAppText({
  text,
  singleLine,
  isMessage = false,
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
        {singleLine ? renderInline(part, isMessage) : renderLines(part, isMessage)}
      </Fragment>
    );
  });
}
