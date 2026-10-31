# ESLint Setup & Integration

How to install, configure, and run `eslint-plugin-obsidianmd` for automatic checking of Obsidian plugin guidelines.

## Table of Contents
- [Installation](#installation)
- [Configuration](#configuration)
- [Running ESLint](#running-eslint)
- [Auto-Fixable Rules](#auto-fixable-rules)
- [Rule Reference Map](#rule-reference-map)
- [Registered Globals](#registered-globals)
- [IDE Integration](#ide-integration)
- [CI/CD Integration](#cicd-integration)
- [Claude Workflow](#claude-workflow)
- [Unreleased Changes (main branch)](#unreleased-changes-main-branch)

---

## Installation

```bash
npm install --save-dev eslint eslint-plugin-obsidianmd
```

The plugin requires ESLint v9+ (flat config format).

---

## Configuration

Create `eslint.config.mjs` in your project root:

### Recommended (TypeScript sources only)

```javascript
import obsidianmd from "eslint-plugin-obsidianmd";

export default [
  ...obsidianmd.configs.recommended,
];
```

### Recommended with locale file checks

```javascript
import obsidianmd from "eslint-plugin-obsidianmd";

export default [
  // Also lints en*.json, en*.ts, en*.js locale files for sentence case
  ...obsidianmd.configs.recommendedWithLocalesEn,
];
```

### With custom rule overrides

```javascript
import obsidianmd from "eslint-plugin-obsidianmd";

export default [
  ...obsidianmd.configs.recommended,
  {
    rules: {
      "obsidianmd/ui/sentence-case": ["warn", {
        brands: ["Obsidian", "GitHub"],
        acronyms: ["API", "URL", "HTML"],
        enforceCamelCaseLower: true,
      }],
    },
  },
];
```

---

## Running ESLint

### Command line

```bash
# Check all files
npx eslint .

# Auto-fix fixable issues
npx eslint --fix .

# Check specific files
npx eslint src/main.ts src/settings.ts
```

### package.json scripts

```json
{
  "scripts": {
    "lint": "eslint .",
    "lint:fix": "eslint --fix ."
  }
}
```

Then run with:
```bash
npm run lint
npm run lint:fix
```

---

## Auto-Fixable Rules

The following 8 rules support `--fix` for automatic correction:

| Rule ID | What it fixes |
|---------|---------------|
| `obsidianmd/detach-leaves` | Removes `detachLeavesOfType()` calls from `onunload()` |
| `obsidianmd/settings-tab/no-problematic-settings-headings` | Removes problematic words from settings headings |
| `obsidianmd/ui/sentence-case` | Converts Title Case to sentence case in UI strings |
| `obsidianmd/ui/sentence-case-json` | Converts Title Case to sentence case in JSON locale files |
| `obsidianmd/ui/sentence-case-locale-module` | Converts Title Case to sentence case in TS/JS locale modules |
| `obsidianmd/validate-license` | Updates copyright year in LICENSE file |
| `obsidianmd/commands/no-command-in-command-id` | Removes "command" from command IDs |
| `obsidianmd/commands/no-command-in-command-name` | Removes "command" from command names |

---

## Rule Reference Map

All 28 rules in `eslint-plugin-obsidianmd` mapped to their skill reference files:

| Rule ID | Severity | Fixable | Reference |
|---------|----------|---------|-----------|
| `obsidianmd/commands/no-command-in-command-id` | error | Yes | [ui-ux.md](ui-ux.md) |
| `obsidianmd/commands/no-command-in-command-name` | error | Yes | [ui-ux.md](ui-ux.md) |
| `obsidianmd/commands/no-default-hotkeys` | error | No | [ui-ux.md](ui-ux.md) |
| `obsidianmd/commands/no-plugin-id-in-command-id` | error | No | [ui-ux.md](ui-ux.md) |
| `obsidianmd/commands/no-plugin-name-in-command-name` | error | No | [ui-ux.md](ui-ux.md) |
| `obsidianmd/detach-leaves` | error | Yes | [memory-management.md](memory-management.md) |
| `obsidianmd/hardcoded-config-path` | error | No | [file-operations.md](file-operations.md) |
| `obsidianmd/no-forbidden-elements` | error | No | [css-styling.md](css-styling.md) |
| `obsidianmd/no-plugin-as-component` | error | No | [memory-management.md](memory-management.md) |
| `obsidianmd/no-sample-code` | error | No | [code-quality.md](code-quality.md) |
| `obsidianmd/no-static-styles-assignment` | error | No | [css-styling.md](css-styling.md) |
| `obsidianmd/no-tfile-tfolder-cast` | error | No | [type-safety.md](type-safety.md) |
| `obsidianmd/no-view-references-in-plugin` | error | No | [memory-management.md](memory-management.md) |
| `obsidianmd/object-assign` | error | No | [code-quality.md](code-quality.md) |
| `obsidianmd/platform` | error | No | [api-patterns.md](api-patterns.md) |
| `obsidianmd/prefer-abstract-input-suggest` | error | No | [api-patterns.md](api-patterns.md) |
| `obsidianmd/prefer-file-manager-trash-file` | error | No | [file-operations.md](file-operations.md) |
| `obsidianmd/regex-lookbehind` | error | No | [api-patterns.md](api-patterns.md) |
| `obsidianmd/rule-custom-message` | error | No | [code-quality.md](code-quality.md) |
| `obsidianmd/sample-names` | error | No | [code-quality.md](code-quality.md) |
| `obsidianmd/settings-tab/no-manual-html-headings` | error | No | [ui-ux.md](ui-ux.md) |
| `obsidianmd/settings-tab/no-problematic-settings-headings` | error | Yes | [ui-ux.md](ui-ux.md) |
| `obsidianmd/ui/sentence-case` | warn | Yes | [ui-ux.md](ui-ux.md) |
| `obsidianmd/ui/sentence-case-json` | warn | Yes | [ui-ux.md](ui-ux.md) |
| `obsidianmd/ui/sentence-case-locale-module` | warn | Yes | [ui-ux.md](ui-ux.md) |
| `obsidianmd/validate-license` | error | Yes | [code-quality.md](code-quality.md) |
| `obsidianmd/validate-manifest` | error | No | [code-quality.md](code-quality.md) |
| `obsidianmd/vault/iterate` | error | No | [file-operations.md](file-operations.md) |

---

## Registered Globals

The plugin registers these Obsidian-specific globals so ESLint does not flag them as undefined:

**Always registered** (17 globals):
`activeDocument`, `activeWindow`, `ajaxPromise`, `ajax`, `createDiv`, `createEl`, `createFragment`, `createSpan`, `createSvg`, `fish`, `isBoolean`, `sleep`, `DOMPurify`, `i18next`, `moment`, `ClipboardJS`, `pdfjsLib`

**Conditionally registered** (when `globals.node: true` in config):
`NodeJS` namespace

---

## IDE Integration

### VS Code

1. Install the [ESLint extension](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) (`dbaeumer.vscode-eslint`)
2. The extension automatically picks up `eslint.config.mjs`
3. Optional — enable auto-fix on save in `.vscode/settings.json`:

```json
{
  "editor.codeActionsOnSave": {
    "source.fixAll.eslint": "explicit"
  },
  "eslint.useFlatConfig": true
}
```

---

## CI/CD Integration

### GitHub Actions

```yaml
name: Lint
on: [push, pull_request]

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci
      - run: npx eslint .
```

---

## Claude Workflow

When developing an Obsidian plugin with Claude, the recommended workflow is:

1. **Write code** following these skill guidelines
2. **Run ESLint** to catch any violations: `npx eslint .`
3. **Auto-fix** what can be fixed: `npx eslint --fix .`
4. **Manually fix** remaining issues using the rule reference map above
5. **Verify** with a final lint pass: `npx eslint .`

---

## Unreleased Changes (main branch)

<!-- Update this section when a new version is released -->

The following changes exist on the `eslint-plugin-obsidianmd` main branch but are **not yet published to npm** (latest npm release is v0.1.9):

- **New rule: `rule-custom-message`** — Wraps standard ESLint rules (currently `no-console`) with Obsidian-specific error messages. Included in the `recommended` config on main branch.
- **`ui/sentence-case` enhancements** — Leading parentheses and emoji are now ignored when checking capitalization. The `DEFAULT_BRANDS` list has been expanded.
- **`no-static-styles-assignment` enhancements** — `setCssProps` and `setCssStyles` now only allow CSS custom properties (values prefixed with `--`). Warning messages have been updated.

These changes will be included in the next npm release. Until then, they only apply if you install directly from the GitHub main branch:

```bash
npm install --save-dev eslint-plugin-obsidianmd@github:obsidianmd/eslint-plugin
```
