const HTML_TAG_REGEX =
  /<(p|br|strong|b|em|i|s|del|u|code|pre|ul|ol|li|blockquote|h[1-6]|a|label|input|div|span)\b[^>]*>/i;

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  's',
  'del',
  'u',
  'code',
  'pre',
  'ul',
  'ol',
  'li',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'a',
  'label',
  'input',
  'span',
  'div',
]);

export function isHtmlContent(content: string): boolean {
  return HTML_TAG_REGEX.test(content);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/**
 * Convert plain text or HTML into TipTap-compatible HTML.
 */
export function toEditorHtml(content: string): string {
  if (!content) return '<p></p>';
  if (isHtmlContent(content)) {
    return sanitizeRichHtml(content);
  }
  const lines = content.split('\n');
  return lines
    .map((line) => (line.trim() === '' ? '<p></p>' : `<p>${escapeHtml(line)}</p>`))
    .join('');
}

/**
 * Strip HTML tags to plain readable text for search, collapsed previews, and AI classification.
 */
export function stripHtml(content: string): string {
  if (!content) return '';
  if (!isHtmlContent(content)) return content;

  const withBreaks = content
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|li|h[1-6]|blockquote|pre|div)>/gi, ' ');

  const withoutTags = withBreaks.replace(/<[^>]+>/g, '');
  return decodeBasicEntities(withoutTags).replace(/\s+/g, ' ').trim();
}

/**
 * Strict allowlist sanitizer for TipTap HTML output.
 * Removes dangerous tags, event handler attributes, and unsafe href protocols.
 */
export function sanitizeRichHtml(html: string): string {
  // Remove script/style/iframe/object/embed blocks entirely
  let clean = html
    .replace(/<(script|style|iframe|object|embed|svg)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|svg)[^>]*\/?>/gi, '');

  clean = clean.replace(
    /<(\/?)([a-zA-Z0-9-]+)([^>]*)>/g,
    (fullMatch, closingSlash: string, rawTag: string, rawAttrs: string) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) {
        return '';
      }
      if (closingSlash) {
        return `</${tag}>`;
      }

      // Preserve only safe attributes per tag
      const keptAttrs: string[] = [];

      if (tag === 'a') {
        const hrefMatch = rawAttrs.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const rawHref = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').trim();
        if (
          rawHref &&
          (/^(https?:|mailto:|\/|#)/i.test(rawHref) || !rawHref.includes(':'))
        ) {
          keptAttrs.push(`href="${escapeHtml(rawHref)}"`);
          keptAttrs.push('target="_blank"');
          keptAttrs.push('rel="noopener noreferrer nofollow"');
        }
      }

      if (tag === 'ul' || tag === 'li') {
        const dataType = rawAttrs.match(/data-type\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        if (dataType && (dataType[1] || dataType[2]) === 'taskList') {
          keptAttrs.push('data-type="taskList"');
        }
        if (dataType && (dataType[1] || dataType[2]) === 'taskItem') {
          keptAttrs.push('data-type="taskItem"');
        }
        const dataChecked = rawAttrs.match(/data-checked\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        if (dataChecked) {
          const val = (dataChecked[1] || dataChecked[2]) === 'true' ? 'true' : 'false';
          keptAttrs.push(`data-checked="${val}"`);
        }
      }

      if (tag === 'input') {
        const typeMatch = rawAttrs.match(/type\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        if ((typeMatch?.[1] || typeMatch?.[2]) !== 'checkbox') {
          return '';
        }
        keptAttrs.push('type="checkbox"');
        if (/\bchecked\b/i.test(rawAttrs)) {
          keptAttrs.push('checked');
        }
      }

      if (tag === 'p' && /is-empty/.test(rawAttrs)) {
        // Ignore TipTap placeholder class
      }

      const selfClosing = fullMatch.endsWith('/>') || tag === 'br' || tag === 'input';
      const attrString = keptAttrs.length > 0 ? ` ${keptAttrs.join(' ')}` : '';
      return selfClosing ? `<${tag}${attrString} />` : `<${tag}${attrString}>`;
    }
  );

  return clean;
}

/**
 * Toggle the Nth task checkbox in TipTap taskList HTML.
 */
export function toggleTaskCheckboxInHtml(html: string, targetIndex: number): string {
  let itemIndex = -1;
  return html.replace(
    /<li([^>]*data-type="taskItem"[^>]*)>([\s\S]*?)<\/li>/gi,
    (match, liAttrs: string, inner: string) => {
      itemIndex++;
      if (itemIndex !== targetIndex) return match;

      const currentlyChecked = /data-checked="true"/i.test(liAttrs);
      const nextChecked = !currentlyChecked;

      const updatedLiAttrs = /data-checked=/i.test(liAttrs)
        ? liAttrs.replace(/data-checked="(?:true|false)"/i, `data-checked="${nextChecked}"`)
        : `${liAttrs} data-checked="${nextChecked}"`;

      const updatedInner = inner.replace(
        /<input([^>]*type="checkbox"[^>]*)>/i,
        (_inMatch, inAttrs: string) => {
          const cleaned = inAttrs.replace(/\s*checked(?:="[^"]*")?/gi, '').replace(/\s*\/$/, '');
          return nextChecked
            ? `<input${cleaned} checked />`
            : `<input${cleaned} />`;
        }
      );

      return `<li${updatedLiAttrs}>${updatedInner}</li>`;
    }
  );
}
