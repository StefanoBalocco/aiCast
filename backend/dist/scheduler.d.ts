import type { Config } from './keys.js';
import type { PlayCursor } from './state.js';
import type { Undefinedable } from './types.js';
export interface ThemeSlot {
    bandKey: string;
    themeKey: string;
    prompt: Undefinedable<string>;
    audioDuration: Undefinedable<number>;
}
export declare class Scheduler {
    static activeSlots(config: Config): ThemeSlot[];
    static configPosition(config: Config, bandKey: string, themeKey: string): number;
    static startAfterCursor(config: Config, slots: readonly ThemeSlot[], cursor: Undefinedable<PlayCursor>): number;
    static fromCursor(config: Config, slots: readonly ThemeSlot[], cursor: Undefinedable<PlayCursor>): ThemeSlot[];
}
