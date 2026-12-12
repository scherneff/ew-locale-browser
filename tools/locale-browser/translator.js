/**
 * DOM-safe HTML translator for AEM Edge Delivery / DA pages.
 * Preserves all EDS block structure, classes, images, links, icons (:name:),
 * section-metadata, and metadata keys — translating only human-readable text.
 */

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'NOSCRIPT', 'SVG']);
const TRANSLATABLE_META_KEYS = new Set(['title', 'description', 'og:title', 'og:description']);

/**
 * Normalizes a locale folder code (e.g. "zh-tw", "nb-no", "en-us") into
 * a language code suitable for translation APIs.
 * @param {string} localeId
 * @returns {string}
 */
export function toTranslateLang(localeId) {
  if (!localeId) return 'en';
  const clean = localeId.toLowerCase().replace(/[_/]/g, '-');
  if (clean === 'zh-tw' || clean === 'zh-hk') return 'zh-TW';
  if (clean === 'zh-cn' || clean === 'zh-hans') return 'zh-CN';
  if (clean === 'nb-no' || clean === 'nb') return 'no';
  const [first, second] = clean.split('-');
  // Handle region/lang like "ch-fr" -> "fr"
  if (first.length === 2 && second && ['en', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'nl', 'pt', 'zh', 'ar'].includes(second) && !['en', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'nl', 'pt', 'zh', 'ar'].includes(first)) {
    return second;
  }
  return first;
}

/**
 * Translates a single plain-text string using Google Translate's public GTX endpoint
 * with automatic fallback to MyMemory.
 * @param {string} text
 * @param {string} sourceLang
 * @param {string} targetLang
 * @returns {Promise<string>}
 */
export async function translateText(text, sourceLang, targetLang) {
  if (!text || !text.trim()) return text;
  if (sourceLang.toLowerCase() === targetLang.toLowerCase()) return text;

  const leading = text.match(/^\s*/)?.[0] || '';
  const trailing = text.match(/\s*$/)?.[0] || '';
  const core = text.trim();

  // Skip pure numbers, punctuation, URLs, or :icon: tokens
  if (/^[\d\s.,:%/+-]+$/.test(core) || /^https?:\/\//i.test(core) || /^:[a-z0-9-]+:$/i.test(core)) {
    return text;
  }

  // Primary: Google Translate GTX endpoint (CORS: *)
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(core)}`;
    const resp = await fetch(url);
    if (resp.ok) {
      const data = await resp.json();
      if (Array.isArray(data?.[0])) {
        const translated = data[0].map((chunk) => chunk?.[0] || '').join('');
        if (translated) return `${leading}${translated}${trailing}`;
      }
    }
  } catch {
    // fall through to MyMemory
  }

  // Fallback: MyMemory API (CORS: *)
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(core)}&langpair=${encodeURIComponent(`${sourceLang}|${targetLang}`)}`;
    const resp = await fetch(url);
    if (resp.ok) {
      const data = await resp.json();
      const translated = data?.responseData?.translatedText;
      if (translated) return `${leading}${translated}${trailing}`;
    }
  } catch {
    // return original on failure
  }

  return text;
}

/**
 * Checks whether a text node inside a `.metadata` block belongs to a translatable
 * value cell (second column of a title/description row) vs a key cell.
 * @param {Node} node
 * @returns {boolean}
 */
function shouldTranslateInMetadata(node) {
  const el = node.parentElement;
  if (!el) return false;
  const metaBlock = el.closest('.metadata');
  if (!metaBlock) return true;

  // Each direct child div of .metadata is a row: [keyDiv, valueDiv]
  const row = el.closest('.metadata > div');
  if (!row || row.children.length < 2) return false;
  const keyDiv = row.children[0];
  const valDiv = row.children[1];
  if (!valDiv.contains(el)) return false;

  const keyName = (keyDiv.textContent || '').trim().toLowerCase();
  return TRANSLATABLE_META_KEYS.has(keyName);
}

/**
 * Translates a full DA page HTML string from sourceLocale to targetLocale while
 * keeping all EDS DOM structure, block names, images, and metadata keys intact.
 * @param {string} html
 * @param {string} sourceLocale
 * @param {string} targetLocale
 * @returns {Promise<string>}
 */
export async function translateDAHtml(html, sourceLocale, targetLocale) {
  const srcLang = toTranslateLang(sourceLocale);
  const tgtLang = toTranslateLang(targetLocale);

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const main = doc.querySelector('main');
  if (!main) return html;

  // Rewrite internal locale links (/en-us/... -> /es-es/...)
  const srcPrefix = `/${sourceLocale.replace(/^\/+|\/+$/g, '')}/`;
  const tgtPrefix = `/${targetLocale.replace(/^\/+|\/+$/g, '')}/`;
  main.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (href && href.startsWith(srcPrefix)) {
      a.setAttribute('href', tgtPrefix + href.slice(srcPrefix.length));
    }
  });

  if (srcLang.toLowerCase() === tgtLang.toLowerCase()) {
    return `<body><header></header>${main.outerHTML}<footer></footer></body>`;
  }

  // Collect translatable text nodes inside <main>
  const textNodes = [];
  const walker = doc.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    const parent = current.parentElement;
    if (
      parent
      && !SKIP_TAGS.has(parent.tagName)
      && !parent.closest('.section-metadata')
      && shouldTranslateInMetadata(current)
      && current.nodeValue
      && current.nodeValue.trim().length > 0
    ) {
      textNodes.push(current);
    }
    current = walker.nextNode();
  }

  // Translate with bounded concurrency (6 at a time)
  const CONCURRENCY = 6;
  let idx = 0;
  async function worker() {
    while (idx < textNodes.length) {
      const node = textNodes[idx];
      idx += 1;
      // eslint-disable-next-line no-await-in-loop
      node.nodeValue = await translateText(node.nodeValue, srcLang, tgtLang);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, textNodes.length) }, () => worker()),
  );

  // Also translate image alt attributes
  const imgs = [...main.querySelectorAll('img[alt]')].filter((img) => img.getAttribute('alt')?.trim());
  await Promise.all(
    imgs.map(async (img) => {
      const translatedAlt = await translateText(img.getAttribute('alt'), srcLang, tgtLang);
      img.setAttribute('alt', translatedAlt);
    }),
  );

  return `<body><header></header>${main.outerHTML}<footer></footer></body>`;
}
