/* global Zotero, Services */
var SI = null;
var pluginScope = null;
var sectionID = null;
var observerID = null;
var root = '';
var timers = new Set();
const AUTO_PREF = 'extensions.si-navigator.autoFetch';

function install() {}
function uninstall() {}

async function startup({ id, rootURI }) {
  root = rootURI;
  pluginScope = { Zotero, URL };
  pluginScope.globalThis = pluginScope;
  Services.scriptloader.loadSubScript(root + 'src/core.js', pluginScope);
  Services.scriptloader.loadSubScript(root + 'src/service.js', pluginScope);
  Services.scriptloader.loadSubScript(root + 'src/panel.js', pluginScope);
  SI = new pluginScope.SIService(Zotero, pluginScope.SICore,
    html => new DOMParser().parseFromString(html, 'text/html'));
  for (const window of Zotero.getMainWindows()) onMainWindowLoad({ window });
  sectionID = Zotero.ItemPaneManager.registerSection({
    paneID: 'si-navigator', pluginID: id,
    header: { l10nID: 'si-navigator-section', icon: root + 'icons/supplement.svg' },
    sidenav: { l10nID: 'si-navigator-section', icon: root + 'icons/supplement.svg' },
    onItemChange: ({ item, setEnabled }) => {
      setEnabled(Boolean(parent(item)));
      return true;
    },
    onRender: props => {
      const item = parent(props.item);
      if (!item || !SI) return;
      pluginScope.SIPanel.render({ ...props, item, service: SI, root,
        auto: () => Zotero.Prefs.get(AUTO_PREF, true) !== false,
        setAuto: value => Zotero.Prefs.set(AUTO_PREF, value, true),
      });
    },
    onDestroy: ({ body }) => pluginScope?.SIPanel.destroy(body),
  });
  observerID = Zotero.Notifier.registerObserver({
    notify(event, type, ids) {
      if (event !== 'add' || Zotero.Prefs.get(AUTO_PREF, true) === false) return;
      const service = SI;
      // Importers may save DOI/URL in a later transaction.
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (!service?.active || Zotero.Prefs.get(AUTO_PREF, true) === false) return;
        for (const itemID of ids) {
          const item = Zotero.Items.get(itemID);
          if (item?.isRegularItem() && !item.isFeedItem && service.canWrite(item)) void service.run(item);
        }
      }, 1800);
      timers.add(timer);
    },
  }, ['item'], 'si-navigator');
}

function parent(item) {
  if (!item) return null;
  if (item.isRegularItem()) return item;
  return item.parentID ? Zotero.Items.get(item.parentID) : null;
}

function onMainWindowLoad({ window }) {
  window.MozXULElement.insertFTLIfNeeded('si-navigator.ftl');
}
function onMainWindowUnload({ window }) {
  pluginScope?.SIPanel.destroyWindow(window);
}
function shutdown() {
  SI?.stop();
  for (const timer of timers) clearTimeout(timer);
  timers.clear();
  if (observerID !== null) Zotero.Notifier.unregisterObserver(observerID);
  if (sectionID) Zotero.ItemPaneManager.unregisterSection(sectionID);
  pluginScope?.SIPanel.destroyAll();
  for (const window of Zotero.getMainWindows()) {
    window.document.querySelector('[href="si-navigator.ftl"]')?.remove();
  }
  observerID = sectionID = SI = pluginScope = null;
}
