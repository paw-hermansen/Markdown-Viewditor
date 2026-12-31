/**
 * Shared option definitions for the Viewer’s block-visual “Download as PNG”
 * dialog. The resolution labels/default live here once so the ODT/DOCX
 * export dialogs and the image download dialog can never drift; the ids
 * come from the dependency-free `option-ids.ts` leaf.
 *
 * Keep this module a leaf (type-only imports + ids): the Viewer entry
 * bundle reads it without pulling in any exporter implementation.
 */
import type { OptionDef, OptionGroup } from "./types";
import {
  IMAGE_RESOLUTION_OPTION_ID,
  IMAGE_TRANSPARENT_BG_OPTION_ID,
} from "./option-ids";

/** Shared raster resolution choices (export dialogs and PNG downloads). */
export const RESOLUTION_CHOICES: NonNullable<OptionDef["choices"]> = [
  { value: 1, label: "1× (96 DPI)" },
  { value: 2, label: "2× (192 DPI) (default)" },
  { value: 3, label: "3× (288 DPI)" },
  { value: 4, label: "4× (384 DPI)" },
];

/** Option groups for the Viewer’s “Download as PNG” dialog. */
export function imageOptionGroups(): OptionGroup[] {
  return [
    {
      id: "image",
      label: "PNG image",
      options: [
        {
          id: IMAGE_RESOLUTION_OPTION_ID,
          label: "Resolution",
          hint: "PNG sharpness: 1× is 96 DPI; each step doubles the pixel dimensions.",
          kind: "select",
          value: 2,
          choices: [...RESOLUTION_CHOICES],
        },
        {
          id: IMAGE_TRANSPARENT_BG_OPTION_ID,
          label: "Transparent background",
          hint: "Off (default): matches the selected app theme, including its background. On: leaves the background transparent.",
          kind: "toggle",
          value: false,
        },
      ],
    },
  ];
}
