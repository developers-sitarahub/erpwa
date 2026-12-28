interface Style {
  bold: boolean;
  italic: boolean;
  strike: boolean;
  code: boolean;
  /** Spaces and line breaks count, as in <pre>. */
  keepSpace: boolean;
}

type Run = Style & { text: string };

interface Line {
  prefix: string;
  runs: Run[];
}

const BLOCKS =
  /^(address|article|aside|blockquote|dd|div|dl|dt|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|ul)$/;
/** Blocks that a web page shows with an empty line around them. */
const SPACED = /^(blockquote|h[1-6]|hr|ol|p|pre|ul)$/;
const SKIPPED = /^(head|script|style|template|title)$/;
const WORD = /[\p{L}\p{N}]/u;

function getStyle(el: HTMLElement, tag: string, parent: Style): Style {
  const { fontWeight, fontStyle, textDecoration, textDecorationLine, whiteSpace } =
    el.style;
  const style = { ...parent };
  if (/^(b|strong|h[1-6])$/.test(tag)) style.bold = true;
  if (/^(i|em)$/.test(tag)) style.italic = true;
  if (/^(s|del|strike)$/.test(tag)) style.strike = true;
  if (/^(code|kbd|samp)$/.test(tag)) style.code = true;
  if (tag === "pre") style.keepSpace = true;
  // Google Docs puts everything in a <b> that isn't bold
  if (fontWeight) style.bold = /^bold/.test(fontWeight) || Number(fontWeight) >= 600;
  if (fontStyle) style.italic = fontStyle !== "normal";
  if (/line-through/.test(textDecorationLine || textDecoration)) style.strike = true;
  if (whiteSpace) style.keepSpace = whiteSpace.startsWith("pre");
  return style;
}

/** Puts WhatsApp's symbols around the text, where WhatsApp would accept them. */
function renderLine({ prefix, runs }: Line) {
  const merged: Run[] = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    const isSame =
      last &&
      (["bold", "italic", "strike", "code"] as const).every((k) => last[k] === run[k]);
    if (isSame) last.text += run.text;
    else merged.push({ ...run });
  }

  const text = merged
    .map((run, i) => {
      const [, before, inner, after] = run.text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
      const marks = run.code
        ? "`"
        : `${run.bold ? "*" : ""}${run.italic ? "_" : ""}${run.strike ? "~" : ""}`;
      const previous = before || merged[i - 1]?.text.slice(-1) || "";
      const next = after || merged[i + 1]?.text[0] || "";
      // Symbols in the middle of a word would be shown as they are
      if (!inner || !marks || WORD.test(previous) || WORD.test(next)) return run.text;
      return before + marks + inner + [...marks].reverse().join("") + after;
    })
    .join("")
    .trimEnd();
  return { text: text && prefix + text, isFormatted: !!text && (!!prefix || text !== merged.map((r) => r.text).join("").trimEnd()) };
}

/**
 * Turns copied text with formatting into WhatsApp's own: *bold*, _italic_,
 * ~strikethrough~, lists and quotes. Null when plain text is just as good.
 */
export function htmlToWhatsApp(html: string, plain: string): string | null {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  if (body.querySelector("table")) return null;

  const lines: Line[] = [];
  let line: Line = { prefix: "", runs: [] };
  let needsGap = false;

  const endLine = () => {
    lines.push(line);
    line = { prefix: "", runs: [] };
  };
  const endBlock = () => {
    if (line.runs.length) endLine();
  };
  const addText = (text: string, style: Style) => {
    if (needsGap) {
      if (lines.length && lines[lines.length - 1].runs.length) {
        lines.push({ prefix: "", runs: [] });
      }
      needsGap = false;
    }
    line.runs.push({ ...style, text: text.replace(/\u00a0/g, " ") });
  };

  const walk = (node: Node, parent: Style, isInList: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue || "";
      if (parent.keepSpace) {
        text.split(/\r?\n/).forEach((part, i) => {
          if (i) endLine();
          if (part) addText(part, parent);
        });
        return;
      }
      let collapsed = text.replace(/[ \t\r\n\f]+/g, " ");
      const last = line.runs[line.runs.length - 1]?.text;
      if (!last || last.endsWith(" ")) collapsed = collapsed.replace(/^ /, "");
      if (collapsed) addText(collapsed, parent);
      return;
    }
    if (!(node instanceof HTMLElement)) return;

    const el = node;
    const tag = el.tagName.toLowerCase();
    if (SKIPPED.test(tag)) return;
    if (tag === "br") return endLine();

    // Word writes list items as paragraphs that start with a typed bullet
    const msoStyle = el.getAttribute("style") || "";
    if (/mso-list:\s*ignore/i.test(msoStyle)) {
      const number = el.textContent!.trim().match(/^\d+/);
      line.prefix = number ? `${number[0]}. ` : "- ";
      return;
    }

    const style = getStyle(el, tag, parent);
    if (!BLOCKS.test(tag)) {
      el.childNodes.forEach((child) => walk(child, style, isInList));
      return;
    }

    // Word and Google Docs mark paragraphs that have no space around them
    const isSpaced =
      SPACED.test(tag) && !isInList && !/^Mso/.test(el.className);
    endBlock();
    if (isSpaced && parseFloat(el.style.marginTop) !== 0) needsGap = true;

    if (tag === "li") {
      const list = el.parentElement;
      if (list?.tagName === "OL") {
        const items = Array.from(list.children).filter((c) => c.tagName === "LI");
        const start = Number(list.getAttribute("start") || 1);
        const number = Number(el.getAttribute("value")) || start + items.indexOf(el);
        line.prefix = `${number}. `;
      } else {
        line.prefix = "- ";
      }
    }

    const first = lines.length;
    if (tag === "pre") {
      const code = el.textContent!.replace(/\r/g, "").replace(/^\n|\n+$/g, "");
      code.split("\n").forEach((part, i, all) => {
        const text = `${i ? "" : "```"}${part}${i === all.length - 1 ? "```" : ""}`;
        addText(text, { ...style, bold: false, italic: false, strike: false, code: false });
        endLine();
      });
    } else {
      const isList = isInList || tag === "ul" || tag === "ol";
      el.childNodes.forEach((child) => walk(child, style, isList));
    }
    endBlock();
    if (tag === "li") line.prefix = "";
    if (tag === "blockquote") {
      lines.slice(first).forEach((quoted) => (quoted.prefix ||= "> "));
    }
    if (isSpaced && parseFloat(el.style.marginBottom) !== 0) needsGap = true;
  };

  const plainStyle = { bold: false, italic: false, strike: false, code: false, keepSpace: false };
  walk(body, plainStyle, false);
  endBlock();

  const rendered = lines.map(renderLine);
  const text = rendered.map((r) => r.text).join("\n").replace(/^\n+|\s+$/g, "");
  const isFormatted = rendered.some((r) => r.isFormatted) || text.includes("```");

  // Fewer lines means the page's layout wasn't understood
  const countLines = (value: string) => value.split("\n").filter((l) => l.trim()).length;
  return isFormatted && countLines(text) >= countLines(plain) ? text : null;
}
