import { Keys } from './keys.js';
export class Scheduler {
    static activeSlots(config) {
        return config.themes.filter((theme) => theme.enabled).map((theme) => ({
            bandKey: theme.band,
            themeKey: Keys.themeKey(theme.prompt),
            prompt: theme.prompt?.trim() ? theme.prompt : undefined,
            audioDuration: theme.audioDuration
        }));
    }
    static configPosition(config, bandKey, themeKey) {
        return config.themes.findIndex((theme) => (theme.band === bandKey) && (Keys.themeKey(theme.prompt) === themeKey));
    }
    static startAfterCursor(config, slots, cursor) {
        let returnValue = 0;
        if (cursor && 0 < slots.length) {
            const current = slots.findIndex((slot) => (slot.bandKey === cursor.bandKey) && (slot.themeKey === cursor.themeKey));
            if (-1 !== current) {
                returnValue = current + 1;
            }
            else {
                let anchor = Scheduler.configPosition(config, cursor.bandKey, cursor.themeKey);
                if (-1 === anchor) {
                    anchor = cursor.position;
                }
                const rows = config.themes.length;
                anchor = ((anchor % rows) + rows) % rows;
                returnValue = Math.max(0, slots.findIndex((slot) => Scheduler.configPosition(config, slot.bandKey, slot.themeKey) > anchor));
            }
        }
        return returnValue;
    }
    static fromCursor(config, slots, cursor) {
        const start = Scheduler.startAfterCursor(config, slots, cursor);
        return [...slots.slice(start), ...slots.slice(0, start)];
    }
}
//# sourceMappingURL=scheduler.js.map