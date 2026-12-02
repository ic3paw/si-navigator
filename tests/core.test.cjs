const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core.js');

test('discovers real publisher supplement paths and resolves relative URLs', () => {
  for (const href of ['/doi/suppl/10.1/test/suppl_file/paper_si_001.pdf', '/en/content/getauthorversionpdf/test?download=1', '/article/esm/art_MOESM1_ESM.pdf', '/science/article/pii/mmc1.pdf']) {
    const result = core.candidate({ href, text: 'Supporting information' }, 'https://publisher.test/paper');
    assert.equal(result.kind, 'file');
    assert.ok(result.url.startsWith('https://publisher.test/'));
  }
});

test('rejects ordinary article PDFs, executable URLs, credentials and mail links', () => {
  assert.equal(core.candidate({ href: '/article.pdf', text: 'Download article' }, 'https://p.test'), null);
  for (const href of ['javascript:alert(1)', 'file:///tmp/si.pdf', 'mailto:si@test.com', 'https://u:p@p.test/si.pdf']) {
    assert.equal(core.candidate({ href, text: 'Supporting information' }, 'https://p.test'), null);
  }
});

test('distinguishes a supplement landing page from a downloadable attachment', () => {
  assert.equal(core.candidate({ href: '/article/supporting-information', text: 'Supporting information' }, 'https://p.test').kind, 'page');
});

test('extracts metadata, deduplicates links and ignores same-document anchors', () => {
  const node = (attrs, textContent = '') => ({ getAttribute: k => attrs[k], textContent });
  const doc = { querySelectorAll: selector => selector === 'a[href]' ? [
    node({ href: '/extra.pdf' }, 'Supporting information'),
    node({ href: '/extra.pdf#page=2' }, 'Supplementary PDF'),
    node({ href: '#supporting-information' }, 'Supporting information'),
  ] : [node({ name: 'citation_supplementary_material_url', content: '/metadata.pdf' })] };
  assert.deepEqual(core.discover(doc, 'https://p.test/article').map(x => x.url), ['https://p.test/extra.pdf', 'https://p.test/metadata.pdf']);
});

test('preserves blank middle pages and separates printed labels from physical page indexes', () => {
  const pages = core.pagesFromText({ text: 'Cover\f\fCompound 14\nS24', extractedPages: 3 });
  assert.equal(pages[2].pageIndex, 2);
  assert.equal(pages[2].label, 'S24');
  assert.equal(pages[1].text, '');
  assert.throws(() => core.pagesFromText({ text: 'Combined text', extractedPages: 4 }), /boundaries/);
});

test('matches exact compound labels and does not match other compounds or chemical shifts', () => {
  const pages = core.pagesFromText({ text: 'Procedure for compound 14. ¹H NMR\fCompound 140. 13C NMR\fδ 14.2 ppm\fProduct (14) HRMS', extractedPages: 4 });
  const matches = core.searchPages(pages, 'Compound 14');
  assert.deepEqual(matches.map(x => x.pageIndex), [0, 3]);
  assert.deepEqual(matches[0].kinds, ['Procedure', '¹H NMR']);
  assert.equal(core.searchPages(pages, 'HRMS')[0].pageIndex, 3);
  assert.equal(core.searchPages(pages, '').length, 4);
});

test('does not carry compound assignments from one page onto an unrelated spectrum', () => {
  const pages = core.pagesFromText({ text: 'Compound 14 procedure\f13C NMR spectrum', extractedPages: 2 });
  assert.equal(core.searchPages(pages, '14').length, 1);
});
