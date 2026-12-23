import {
  clipboardRules,
  collapseWhitespace,
  htmlToMarkdown,
  SIMPLENOTE_SOURCE_HTML_MARKER,
} from './html-to-markdown';
import { renderNoteToHtmlIfReady } from '../render-note-to-html';
import { createSanitizer } from '../sanitize-html';
import { withCheckboxSyntax } from '../task-transform';
import { normalizeSafeImageSrc } from '../url-safety';

const monacoClipboardMetadata = 'vscode-editor-data';

type ClipboardWriter = Pick<DataTransfer, 'setData'> &
  Partial<Pick<DataTransfer, 'clearData' | 'getData'>>;

type ClipboardPayload = {
  html?: string | null;
  plain: string;
};

const textFromHtml = (html: string): string => {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
};

const copySanitizer = createSanitizer({
  ...clipboardRules,
  // the tags copy has always kept; paste also takes these from other apps
  allowedTags: clipboardRules.allowedTags.filter(
    (tag) => !['article', 'section', 'strike'].includes(tag)
  ),
  attributes: {
    ...clipboardRules.attributes,
    // tidy alt text for other apps, and drop it when empty
    img: {
      alt: (alt) => collapseWhitespace(alt) || null,
      src: normalizeSafeImageSrc,
    },
  },
  // copied checkboxes are read-only
  transformElement: (element) => {
    if ('input' === element.nodeName.toLowerCase()) {
      element.setAttribute('disabled', '');
    }
  },
});

export const sanitizeClipboardHtml = (html: string): string =>
  copySanitizer.toHtml(html);

export const buildSourceClipboardPayload = (
  plainText: string,
  markdownEnabled: boolean
): ClipboardPayload => {
  const plain = withCheckboxSyntax(plainText);

  if (!markdownEnabled) {
    return { plain };
  }

  const renderedHtml = renderNoteToHtmlIfReady(plain);

  return {
    plain,
    html: renderedHtml
      ? `${SIMPLENOTE_SOURCE_HTML_MARKER}${sanitizeClipboardHtml(renderedHtml)}`
      : null,
  };
};

export const buildPreviewClipboardPayload = (
  content: string,
  markdownEnabled: boolean,
  fallbackText = ''
): ClipboardPayload => {
  if (!markdownEnabled) {
    return { plain: withCheckboxSyntax(fallbackText || content) };
  }

  const renderedHtml = renderNoteToHtmlIfReady(content);

  if (!renderedHtml) {
    return { plain: withCheckboxSyntax(fallbackText || content) };
  }

  const html = sanitizeClipboardHtml(renderedHtml);

  return {
    html,
    plain: htmlToMarkdown(html) ?? textFromHtml(html) ?? fallbackText,
  };
};

export const writeClipboardPayload = (
  clipboardData: ClipboardWriter,
  payload: ClipboardPayload
): boolean => {
  try {
    clipboardData.clearData?.('text/html');
    clipboardData.clearData?.(monacoClipboardMetadata);
    clipboardData.setData('text/plain', payload.plain);

    if (payload.html) {
      clipboardData.setData('text/html', payload.html);
    }

    return true;
  } catch (e) {
    return false;
  }
};

export const selectionIsInsideNode = (
  node: Node,
  selection: Selection | null
): boolean => {
  if (!selection || selection.rangeCount === 0) {
    return false;
  }

  const anchorNode = selection.anchorNode;
  const focusNode = selection.focusNode;

  return (
    !!anchorNode &&
    !!focusNode &&
    node.contains(anchorNode) &&
    node.contains(focusNode)
  );
};

export const shouldCopyWholePreview = (
  node: HTMLElement,
  selection: Selection | null,
  activeElement: Element | null
): boolean => {
  if (selection && !selection.isCollapsed) {
    return false;
  }

  return (
    node.contains(activeElement) ||
    activeElement === node ||
    selectionIsInsideNode(node, selection)
  );
};
