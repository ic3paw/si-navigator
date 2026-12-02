(function (scope) {
  'use strict';
  const views = new Map();
  const NS = 'http://www.w3.org/1999/xhtml';
  function destroy(body) {
    const view = views.get(body);
    if (view) { view.alive = false; view.service.listeners.delete(view.listener); }
    views.delete(body);
  }
  function render({ body, doc, item, service, root, auto, setAuto }) {
    const old = views.get(body);
    const previousQuery = old?.itemID === item.id ? old.query.value : '';
    destroy(body);
    body.replaceChildren();
    const view = { alive: true, service, itemID: item.id, generation: 0 };
    views.set(body, view);
    function el(tag, text, parent, attrs = {}) {
      const node = doc.createElementNS(NS, tag);
      if (text) node.textContent = text;
      for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
      parent?.append(node);
      return node;
    }
    el('link', '', body, { rel: 'stylesheet', href: root + 'src/panel.css' });
    const panel = el('div', '', body, { class: 'si-panel' });
    el('p', 'SUPPORTING INFORMATION', panel, { class: 'si-eyebrow' });
    el('p', item.getField('title') || 'Untitled paper', panel, { class: 'si-paper' });
    const controls = el('div', '', panel, { class: 'si-controls' });
    const fetch = el('button', 'Find & download SI', controls, { type: 'button', class: 'si-primary' });
    fetch.addEventListener('click', () => void service.run(item));
    const autoLabel = el('label', '', panel, { class: 'si-auto' });
    const checkbox = el('input', '', autoLabel, { type: 'checkbox' });
    checkbox.checked = auto();
    autoLabel.append(doc.createTextNode('Automatically fetch SI for newly added papers'));
    checkbox.addEventListener('change', () => setAuto(checkbox.checked));
    const status = el('p', '', panel, { role: 'status', 'aria-live': 'polite', class: 'si-status' });
    const warnings = el('div', '', panel, { class: 'si-warnings' });
    const files = el('div', '', panel, { class: 'si-files' });
    const form = el('form', '', panel, { class: 'si-search' });
    const label = el('label', 'Find in supporting information', form);
    const query = el('input', '', label, {
      type: 'search', placeholder: 'Compound 14, NMR, procedure…', 'aria-label': 'Search supporting information',
    });
    query.value = previousQuery;
    view.query = query;
    el('button', 'Search SI', form, { type: 'submit' });
    el('p', 'Text matches are candidate pages, not verified assignments of spectra or procedures.', panel, { class: 'si-hint' });
    const results = el('div', '', panel, { class: 'si-results', 'aria-live': 'polite' });
    async function search() {
      const generation = ++view.generation;
      results.replaceChildren();
      el('p', 'Reading SI pages…', results);
      const output = [];
      const errors = [];
      for (const attachment of service.supplements(item).filter(a => a.isPDFAttachment())) {
        try {
          const pages = await service.index(attachment);
          output.push(...scope.SICore.searchPages(pages, query.value).map(page => ({ ...page, attachment })));
        } catch (error) { errors.push(error.message); }
      }
      if (!view.alive || generation !== view.generation) return;
      results.replaceChildren();
      for (const error of errors) el('p', error, results, { class: 'si-warning' });
      el('p', output.length ? `${output.length} matching page${output.length === 1 ? '' : 's'}` :
        'No matching text. Try another term or open the SI. Scanned spectra may have no searchable text.', results, { class: 'si-hint' });
      for (const match of output.slice(0, 100)) {
        const row = el('button', '', results, { type: 'button', class: 'si-result' });
        el('strong', `${match.kinds.join(' · ') || 'Text match'} — ${match.label}`, row);
        el('span', `${match.attachment.getField('title')} · PDF page ${match.pageIndex + 1}`, row, { class: 'si-hint' });
        el('span', match.snippet || 'No extractable text on this page.', row);
        row.addEventListener('click', () => {
          void service.z.Reader.open(match.attachment.id, { pageIndex: match.pageIndex }, { openInWindow: true })
            .catch(error => { status.textContent = error.message; });
        });
      }
      if (output.length > 100) el('p', 'Showing the first 100 pages. Refine your search for more specific results.', results);
    }
    form.addEventListener('submit', event => { event.preventDefault(); void search(); });
    function refreshFiles() {
      files.replaceChildren();
      for (const attachment of service.supplements(item)) {
        const button = el('button', attachment.getField('title'), files, { type: 'button', class: 'si-file' });
        button.addEventListener('click', () => {
          const action = attachment.isPDFAttachment() ? service.z.Reader.open(attachment.id, undefined, { openInWindow: true }) :
            service.z.getActiveZoteroPane().viewAttachment(attachment.id);
          Promise.resolve(action).catch(error => { status.textContent = error.message; });
        });
      }
      const unmarked = service.attachments(item).filter(a => a.isPDFAttachment() && !service.supplements(item).includes(a));
      if (unmarked.length && service.canWrite(item)) {
        const details = el('details', '', files);
        el('summary', 'Use a PDF already attached to this paper', details);
        for (const attachment of unmarked) {
          const mark = el('button', `Mark as SI: ${attachment.getField('title')}`, details, { type: 'button', class: 'si-file' });
          mark.addEventListener('click', async () => {
            mark.disabled = true;
            try {
              attachment.addTag('SI Navigator');
              await attachment.saveTx();
              if (view.alive) refreshFiles();
            } catch (error) { status.textContent = error.message; mark.disabled = false; }
          });
        }
      }
      for (const link of service.state(item.id).links) {
        const a = el('a', `Publisher: ${link.title}`, files, { href: link.url, class: 'si-source' });
        a.addEventListener('click', event => { event.preventDefault(); service.z.launchURL(link.url); });
      }
    }
    view.listener = id => {
      if (id !== item.id || !view.alive) return;
      const state = service.state(id);
      status.textContent = state.message;
      fetch.disabled = state.busy || !service.canWrite(item);
      warnings.replaceChildren();
      for (const warning of state.warnings) el('p', warning, warnings);
      if (!state.busy) refreshFiles();
    };
    service.listeners.add(view.listener);
    refreshFiles();
    view.listener(item.id);
  }
  scope.SIPanel = {
    render, destroy,
    destroyWindow: win => { for (const body of views.keys()) if (body.ownerDocument.defaultView === win) destroy(body); },
    destroyAll: () => { for (const body of views.keys()) destroy(body); },
  };
})(globalThis);
