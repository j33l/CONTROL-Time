# Code Quality & Best Practices

Code quality ensures maintainability, reliability, and better user experience.

## Table of Contents
- [Remove Sample Code](#remove-sample-code)
- [Security Best Practices](#security-best-practices)
- [Custom Rule Messages](#custom-rule-messages)
- [Miscellaneous Rules](#miscellaneous-rules)

---

## Remove Sample Code

### Remove Sample Code
Rule: `obsidianmd/no-sample-code` | Severity: error | Fixable: no

Remove all sample/template code before publishing:
- Sample ribbon icons
- Example status bar items
- Template settings
- Boilerplate comments

---

### Rename Sample Class Names
Rule: `obsidianmd/sample-names` | Severity: error | Fixable: no

❌ **INCORRECT**:
```typescript
class MyPlugin extends Plugin { }
interface MyPluginSettings { }
class SampleSettingTab extends PluginSettingTab { }
class SampleModal extends Modal { }
```

✅ **CORRECT**:
```typescript
class TodoPlugin extends Plugin { }
interface TodoPluginSettings { }
class TodoSettingTab extends PluginSettingTab { }
class TodoModal extends Modal { }
```

Rationale: Rename placeholder class names from the sample plugin template (`MyPlugin`, `MyPluginSettings`, `SampleSettingTab`, `SampleModal`) to meaningful names for your plugin.

---

## Security Best Practices

### Avoid innerHTML and outerHTML
Rule: Best practice (no ESLint rule)

❌ **INCORRECT**:
```typescript
element.innerHTML = '<div>' + userContent + '</div>';
element.outerHTML = '<p>' + text + '</p>';
```

✅ **CORRECT**:
```typescript
// Use DOM API
const div = element.createDiv();
div.textContent = userContent;

// Or use Obsidian helpers
const div = createDiv();
div.setText(userContent);
```

Rationale: Using `innerHTML`/`outerHTML` is a security risk (XSS vulnerability). Use DOM API or Obsidian helper functions instead.

---

## Custom Rule Messages

### Use Custom Messages for Wrapped Rules
Rule: `obsidianmd/rule-custom-message` | Severity: error | Fixable: no

The `rule-custom-message` rule wraps standard ESLint rules (like `no-console`) with Obsidian-specific guidance. When the `recommended` config is enabled, this rule provides custom error messages that explain *why* a standard rule violation matters in the Obsidian plugin context.

Currently wraps:
- **`no-console`**: Reports `console.log` usage with an Obsidian-specific message recommending debug mode flags instead of production logging.

> **Note (main branch):** This rule was added after v0.1.9. It is included in the `recommended` config on the main branch but not yet published to npm.

---

## Miscellaneous Rules

### Don't Mutate Defaults with Object.assign
Rule: `obsidianmd/object-assign` | Severity: error | Fixable: no

Avoid calling `Object.assign` with exactly two arguments where the first argument is a variable with "default" in its name. This mutates the defaults object unexpectedly.

❌ **INCORRECT**:
```typescript
// Mutates DEFAULT_SETTINGS - subsequent calls see modified defaults!
Object.assign(DEFAULT_SETTINGS, userSettings);
```

✅ **CORRECT**:
```typescript
// Merge into a fresh object - defaults stay intact
Object.assign({}, DEFAULT_SETTINGS, userSettings);

// Or use spread syntax (preferred):
const settings = { ...DEFAULT_SETTINGS, ...userSettings };
```

Rationale: When the target of `Object.assign` is a variable holding default values (name contains "default"), the defaults object itself is mutated. Pass an empty `{}` as the first argument or use spread syntax to avoid unexpected side-effects.

---

### Organize Multi-File Plugins into Folders
Rule: Best practice (no ESLint rule)

✅ GOOD STRUCTURE:
```
my-plugin/
├── src/
│   ├── commands/
│   ├── modals/
│   ├── settings/
│   ├── utils/
│   └── main.ts
├── styles.css
├── manifest.json
└── README.md
```

Rationale: For plugins with multiple files, organize them into folders to improve maintainability and review processes.

---

### Validate manifest.json
Rule: `obsidianmd/validate-manifest` | Severity: error | Fixable: no

Ensure your `manifest.json` is valid:
```json
{
  "id": "unique-plugin-id",
  "name": "Plugin Name",
  "version": "1.0.0",
  "minAppVersion": "0.15.0",
  "description": "Short description",
  "author": "Your Name",
  "authorUrl": "https://...",
  "isDesktopOnly": false
}
```

---

### Validate LICENSE
Rule: `obsidianmd/validate-license` | Severity: error | Fixable: no

Your plugin must include a valid LICENSE file. The rule checks two things:

1. **Copyright holder**: The holder must not be "Dynalist Inc." (the Obsidian sample plugin's default). Change it to your name.
2. **Copyright year**: The year must be current. Update it when the year changes.

❌ **INCORRECT** (unchanged sample plugin LICENSE):
```
Copyright (C) 2021 by Dynalist Inc.
```

✅ **CORRECT**:
```
Copyright (C) 2024 by Your Name
```

Rule options:
```javascript
"obsidianmd/validate-license": ["error", {
  currentYear: 2026,           // Override the year check (defaults to current year)
  disableUnchangedYear: false, // Set true to skip year validation
}]
```

Rationale: The Obsidian sample plugin ships with Dynalist Inc. as copyright holder and an old year. Forgetting to update this before submission is a common mistake.
