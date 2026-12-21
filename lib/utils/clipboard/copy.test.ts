import { renderNoteToHtmlIfReady } from '../render-note-to-html';

import {
  buildPreviewClipboardPayload,
  buildSourceClipboardPayload,
  sanitizeClipboardHtml,
  shouldCopyWholePreview,
  writeClipboardPayload,
} from './copy';
import { SIMPLENOTE_SOURCE_HTML_MARKER } from './html-to-markdown';

jest.mock('../render-note-to-html', () => ({
  renderNoteToHtmlIfReady: jest.fn(),
}));

const mockedRenderNoteToHtmlIfReady =
  renderNoteToHtmlIfReady as jest.MockedFunction<
    typeof renderNoteToHtmlIfReady
  >;

const createClipboardData = () => {
  const data = new Map<string, string>();

  return {
    clearData: jest.fn((format: string) => data.delete(format)),
    getData: jest.fn((format: string) => data.get(format) ?? ''),
    setData: jest.fn((format: string, value: string) =>
      data.set(format, value)
    ),
  };
};

describe('clipboard copy helpers', () => {
  beforeEach(() => {
    mockedRenderNoteToHtmlIfReady.mockReset();
  });

  it('writes exact source text and clears Monaco HTML metadata', () => {
    mockedRenderNoteToHtmlIfReady.mockReturnValue('<h1>Heading</h1>');

    const clipboardData = createClipboardData();
    const payload = buildSourceClipboardPayload('\ue000 task\n# Heading', true);

    expect(writeClipboardPayload(clipboardData, payload)).toBe(true);
    expect(clipboardData.clearData).toHaveBeenCalledWith('text/html');
    expect(clipboardData.clearData).toHaveBeenCalledWith('vscode-editor-data');
    expect(clipboardData.getData('text/plain')).toBe('- [ ] task\n# Heading');
    expect(clipboardData.getData('text/html')).toContain(
      SIMPLENOTE_SOURCE_HTML_MARKER
    );
    expect(clipboardData.getData('text/html')).toContain('<h1>Heading</h1>');
  });

  it('keeps plaintext notes plain-only', () => {
    const payload = buildSourceClipboardPayload('plain text', false);

    expect(payload).toEqual({ plain: 'plain text' });
    expect(mockedRenderNoteToHtmlIfReady).not.toHaveBeenCalled();
  });

  it('falls back to source-only copy when the renderer is cold', () => {
    mockedRenderNoteToHtmlIfReady.mockReturnValue(null);

    expect(buildSourceClipboardPayload('# Heading', true)).toEqual({
      html: null,
      plain: '# Heading',
    });
  });

  it('sanitizes outbound clipboard HTML more strictly than preview markup', () => {
    const html = sanitizeClipboardHtml(`
        <h1 class="search-match" onclick="alert(1)">Heading</h1>
        <p style="color: red">Body</p>
        <img src="http://127.0.0.1/pixel.jpg" alt="Local tracker">
        <img src="https://example.com/photo.jpg" alt="Photo" data-id="1">
        <script>alert(1)</script>
        <template><p>template text</p></template>
      `);

    expect(html).toContain('<h1>Heading</h1>');
    expect(html).toContain('<p>Body</p>');
    expect(html).toContain('Local tracker');
    expect(html).toContain(
      '<img src="https://example.com/photo.jpg" alt="Photo">'
    );
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('style=');
    expect(html).not.toContain('data-id');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<template');
    expect(html).not.toContain('alert(1)');
    expect(html).not.toContain('template text');
  });

  it('removes hidden outbound clipboard elements', () => {
    const html = sanitizeClipboardHtml(`
        <p>Visible</p>
        <span style="display: none">display hidden</span>
        <span style="visibility: hidden">visibility hidden</span>
        <span style="opacity: 0">opacity hidden</span>
      `);

    expect(html).toContain('<p>Visible</p>');
    expect(html).not.toContain('display hidden');
    expect(html).not.toContain('visibility hidden');
    expect(html).not.toContain('opacity hidden');
  });

  it('builds readable preview text without marking preview HTML as source', () => {
    mockedRenderNoteToHtmlIfReady.mockReturnValue(
      '<h1>Heading</h1><p><strong>Bold</strong></p>'
    );

    const payload = buildPreviewClipboardPayload('# Heading\n\n**Bold**', true);

    expect(payload.plain).toBe('# Heading\n\n**Bold**');
    expect(payload.html).toBe('<h1>Heading</h1><p><strong>Bold</strong></p>');
    expect(payload.html).not.toContain(SIMPLENOTE_SOURCE_HTML_MARKER);
  });

  it('only whole-copies previews when focus or selection is inside the preview', () => {
    const preview = document.createElement('div');
    const outside = document.createElement('button');
    preview.tabIndex = 0;
    document.body.append(preview, outside);

    preview.focus();
    expect(
      shouldCopyWholePreview(preview, document.getSelection(), preview)
    ).toBe(true);

    outside.focus();
    expect(
      shouldCopyWholePreview(preview, document.getSelection(), outside)
    ).toBe(false);

    preview.remove();
    outside.remove();
  });
});

