import { promises as fs } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { Keys } from './keys.js';
import type { Band, Config, TextService, Theme } from './keys.js';
import { Settings } from './schema.js';
import type { ConfigPatchResult } from './schema.js';
import type { Undefinedable } from './types.js';

export type { Config, Band, Theme, ConfigPatchResult };

type FsOps = Pick<typeof fs, 'writeFile' | 'copyFile' | 'rename' | 'rm'>;

export class ConfigStore {
	private _path: string;
	private _config: Config;
	private _persistImpl: Undefinedable<( config: Config ) => Promise<void>>;
	private _mutationTail: Promise<void>;
	private _fsOps: FsOps;
	private _tmpSeq: number;

	public constructor( path: string, persist?: ( config: Config ) => Promise<void>, fsOps?: FsOps ) {
		this._path = path;
		this._config = ConfigStore.defaultConfig();
		this._persistImpl = persist;
		this._mutationTail = Promise.resolve();
		this._fsOps = fsOps ?? fs;
		this._tmpSeq = 0;
	}

	public static defaultConfig(): Config {
		const service: TextService = { id: Keys.newId(), enabled: true, name: '', type: 'openai', url: 'http://localhost:8080/api/v1', apiKey: '', model: '' };
		return {
			stationName: 'aiCast',
			listen: { host: '127.0.0.1', port: 8008 },
			dataDir: './data',
			bands: [],
			themes: [],
			audio: { url: 'http://localhost:8001', apiKey: '', api: 'acestep', model: '' },
			text: { active: service.id, services: [ service ] },
			generation: {
				audioDuration: 180,
				quality: 2,
				lookahead: 3,
				disableRejectedThemes: false
			}
		};
	}

	public get config(): Config {
		return this._config;
	}

	public async load(): Promise<void> {
		let fileContent: Undefinedable<string>;
		try {
			fileContent = await fs.readFile( this._path, 'utf8' );
		} catch( error: unknown ) {
			const readError: NodeJS.ErrnoException = error as NodeJS.ErrnoException;
			if( 'ENOENT' !== readError.code ) {
				throw new Error( `Cannot read config file at ${ this._path }: ${ readError.message }` );
			}
		}
		if( undefined === fileContent ) {
			await this.save( ConfigStore.defaultConfig() );
		} else {
			let loaded: unknown;
			try {
				loaded = JSON.parse( fileContent );
			} catch( error: unknown ) {
				throw new Error( `Invalid JSON in config file at ${ this._path }: ${ ( error as Error ).message }` );
			}
			const checked: ConfigPatchResult = Settings.check( loaded );
			if( 'errors' in checked ) {
				throw new Error( `Invalid config file at ${ this._path }:\n${ checked.errors.join( '\n' ) }` );
			}
			this._config = checked.config;
		}
	}

	public async save( config: Config ): Promise<void> {
		await this._enqueueMutation( async (): Promise<void> => {
			await this._persist( config );
			this._config = config;
		} );
	}

	/**
	 * Merges a domain patch against the config current at execution time inside
	 * the serialized mutation boundary, so a slow request can never persist a
	 * stale full snapshot that overwrites a concurrent save. The patch returns
	 * either a candidate config or domain errors; candidates are validated as
	 * a whole, persisted, and published to memory.
	 */
	public async transact( patch: ( current: Config ) => ConfigPatchResult ): Promise<ConfigPatchResult> {
		return this._enqueueMutation<ConfigPatchResult>( async (): Promise<ConfigPatchResult> => {
			// The patch sees a copy: memory stays intact even if a patch mutates
			// its argument, and the merge decision happens at execution time.
			const outcome: ConfigPatchResult = patch( structuredClone( this._config ) );
			const returnValue: ConfigPatchResult = 'config' in outcome ? Settings.check( outcome.config ) : outcome;
			if( 'config' in returnValue ) {
				await this._persist( returnValue.config );
				this._config = returnValue.config;
			}
			return returnValue;
		} );
	}

	/** Turns a text service off, as its Enabled checkbox does, while it is saved exactly as given. */
	public async disableTextService( failed: TextService ): Promise<boolean> {
		const outcome: ConfigPatchResult = await this.transact( ( current: Config ): ConfigPatchResult => {
			const service: Undefinedable<TextService> = current.text.services.find( ( entry: TextService ): boolean => isDeepStrictEqual( entry, failed ) );
			if( !service ) {
				return { errors: [] };
			}
			service.enabled = false;
			return { config: current };
		} );
		return 'config' in outcome;
	}

	/** Turns a theme off, as its switch does, while the configuration has it. */
	public async disableTheme( bandId: string, themeKey: string ): Promise<boolean> {
		const outcome: ConfigPatchResult = await this.transact( ( current: Config ): ConfigPatchResult => {
			const theme: Undefinedable<Theme> = current.themes.find( ( entry: Theme ): boolean => entry.band === bandId && Keys.themeKey( entry.prompt ) === themeKey );
			if( !theme ) {
				return { errors: [] };
			}
			theme.enabled = false;
			return { config: current };
		} );
		return 'config' in outcome;
	}

	private async _persist( config: Config ): Promise<void> {
		if( !this._persistImpl ) {
			const tmpPath: string = this._candidateTmpPath();
			try {
				await this._fsOps.writeFile( tmpPath, JSON.stringify( config, null, '\t' ) );
				try {
					// The backup is a copy: the primary is never renamed away before
					// the candidate is in place, so a failed final rename cannot lose it.
					await this._fsOps.copyFile( this._path, this._path + '.bak' );
				} catch( error: unknown ) {
					// Only a missing previous config on first write is expected; every
					// other backup failure rejects before the candidate is published.
					const err: NodeJS.ErrnoException = error as NodeJS.ErrnoException;
					if( 'ENOENT' !== err.code ) {
						throw error;
					}
				}
				// Atomic replacement of the primary by the fully written candidate
				await this._fsOps.rename( tmpPath, this._path );
			} catch( error: unknown ) {
				// Best-effort cleanup of the candidate temp; the primary and .bak are
				// untouched and the original failure is rethrown.
				try {
					await this._fsOps.rm( tmpPath, { force: true } );
				} catch( cleanupError: unknown ) {
					// cleanup is best-effort
				}
				throw error;
			}
		} else {
			await this._persistImpl( config );
		}
	}

	private _candidateTmpPath(): string {
		const seq: number = this._tmpSeq;
		this._tmpSeq = this._tmpSeq + 1;
		return `${ this._path }.tmp-${ process.pid }-${ seq }`;
	}

	private _enqueueMutation<T>( task: () => Promise<T> ): Promise<T> {
		const next: Promise<T> = this._mutationTail.then( task, task );
		this._mutationTail = next.then( () => {}, () => {} );
		return next;
	}

	public entryForBandKey( bandId: string ): Undefinedable<Band> {
		return this._config.bands.find( ( band: Band ): boolean => band.id === bandId );
	}

	public nameOf( bandId: string ): Undefinedable<string> {
		return this.entryForBandKey( bandId )?.name;
	}

	/** Names a band that has no name; a name saved earlier in the queue wins. */
	public async setNameIfEmpty( bandId: string, name: string ): Promise<boolean> {
		const outcome: ConfigPatchResult = await this.transact( ( current: Config ): ConfigPatchResult => {
			const band: Undefinedable<Band> = current.bands.find( ( entry: Band ): boolean => entry.id === bandId && '' === entry.name );
			if( !band ) {
				return { errors: [] };
			}
			band.name = name;
			return { config: current };
		} );
		return 'config' in outcome;
	}
}
