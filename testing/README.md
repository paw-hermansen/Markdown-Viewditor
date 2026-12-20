# Tests and Examples

Used with [Test Plan](TEST-PLAN.md) or just to see some examples 
of the supported markdown and extensions. For some tests the 
custom theme [theme-kaleidoscope.css](../docs/themes/theme-kaleidoscope.css) is helpful.
Git seems not to be able to save file properties so for the tests
with a read-only markdown file you will have to make one yourself.

Before the manual pass, run the **review runner**
(`npm run test:review`, [tools/review-runner/](tools/review-runner/)): it
exports every format × option combination headlessly, gates the
artifacts, and produces a `review.html` contact sheet + walkthrough
screenshots — most of the Test Plan's export and rendering rows become a
flip-through of that sheet instead of dialog driving.

For end-user documentation and guides, see the [docs](../docs/) folder.

## Custom Themes

1. Copy the example custom theme files `../docs/themes/theme-bubblegum.css`
   and `../docs/themes/theme-kaleidoscope.css` to the themes folder if
   you want them included in Markdown Viewditor:

| Platform | Path                                                                               |
| -------- | ---------------------------------------------------------------------------------- |
| Linux    | `~/.local/share/io.github.paw-hermansen.markdown-viewditor/themes/`                |
| macOS    | `~/Library/Application Support/io.github.paw-hermansen.markdown-viewditor/themes/` |
| Windows  | `%APPDATA%\io.github.paw-hermansen.markdown-viewditor\themes\`                     |

2. Open a markdown file, for example `Rendering-All.md`, in the Markdown Viewditor
3. The two custom themes should now be available to select from the
   themes dropdown at the top right

See [Custom Themes documentation](../docs/CustomThemes.md) for full reference.