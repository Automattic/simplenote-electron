import TurndownService from 'turndown';

import { createSanitizer, noteRules } from '../sanitize-html';
import type { SanitizerRules } from '../sanitize-html';
import { withCheckboxCharacters } from '../task-transform';
import { normalizeSafeImageSrc, normalizeSafeLinkHref } from '../url-safety';

const hiddenClassNames = ['hidden', 'sr-only', 'visually-hidden'];
const languageClassPrefix = 'language-';
const supportedLanguageName = /^[a-zA-Z0-9_-]+$/;

// Allowed tags that only arrange text into blocks and lines. HTML built from
// nothing else carries no formatting for Markdown to preserve.
const unformattedTags = new Set([
  'article',
  'br',
  'div',
  'p',
  'section',
  'span',
]);

export const SIMPLENOTE_SOURCE_HTML_MARKER =
  '<!--simplenote-clipboard-source:v1-->';

type TurndownNode = HTMLElement & {
  isBlock?: boolean;
};

type RichPasteEditor<Selection> = {
  executeEdits: (
    source: string,
    edits: Array<{
      range: Selection;
      text: string;
      forceMoveMarkers: boolean;
    }>
  ) => unknown;
  getSelections: () => Selection[] | null;
  pushUndoStop: () => unknown;
};

type ClipboardItemReader = Pick<ClipboardItem, 'getType' | 'types'>;

const isHidden = (node: Element): boolean => {
  const style = node instanceof HTMLElement ? node.style : null;
  const styleValue = (property: string) =>
    style?.getPropertyValue(property).trim().toLowerCase() ?? '';
  const hasHiddenClass = hiddenClassNames.some((className) =>
    node.classList.contains(className)
  );
  const opacity = styleValue('opacity');
  const fontSize = styleValue('font-size');
  const position = styleValue('position');
  const offsetProperties = ['left', 'right', 'top', 'bottom'];
  const hasNegativeOffset = offsetProperties.some(
    (property) => parseFloat(styleValue(property)) <= -100
  );
  const hasNegativeTextIndent = parseFloat(styleValue('text-indent')) <= -100;

  return (
    node.hasAttribute('hidden') ||
    node.hasAttribute('inert') ||
    node.getAttribute('aria-hidden') === 'true' ||
    hasHiddenClass ||
    styleValue('display') === 'none' ||
    styleValue('visibility') === 'hidden' ||
    (opacity !== '' && parseFloat(opacity) === 0) ||
    (fontSize !== '' && parseFloat(fontSize) === 0) ||
    /(?:^|;)\s*mso-hide\s*:\s*all\s*(?:;|$)/i.test(
      node.getAttribute('style') ?? ''
    ) ||
    /^rect\s*\(\s*0(?:px)?\s*,\s*0(?:px)?\s*,\s*0(?:px)?\s*,\s*0(?:px)?\s*\)$/.test(
      styleValue('clip')
    ) ||
    /^inset\s*\(\s*(?:50%|100%)\s*\)$/.test(styleValue('clip-path')) ||
    ((position === 'absolute' || position === 'fixed') &&
      (hasNegativeOffset || hasNegativeTextIndent))
  );
};

export const collapseWhitespace = (text: string) =>
  text.replace(/\s+/g, ' ').trim();

const languageClass = (value: string): string | null =>
  value
    .split(/[\t\n\f\r ]+/)
    .find(
      (className) =>
        className.startsWith(languageClassPrefix) &&
        supportedLanguageName.test(className.slice(languageClassPrefix.length))
    ) ?? null;

/**
 * Rules for HTML on the clipboard, both pasted in and copied out
 */
