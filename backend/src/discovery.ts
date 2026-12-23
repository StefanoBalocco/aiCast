import type { TextServiceType } from './keys.js';
import { Log } from './log.js';
import { TextServices } from './services.js';
import type { Undefinedable } from './types.js';

export interface Levels { levels?: string[]; defaultLevel?: string; }
export interface TextModel extends Levels { id: string; }
export type ListResult<T> = { outcome: 'ok'; models: T[] } | { outcome: 'timeout' } | { outcome: 'failed' };
export type ModelDiscoveryResult = ListResult<TextModel>;

/** Where and how to ask a service: its type decides the credential headers. */
export interface DiscoveryTarget { type: TextServiceType; base: string; apiKey: string; }

interface Deadline {
	signal: AbortSignal;
	release: () => void;
}

export class Discovery {
	/** The address of a service, ending with a slash: http(s) only, without userinfo, query or fragment. */
	public static base( url: unknown ): Undefinedable<string> {
		let returnValue: Undefinedable<string>;
		if( 'string' === typeof url && URL.canParse( url.trim() ) ) {
			const parsed: URL = new URL( url.trim() );
			if( ( 'http:' === parsed.protocol || 'https:' === parsed.protocol ) && '' === parsed.username && '' === parsed.password && '' === parsed.search && '' === parsed.hash ) {
				returnValue = parsed.origin + parsed.pathname.replace( /\/+$/, '' ) + '/';
			}
		}
		return returnValue;
	}

	/** The levels declared by an entry of an OpenCode, OpenRouter or Anthropic model list. */
	public static levelsOf( row: Record<string, unknown> ): Levels {
		let returnValue: Levels = {};
		const openCode: unknown = Discovery._record( row.capabilities )?.reasoning;
		const openCodeFields: Undefinedable<Record<string, unknown>> = Discovery._record( openCode );
		const openRouter: Undefinedable<Record<string, unknown>> = Discovery._record( row.reasoning );
		const effort: Undefinedable<Record<string, unknown>> = Discovery._record( Discovery._record( row.capabilities )?.effort );
		const thinking: Undefinedable<Record<string, unknown>> = Discovery._record( Discovery._record( row.capabilities )?.thinking );
		if( openCodeFields ) {
			const efforts: unknown[] = Array.isArray( openCodeFields.effort ) ? openCodeFields.effort : [];
			const listed: unknown[] = true === openCodeFields.toggle ? [ 'none', ...efforts ] : efforts;
			returnValue = false === openCodeFields.supported ? { levels: [] } : Discovery._reading( listed, Discovery._record( openCodeFields.default )?.value );
		} else if( openRouter ) {
			let efforts: unknown = openRouter.supported_efforts;
			if( undefined === efforts ) {
				efforts = [ 'none' ];
			} else if( null === efforts ) {
				efforts = TextServices.standardLevels;
			}
			if( Array.isArray( efforts ) ) {
				returnValue = Discovery._reading( efforts, openRouter.default_effort, true === openRouter.mandatory ? 'none' : undefined );
			}
		} else if( false === thinking?.supported ) {
			returnValue = { levels: [] };
		} else if( true === effort?.supported ) {
			const disabled: unknown = Discovery._record( Discovery._record( thinking?.types )?.disabled )?.supported;
			const supported: string[] = TextServices.standardLevels.filter( ( name: string ): boolean => true === Discovery._record( effort[ name ] )?.supported );
			returnValue = Discovery._reading( true === disabled ? [ 'none', ...supported ] : supported, undefined );
		} else if( Array.isArray( row.supported_parameters ) && !row.supported_parameters.includes( 'reasoning' ) ) {
			returnValue = { levels: [] };
		}
		return returnValue;
	}

	/** The models listed by the service that can write text, sorted by id, each with the levels its entry declares. */
	public static async models( fetchImpl: typeof fetch, target: DiscoveryTarget, timeoutMs: number, signal: AbortSignal ): Promise<ModelDiscoveryResult> {
		// Anthropic pages its list, 20 entries unless asked for more
		const path: string = 'anthropic' === target.type ? 'models?limit=1000' : 'models';
		return Discovery.list<TextModel>( fetchImpl, target, path, Discovery._textModels, timeoutMs, signal );
	}

