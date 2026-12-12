/**
 * Locale discovery, BCP-47 parsing, path normalization, and coverage matrix helpers.
 */

const LANGUAGE_CODES = new Set([
  'ar', 'bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr',
  'he', 'hi', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv', 'ms',
  'nb', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sr', 'sv',
  'th', 'tr', 'uk', 'vi', 'zh',
]);

const REGION_CODES = new Set([
  'ae', 'ar', 'at', 'au', 'bd', 'be', 'bg', 'bh', 'br', 'ca', 'ch',
  'cl', 'cn', 'co', 'cr', 'cy', 'cz', 'de', 'dk', 'ec', 'ee', 'eg',
  'es', 'fi', 'fr', 'gb', 'gr', 'hk', 'hr', 'hu', 'id', 'ie', 'il',
  'in', 'is', 'it', 'jo', 'jp', 'ke', 'kr', 'kw', 'lb', 'lt', 'lu',
  'lv', 'ma', 'mt', 'mx', 'my', 'ng', 'nl', 'no', 'nz', 'om', 'pa',
  'pe', 'ph', 'pk', 'pl', 'pt', 'qa', 'ro', 'rs', 'ru', 'sa', 'se',
  'sg', 'si', 'sk', 'th', 'tr', 'tw', 'ua', 'uk', 'us', 'uy', 'vn',
  'za', 'latam', 'emea', 'apac', 'global',
]);

const DISPLAY_NAMES = typeof Intl !== 'undefined' && Intl.DisplayNames
  ? {
    lang: new Intl.DisplayNames(['en'], { type: 'language' }),
    region: new Intl.DisplayNames(['en'], { type: 'region' }),
  }
  : null;

/**
 * Checks whether a single folder segment looks like a locale code
 * (e.g. "en", "de", "en-us", "zh-hans", "pt_br").
 * @param {string} segment
 * @returns {boolean}
 */
export function isLocaleSegment(segment) {
  if (!segment || typeof segment !== 'string') return false;
  const clean = segment.trim().toLowerCase().replace(/_/g, '-');
  const parts = clean.split('-');
  if (parts.length === 1) {
    return LANGUAGE_CODES.has(parts[0]);
  }
  if (parts.length === 2) {
    const [first, second] = parts;
    // Standard lang-region (en-us) or region-lang (us-en) or lang-script (zh-hans)
    if (LANGUAGE_CODES.has(first) && (REGION_CODES.has(second) || /^[a-z]{4}$/.test(second))) {
      return true;
    }
    if (REGION_CODES.has(first) && LANGUAGE_CODES.has(second)) {
      return true;
    }
  }
  if (parts.length === 3) {
    const [lang, script, region] = parts;
    return LANGUAGE_CODES.has(lang) && /^[a-z]{4}$/.test(script) && REGION_CODES.has(region);
  }
  return false;
}

/**
 * Checks whether a segment looks like a country/region folder (e.g. "us", "ch", "de")
 * that may contain nested language folders (e.g. "/ch/de", "/ch/fr").
 * @param {string} segment
 * @returns {boolean}
 */
export function isRegionSegment(segment) {
  if (!segment || typeof segment !== 'string') return false;
  return REGION_CODES.has(segment.trim().toLowerCase());
}

/**
 * Produces a human-readable label for a locale code or prefix (e.g. "de-ch" -> "German (Switzerland)").
 * @param {string} code
 * @returns {string}
 */
