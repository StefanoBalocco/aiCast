import { Keys } from './keys.js';
export class Scheduler {
    static activeSlots(config) {
        const returnValue = [];
        const cL1 = config.themes.length;
        for (let iL1 = 0; iL1 < cL1; iL1++) {
            const theme = config.themes[iL1];
            if (theme.enabled) {
                returnValue.push({
                    bandKey: theme.band,
                    themeKey: Keys.themeKey(theme.prompt),
                    prompt: (undefined === theme.prompt || !theme.prompt.trim()) ? undefined : theme.prompt,
                    audioDuration: theme.audioDuration
                });
            }
        }
        return returnValue;
    }
    static startAfterCursor(slots, cursor) {
        let returnValue = 0;
        if (undefined === cursor || 0 === slots.length) {
            returnValue = 0;
        }
        else {
            let found = false;
            const cL1 = slots.length;
            for (let iL1 = 0; iL1 < cL1; iL1++) {
                const slot = slots[iL1];
                if (slot.bandKey === cursor.bandKey && slot.themeKey === cursor.themeKey) {
                    returnValue = iL1 + 1;
                    found = true;
                }
            }
            if (!found) {
                returnValue = cursor.position + 1;
            }
        }
        return returnValue;
    }
}
//# sourceMappingURL=scheduler.js.map