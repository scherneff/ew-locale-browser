# Experience Workspace — Right-Rail Language / Locale Browser

A native [Experience Workspace (DA) App SDK](https://docs.da.live/developers/guides/developing-apps-and-plugins) **right-rail extension** (`da-tool-panel`) for multi-locale AEM Edge Delivery Services sites.

When opened in the Experience Workspace right rail, it auto-discovers your site's locales, scopes to the currently open page, and **loads any clicked locale directly into the Experience Workspace content area** via `actions.setHash('/{org}/{repo}/{path}')`.

## Features

- **Right-Rail Native UX** — Compact vertical panel built for the Experience Workspace right rail (`aside.panel` / `da-tool-panel`).
- **Click-to-Switch Content Area** — Clicking any locale row calls `actions.setHash('/{org}/{repo}/{localePath}')` to load that locale's document straight into the EW canvas.
- **Copy & Open Missing Locales** — Missing locales offer a 1-click **Copy & Open** action that copies the current page into the target locale and opens it in the EW content area.
- **Live Status, Preview, Publish & Compare** — Shows Live / Preview / Draft status per locale, triggers Preview/Publish via `admin.hlx.page`, and supports side-by-side canvas comparison via `actions.openComparison(...)`.
- **Standalone Simulator** — Opening `http://localhost:3000/tools/locale-browser.html` outside EW renders a simulated EW content canvas on the left and the right-rail extension on the right so you can test switching locales locally.

## Register on the Experience Workspace Right Rail

Add a row to the **`library`** sheet of your DA org or site config (`https://da.live/config#/{org}/{repo}/`) with `experience` left blank (so EW mounts it inline in the right rail):

| title | path | format | experience | icon | ref |
| --- | --- | --- | --- | --- | --- |
| Locale Browser | `https://main--{repo}--{org}.aem.live/tools/locale-browser.html` | | | | |

> For local development against a live EW site, point `path` to `http://localhost:3000/tools/locale-browser.html` (or set `ref` to `local`).

## Local Development

```bash
npm run dev
```

- **Standalone Simulator:** `http://localhost:3000/tools/locale-browser.html`
- **Unit Tests:** `npm test`
