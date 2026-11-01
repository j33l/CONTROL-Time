<!-- markdownlint-disable MD033 MD041 -->
<p align="center">
  <img src="./assets/icon.png" alt="CONTROL Time Icon" width="140" height="140" />
</p>

<h1 align="center">CONTROL Time</h1>

<p align="center">
  <a href="./LICENSE">
    <img alt="MIT License" src="https://img.shields.io/badge/License-MIT-green.svg" />
  </a>
  <img alt="Platform" src="https://img.shields.io/badge/Platform-Desktop%20%7C%20Mobile-blue" />
  <img alt="Built for Obsidian" src="https://img.shields.io/badge/Built%20for-Obsidian-7C3AED" />
</p>

## Time entry storage

Each day is stored in `CONTROL Time/YYYY-MM-DD_CT.md`. The YAML frontmatter is the
canonical, editable data; the Markdown body is a readable summary generated from it.
Entries contain an ID, name, category, UTC ISO start and end timestamps, and an IANA
time zone. Start and end must fall on the same local calendar day in the stored time
zone, except that a split entry may end exactly at midnight on the following local day.
IDs are stable identifiers for editing and deleting entries; the entry-creation
workflow will assign each new entry a UUID. Unsupported schema versions or invalid
entries are reported instead of being silently ignored.

Run **Open today's time entries** from the Command palette to create or open the
current day's file. Edit entries in its YAML frontmatter. Running the command again
after a plugin reload verifies that the plugin can reopen and parse those entries.

```yaml
controlTime:
  version: 1
  date: "2026-10-30"
  entries:
    - id: 550e8400-e29b-41d4-a716-446655440000
      name: Planning
      category: Work
      startUtc: "2026-10-30T16:00:00.000Z"
      endUtc: "2026-10-30T16:30:00.000Z"
      timeZone: America/Los_Angeles
```

## Clockify import

Run **Import time entries** from the Command palette or select **Import CSV** in
plugin settings, then choose a Clockify detailed report CSV. The CSV must include
`Start Date`, `Start Time`, `End Date`, and `End Time` columns. Description, task,
and project columns are used when present.

Select the time zone used by the report. ISO dates are detected automatically; for
slash-formatted dates, choose month/day/year or day/month/year when the order is
ambiguous. Entries are split at local midnight, including across daylight-saving
time changes. A project's name is matched to an existing category or created as a
new category; the selected fallback category is used only when a row has no project.
Existing daily entries are preserved, and exact duplicates are skipped.
