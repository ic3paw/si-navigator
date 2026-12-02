(function (scope) {
  'use strict';
  class SIService {
    constructor(zotero, core, parseDocument) {
      this.z = zotero;
      this.core = core;
      this.parseDocument = parseDocument;
      this.states = new Map();
      this.jobs = new Map();
      this.cache = new Map();
      this.listeners = new Set();
      this.active = true;
      this.queue = Promise.resolve();
    }
    state(id) {
      if (!this.states.has(id)) this.states.set(id, { message: 'Find supporting information for this paper.', busy: false, links: [], warnings: [] });
      return this.states.get(id);
    }
    update(id, patch) {
      Object.assign(this.state(id), patch);
      if (this.active) for (const listener of this.listeners) listener(id);
    }
    attachments(item) {
      return item.getAttachments().map(id => this.z.Items.get(id)).filter(a => a && !a.deleted);
    }
    supplements(item) {
      return this.attachments(item).filter(a => a.hasTag('SI Navigator') || this.core.isSI(`${a.getField('title')} ${a.getField('url')}`));
    }
    canWrite(item) {
      const library = this.z.Libraries.get(item.libraryID);
      return !item.deleted && library?.editable && library?.filesEditable;
    }
    async index(attachment, force = false) {
      const path = await attachment.getFilePathAsync();
      if (!path) throw new Error('File is not available locally; download it with Zotero first.');
      const hash = await attachment.attachmentHash;
      const cached = this.cache.get(attachment.id);
      if (!force && cached?.hash === hash) return cached.pages;
      const text = await this.z.PDFWorker.getFullText(attachment.id);
      const pages = this.core.pagesFromText(text);
      if (this.active) this.cache.set(attachment.id, { hash, pages });
      return pages;
    }
    run(item) {
      if (this.jobs.has(item.id)) return this.jobs.get(item.id);
      const job = this.queue.then(() => this.active && this.fetch(item)).catch(error => {
        this.z.logError(error);
        this.update(item.id, { message: error.message, busy: false });
      }).finally(() => this.jobs.delete(item.id));
      this.jobs.set(item.id, job);
      this.queue = job;
      return job;
    }
    async fetch(item) {
      if (!this.canWrite(item)) throw new Error('This library does not allow adding files. Existing local SI can still be searched.');
      this.update(item.id, { busy: true, message: 'Looking for supporting information…', warnings: [] });
      const warnings = [];
      const doi = item.getField('DOI').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
      const urls = [this.core.webURL(item.getField('url'))];
      if (/^10\.\d{4,9}\/.+/i.test(doi)) urls.push(`https://doi.org/${doi}`);
      const candidates = new Map();
      const visited = new Set();
      // Inspect a landing page and at most two explicitly labelled supplement pages.
      const visit = async (url, follow) => {
        if (!url || visited.has(url) || !this.active) return;
        visited.add(url);
        const response = await this.z.HTTP.request('GET', url, { responseType: 'text', timeout: 20000 });
        if (!this.active) return;
        const base = response.responseURL || response.channel?.URI?.spec || url;
        if (!/html|xml/i.test(response.getResponseHeader('Content-Type') || '')) return;
        const doc = this.parseDocument(response.responseText);
        const found = this.core.discover(doc, base);
        for (const link of found) candidates.set(link.url, { ...link, referrer: base });
        if (follow) {
          for (const link of found.filter(l => l.kind === 'page').slice(0, 2)) {
            try { await visit(link.url, false); }
            catch { warnings.push('A supplement page could not be read.'); }
          }
        }
      };
      for (const url of new Set(urls.filter(Boolean))) {
        try { await visit(url, true); }
        catch { warnings.push('A publisher page could not be read (access restriction or network error).'); }
        if ([...candidates.values()].some(c => c.kind === 'file')) break;
      }
      if (!this.active) return;
      const links = [...candidates.values()];
      const existing = new Set(this.attachments(item).map(a => this.core.webURL(a.getField('url'))));
      let downloaded = 0;
      for (const link of links.filter(l => l.kind === 'file').slice(0, 12)) {
        if (!this.active || !this.canWrite(item)) break;
        if (existing.has(link.url)) continue;
        try {
          // Only PDFs are automatically imported in this first version. Other files remain links.
          let pdf = /\.pdf(?:$|\?)/i.test(link.url);
          if (!pdf) {
            const head = await this.z.HTTP.request('HEAD', link.url, { timeout: 15000 });
            pdf = /application\/pdf/i.test(head.getResponseHeader('Content-Type') || '');
          }
          if (!pdf || !this.active) continue;
          this.update(item.id, { message: 'Downloading supporting information…' });
          const attachment = await this.z.Attachments.importFromURL({
            url: link.url, parentItemID: item.id, title: `Supporting information — ${link.title}`,
            contentType: 'application/pdf', referrer: link.referrer,
          });
          attachment.addTag('SI Navigator');
          await attachment.saveTx();
          existing.add(link.url);
          downloaded++;
        } catch { warnings.push(`Could not download ${link.title}. Open its publisher link to check access.`); }
      }
      for (const attachment of this.supplements(item).filter(a => a.isPDFAttachment())) {
        if (!this.active) return;
        this.update(item.id, { message: 'Indexing SI pages…' });
        try { await this.index(attachment); }
        catch (error) { warnings.push(`${attachment.getField('title')}: ${error.message}`); }
      }
      const count = this.supplements(item).length;
      this.update(item.id, {
        busy: false, links, warnings,
        message: count ? `${count} SI attachment${count === 1 ? '' : 's'} available; ${downloaded} downloaded.` :
          links.length ? 'Supplement links found. Open them below if no PDF was downloaded.' :
            'No SI found. Add a DOI or publisher URL, or attach an SI PDF and mark it below.',
      });
    }
    stop() { this.active = false; this.listeners.clear(); this.cache.clear(); }
  }
  scope.SIService = SIService;
  if (typeof module !== 'undefined') module.exports = SIService;
})(globalThis);
