// Injected into a test-only XPI in an isolated Zotero profile. Never shipped.
var originalStartup = startup;
startup = async function (data, reason) {
  await originalStartup(data, reason);
  setTimeout(() => void runSmoke(), 1000);
};
async function runSmoke() {
  const result = {};
  try {
    await Zotero.initializationPromise;
    await Zotero.uiReadyPromise;
    result.sectionRegistered = !!sectionID;
    if (!sectionID) throw new Error('Section registration failed');
    const item = new Zotero.Item('journalArticle');
    item.setField('title', 'SI Navigator smoke test');
    await item.saveTx();
    const attachment = await Zotero.Attachments.importFromFile({ file: SMOKE_FIXTURE, parentItemID: item.id });
    attachment.addTag('SI Navigator');
    await attachment.saveTx();
    const pages = await SI.index(attachment);
    result.pages = pages.map(p => ({ pageIndex: p.pageIndex, label: p.label }));
    const matches = pluginScope.SICore.searchPages(pages, '14');
    if (pages.length !== 3 || matches.length !== 2 || matches[0].pageIndex !== 1) throw new Error('Wrong physical page mapping');
    const win = Zotero.getMainWindow();
    const body = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    win.document.documentElement.append(body);
    pluginScope.SIPanel.render({ body, doc: win.document, item, service: SI, root, auto: () => false, setAuto: () => {} });
    body.querySelector('input[type=search]').value = '14';
    body.querySelector('form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    for (let i = 0; i < 100 && !body.querySelector('.si-result'); i++) await new Promise(resolve => setTimeout(resolve, 100));
    result.panelResults = body.querySelectorAll('.si-result').length;
    if (result.panelResults !== 2) throw new Error('Panel search failed');
    await IOUtils.writeUTF8(SMOKE_RESULT, JSON.stringify({ ...result, stage: 'opening-reader' }, null, 2));
    const reader = await Zotero.Reader.open(attachment.id, { pageIndex: 1 }, { openInWindow: true });
    result.readerOpened = !!reader;
    if (!reader) throw new Error('Reader did not open');
    // Exercise the notifier, HTML discovery, HTTP download and indexing together.
    Zotero.Prefs.set(AUTO_PREF, true, true);
    const imported = new Zotero.Item('journalArticle');
    imported.setField('title', 'Automatic SI download test');
    imported.setField('url', SMOKE_URL);
    await imported.saveTx();
    for (let i = 0; i < 200; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      if (SI.supplements(imported).length && !SI.state(imported.id).busy) break;
    }
    result.autoDownloaded = SI.supplements(imported).length;
    if (result.autoDownloaded !== 1) throw new Error('Automatic download failed: ' + JSON.stringify(SI.state(imported.id)));
    await SI.run(imported);
    result.duplicateCount = SI.supplements(imported).length;
    if (result.duplicateCount !== 1) throw new Error('Repeated discovery created duplicates');
    pluginScope.SIPanel.destroy(body);
    body.remove();
    shutdown();
    result.cleanup = SI === null && timers.size === 0;
    result.passed = true;
  } catch (error) {
    result.passed = false;
    result.error = String(error);
    result.stack = error.stack;
  }
  await IOUtils.writeUTF8(SMOKE_RESULT, JSON.stringify(result, null, 2));
  Services.startup.quit(Components.interfaces.nsIAppStartup.eForceQuit);
}
