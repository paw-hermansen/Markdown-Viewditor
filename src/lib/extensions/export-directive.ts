import { registerExtensionSchema } from "./registry";
import type { FenceOptionSchema } from "./types";

/**
 * Document-directive schema for the `export` namespace — settings that
 * control what leaves the document as output (HTML, PDF/print, ODT, DOCX),
 * as opposed to how it renders on screen.
 *
 *   <!-- export: skip -->    omit the following blocks from exports
 *   <!-- export: !skip -->   include them again
 *
 * The directive follows the same grammar as the extension directives
 * (`<!-- math: fontsize=1.4 -->`) and the same "until changed" semantics:
 * a setting applies to the rest of the document or until another document
 * directive changes it. The namespace is catch-all on purpose — `skip` has
 * no sensible per-format meaning; future per-export settings can join this
 * schema as new keys (e.g. `pdf.pagebreak`) without breaking `export: skip`.
 *
 * The export pipeline's skip filter lives in `src/lib/export/skip.ts`;
 * rendering is never affected — skipped blocks still show in the viewer.
 */
export const EXPORT_DIRECTIVE_SCHEMA: FenceOptionSchema = {
  skip: {
    type: "boolean",
    default: false,
    description:
      "Exclude the following blocks from exports (HTML, PDF/print, ODT, DOCX) until re-enabled with !skip.",
  },
};

/** Register the `export` directive namespace. Idempotent. */
export function registerExportDirectiveSchema(): void {
  registerExtensionSchema("export", EXPORT_DIRECTIVE_SCHEMA);
}
