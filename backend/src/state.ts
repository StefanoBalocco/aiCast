import { promises as fs } from 'node:fs';
import { Log } from './log.js';
import type { Undefinedable } from './types.js';

export interface ThemeSlotState { lastPlayedIndex: number; }
export interface StateEntry {
	themes: Record<string, ThemeSlotState>;
}
export interface PlayCursor { bandKey: string; themeKey: string; position: number; }
export interface NextOverride { bandKey: string; themeKey: string; }

export class StateStore {
	private _path: string;
	private _entries: Record<string, StateEntry>;
	private _playCursor: Undefinedable<PlayCursor>;
	private _nextOverride: Undefinedable<NextOverride>;
	private _totalPlays: number;
	private _syncTail: Promise<void>;

	public constructor( path: string ) {
		this._path = path;
		this._entries = {};
		this._totalPlays = 0;
		this._syncTail = Promise.resolve();
	}

	public async load(): Promise<void> {
		// A missing, unreadable or invalid file or field leaves its default
		this._entries = {};
		this._playCursor = undefined;
		this._nextOverride = undefined;
		this._totalPlays = 0;
		try {
			const content: string = await fs.readFile( this._path, 'utf8' );
			const data: unknown = JSON.parse( content );
			if( 'object' === typeof data && data ) {
				const typed: { entries?: Record<string, StateEntry>; playCursor?: unknown; nextOverride?: unknown; totalPlays?: unknown } = data as { entries?: Record<string, StateEntry>; playCursor?: unknown; nextOverride?: unknown; totalPlays?: unknown };

				if( 'object' === typeof typed.entries && typed.entries ) {
					this._entries = typed.entries;
				}

				let cursorReason: Undefinedable<string>;
				if( undefined === typed.playCursor ) {
					// missing playCursor field stays quiet
				} else if( !typed.playCursor || 'object' !== typeof typed.playCursor ) {
					cursorReason = 'non-object';
				} else {
					const raw: Record<string, unknown> = typed.playCursor as Record<string, unknown>;
					if( !( 'bandKey' in raw ) || !( 'themeKey' in raw ) || !( 'position' in raw ) ) {
						cursorReason = 'missing fields';
					} else if( 'string' !== typeof raw.bandKey || 'string' !== typeof raw.themeKey || 'number' !== typeof raw.position ) {
						cursorReason = 'invalid key types';
					} else if( !Number.isSafeInteger( raw.position ) || 0 > raw.position ) {
						cursorReason = 'invalid position';
					} else {
						this._playCursor = {
							bandKey: raw.bandKey as string,
							themeKey: raw.themeKey as string,
							position: raw.position as number
						};
					}
				}
				if( cursorReason ) {
					// bounded reason label only; never serialize the raw value
					Log.line( 'state', `ignoring invalid playCursor: ${ cursorReason }` );
				}

				if( 'object' === typeof typed.nextOverride && typed.nextOverride ) {
					const rawNext: Record<string, unknown> = typed.nextOverride as Record<string, unknown>;
					if( 'string' === typeof rawNext.bandKey && 'string' === typeof rawNext.themeKey ) {
						this._nextOverride = {
							bandKey: rawNext.bandKey,
							themeKey: rawNext.themeKey
						};
					}
				}

				if( 'number' === typeof typed.totalPlays && typed.totalPlays >= 0 ) {
					this._totalPlays = typed.totalPlays;
				}
			}
		} catch( error: unknown ) {
			// file missing or unreadable
		}
	}

	public slotPlays( bKey: string, tKey: string ): number {
		return this._entries[ bKey ]?.themes[ tKey ]?.lastPlayedIndex ?? 0;
	}

	public async setLastPlayedIndex( bKey: string, tKey: string, index: number ): Promise<void> {
		( this._entries[ bKey ] ??= { themes: {} } ).themes[ tKey ] = { lastPlayedIndex: index };
		await this._enqueueSync();
	}

	public getCursor(): Undefinedable<PlayCursor> {
		return this._playCursor;
	}

	public async setCursor( bandKey: string, themeKey: string, position: number ): Promise<void> {
		this._playCursor = { bandKey, themeKey, position };
		await this._enqueueSync();
	}

	public getNext(): Undefinedable<NextOverride> {
		return this._nextOverride;
	}

	public async setNext( bandKey: string, themeKey: string ): Promise<void> {
		this._nextOverride = { bandKey, themeKey };
		await this._enqueueSync();
	}

	public async clearNext(): Promise<void> {
		this._nextOverride = undefined;
		await this._enqueueSync();
	}

	public async clearNextIf( expected: NextOverride ): Promise<boolean> {
		let returnValue: boolean = false;
		if( this._nextOverride && this._nextOverride.bandKey === expected.bandKey && this._nextOverride.themeKey === expected.themeKey ) {
			this._nextOverride = undefined;
			await this._enqueueSync();
			returnValue = true;
		}
		return returnValue;
	}

	public async resetSlot( bKey: string, tKey: string ): Promise<void> {
		const slot: Undefinedable<ThemeSlotState> = this._entries[ bKey ]?.themes[ tKey ];
		if( slot ) {
			slot.lastPlayedIndex = 0;
		}
		await this._enqueueSync();
	}

	public async reset( bKey?: string ): Promise<void> {
		const entries: Array<Undefinedable<StateEntry>> = undefined === bKey ? Object.values( this._entries ) : [ this._entries[ bKey ] ];
		for( const entry of entries ) {
			for( const slot of Object.values( entry?.themes ?? {} ) ) {
				slot.lastPlayedIndex = 0;
			}
		}
		// The cursor and the override belong to a reset of every band
		if( undefined === bKey ) {
			this._playCursor = undefined;
			this._nextOverride = undefined;
		}
		await this._enqueueSync();
	}

	public get totalPlays(): number {
		return this._totalPlays;
	}

	public async incrementTotalPlays(): Promise<void> {
		this._totalPlays = this._totalPlays + 1;
		await this._enqueueSync();
	}

	public async resetTotalPlays(): Promise<void> {
		this._totalPlays = 0;
		await this._enqueueSync();
	}

	private _enqueueSync(): Promise<void> {
		const job: Promise<void> = this._syncTail.then( () => this._sync() );
		this._syncTail = job.catch( () => {} );
		return job;
	}

	private async _sync(): Promise<void> {
		const tmpPath: string = this._path + '.tmp';
		const serializable: { entries: Record<string, StateEntry>; playCursor?: PlayCursor; nextOverride?: NextOverride; totalPlays: number } = { entries: this._entries, totalPlays: this._totalPlays };
		if( this._playCursor ) {
			serializable.playCursor = this._playCursor;
		}
		if( this._nextOverride ) {
			serializable.nextOverride = this._nextOverride;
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
