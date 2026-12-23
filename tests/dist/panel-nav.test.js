import test from 'ava';
import { nextPanelTabIndex, panelTabIds } from '#frontend/panel-nav.js';
test('panelTabIds defines exactly the five panel tab ids in order', (t) => {
    t.deepEqual(panelTabIds, ['themes', 'bands', 'endpoints', 'generation', 'stream']);
    t.is(panelTabIds.length, 5);
});
test('ArrowRight moves to the next tab and wraps from the last tab', (t) => {
    for (let iL1 = 0; iL1 < panelTabIds.length; iL1++) {
        t.is(nextPanelTabIndex('ArrowRight', iL1), (iL1 + 1) % panelTabIds.length);
    }
    t.is(nextPanelTabIndex('ArrowRight', panelTabIds.length - 1), 0);
});
test('ArrowLeft moves to the previous tab and wraps from the first tab', (t) => {
    for (let iL1 = 0; iL1 < panelTabIds.length; iL1++) {
        t.is(nextPanelTabIndex('ArrowLeft', iL1), (iL1 - 1 + panelTabIds.length) % panelTabIds.length);
    }
    t.is(nextPanelTabIndex('ArrowLeft', 0), panelTabIds.length - 1);
});
test('Home always maps to the first tab', (t) => {
    for (let iL1 = 0; iL1 < panelTabIds.length; iL1++) {
        t.is(nextPanelTabIndex('Home', iL1), 0);
    }
});
test('End always maps to the last tab', (t) => {
    for (let iL1 = 0; iL1 < panelTabIds.length; iL1++) {
        t.is(nextPanelTabIndex('End', iL1), panelTabIds.length - 1);
    }
});
test('unmapped keys return undefined and change nothing', (t) => {
    for (const key of ['ArrowUp', 'ArrowDown', 'Tab', 'Enter', 'a', '']) {
        for (let iL1 = 0; iL1 < panelTabIds.length; iL1++) {
            t.is(nextPanelTabIndex(key, iL1), undefined);
        }
    }
});
test('every key mapping is exercised across all tab positions', (t) => {
    for (let iL1 = 0; iL1 < panelTabIds.length; iL1++) {
        const arrowRight = nextPanelTabIndex('ArrowRight', iL1);
        const arrowLeft = nextPanelTabIndex('ArrowLeft', iL1);
        const home = nextPanelTabIndex('Home', iL1);
        const end = nextPanelTabIndex('End', iL1);
        t.true(undefined !== arrowRight && arrowRight >= 0 && arrowRight < panelTabIds.length);
        t.true(undefined !== arrowLeft && arrowLeft >= 0 && arrowLeft < panelTabIds.length);
        t.true(undefined !== home && home >= 0 && home < panelTabIds.length);
        t.true(undefined !== end && end >= 0 && end < panelTabIds.length);
    }
});
//# sourceMappingURL=panel-nav.test.js.map