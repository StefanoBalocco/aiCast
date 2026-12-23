import type { Undefinedable } from './types.js';

export const panelTabIds: readonly [ 'themes', 'bands', 'endpoints', 'generation', 'stream' ] = [ 'themes', 'bands', 'endpoints', 'generation', 'stream' ];

// The canonical tab id union, derived from the literal tuple so the ids and
// their order have a single source of truth.
export type PanelTabId = ( typeof panelTabIds )[ number ];

// Structural surface of the panel state store the active tab lives in: the
// app's Myopie store satisfies it, and so does any test double that needs to.
export interface PanelTabStore {
	get( path: string ): unknown;
	set( path: string, value: unknown, render?: boolean ): boolean;
}

// Deterministic fallback for an invalid or missing store value: the
// canonical first tab of the panel.
const panelTabIdFallback: PanelTabId = panelTabIds[ 0 ];

// Runtime narrowing for every activeTab state read: only a stored value that
// is exactly one of panelTabIds passes; anything else — a foreign string, a
// non-string, or a missing entry — restores the canonical first tab in the
// store before any tab/panel behavior depends on the read.
export function activePanelTabId( store: PanelTabStore ): PanelTabId {
	let returnValue: PanelTabId = panelTabIdFallback;
	const stored: unknown = store.get( 'activeTab' );
	const valid: Undefinedable<PanelTabId> = ( 'string' === typeof stored )
		? panelTabIds.find( ( candidate: PanelTabId ): boolean => candidate === stored )
		: undefined;
	if( valid ) {
		returnValue = valid;
	} else {
		store.set( 'activeTab', panelTabIdFallback, false );
	}
	return returnValue;
}

export function nextPanelTabIndex( key: string, currentIndex: number ): Undefinedable<number> {
	let returnValue: Undefinedable<number>;
	if( 'ArrowRight' === key ) {
		returnValue = ( currentIndex + 1 ) % panelTabIds.length;
	} else if( 'ArrowLeft' === key ) {
		returnValue = ( currentIndex - 1 + panelTabIds.length ) % panelTabIds.length;
	} else if( 'Home' === key ) {
		returnValue = 0;
	} else if( 'End' === key ) {
		returnValue = panelTabIds.length - 1;
	}
	return returnValue;
}
