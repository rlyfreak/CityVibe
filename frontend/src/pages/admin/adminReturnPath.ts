const DEFAULT_RETURN_PATH = "/admin/places";
const RETURN_ORIGIN = "https://cityvibe.invalid";

export function adminReturnPath(value: unknown): string {
  if (typeof value !== "string" || !/^\/admin(?:[/?#]|$)/i.test(value) ||
      value.includes("\\") || [...value].some(char => char.charCodeAt(0) < 32)) {
    return DEFAULT_RETURN_PATH;
  }

  try {
    const { origin, pathname, search, hash } = new URL(value, RETURN_ORIGIN);
    const decoded = decodeURIComponent(pathname);
    if (origin !== RETURN_ORIGIN || !/^\/admin(?:\/|$)/i.test(pathname) ||
        /%(?:2f|5c)/i.test(pathname) || decoded.includes("//") ||
        /^\/admin\/login(?:\/|$)/i.test(decoded)) {
      return DEFAULT_RETURN_PATH;
    }
    return pathname + search + hash;
  } catch {
    return DEFAULT_RETURN_PATH;
  }
}
