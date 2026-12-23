import type { Undefinedable } from './types.js';
export interface ThemeSlotState {
    lastPlayedIndex: number;
}
export interface StateEntry {
    themes: Record<string, ThemeSlotState>;
}
export interface PlayCursor {
    bandKey: string;
    themeKey: string;
    position: number;
}
export interface NextOverride {
    bandKey: string;
    themeKey: string;
}
export declare class StateStore {
    private _path;
    private _entries;
    private _playCursor;
    private _nextOverride;
    private _totalPlays;
    private _syncTail;
    constructor(path: string);
    load(): Promise<void>;
    slotPlays(bKey: string, tKey: string): number;
    setLastPlayedIndex(bKey: string, tKey: string, index: number): Promise<void>;
    getCursor(): Undefinedable<PlayCursor>;
    setCursor(bandKey: string, themeKey: string, position: number): Promise<void>;
    getNext(): Undefinedable<NextOverride>;
    setNext(bandKey: string, themeKey: string): Promise<void>;
    clearNext(): Promise<void>;
    clearNextIf(expected: NextOverride): Promise<boolean>;
    resetSlot(bKey: string, tKey: string): Promise<void>;
    reset(bKey?: string): Promise<void>;
    get totalPlays(): number;
    incrementTotalPlays(): Promise<void>;
    resetTotalPlays(): Promise<void>;
    private _enqueueSync;
    private _sync;
}
