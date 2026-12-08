/**
 * Word counting for markdown prose.
 *
 * A word is a whitespace-separated token that contains at least one letter or
 * digit (any script). Hyphenated words and contractions therefore count once,
 * and stray markdown syntax (`#`, `*`, `_`, `>`, `-`, `|`) never counts. Text
 * in scripts written without spaces (Chinese, Japanese, Thai) is split into
 * words by `Intl.Segmenter`.
 *
 * Ignored entirely: YAML front matter, HTML comments (including the Scroll
 * markers), HTML tags and entities, link and image URLs, reference link
 * definitions, footnote references, code fence lines, list markers and task
 * checkboxes. Visible text is counted: link text, image alt text, and inline
 * and fenced code as written, comment and tag syntax included. A comment
 * that is not closed hides nothing, as in pandoc's output.
 *
 * CriticMarkup counts as the text reads once its changes are accepted:
 * insertions, highlighted text and a substitution's new side count;
 * deletions, a substitution's old side and comments do not.
 *
 * Block and inline structure come from markdown-it, so comments and tags are
 * taken out of raw HTML only, never out of code or of text written with
 * entities or escapes (`&lt;!--`).
 */
import MarkdownIt, { type Env, type StateBlock, type Token } from 'markdown-it';
import { type CriticMeta, criticPlugin } from './critic';

const md = new MarkdownIt({ html: true });
// Emphasis marks never hold words: left in the text, `*a*` is one word as
// `a` is. Without these rules markdown-it parses a good deal faster.
md.inline.ruler.disable(['emphasis', 'strikethrough']);
md.inline.ruler2.disable(['emphasis', 'strikethrough', 'balance_pairs']);
md.block.ruler.before('reference', 'footnote_text', footnoteDefinition);
criticPlugin(md);
// Inline markup is parsed per paragraph, and only where it can change the
// words (see `visibleText`).
md.core.ruler.disable(['inline', 'text_join']);

export function countWords(markdown: string): number {
  const text = stripFrontMatter(
    markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'),
  );
  return PLAIN_RISK.test(text)
    ? countParsed(text)
    : countTokens(plainText(text));
}

/**
 * `countWords` always through markdown-it, without the fast path for plain
 * text: what the fast path must agree with. For tests.
 */
