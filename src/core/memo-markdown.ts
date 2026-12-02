/**
 * Pure text helpers for Markdown inside memos: when a memo needs the renderer at all, and the small source edits a
 * rendered bubble makes (ticking a task, resizing an image). Code blocks and code spans are never edited.
 */

const IMAGE_EXT = /\.(?:png|jpe?g|gif|bmp|svg|webp|avif)$/i;
const NON_IMAGE_EXT = /\.(?:pdf|md|mp3|wav|ogg|m4a|flac|webm|mp4|mov|mkv|ogv|3gp)$/i;

/** Markdown-significant syntax; text with none of it is shown as plain text without calling the renderer. */
const MARKDOWN_HINT = /[[*_`|]|~~|==|https?:|^[ \t]*(?:#|>|[-+][ \t]|\d+[.)][ \t])/m;

/** Cheap check: does this text need the Markdown renderer? */
export const needsMarkdown = (text: string): boolean => MARKDOWN_HINT.test(text);

export interface ImageEmbed {
  /** Offsets of the whole embed in the source text. */
  start: number;
  end: number;
  kind: "wiki" | "md";
  /** Wikilink: the text between the brackets. Markdown: the alt text. */
  inner: string;
}

const blank = (match: string): string => match.replace(/[^\n]/g, " ");

/** The text with code blocks and code spans blanked out (same length), so patterns never match inside them. */
export function maskCode(text: string): string {
  return text
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n {0,3}\1[`~]*[ \t]*(?=\n|$)|$)/gm, blank)
    .replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, blank);
}

/** Image embeds in source order, code ignored: `![[a.png|..]]` and `![alt](a.png)`. Other embeds (notes, PDFs, audio) are skipped. */
export function findImageEmbeds(text: string): ImageEmbed[] {
  const masked = maskCode(text);
  const out: ImageEmbed[] = [];
  const pattern = /!\[\[([^\]\n]+)\]\]|!\[([^\]\n]*)\]\(([^)\n]*)\)/g;
  for (let m = pattern.exec(masked); m; m = pattern.exec(masked)) {
    const start = m.index, end = start + m[0].length;
    if (m[1] !== undefined) {
      const target = (m[1].split("|")[0] ?? "").replace(/[#^].*$/, "").trim();
      if (IMAGE_EXT.test(target)) out.push({ start, end, kind: "wiki", inner: m[1] });
    } else {
      const url = (m[3] ?? "").trim().replace(/^<|>$/g, "").replace(/\s+"[^"]*"$/, "");
      if (!NON_IMAGE_EXT.test(url)) out.push({ start, end, kind: "md", inner: m[2] ?? "" });
    }
  }
  return out;
}

/** Does the text embed anything (image, note, PDF...)? Such a bubble may outgrow the text box's height cap. */
export const hasEmbed = (text: string): boolean => /!\[\[[^\]\n]+\]\]|!\[[^\]\n]*\]\([^)\n]*\)/.test(maskCode(text));

const isSizePart = (part: string): boolean => /^\d+(?:x\d+)?$/.test(part.trim());

/** `a|alt|100x50` -> `a|alt|W`; a size is replaced, anything else is kept and the size appended. */
function withWidth(parts: string[], width: number): string[] {
  const next = [...parts];
  const last = next.length - 1;
  if (last >= 1 && isSizePart(next[last] ?? "")) next[last] = String(width);
  else next.push(String(width));
  return next;
}

/** Rewrites the width of the `index`th image embed (0-based, code ignored). null = no such embed. */
export function setImageWidth(text: string, index: number, width: number): string | null {
  const embed = findImageEmbeds(text)[index];
  if (!embed) return null;
  const w = Math.max(1, Math.round(width));
  const source = text.slice(embed.start, embed.end);
  let replaced: string;
  if (embed.kind === "wiki") {
    replaced = `![[${withWidth(embed.inner.split("|"), w).join("|")}]]`;
  } else {
    const rest = source.slice(source.indexOf("](") + 1);
    replaced = `![${withWidth(embed.inner.split("|"), w).join("|")}]${rest}`;
  }
  return text.slice(0, embed.start) + replaced + text.slice(embed.end);
}

/** Flips the `index`th task marker (`- [ ]` / `1. [x]`, 0-based, code ignored): blank becomes `x`, anything else becomes blank. null = no such task. */
export function toggleTaskMarker(text: string, index: number): string | null {
  const masked = maskCode(text);
  const pattern = /^[ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[(.)\](?=[ \t]|$)/gm;
  let n = 0;
  for (let m = pattern.exec(masked); m; m = pattern.exec(masked)) {
    if (n++ !== index) continue;
    const at = m.index + m[0].length - 2;
    return text.slice(0, at) + (text[at] === " " ? "x" : " ") + text.slice(at + 1);
  }
  return null;
}

const MIME_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp", "image/svg+xml": "svg", "image/avif": "avif" };

/** `Pasted image YYYYMMDDHHmmss.png`, the name Obsidian itself gives a pasted image. */
export function pastedImageName(mime: string, now: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `Pasted image ${stamp}.${MIME_EXT[mime.toLowerCase()] ?? "png"}`;
}

/** Makes a generated link an embed (`![[a.png]]`, `![a](a.png)`). */
export const asEmbedLink = (link: string): string => (link.startsWith("!") ? link : `!${link}`);
