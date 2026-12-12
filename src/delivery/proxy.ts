/**
 * Rewrites an upstream download URL using a proxy template.
 *
 * Supported placeholders:
 * - `{url}`: raw original URL
 * - `{encodedUrl}`: encodeURIComponent(originalUrl)
 * - `{host}`: URL host (hostname + optional port)
 * - `{path}`: pathname + search without leading slash
 *
 * If the template contains no placeholders, the original URL is appended after a single `/`.
 */
export function rewriteWithProxy(originalUrl: string, template: string): string {
  const parsed = new URL(originalUrl);
  const hasPlaceholder =
    template.includes("{url}") ||
    template.includes("{encodedUrl}") ||
    template.includes("{host}") ||
    template.includes("{path}");

  if (!hasPlaceholder) {
    return `${template.replace(/\/+$/, "")}/${originalUrl}`;
  }

  const cleanPath = `${parsed.pathname.replace(/^\/+/, "")}${parsed.search}`;
  return template
    .replaceAll("{url}", originalUrl)
    .replaceAll("{encodedUrl}", encodeURIComponent(originalUrl))
    .replaceAll("{host}", parsed.host)
    .replaceAll("{path}", cleanPath);
}
