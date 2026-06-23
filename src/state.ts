import { promises as fs } from 'node:fs';
import type { Undefinedable } from './types.js';

export interface ThemeSlotState { lastPlayedIndex: number; }
export interface StateEntry {
	themes: Record<string, ThemeSlotState>;
}
export interface PlayCursor { bandKey: string; themeKey: string; position: number; }

export class StateStore {
	private _path: string;
	private _entries: Record<string, StateEntry>;
	private _playCursor: Undefinedable<PlayCursor>;
	private _totalPlays: number;

	public constructor( path: string ) {
		this._path = path;
		this._entries = {};
		this._playCursor = undefined;
		this._totalPlays = 0;
	}

	public async load(): Promise<void> {
		let returnValue: void;
		try {
			const content: string = await fs.readFile( this._path, 'utf8' );
			const data: unknown = JSON.parse( content );
			if( 'object' === typeof data && null !== data ) {
				const typed: { entries?: Record<string, StateEntry>; playCursor?: unknown; totalPlays?: unknown } = data as { entries?: Record<string, StateEntry>; playCursor?: unknown; totalPlays?: unknown };

				if( 'object' === typeof typed.entries && null !== typed.entries ) {
					this._entries = typed.entries;
				} else {
					this._entries = {};
				}

				if( 'object' === typeof typed.playCursor && null !== typed.playCursor ) {
					const raw: Record<string, unknown> = typed.playCursor as Record<string, unknown>;

					// New shape: { bandKey, themeKey, position }
					if( 'string' === typeof raw.bandKey && 'string' === typeof raw.themeKey && 'number' === typeof raw.position ) {
						this._playCursor = {
							bandKey: raw.bandKey,
							themeKey: raw.themeKey,
							position: raw.position
						};
					} else {
						this._playCursor = undefined;
					}
				} else {
					this._playCursor = undefined;
				}

				if( 'number' === typeof typed.totalPlays && typed.totalPlays >= 0 ) {
					this._totalPlays = typed.totalPlays;
				} else {
					this._totalPlays = 0;
				}
			} else {
				this._entries = {};
				this._playCursor = undefined;
				this._totalPlays = 0;
			}
		} catch( error: unknown ) {
			// file missing or unreadable, start with empty entries
			this._entries = {};
			this._playCursor = undefined;
			this._totalPlays = 0;
		}
		return returnValue;
	}

	public slotPlays( bKey: string, tKey: string ): number {
		let returnValue: number = 0;
		const entry: Undefinedable<StateEntry> = this._entries[ bKey ];
		if( undefined !== entry ) {
			const slot: Undefinedable<ThemeSlotState> = entry.themes[ tKey ];
			if( undefined !== slot ) {
				returnValue = slot.lastPlayedIndex;
			}
		}
		return returnValue;
	}

	public entryPlays( bKey: string ): number {
		let returnValue: number = 0;
		const entry: Undefinedable<StateEntry> = this._entries[ bKey ];
		if( undefined !== entry ) {
			const themeKeys: string[] = Object.keys( entry.themes );
			for( let iL1: number = 0; iL1 < themeKeys.length; iL1++ ) {
				const slot: ThemeSlotState = entry.themes[ themeKeys[ iL1 ] ];
				returnValue = returnValue + slot.lastPlayedIndex;
			}
		}
		return returnValue;
	}

	public async setLastPlayedIndex( bKey: string, tKey: string, index: number ): Promise<void> {
		const stateEntry: StateEntry = this._ensure( bKey );

		let slot: ThemeSlotState = stateEntry.themes[ tKey ];
		if( undefined === slot ) {
			slot = { lastPlayedIndex: index };
		} else {
			slot.lastPlayedIndex = index;
		}

		stateEntry.themes[ tKey ] = slot;
		await this._sync();
	}

	public getCursor(): Undefinedable<PlayCursor> {
		return this._playCursor;
	}

	public async setCursor( bandKey: string, themeKey: string, position: number ): Promise<void> {
		this._playCursor = { bandKey, themeKey, position };
		await this._sync();
	}

	public async resetSlot( bKey: string, tKey: string ): Promise<void> {
		const entry: Undefinedable<StateEntry> = this._entries[ bKey ];
		if( undefined !== entry ) {
			const slot: Undefinedable<ThemeSlotState> = entry.themes[ tKey ];
			if( undefined !== slot ) {
				slot.lastPlayedIndex = 0;
			}
		}
		await this._sync();
	}

	public async reset( bKey?: string ): Promise<void> {
		if( undefined === bKey ) {
			// reset all entries and clear cursor
			const bandKeys: string[] = Object.keys( this._entries );
			for( let iL1: number = 0; iL1 < bandKeys.length; iL1++ ) {
				const key: string = bandKeys[ iL1 ];
				const entry: StateEntry = this._entries[ key ];
				const themeKeys: string[] = Object.keys( entry.themes );
				for( let iL2: number = 0; iL2 < themeKeys.length; iL2++ ) {
					entry.themes[ themeKeys[ iL2 ] ].lastPlayedIndex = 0;
				}
			}
			this._playCursor = undefined;
		} else {
			// reset single entry — clear its counters but leave cursor untouched
			const entry: Undefinedable<StateEntry> = this._entries[ bKey ];
			if( undefined !== entry ) {
				const themeKeys: string[] = Object.keys( entry.themes );
				for( let iL1: number = 0; iL1 < themeKeys.length; iL1++ ) {
					entry.themes[ themeKeys[ iL1 ] ].lastPlayedIndex = 0;
				}
			}
		}
		await this._sync();
	}

	public get totalPlays(): number {
		return this._totalPlays;
	}

	public async incrementTotalPlays(): Promise<void> {
		this._totalPlays = this._totalPlays + 1;
		await this._sync();
	}

	public async resetTotalPlays(): Promise<void> {
		this._totalPlays = 0;
		await this._sync();
	}

	private _ensure( bKey: string ): StateEntry {
		let returnValue: StateEntry = this._entries[ bKey ];
		if( undefined === returnValue ) {
			returnValue = {
				themes: {}
			};
			this._entries[ bKey ] = returnValue;
		}
		return returnValue;
	}

	private async _sync(): Promise<void> {
		const tmpPath: string = this._path + '.tmp';
		const serializable: { entries: Record<string, StateEntry>; playCursor?: PlayCursor; totalPlays: number } = { entries: this._entries, totalPlays: this._totalPlays };
		if( undefined !== this._playCursor ) {
			serializable.playCursor = this._playCursor;
		}
		await fs.writeFile( tmpPath, JSON.stringify( serializable, null, '\t' ) );
		try {
			await fs.rename( this._path, this._path + '.bak' );
		} catch( error: unknown ) {
			// first write: nothing to back up
		}
		await fs.rename( tmpPath, this._path );
	}
}
