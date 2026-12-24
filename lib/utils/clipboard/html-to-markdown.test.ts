import {
  clipboardHtmlToMarkdown,
  clipboardItemsHtmlToMarkdown,
  htmlToMarkdown,
  insertMarkdownPaste,
  resolveClipboardPaste,
  SIMPLENOTE_SOURCE_HTML_MARKER,
} from './html-to-markdown';

describe('htmlToMarkdown', () => {
  it('converts currently supported Markdown block and inline features', () => {
    expect(
      htmlToMarkdown(`
        <h1>Trip Plan</h1>
        <p><strong>Bold</strong>, <em>italic</em>, <del>old</del>, <code>inline()</code></p>
        <blockquote>Bring layers</blockquote>
        <pre><code class="code language-js highlighted">const city = 'Oslo';</code></pre>
        <hr>
      `)
    ).toBe(
      [
        '# Trip Plan',
        '',
        '**Bold**, *italic*, ~~old~~, `inline()`',
        '',
        '> Bring layers',
        '',
        '```js',
        "const city = 'Oslo';",
        '```',
        '',
        '---',
      ].join('\n')
    );
  });

  it('converts lists and checklists into readable Markdown source', () => {
    expect(
      htmlToMarkdown(`
        <ul>
          <li><input type="checkbox" checked>Booked train</li>
          <li><input type="checkbox">Pack adapter</li>
          <li>Neighborhoods
            <ol start="3">
              <li>Grunerlokka</li>
            </ol>
          </li>
        </ul>
      `)
    ).toBe(
      [
        '- [x] Booked train',
        '- [ ] Pack adapter',
        '- Neighborhoods',
        '    3. Grunerlokka',
      ].join('\n')
    );
  });

  it('keeps safe links and images and drops unsafe link targets', () => {
    expect(
      htmlToMarkdown(`
        <p>
          <a href="https://example.com/path?q=1">safe</a>
          <a href="mailto:test@example.com">mail</a>
          <a href="simplenote://note/abc-123">note</a>
          <a href="javascript:alert(1)">unsafe</a>
          <img src="https://example.com/photo.jpg" alt="Photo">
          <img src="data:image/svg+xml;base64,abc" alt="Vector">
        </p>
      `)
    ).toBe(
      '[safe](https://example.com/path?q=1) [mail](mailto:test@example.com) [note](simplenote://note/abc-123) unsafe ![Photo](https://example.com/photo.jpg) Vector'
    );
  });

  it('drops unsafe images to escaped readable alt text', () => {
    expect(
      htmlToMarkdown(`
        <p>
          <img src="http://127.0.0.1/photo.jpg" alt="![tracker](https://example.com/pixel)">
          <img src="https://example.com/photo.jpg" alt="Photo [one]">
        </p>
      `)
    ).toBe(
      '!\\[tracker\\](https://example.com/pixel) ![Photo one](https://example.com/photo.jpg)'
    );
  });

  it('converts simple tables and falls back to tab-separated rows for irregular tables', () => {
    expect(
      htmlToMarkdown(`
        <table>
          <tr><th>City</th><th>Days</th></tr>
          <tr><td>Kyoto</td><td>3</td></tr>
        </table>
      `)
    ).toBe(['| City | Days |', '| --- | --- |', '| Kyoto | 3 |'].join('\n'));

    expect(
      htmlToMarkdown(`
        <table>
          <tr><td>One</td><td>Two</td></tr>
          <tr><td>Three</td></tr>
        </table>
      `)
    ).toBe('One\tTwo\nThree');
  });

  it('removes hostile or unsupported HTML without persisting raw tags', () => {
    expect(
      htmlToMarkdown(`
        <style>.x { color: red; }</style>
        <script>alert("x")</script>
        <iframe src="https://example.com"></iframe>
        <p onclick="alert(1)" style="color: red">Visible <span hidden>hidden</span></p>
        <svg><text>svg text</text></svg>
        <form><input value="secret"></form>
        <template><p>template text</p></template>
      `)
    ).toBe('Visible');
  });

  it('removes common hidden text patterns from rich HTML', () => {
    expect(
      htmlToMarkdown(`
        <p>Visible</p>
        <span style="display: none">display hidden</span>
        <span style="visibility: hidden">visibility hidden</span>
        <span style="opacity: 0">transparent</span>
        <span style="font-size: 0">zero font</span>
        <span inert>inert text</span>
        <span class="assistive visually-hidden text">class-hidden</span>
        <span style="clip: rect(0, 0, 0, 0)">clipped</span>
        <span style="clip-path: inset(50%)">clip path</span>
        <span style="position:absolute; left:-9999px">offscreen</span>
        <span style="position:fixed; text-indent:-1000px">indented</span>
        <span style="mso-hide: all">office hidden</span>
      `)
    ).toBe('Visible');
  });

  it('escapes literal Markdown from pasted text content', () => {
    expect(
      htmlToMarkdown(
        '<p># Not a heading and [not a link](https://bad.test)</p>'
      )
    ).toBe('\\# Not a heading and \\[not a link\\](https://bad.test)');
  });

  it('returns null for empty or unsupported content', () => {
    expect(htmlToMarkdown('')).toBe(null);
    expect(htmlToMarkdown('<script>alert(1)</script>')).toBe(null);
  });

  it('keeps browser article selections within supported Markdown features', () => {
    expect(
      htmlToMarkdown(`
        <article>
          <h1>Browser Article Clip</h1>
          <p><strong>Bold lead</strong> and <em>quiet emphasis</em> with <a href="https://example.com/route?q=1">safe route</a>.</p>
          <ul>
            <li>First browser bullet</li>
            <li>Second browser bullet</li>
          </ul>
          <table>
            <tr><th>City</th><th>Days</th></tr>
            <tr><td>Porto</td><td>2</td></tr>
          </table>
          <span hidden>hidden browser text</span>
        </article>
      `)
    ).toBe(
      [
        '# Browser Article Clip',
        '',
        '**Bold lead** and *quiet emphasis* with [safe route](https://example.com/route?q=1).',
        '',
        '- First browser bullet',
        '- Second browser bullet',
        '',
        '| City | Days |',
        '| --- | --- |',
        '| Porto | 2 |',
      ].join('\n')
    );
  });

  it('keeps document-editor fragments readable while dropping style-only HTML', () => {
    expect(
      htmlToMarkdown(`
        <h2 id="docs-internal-guid-test"><span style="font-weight:700">Document Editor Style Clip</span></h2>
        <p class="MsoNormal"><b>Confirmed booking</b> with <i>late arrival</i> and <s>old platform</s>.</p>
        <ol start="3"><li><span>Third train option</span></li></ol>
        <ul><li><input type="checkbox" checked>Visa scan uploaded</li></ul>
        <p><a href="javascript:alert(1)" style="color:red">unsafe doc link</a></p>
        <p><span style="font-size:24px;color:red">Styled text remains readable</span></p>
      `)
    ).toBe(
      [
        '## Document Editor Style Clip',
        '',
        '**Confirmed booking** with *late arrival* and ~~old platform~~.',
        '',
        '3. Third train option',
        '',
        '- [x] Visa scan uploaded',
        '',
        'unsafe doc link',
        '',
        'Styled text remains readable',
      ].join('\n')
    );
  });
});

