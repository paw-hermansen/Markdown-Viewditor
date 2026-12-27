// Reactive stand-in for `$lib/stores/settings.svelte` in Editor tests. Backed
// by `$state` like the real store, so runtime setting changes re-run the
// editor's `$effect`s (a plain-object mock would not).
export const settingsState = $state({
  editorLineNumbers: true,
  editorWordWrap: false,
  editorFontSize: 14,
  editorFontFamily: "monospace",
  markdownLevel: "basic",
  enabledFeatures: [] as string[],
});