export function countWordsParsed(markdown: string): number {
  return countParsed(
    stripFrontMatter(markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')),
  );
}

function countParsed(text: string): number {
  const env = {};
  return countTokens(visibleText(md.parse(text, env), env));
}

/**
 * What the fast path can't read the way markdown-it does: raw HTML and
 * entities, code (backticks, `~~~` fences, a line indented four spaces or a
 * tab), links and footnotes (`[`), escapes, tables, CriticMarkup (`{`), and
 * a line that starts with a number and `.` or `)` (an ordered list item, or
 * not, depending on the line above).
 */
const PLAIN_RISK = /[<&`[\\|{]|~~~|^(?: {4}|\t)|^[ \t>]*\d{1,9}[.)]/m;

/**
 * The words of markdown without anything `PLAIN_RISK` finds: only the
 * markers at the start of a line (block quote, heading, list item) go;
 * emphasis marks and rules hold no words.
 */
function plainText(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .replace(/^(?:\s*>)+/, '')
        .replace(/^\s*#{1,6}(?=\s|$)/, '')
        .replace(/^\s*[-*+](?=\s|$)/, ''),
    )
    .join('\n');
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Characters of the scripts written without spaces between words. */
const UNSPACED = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}]+/gu;

let segmenter: Intl.Segmenter | undefined;

/** Counts the words of text with markdown already taken out. */
function countTokens(text: string): number {
  let count = 0;
  for (const token of text.split(/\s+/)) {
    if (!WORD_CHAR.test(token)) {
      continue;
    }
    UNSPACED.lastIndex = 0;
    if (!UNSPACED.test(token)) {
      count++;
      continue;
    }
    // Runs of unspaced scripts by the segmenter; what is between them
    // (Latin letters, digits) as a word when it holds one.
    for (const part of token.split(
      /([\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}]+)/u,
    )) {
      UNSPACED.lastIndex = 0;
      if (UNSPACED.test(part)) {
        segmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' });
        for (const segment of segmenter.segment(part)) {
          if (segment.isWordLike) {
            count++;
          }
        }
      } else if (WORD_CHAR.test(part)) {
        count++;
      }
    }
  }
  return count;
}

/** Removes a leading `---` block closed by `---` or `...`. */
function stripFrontMatter(text: string): string {
  const match = /^---[ \t]*\n(?:[\s\S]*?\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(
    text,
  );
  return match ? text.slice(match[0].length) : text;
}

const FOOTNOTE_DEFINITION = /^\[\^[^\]\n]+\]:[ \t]*/;

/**
 * A footnote definition (`[^1]: The note.`) as a paragraph of its note, up
 * to the next blank line: markdown-it alone would read a one-word note as
 * a reference definition and drop it.
 */
function footnoteDefinition(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean,
): boolean {
  if ((state.sCount[startLine] ?? 0) - state.blkIndent >= 4) {
    return false;
  }
  const start = (state.bMarks[startLine] ?? 0) + (state.tShift[startLine] ?? 0);
  const line = state.src.slice(start, state.eMarks[startLine]);
  const marker = FOOTNOTE_DEFINITION.exec(line);
  if (!marker) {
    return false;
  }
  if (silent) {
    return true;
  }
  let next = startLine + 1;
  while (next < endLine && !state.isEmpty(next)) {
    next++;
  }
  const rest = state.getLines(startLine + 1, next, state.blkIndent, false);
  const map: [number, number] = [startLine, next];
  state.push('paragraph_open', 'p', 1).map = map;
  const inline = state.push('inline', '', 0);
  inline.content = `${line.slice(marker[0].length)}\n${rest}`.trim();
  inline.map = map;
  inline.children = [];
  state.push('paragraph_close', 'p', -1);
  state.line = next;
  return true;
}

/**
 * Inline markup that can hide or change words: HTML, entities, code, links,
 * CriticMarkup.
 */
const INLINE_RISK = /[<&`[\\{]/;

/**
 * Inline tokens for `content`, as markdown-it's own inline step makes them
 * (with `env`'s reference definitions), or the plain text when nothing in it
 * can be markup that changes the words.
 */
function inlineTokens(content: string, env: Env): Token[] {
  if (!INLINE_RISK.test(content)) {
    const text = new MarkdownIt.Token('text', '', 0);
    text.content = content;
    return [text];
  }
  const children: Token[] = [];
  md.inline.parse(content, md, env, children);
  return children;
}

/** The text a reader sees, in document order, markdown syntax taken out. */
function visibleText(tokens: Token[], env: Env): string {
  const out: string[] = [];
  tokens.forEach((token, index) => {
    switch (token.type) {
      case 'fence':
      case 'code_block':
        out.push(`\n${token.content}\n`);
        return;
      case 'html_block':
        out.push(`\n${stripHtml(token.content)}\n`);
        return;
      case 'inline': {
        // A task checkbox opens the first paragraph of a list item.
        const task =
          tokens[index - 1]?.type === 'paragraph_open' &&
          tokens[index - 2]?.type === 'list_item_open';
        inlineText(inlineTokens(token.content, env), out, task, env);
        out.push('\n');
        return;
      }
    }
  });
  return out.join('');
}

/**
 * Text and code count as written (markdown-it has decoded their entities
 * and escapes: `&lt;!--` is text, not a comment); raw HTML is taken out.
 */
function inlineText(
  children: Token[],
  out: string[],
  task: boolean,
  env: Env,
): void {
  children.forEach((child, index) => {
    switch (child.type) {
      // text_special: an escaped character or an entity, decoded.
      case 'text':
      case 'text_special': {
        let text = child.content.replace(/\[\^[^\]]+\]/g, '');
        if (task && index === 0) {
          text = text.replace(/^\[[ xX]\](?=\s|$)/, '');
        }
        out.push(text);
        return;
      }
      case 'code_inline':
        out.push(child.content);
        return;
      case 'html_inline':
        out.push(stripHtml(child.content));
        return;
      case 'image':
        inlineText(child.children ?? [], out, false, env);
        return;
      case 'critic': {
        // What the text holds once its changes are accepted, as markdown
        // of its own (a link in an insertion counts as a link).
        const { accepted } = child.meta as CriticMeta;
        inlineText(inlineTokens(accepted, env), out, false, env);
        return;
      }
      case 'softbreak':
      case 'hardbreak':
        out.push('\n');
        return;
    }
  });
}

/**
 * Raw HTML without its comments, tags and entities. A comment that is not
 * closed hides nothing: pandoc shows it and what follows.
 */
function stripHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')
    .replace(/&(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);/g, '');
}
