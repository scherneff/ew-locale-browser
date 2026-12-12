import {
  discoverLocales,
  isRegionSegment,
  splitLocalePath,
  buildCoverageMatrix,
  normalizePath,
  scoreLocaleMatch,
} from './locale-discovery.js';
import { DAClient } from './da-client.js';
import { translateDAHtml, translateText, toTranslateLang } from './translator.js';
import {
  DEMO_ORG,
  DEMO_REPO,
  DEMO_ROOT_ENTRIES,
  DEMO_PAGES_BY_LOCALE,
  DEMO_STATUS,
  DEMO_PAGE_PREVIEW,
} from './demo-data.js';

const CODE_BASE = new URL('.', import.meta.url).href.replace(/\/$/, '');
const ICON_NAME = /^[a-z0-9-]+$/;

const state = {
  mode: 'loading', // 'ew' | 'demo'
  org: '',
  repo: '',
  ref: 'main',
  token: '',
  actions: null,
  client: null,
  locales: [],
  activeLocale: '',
  activeCanonicalPath: '',
  activeFullPath: '',
  canonicalPaths: [],
  matrix: {},
  statsByLocale: {},
  statusCache: {},
  activeTab: 'locales', // 'locales' | 'pages'
  viewMode: 'list', // 'list' | 'stacked'
  searchQuery: '',
  sortBy: 'default', // 'default' | 'code' | 'label' | 'status'
  htmlCache: {}, // { [fullPath]: string } cached DA source HTML for stacked view
  busyKey: null,
};

let toastTimer;
let renderRetry;

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function iconHref(name) {
  if (!ICON_NAME.test(name)) throw new Error(`Unknown icon ${name}`);
  const size = name === 'chevronleft' ? '10' : '20';
  return `${CODE_BASE}/img/icons/s2-icon-${name}-${size}-n.svg#icon`;
}

function iconHtml(name) {
  return `<span class="lb-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><use href="${iconHref(name)}"></use></svg></span>`;
}

function iconEl(name) {
  const span = document.createElement('span');
  span.className = 'lb-icon';
  span.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', iconHref(name));
  svg.append(use);
  span.append(svg);
  return span;
}

function showToast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), 3000);
}

async function loadNx2Components() {
  try {
    const { setConfig } = await import('https://da.live/nx2/scripts/nx.js');
    await setConfig({ codeBase: CODE_BASE });
    await Promise.all([
      import('https://da.live/nx2/blocks/shared/search/search.js'),
      import('https://da.live/nx2/blocks/shared/picker/picker.js'),
    ]);
  } catch {
    // Graceful fallback to styled .nx-input / <select> when offline or blocked
  }
}

async function resolveSDK(timeoutMs = 1500) {
  const inIframe = window.self !== window.top;
  if (!inIframe) return null;

  const sdkPromise = window.DA_SDK
    || import('https://da.live/nx/utils/sdk.js').then((m) => m.default).catch(() => null);

  if (!sdkPromise) return null;

  return Promise.race([
    sdkPromise,
    new Promise((resolve) => {
      setTimeout(() => resolve(null), timeoutMs);
    }),
  ]);
}

const CACHE_PREFIX = 'ew-locale-browser:v1:';
const LAST_SITE_KEY = `${CACHE_PREFIX}last-site`;
const PENDING_PATH_KEY = `${CACHE_PREFIX}pending-path`;
const UI_STATE_KEY = `${CACHE_PREFIX}ui-state`;
const STACK_PAGE_PATH = 'drafts/locale-stack';

function saveUiState() {
  try {
    sessionStorage.setItem(UI_STATE_KEY, JSON.stringify({
      searchQuery: state.searchQuery,
      sortBy: state.sortBy,
      viewMode: state.viewMode,
      lastCanonicalPath: state.activeCanonicalPath,
      lastLocale: state.activeLocale,
    }));
  } catch {
    // ignore
  }
}

function restoreUiState() {
  try {
    const raw = sessionStorage.getItem(UI_STATE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved.searchQuery === 'string') state.searchQuery = saved.searchQuery;
    if (typeof saved.sortBy === 'string') state.sortBy = saved.sortBy;
    if (saved.viewMode === 'list' || saved.viewMode === 'stacked') state.viewMode = saved.viewMode;
    if (typeof saved.lastCanonicalPath === 'string' && saved.lastCanonicalPath) {
      state.activeCanonicalPath = saved.lastCanonicalPath;
    }
    if (typeof saved.lastLocale === 'string' && saved.lastLocale) {
      state.activeLocale = saved.lastLocale;
    }
  } catch {
    // ignore
  }
}

function cacheKey(org, repo) {
  return `${CACHE_PREFIX}${org}/${repo}`;
}

