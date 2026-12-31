# tab-organize

<p align="center">
  <strong>Preview first. Clean tabs in one click.</strong><br>
  A local-only Manifest V3 browser extension for Microsoft Edge and Google Chrome that deduplicates tabs, groups them by website, and sorts by Traditional Chinese stroke order.
</p>

<p align="center">
  <a href="https://github.com/AnnihilationWizard/tab-organize/releases/tag/v1.2.2"><img src="https://img.shields.io/badge/Version-1.2.2-green.svg" alt="Version 1.2.2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="MIT License"></a>
  <a href="manifest.json"><img src="https://img.shields.io/badge/Edge%20%2F%20Chrome-116%2B-0078D4.svg" alt="Edge / Chrome 116+"></a>
  <a href="PRIVACY.md"><img src="https://img.shields.io/badge/Manifest%20V3-Local--only-6E7681.svg" alt="Manifest V3 Local-only"></a>
  <a href="test/"><img src="https://img.shields.io/badge/Tests-27%20passing-3FB950.svg" alt="27 tests passing"></a>
</p>

<p align="center">
  <a href="#how-it-works">How it works</a> ·
  <a href="#install">Install</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#limitations">Limitations</a> ·
  <a href="#development">Development</a> ·
  <a href="https://github.com/AnnihilationWizard/tab-organize/releases">Releases</a>
</p>

![Tab Organizer overview showing duplicate removal, website grouping, and stroke-order sorting](store-assets/promo-large-1400x560.png)

*Overview of the organize flow: deduplicate tabs, group by website, and keep ungrouped tabs cleanly at the bottom.*

When vertical tabs pile up across dozens of sites, duplicates creep in and manual tab groups drift into mixed bags. **tab-organize** (**分頁整理助手**) opens in your browser's Side Panel, builds a full preview of every planned change first, and lets you clean up in one click—with per-item opt-out, undo, and JSON backup built in.

> [!NOTE]
> Built as a pure ES-module Manifest V3 extension with **zero external dependencies**. Everything runs locally in your browser with no network calls and no access to webpage content or cookies. Requires **Microsoft Edge 116+** or **Google Chrome 116+** for the Side Panel API. The extension interface is written in Traditional Chinese (`zh-TW`).

## How it works

| Step | What happens |
| --- | --- |
| 1. Scan & preview | Opens in the Side Panel, scans the current window (or all windows), and lists every duplicate, group action, and ungroup action before touching a single tab. |
| 2. Deduplicate tabs | Flags duplicate URLs (standard mode strips `#fragment` and trailing `/` while preserving queries and SPA `#/` routes) and keeps tabs by priority: `pinned` > `active` > `audible` > `grouped` > `earliest`. Pinned tabs are never closed. |
| 3. Group by website | Dynamically groups tabs by website without hardcoded site lists (e.g., `*.github.com` → `github.com`, `*.github.io` → `github.io`), normalizes old group names, merges duplicate same-site groups, and moves stray tabs under the minimum threshold (default `2`) out of mixed groups. |
| 4. Sort & arrange | Sorts all groups, tabs inside each group, and ungrouped tabs by Traditional Chinese stroke order (`zh-Hant-TW-u-co-stroke`), moves all ungrouped non-pinned tabs below the last group, and optionally collapses inactive groups. |

| Before organizing (Side Panel preview) | After organizing (grouped & sorted) |
| --- | --- |
| ![Before organizing: 4 ungrouped vertical tabs with Side Panel preview](store-assets/screenshot-1.png) | ![After organizing: collapsed github.com and expanded youtube.com groups with completion banner](store-assets/screenshot-2.png) |

## Install

### Microsoft Edge

