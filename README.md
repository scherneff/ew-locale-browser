# Experience Workspace — Right-Rail Language / Locale Browser

A native [Experience Workspace (DA) App SDK](https://docs.da.live/developers/guides/developing-apps-and-plugins) **right-rail extension** (`da-tool-panel`) for multi-locale AEM Edge Delivery Services sites, styled with the Experience Workspace **Spectrum 2 (`nx2`)** design system.

## Demo

<video src="https://raw.githubusercontent.com/scherneff/ew-locale-browser/main/docs/demo.mp4" controls width="100%">
  <a href="docs/demo.mp4">Watch the Locale Browser demo video (MP4)</a>
</video>

> Can't see the inline player? [Open `docs/demo.mp4` directly](https://github.com/scherneff/ew-locale-browser/blob/main/docs/demo.mp4).

## Visual Preview

| Before | After (Spectrum 2 / `nx2`) | All Pages |
| :---: | :---: | :---: |
| ![Locale Browser before Spectrum 2](docs/screenshots/before-locales.png) | ![Locale Browser after Spectrum 2](docs/screenshots/after-locales.png) | ![All Pages tab in Spectrum 2](docs/screenshots/after-pages.png) |

## Features

- **Right-Rail Native UX (Spectrum 2 / `nx2`)** — Built on Experience Workspace's `nx2` style guide (`styles.css`, `buttons.css`, `form.css`, `spinner.css`), `--s2-*` light/dark tokens, shared `nx-search` and `nx-picker` components, S2 workflow icons, underline tabs, and S2 status lights.
- **Auto-Discovery of Locales** — Automatically detects flat BCP-47 locale folders (`/en-us`, `/de-de`, `/fr-fr`, `/ja-jp`, `/ar-ae`, `/zh-tw`, etc.) and nested region/language trees (`/ch/de`, `/us/en`).
- **Click-to-Switch Content Area** — Click any locale row to load that locale's page directly in the Experience Workspace content area via `actions.setHash('/{org}/{repo}/{path}')`.
- **Instant In-Memory Search, Sort & Caching** — Caches the site's locale matrix in `sessionStorage` and hydrates on frame 0 with zero loading flash; supports code-prefix and word-prefix search (e.g., `es`, `de`, `japan`, `switz`) plus sorting by **Default**, **Code A–Z**, **Language A–Z**, or **Status**. Use **`↻ Reload`** to force a fresh fetch from DA.
- **Missing Locale Detection (`Copy` & `Copy & Translate`)** — Locales where the current page does not exist stay visible with a **`Content doesn't exist`** badge and offer **`Copy`** plus **`Copy & Translate`** (automatically hidden when source and target share the same language).
- **Outdated Content Detection (`Update` & `Update & Translate`)** — Flags existing locales whose `lastModified` timestamp is older than `en-us` with **`⚠ Not modified since last en-us update`**, and provides **`Update`** and **`Update & Translate`** buttons to pull and translate the latest `en-us` content directly into DA.
- **Stacked View in EW (`▤ Stack in EW`)** — Combines all currently filtered existing locales into a temporary `drafts/locale-stack` preview page and opens it directly in Experience Workspace's content area so you can review filtered locales stacked vertically with your site's real EDS blocks and styles.
- **Quick Actions** — Inline **Preview**, **Publish**, and **Compare** (`actions.openComparison`) on every existing locale.

---

## How to Install into DA / Experience Workspace

You do **not** need to create a separate DA site for this extension. Just host this repository's static files and register its URL in your DA organization or site config.

### Step 1: Host the Extension Files

Choose **one** of the following hosting options:

#### Option A — Hosted via AEM Code Sync (Recommended for teams)
1. Fork or use this repository (`https://github.com/scherneff/ew-locale-browser`).
2. Install/enable the [AEM Code Sync GitHub App](https://github.com/apps/aem-code-sync/installations/select_target) on the repository (this only serves the static HTML/JS/CSS — no DA site is needed).
3. Wait ~15 seconds and verify the entry point returns HTTP `200`:
   ```text
   https://main--ew-locale-browser--<your-github-org>.aem.live/tools/locale-browser.html
   ```

#### Option B — Local Development Server (Quick local testing)
Run the local static server from this repository:
```bash
npm run dev
```
Your extension URL is:
```text
http://localhost:3000/tools/locale-browser.html
```

---

### Step 2: Register the Extension in DA / Experience Workspace Config

You can register the extension **once at the Organization level** (so it appears on every site in your org) or on a **single Site**:

- **Org-level config (recommended):** `https://da.live/config#/{org}/`
- **Site-level config:** `https://da.live/config#/{org}/{repo}/`

1. Open the config URL above and navigate to the **Plugins** panel (or edit the **`library`** sheet directly).
2. Add a new row with the following values:

| Title (`title`) | Path (`path`) | Opens in (`experience`) | Icon (`icon`) | Ref (`ref`) |
| --- | --- | --- | --- | --- |
| `Locale Browser` | `https://main--ew-locale-browser--<your-github-org>.aem.live/tools/locale-browser.html` *(or `http://localhost:3000/tools/locale-browser.html`)* | *(leave blank)* | *(optional)* | *(leave blank)* |

> **Important:**
> - Leave **Opens in (`experience`)** blank so Experience Workspace mounts the extension inline in the **right rail** (`Side panel (default)`).
> - Leave **Ref (`ref`)** blank. Setting a `ref` value (such as `local` or `main`) hides the plugin unless the editor URL explicitly includes `?ref=<value>`.

3. Click **Save**.

---

### Step 3: Open in Experience Workspace

1. Open any localized page in Experience Workspace, for example:
   ```text
   https://da.live/edit#/{org}/{repo}/en-us/index
   ```
2. **Hard-refresh the browser tab** (`Cmd + Shift + R` on macOS / `Ctrl + Shift + R` on Windows) after saving config changes so Experience Workspace reloads its cached library/plugin registry.
3. Open the **Panels** dropdown in the top-right rail and select **Locale Browser**.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| **Not showing in the Panels dropdown** | Make sure the **Ref** column is blank, click **Save** in DA config, and hard-refresh the editor tab (`Cmd + Shift + R`). |
| **Blank panel / 404 inside right rail** | Verify your `path` URL loads directly in a browser tab (if using `.aem.live`, confirm AEM Code Sync is enabled on the repo; if using `localhost:3000`, confirm `npm run dev` is running). |
| **New locales or recent edits not reflected** | Click **`↻ Reload`** in the Locale Browser header to clear the `sessionStorage` cache and re-fetch fresh data from DA. |

---

## Local Development & Testing

```bash
# Start local dev server on port 3000 (with standalone EW canvas simulator)
npm run dev

# Run unit tests (Node 22+)
npm test
```

Open `http://localhost:3000/tools/locale-browser.html` in any browser to test in **Standalone Simulator** mode (no EW login required).
