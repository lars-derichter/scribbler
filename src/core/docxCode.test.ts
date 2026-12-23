import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeMarks, codeMarksIn, codeStyles } from './docxCode';
import { zip } from './__fixtures__/zip';

const STYLES = `<w:styles>
<w:style w:type="paragraph" w:styleId="BodyText"><w:name w:val="Body Text"/></w:style>
<w:style w:type="paragraph" w:styleId="Code1"><w:name w:val="source code"/></w:style>
<w:style w:type="paragraph" w:styleId="MyCode"><w:name w:val="My Code"/><w:basedOn w:val="Code1"/></w:style>
<w:style w:type="paragraph" w:styleId="LoopA"><w:name w:val="A"/><w:basedOn w:val="LoopB"/></w:style>
<w:style w:type="paragraph" w:styleId="LoopB"><w:name w:val="B"/><w:basedOn w:val="LoopA"/></w:style>
</w:styles>`;

/** A paragraph in style `style` holding `content`. */
const p = (style: string, content: string) =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${content}</w:p>`;
const run = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`;
const ins = (id: number, text: string) =>
  `<w:ins w:id="${id}" w:author="Ed"><w:r><w:t>${text}</w:t></w:r></w:ins>`;
const del = (id: number, text: string) =>
  `<w:del w:id="${id}" w:author="Ed"><w:r><w:delText>${text}</w:delText></w:r></w:del>`;

describe('codeStyles', () => {
  const isCode = codeStyles(STYLES);

  it('knows a code style by its name, or one it is based on', () => {
    expect(isCode('Code1')).toBe(true);
    expect(isCode('MyCode')).toBe(true);
    expect(isCode('BodyText')).toBe(false);
    expect(isCode('LoopA')).toBe(false);
  });

  it('takes a style missing from styles.xml by its id', () => {
    expect(isCode('SourceCode')).toBe(true);
    expect(codeStyles('')('SourceCode')).toBe(true);
    expect(isCode('Other')).toBe(false);
  });
});

describe('codeMarksIn', () => {
  const isCode = codeStyles(STYLES);

  it('counts tracked changes and comments in code paragraphs only', () => {
    const xml = [
      '<w:document><w:body>',
      p('BodyText', `${run('Text ')}${ins(1, 'kept')}`),
      p(
        'Code1',
        `${run('let tide = ')}${del(2, 'low')}${ins(3, 'high')}${run(';')}`,
      ),
      '<w:p/>',
      p(
        'MyCode',
        `<w:commentRangeStart w:id="7"/>${run('x')}<w:commentRangeEnd w:id="7"/><w:r><w:commentReference w:id="7"/></w:r>`,
      ),
      // A comment at a point, with no range.
      p('SourceCode', `${run('y')}<w:r><w:commentReference w:id="8"/></w:r>`),
      // A comment that starts in text and ends in code is read.
      p('BodyText', `<w:commentRangeStart w:id="9"/>${run('z')}`),
      p(
        'Code1',
        `${run('w')}<w:commentRangeEnd w:id="9"/><w:r><w:commentReference w:id="9"/></w:r>`,
      ),
      '</w:body></w:document>',
    ].join('');
    expect(codeMarksIn(xml, isCode)).toEqual({
      revisions: 2,
      comments: new Set(['7', '8']),
    });
  });

  it('reads no instrText or delText as a change', () => {
    const xml = p(
      'Code1',
      '<w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:delText>x</w:delText></w:r>',
    );
    expect(codeMarksIn(xml, isCode).revisions).toBe(0);
  });
});

describe('codeMarks', () => {
  it('counts the document and its notes, resolved comments left out', () => {
    const docx = zip({
      'word/document.xml': p('Code1', ins(1, 'a')),
      'word/footnotes.xml': `<w:footnotes><w:footnote w:id="1">${p(
        'Code1',
        `${del(2, 'b')}<w:commentRangeStart w:id="5"/><w:commentRangeStart w:id="6"/>`,
      )}</w:footnote></w:footnotes>`,
      'word/styles.xml': STYLES,
    });
    expect(codeMarks(docx)).toBe(4);
    expect(codeMarks(docx, new Set(['6']))).toBe(3);
  });

  it('is 0 for bytes that are no .docx', () => {
    expect(codeMarks(new Uint8Array([1, 2, 3]))).toBe(0);
  });

  it('finds a tracked change pandoc dropped from a real code block', () => {
    // Pandoc's own Word file of a code block, a word in it changed.
    const docx = readFileSync(
      join(__dirname, '__fixtures__', 'docx', 'code-tracked.docx'),
    );
    expect(codeMarks(docx)).toBe(2);
  });
});