export const clipboardRules: SanitizerRules = {
  ...noteRules,
  allowedTags: [
    // Markdown has no syntax for these, so keep only their text
    ...noteRules.allowedTags.filter(
      (tag) =>
        !['cite', 'dd', 'dt', 'ins', 'kbd', 'sub', 'sup', 'tt'].includes(tag)
    ),
    // a container browsers include in copied selections
    'section',
    // converted to Markdown strikethrough
    'strike',
  ],
  // keep text that isn't page content, like form values, out of pastes
  forbiddenTags: [...noteRules.forbiddenTags, 'canvas', 'embed', 'form'],
  // only what Markdown can express: no titles, sizes, classes or styles
  attributes: {
    a: { href: normalizeSafeLinkHref },
    img: { alt: true, src: normalizeSafeImageSrc },
    input: { checked: true, type: true },
    ol: { start: (start) => (/^\d+$/.test(start) ? start : null) },
  },
  // alt text can span lines in other apps' HTML
  imageText: collapseWhitespace,
  // web pages and documents often include text that isn't shown
  isRemoved: isHidden,
  // no link targets or list styles: those only matter in the preview
  transformElement: undefined,
};

const pasteSanitizer = createSanitizer({
  ...clipboardRules,
  attributes: {
    ...clipboardRules.attributes,
    // keeps the language of fenced code blocks
    code: { class: languageClass },
  },
  // checkboxes become Markdown task syntax, but only in list items
  transformElement: (element) => {
    if ('input' !== element.nodeName.toLowerCase()) {
      return;
    }

    if (element.closest('li')) {
      element.replaceWith(element.hasAttribute('checked') ? '[x] ' : '[ ] ');
    } else {
      element.remove();
    }
  },
});

const hasMarkdownFormatting = (root: HTMLElement): boolean =>
  Array.from(root.querySelectorAll('*')).some((node) => {
    const tagName = node.nodeName.toLowerCase();

    // Links without a safe target are reduced to their text.
    return tagName === 'a'
      ? node.hasAttribute('href')
      : !unformattedTags.has(tagName);
  });