function readCache(org, repo) {
  try {
    const raw = sessionStorage.getItem(cacheKey(org, repo));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function readLastSite() {
  try {
    const raw = sessionStorage.getItem(LAST_SITE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCache() {
  if (state.mode !== 'ew' || !state.org || !state.repo) return;
  try {
    sessionStorage.setItem(LAST_SITE_KEY, JSON.stringify({
      org: state.org,
      repo: state.repo,
      ref: state.ref,
    }));
    sessionStorage.setItem(cacheKey(state.org, state.repo), JSON.stringify({
      savedAt: Date.now(),
      locales: state.locales,
      canonicalPaths: state.canonicalPaths,
      matrix: state.matrix,
      statsByLocale: state.statsByLocale,
      statusCache: state.statusCache,
    }));
  } catch {
    // ignore storage quota errors
  }
}

function setPendingPath(fullPath) {
  try {
    sessionStorage.setItem(PENDING_PATH_KEY, fullPath);
  } catch {
    // ignore
  }
}

function readPendingPath() {
  try {
    return sessionStorage.getItem(PENDING_PATH_KEY) || '';
  } catch {
    return '';
  }
}

function clearCache(org, repo) {
  try {
    sessionStorage.removeItem(cacheKey(org, repo));
  } catch {
    // ignore
  }
}

function getStatusBadge(cell, statusEntry) {
  if (!cell?.exists) return { variant: 'missing', label: "Content doesn't exist" };
  if (!statusEntry) return { variant: 'da', label: 'In DA' };
  if (statusEntry.live?.status === 200) return { variant: 'live', label: 'Live' };
  if (statusEntry.preview?.status === 200) return { variant: 'preview', label: 'Preview' };
  return { variant: 'draft', label: 'Draft' };
}

function statusLightHtml(variant, label, fullPath = '') {
  const attr = fullPath ? ` data-status-path="${escapeHtml(fullPath)}"` : '';
  return `<span class="lb-status lb-status--${variant}"${attr}><i aria-hidden="true"></i><span>${escapeHtml(label)}</span></span>`;
}

/**
 * Navigates the Experience Workspace main content area (canvas) to a target page
 * using DA_SDK's `actions.setHash('/org/repo/path')`.
 * In standalone Demo Mode, updates the simulated EW content canvas beside the rail.
 * @param {string} fullPath - e.g. "de-de/products/overview"
 */
function openInEWCanvas(fullPath) {
  const clean = normalizePath(fullPath);
  const { locale, relativePath } = splitLocalePath(clean, state.locales);

  state.activeFullPath = clean;
  if (clean !== STACK_PAGE_PATH) {
    if (locale) state.activeLocale = locale;
    state.activeCanonicalPath = relativePath;
    saveUiState();
  }

  const targetHash = `/${state.org}/${state.repo}/${clean}`;

  if (state.mode === 'ew' && state.actions?.setHash) {
    setPendingPath(clean);
    state.actions.setHash(targetHash);
    showToast(`Opened /${clean} in Experience Workspace`);
  } else {
    showToast(`Loaded #${targetHash} in EW content area`);
  }

  render();
  if (clean !== STACK_PAGE_PATH) {
    fetchStatusForCanonicalPath(relativePath);
  }
}

/**
 * Composes all currently filtered locales that exist in DA into a single
 * stacked preview document (`drafts/locale-stack`) and opens it directly in
 * Experience Workspace's native content area via `actions.setHash`.
 */
async function openStackedInEWCanvas() {
  const relPath = state.activeCanonicalPath;
  const row = state.matrix[relPath];
  if (!relPath || !row) {
    showToast('Select a page first.');
    return;
  }

  const visibleLocales = getFilteredLocales(row);
  const existing = visibleLocales.filter((loc) => row[loc.id]?.exists);

  if (existing.length === 0) {
    showToast('No existing locales match the current filter.');
    return;
  }

  // Demo mode: toggle stacked canvas in the local simulator
  if (state.mode === 'demo') {
    state.viewMode = state.viewMode === 'stacked' ? 'list' : 'stacked';
    saveUiState();
    render();
    return;
  }

  // Cap at 15 locales per stack so DA write + EW canvas render stay snappy
  const toStack = existing.slice(0, 15);
  state.busyKey = 'stack';
  render();

  try {
    const sections = await Promise.all(
      toStack.map(async (loc) => {
        const cell = row[loc.id];
        const rawHtml = await state.client.getSource(cell.fullPath);
        const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
        const main = doc.querySelector('main');
        // Remove per-page .metadata blocks so they don't collide in the stacked preview
        main?.querySelectorAll('.metadata').forEach((m) => m.closest('main > div')?.remove());
        const innerSections = main ? main.innerHTML : '';
        return `<div><p><strong>${escapeHtml(loc.id)}</strong> — ${escapeHtml(loc.label)} (<code>/${escapeHtml(cell.fullPath)}</code>)</p></div>${innerSections}`;
      }),
    );

    const combinedHtml = [
      '<body><header></header><main>',
      ...sections,
      `<div><div class="metadata"><div><div>title</div><div>Stacked Locales (${toStack.length}) — /${escapeHtml(relPath)}</div></div></div></div>`,
      '</main><footer></footer></body>',
    ].join('');

    await state.client.putSource(STACK_PAGE_PATH, combinedHtml);
    saveUiState();
    openInEWCanvas(STACK_PAGE_PATH);
    showToast(`Stacked ${toStack.length} filtered locale${toStack.length === 1 ? '' : 's'} in EW content area`);
  } catch (err) {
    showToast(`Stack view failed: ${err.message}`);
  } finally {
    state.busyKey = null;
    render();
  }
}

async function fetchStatusForCanonicalPath(relPath) {
  const row = state.matrix[relPath];
  if (!row) return;

  const uncached = state.locales
    .map((loc) => row[loc.id])
    .filter((cell) => cell?.exists && !state.statusCache[cell.fullPath]);

  if (uncached.length === 0) return;

  const CONCURRENCY = 6;
  let idx = 0;

  async function worker() {
    while (idx < uncached.length) {
      const cell = uncached[idx];
      idx += 1;

      if (state.mode === 'demo') {
        state.statusCache[cell.fullPath] = DEMO_STATUS[cell.fullPath] || {
          preview: { status: 200 },
          live: { status: 404 },
        };
      } else {
        try {
          // eslint-disable-next-line no-await-in-loop
          state.statusCache[cell.fullPath] = await state.client.getStatus(cell.fullPath);
        } catch {
          state.statusCache[cell.fullPath] = { preview: null, live: null };
        }
      }

      // Update just this locale's status light in place (no full DOM wipe or focus loss)
      const statusEl = document.querySelector(`[data-status-path="${CSS.escape(cell.fullPath)}"]`);
      if (statusEl && cell.fullPath !== state.activeFullPath) {
        const b = getStatusBadge(cell, state.statusCache[cell.fullPath]);
        statusEl.className = `lb-status lb-status--${b.variant}`;
        const labelNode = statusEl.querySelector('span');
        if (labelNode) labelNode.textContent = b.label;
        else statusEl.textContent = b.label;
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, uncached.length) }, () => worker()),
  );

  writeCache();
}

async function loadSiteData(initialRawPath = '', { force = false } = {}) {
  if (state.mode === 'demo') {
    state.statusCache = {};
    const locales = discoverLocales(DEMO_ROOT_ENTRIES);
    const { canonicalPaths, matrix, statsByLocale } = buildCoverageMatrix(
      locales,
      DEMO_PAGES_BY_LOCALE,
    );
    state.locales = locales;
    state.canonicalPaths = canonicalPaths;
    state.matrix = matrix;
    state.statsByLocale = statsByLocale;
  } else {
    const cached = !force ? readCache(state.org, state.repo) : null;
    if (cached?.locales?.length) {
      state.locales = cached.locales;
      state.canonicalPaths = cached.canonicalPaths || [];
      state.matrix = cached.matrix || {};
      state.statsByLocale = cached.statsByLocale || {};
      state.statusCache = cached.statusCache || {};
    } else {
      state.statusCache = {};
      if (force) clearCache(state.org, state.repo);

      const rootEntries = await state.client.list('');
      const nestedByRegion = {};
      const regionCandidates = rootEntries.filter(
        (e) => !e.ext && e.name && isRegionSegment(e.name),
      );
      await Promise.all(
        regionCandidates.map(async (entry) => {
          try {
            nestedByRegion[entry.name.toLowerCase()] = await state.client.list(entry.name);
          } catch {
            // ignore inaccessible folders
          }
        }),
      );

      const locales = discoverLocales(rootEntries, nestedByRegion);
      const pagesByLocale = {};
      await Promise.all(
        locales.map(async (loc) => {
          pagesByLocale[loc.id] = await state.client.listPagesRecursive(loc.prefix);
        }),
      );

      const { canonicalPaths, matrix, statsByLocale } = buildCoverageMatrix(locales, pagesByLocale);
      state.locales = locales;
      state.canonicalPaths = canonicalPaths;
      state.matrix = matrix;
      state.statsByLocale = statsByLocale;
      writeCache();
    }
  }

  // Match the currently open page in EW canvas (if provided)
  if (initialRawPath) {
    const { locale, relativePath } = splitLocalePath(initialRawPath, state.locales);
    if (locale) state.activeLocale = locale;
    if (state.matrix[relativePath]) {
      state.activeCanonicalPath = relativePath;
      state.activeFullPath = state.matrix[relativePath][state.activeLocale]?.fullPath
        || `${state.activeLocale}/${relativePath}`;
    }
  }

  if (!state.activeLocale && state.locales.length > 0) {
    state.activeLocale = state.locales[0].id;
  }
  if (!state.activeCanonicalPath && state.canonicalPaths.length > 0) {
    [state.activeCanonicalPath] = state.canonicalPaths;
  }
  if (state.activeCanonicalPath && state.activeLocale) {
    const cell = state.matrix[state.activeCanonicalPath]?.[state.activeLocale];
    state.activeFullPath = cell?.fullPath || `${state.activeLocale}/${state.activeCanonicalPath}`;
  }

  render();
  if (state.activeCanonicalPath) {
    await fetchStatusForCanonicalPath(state.activeCanonicalPath);
  }
}

async function handleCopyPage(
  targetLocale,
  relPath,
  { translate = false, sourceLocaleId: explicitSource = '', isUpdate = false } = {},
) {
  const targetLocaleId = targetLocale.id;
  const sourceLocaleId = explicitSource
    || (state.matrix[relPath]?.[state.activeLocale]?.exists
      ? state.activeLocale
      : state.locales.find((l) => state.matrix[relPath]?.[l.id]?.exists)?.id);

  const sourceCell = sourceLocaleId ? state.matrix[relPath]?.[sourceLocaleId] : null;
  const targetCell = state.matrix[relPath]?.[targetLocaleId];

  if (!sourceCell?.exists || !targetCell) {
    showToast('No source page available to copy from.');
    return;
  }

  const verb = isUpdate ? 'Update' : 'Copy';
  const busyPrefix = isUpdate
    ? (translate ? 'update-translate' : 'update')
    : (translate ? 'translate' : 'copy');
  state.busyKey = `${busyPrefix}:${targetCell.fullPath}`;
  syncProgressBar();
  renderBodyOnly();

  try {
    if (state.mode === 'demo') {
      const srcPreview = DEMO_PAGE_PREVIEW[sourceCell.fullPath] || {
        heading: `/${sourceCell.fullPath}`,
        lead: `Localized document content for ${sourceLocaleId}.`,
        cta: 'Learn more',
      };
      if (translate) {
        const srcLang = toTranslateLang(sourceLocaleId);
        const tgtLang = toTranslateLang(targetLocaleId);
        const [heading, lead, cta] = await Promise.all([
          translateText(srcPreview.heading, srcLang, tgtLang),
          translateText(srcPreview.lead, srcLang, tgtLang),
          translateText(srcPreview.cta, srcLang, tgtLang),
        ]);
        DEMO_PAGE_PREVIEW[targetCell.fullPath] = { heading, lead, cta };
      } else {
        DEMO_PAGE_PREVIEW[targetCell.fullPath] = { ...srcPreview };
      }
    } else if (translate) {
      const sourceHtml = await state.client.getSource(sourceCell.fullPath);
      const translatedHtml = await translateDAHtml(sourceHtml, sourceLocaleId, targetLocaleId);
      await state.client.putSource(targetCell.fullPath, translatedHtml);
    } else {
      await state.client.copyPage(sourceCell.fullPath, targetCell.fullPath);
    }

    const wasMissing = !targetCell.exists;
    targetCell.exists = true;
    targetCell.lastModified = Date.now();
    if (wasMissing) {
      const stat = state.statsByLocale[targetLocaleId];
      if (stat) {
        stat.present += 1;
        stat.missing = Math.max(0, stat.missing - 1);
        stat.percent = stat.total > 0 ? Math.round((stat.present / stat.total) * 100) : 100;
      }
    }
    state.statusCache[targetCell.fullPath] = { preview: { status: 404 }, live: { status: 404 } };
    delete state.htmlCache[targetCell.fullPath];
    writeCache();

    // Open the newly created/updated locale page directly in the EW content area
    openInEWCanvas(targetCell.fullPath);

    showToast(
      translate
        ? `${verb}d & translated to ${targetLocale.label} (/${targetCell.fullPath})`
        : `${verb}d /${targetCell.fullPath} from ${sourceLocaleId}`,
    );
  } catch (err) {
    showToast(`${verb}${translate ? ' & Translate' : ''} failed: ${err.message}`);
  } finally {
    state.busyKey = null;
    syncProgressBar();
    renderBodyOnly();
  }
}

async function handlePreview(fullPath) {
  state.busyKey = `preview:${fullPath}`;
  render();
  try {
    if (state.mode === 'demo') {
      const prev = state.statusCache[fullPath] || {};
      state.statusCache[fullPath] = {
        ...prev,
        preview: { status: 200, lastModified: new Date().toUTCString() },
      };
      showToast(`Previewed /${fullPath} (demo)`);
    } else {
      await state.client.preview(fullPath);
      state.statusCache[fullPath] = await state.client.getStatus(fullPath);
      writeCache();
      showToast(`Preview updated for /${fullPath}`);
    }
  } catch (err) {
    showToast(`Preview failed: ${err.message}`);
  } finally {
    state.busyKey = null;
    render();
  }
}

async function handlePublish(fullPath) {
  state.busyKey = `publish:${fullPath}`;
  render();
  try {
    if (state.mode === 'demo') {
      state.statusCache[fullPath] = {
        preview: { status: 200, lastModified: new Date().toUTCString() },
        live: { status: 200, lastModified: new Date().toUTCString() },
      };
      showToast(`Published /${fullPath} (demo)`);
    } else {
      await state.client.publish(fullPath);
      state.statusCache[fullPath] = await state.client.getStatus(fullPath);
      writeCache();
      showToast(`Published /${fullPath}`);
    }
  } catch (err) {
    showToast(`Publish failed: ${err.message}`);
  } finally {
    state.busyKey = null;
    render();
  }
}

function handleCompare(fullPath) {
  const baseline = `/${state.org}/${state.repo}/${normalizePath(fullPath)}`;
  if (state.mode === 'ew' && state.actions?.openComparison) {
    state.actions.openComparison({ candidate: 'document', baseline });
    showToast(`Comparing current page against /${fullPath}`);
  } else {
    showToast(`Compare with ${baseline} (works inside EW canvas)`);
  }
}

function sortLocalesInMemory(locales, row) {
  const copy = [...locales];
  if (state.sortBy === 'code') {
    return copy.sort((a, b) => a.id.localeCompare(b.id));
  }
  if (state.sortBy === 'label') {
    return copy.sort((a, b) => a.label.localeCompare(b.label));
  }
  if (state.sortBy === 'status') {
    const rank = (loc) => {
      const cell = row[loc.id];
      if (!cell?.exists) return 4;
      if (cell.fullPath === state.activeFullPath) return 0;
      const st = state.statusCache[cell.fullPath];
      if (st?.live?.status === 200) return 1;
      if (st?.preview?.status === 200) return 2;
      return 3;
    };
    return copy.sort((a, b) => (rank(a) - rank(b)) || a.id.localeCompare(b.id));
  }
  return copy;
}

function getFilteredLocales(row) {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = q
    ? state.locales
      .map((loc) => ({ loc, score: scoreLocaleMatch(loc, q) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => (b.score - a.score) || a.loc.id.localeCompare(b.loc.id))
      .map((entry) => entry.loc)
    : state.locales;
  return q && state.sortBy === 'default'
    ? filtered
    : sortLocalesInMemory(filtered, row);
}

function getBaseLocaleId(row) {
  if (row['en-us']?.exists) return 'en-us';
  if (row.en?.exists) return 'en';
  return state.locales.find((l) => row[l.id]?.exists)?.id || '';
}

function extractMainInnerHtml(rawHtml) {
  try {
    const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
    const main = doc.querySelector('main');
    return main ? main.innerHTML : rawHtml;
  } catch {
    return rawHtml;
  }
}

async function loadStackedHtmlForLocales(locales, row) {
  if (state.mode !== 'ew') return;
  const toFetch = locales
    .map((loc) => row[loc.id])
    .filter((cell) => cell?.exists && !state.htmlCache[cell.fullPath])
    .slice(0, 12); // cap concurrent fetches for responsiveness

  if (toFetch.length === 0) return;

  await Promise.allSettled(
    toFetch.map(async (cell) => {
      try {
        const html = await state.client.getSource(cell.fullPath);
        state.htmlCache[cell.fullPath] = extractMainInnerHtml(html);
        const slot = document.querySelector(`[data-stacked-body="${CSS.escape(cell.fullPath)}"]`);
        if (slot) slot.innerHTML = state.htmlCache[cell.fullPath];
      } catch {
        // leave fallback message
      }
    }),
  );
}

function buildStackedView() {
  const wrap = document.createElement('div');
  wrap.className = 'stacked-list';

  const relPath = state.activeCanonicalPath;
  const row = state.matrix[relPath];
  if (!relPath || !row) {
    wrap.innerHTML = '<div class="empty-state"><h3>No page selected</h3><p>Open a page in Experience Workspace first.</p></div>';
    return wrap;
  }

  const visibleLocales = getFilteredLocales(row);
  if (visibleLocales.length === 0) {
    wrap.innerHTML = `<div class="empty-state"><h3>No matching locales</h3><p>No locales match "${escapeHtml(state.searchQuery)}".</p></div>`;
    return wrap;
  }

  const baseLocaleId = getBaseLocaleId(row);
  const baseCell = baseLocaleId ? row[baseLocaleId] : null;

  for (const loc of visibleLocales) {
    const cell = row[loc.id];
    const isCurrent = cell.fullPath === state.activeFullPath;
    const statusEntry = state.statusCache[cell.fullPath];
    const badge = getStatusBadge(cell, statusEntry);
    const isOutdated = Boolean(
      cell.exists
      && baseCell?.exists
      && loc.id !== baseLocaleId
      && typeof baseCell.lastModified === 'number'
      && typeof cell.lastModified === 'number'
      && cell.lastModified < baseCell.lastModified,
    );

    const card = document.createElement('article');
    card.className = `stacked-card${isCurrent ? ' current' : ''}${cell.exists ? '' : ' missing'}`;

    const bar = document.createElement('div');
    bar.className = 'stacked-card-bar';

    const meta = document.createElement('div');
    meta.className = 'stacked-card-meta';
    meta.innerHTML = `
      <span class="locale-code">${escapeHtml(loc.id)}</span>
      <span class="locale-name">${escapeHtml(loc.label)}</span>
      ${isCurrent ? statusLightHtml('current', 'Viewing') : statusLightHtml(badge.variant, badge.label)}
      ${isOutdated ? `<span class="locale-outdated">${iconHtml('alertdiamond')}<span>Outdated vs ${escapeHtml(baseLocaleId)}</span></span>` : ''}
    `;

    const actions = document.createElement('div');
    actions.className = 'stacked-card-actions';

    if (cell.exists) {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'nx-action-btn nx-btn-sm';
      openBtn.append(iconEl('openin'), document.createTextNode('Edit in EW'));
      openBtn.addEventListener('click', () => openInEWCanvas(cell.fullPath));
      actions.append(openBtn);

      if (isOutdated) {
        const sameAsBaseLang = Boolean(baseLocaleId)
          && toTranslateLang(baseLocaleId).toLowerCase() === toTranslateLang(loc.id).toLowerCase();
        const updBtn = document.createElement('button');
        updBtn.type = 'button';
        updBtn.className = sameAsBaseLang ? 'nx-action-btn nx-btn-sm' : 'nx-btn-accent nx-btn-sm';
        updBtn.textContent = sameAsBaseLang ? 'Update' : 'Update & Translate';
        updBtn.addEventListener('click', () => handleCopyPage(loc, relPath, {
          translate: !sameAsBaseLang,
          sourceLocaleId: baseLocaleId,
          isUpdate: true,
        }));
        actions.append(updBtn);
      }
    } else {
      const sourceLocaleId = row[state.activeLocale]?.exists ? state.activeLocale : baseLocaleId;
      const sameLang = Boolean(sourceLocaleId)
        && toTranslateLang(sourceLocaleId).toLowerCase() === toTranslateLang(loc.id).toLowerCase();
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'nx-action-btn nx-btn-sm';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => handleCopyPage(loc, relPath, { translate: false }));
      actions.append(copyBtn);

      if (!sameLang) {
        const trBtn = document.createElement('button');
        trBtn.type = 'button';
        trBtn.className = 'nx-btn-accent nx-btn-sm';
        trBtn.textContent = 'Copy & Translate';
        trBtn.addEventListener('click', () => handleCopyPage(loc, relPath, { translate: true }));
        actions.append(trBtn);
      }
    }

    bar.append(meta, actions);
    card.append(bar);

    const body = document.createElement('div');
    body.className = 'stacked-card-body';
    body.setAttribute('data-stacked-body', cell.fullPath);

    if (!cell.exists) {
      body.innerHTML = `<p class="lb-fine">Content does not exist yet at <code>/${escapeHtml(cell.fullPath)}</code>.</p>`;
    } else if (state.mode === 'demo') {
      const preview = DEMO_PAGE_PREVIEW[cell.fullPath] || {
        heading: `/${cell.fullPath}`,
        lead: `Localized document content for ${loc.label}.`,
        cta: 'Learn more',
      };
      body.innerHTML = `
        <h2>${escapeHtml(preview.heading)}</h2>
        <p>${escapeHtml(preview.lead)}</p>
        <span class="ew-sim-cta">${escapeHtml(preview.cta)}</span>
      `;
    } else if (state.htmlCache[cell.fullPath]) {
      body.innerHTML = state.htmlCache[cell.fullPath];
    } else {
      body.innerHTML = `<p class="lb-fine">Loading content for <code>/${escapeHtml(cell.fullPath)}</code>…</p>`;
    }

    card.append(body);
    wrap.append(card);
  }

  loadStackedHtmlForLocales(visibleLocales, row);
  return wrap;
}

function buildLocalesList() {
  const frag = document.createDocumentFragment();
  const relPath = state.activeCanonicalPath;
  const row = state.matrix[relPath];

  if (!relPath || !row) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = '<h3>No page selected</h3><p>Open a page in Experience Workspace or pick one from the Pages tab.</p>';
    frag.append(empty);
    return frag;
  }

  const q = state.searchQuery.trim().toLowerCase();
  const visibleLocales = getFilteredLocales(row);

  const presentCount = state.locales.filter((l) => row[l.id]?.exists).length;
  const heading = document.createElement('div');
  heading.className = 'rail-section-label';
  heading.innerHTML = `<span>${q ? `Matches (${visibleLocales.length})` : 'Locales for this page'}</span><span class="lb-count">${presentCount}/${state.locales.length}</span>`;
  frag.append(heading);

  if (visibleLocales.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = `<h3>No matching locales</h3><p>No locales match "${escapeHtml(q)}".</p>`;
    frag.append(empty);
    return frag;
  }

  const baseLocaleId = row['en-us']?.exists
    ? 'en-us'
    : (row.en?.exists ? 'en' : state.locales.find((l) => row[l.id]?.exists)?.id);
  const baseCell = baseLocaleId ? row[baseLocaleId] : null;

  for (const loc of visibleLocales) {
    const cell = row[loc.id];
    const isCurrent = cell.fullPath === state.activeFullPath;
    const statusEntry = state.statusCache[cell.fullPath];
    const badge = getStatusBadge(cell, statusEntry);
    const isOutdated = Boolean(
      cell.exists
      && baseCell?.exists
      && loc.id !== baseLocaleId
      && typeof baseCell.lastModified === 'number'
      && typeof cell.lastModified === 'number'
      && cell.lastModified < baseCell.lastModified,
    );
    const outdatedTitle = isOutdated
      ? `Last modified ${new Date(cell.lastModified).toLocaleString()} — ${baseLocaleId} was updated ${new Date(baseCell.lastModified).toLocaleString()}`
      : '';

    const card = document.createElement('div');
    card.className = `locale-row${isCurrent ? ' current' : ''}${cell.exists ? '' : ' missing'}`;

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'locale-row-main';
    mainBtn.disabled = !cell.exists;
    mainBtn.title = cell.exists
      ? `Open /${cell.fullPath} in Experience Workspace`
      : `Page does not exist in ${loc.id} yet`;

    const statusNode = isCurrent
      ? statusLightHtml('current', 'Viewing', cell.fullPath)
      : statusLightHtml(badge.variant, badge.label, cell.fullPath);

    mainBtn.innerHTML = `
      <div class="locale-row-info">
        <div class="locale-row-top">
          <span class="locale-code">${escapeHtml(loc.id)}</span>
          <span class="locale-name">${escapeHtml(loc.label)}</span>
        </div>
        <div class="locale-path">/${escapeHtml(cell.fullPath)}</div>
        ${isOutdated ? `<div class="locale-outdated" title="${escapeHtml(outdatedTitle)}">${iconHtml('alertdiamond')}<span>Not modified since last ${escapeHtml(baseLocaleId)} update</span></div>` : ''}
      </div>
      ${statusNode}
    `;

    if (cell.exists) {
      mainBtn.addEventListener('click', () => openInEWCanvas(cell.fullPath));
    }
    card.append(mainBtn);

    const actionsRow = document.createElement('div');
    actionsRow.className = 'locale-row-actions';

    if (cell.exists) {
      if (isOutdated) {
        const isUpdating = state.busyKey === `update:${cell.fullPath}`;
        const isUpdateTranslating = state.busyKey === `update-translate:${cell.fullPath}`;
        const sameAsBaseLang = Boolean(baseLocaleId)
          && toTranslateLang(baseLocaleId).toLowerCase() === toTranslateLang(loc.id).toLowerCase();

        const updateBtn = document.createElement('button');
        updateBtn.type = 'button';
        updateBtn.className = 'nx-action-btn nx-btn-sm';
        updateBtn.disabled = isUpdating || isUpdateTranslating;
        updateBtn.textContent = isUpdating ? 'Updating…' : 'Update';
        updateBtn.title = `Copy latest content from ${baseLocaleId} to /${cell.fullPath}`;
        updateBtn.addEventListener('click', () => handleCopyPage(loc, relPath, {
          translate: false,
          sourceLocaleId: baseLocaleId,
          isUpdate: true,
        }));
        actionsRow.append(updateBtn);

        if (!sameAsBaseLang) {
          const updateTranslateBtn = document.createElement('button');
          updateTranslateBtn.type = 'button';
          updateTranslateBtn.className = 'nx-btn-accent nx-btn-sm';
          updateTranslateBtn.disabled = isUpdating || isUpdateTranslating;
          updateTranslateBtn.textContent = isUpdateTranslating ? 'Updating…' : 'Update & Translate';
          updateTranslateBtn.title = `Copy latest content from ${baseLocaleId} and translate into ${loc.label}`;
          updateTranslateBtn.addEventListener('click', () => handleCopyPage(loc, relPath, {
            translate: true,
            sourceLocaleId: baseLocaleId,
            isUpdate: true,
          }));
          actionsRow.append(updateTranslateBtn);
        }
      }

      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'nx-action-btn nx-btn-sm';
      prevBtn.disabled = state.busyKey === `preview:${cell.fullPath}`;
      prevBtn.textContent = prevBtn.disabled ? 'Previewing…' : 'Preview';
      prevBtn.addEventListener('click', () => handlePreview(cell.fullPath));
      actionsRow.append(prevBtn);

      const pubBtn = document.createElement('button');
      pubBtn.type = 'button';
      pubBtn.className = 'nx-action-btn nx-btn-sm';
      pubBtn.disabled = state.busyKey === `publish:${cell.fullPath}`;
      pubBtn.append(iconEl('publish'), document.createTextNode(pubBtn.disabled ? 'Publishing…' : 'Publish'));
      pubBtn.addEventListener('click', () => handlePublish(cell.fullPath));
      actionsRow.append(pubBtn);

      if (!isCurrent && (state.mode === 'demo' || state.actions?.openComparison)) {
        const cmpBtn = document.createElement('button');
        cmpBtn.type = 'button';
        cmpBtn.className = 'nx-action-btn nx-btn-sm';
        cmpBtn.textContent = 'Compare';
        cmpBtn.addEventListener('click', () => handleCompare(cell.fullPath));
        actionsRow.append(cmpBtn);
      }
    } else {
      const isCopying = state.busyKey === `copy:${cell.fullPath}`;
      const isTranslating = state.busyKey === `translate:${cell.fullPath}`;
      const sourceLocaleId = row[state.activeLocale]?.exists
        ? state.activeLocale
        : state.locales.find((l) => row[l.id]?.exists)?.id;
      const sameLanguage = Boolean(sourceLocaleId)
        && toTranslateLang(sourceLocaleId).toLowerCase() === toTranslateLang(loc.id).toLowerCase();

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'nx-action-btn nx-btn-sm';
      copyBtn.disabled = isCopying || isTranslating;
      copyBtn.textContent = isCopying ? 'Copying…' : 'Copy';
      copyBtn.title = `Copy current page from ${sourceLocaleId || 'base'} to /${cell.fullPath}`;
      copyBtn.addEventListener('click', () => handleCopyPage(loc, relPath, { translate: false }));
      actionsRow.append(copyBtn);

      if (!sameLanguage) {
        const translateBtn = document.createElement('button');
        translateBtn.type = 'button';
        translateBtn.className = 'nx-btn-accent nx-btn-sm';
        translateBtn.disabled = isCopying || isTranslating;
        translateBtn.textContent = isTranslating ? 'Translating…' : 'Copy & Translate';
        translateBtn.title = `Copy current page to /${cell.fullPath} and translate into ${loc.label}`;
        translateBtn.addEventListener('click', () => handleCopyPage(loc, relPath, { translate: true }));
        actionsRow.append(translateBtn);
      }
    }

    card.append(actionsRow);
    frag.append(card);
  }

  return frag;
}

function buildPagesList() {
  const frag = document.createDocumentFragment();
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.canonicalPaths.filter((p) => !q || p.toLowerCase().includes(q));

  const heading = document.createElement('div');
  heading.className = 'rail-section-label';
  heading.innerHTML = `<span>Site pages (${escapeHtml(state.activeLocale)})</span><span class="lb-count">${filtered.length}</span>`;
  frag.append(heading);

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = `<h3>No matching pages</h3><p>No pages match "${escapeHtml(q)}".</p>`;
    frag.append(empty);
    return frag;
  }

  for (const relPath of filtered) {
    const row = state.matrix[relPath];
    const presentCount = state.locales.filter((l) => row[l.id]?.exists).length;
    const isActive = relPath === state.activeCanonicalPath;
    const targetCell = row[state.activeLocale]?.exists
      ? row[state.activeLocale]
      : state.locales.map((l) => row[l.id]).find((c) => c?.exists);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tree-item${isActive ? ' active' : ''}`;
    btn.innerHTML = `
      <span class="tree-path">/${escapeHtml(relPath === 'index' ? '' : relPath)}</span>
      <span class="lb-count${presentCount === state.locales.length ? ' is-complete' : ''}">
        ${presentCount}/${state.locales.length}
      </span>
    `;
    btn.addEventListener('click', () => {
      state.activeTab = 'locales';
      if (targetCell) {
        openInEWCanvas(targetCell.fullPath);
      } else {
        state.activeCanonicalPath = relPath;
        render();
      }
    });
    frag.append(btn);
  }

  return frag;
}

function syncProgressBar() {
  const bar = document.getElementById('lb-progress');
  if (!bar) return;
  const active = state.mode === 'loading' || Boolean(state.busyKey);
  bar.hidden = !active;
  if (state.busyKey) bar.setAttribute('aria-label', state.busyKey.split(':')[0]);
}

function renderBodyOnly() {
  const body = document.getElementById('rail-body');
  if (!body) {
    render();
    return;
  }
  body.innerHTML = '';
  if (state.mode === 'loading') {
    body.innerHTML = '<div class="empty-state"><h3>Loading locales…</h3><p>Reading site structure from Experience Workspace.</p></div>';
  } else if (state.locales.length === 0) {
    body.innerHTML = '<div class="empty-state"><h3>No locale folders found</h3><p>Expected folders such as <code>/en</code>, <code>/de-de</code>, or <code>/ch/fr</code>.</p></div>';
  } else if (state.activeTab === 'locales') {
    body.append(buildLocalesList());
  } else {
    body.append(buildPagesList());
  }

  // In standalone simulator mode, keep the left content canvas synced when stacked view is active
  const simDocWrap = document.getElementById('ew-sim-doc-wrap');
  if (state.mode === 'demo' && simDocWrap) {
    simDocWrap.innerHTML = '';
    if (state.viewMode === 'stacked') {
      simDocWrap.append(buildStackedView());
    } else {
      simDocWrap.append(buildSingleDemoDoc());
    }
  }
}

function buildSearchControl() {
  const placeholder = state.activeTab === 'locales'
    ? 'Search locales (e.g. de, Japan)…'
    : 'Filter pages…';

  if (customElements.get('nx-search')) {
    const search = document.createElement('nx-search');
    search.className = 'rail-search';
    search.setAttribute('variant', 'field');
    search.label = state.activeTab === 'locales' ? 'Search locales' : 'Filter pages';
    search.placeholder = placeholder;
    search.value = state.searchQuery;
    search.addEventListener('input', (e) => {
      state.searchQuery = e.target.value ?? '';
      saveUiState();
      renderBodyOnly();
    });
    return search;
  }

  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'nx-input rail-search-fallback';
  input.setAttribute('aria-label', placeholder);
  input.placeholder = placeholder;
  input.value = state.searchQuery;
  input.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    saveUiState();
    renderBodyOnly();
  });
  return input;
}

function buildSortControl() {
  const sortItems = [
    { value: 'default', label: 'Default' },
    { value: 'code', label: 'Code A–Z' },
    { value: 'label', label: 'Language A–Z' },
    { value: 'status', label: 'Status' },
  ];

  const wrap = document.createElement('div');
  wrap.className = 'rail-sort-wrap';

  if (customElements.get('nx-picker')) {
    const picker = document.createElement('nx-picker');
    picker.setAttribute('variant', 'field');
    picker.setAttribute('size', 's');
    picker.setAttribute('placement', 'below');
    picker.setAttribute('aria-label', 'Sort locales');
    picker.items = sortItems;
    picker.value = state.sortBy;
    picker.addEventListener('change', (e) => {
      state.sortBy = e.detail.value;
      saveUiState();
      renderBodyOnly();
    });
    wrap.append(picker);
    return wrap;
  }

  const sortSelect = document.createElement('select');
  sortSelect.className = 'nx-input rail-select-fallback';
  sortSelect.title = 'Sort locales';
  sortSelect.setAttribute('aria-label', 'Sort locales');
  sortSelect.innerHTML = sortItems
    .map((item) => `<option value="${item.value}">${item.label}</option>`)
    .join('');
  sortSelect.value = state.sortBy;
  sortSelect.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    saveUiState();
    renderBodyOnly();
  });
  wrap.append(sortSelect);
  return wrap;
}

function buildRailPanel() {
  const rail = document.createElement('div');
  rail.className = 'rail-app';

  // Header
  const header = document.createElement('header');
  header.className = 'rail-header';

  const titleRow = document.createElement('div');
  titleRow.className = 'rail-title-row';

  const brand = document.createElement('div');
  brand.className = 'rail-brand';
  const tile = document.createElement('span');
  tile.className = 'rail-brand-tile';
  tile.append(iconEl('globe'));
  const titleWrap = document.createElement('div');
  const h1 = document.createElement('h1');
  h1.className = 'rail-title';
  h1.textContent = 'Locales';
  titleWrap.append(h1);
  if (state.org && state.repo) {
    const sub = document.createElement('span');
    sub.className = 'rail-sub';
    sub.textContent = `${state.org}/${state.repo}`;
    titleWrap.append(sub);
  }
  brand.append(tile, titleWrap);
  titleRow.append(brand);

  const rightMeta = document.createElement('div');
  rightMeta.className = 'rail-header-actions';

  if (state.mode === 'demo') {
    const demoPill = document.createElement('span');
    demoPill.className = 'lb-demo-pill';
    demoPill.textContent = 'Demo';
    rightMeta.append(demoPill);
  }

  const stackActive = state.activeFullPath === STACK_PAGE_PATH
    || (state.mode === 'demo' && state.viewMode === 'stacked');
  const stackedBtn = document.createElement('button');
  stackedBtn.type = 'button';
  stackedBtn.className = `nx-action-btn nx-btn-sm${stackActive ? ' is-active' : ''}`;
  stackedBtn.disabled = state.busyKey === 'stack';
  stackedBtn.append(iconEl('layers'), document.createTextNode(state.busyKey === 'stack' ? 'Stacking…' : 'Stack in EW'));
  stackedBtn.title = 'Render all currently filtered locales stacked vertically in the Experience Workspace content area';
  stackedBtn.addEventListener('click', () => {
    openStackedInEWCanvas();
  });
  rightMeta.append(stackedBtn);

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = `nx-action-btn-icon nx-btn-sm${state.busyKey === 'reload' ? ' is-spinning' : ''}`;
  refreshBtn.disabled = state.busyKey === 'reload';
  refreshBtn.setAttribute('aria-label', 'Reload locales');
  refreshBtn.title = 'Re-fetch locales, pages, and status from Experience Workspace';
  refreshBtn.append(iconEl('refresh'));
  refreshBtn.addEventListener('click', async () => {
    state.busyKey = 'reload';
    render();
    try {
      await loadSiteData(state.activeFullPath, { force: true });
      showToast('Locales reloaded');
    } catch (err) {
      showToast(`Reload failed: ${err.message}`);
    } finally {
      state.busyKey = null;
      render();
    }
  });
  rightMeta.append(refreshBtn);
  titleRow.append(rightMeta);
  header.append(titleRow);

  // Current page context pill
  if (state.activeFullPath) {
    const ctx = document.createElement('div');
    ctx.className = 'rail-context';
    ctx.innerHTML = `
      <span class="rail-context-path" title="/${escapeHtml(state.activeFullPath)}">/${escapeHtml(state.activeFullPath)}</span>
      <span class="lb-count">${escapeHtml(state.activeLocale)}</span>
    `;
    header.append(ctx);
  }

  // S2 underline tabs with roving tabindex + arrow key navigation
  const tabsWrap = document.createElement('div');
  tabsWrap.className = 'rail-tabs';
  const tabList = document.createElement('div');
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', 'Locale Browser views');

  const tabDefs = [
    ['locales', 'Locales'],
    ['pages', 'All Pages'],
  ];

  const selectTab = (id) => {
    if (state.activeTab === id) return;
    state.activeTab = id;
    state.searchQuery = '';
    render();
  };

  tabList.addEventListener('keydown', (e) => {
    const i = tabDefs.findIndex(([id]) => id === state.activeTab);
    const next = {
      ArrowRight: (i + 1) % tabDefs.length,
      ArrowLeft: (i - 1 + tabDefs.length) % tabDefs.length,
      Home: 0,
      End: tabDefs.length - 1,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    selectTab(tabDefs[next][0]);
    document.getElementById(`lb-tab-${tabDefs[next][0]}`)?.focus();
  });

  for (const [id, label] of tabDefs) {
    const tabBtn = document.createElement('button');
    tabBtn.type = 'button';
    tabBtn.id = `lb-tab-${id}`;
    tabBtn.setAttribute('role', 'tab');
    tabBtn.setAttribute('aria-controls', 'rail-body');
    tabBtn.setAttribute('aria-selected', String(state.activeTab === id));
    tabBtn.setAttribute('tabindex', state.activeTab === id ? '0' : '-1');
    tabBtn.textContent = label;
    if (id === 'pages' && state.canonicalPaths.length > 0) {
      const count = document.createElement('span');
      count.className = 'lb-count';
      count.textContent = String(state.canonicalPaths.length);
      tabBtn.append(count);
    }
    tabBtn.addEventListener('click', () => selectTab(id));
    tabList.append(tabBtn);
  }

  tabsWrap.append(tabList);
  header.append(tabsWrap);

  const progress = document.createElement('div');
  progress.id = 'lb-progress';
  progress.className = 'lb-progress';
  progress.setAttribute('role', 'progressbar');
  progress.setAttribute('aria-label', 'Working');
  progress.hidden = state.mode !== 'loading' && !state.busyKey;
  header.append(progress);

  rail.append(header);

  // Search & Sort bar (persistent — typing only updates #rail-body, never loses focus!)
  const searchRow = document.createElement('div');
  searchRow.className = 'rail-search-row';
  searchRow.append(buildSearchControl());
  if (state.activeTab === 'locales') {
    searchRow.append(buildSortControl());
  }
  rail.append(searchRow);

  // Body
  const body = document.createElement('div');
  body.id = 'rail-body';
  body.className = 'rail-body';
  body.setAttribute('role', 'tabpanel');
  body.setAttribute('aria-labelledby', `lb-tab-${state.activeTab}`);

  if (state.mode === 'loading') {
    body.innerHTML = '<div class="empty-state"><h3>Loading locales…</h3><p>Reading site structure from Experience Workspace.</p></div>';
  } else if (state.locales.length === 0) {
    body.innerHTML = '<div class="empty-state"><h3>No locale folders found</h3><p>Expected folders such as <code>/en</code>, <code>/de-de</code>, or <code>/ch/fr</code>.</p></div>';
  } else if (state.activeTab === 'locales') {
    body.append(buildLocalesList());
  } else {
    body.append(buildPagesList());
  }

  rail.append(body);
  return rail;
}

function buildSingleDemoDoc() {
  const locObj = state.locales.find((l) => l.id === state.activeLocale);
  const preview = DEMO_PAGE_PREVIEW[state.activeFullPath] || {
    heading: `/${state.activeFullPath}`,
    lead: `Localized document content for ${locObj?.label || state.activeLocale}. Click another locale in the right rail to switch the Experience Workspace content area.`,
    cta: 'Edit block',
  };
  const cell = state.matrix[state.activeCanonicalPath]?.[state.activeLocale];
  const badge = getStatusBadge(cell, state.statusCache[state.activeFullPath]);

  const article = document.createElement('article');
  article.className = 'ew-sim-doc';
  article.innerHTML = `
    <div class="ew-sim-doc-meta">
      ${statusLightHtml('current', state.activeLocale)}
      <span>${escapeHtml(locObj?.label || '')}</span>
      ${statusLightHtml(badge.variant, badge.label)}
    </div>
    <h1>${escapeHtml(preview.heading)}</h1>
    <p>${escapeHtml(preview.lead)}</p>
    <span class="nx-btn-accent">${escapeHtml(preview.cta)}</span>
  `;
  return article;
}

/**
 * In standalone local preview (outside an EW iframe), renders a simulated
 * Experience Workspace content canvas on the left and docks our right-rail
 * extension on the right so clicking any locale updates the content area live.
 */
function buildStandaloneSimulator(railPanel) {
  const shell = document.createElement('div');
  shell.className = 'ew-sim-shell';

  const canvas = document.createElement('section');
  canvas.className = 'ew-sim-canvas';

  const hashUrl = state.viewMode === 'stacked'
    ? `Stacked view (${getFilteredLocales(state.matrix[state.activeCanonicalPath] || {}).length} filtered locales)`
    : `da.live/edit#/${state.org}/${state.repo}/${state.activeFullPath}`;

  const bar = document.createElement('div');
  bar.className = 'ew-sim-bar';
  bar.innerHTML = `
    <strong>Experience Workspace Canvas (Local Simulator)</strong>
    <span class="ew-sim-hash">${escapeHtml(hashUrl)}</span>
  `;
  canvas.append(bar);

  const docWrap = document.createElement('div');
  docWrap.id = 'ew-sim-doc-wrap';
  docWrap.className = 'ew-sim-doc-wrap';
  if (state.viewMode === 'stacked') {
    docWrap.append(buildStackedView());
  } else {
    docWrap.append(buildSingleDemoDoc());
  }
  canvas.append(docWrap);

  const railFrame = document.createElement('aside');
  railFrame.className = 'ew-sim-rail-frame';
  railFrame.append(railPanel);

  shell.append(canvas, railFrame);
  return shell;
}

function popoverOpen() {
  return [...document.querySelectorAll('nx-picker')]
    .some((p) => p.open || p.shadowRoot?.querySelector('[aria-expanded="true"]'));
}

function render() {
  if (popoverOpen()) {
    clearTimeout(renderRetry);
    renderRetry = setTimeout(render, 300);
    return;
  }

  const root = document.getElementById('app');
  if (!root) return;
  root.innerHTML = '';

  const railPanel = buildRailPanel();
  if (state.mode === 'demo') {
    root.append(buildStandaloneSimulator(railPanel));
  } else {
    root.append(railPanel);
  }
}

function hydrateFromCacheSync() {
  if (window.self === window.top) return false;
  const lastSite = readLastSite();
  if (!lastSite?.org || !lastSite?.repo) return false;
  const cached = readCache(lastSite.org, lastSite.repo);
  if (!cached?.locales?.length) return false;

  state.mode = 'ew';
  state.org = lastSite.org;
  state.repo = lastSite.repo;
  state.ref = lastSite.ref || 'main';
  state.locales = cached.locales;
  state.canonicalPaths = cached.canonicalPaths || [];
  state.matrix = cached.matrix || {};
  state.statsByLocale = cached.statsByLocale || {};
  state.statusCache = cached.statusCache || {};

  const pendingPath = readPendingPath();
  if (pendingPath === STACK_PAGE_PATH) {
    state.activeFullPath = STACK_PAGE_PATH;
  } else if (pendingPath) {
    const { locale, relativePath } = splitLocalePath(pendingPath, state.locales);
    if (locale) state.activeLocale = locale;
    if (state.matrix[relativePath]) {
      state.activeCanonicalPath = relativePath;
      state.activeFullPath = state.matrix[relativePath][state.activeLocale]?.fullPath || pendingPath;
    }
  }
  if (!state.activeLocale && state.locales.length > 0) {
    state.activeLocale = state.locales[0].id;
  }
  if (!state.activeCanonicalPath && state.canonicalPaths.length > 0) {
    [state.activeCanonicalPath] = state.canonicalPaths;
  }
  if (state.activeCanonicalPath && state.activeLocale && !state.activeFullPath) {
    const cell = state.matrix[state.activeCanonicalPath]?.[state.activeLocale];
    state.activeFullPath = cell?.fullPath || `${state.activeLocale}/${state.activeCanonicalPath}`;
  }

  return true;
}

async function init() {
  // Restore persisted search filter & sort choice, and hydrate synchronously
  // from sessionStorage before awaiting DA_SDK so the locale list paints on frame 0.
  restoreUiState();
  const hydrated = hydrateFromCacheSync();
  render();

  const [, sdk] = await Promise.all([loadNx2Components(), resolveSDK()]);
  const org = sdk?.context?.org ?? sdk?.project?.org;
  const repo = sdk?.context?.repo ?? sdk?.project?.repo;

  if (sdk && org && repo) {
    const sameSite = hydrated && state.org === org && state.repo === repo;
    state.mode = 'ew';
    state.org = org;
    state.repo = repo;
    state.ref = sdk.context?.ref ?? sdk?.project?.ref ?? 'main';
    state.token = sdk.token || '';
    state.actions = sdk.actions || null;
    state.client = new DAClient({
      org: state.org,
      repo: state.repo,
      ref: state.ref,
      token: state.token,
    });

    const initialPath = normalizePath(
      sdk.context?.path
        ?? sdk.project?.path
        ?? sdk.project?.pathname
        ?? sdk.path
        ?? '',
    );

    if (sameSite) {
      // Already painted from cache — only update highlight if EW navigated elsewhere.
      if (initialPath === STACK_PAGE_PATH) {
        if (state.activeFullPath !== STACK_PAGE_PATH) {
          state.activeFullPath = STACK_PAGE_PATH;
        }
        render();
        return;
      }
      if (initialPath && initialPath !== state.activeFullPath) {
        const { locale, relativePath } = splitLocalePath(initialPath, state.locales);
        if (locale) state.activeLocale = locale;
        if (state.matrix[relativePath]) {
          state.activeCanonicalPath = relativePath;
          state.activeFullPath = state.matrix[relativePath][state.activeLocale]?.fullPath
            || initialPath;
          saveUiState();
        }
      }
      render();
      return;
    }

    await loadSiteData(initialPath);
  } else if (!hydrated) {
    state.mode = 'demo';
    state.org = DEMO_ORG;
    state.repo = DEMO_REPO;
    state.client = new DAClient({ org: DEMO_ORG, repo: DEMO_REPO });
    await loadSiteData('en-us/index');
  }
}

init().catch((err) => {
  showToast(`Initialization error: ${err.message}`);
});
