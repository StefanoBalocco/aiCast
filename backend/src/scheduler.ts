import { Keys } from './keys.js';
import type { Config, Theme } from './keys.js';
import type { PlayCursor } from './state.js';
import type { Undefinedable } from './types.js';

export interface ThemeSlot { bandKey: string; themeKey: string; prompt: Undefinedable<string>; audioDuration: Undefinedable<number>; }

export class Scheduler {
	public static activeSlots( config: Config ): ThemeSlot[] {
		return config.themes.filter( ( theme: Theme ): boolean => theme.enabled ).map( ( theme: Theme ): ThemeSlot => ( {
			bandKey: theme.band,
			themeKey: Keys.themeKey( theme.prompt ),
			prompt: theme.prompt?.trim() ? theme.prompt : undefined,
			audioDuration: theme.audioDuration
		} ) );
	}

	public static configPosition( config: Config, bandKey: string, themeKey: string ): number {
		return config.themes.findIndex( ( theme: Theme ): boolean => ( theme.band === bandKey ) && ( Keys.themeKey( theme.prompt ) === themeKey ) );
	}

	public static startAfterCursor( config: Config, slots: readonly ThemeSlot[], cursor: Undefinedable<PlayCursor> ): number {
		let returnValue: number = 0;
		if( cursor && 0 < slots.length ) {
			const current: number = slots.findIndex( ( slot: ThemeSlot ): boolean => ( slot.bandKey === cursor.bandKey ) && ( slot.themeKey === cursor.themeKey ) );
			if( -1 !== current ) {
				returnValue = current + 1;
			} else {
				// The cursor identity is no longer active: anchor on its full-config row,
				// falling back to the saved position only when the row was deleted.
				let anchor: number = Scheduler.configPosition( config, cursor.bandKey, cursor.themeKey );
				if( -1 === anchor ) {
					anchor = cursor.position;
				}
				const rows: number = config.themes.length;
				anchor = ( ( anchor % rows ) + rows ) % rows;
				// Slots follow the config order: the first one below the anchor, else the first
				returnValue = Math.max( 0, slots.findIndex( ( slot: ThemeSlot ): boolean => Scheduler.configPosition( config, slot.bandKey, slot.themeKey ) > anchor ) );
			}
		}
		return returnValue;
	}

	/** The slots in playback order, beginning with the one that follows the cursor. */
	public static fromCursor( config: Config, slots: readonly ThemeSlot[], cursor: Undefinedable<PlayCursor> ): ThemeSlot[] {
		const start: number = Scheduler.startAfterCursor( config, slots, cursor );
		return [ ...slots.slice( start ), ...slots.slice( 0, start ) ];
	}
}
