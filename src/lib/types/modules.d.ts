declare module "markdown-it-task-lists" {
  import type MarkdownIt from "markdown-it";
  const taskLists: MarkdownIt.PluginSimple;
  export default taskLists;
}

declare module "highlightjs-lean4" {
  import type { LanguageFn } from "highlight.js";
  const lean4: LanguageFn;
  export default lean4;
}

declare module "markdown-it-footnote" {
  import type MarkdownIt from "markdown-it";
  const footnote: MarkdownIt.PluginSimple;
  export default footnote;
}

declare module "markdown-it-mark" {
  import type MarkdownIt from "markdown-it";
  const mark: MarkdownIt.PluginSimple;
  export default mark;
}

declare module "*?raw" {
  const content: string;
  export default content;
}

declare module "katex/contrib/mhchem" {
  // Side-effect module that registers \ce and \pu macros on the global katex instance.
  const mhchem: void;
  export default mhchem;
}
