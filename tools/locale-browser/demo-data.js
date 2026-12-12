/**
 * Sample multi-locale dataset used when previewing the right-rail extension
 * standalone outside Experience Workspace (no token required).
 */

const now = Date.now();
const hoursAgo = (h) => now - h * 3600 * 1000;

export const DEMO_ORG = 'acme-corp';
export const DEMO_REPO = 'global-site';

export const DEMO_ROOT_ENTRIES = [
  { name: 'en-us', path: '/acme-corp/global-site/en-us' },
  { name: 'de-de', path: '/acme-corp/global-site/de-de' },
  { name: 'fr-fr', path: '/acme-corp/global-site/fr-fr' },
  { name: 'ja-jp', path: '/acme-corp/global-site/ja-jp' },
  { name: 'es-es', path: '/acme-corp/global-site/es-es' },
  { name: 'nav', path: '/acme-corp/global-site/nav.html', ext: 'html' },
];

export const DEMO_PAGES_BY_LOCALE = {
  'en-us': [
    { path: 'en-us/index', lastModified: hoursAgo(2) },
    { path: 'en-us/products/overview', lastModified: hoursAgo(6) },
    { path: 'en-us/products/analytics', lastModified: hoursAgo(12) },
    { path: 'en-us/products/commerce', lastModified: hoursAgo(4) },
    { path: 'en-us/solutions/enterprise', lastModified: hoursAgo(24) },
    { path: 'en-us/about/company', lastModified: hoursAgo(72) },
    { path: 'en-us/blog/launch-2026', lastModified: hoursAgo(1) },
  ],
  'de-de': [
    { path: 'de-de/index', lastModified: hoursAgo(3) },
    { path: 'de-de/products/overview', lastModified: hoursAgo(8) },
    { path: 'de-de/products/analytics', lastModified: hoursAgo(16) },
    { path: 'de-de/products/commerce', lastModified: hoursAgo(18) },
    { path: 'de-de/solutions/enterprise', lastModified: hoursAgo(30) },
    { path: 'de-de/about/company', lastModified: hoursAgo(80) },
  ],
  'fr-fr': [
    { path: 'fr-fr/index', lastModified: hoursAgo(5) },
    { path: 'fr-fr/products/overview', lastModified: hoursAgo(10) },
    { path: 'fr-fr/products/analytics', lastModified: hoursAgo(20) },
    { path: 'fr-fr/about/company', lastModified: hoursAgo(90) },
  ],
  'ja-jp': [
    { path: 'ja-jp/index', lastModified: hoursAgo(7) },
    { path: 'ja-jp/products/overview', lastModified: hoursAgo(14) },
    { path: 'ja-jp/solutions/enterprise', lastModified: hoursAgo(40) },
  ],
  'es-es': [
    { path: 'es-es/index', lastModified: hoursAgo(9) },
    { path: 'es-es/products/overview', lastModified: hoursAgo(22) },
  ],
};

export const DEMO_STATUS = {
  'en-us/index': {
    preview: { status: 200, lastModified: new Date(hoursAgo(2)).toUTCString() },
    live: { status: 200, lastModified: new Date(hoursAgo(2)).toUTCString() },
  },
  'en-us/products/overview': {
    preview: { status: 200, lastModified: new Date(hoursAgo(6)).toUTCString() },
    live: { status: 200, lastModified: new Date(hoursAgo(6)).toUTCString() },
  },
  'en-us/blog/launch-2026': {
    preview: { status: 200, lastModified: new Date(hoursAgo(1)).toUTCString() },
    live: { status: 404 },
  },
  'de-de/index': {
    preview: { status: 200, lastModified: new Date(hoursAgo(3)).toUTCString() },
    live: { status: 200, lastModified: new Date(hoursAgo(3)).toUTCString() },
  },
  'de-de/products/overview': {
    preview: { status: 200, lastModified: new Date(hoursAgo(8)).toUTCString() },
    live: { status: 404 },
  },
  'fr-fr/index': {
    preview: { status: 200, lastModified: new Date(hoursAgo(5)).toUTCString() },
    live: { status: 200, lastModified: new Date(hoursAgo(5)).toUTCString() },
  },
  'ja-jp/index': {
    preview: { status: 200, lastModified: new Date(hoursAgo(7)).toUTCString() },
    live: { status: 200, lastModified: new Date(hoursAgo(7)).toUTCString() },
  },
  'es-es/index': {
    preview: { status: 404 },
    live: { status: 404 },
  },
};

export const DEMO_PAGE_PREVIEW = {
  'en-us/index': {
    heading: 'Build faster digital experiences',
    lead: 'Create, localize, and publish pages at edge speed with AEM Edge Delivery Services and Experience Workspace.',
    cta: 'Get started',
  },
  'de-de/index': {
    heading: 'Digitale Erlebnisse schneller erstellen',
    lead: 'Erstellen, lokalisieren und veröffentlichen Sie Seiten mit AEM Edge Delivery Services und Experience Workspace.',
    cta: 'Jetzt starten',
  },
  'fr-fr/index': {
    heading: 'Créez des expériences numériques plus rapides',
    lead: 'Créez, localisez et publiez vos pages à la vitesse de la périphérie avec AEM Edge Delivery Services.',
    cta: 'Commencer',
  },
  'ja-jp/index': {
    heading: 'より速いデジタル体験を構築',
    lead: 'AEM Edge Delivery Services と Experience Workspace で、ページの作成・多言語展開・公開を高速化します。',
    cta: '今すぐ始める',
  },
  'es-es/index': {
    heading: 'Crea experiencias digitales más rápidas',
    lead: 'Crea, localiza y publica páginas a velocidad de borde con AEM Edge Delivery Services y Experience Workspace.',
    cta: 'Comenzar',
  },
  'en-us/products/overview': {
    heading: 'Platform Overview',
    lead: 'Everything your content and engineering teams need to author in Experience Workspace and deliver globally.',
    cta: 'Explore capabilities',
  },
  'de-de/products/overview': {
    heading: 'Plattform-Übersicht',
    lead: 'Alles, was Ihre Redaktions- und Entwicklungsteams für weltweite Auslieferung benötigen.',
    cta: 'Funktionen entdecken',
  },
  'fr-fr/products/overview': {
    heading: 'Présentation de la plateforme',
    lead: 'Tout ce dont vos équipes éditoriales et techniques ont besoin pour publier à l’échelle mondiale.',
    cta: 'Découvrir',
  },
  'ja-jp/products/overview': {
    heading: 'プラットフォーム概要',
    lead: 'グローバル配信に必要なオーサリングと開発機能をすべて備えています。',
    cta: '機能を見る',
  },
  'es-es/products/overview': {
    heading: 'Descripción general de la plataforma',
    lead: 'Todo lo que necesitan tus equipos de contenido e ingeniería para publicar globalmente.',
    cta: 'Explorar funciones',
  },
};
