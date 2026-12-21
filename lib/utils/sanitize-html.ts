import DOMPurify from 'dompurify';

import { normalizeSafeImageSrc, normalizeSafeLinkHref } from './url-safety';

/**
 * Whether to keep an attribute
 *
 * `true` keeps the value as-is. A function returns the value to keep,
 * possibly normalized, or `null` to drop the attribute.
 */
export type AttributeRule = true | ((value: string) => string | null);

export type SanitizerRules = {
  /**
   * Tags to keep
   *
   * Any other tag is removed but its children are kept,
   * unless it's listed in `forbiddenTags`.
   */
  allowedTags: string[];

  /**
   * Tags removed together with all of their children
   *
   * These are added to DOMPurify's own list
   */
  forbiddenTags: string[];

  /**
   * Attributes to keep, by tag; all others are removed
   *
   * Note! Before adding more attributes here
   *       make sure that we don't open up an
   *       attribute which could allow for a
   *       snippet of code to execute, such
   *       as `onclick` or `onmouseover`
   */
  attributes: Record<string, Record<string, AttributeRule>>;

  /** Text to show in place of an image whose `src` we reject */
  imageText?: (alt: string) => string;

  /** Elements to remove together with their children, e.g. hidden ones */
  isRemoved?: (element: Element) => boolean;

  /** Final changes to each kept element, after its attributes are cleaned */
  transformElement?: (element: Element) => void;
};

export type Sanitizer = {
  toHtml: (html: string) => string;
  toDom: (html: string) => HTMLElement;
};

const keep = true;

const oneOf =
  (...allowed: string[]) =>
  (value: string) =>
    allowed.includes(value) ? value : null;

const textAlign = oneOf(
  'text-align:center;',
  'text-align:left;',
  'text-align:right;'
);

/**
 * Rules for rendered notes, and the defaults that other uses start from
 */
export const noteRules: SanitizerRules = {
  allowedTags: [
    'a',
    'article',
    'b',
    'br',
    'blockquote',
    'cite',
    'code',
    'dd',
    'del',
    'div',
    'dt',
    'em',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'hr',
    'i',
    'img',
    'input', // only checkboxes
    'ins',
    'kbd',
    'li',
    'ol',
    'p',
    'pre',
    's',
    'span',
    'strong',
    'sub',
    'sup',
    'table',
    'tbody',
    'td',
    'th',
    'thead',
    'tr',
    'tt',
    'ul',
  ],
  forbiddenTags: [
    'head',
    'html',
    'iframe',
    'link',
    'meta',
    'object',
    'script',
    'style',
  ],
  attributes: {
    a: { href: normalizeSafeLinkHref, alt: keep, rel: keep, title: keep },
    img: { alt: keep, src: normalizeSafeImageSrc, title: keep, width: keep },
    input: { checked: keep, disabled: keep, type: keep },
    // allow 'task-list-item' class for List items according to GFM
    li: { class: oneOf('task-list-item') },
    ol: { start: keep },
    td: { style: textAlign },
    th: { style: textAlign },
  },
  transformElement: (element) => {
    const tagName = element.nodeName.toLowerCase();

    const href = 'a' === tagName && element.getAttribute('href');
    if (href && !href.startsWith('mailto:')) {
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'external noopener noreferrer');
    }

    // add `list-style:none` for 'task-list-item's
    if (
      'li' === tagName &&
      element.getAttribute('class') === 'task-list-item'
    ) {
      element.setAttribute('style', 'list-style: none;');
    }
  },
};

/**
 * Creates a sanitizer that keeps only what the given rules allow
 *
 * @param rules what to keep
 * @returns functions that sanitize HTML into a string or a DOM tree
 */
export const createSanitizer = (rules: SanitizerRules): Sanitizer => {
  const forbiddenTags = new Set(rules.forbiddenTags);
  const attributes = new Map(
    Object.entries(rules.attributes).map(([tagName, rule]) => [
      tagName,
      new Map(Object.entries(rule)),
    ])
  );

  const config = {
    ALLOWED_TAGS: rules.allowedTags,
    // the per-tag rules are applied in the `uponSanitizeAttribute` hook
    ALLOWED_ATTR: [
      ...new Set(Object.values(rules.attributes).flatMap(Object.keys)),
    ],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    ADD_FORBID_CONTENTS: rules.forbiddenTags,
    // DOMPurify's default list plus `simplenote:` for links between notes.
    // Links and images have already been through url-safety by this point.
    ALLOWED_URI_REGEXP:
      /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|simplenote):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  };

  // A private instance so these hooks don't leak into other DOMPurify users
  const purify = DOMPurify(window);

  purify.addHook('uponSanitizeElement', (node, { tagName }) => {
    // DOMPurify drops forbidden tags itself, so only check the rest
    if (node.nodeType !== Node.ELEMENT_NODE || forbiddenTags.has(tagName)) {
      return;
    }

    const element = node as Element;

    if (
      ('input' === tagName && 'checkbox' !== element.getAttribute('type')) ||
      rules.isRemoved?.(element)
    ) {
      element.remove();
    }
  });

  purify.addHook('uponSanitizeAttribute', (node, data) => {
    const rule = attributes
      .get(node.nodeName.toLowerCase())
      ?.get(data.attrName);
    if (!rule) {
      data.keepAttr = false;
      return;
    }

    const value = rule === true ? data.attrValue : rule(data.attrValue);

    if (value === null) {
      data.keepAttr = false;
      return;
    }

    data.attrValue = value;
  });

  purify.addHook('afterSanitizeAttributes', (node) => {
    // swap an image whose src we rejected for its alt text
    if ('img' === node.nodeName.toLowerCase() && !node.hasAttribute('src')) {
      const alt = node.getAttribute('alt') ?? '';
      node.replaceWith(rules.imageText ? rules.imageText(alt) : alt);
      return;
    }

    rules.transformElement?.(node);
  });

  // DOMPurify returns its input unchanged if it can't run, so fail closed
  return {
    toHtml: (html) => (purify.isSupported ? purify.sanitize(html, config) : ''),
    toDom: (html) => {
      const body = purify.isSupported
        ? purify.sanitize(html, { ...config, RETURN_DOM: true })
        : null;
      // RETURN_DOM gives null for input it can't parse
      return (body as HTMLElement | null) ?? document.createElement('body');
    },
  };
};

const noteSanitizer = createSanitizer(noteRules);

/**
 * Sanitizes input HTML for security and styling
 *
 * @param content unverified HTML
 * @returns sanitized HTML
 */
export const sanitizeHtml = (content: string): string =>
  noteSanitizer.toHtml(content);
