/**
 * One small fixture per registered language, used by the grammar contract
 * test. Each fixture is deliberately tiny but token-rich: it should touch the
 * language's comment, string, keyword and number tokens so the test sees the
 * classes a real document would produce.
 *
 * Every key of the highlight.js registry must appear here (and vice versa) —
 * `grammars-contract.test.ts` enforces it.
 */
export const FIXTURES: Record<string, string> = {
  javascript: `const greet = (name) => \`hi \${name}\`; // say hi\n/** @param {string} s */\nconsole.log(greet("x"), 1.5);`,
  typescript: `type Id = number;\nfunction f(x: Id): string { return \`\${x}\`; }\nclass A extends B { private y = 1; }`,
  python: `def greet(name: str) -> str:\n    # say hi\n    return f"hi {name}"`,
  css: `.btn:hover { color: #fff; margin: 1px; }\n@media (min-width: 10px) { .a { --v: 2; } }`,
  xml: `<?xml version="1.0"?><a href="x" b='2'>t</a><!-- note -->`,
  json: `{"a": 1, "b": [true, null], "c": "s"}`,
  bash: `#!/bin/bash\n# note\nfor f in *.txt; do\n  echo "$f" | grep -q x && exit 1\ndone`,
  markdown: `# Head\n\n- item **bold** *em* \`code\`\n> quote\n[link](url)\n`,
  sql: `SELECT a, COUNT(*) FROM t WHERE x = 's' -- note\nGROUP BY a;`,
};
