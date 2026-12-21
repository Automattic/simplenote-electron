import { renderNoteToHtml } from './render-note-to-html';
import { sanitizeHtml } from './sanitize-html';

describe('renderNoteToHtml', () => {
  it.each([
    [
      'headings, lists, bold and strikethrough',
      '# Groceries\n\n- apples\n- **bread**\n- ~~milk~~\n\n1. first\n2. second',
      '<h1>Groceries</h1><ul><li>apples</li><li><strong>bread</strong></li><li><del>milk</del></li></ul><ol><li>first</li><li>second</li></ol>',
    ],
    [
      'task lists',
      'Packing\n\n- [ ] socks\n- [x] passport\n- [ ] charger',
      '<p>Packing</p><ul><li class="task-list-item" style="list-style: none;"><input type="checkbox"> socks</li><li class="task-list-item" style="list-style: none;"><input type="checkbox" checked=""> passport</li><li class="task-list-item" style="list-style: none;"><input type="checkbox"> charger</li></ul>',
    ],
    [
      'web, email, note and bare links',
      'See [the docs](https://example.com/docs "Docs"), email [me](mailto:me@example.com), or [another note](simplenote://note/abc-123). Plain https://example.com/plain',
      '<p>See <a href="https://example.com/docs" title="Docs" target="_blank" rel="external noopener noreferrer">the docs</a>, email <a href="mailto:me@example.com">me</a>, or <a href="simplenote://note/abc-123" target="_blank" rel="external noopener noreferrer">another note</a>. Plain <a href="https://example.com/plain" target="_blank" rel="external noopener noreferrer">https://example.com/plain</a></p>',
    ],
    [
      'images',
      '![A cat](https://example.com/cat.png "Cat")',
      '<p><img src="https://example.com/cat.png" alt="A cat" title="Cat"></p>',
    ],
    [
      'a table',
      '| Item | Qty | Price |\n|:-----|:---:|------:|\n| Tea | 2 | 3.50 |',
      '<table><thead><tr><th style="text-align:left;">Item</th><th style="text-align:center;">Qty</th><th style="text-align:right;">Price</th></tr></thead><tbody><tr><td style="text-align:left;">Tea</td><td style="text-align:center;">2</td><td style="text-align:right;">3.50</td></tr></tbody></table>',
    ],
    [
      'inline code and code blocks',
      'Inline `x = 1`.\n\n```python\nprint("hi")\n```',
      '<p>Inline <code>x = 1</code>.</p><pre><code>print("hi")</code></pre>',
    ],
    [
      'quotes, rules and subheadings',
      '## Notes\n\n> Quote with *emphasis*\n\n---\n\n### Done',
      '<h2>Notes</h2><blockquote>  <p>Quote with <em>emphasis</em></p></blockquote><hr><h3>Done</h3>',
    ],
    [
      'numbered lists that start past one',
      '3. three\n4. four',
      '<ol start="3"><li>three</li><li>four</li></ol>',
    ],
    [
      'special characters and emoji',
      'Fish & chips < 5 > 2 — café 🍵',
      '<p>Fish &amp; chips &lt; 5 &gt; 2 — café 🍵</p>',
    ],
    [
      'nested lists',
      '- a\n  - b\n    - c',
      '<ul><li>a<ul><li>b</li><li>c</li></ul></li></ul>',
    ],
    [
      'underscores inside words',
      'snake_case_name and __bold__',
      '<p>snake_case_name and <strong>bold</strong></p>',
    ],
    [
      'bullet characters as lists',
      '• one\n• two',
      '<ul><li>one</li><li>two</li></ul>',
    ],
    [
      'subscript and superscript',
      'H<sub>2</sub>O and x<sup>2</sup>',
      '<p>H<sub>2</sub>O and x<sup>2</sup></p>',
    ],
    ['keyboard keys', 'Press <kbd>Ctrl</kbd>', '<p>Press <kbd>Ctrl</kbd></p>'],
    ['line breaks', 'line one<br>line two', '<p>line one<br>line two</p>'],
  ])('renders %s', async (_name, markdown, html) => {
    expect(await renderNoteToHtml(markdown)).toBe(html);
  });
});