describe('clipboardHtmlToMarkdown', () => {
  it('reads only text/html from clipboard data', () => {
    const clipboardData = {
      getData: jest.fn((format: string) =>
        format === 'text/html' ? '<h2>Heading</h2>' : '<h1>wrong</h1>'
      ),
    };

    expect(clipboardHtmlToMarkdown(clipboardData)).toBe('## Heading');
    expect(clipboardData.getData).toHaveBeenCalledWith('text/html');
    expect(clipboardData.getData).toHaveBeenCalledWith('text/plain');
  });

  it('prefers paired plain text for Simplenote-marked HTML', () => {
    const clipboardData = {
      getData: jest.fn((format: string) =>
        format === 'text/html'
          ? `${SIMPLENOTE_SOURCE_HTML_MARKER}<h1>Rendered</h1>`
          : '# Source'
      ),
    };

    expect(clipboardHtmlToMarkdown(clipboardData)).toBe('# Source');
  });

  it('does not convert marked HTML when paired plain text is empty', () => {
    const clipboardData = {
      getData: jest.fn((format: string) =>
        format === 'text/html'
          ? `${SIMPLENOTE_SOURCE_HTML_MARKER}<h1>Rendered</h1>`
          : ''
      ),
    };

    expect(clipboardHtmlToMarkdown(clipboardData)).toBe(null);
  });
});

