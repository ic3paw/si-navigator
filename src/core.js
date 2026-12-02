/* Pure discovery/indexing logic, shared by Zotero and the Node tests. */
(function (scope) {
  "use strict";
  const SI = /supporting[\s_-]*(?:information|info|material|data)|supplement(?:ary|al)?[\s_-]*(?:information|material|data|file|appendix)?|electronic[\s_-]*annex|\besi\b/i;
  const FILE = /\.(?:pdf|zip|docx?|xlsx?|csv|txt|cif)(?:$|[?#])/i;

  function webURL(value, base) {
    try {
      const u = new URL(value, base);
      if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return null;
      u.hash = '';
      return u.href;
    } catch { return null; }
  }

  function candidate(link, base) {
    const url = webURL(link.href, base);
    if (!url) return null;
    const label = (link.text || '').replace(/\s+/g, ' ').trim();
    // URL patterns used by ACS, RSC, Wiley, Springer/Nature and Elsevier.
    const publisherFile = /\/suppl_file\/|\/suppinfo\/|\/suppl\/|\/esm\/|\/supplementary\/|\/mmc\d+\.|_moesm\d+_|_s\d+\.(?:pdf|zip)|_suppl_?/i.test(url);
    const explicit = SI.test(label) || SI.test(url) || link.metadata;
    if (!explicit && !publisherFile) return null;
    // A section heading alone is not a downloadable file.
    const downloadable = FILE.test(url) || publisherFile || /download|attachment/i.test(url);
    return {
      url, title: label || 'Supporting information',
      kind: downloadable ? 'file' : 'page',
      evidence: link.metadata ? 'publisher metadata' : publisherFile ? 'supplement URL' : 'link label',
    };
  }

  function discover(doc, base) {
    const links = Array.from(doc.querySelectorAll('a[href]'), a => ({
      href: a.getAttribute('href'), text: a.textContent || a.getAttribute('title'),
    }));
    for (const m of doc.querySelectorAll('meta[name][content]')) {
      if (/^citation_(?:supplementary|supplement|supporting_information)(?:_material)?(?:_url)?$/i.test(m.getAttribute('name'))) {
        links.push({ href: m.getAttribute('content'), text: 'Supporting information', metadata: true });
      }
    }
    const found = new Map();
    for (const link of links) {
      if (!link.href || link.href.startsWith('#')) continue;
      const result = candidate(link, base);
      if (result && result.url !== webURL(base) && !found.has(result.url)) found.set(result.url, result);
    }
    return [...found.values()];
  }

  function pagesFromText(result) {
    if (!result || typeof result.text !== 'string') throw new Error('PDF text extraction returned no text.');
    const pages = result.text.split('\f');
    // Never invent page destinations if a future worker changes its output format.
    if (result.extractedPages > 1 && pages.length !== result.extractedPages) {
      throw new Error('This PDF extractor did not preserve page boundaries. Open the SI and use Zotero search.');
    }
    return pages.map((text, pageIndex) => {
      const normalized = text.normalize('NFKC');
      const label = normalized.match(/(?:^|\n)\s*(S\s*\d+)\s*(?=\n|$)/i)?.[1].replace(/\s/g, '');
      return { pageIndex, label: label || `PDF ${pageIndex + 1}`, text: normalized };
    });
  }

  function searchPages(pages, query) {
    const q = query.trim().normalize('NFKC');
    const compound = q.match(/^(?:(?:compound|intermediate|product)\s+)?(\d+[a-z]?)$/i);
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return pages.flatMap(page => {
      const text = page.text;
      // Exact token boundaries avoid matching compound 14 to compound 140 or 14.2 ppm.
      const pattern = compound && new RegExp(`(?:\\b(?:compound|intermediate|product)\\s+${compound[1]}\\b|\\(${compound[1]}\\))`, 'i');
      if (q && !(pattern ? pattern.test(text) : terms.every(t => text.toLowerCase().includes(t)))) return [];
      const kinds = [];
      if (/experimental|procedure|synthesis|preparation/i.test(text)) kinds.push('Procedure');
      if (/\b1\s*H\s*[-–]?\s*NMR|proton NMR/i.test(text)) kinds.push('¹H NMR');
      if (/\b13\s*C\s*[-–]?\s*NMR|carbon NMR/i.test(text)) kinds.push('¹³C NMR');
      if (/\bHRMS\b|high.resolution mass/i.test(text)) kinds.push('HRMS');
      const matchAt = pattern ? text.search(pattern) : q ? text.toLowerCase().indexOf(terms[0]) : 0;
      const snippet = text.slice(Math.max(0, matchAt - 55), Math.max(0, matchAt - 55) + 210).replace(/\s+/g, ' ').trim();
      return [{ ...page, kinds, snippet }];
    });
  }

  scope.SICore = { webURL, candidate, discover, pagesFromText, searchPages, isSI: value => SI.test(value) };
  if (typeof module !== 'undefined') module.exports = scope.SICore;
})(globalThis);