describe('sanitizeHtml', () => {
  it.each([
    [
      'Google Docs',
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234"><p dir="ltr" style="line-height:1.38;margin-top:0pt"><span style="font-size:11pt;font-family:Arial;font-weight:700">Bold</span><span style="font-size:11pt"> and plain</span></p><ul><li dir="ltr"><p dir="ltr"><span>one</span></p></li><li><p><span>two</span></p></li></ul></b>',
      '<b><p><span>Bold</span><span> and plain</span></p><ul><li><p><span>one</span></p></li><li><p><span>two</span></p></li></ul></b>',
    ],
    [
      'Microsoft Word',
      '<p class=MsoNormal>Hello <b>world</b><o:p></o:p></p><p class=MsoNormal><i>Second</i> line</p>',
      '<p>Hello <b>world</b></p><p><i>Second</i> line</p>',
    ],
    [
      'a web article',
      '<article><h2>Title</h2><p>Text with <a href="https://example.com/a" title="t">a link</a> and <img src="https://example.com/i.png" alt="pic" width="20">.</p></article>',
      '<article><h2>Title</h2><p>Text with <a href="https://example.com/a" title="t" target="_blank" rel="external noopener noreferrer">a link</a> and <img src="https://example.com/i.png" alt="pic" width="20">.</p></article>',
    ],
    [
      'GitHub task lists and code',
      '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" checked disabled> done</li><li class="task-list-item"><input type="checkbox" disabled> todo</li></ul><div class="highlight highlight-source-js"><pre><code class="language-js">let a = 1;</code></pre></div>',
      '<ul><li class="task-list-item" style="list-style: none;"><input type="checkbox" checked="" disabled=""> done</li><li class="task-list-item" style="list-style: none;"><input type="checkbox" disabled=""> todo</li></ul><div><pre><code>let a = 1;</code></pre></div>',
    ],
    [
      'a table',
      '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
      '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
    ],
    [
      'a numbered list that starts past one',
      '<ol start="4"><li>four</li><li>five</li></ol>',
      '<ol start="4"><li>four</li><li>five</li></ol>',
    ],
    [
      'Apple Notes',
      '<div><b>Heading</b></div><div>line one</div><div><br></div><div>line two</div>',
      '<div><b>Heading</b></div><div>line one</div><div><br></div><div>line two</div>',
    ],
    [
      'a page with hidden text',
      '<p>Visible <span hidden>hidden</span><span style="display:none">gone</span> text</p>',
      '<p>Visible <span>hidden</span><span>gone</span> text</p>',
    ],
    [
      'strikethrough tags',
      '<p><s>old</s> <del>older</del> <strike>oldest</strike></p>',
      '<p><s>old</s> <del>older</del> oldest</p>',
    ],
    [
      'headings, quotes and inline formatting',
      '<h1>One</h1><h3>Three</h3><blockquote><p>Quoted <em>em</em> <i>i</i></p></blockquote><hr><p><code>code</code> <strong>strong</strong> <b>b</b></p>',
      '<h1>One</h1><h3>Three</h3><blockquote><p>Quoted <em>em</em> <i>i</i></p></blockquote><hr><p><code>code</code> <strong>strong</strong> <b>b</b></p>',
    ],
    [
      'a section container',
      '<section><p>Inside section</p></section>',
      '<p>Inside section</p>',
    ],
    [
      'tags Markdown has no syntax for',
      '<p>H<sub>2</sub>O, <kbd>Ctrl</kbd>, <cite>Book</cite>, <ins>new</ins></p>',
      '<p>H<sub>2</sub>O, <kbd>Ctrl</kbd>, <cite>Book</cite>, <ins>new</ins></p>',
    ],
    [
      'an email link',
      '<p><a href="mailto:me@example.com">Email me</a></p>',
      '<p><a href="mailto:me@example.com">Email me</a></p>',
    ],
    ['plain text', 'just some text', 'just some text'],
    [
      'a nested list',
      '<ul><li>a<ul><li>b</li></ul></li></ul>',
      '<ul><li>a<ul><li>b</li></ul></li></ul>',
    ],
  ])('keeps the expected markup from %s', (_name, input, html) => {
    expect(sanitizeHtml(input)).toBe(html);
  });
});
