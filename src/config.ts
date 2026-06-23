import { promises as fs } from 'node:fs';
import { Keys, type Config, type AudioApi, type Band, type Theme } from './keys.js';
import { type Undefinedable } from './types.js';

export type { Config, Band, Theme };

export class ConfigStore {
	private _path: string;
	private _config: Config;
	private _bandIndex: Map<string, Band>;

	public constructor( path: string ) {
		this._path = path;
		this._config = ConfigStore.defaultConfig();
		this._bandIndex = new Map();
		this._reindex();
	}

	public static defaultConfig(): Config {
		return {
			stationName: 'aiCast',
			listen: { host: '127.0.0.1', port: 8008 },
			dataDir: './data',
			bands: [],
			themes: [],
			audio: { url: 'http://localhost:8001', apiKey: '', api: 'acestep' },
			text: { url: 'http://localhost:8080/api/v1', apiKey: '', model: '', reasoningEffort: 'high' },
			generation: {
				audioDuration: 180,
				inferenceSteps: 8,
				quality: 2,
				lookahead: 1
			}
		};
	}

	public static validate( raw: unknown ): string[] {
		const errors: string[] = [];

		if( 'object' === typeof raw && null !== raw ) {
			const config: Record<string, unknown> = raw as Record<string, unknown>;

			// stationName
			if( 'string' !== typeof config.stationName || 0 === ( config.stationName as string ).trim().length ) {
				errors.push( 'stationName must be a non-empty string' );
			}

			// dataDir
			if( 'string' !== typeof config.dataDir || 0 === ( config.dataDir as string ).trim().length ) {
				errors.push( 'dataDir must be a non-empty string' );
			}

			// listen
			if( 'object' !== typeof config.listen || null === config.listen ) {
				errors.push( 'listen must be an object' );
			} else {
				const listen: Record<string, unknown> = config.listen as Record<string, unknown>;
				if( 'string' !== typeof listen.host || 0 === ( listen.host as string ).trim().length ) {
					errors.push( 'listen.host must be a non-empty string' );
				}
				if( 'number' !== typeof listen.port || !Number.isInteger( listen.port ) || ( listen.port as number ) < 1 || ( listen.port as number ) > 65535 ) {
					errors.push( 'listen.port must be an integer between 1 and 65535' );
				}
			}

			// streamListen (optional)
			if( undefined !== config.streamListen ) {
				if( 'object' !== typeof config.streamListen || null === config.streamListen ) {
					errors.push( 'streamListen must be an object' );
				} else {
					const streamListen: Record<string, unknown> = config.streamListen as Record<string, unknown>;
					if( 'string' !== typeof streamListen.host || 0 === ( streamListen.host as string ).trim().length ) {
						errors.push( 'streamListen.host must be a non-empty string' );
					}
					if( 'number' !== typeof streamListen.port || !Number.isInteger( streamListen.port ) || ( streamListen.port as number ) < 1 || ( streamListen.port as number ) > 65535 ) {
						errors.push( 'streamListen.port must be an integer between 1 and 65535' );
					}
					if( 'object' === typeof config.listen && null !== config.listen ) {
						const listen: Record<string, unknown> = config.listen as Record<string, unknown>;
						if( streamListen.host === listen.host && streamListen.port === listen.port ) {
							errors.push( 'streamListen must differ from listen (same host and port)' );
						}
					}
				}
			}

			// bands
			if( !Array.isArray( config.bands ) ) {
				errors.push( 'bands must be an array' );
			} else {
				const seenBandKeys: Set<string> = new Set();
				const bands: unknown[] = config.bands as unknown[];

				for( let iL1: number = 0; iL1 < bands.length; iL1++ ) {
					const band: Record<string, unknown> = bands[ iL1 ] as Record<string, unknown>;

					if( 'string' === typeof band.prompt && 0 !== ( band.prompt as string ).trim().length ) {
						if( 'string' !== typeof band.bandName ) {
							errors.push( `bands[${ iL1 }].bandName must be a string` );
						}
						if( 'string' !== typeof band.comment ) {
							errors.push( `bands[${ iL1 }].comment must be a string` );
						}
						const language: Undefinedable<string> = band.language as Undefinedable<string>;
						if( language && !/^[a-z]{2}$/i.test( language ) ) {
							errors.push( `bands[${ iL1 }].language must be exactly 2 ISO 639-1 letters` );
						}
						const bKey: string = Keys.bandKey( band.prompt as string, language );
						if( seenBandKeys.has( bKey ) ) {
							errors.push( `duplicate bandKey for prompt "${ band.prompt }", language "${ language ?? Keys.defaultLanguage }"` );
						}
						seenBandKeys.add( bKey );
					} else {
						errors.push( `bands[${ iL1 }].prompt must be a non-empty string` );
					}
				}
			}

			// themes
			if( !Array.isArray( config.themes ) ) {
				errors.push( 'themes must be an array' );
			} else {
				const themes: unknown[] = config.themes as unknown[];
				for( let iL1: number = 0; iL1 < themes.length; iL1++ ) {
					const theme: Record<string, unknown> = themes[ iL1 ] as Record<string, unknown>;

					if( 'string' !== typeof theme.band ) {
						errors.push( `themes[${ iL1 }].band must be a string` );
					}
					// prompt is optional; missing/empty means instrumental
					if( theme.prompt !== undefined && 'string' !== typeof theme.prompt ) {
						errors.push( `themes[${ iL1 }].prompt must be a string or omitted` );
					}
					if( 'boolean' !== typeof theme.enabled ) {
						errors.push( `themes[${ iL1 }].enabled must be a boolean` );
					}
					if( undefined !== theme.audioDuration ) {
						if( 'number' !== typeof theme.audioDuration || !Number.isInteger( theme.audioDuration ) || ( theme.audioDuration as number ) < 10 || ( theme.audioDuration as number ) > 600 ) {
							errors.push( `themes[${ iL1 }].audioDuration must be an integer between 10 and 600` );
						}
					}
				}
			}

			// audio
			if( 'object' !== typeof config.audio || null === config.audio ) {
				errors.push( 'audio must be an object' );
			} else {
				const audio: Record<string, unknown> = config.audio as Record<string, unknown>;
				if( 'string' !== typeof audio.url || 0 === ( audio.url as string ).trim().length ) {
					errors.push( 'audio.url must be a non-empty string' );
				}
				if( 'string' !== typeof audio.apiKey ) {
					errors.push( 'audio.apiKey must be a string' );
				}
				const validApis: AudioApi[] = [ 'acestep', 'acestep.cpp' ];
				if( !validApis.includes( audio.api as AudioApi ) ) {
					errors.push( `audio.api must be one of: ${ validApis.join( ', ' ) }` );
				}
			}

			// text
			if( 'object' !== typeof config.text || null === config.text ) {
				errors.push( 'text must be an object' );
			} else {
				const text: Record<string, unknown> = config.text as Record<string, unknown>;
				if( 'string' !== typeof text.url || 0 === ( text.url as string ).trim().length ) {
					errors.push( 'text.url must be a non-empty string' );
				}
				if( 'string' !== typeof text.apiKey ) {
					errors.push( 'text.apiKey must be a string' );
				}
				if( 'string' !== typeof text.model ) {
					errors.push( 'text.model must be a string' );
				}
				if( undefined !== text.temperature ) {
					if( 'number' !== typeof text.temperature || !Number.isFinite( text.temperature ) ) {
						errors.push( 'text.temperature must be a finite number' );
					} else {
						const temp: number = text.temperature as number;
						if( temp < 0.75 || temp > 2 ) {
							errors.push( 'text.temperature must be between 0.75 and 2' );
						}
					}
				}
				if( undefined !== text.reasoningEffort && 'string' !== typeof text.reasoningEffort ) {
					errors.push( 'text.reasoningEffort must be a string' );
				}
			}

			// generation
			if( 'object' !== typeof config.generation || null === config.generation ) {
				errors.push( 'generation must be an object' );
			} else {
				const gen: Record<string, unknown> = config.generation as Record<string, unknown>;
				if( 'number' !== typeof gen.audioDuration || !Number.isInteger( gen.audioDuration ) || ( gen.audioDuration as number ) < 10 || ( gen.audioDuration as number ) > 600 ) {
					errors.push( 'duration must be an integer between 10 and 600' );
				}
				if( 'number' !== typeof gen.inferenceSteps || !Number.isInteger( gen.inferenceSteps ) || ( gen.inferenceSteps as number ) < 1 || ( gen.inferenceSteps as number ) > 200 ) {
					errors.push( 'generation.inferenceSteps must be an integer between 1 and 200' );
				}
				if( undefined !== gen.quality ) {
					if( 'number' !== typeof gen.quality || !Number.isInteger( gen.quality ) || ( gen.quality as number ) < 0 || ( gen.quality as number ) > 8 ) {
						errors.push( 'generation.quality must be an integer between 0 and 8' );
					}
				}
				if( 'number' !== typeof gen.lookahead || !Number.isInteger( gen.lookahead ) || ( gen.lookahead as number ) < 1 ) {
					errors.push( 'generation.lookahead must be an integer >= 1' );
				}
			}
		} else {
			errors.push( 'Config must be an object' );
		}

		return errors;
	}

