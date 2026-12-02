import DOMPurify from "isomorphic-dompurify";

/**
 * Strips ALL HTML tags and control characters for plain-text fields
 * (complaints, WhatsApp messages, visitor names, feedback descriptions).
 */
export function sanitizePlainText(input: string): string {
  const stripped = DOMPurify.sanitize(input, {
    ALLOWED_TAGS: [],
    ALLOWED_ATTR: [],
  });
  return stripped.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

/**
 * Sanitizes notice/announcement rich text to a strict safe subset of tags.
 * Blocks scripts, event handlers, iframes, SVGs, and javascript: URIs.
 */
export function sanitizeRichText(input: string): string {
  return DOMPurify.sanitize(input, {
    ALLOWED_TAGS: ["p", "br", "strong", "em", "ul", "ol", "li", "h3", "h4", "blockquote"],
    ALLOWED_ATTR: [],
    ALLOW_DATA_ATTR: false,
  }).trim();
}

/**
 * Escapes WhatsApp markdown formatting characters (*, _, ~, `, \) in user-supplied fields
 * so residents cannot spoof official Managing Committee formatting in the WhatsApp group.
 */
export function escapeWhatsAppMarkdown(input: string): string {
  return sanitizePlainText(input).replace(/([*_~`\\])/g, "\\$1");
}