const tableCellText = (cell: Element) =>
  (cell.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');

const tableToMarkdown = (table: Element): string => {
  const rows = Array.from(table.querySelectorAll('tr'))
    .map((row) => Array.from(row.children).map(tableCellText))
    .filter((row) => row.some((cell) => cell.length > 0));

  if (!rows.length) {
    return '';
  }

  const columnCount = Math.max(...rows.map((row) => row.length));

  if (!columnCount || rows.some((row) => row.length !== columnCount)) {
    return rows.map((row) => row.join('\t')).join('\n');
  }

  const [header, ...body] = rows;
  const separator = Array(columnCount).fill('---');
  const markdownRows = [header, separator, ...body].map(
    (row) => `| ${row.join(' | ')} |`
  );

  return `\n\n${markdownRows.join('\n')}\n\n`;
};

const normalizeMarkdown = (markdown: string): string | null => {
  const normalized = markdown
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return normalized.length ? normalized : null;
};

const turndownService = new TurndownService({
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
  emDelimiter: '*',
  headingStyle: 'atx',
  hr: '---',
  strongDelimiter: '**',
});

turndownService.addRule('lineItems', {
  filter: 'li',
  replacement: (content, node, options) => {
    const trimmedContent = content
      .replace(/^\n+/, '')
      .replace(/\n+$/, '\n')
      .replace(/\n/gm, '\n    ')
      .replace(/^\\\[( |x)\\\]\s+/, '[$1] ');
    const parent = node.parentNode as HTMLElement;
    let prefix = `${options.bulletListMarker} `;

    if (parent?.nodeName === 'OL') {
      const start = parent.getAttribute('start');
      const index = Array.prototype.indexOf.call(parent.children, node);
      prefix = `${start ? Number(start) + index : index + 1}. `;
    }

    return (
      prefix +
      trimmedContent +
      (node.nextSibling && !/\n$/.test(trimmedContent) ? '\n' : '')
    );
  },
});

turndownService.addRule('strikethrough', {
  filter: ['del', 's', 'strike'],
  replacement: (content) => (content.trim() ? `~~${content}~~` : ''),
});

turndownService.addRule('links', {
  filter: 'a',
  replacement: (content, node) => {
    const href = (node as TurndownNode).getAttribute('href');
    const text = content.trim();

    if (!text) {
      return href ?? '';
    }

    return href ? `[${content}](${href.replace(/([()])/g, '\\$1')})` : content;
  },
});

turndownService.addRule('images', {
  filter: 'img',
  replacement: (content, node) => {
    const element = node as TurndownNode;
    const src = element.getAttribute('src') ?? '';
    const alt = (element.getAttribute('alt') ?? '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/[[\]]/g, '');

    return `![${alt}](${src.replace(/([()])/g, '\\$1')})`;
  },
});

turndownService.addRule('tables', {
  filter: 'table',
  replacement: (_content, node) => tableToMarkdown(node as TurndownNode),
});

/**
 * Sanitizes HTML and converts it into Markdown source.
 *
 * With `requireFormatting`, returns `null` for HTML that has nothing for
 * Markdown to preserve, such as plain paragraphs and line breaks.
 */
export const htmlToMarkdown = (
  html: string,
  { requireFormatting = false } = {}
): string | null => {
  if (!html.trim()) {
    return null;
  }

  const sanitized = pasteSanitizer.toDom(html);

  if (requireFormatting && !hasMarkdownFormatting(sanitized)) {
    return null;
  }

  return normalizeMarkdown(turndownService.turndown(sanitized));
};

export const hasSimplenoteSourceHtmlMarker = (
  html: string | null | undefined
): boolean => html?.includes(SIMPLENOTE_SOURCE_HTML_MARKER) ?? false;

type ClipboardPastePayload = {
  html?: string | null;
  plain?: string | null;
};

export const resolveClipboardPaste = (
  { html, plain }: ClipboardPastePayload,
  includePlainFallback = false
): string | null => {
  const plainText = plain ?? null;

  if (html && hasSimplenoteSourceHtmlMarker(html)) {
    return plainText && plainText.length > 0 ? plainText : null;
  }

  if (html) {
    // Apps like code editors copy unformatted text as one HTML block per line.
    // Converting that would only escape Markdown syntax and lose whitespace,
    // so prefer the plain text copied alongside it.
    const markdown = htmlToMarkdown(html, {
      requireFormatting: !!plainText?.trim(),
    });

    if (markdown) {
      return markdown;
    }
  }

  return includePlainFallback && plainText && plainText.length > 0
    ? plainText
    : null;
};

export const clipboardHtmlToMarkdown = (
  clipboardData: Pick<DataTransfer, 'getData'> | null | undefined
): string | null => {
  const html = clipboardData?.getData('text/html');
  const plain = clipboardData?.getData('text/plain');

  return resolveClipboardPaste({ html, plain });
};

const readClipboardItemText = async (
  item: ClipboardItemReader,
  type: string
): Promise<string | null> => {
  if (!item.types.includes(type)) {
    return null;
  }

  try {
    return await (await item.getType(type)).text();
  } catch (e) {
    return null;
  }
};

export const clipboardItemsHtmlToMarkdown = async (
  clipboardItems: ClipboardItemReader[] | null | undefined,
  includePlainFallback = true
): Promise<string | null> => {
  for (const item of clipboardItems ?? []) {
    if (!item.types.includes('text/html')) {
      continue;
    }

    const html = await readClipboardItemText(item, 'text/html');
    const plain = await readClipboardItemText(item, 'text/plain');
    const markdown = resolveClipboardPaste({ html, plain });

    if (markdown) {
      return markdown;
    }
  }

  if (includePlainFallback) {
    for (const item of clipboardItems ?? []) {
      const plain = await readClipboardItemText(item, 'text/plain');

      if (plain) {
        return plain;
      }
    }
  }

  return null;
};

export const insertMarkdownPaste = <Selection>(
  editor: RichPasteEditor<Selection>,
  markdown: string
): boolean => {
  if (markdown.length === 0) {
    return false;
  }

  const selections = editor.getSelections();

  if (!selections?.length) {
    return false;
  }

  const text = withCheckboxCharacters(markdown);

  editor.pushUndoStop();
  editor.executeEdits(
    'richPaste',
    selections.map((selection) => ({
      range: selection,
      text,
      forceMoveMarkers: true,
    }))
  );
  editor.pushUndoStop();

  return true;
};
