import { createHash } from 'node:crypto';
import { ConfigStore } from '#backend/config.js';
import { Shared } from '#backend/shared.js';
export const textServiceId = '0123456789abcdef0123456789abcdef';
export function textConfig(overrides = {}) {
    const service = { id: textServiceId, enabled: true, name: 'Local server', type: 'openai', url: 'http://localhost:8080/api/v1', apiKey: '', model: 'gpt-4', ...overrides };
    return { active: service.id, services: [service] };
}
export function testBandId(...words) {
    return createHash('md5').update(words.join('/')).digest('hex');
}
export function memoryStore(text) {
    const store = new ConfigStore('', async () => { });
    store.config.text = text;
    return store;
}
export function clearShared() {
    Shared.applyConfig(memoryStore({ active: '', services: [] }));
}
export function stubPopover(view) {
    const returnValue = { shown: null, source: null };
    view.HTMLElement.prototype.showPopover = function (options) {
        if (this !== returnValue.shown) {
            returnValue.shown = this;
            returnValue.source = options?.source ?? null;
        }
    };
    view.HTMLElement.prototype.hidePopover = function () {
        if (this === returnValue.shown) {
            returnValue.shown = null;
        }
    };
    view.document.addEventListener('click', (e) => {
        const control = e.target.closest('[popovertargetaction="hide"]');
        if (control) {
            view.document.getElementById(control.getAttribute('popovertarget'))?.hidePopover();
        }
    });
    return returnValue;
}
export function recordTimers() {
    const original = globalThis.setTimeout;
    const timers = [];
    globalThis.setTimeout = ((handler, milliseconds) => {
        const timer = original(handler, milliseconds);
        timers.push(timer);
        return timer;
    });
    return () => {
        globalThis.setTimeout = original;
        timers.forEach((timer) => clearTimeout(timer));
    };
}
export async function settle(milliseconds = 20) {
    await new Promise((resolve) => {
        setTimeout(resolve, milliseconds);
    });
}
//# sourceMappingURL=fixtures.js.map