1. Download the repository (or a release archive) and unzip it to a local folder.
2. Open `edge://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the `tab-organize` folder.
4. Pin **分頁整理助手** to the toolbar and click its icon to open the Side Panel.

### Google Chrome

1. Download the repository (or a release archive) and unzip it to a local folder.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the `tab-organize` folder.
4. Pin **分頁整理助手** to the toolbar and click its icon to open the Side Panel.

<details>
<summary>Clone from Git or build a store-ready ZIP</summary>

```bash
git clone https://github.com/AnnihilationWizard/tab-organize.git
cd tab-organize
npm run package
```

`npm run package` builds `dist/tab-organize-v1.2.2.zip` using Node's built-in `zlib` module and includes only the 12 runtime extension files (`manifest.json`, `background.js`, `sidepanel.*`, `core/*`, `icons/*`).

</details>

## Usage

Click the toolbar icon to open the Side Panel. Review the preview, uncheck any individual duplicate or group change you want to skip, or click **前往** to inspect a tab directly, then click **執行整理**.

### Configurable options

| Option | Default | Behavior |
| --- | --- | --- |
| Scope | Current window | Organize only the active window or all normal browser windows independently. |
| Deduplication mode | Standard | `standard` strips `#anchors` and trailing `/` (keeping SPA `#/` routes); `strict` requires exact URLs; `loose` also strips common tracking params (`utm_*`, `fbclid`, `gclid`, etc.). |
| Grouping granularity | Root domain | Groups subdomains together (`docs.github.com` → `github.com`, `*.github.io` → `github.io`) while keeping multi-part TLDs (`.com.tw`, `.co.jp`, etc.) and shared hosts (`vercel.app`, `netlify.app`, `pages.dev`, etc.) separate; switch to `hostname` to keep subdomains separate. |
| Existing groups policy | Regroup all (`regroupAll`) | Ensures every website group contains only tabs from that site and disbands mixed or below-threshold groups; switch to `ungroupedOnly` to keep manual mixed groups untouched. |
| Minimum group size | `2` tabs | Minimum tabs required to form or keep a website group (`1`–`10`). |
| Layout & sorting | Stroke order + ungrouped at bottom | Sorts groups and tabs with `zh-Hant-TW-u-co-stroke`, moves ungrouped tabs below the last group, and collapses groups that do not contain the active tab. |

### Safety & recovery

| Control | Behavior |
| --- | --- |
| Live staleness notice | Watches tab and group events while the preview is open and prompts you to refresh if tabs change before execution. |
| Undo closed tabs | Reopens tabs closed by the last organize run from the local pre-run snapshot. |
| Undo group changes | Ungroups newly created groups and restores renamed existing group titles. |
| Export JSON backup | Downloads a local `tabs-backup-<timestamp>.json` snapshot of open windows, tabs, and groups. |

## Privacy

**tab-organize** runs 100% locally. It requests **no `host_permissions`**, sends no data to any server, collects no telemetry, and never reads webpage DOM content or cookies.

| Permission | Why it is needed |
| --- | --- |
| `tabs` | Read tab titles/URLs to plan actions, close selected duplicates, reorder tabs, and restore undone tabs. |
| `tabGroups` | Read existing tab groups and create, merge, rename, collapse, or ungroup tabs. |
| `sidePanel` | Display the interactive preview and undo controls in the browser Side Panel. |
| `storage` | Persist your local organize settings and pre-run undo snapshot in browser extension storage. |

Read the full policy in [PRIVACY.md](PRIVACY.md) or on the [hosted privacy page](https://annihilationwizard.github.io/tab-organize/privacy.html).

## Limitations

- Browser internal pages (`edge://`, `chrome://`, `about:`, `devtools://`, extension pages) are skipped by default.
- Pinned tabs are never closed or moved into groups (browsers anchor pinned tabs separately).
- Undo restores closed tab URLs and group titles/memberships, not in-page scroll positions or unsaved form input.
- Manual end-to-end verification has been performed on **Microsoft Edge** (Windows, vertical tabs); Google Chrome support relies on standard Manifest V3 `chrome.*` APIs and automated unit tests, and has not yet been manually tested in Chrome.
- The extension UI is currently written in Traditional Chinese (`zh-TW`).

## Development

Requires **Node.js 20+** (no `npm install` needed—zero external dependencies):

```bash
node --test       # run all 27 unit, wiring, asset-dimension, and ZIP packaging tests
npm run package   # build dist/tab-organize-v1.2.2.zip
```

After editing source files, click **Reload** on the extension card in `edge://extensions` or `chrome://extensions`.

## Project Structure

```text
manifest.json     Manifest V3 definition and permissions
background.js     Service worker binding the toolbar icon to the Side Panel
sidepanel.*       Side Panel preview, settings, undo, and JSON export UI
core/             Pure ES modules for defaults, URL normalization, planning, and execution
icons/            Extension toolbar and store icons (16, 48, 128 px)
scripts/          Zero-dependency pure-Node POSIX ZIP packager
test/             Unit, UI-wiring, store-asset, and ZIP verification tests
store-assets/     Store logo, promo tiles, and 1280x800 screenshots
docs/             Static GitHub Pages privacy policy (docs/privacy.html)
```

## Contributing

Bug reports and suggestions are welcome—please open an [issue](https://github.com/AnnihilationWizard/tab-organize/issues).

## License

[MIT License](LICENSE). Copyright © 2026 [AnnihilationWizard](https://github.com/AnnihilationWizard).
