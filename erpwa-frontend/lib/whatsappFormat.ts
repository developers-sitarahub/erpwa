/** WhatsApp's own text formatting: symbols typed around text or before a line. */
export type TextFormat =
  | "bold"
  | "italic"
  | "strike"
  | "mono"
  | "code"
  | "bullets"
  | "numbers"
  | "quote";

const MARKS = {
  bold: "*",
  italic: "_",
  strike: "~",
  mono: "```",
  code: "`",
} as const;

const LINE_PREFIX = /^(?:[*-] |\d+\. |> )/;

export interface TextEdit {
  /** Replace start..end with text, then select selectStart..selectEnd. */
  start: number;
  end: number;
  text: string;
  selectStart: number;
  selectEnd: number;
}

function formatLines(
  value: string,
  start: number,
  end: number,
  format: "bullets" | "numbers" | "quote",
): TextEdit {
  const from = value.lastIndexOf("\n", start - 1) + 1;
  const next = value.indexOf("\n", end);
  const to = next === -1 ? value.length : next;
  const lines = value.slice(from, to).split("\n");

  const isOn = {
    bullets: /^[*-] /,
    numbers: /^\d+\. /,
    quote: /^> /,
  }[format];
  const filled = lines.filter((line) => line.trim());
  const remove = filled.length > 0 && filled.every((line) => isOn.test(line));

  let count = 0;
  const text = lines
    .map((line) => {
      if (!line.trim() && lines.length > 1) return line;
      const plain = line.replace(LINE_PREFIX, "");
      if (remove) return plain;
      count += 1;
      const prefix = { bullets: "- ", numbers: `${count}. `, quote: "> " };
      return prefix[format] + plain;
    })
    .join("\n");

  const caret = from + text.length;
  return {
    start: from,
    end: to,
    text,
    selectStart: start === end ? caret : from,
    selectEnd: caret,
  };
}

/** The edit that turns a format on for the selection, or off if it has it. */
export function getFormatEdit(
  value: string,
  start: number,
  end: number,
  format: TextFormat,
): TextEdit {
  if (format === "bullets" || format === "numbers" || format === "quote") {
    return formatLines(value, start, end, format);
  }
  const mark = MARKS[format];
  const size = mark.length;

  // WhatsApp ignores symbols with a space inside them, so leave spaces out
  while (start < end && /\s/.test(value[start])) start += 1;
  while (end > start && /\s/.test(value[end - 1])) end -= 1;
  const selected = value.slice(start, end);

  const isWrapped = (text: string) =>
    text.length > size * 2 && text.startsWith(mark) && text.endsWith(mark);
  // A single ` next to the selection may be part of ```
  const isMonoMark = format === "code" && value.slice(start - 3, start) === "```";

  if (
    !isMonoMark &&
    start >= size &&
    value.slice(start - size, start) === mark &&
    value.slice(end, end + size) === mark
  ) {
    return {
      start: start - size,
      end: end + size,
      text: selected,
      selectStart: start - size,
      selectEnd: end - size,
    };
  }

  // Only ``` works across lines, so format the others line by line
  const parts = format === "mono" ? [selected] : selected.split("\n");
  const filled = parts.filter((part) => part.trim());
  const remove = filled.length > 0 && filled.every((p) => isWrapped(p.trim()));
  const text = parts
    .map((part) => {
      if (!part.trim() && selected) return part;
      const [, before, body, after] = part.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
      return remove
        ? before + body.slice(size, -size) + after
        : before + mark + body + mark + after;
    })
    .join("\n");

  const isSingle = parts.length === 1 && !remove;
  return {
    start,
    end,
    text,
    selectStart: isSingle ? start + size : start,
    selectEnd: start + text.length - (isSingle ? size : 0),
  };
}

type Field = HTMLInputElement | HTMLTextAreaElement;

/** Replaces the selected text, as if it was typed. Can be undone with Ctrl+Z. */
export function insertText(field: Field, text: string) {
  field.focus();
  // Typing it in, instead of setting the value, keeps the undo history
  const isDone = text
    ? document.execCommand("insertText", false, text)
    : document.execCommand("delete");
  if (!isDone) {
    field.setRangeText(
      text,
      field.selectionStart ?? field.value.length,
      field.selectionEnd ?? field.value.length,
      "end",
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

/** Formats the selected text of a field. Can be undone with Ctrl+Z. */
export function applyFormat(field: Field, format: TextFormat) {
  const edit = getFormatEdit(
    field.value,
    field.selectionStart ?? field.value.length,
    field.selectionEnd ?? field.value.length,
    format,
  );
  field.focus();
  field.setSelectionRange(edit.start, edit.end);
  insertText(field, edit.text);
  field.setSelectionRange(edit.selectStart, edit.selectEnd);
}

/** Ctrl/Cmd+B, Ctrl/Cmd+I and Ctrl/Cmd+Shift+X, as in WhatsApp. */
export function handleFormatShortcut(e: React.KeyboardEvent<Field>) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  const format =
    !e.shiftKey && key === "b"
      ? "bold"
      : !e.shiftKey && key === "i"
        ? "italic"
        : e.shiftKey && key === "x"
          ? "strike"
          : null;
  if (!format) return;
  e.preventDefault();
  applyFormat(e.currentTarget, format);
}