describe('resolveClipboardPaste', () => {
  it('converts unmarked HTML before considering plain fallback', () => {
    expect(
      resolveClipboardPaste({ html: '<h2>Rich</h2>', plain: 'Plain' }, true)
    ).toBe('## Rich');
  });

  it('falls back to plain text when requested and rich HTML is unusable', () => {
    expect(
      resolveClipboardPaste(
        { html: '<script>alert(1)</script>', plain: 'Plain' },
        true
      )
    ).toBe('Plain');
  });

  it('prefers paired plain text when the HTML has no Markdown formatting', () => {
    // Qt apps copy plain text as one styled paragraph per line.
    const html = [
      '<html><head><meta name="qrichtext" content="1" />',
      '<style>p, li { white-space: pre-wrap; }</style></head><body>',
      '<p style="margin-top:0px; -qt-block-indent:0;"># header 1</p>',
      '<p style="-qt-paragraph-type:empty; margin-top:0px;"><br /></p>',
      '<p style="margin-top:0px; -qt-block-indent:0;">  - bullet list 1</p>',
      '<p style="margin-top:0px; -qt-block-indent:0;">  - bullet list 2</p>',
      '</body></html>',
    ].join('\n');
    const plain = '# header 1\n\n  - bullet list 1\n  - bullet list 2';

    expect(resolveClipboardPaste({ html, plain })).toBe(null);
    expect(resolveClipboardPaste({ html, plain }, true)).toBe(plain);
  });

  it('prefers paired plain text over syntax-highlighted code', () => {
    // Code editors like VS Code copy each line as a <div> of colored spans.
    const html = [
      '<div style="white-space: pre;">',
      '<div><span style="color: #569cd6;">const</span>',
      '<span> area = width * height;</span></div>',
      '<div><span>// call __init__ first</span></div>',
      '</div>',
    ].join('');
    const plain = 'const area = width * height;\n// call __init__ first';

    expect(resolveClipboardPaste({ html, plain }, true)).toBe(plain);
  });

  it('does not treat links without a target as formatting', () => {
    const html = '<p><a name="_GoBack"></a>Word paragraph * text</p>';
    const plain = 'Word paragraph * text';

    expect(resolveClipboardPaste({ html, plain }, true)).toBe(plain);
  });

  it('converts HTML with formatting even when plain text is paired', () => {
    const html = '<p>Read <a href="https://example.com/docs">the docs</a>.</p>';

    expect(resolveClipboardPaste({ html, plain: 'Read the docs.' })).toBe(
      'Read [the docs](https://example.com/docs).'
    );
  });

  it('converts unformatted HTML when there is no plain text to paste', () => {
    const html = '<p># Not a heading</p>';

    expect(resolveClipboardPaste({ html })).toBe('\\# Not a heading');
    expect(resolveClipboardPaste({ html, plain: '\n' })).toBe(
      '\\# Not a heading'
    );
  });
});

describe('clipboardItemsHtmlToMarkdown', () => {
  it('reads the first supported text/html clipboard item', async () => {
    const plainTextItem = {
      types: ['text/plain'],
      getType: jest.fn(),
    };
    const htmlItem = {
      types: ['text/html', 'text/plain'],
      getType: jest.fn(async () => ({
        text: async () => '<h2>Heading</h2>',
      })),
    };
    const clipboardItems = [plainTextItem, htmlItem] as unknown as NonNullable<
      Parameters<typeof clipboardItemsHtmlToMarkdown>[0]
    >;

    await expect(clipboardItemsHtmlToMarkdown(clipboardItems)).resolves.toBe(
      '## Heading'
    );
    expect(plainTextItem.getType).not.toHaveBeenCalled();
    expect(htmlItem.getType).toHaveBeenCalledWith('text/html');
  });

  it('returns null when clipboard items have no usable rich text', async () => {
    const clipboardItems = [
      {
        types: ['text/plain'],
        getType: jest.fn(),
      },
      {
        types: ['text/html'],
        getType: jest.fn(async () => ({
          text: async () => '<script></script>',
        })),
      },
    ] as unknown as NonNullable<
      Parameters<typeof clipboardItemsHtmlToMarkdown>[0]
    >;

    await expect(clipboardItemsHtmlToMarkdown(clipboardItems)).resolves.toBe(
      null
    );
  });

  it('pastes the plain text of an item whose HTML has no formatting', async () => {
    const html = '<p>  - indented item</p>';
    const plain = '  - indented item';
    const clipboardItems = [
      {
        types: ['text/html', 'text/plain'],
        getType: jest.fn(async (type: string) => ({
          text: async () => (type === 'text/html' ? html : plain),
        })),
      },
    ] as unknown as NonNullable<
      Parameters<typeof clipboardItemsHtmlToMarkdown>[0]
    >;

    await expect(clipboardItemsHtmlToMarkdown(clipboardItems)).resolves.toBe(
      plain
    );
  });
});

