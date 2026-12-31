/** Authentication redirects must remain on the current browser origin.
 * Never feed an untrusted query value directly to Next's client router. */
export function safeAuthDestination(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\x00-\x1f\x7f]/.test(value)) return "/";
  try {
    // Encoded leading slashes/backslashes must not become a network-path URL.
    const path = decodeURIComponent(value.split(/[?#]/, 1)[0]);
    if (path.startsWith("//") || /[\\\x00-\x1f\x7f]/.test(path)) return "/";
    if (new URL(value, "https://lot-logic.invalid").origin !== "https://lot-logic.invalid") return "/";
  } catch { return "/"; }
  return value;
}
