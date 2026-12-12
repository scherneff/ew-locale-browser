/**
 * Client for Experience Workspace (DA Admin API at admin.da.live)
 * and AEM Edge Delivery Admin API (admin.hlx.page).
 */

const DA_ORIGIN = 'https://admin.da.live';
const HLX_ORIGIN = 'https://admin.hlx.page';

export class DAClient {
  /**
   * @param {{ org: string, repo: string, ref?: string, token?: string }} options
   */
  constructor({
    org, repo, ref = 'main', token = '',
  }) {
    this.org = org;
    this.repo = repo;
    this.ref = ref;
    this.token = token;
  }

  authHeaders(extra = {}) {
    const headers = { ...extra };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    return headers;
  }

  /**
   * Lists direct children of a folder in DA.
   * @param {string} [folderPath='']
   * @returns {Promise<Array<{ name: string, path: string, ext?: string, lastModified?: number }>>}
   */
  async list(folderPath = '') {
    const clean = folderPath.replace(/^\/+|\/+$/g, '');
    const suffix = clean ? `/${clean}` : '';
    const url = `${DA_ORIGIN}/list/${this.org}/${this.repo}${suffix}`;
    const resp = await fetch(url, { headers: this.authHeaders() });
    if (!resp.ok) {
      throw new Error(`DA list failed (${resp.status}) for /${clean}`);
    }
    const items = await resp.json();
    return Array.isArray(items) ? items : [];
  }

  /**
   * Recursively crawls all HTML pages under a locale prefix (up to maxDepth).
   * @param {string} prefix
   * @param {{ maxDepth?: number, maxPages?: number }} [opts]
   * @returns {Promise<Array<{ path: string, lastModified?: number }>>}
   */
  async listPagesRecursive(prefix, { maxDepth = 4, maxPages = 300 } = {}) {
    const pages = [];
    const queue = [{ path: prefix.replace(/^\/+|\/+$/g, ''), depth: 0 }];

    while (queue.length > 0 && pages.length < maxPages) {
      const current = queue.shift();
      let entries = [];
      try {
        // eslint-disable-next-line no-await-in-loop
        entries = await this.list(current.path);
      } catch {
        continue;
      }

      for (const entry of entries) {
        const name = entry.name || '';
        if (!name || name.startsWith('.') || name.startsWith('_')) continue;

        if (!entry.ext) {
          if (current.depth < maxDepth) {
            queue.push({ path: `${current.path}/${name}`, depth: current.depth + 1 });
          }
        } else if (entry.ext === 'html') {
          const cleanPath = (entry.path || `/${this.org}/${this.repo}/${current.path}/${name}.html`)
            .replace(new RegExp(`^/${this.org}/${this.repo}/`), '')
            .replace(/\.html$/i, '');
          pages.push({
            path: cleanPath,
            lastModified: entry.lastModified,
          });
        }
      }
    }

    return pages;
  }

  /**
   * Gets the raw HTML source of a page from DA.
   * @param {string} pagePath - path without leading slash or .html
   * @returns {Promise<string>}
   */
  async getSource(pagePath) {
    const clean = pagePath.replace(/^\/+/, '').replace(/\.html$/i, '');
    const url = `${DA_ORIGIN}/source/${this.org}/${this.repo}/${clean}.html`;
    const resp = await fetch(url, { headers: this.authHeaders() });
    if (!resp.ok) {
      throw new Error(`Failed to fetch source (${resp.status}) for /${clean}`);
    }
    return resp.text();
  }

  /**
   * Writes HTML content to a page in DA using the required multipart `data` field.
   * @param {string} pagePath
   * @param {string} html
   */
  async putSource(pagePath, html) {
    const clean = pagePath.replace(/^\/+/, '').replace(/\.html$/i, '');
    const url = `${DA_ORIGIN}/source/${this.org}/${this.repo}/${clean}.html`;
    const body = new FormData();
    body.append('data', new Blob([html], { type: 'text/html' }), `${clean.split('/').pop()}.html`);

    const resp = await fetch(url, {
      method: 'PUT',
      headers: this.authHeaders(),
      body,
    });
    if (!resp.ok) {
      throw new Error(`Failed to write source (${resp.status}) for /${clean}`);
    }
    return resp;
  }

  /**
   * Copies a page from sourcePath to destPath in DA.
   * @param {string} sourcePath
   * @param {string} destPath
   */
  async copyPage(sourcePath, destPath) {
    const html = await this.getSource(sourcePath);
    await this.putSource(destPath, html);
  }

  /**
   * Fetches preview & live status for a single page via Helix Admin API.
   * @param {string} pagePath
   * @returns {Promise<{ preview: object | null, live: object | null }>}
   */
  async getStatus(pagePath) {
    const clean = pagePath.replace(/^\/+/, '').replace(/\.html$/i, '');
    const route = clean.endsWith('/index') ? clean.slice(0, -5) : clean;
    const url = `${HLX_ORIGIN}/status/${this.org}/${this.repo}/${this.ref}/${route}`;
    const resp = await fetch(url, { headers: this.authHeaders() });
    if (!resp.ok) {
      return { preview: null, live: null, error: resp.status };
    }
    const json = await resp.json();
    return {
      preview: json.preview || null,
      live: json.live || null,
    };
  }

  /**
   * Triggers AEM preview for a page.
   * @param {string} pagePath
   */
  async preview(pagePath) {
    const clean = pagePath.replace(/^\/+/, '').replace(/\.html$/i, '');
    const route = clean.endsWith('/index') ? clean.slice(0, -5) : clean;
    const url = `${HLX_ORIGIN}/preview/${this.org}/${this.repo}/${this.ref}/${route}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: this.authHeaders(),
    });
    if (!resp.ok) {
      throw new Error(`Preview failed (${resp.status}) for /${route}`);
    }
    return resp.json();
  }

  /**
   * Triggers AEM publish (live) for a page.
   * @param {string} pagePath
   */
  async publish(pagePath) {
    const clean = pagePath.replace(/^\/+/, '').replace(/\.html$/i, '');
    const route = clean.endsWith('/index') ? clean.slice(0, -5) : clean;
    const url = `${HLX_ORIGIN}/live/${this.org}/${this.repo}/${this.ref}/${route}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: this.authHeaders(),
    });
    if (!resp.ok) {
      throw new Error(`Publish failed (${resp.status}) for /${route}`);
    }
    return resp.json();
  }

  /**
   * Builds standard EW editor, preview, and live URLs for a page.
   * @param {string} pagePath
   */
  getUrls(pagePath) {
    const clean = pagePath.replace(/^\/+/, '').replace(/\.html$/i, '');
    const route = clean.endsWith('/index') ? clean.slice(0, -5) : clean;
    return {
      edit: `https://da.live/edit#/${this.org}/${this.repo}/${clean}`,
      preview: `https://${this.ref}--${this.repo}--${this.org}.aem.page/${route}`,
      live: `https://${this.ref}--${this.repo}--${this.org}.aem.live/${route}`,
    };
  }
}