	/** The model list found at a path of the service, its rows read by the given function. */
	public static async list<T>( fetchImpl: typeof fetch, target: DiscoveryTarget, path: string, read: ( rows: unknown[] ) => T[], timeoutMs: number, signal: AbortSignal ): Promise<ListResult<T>> {
		let returnValue: ListResult<T> = { outcome: 'failed' };
		const deadline: Deadline = Discovery._deadline( timeoutMs, signal );

		// The address is never logged: paths may carry sensitive tenant data.
		let response: Undefinedable<Response>;
		try {
			response = await Discovery._request( fetchImpl, new URL( path, target.base ).toString(), target, deadline.signal );
		} catch( error: unknown ) {
			if( Discovery._isNamedError( error, 'TimeoutError' ) ) {
				Log.line( 'models', 'model discovery timed out' );
				returnValue = { outcome: 'timeout' };
			} else if( Discovery._isNamedError( error, 'AbortError' ) ) {
				Log.line( 'models', 'model discovery cancelled by caller' );
			} else {
				Log.line( 'models', 'model discovery failed: network error' );
			}
		}

		if( response ) {
			if( response.ok ) {
				try {
					const data: unknown = await Promise.race( [ response.json(), Discovery._abortRejection( deadline.signal ) ] );
					const rows: unknown = Discovery._record( data )?.data;
					if( Array.isArray( rows ) ) {
						returnValue = { outcome: 'ok', models: read( rows ) };
					} else {
						Log.line( 'models', 'model discovery failed: malformed provider payload' );
					}
				} catch( error: unknown ) {
					if( Discovery._isNamedError( error, 'TimeoutError' ) ) {
						Log.line( 'models', 'model discovery timed out during response parsing' );
						returnValue = { outcome: 'timeout' };
					} else if( Discovery._isNamedError( error, 'AbortError' ) ) {
						Log.line( 'models', 'model discovery cancelled by caller' );
					} else {
						Log.line( 'models', 'model discovery failed: invalid response body' );
					}
				}
			} else {
				Log.line( 'models', `model discovery failed: status ${ response.status }` );
			}
		}

		deadline.release();
		return returnValue;
	}

	/**
	 * The levels of one model, asked to the origin of the service in the ways of
	 * Ollama, LM Studio and llama.cpp at once. The first of them, in this
	 * order, that declares levels wins.
	 */
	public static async levels( fetchImpl: typeof fetch, target: DiscoveryTarget, model: string, timeoutMs: number, signal: AbortSignal ): Promise<Levels> {
		const origin: string = new URL( target.base ).origin;
		const deadline: Deadline = Discovery._deadline( timeoutMs, signal );
		// A reply that is missing, late or unreadable declares nothing
		const ask: ( path: string, read: ( data: Record<string, unknown> ) => Levels, body?: object ) => Promise<Levels> = async ( path: string, read: ( data: Record<string, unknown> ) => Levels, body?: object ): Promise<Levels> => {
			let returnValue: Levels = {};
			try {
				const response: Response = await Discovery._request( fetchImpl, origin + path, target, deadline.signal, body );
				if( response.ok ) {
					const data: unknown = await Promise.race( [ response.json(), Discovery._abortRejection( deadline.signal ) ] );
					returnValue = read( Discovery._record( data ) ?? {} );
				}
			} catch( error: unknown ) {
				// Nothing declared
			}
			return returnValue;
		};

		const readings: Levels[] = await Promise.all( [
			ask( '/api/show', Discovery._ollama, { model: model } ),
			ask( '/api/v1/models', ( data: Record<string, unknown> ): Levels => Discovery._lmStudio( data, model ) ),
			ask( '/props', Discovery._llamaCpp )
		] );
		deadline.release();

		const found: Undefinedable<Levels> = readings.find( ( reading: Levels ): boolean => !!reading.levels );
		if( !found ) {
			Log.line( 'levels', 'no thinking levels reported' );
		}
		return found ?? {};
	}

	private static _ollama( data: Record<string, unknown> ): Levels {
		const thinking: Undefinedable<Record<string, unknown>> = Discovery._record( data.thinking );
		const values: unknown = thinking?.values;
		return Array.isArray( values ) ? Discovery._reading( values.map( ( value: unknown ): unknown => false === value ? 'none' : value ), thinking?.default ) : {};
	}

	private static _lmStudio( data: Record<string, unknown>, model: string ): Levels {
		const models: unknown[] = Array.isArray( data.models ) ? data.models : [];
		const entry: Undefinedable<Record<string, unknown>> = models.map( Discovery._record ).find( ( row: Undefinedable<Record<string, unknown>> ): boolean => model === row?.key );
		const reasoning: Undefinedable<Record<string, unknown>> = Discovery._record( Discovery._record( entry?.capabilities )?.reasoning );
		const options: unknown = reasoning?.allowed_options;
		return Array.isArray( options ) ? Discovery._reading( options.filter( ( option: unknown ): boolean => 'on' !== option ).map( ( option: unknown ): unknown => 'off' === option ? 'none' : option ), reasoning?.default ) : {};
	}

	private static _llamaCpp( data: Record<string, unknown> ): Levels {
		const listed: unknown = Discovery._record( data.chat_template_caps )?.reasoning_effort_levels;
		const reading: Levels = Array.isArray( listed ) ? Discovery._reading( listed, undefined ) : {};
		// An empty list here declares nothing
		return reading.levels?.length ? Discovery._reading( [ 'none', ...reading.levels ], undefined ) : {};
	}

