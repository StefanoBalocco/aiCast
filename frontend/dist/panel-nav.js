export const panelTabIds = ['themes', 'bands', 'endpoints', 'generation', 'stream'];
const panelTabIdFallback = panelTabIds[0];
export function activePanelTabId(store) {
    let returnValue = panelTabIdFallback;
    const stored = store.get('activeTab');
    const valid = ('string' === typeof stored)
        ? panelTabIds.find((candidate) => candidate === stored)
        : undefined;
    if (valid) {
        returnValue = valid;
    }
    else {
        store.set('activeTab', panelTabIdFallback, false);
    }
    return returnValue;
}
export function nextPanelTabIndex(key, currentIndex) {
    let returnValue;
    if ('ArrowRight' === key) {
        returnValue = (currentIndex + 1) % panelTabIds.length;
    }
    else if ('ArrowLeft' === key) {
        returnValue = (currentIndex - 1 + panelTabIds.length) % panelTabIds.length;
    }
    else if ('Home' === key) {
        returnValue = 0;
    }
    else if ('End' === key) {
        returnValue = panelTabIds.length - 1;
    }
    return returnValue;
}
//# sourceMappingURL=panel-nav.js.map