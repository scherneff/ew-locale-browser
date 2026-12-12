import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isLocaleSegment,
  formatLocaleLabel,
  discoverLocales,
  splitLocalePath,
  buildLocalePath,
  buildCoverageMatrix,
  scoreLocaleMatch,
} from '../tools/locale-browser/locale-discovery.js';

describe('isLocaleSegment', () => {
  it('recognizes standard language and language-region codes', () => {
    assert.equal(isLocaleSegment('en'), true);
    assert.equal(isLocaleSegment('de-de'), true);
    assert.equal(isLocaleSegment('en-US'), true);
    assert.equal(isLocaleSegment('zh-hans'), true);
    assert.equal(isLocaleSegment('zh-hans-cn'), true);
    assert.equal(isLocaleSegment('us-en'), true);
  });

  it('rejects non-locale folders', () => {
    assert.equal(isLocaleSegment('blocks'), false);
    assert.equal(isLocaleSegment('fragments'), false);
    assert.equal(isLocaleSegment('tools'), false);
    assert.equal(isLocaleSegment('.da'), false);
    assert.equal(isLocaleSegment(''), false);
  });
});

describe('formatLocaleLabel', () => {
  it('formats readable names for locale codes', () => {
    assert.match(formatLocaleLabel('en-us'), /English.*United States/i);
    assert.match(formatLocaleLabel('de-ch'), /German.*Switzerland/i);
    assert.match(formatLocaleLabel('ch/fr'), /French.*Switzerland/i);
    assert.match(formatLocaleLabel('ja'), /Japanese/i);
  });
});

describe('discoverLocales', () => {
  it('discovers flat locales and sorts English first', () => {
    const entries = [
      { name: 'fr-fr' },
      { name: 'de-de' },
      { name: 'en-us' },
      { name: 'blocks' },
      { name: 'nav', ext: 'html' },
    ];
    const locales = discoverLocales(entries);
    assert.deepEqual(
      locales.map((l) => l.id),
      ['en-us', 'de-de', 'fr-fr'],
    );
  });

  it('discovers nested region/language folders', () => {
    const entries = [
      { name: 'ch' },
      { name: 'us' },
    ];
    const nested = {
      ch: [{ name: 'de' }, { name: 'fr' }],
      us: [{ name: 'en' }, { name: 'es' }],
    };
    const locales = discoverLocales(entries, nested);
    assert.deepEqual(
      locales.map((l) => l.id),
      ['us/en', 'ch/de', 'ch/fr', 'us/es'],
    );
  });
});

describe('splitLocalePath & buildLocalePath', () => {
  const locales = [
    { id: 'en-us', prefix: 'en-us' },
    { id: 'de-de', prefix: 'de-de' },
    { id: 'ch/fr', prefix: 'ch/fr' },
  ];

  it('splits locale prefix from relative path', () => {
    assert.deepEqual(splitLocalePath('/en-us/products/widget.html', locales), {
      locale: 'en-us',
      relativePath: 'products/widget',
    });
    assert.deepEqual(splitLocalePath('ch/fr/index', locales), {
      locale: 'ch/fr',
      relativePath: 'index',
    });
  });

  it('builds full locale path cleanly', () => {
    assert.equal(buildLocalePath('de-de', 'products/widget'), 'de-de/products/widget');
    assert.equal(buildLocalePath('de-de', 'index'), 'de-de/index');
  });
});

describe('buildCoverageMatrix', () => {
  it('computes coverage percentages and missing entries', () => {
    const locales = [
      { id: 'en-us', prefix: 'en-us', label: 'English (United States)' },
      { id: 'de-de', prefix: 'de-de', label: 'German (Germany)' },
    ];
    const pagesByLocale = {
      'en-us': [{ path: 'en-us/index' }, { path: 'en-us/about' }],
      'de-de': [{ path: 'de-de/index' }],
    };

    const { canonicalPaths, matrix, statsByLocale } = buildCoverageMatrix(locales, pagesByLocale);
    assert.deepEqual(canonicalPaths, ['index', 'about']);
    assert.equal(matrix.about['en-us'].exists, true);
    assert.equal(matrix.about['de-de'].exists, false);
    assert.equal(matrix.about['de-de'].fullPath, 'de-de/about');
    assert.equal(statsByLocale['en-us'].percent, 100);
    assert.equal(statsByLocale['de-de'].percent, 50);
  });
});

describe('scoreLocaleMatch', () => {
  it('matches "es" to Spanish locales without false positives in United States or Chinese', () => {
    assert.ok(scoreLocaleMatch({ id: 'es-es', label: 'Spanish (Spain)' }, 'es') > 0);
    assert.ok(scoreLocaleMatch({ id: 'es-mx', label: 'Spanish (Mexico)' }, 'es') > 0);
    assert.equal(scoreLocaleMatch({ id: 'en-us', label: 'English (United States)' }, 'es'), 0);
    assert.equal(scoreLocaleMatch({ id: 'zh-cn', label: 'Chinese (China)' }, 'es'), 0);
    assert.equal(scoreLocaleMatch({ id: 'ja-jp', label: 'Japanese (Japan)' }, 'es'), 0);
    assert.equal(scoreLocaleMatch({ id: 'pt-br', label: 'Portuguese (Brazil)' }, 'es'), 0);
  });

  it('matches country/language word prefixes like "japan" and "switz"', () => {
    assert.ok(scoreLocaleMatch({ id: 'ja-jp', label: 'Japanese (Japan)' }, 'japan') > 0);
    assert.ok(scoreLocaleMatch({ id: 'de-ch', label: 'German (Switzerland)' }, 'switz') > 0);
  });
});