	/**
	 * A declared list as levels: usable names, ordered from least to most, then
	 * any other in the order given. A list holding only unusable entries
	 * declares nothing. The default is kept when it is in the list.
	 */
	private static _reading( listed: readonly unknown[], declaredDefault: unknown, excluded?: string ): Levels {
		let returnValue: Levels = {};
		const names: string[] = listed.filter( ( name: unknown ): name is string => 'string' === typeof name && TextServices.levelPattern.test( name ) );
		if( 0 === listed.length || 0 < names.length ) {
			const rank: ( name: string ) => number = ( name: string ): number => {
				const position: number = TextServices.standardLevels.indexOf( name );
				return -1 === position ? TextServices.standardLevels.length : position;
			};
			const levels: string[] = [ ...new Set( names ) ].filter( ( name: string ): boolean => excluded !== name ).sort( ( first: string, second: string ): number => rank( first ) - rank( second ) );
			returnValue = { levels: levels };
			const wanted: unknown = false === declaredDefault || 'off' === declaredDefault ? 'none' : declaredDefault;
			const defaultLevel: Undefinedable<string> = levels.find( ( name: string ): boolean => wanted === name );
			if( defaultLevel ) {
				returnValue.defaultLevel = defaultLevel;
			}
		}
		return returnValue;
	}

	/** Rows with an id, once each, sorted by id, leaving out those whose declared output modalities lack text. */
	private static _textModels( rows: unknown[] ): TextModel[] {
		const models: Map<string, TextModel> = new Map();
		const cL1: number = rows.length;
		for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
			const row: Undefinedable<Record<string, unknown>> = Discovery._record( rows[ iL1 ] );
			const id: string = 'string' === typeof row?.id ? row.id.trim() : '';
			// OpenCode lists them under modalities, OpenRouter under architecture
			const output: unknown = Discovery._record( row?.modalities )?.output ?? Discovery._record( row?.architecture )?.output_modalities;
			if( row && '' !== id && ( !Array.isArray( output ) || output.includes( 'text' ) ) && !models.has( id ) ) {
				models.set( id, { id: id, ...Discovery.levelsOf( row ) } );
			}
		}
		return [ ...models.keys() ].sort().map( ( id: string ): TextModel => models.get( id ) as TextModel );
	}

	private static _record( value: unknown ): Undefinedable<Record<string, unknown>> {
		return 'object' === typeof value && value && !Array.isArray( value ) ? value as Record<string, unknown> : undefined;
	}

	/** A signal ending on timeout or with the caller's one, until released. */
	private static _deadline( timeoutMs: number, callerSignal: AbortSignal ): Deadline {
		const controller: AbortController = new AbortController();
		const timer: ReturnType<typeof setTimeout> = setTimeout( (): void => controller.abort( new DOMException( 'Model discovery timed out', 'TimeoutError' ) ), timeoutMs );
		const onCallerAbort: () => void = (): void => controller.abort();
		callerSignal.addEventListener( 'abort', onCallerAbort );
		if( callerSignal.aborted ) {
			controller.abort();
		}
		return {
			signal: controller.signal,
			release: (): void => {
				clearTimeout( timer );
				callerSignal.removeEventListener( 'abort', onCallerAbort );
			}
		};
	}

	/** A GET, or a POST of the given body, ending with the signal. */
	private static _request( fetchImpl: typeof fetch, url: string, target: DiscoveryTarget, signal: AbortSignal, body?: object ): Promise<Response> {
		return Promise.race( [ fetchImpl( url, {
			method: body ? 'POST' : 'GET',
			headers: {
				'Accept': 'application/json',
				...( body && { 'Content-Type': 'application/json' } ),
				...( 'anthropic' === target.type ? { 'anthropic-version': '2023-06-01' } : {} ),
				...( '' === target.apiKey ? {} : 'anthropic' === target.type ? { 'x-api-key': target.apiKey } : { 'Authorization': `Bearer ${ target.apiKey }` } )
			},
			...( body && { body: JSON.stringify( body ) } ),
			signal: signal
		} ), Discovery._abortRejection( signal ) ] );
	}

	private static _abortRejection( signal: AbortSignal ): Promise<never> {
		return new Promise<never>( ( _resolve: ( value: never ) => void, reject: ( reason: unknown ) => void ) => {
			if( signal.aborted ) {
				reject( signal.reason );
			} else {
				signal.addEventListener( 'abort', () => reject( signal.reason ), { once: true } );
			}
		} );
	}

	private static _isNamedError( error: unknown, name: string ): boolean {
		return name === Discovery._record( error )?.name;
	}
}
