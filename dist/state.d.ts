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
export declare class StateStore {
    private _path;
    private _entries;
    private _playCursor;
    private _totalPlays;
    constructor(path: string);
    load(): Promise<void>;
    slotPlays(bKey: string, tKey: string): number;
    entryPlays(bKey: string): number;
    setLastPlayedIndex(bKey: string, tKey: string, index: number): Promise<void>;
    getCursor(): Undefinedable<PlayCursor>;
    setCursor(bandKey: string, themeKey: string, position: number): Promise<void>;
    resetSlot(bKey: string, tKey: string): Promise<void>;
    reset(bKey?: string): Promise<void>;
    get totalPlays(): number;
    incrementTotalPlays(): Promise<void>;
    resetTotalPlays(): Promise<void>;
    private _ensure;
    private _sync;
}
