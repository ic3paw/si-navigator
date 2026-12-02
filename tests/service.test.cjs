const { test } = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../src/core.js');
const Service = require('../src/service.js');

function fixture({ writable = true, failFirst = false, failPDF = false } = {}) {
  const attachments = new Map();
  const calls = { imports: 0, requests: 0, indexes: 0 };
  const item = { id: 1, libraryID: 1, getAttachments: () => [...attachments.keys()],
    getField: name => ({ DOI: '10.1234/example', url: 'https://p.test/article' })[name] || '' };
  const z = {
    Items: { get: id => attachments.get(id) },
    Libraries: { get: () => ({ editable: writable, filesEditable: writable }) },
    HTTP: { request: async () => {
      calls.requests++;
      if (failFirst && calls.requests === 1) throw Error('403');
      return { responseText: '', responseURL: 'https://p.test/article', getResponseHeader: () => 'text/html' };
    } },
    Attachments: { importFromURL: async options => {
      calls.imports++;
      if (failPDF) throw Error('Not a PDF');
      const a = { id: attachments.size + 2, getField: k => k === 'url' ? options.url : options.title,
        hasTag: () => true, addTag() {}, saveTx: async () => {}, isPDFAttachment: () => true,
        getFilePathAsync: async () => '/fake/si.pdf', attachmentHash: 'hash' };
      attachments.set(a.id, a);
      return a;
    } },
    PDFWorker: { getFullText: async () => { calls.indexes++; return { text: 'Compound 14\nS24', extractedPages: 1 }; } },
    logError() {},
  };
  const core = { ...Core, discover: () => [{ url: 'https://p.test/si.pdf', title: 'SI', kind: 'file' }] };
  return { service: new Service(z, core, () => ({})), item, calls, attachments };
}

test('concurrent requests share a job and repeated discovery does not duplicate attachments', async () => {
  const { service, item, calls } = fixture();
  const first = service.run(item);
  assert.equal(service.run(item), first);
  await first;
  await service.run(item);
  assert.equal(calls.imports, 1);
  assert.equal(calls.indexes, 1);
  assert.equal(service.state(1).busy, false);
});

test('falls back to the DOI after a publisher URL fails and preserves partial errors', async () => {
  const { service, item, calls } = fixture({ failFirst: true });
  await service.run(item);
  assert.equal(calls.imports, 1);
  assert.match(service.state(1).warnings[0], /could not be read/);
});

test('read-only libraries do not cause network or attachment writes', async () => {
  const { service, item, calls } = fixture({ writable: false });
  await service.run(item);
  assert.equal(calls.requests, 0);
  assert.equal(calls.imports, 0);
  assert.match(service.state(1).message, /does not allow/);
});

test('download errors preserve a publisher link and clear the busy state', async () => {
  const { service, item, attachments } = fixture({ failPDF: true });
  await service.run(item);
  assert.equal(attachments.size, 0);
  assert.equal(service.state(1).busy, false);
  assert.equal(service.state(1).links.length, 1);
  assert.match(service.state(1).warnings[0], /Could not download/);
});

test('shutdown stops queued work', async () => {
  const { service, item, calls } = fixture();
  const pending = service.run(item);
  service.stop();
  await pending;
  assert.equal(calls.requests, 0);
});

test('changed attachments invalidate the page cache', async () => {
  const { service, item, attachments, calls } = fixture();
  await service.run(item);
  const attachment = [...attachments.values()][0];
  attachment.attachmentHash = 'changed';
  await service.index(attachment);
  assert.equal(calls.indexes, 2);
});