	public get config(): Config {
		return this._config;
	}

	public async load(): Promise<void> {
		let fileContent: Undefinedable<string>;
		let readError: Undefinedable<NodeJS.ErrnoException>;
		try {
			fileContent = await fs.readFile( this._path, 'utf8' );
		} catch( error: unknown ) {
			readError = error as NodeJS.ErrnoException;
		}
		if( undefined !== fileContent ) {
			let loaded: unknown;
			let parseError: Undefinedable<Error>;
			try {
				loaded = JSON.parse( fileContent );
			} catch( error: unknown ) {
				parseError = error instanceof Error ? error : new Error( String( error ) );
			}
			if( undefined === parseError ) {
				const errors: string[] = ConfigStore.validate( loaded );
				if( 0 === errors.length ) {
					this._config = loaded as Config;
					this._reindex();
				} else {
					throw new Error( `Invalid config file at ${ this._path }:\n${ errors.join( '\n' ) }` );
				}
			} else {
				throw new Error( `Invalid JSON in config file at ${ this._path }: ${ parseError.message }` );
			}
		} else if( undefined !== readError && 'ENOENT' === readError.code ) {
			this._config = ConfigStore.defaultConfig();
			await this.save( this._config );
			this._reindex();
		} else {
			const message: string = undefined !== readError ? readError.message : 'unknown error';
			throw new Error( `Cannot read config file at ${ this._path }: ${ message }` );
		}
	}