export function formatLocaleLabel(code) {
  const normalized = code.replace(/^\/+|\/+$/g, '').replace(/\//g, '-').replace(/_/g, '-');
  const parts = normalized.toLowerCase().split('-').filter(Boolean);
  if (!parts.length) return code;

  let lang;
  let region;
  if (parts.length === 1) {
    [lang] = parts;
  } else if (LANGUAGE_CODES.has(parts[0])) {
    [lang] = parts;
    region = parts[parts.length - 1];
  } else if (LANGUAGE_CODES.has(parts[1])) {
    [region, lang] = parts;
  }

  if (DISPLAY_NAMES && lang) {
    try {
      const langName = DISPLAY_NAMES.lang.of(lang);
      if (region && /^[a-z]{2}$/.test(region)) {
        const regName = DISPLAY_NAMES.region.of(region.toUpperCase());
        if (langName && regName) return `${langName} (${regName})`;
      }
      if (langName) return langName;
    } catch {
      // fall through to uppercase code
    }
  }

  return normalized.toUpperCase();
}

/**
 * Normalizes a DA path by stripping leading/trailing slashes and optional .html extension.
 * @param {string} path
 * @returns {string}
 */
export function normalizePath(path) {
  if (!path) return '';
  return path
    .replace(/\.html$/i, '')
    .replace(/^\/+|\/+$/g, '');
}

/**
 * Discovers locales from top-level folder entries (and optional nested region/lang folders).
 * @param {Array<{ name: string, path: string, ext?: string }>} rootEntries
 * @param {Record<string, Array<{ name: string, path: string, ext?: string }>>} [nestedByRegion]
 * @returns {Array<{ id: string, prefix: string, label: string }>}
 */
export function discoverLocales(rootEntries = [], nestedByRegion = {}) {
  const locales = [];
  const seen = new Set();

  for (const entry of rootEntries) {
    if (entry.ext) continue; // skip files
    const seg = entry.name?.toLowerCase();
    if (!seg || seg.startsWith('.')) continue;

    // Check nested region/language (e.g. /ch/de, /ch/fr) first if provided
    const children = nestedByRegion[seg];
    if (Array.isArray(children) && children.length > 0) {
      const langChildren = children.filter((c) => !c.ext && isLocaleSegment(c.name));
      if (langChildren.length > 0) {
        for (const child of langChildren) {
          const prefix = `${seg}/${child.name.toLowerCase()}`;
          if (!seen.has(prefix)) {
            seen.add(prefix);
            locales.push({
              id: prefix,
              prefix,
              label: formatLocaleLabel(prefix),
            });
          }
        }
        continue;
      }
    }

    if (isLocaleSegment(seg) && !seen.has(seg)) {
      seen.add(seg);
      locales.push({
        id: seg,
        prefix: seg,
        label: formatLocaleLabel(seg),
      });
    }
  }

  // Sort alphabetically, preferring "en" or "en-us" first
  return locales.sort((a, b) => {
    const score = (id) => {
      if (id === 'en' || id === 'en-us' || id === 'us/en') return 0;
      if (id.startsWith('en')) return 1;
      return 2;
    };
    const diff = score(a.id) - score(b.id);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });
}

/**
 * Strips the matching locale prefix from a page path, returning the canonical relative path.
 * Example: ("de-de/products/widget", [{ prefix: "de-de" }]) -> { locale: "de-de", relativePath: "products/widget" }
 * @param {string} rawPath
 * @param {Array<{ id: string, prefix: string }>} locales
 * @returns {{ locale: string | null, relativePath: string }}
 */
export function splitLocalePath(rawPath, locales) {
  const clean = normalizePath(rawPath);
  // Sort longest prefix first so "us/en" matches before "us"
  const sorted = [...locales].sort((a, b) => b.prefix.length - a.prefix.length);

  for (const loc of sorted) {
    if (clean === loc.prefix) {
      return { locale: loc.id, relativePath: 'index' };
    }
    if (clean.startsWith(`${loc.prefix}/`)) {
      const rest = clean.slice(loc.prefix.length + 1) || 'index';
      return { locale: loc.id, relativePath: rest };
    }
  }

  return { locale: null, relativePath: clean || 'index' };
}

/**
 * Builds the full DA page path (without .html) for a target locale and canonical relative path.
 * @param {string} localePrefix
 * @param {string} relativePath
 * @returns {string}
 */
export function buildLocalePath(localePrefix, relativePath) {
  const cleanPrefix = normalizePath(localePrefix);
  const cleanRel = normalizePath(relativePath);
  if (!cleanRel || cleanRel === 'index') {
    return `${cleanPrefix}/index`;
  }
  return `${cleanPrefix}/${cleanRel}`;
}

/**
 * Matches a locale against a user search query using code-prefix and word-prefix matching
 * (so "es" matches "es-es" and "es-mx", NOT "United Stat[es]" or "Chin[es]e").
 * Returns a relevance score (0 = no match, higher = better match).
 * @param {{ id: string, label: string }} loc
 * @param {string} rawQuery
 * @returns {number}
 */
export function scoreLocaleMatch(loc, rawQuery) {
  const q = (rawQuery || '').trim().toLowerCase();
  if (!q) return 1;

  const id = loc.id.toLowerCase();
  if (id === q) return 100;
  if (id.startsWith(`${q}-`) || id.startsWith(`${q}/`) || id.startsWith(q)) return 90;

  const idParts = id.split(/[-/]/);
  if (idParts.some((part) => part === q)) return 80;
  if (idParts.some((part) => part.startsWith(q))) return 70;

  const label = (loc.label || '').toLowerCase();
  if (label.startsWith(q)) return 60;

  const words = label.split(/[\s(),/-]+/).filter(Boolean);
  if (words.some((w) => w.startsWith(q))) return 50;

  return 0;
}

/**
 * Builds a coverage matrix across all locales and canonical pages.
 * @param {Array<{ id: string, prefix: string, label: string }>} locales
 * @param {Record<string, Array<{ path: string, lastModified?: number }>>} pagesByLocale
 * @returns {{
 *   canonicalPaths: string[],
 *   matrix: Record<string, Record<string, { exists: boolean, fullPath: string, lastModified?: number }>>,
 *   statsByLocale: Record<string, { present: number, missing: number, total: number, percent: number }>
 * }}
 */
export function buildCoverageMatrix(locales, pagesByLocale) {
  const canonicalSet = new Set();
  const lookup = {};

  for (const loc of locales) {
    lookup[loc.id] = new Map();
    const pages = pagesByLocale[loc.id] || [];
    for (const page of pages) {
      const { relativePath } = splitLocalePath(page.path, locales);
      canonicalSet.add(relativePath);
      lookup[loc.id].set(relativePath, page);
    }
  }

  const canonicalPaths = [...canonicalSet].sort((a, b) => {
    if (a === 'index') return -1;
    if (b === 'index') return 1;
    return a.localeCompare(b);
  });

  const matrix = {};
  const statsByLocale = {};

  for (const loc of locales) {
    statsByLocale[loc.id] = {
      present: 0,
      missing: 0,
      total: canonicalPaths.length,
      percent: 0,
    };
  }

  for (const relPath of canonicalPaths) {
    matrix[relPath] = {};
    for (const loc of locales) {
      const hit = lookup[loc.id].get(relPath);
      const fullPath = buildLocalePath(loc.prefix, relPath);
      if (hit) {
        statsByLocale[loc.id].present += 1;
        matrix[relPath][loc.id] = {
          exists: true,
          fullPath,
          lastModified: hit.lastModified,
        };
      } else {
        statsByLocale[loc.id].missing += 1;
        matrix[relPath][loc.id] = {
          exists: false,
          fullPath,
        };
      }
    }
  }

  for (const loc of locales) {
    const stat = statsByLocale[loc.id];
    stat.percent = stat.total > 0 ? Math.round((stat.present / stat.total) * 100) : 100;
  }

  return { canonicalPaths, matrix, statsByLocale };
}
