/** True when running on macOS (user agent check; also drives chord choice). */
export function isMacPlatform(): boolean {
  return (
    typeof navigator !== "undefined" &&
    /Macintosh|Mac OS X/.test(navigator.userAgent)
  );
}

export function modLabel(shortcut: string): string {
  if (!isMacPlatform()) return shortcut;
  return shortcut
    .replace(/Ctrl\+?/g, "⌘")
    .replace(/Shift\+?/g, "⇧")
    .replace(/Alt\+?/g, "⌥");
}