	public async save( config: Config ): Promise<void> {
		this._config = config;
		const tmpPath: string = this._path + '.tmp';
		await fs.writeFile( tmpPath, JSON.stringify( config, null, '\t' ) );
		try {
			await fs.rename( this._path, this._path + '.bak' );
		} catch( error: unknown ) {
			// first write: nothing to back up
		}
		await fs.rename( tmpPath, this._path );
		this._reindex();
	}

	private _reindex(): void {
		this._bandIndex = new Map();
		let cL1: number = this._config.bands.length;
		for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
			const band: Band = this._config.bands[ iL1 ];
			const bKey: string = Keys.bandKey( band.prompt, band.language );
			this._bandIndex.set( bKey, band );
		}
	}

	public entryForBandKey( bKey: string ): Undefinedable<Band> {
		let returnValue: Undefinedable<Band>;
		const band: Undefinedable<Band> = this._bandIndex.get( bKey );
		if( band !== undefined ) {
			returnValue = band;
		}
		return returnValue;
	}

	public bandNameOf( bKey: string ): Undefinedable<string> {
		let returnValue: Undefinedable<string>;
		const band: Undefinedable<Band> = this._bandIndex.get( bKey );
		if( band !== undefined ) {
			returnValue = band.bandName;
		}
		return returnValue;
	}

	public async setBandName( band: Band, name: string ): Promise<void> {
		const bKey: string = Keys.bandKey( band.prompt, band.language );
		const real: Undefinedable<Band> = this._bandIndex.get( bKey );
		if( real !== undefined ) {
			real.bandName = name;
			await this.save( this._config );
		}
	}
}
