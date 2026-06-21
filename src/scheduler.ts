import { Keys, type Config, type Theme } from './keys.js';
import { type PlayCursor } from './state.js';
import type { Undefinedable } from './types.js';

export interface ThemeSlot { bandKey: string; themeKey: string; prompt: Undefinedable<string>; audioDuration: Undefinedable<number>; }

export class Scheduler {
	public static activeSlots( config: Config ): ThemeSlot[] {
		const returnValue: ThemeSlot[] = [];
		const cL1: number = config.themes.length;
		for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
			const theme: Theme = config.themes[ iL1 ];
			if( theme.enabled ) {
				returnValue.push( {
					bandKey: theme.band,
					themeKey: Keys.themeKey( theme.prompt ),
					prompt: ( undefined === theme.prompt || !theme.prompt.trim() ) ? undefined : theme.prompt,
					audioDuration: theme.audioDuration
				} );
			}
		}
		return returnValue;
	}

	public static startAfterCursor( slots: readonly ThemeSlot[], cursor: Undefinedable<PlayCursor> ): number {
		let returnValue: number = 0;
		if( undefined === cursor || 0 === slots.length ) {
			returnValue = 0;
		} else {
			let found: boolean = false;
			const cL1: number = slots.length;
			for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
				const slot: ThemeSlot = slots[ iL1 ];
				if( slot.bandKey === cursor.bandKey && slot.themeKey === cursor.themeKey ) {
					returnValue = iL1 + 1;
					found = true;
				}
			}
			if( !found ) {
				returnValue = cursor.position + 1;
			}
		}
		return returnValue;
	}
}