describe('sanitizeClipboardHtml with common content', () => {
  // the same markup with each element's attributes in name order
  const normalize = (html: string) => {
    const template = document.createElement('template');
    template.innerHTML = html;
    template.content.querySelectorAll('*').forEach((element) => {
      const attributes = Array.from(element.attributes)
        .map(({ name, value }) => [name, value])
        .sort(([a], [b]) => a.localeCompare(b));
      attributes.forEach(([name]) => element.removeAttribute(name));
      attributes.forEach(([name, value]) => element.setAttribute(name, value));
    });
    return template.innerHTML;
  };

  it.each([
    [
      'a note with headings, lists, bold and strikethrough',
      '<h1>Groceries</h1><ul><li>apples</li><li><strong>bread</strong></li><li><del>milk</del></li></ul><ol><li>first</li><li>second</li></ol>',
      '<h1>Groceries</h1><ul><li>apples</li><li><strong>bread</strong></li><li><del>milk</del></li></ul><ol><li>first</li><li>second</li></ol>',
    ],
    [
      'a note with task lists',
      '<p>Packing</p><ul><li class="task-list-item" style="list-style: none;"><input type="checkbox"> socks</li><li class="task-list-item" style="list-style: none;"><input type="checkbox" checked=""> passport</li><li class="task-list-item" style="list-style: none;"><input type="checkbox"> charger</li></ul>',
      '<p>Packing</p><ul><li><input type="checkbox" disabled=""> socks</li><li><input type="checkbox" disabled="" checked=""> passport</li><li><input type="checkbox" disabled=""> charger</li></ul>',
    ],
    [
      'a note with web, email, note and bare links',
      '<p>See <a href="https://example.com/docs" title="Docs" target="_blank" rel="external noopener noreferrer">the docs</a>, email <a href="mailto:me@example.com">me</a>, or <a href="simplenote://note/abc-123" target="_blank" rel="external noopener noreferrer">another note</a>. Plain <a href="https://example.com/plain" target="_blank" rel="external noopener noreferrer">https://example.com/plain</a></p>',
      '<p>See <a href="https://example.com/docs">the docs</a>, email <a href="mailto:me@example.com">me</a>, or <a href="simplenote://note/abc-123">another note</a>. Plain <a href="https://example.com/plain">https://example.com/plain</a></p>',
    ],
    [
      'a note with images',
      '<p><img src="https://example.com/cat.png" alt="A cat" title="Cat"></p>',
      '<p><img src="https://example.com/cat.png" alt="A cat"></p>',
    ],
    [
      'a note with a table',
      '<table><thead><tr><th style="text-align:left;">Item</th><th style="text-align:center;">Qty</th><th style="text-align:right;">Price</th></tr></thead><tbody><tr><td style="text-align:left;">Tea</td><td style="text-align:center;">2</td><td style="text-align:right;">3.50</td></tr></tbody></table>',
      '<table><thead><tr><th>Item</th><th>Qty</th><th>Price</th></tr></thead><tbody><tr><td>Tea</td><td>2</td><td>3.50</td></tr></tbody></table>',
    ],
    [
      'a note with inline code and code blocks',
      '<p>Inline <code>x = 1</code>.</p><pre><code>print("hi")</code></pre>',
      '<p>Inline <code>x = 1</code>.</p><pre><code>print("hi")</code></pre>',
    ],
    [
      'a note with quotes, rules and subheadings',
      '<h2>Notes</h2><blockquote>  <p>Quote with <em>emphasis</em></p></blockquote><hr><h3>Done</h3>',
      '<h2>Notes</h2><blockquote>  <p>Quote with <em>emphasis</em></p></blockquote><hr><h3>Done</h3>',
    ],
    [
      'a note with numbered lists that start past one',
      '<ol start="3"><li>three</li><li>four</li></ol>',
      '<ol start="3"><li>three</li><li>four</li></ol>',
    ],
    [
      'a note with special characters and emoji',
      '<p>Fish &amp; chips &lt; 5 &gt; 2 — café 🍵</p>',
      '<p>Fish &amp; chips &lt; 5 &gt; 2 — café 🍵</p>',
    ],
    [
      'a note with nested lists',
      '<ul><li>a<ul><li>b</li><li>c</li></ul></li></ul>',
      '<ul><li>a<ul><li>b</li><li>c</li></ul></li></ul>',
    ],
    [
      'a note with underscores inside words',
      '<p>snake_case_name and <strong>bold</strong></p>',
      '<p>snake_case_name and <strong>bold</strong></p>',
    ],
    [
      'a note with bullet characters as lists',
      '<ul><li>one</li><li>two</li></ul>',
      '<ul><li>one</li><li>two</li></ul>',
    ],
    [
      'a note with subscript and superscript',
      '<p>H<sub>2</sub>O and x<sup>2</sup></p>',
      '<p>H2O and x2</p>',
    ],
    [
      'a note with keyboard keys',
      '<p>Press <kbd>Ctrl</kbd></p>',
      '<p>Press Ctrl</p>',
    ],
    [
      'a note with line breaks',
      '<p>line one<br>line two</p>',
      '<p>line one<br>line two</p>',
    ],
    [
      'HTML from Google Docs',
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234"><p dir="ltr" style="line-height:1.38;margin-top:0pt"><span style="font-size:11pt;font-family:Arial;font-weight:700">Bold</span><span style="font-size:11pt"> and plain</span></p><ul><li dir="ltr"><p dir="ltr"><span>one</span></p></li><li><p><span>two</span></p></li></ul></b>',
      '<b><p><span>Bold</span><span> and plain</span></p><ul><li><p><span>one</span></p></li><li><p><span>two</span></p></li></ul></b>',
    ],
    [
      'HTML from Microsoft Word',
      '<p class=MsoNormal>Hello <b>world</b><o:p></o:p></p><p class=MsoNormal><i>Second</i> line</p>',
      '<p>Hello <b>world</b></p><p><i>Second</i> line</p>',
    ],
    [
      'HTML from a web article',
      '<article><h2>Title</h2><p>Text with <a href="https://example.com/a" title="t">a link</a> and <img src="https://example.com/i.png" alt="pic" width="20">.</p></article>',
      '<h2>Title</h2><p>Text with <a href="https://example.com/a">a link</a> and <img src="https://example.com/i.png" alt="pic">.</p>',
    ],
    [
      'HTML from GitHub task lists and code',
      '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" checked disabled> done</li><li class="task-list-item"><input type="checkbox" disabled> todo</li></ul><div class="highlight highlight-source-js"><pre><code class="language-js">let a = 1;</code></pre></div>',
      '<ul><li><input type="checkbox" disabled="" checked=""> done</li><li><input type="checkbox" disabled=""> todo</li></ul><div><pre><code>let a = 1;</code></pre></div>',
    ],
    [
      'HTML from a table',
      '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
      '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
    ],
    [
      'HTML from a numbered list that starts past one',
      '<ol start="4"><li>four</li><li>five</li></ol>',
      '<ol start="4"><li>four</li><li>five</li></ol>',
    ],
    [
      'HTML from Apple Notes',
      '<div><b>Heading</b></div><div>line one</div><div><br></div><div>line two</div>',
      '<div><b>Heading</b></div><div>line one</div><div><br></div><div>line two</div>',
    ],
    [
      'HTML from a page with hidden text',
      '<p>Visible <span hidden>hidden</span><span style="display:none">gone</span> text</p>',
      '<p>Visible  text</p>',
    ],
    [
      'HTML from strikethrough tags',
      '<p><s>old</s> <del>older</del> <strike>oldest</strike></p>',
      '<p><s>old</s> <del>older</del> oldest</p>',
    ],
    [
      'HTML from headings, quotes and inline formatting',
      '<h1>One</h1><h3>Three</h3><blockquote><p>Quoted <em>em</em> <i>i</i></p></blockquote><hr><p><code>code</code> <strong>strong</strong> <b>b</b></p>',
      '<h1>One</h1><h3>Three</h3><blockquote><p>Quoted <em>em</em> <i>i</i></p></blockquote><hr><p><code>code</code> <strong>strong</strong> <b>b</b></p>',
    ],
    [
      'HTML from a section container',
      '<section><p>Inside section</p></section>',
      '<p>Inside section</p>',
    ],
    [
      'HTML from tags Markdown has no syntax for',
      '<p>H<sub>2</sub>O, <kbd>Ctrl</kbd>, <cite>Book</cite>, <ins>new</ins></p>',
      '<p>H2O, Ctrl, Book, new</p>',
    ],
    [
      'HTML from an email link',
      '<p><a href="mailto:me@example.com">Email me</a></p>',
      '<p><a href="mailto:me@example.com">Email me</a></p>',
    ],
    ['HTML from plain text', 'just some text', 'just some text'],
    [
      'HTML from a nested list',
      '<ul><li>a<ul><li>b</li></ul></li></ul>',
      '<ul><li>a<ul><li>b</li></ul></li></ul>',
    ],
  ])('keeps the expected markup for %s', (_name, input, html) => {
    expect(normalize(sanitizeClipboardHtml(input))).toBe(normalize(html));
  });
});
