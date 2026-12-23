import { Scheduler } from './scheduler.js';
export function createSongProvider(deps) {
    return async () => {
        let returnValue;
        const config = deps.configStore.config;
        const slots = Scheduler.activeSlots(config);
        let superseded = false;
        const nextSong = async (slot) => {
            const band = deps.configStore.entryForBandKey(slot.bandKey);
            const index = deps.stateStore.slotPlays(slot.bandKey, slot.themeKey) + 1;
            const song = await deps.buildSong(band ? band.style : '', slot.bandKey, slot.themeKey, index);
            if (song) {
                song.meta.position = Scheduler.configPosition(config, slot.bandKey, slot.themeKey);
            }
            return song;
        };
        const override = deps.stateStore.getNext();
        if (override && 0 < slots.length) {
            const slot = slots.find((candidate) => ((candidate.bandKey === override.bandKey) && (candidate.themeKey === override.themeKey)));
            if (!slot) {
                await deps.stateStore.clearNext();
            }
            else {
                const song = await nextSong(slot);
                if (song) {
                    if (await deps.stateStore.clearNextIf(override)) {
                        returnValue = song;
                    }
                    else {
                        superseded = true;
                    }
                }
                else {
                    const current = deps.stateStore.getNext();
                    superseded = !!current && ((current.bandKey !== override.bandKey) || (current.themeKey !== override.themeKey));
                }
            }
        }
        if (!returnValue && !superseded) {
            const ordered = Scheduler.fromCursor(config, slots, deps.stateStore.getCursor());
            for (let iL1 = 0; iL1 < ordered.length && !returnValue; iL1++) {
                returnValue = await nextSong(ordered[iL1]);
            }
        }
        if (!returnValue) {
            deps.generator.kick();
        }
        return returnValue;
    };
}
//# sourceMappingURL=provider.js.map