describe('insertMarkdownPaste', () => {
  it('inserts converted Markdown into every editor selection as one undoable paste', () => {
    const selections = [
      {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 5,
      },
    ];
    const editor = {
      executeEdits: jest.fn(),
      getSelections: jest.fn(() => selections),
      pushUndoStop: jest.fn(),
    };

    expect(insertMarkdownPaste(editor, '- [ ] Pack adapter')).toBe(true);
    expect(editor.pushUndoStop).toHaveBeenCalledTimes(2);
    expect(editor.executeEdits).toHaveBeenCalledWith('richPaste', [
      {
        range: selections[0],
        text: '\ue000 Pack adapter',
        forceMoveMarkers: true,
      },
    ]);
  });

  it('does not intercept paste when the editor has no selection', () => {
    const editor = {
      executeEdits: jest.fn(),
      getSelections: jest.fn(() => null),
      pushUndoStop: jest.fn(),
    };

    expect(insertMarkdownPaste(editor, '# Heading')).toBe(false);
    expect(editor.executeEdits).not.toHaveBeenCalled();
    expect(editor.pushUndoStop).not.toHaveBeenCalled();
  });

  it('does not create an edit for an empty clipboard payload', () => {
    const editor = {
      executeEdits: jest.fn(),
      getSelections: jest.fn(() => [
        {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 5,
        },
      ]),
      pushUndoStop: jest.fn(),
    };

    expect(insertMarkdownPaste(editor, '')).toBe(false);
    expect(editor.getSelections).not.toHaveBeenCalled();
    expect(editor.executeEdits).not.toHaveBeenCalled();
    expect(editor.pushUndoStop).not.toHaveBeenCalled();
  });
});

describe('htmlToMarkdown with common sources', () => {
  it.each([
    [
      'Microsoft Word',
      '<p class=MsoNormal>Hello <b>world</b><o:p></o:p></p><p class=MsoNormal><i>Second</i> line</p>',
      'Hello **world**\n\n*Second* line',
    ],
    [
      'a web article',
      '<article><h2>Title</h2><p>Text with <a href="https://example.com/a" title="t">a link</a> and <img src="https://example.com/i.png" alt="pic" width="20">.</p></article>',
      '## Title\n\nText with [a link](https://example.com/a) and ![pic](https://example.com/i.png).',
    ],
    [
      'GitHub task lists and code',
      '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" checked disabled> done</li><li class="task-list-item"><input type="checkbox" disabled> todo</li></ul><div class="highlight highlight-source-js"><pre><code class="language-js">let a = 1;</code></pre></div>',
      '- [x] done\n- [ ] todo\n\n```js\nlet a = 1;\n```',
    ],
    [
      'a table',
      '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
      '| A | B |\n| --- | --- |\n| 1 | 2 |',
    ],
    [
      'a numbered list that starts past one',
      '<ol start="4"><li>four</li><li>five</li></ol>',
      '4. four\n5. five',
    ],
    [
      'Apple Notes',
      '<div><b>Heading</b></div><div>line one</div><div><br></div><div>line two</div>',
      '**Heading**\n\nline one\n\nline two',
    ],
    [
      'a page with hidden text',
      '<p>Visible <span hidden>hidden</span><span style="display:none">gone</span> text</p>',
      'Visible text',
    ],
    [
      'strikethrough tags',
      '<p><s>old</s> <del>older</del> <strike>oldest</strike></p>',
      '~~old~~ ~~older~~ ~~oldest~~',
    ],
    [
      'headings, quotes and inline formatting',
      '<h1>One</h1><h3>Three</h3><blockquote><p>Quoted <em>em</em> <i>i</i></p></blockquote><hr><p><code>code</code> <strong>strong</strong> <b>b</b></p>',
      '# One\n\n### Three\n\n> Quoted *em* *i*\n\n---\n\n`code` **strong** **b**',
    ],
    [
      'a section container',
      '<section><p>Inside section</p></section>',
      'Inside section',
    ],
    [
      'tags Markdown has no syntax for',
      '<p>H<sub>2</sub>O, <kbd>Ctrl</kbd>, <cite>Book</cite>, <ins>new</ins></p>',
      'H2O, Ctrl, Book, new',
    ],
    [
      'an email link',
      '<p><a href="mailto:me@example.com">Email me</a></p>',
      '[Email me](mailto:me@example.com)',
    ],
    ['plain text', 'just some text', 'just some text'],
    ['a nested list', '<ul><li>a<ul><li>b</li></ul></li></ul>', '- a\n    - b'],
  ])('converts HTML from %s', (_name, html, markdown) => {
    expect(htmlToMarkdown(html)).toBe(markdown);
  });
});
