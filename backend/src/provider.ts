import { Scheduler } from './scheduler.js';
import type { ThemeSlot } from './scheduler.js';
import type { Band, Config } from './keys.js';
import type { NextOverride, PlayCursor } from './state.js';
import type { NextSong, SongProvider } from './broadcaster.js';
import type { Undefinedable } from './types.js';

export interface SongProviderDeps {
	configStore: { config: Config; entryForBandKey: ( bandKey: string ) => Undefinedable<Band> };
	stateStore: {
		getCursor: () => Undefinedable<PlayCursor>;
		getNext: () => Undefinedable<NextOverride>;
		slotPlays: ( bKey: string, tKey: string ) => number;
		clearNext: () => Promise<void>;
		clearNextIf: ( expected: NextOverride ) => Promise<boolean>;
	};
	generator: { kick: () => void };
	buildSong: ( prompt: string, bKey: string, tKey: string, index: number ) => Promise<Undefinedable<NextSong>>;
}

export function createSongProvider( deps: SongProviderDeps ): SongProvider {
	return async (): Promise<Undefinedable<NextSong>> => {
		let returnValue: Undefinedable<NextSong>;
		const config: Config = deps.configStore.config;
		const slots: ThemeSlot[] = Scheduler.activeSlots( config );
		let superseded: boolean = false;

		// The song that follows the last one played of a theme; none while it is missing
		const nextSong: ( slot: ThemeSlot ) => Promise<Undefinedable<NextSong>> = async ( slot: ThemeSlot ): Promise<Undefinedable<NextSong>> => {
			const band: Undefinedable<Band> = deps.configStore.entryForBandKey( slot.bandKey );
			const index: number = deps.stateStore.slotPlays( slot.bandKey, slot.themeKey ) + 1;
			const song: Undefinedable<NextSong> = await deps.buildSong( band ? band.style : '', slot.bandKey, slot.themeKey, index );
			// State is advanced by onSongStart
			if( song ) {
				song.meta.position = Scheduler.configPosition( config, slot.bandKey, slot.themeKey );
			}
			return song;
		};

		// A manually-set next override wins while its slot is active and its song is there
		const override: Undefinedable<NextOverride> = deps.stateStore.getNext();
		if( override && 0 < slots.length ) {
			const slot: Undefinedable<ThemeSlot> = slots.find( ( candidate: ThemeSlot ) => ( ( candidate.bandKey === override.bandKey ) && ( candidate.themeKey === override.themeKey ) ) );
			if( !slot ) {
				// The override points to a theme that is no longer active: drop it.
				await deps.stateStore.clearNext();
			} else {
				const song: Undefinedable<NextSong> = await nextSong( slot );
				if( song ) {
					// Consume only when the override is still the one read above: a later
					// override submitted while the song was read must win immediately.
					if( await deps.stateStore.clearNextIf( override ) ) {
						returnValue = song;
					} else {
						superseded = true;
					}
				} else {
					// A newer override submitted meanwhile wins: no scan, and the
					// broadcaster, kicked with that override, asks again
					const current: Undefinedable<NextOverride> = deps.stateStore.getNext();
					superseded = !!current && ( ( current.bandKey !== override.bandKey ) || ( current.themeKey !== override.themeKey ) );
				}
			}
		}

		if( !returnValue && !superseded ) {
			// Scan from the cursor for a theme whose next song is there
			const ordered: ThemeSlot[] = Scheduler.fromCursor( config, slots, deps.stateStore.getCursor() );
			for( let iL1: number = 0; iL1 < ordered.length && !returnValue; iL1++ ) {
				returnValue = await nextSong( ordered[ iL1 ] );
			}
		}

		if( !returnValue ) {
			deps.generator.kick();
		}

		return returnValue;
	};
}
