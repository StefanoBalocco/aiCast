import type { Undefinedable } from './types.js';
export declare const panelTabIds: readonly ['themes', 'bands', 'endpoints', 'generation', 'stream'];
export type PanelTabId = (typeof panelTabIds)[number];
export interface PanelTabStore {
    get(path: string): unknown;
    set(path: string, value: unknown, render?: boolean): boolean;
}
export declare function activePanelTabId(store: PanelTabStore): PanelTabId;
export declare function nextPanelTabIndex(key: string, currentIndex: number): Undefinedable<number>;
