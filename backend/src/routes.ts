import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Context, Next } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { ConfigStore } from './config.js';
import type { Band, Config, ConfigPatchResult, Theme } from './config.js';
import type { EndpointConfig, TextConfig, TextService, TextServiceType } from './keys.js';
import type { NextOverride, StateStore } from './state.js';
import type { Broadcaster, NowPlaying } from './broadcaster.js';
import type { Generator } from './generator.js';
import { Keys } from './keys.js';
import { Scheduler } from './scheduler.js';
import { Settings } from './schema.js';
import type { ThemeSlot } from './scheduler.js';
import { Log } from './log.js';
import type { Undefinedable } from './types.js';
import type { Llm } from './llm.js';
import { AsyncQueue } from './queue.js';
import { Shared } from './shared.js';
import { TextServices } from './services.js';
import { Discovery } from './discovery.js';
import type { DiscoveryTarget, Levels, ListResult, ModelDiscoveryResult } from './discovery.js';
import { AudioCppClient } from './audiocpp.js';

interface TextRequest {
	body: Record<string, unknown>;
	target: DiscoveryTarget;
}

type BandResponse = Omit<Band, 'id'> & { bandKey: string };
type ThemeResponse = Theme & { themeKey: string };

export interface AppDeps {
	configStore: ConfigStore;
	stateStore: StateStore;
	broadcaster: Broadcaster;
	generator: Generator;
	fetchImpl: typeof fetch;
	wwwDir: string;
	llmQueue: AsyncQueue;
	llm: () => Undefinedable<Llm>;
	includeStream?: boolean;
	discoveryTimeoutMs?: number;
}

export class Routes {
	public static createApp( deps: AppDeps ): Hono {
		const app: Hono = new Hono();

		// A change through the API can give both loops something to do
		app.use( '/api/*', async ( c: Context, next: Next ) => {
			await next();
			if( 'GET' !== c.req.method ) {
				deps.generator.kick();
				deps.broadcaster.kick();
			}
		} );

		// GET /api/config
		app.get( '/api/config', async ( c: Context ) => {
			const cfg: Config = deps.configStore.config;
			return c.json( {
				...cfg,
				audio: Routes._withoutKey( cfg.audio ),
				text: Routes._textResponse( cfg.text ),
				bands: cfg.bands.map( Routes._bandResponse ),
				themes: cfg.themes.map( Routes._themeResponse )
			} );
		} );

		// PUT /api/bands
		app.put( '/api/bands', async ( c: Context ) => {
			const body: Record<string, unknown> = await Routes._body( c );
			if( !Array.isArray( body.bands ) ) {
				return c.json( { errors: [ 'bands must be an array' ] }, 400 );
			}
			const config: Config = deps.configStore.config;
			const errors: string[] = [];
			const newIds: Set<string> = new Set();
			const rows: Band[] = body.bands.map( ( row: unknown, index: number ): Band => {
				let returnValue: unknown = row;
				if( Routes._isPlainObject( row ) ) {
					const { bandKey, language, ...rest } = row;
					const key: unknown = Routes._trimmed( bandKey );
					const code: unknown = 'string' === typeof language ? language.trim().toLowerCase() : language;
					const band: Record<string, unknown> = {
						...rest,
						name: Routes._trimmed( row.name ),
						style: Routes._trimmed( row.style ),
						description: Routes._trimmed( row.description ),
						...( undefined !== code && '' !== code && { language: code } )
					};
					if( 'string' === typeof key && '' !== key ) {
						const known: boolean = config.bands.some( ( saved: Band ): boolean => saved.id === key );
						if( !known ) {
							errors.push( `bands[${ index }].bandKey references an unknown band id` );
						}
						band.id = known ? key : Keys.newId();
					} else {
						const description: string = 'string' === typeof band.description ? band.description : '';
						if( '' === description ) {
							errors.push( `bands[${ index }].description must be a non-empty string` );
						}
						band.id = Keys.newId();
						newIds.add( band.id as string );
						band.name = '';
						// The description stands for the style until the LLM writes one
						band.style = description || '-';
						band.description = description;
						band.language ??= Keys.defaultLanguage;
					}
					returnValue = band;
				}
				return returnValue as Band;
			} );
			const candidate: ( current: Config, bands: Band[] ) => Config = ( current: Config, bands: Band[] ): Config => ( {
				...current,
				bands: bands,
				themes: current.themes.filter( ( theme: Theme ): boolean => bands.some( ( band: Band ): boolean => band?.id === theme.band ) )
			} );

			// The whole list is judged before any LLM request
			const checked: ConfigPatchResult = Settings.check( candidate( config, rows ) );
			if( 'errors' in checked ) {
				errors.push( ...checked.errors );
			}
			if( 0 < errors.length || 'errors' in checked ) {
				return c.json( { errors }, 400 );
			}

			const bands: Band[] = checked.config.bands;
			const fresh: Band[] = bands.filter( ( band: Band ): boolean => newIds.has( band.id ) );
			if( 0 < fresh.length ) {
				const llm: Undefinedable<Llm> = deps.llm();
				if( !llm ) {
					return c.json( { error: 'An enabled text service with a model is required to create a band' }, 400 );
				}
				// Style then name, one new band at a time; a failure stops the batch
				try {
					for( const [ index, band ] of fresh.entries() ) {
						const language: string = band.language ?? Keys.defaultLanguage;
						band.style = await deps.llmQueue.run<string>( `bandStyle_putBands_${ index }`, async () => llm.style( band.description, language ) );
						band.name = await deps.llmQueue.run<string>( `bandName_putBands_${ index }`, async () => llm.bandName( band.style, language ) );
					}
				} catch( error: unknown ) {
					// Fixed text: never the description, language, or error values
					Log.line( 'bands', 'LLM generation failed' );
					return c.json( { error: 'Band generation failed' }, 500 );
				}
			}

			const outcome: ConfigPatchResult = await deps.configStore.transact( ( current: Config ): ConfigPatchResult => ( { config: candidate( current, bands ) } ) );
			return 'errors' in outcome ? c.json( { errors: outcome.errors }, 400 ) : c.json( { bands: outcome.config.bands.map( Routes._bandResponse ) } );
		} );

		// PUT /api/themes
		app.put( '/api/themes', async ( c: Context ) => {
			const body: Record<string, unknown> = await Routes._body( c );
			const themes: unknown = Array.isArray( body.themes ) ? body.themes.map( Routes._themeRow ) : body.themes;
			const outcome: ConfigPatchResult = await deps.configStore.transact( ( current: Config ): ConfigPatchResult => ( { config: { ...current, themes: themes as Theme[] } } ) );
			if( 'errors' in outcome ) {
				return c.json( { errors: outcome.errors }, 400 );
			}
			deps.generator.clearThemeErrors();
			return c.json( { themes: outcome.config.themes.map( Routes._themeResponse ) } );
		} );

		// PUT /api/settings
		app.put( '/api/settings', async ( c: Context ) => {
			const body: Record<string, unknown> = await Routes._body( c );
			// Bands and themes have their own save flows
			if( undefined !== body.bands || undefined !== body.themes ) {
				return c.json( { error: 'Settings must not contain bands or themes' }, 400 );
			}
			// One transaction: the merge runs against the config current at
			// execution time, preserving bands, themes, and names saved while
			// this request was in flight.
			const outcome: ConfigPatchResult = await deps.configStore.transact( ( current: Config ): ConfigPatchResult => {
				const errors: string[] = [];
				const candidate: Record<string, unknown> = { ...current, ...body };
				candidate.listen = Routes._merged( current.listen, body.listen );
				// streamListen: object sets it, null clears it, absent leaves it
				if( null === body.streamListen ) {
					delete candidate.streamListen;
				} else if( undefined !== body.streamListen ) {
					candidate.streamListen = Routes._merged( current.streamListen, body.streamListen );
				}
				const audio: unknown = Routes._merged( current.audio, body.audio );
				if( Routes._isPlainObject( body.audio ) && undefined === body.audio.apiKey && Routes._isPlainObject( audio ) ) {
					audio.apiKey = Routes._apiKeyFor( undefined, String( audio.url ), current.audio );
				}
				candidate.audio = audio;
				const generation: unknown = Routes._merged( current.generation, body.generation );
				if( Routes._isPlainObject( generation ) ) {
					for( const member of [ 'quality', 'inferenceSteps' ].filter( ( name: string ): boolean => '' === generation[ name ] ) ) {
						delete generation[ member ];
					}
				}
				candidate.generation = generation;
				if( Routes._isPlainObject( body.text ) && Array.isArray( body.text.services ) ) {
					candidate.text = Routes._mergeText( body.text, body.text.services, current.text, errors );
				}
				return 0 < errors.length ? { errors } : { config: candidate as unknown as Config };
			} );

			if( 'errors' in outcome ) {
				return c.json( { errors: outcome.errors }, 400 );
			}
			if( body.text ) {
				// The persisted text config is authoritative: rebuild
				// or drop the shared client at this mutation boundary.
				Shared.applyConfig( deps.configStore );
			}
			if( body.audio ) {
				deps.generator.clearAudioError();
			}
			return c.json( {
				stationName: outcome.config.stationName,
				listen: outcome.config.listen,
				streamListen: outcome.config.streamListen,
				audio: Routes._withoutKey( outcome.config.audio ),
				text: Routes._textResponse( outcome.config.text ),
				generation: outcome.config.generation
			} );
		} );

		// POST /api/text/models
		app.post( '/api/text/models', async ( c: Context ) => {
			let returnValue: Response;
			const request: TextRequest | { error: string } = await Routes._textRequest( c, deps.configStore.config.text );
			if( 'error' in request ) {
				returnValue = c.json( request, 400 );
			} else {
				const result: ModelDiscoveryResult = await Discovery.models( deps.fetchImpl, request.target, deps.discoveryTimeoutMs ?? 8000, c.req.raw.signal );
				returnValue = Routes._modelsReply( c, result );
			}
			return returnValue;
		} );

		// POST /api/audio/models
		app.post( '/api/audio/models', async ( c: Context ) => {
			let returnValue: Response;
			const body: Record<string, unknown> = await Routes._body( c );
			const base: Undefinedable<string> = Discovery.base( body.url );
			if( !base ) {
				returnValue = c.json( { error: 'Invalid audio endpoint URL' }, 400 );
			} else {
				// An audio.cpp server takes the key as an OpenAI compatible one does
				const target: DiscoveryTarget = { type: 'openai', base: base, apiKey: Routes._apiKeyFor( body.apiKey, base, deps.configStore.config.audio ).trim() };
				const result: ListResult<{ id: string }> = await Discovery.list( deps.fetchImpl, target, AudioCppClient.modelsPath, AudioCppClient.offered, deps.discoveryTimeoutMs ?? 8000, c.req.raw.signal );
				returnValue = Routes._modelsReply( c, result );
			}
			return returnValue;
		} );

		// POST /api/text/levels
		app.post( '/api/text/levels', async ( c: Context ) => {
			let returnValue: Response;
			const request: TextRequest | { error: string } = await Routes._textRequest( c, deps.configStore.config.text );
			if( 'error' in request ) {
				returnValue = c.json( request, 400 );
			} else {
				const model: string = 'string' === typeof request.body.model ? request.body.model.trim() : '';
				if( '' === model ) {
					returnValue = c.json( { error: 'Invalid levels request' }, 400 );
				} else {
					const levels: Levels = await Discovery.levels( deps.fetchImpl, request.target, model, deps.discoveryTimeoutMs ?? 8000, c.req.raw.signal );
					returnValue = c.json( levels );
				}
			}
			return returnValue;
		} );

		// POST /api/reset
		app.post( '/api/reset', async ( c: Context ) => {
			const body: Record<string, unknown> = await Routes._body( c );
			const count: number = Object.keys( body ).length;
			const { band, theme } = body;
			// {} resets all; { band } one band; { band, theme } one series
			if( 0 === count ) {
				await deps.stateStore.reset();
			} else if( 'string' === typeof band && ( 1 === count || ( 2 === count && 'string' === typeof theme ) ) ) {
				if( !deps.configStore.entryForBandKey( band ) ) {
					return c.json( { error: 'Unknown bandKey' }, 400 );
				}
				if( 'string' === typeof theme ) {
					await deps.stateStore.resetSlot( band, Keys.themeKey( theme ) );
				} else {
					await deps.stateStore.reset( band );
				}
			} else {
				return c.json( { error: 'Invalid reset request' }, 400 );
			}
			return new Response( null, { status: 204 } );
		} );

		// POST /api/totalplays/reset
		app.post( '/api/totalplays/reset', async () => {
			await deps.stateStore.resetTotalPlays();
			return new Response( null, { status: 204 } );
		} );

		// POST /api/next
		app.post( '/api/next', async ( c: Context ) => {
			const body: Record<string, unknown> = await Routes._body( c );
			const count: number = Object.keys( body ).length;
			const { band, theme } = body;
			// {} clears the override; { band, theme } sets it to an enabled slot
			if( 0 === count ) {
				await deps.stateStore.clearNext();
			} else if( 2 === count && 'string' === typeof band && 'string' === typeof theme ) {
				const themeKey: string = Keys.themeKey( theme );
				const matching: Undefinedable<ThemeSlot> = Scheduler.activeSlots( deps.configStore.config ).find( Routes._isSlot( band, themeKey ) );
				if( !matching || !deps.configStore.entryForBandKey( band ) ) {
					return c.json( { error: 'Unknown or disabled band/theme pair' }, 400 );
				}
				await deps.stateStore.setNext( band, themeKey );
			} else {
				return c.json( { error: 'Invalid next request' }, 400 );
			}
			return new Response( null, { status: 204 } );
		} );

		// GET /api/status
		app.get( '/api/status', async ( c: Context ) => {
			const readyCount: number = await deps.generator.readyCount();
			const config: Config = deps.configStore.config;

			const current: Undefinedable<NowPlaying> = deps.broadcaster.current;
			const activeSlots: ThemeSlot[] = Scheduler.activeSlots( config );
			const override: Undefinedable<NextOverride> = deps.stateStore.getNext();
			let nextSlot: Undefinedable<ThemeSlot>;
			if( override ) {
				nextSlot = activeSlots.find( Routes._isSlot( override.bandKey, override.themeKey ) );
			}
			if( !nextSlot && 0 < activeSlots.length ) {
				const currentIndex: number = current ? activeSlots.findIndex( Routes._isSlot( current.bandKey, current.themeKey ) ) : -1;
				const index: number = -1 === currentIndex ? Scheduler.startAfterCursor( config, activeSlots, deps.stateStore.getCursor() ) : currentIndex + 1;
				nextSlot = activeSlots[ index % activeSlots.length ];
			}

			const counts = config.bands.map( ( band: Band ) => ( {
				bandKey: band.id,
				style: band.style,
				name: band.name,
				language: band.language,
				slots: config.themes.filter( ( theme: Theme ): boolean => theme.band === band.id ).map( ( theme: Theme ) => {
					const themeKey: string = Keys.themeKey( theme.prompt );
					const next: boolean = !!nextSlot && Routes._isSlot( band.id, themeKey )( nextSlot );
					return {
						name: theme.prompt?.trim() ? theme.prompt : '[instrumental]',
						plays: deps.stateStore.slotPlays( band.id, themeKey ),
						enabled: theme.enabled,
						live: !!current && current.bandKey === band.id && current.themeKey === themeKey,
						next: next,
						nextForced: next && !!override && override.bandKey === band.id && override.themeKey === themeKey
					};
				} )
			} ) );

			return c.json( {
				onAir: deps.broadcaster.onAir,
				listeners: deps.broadcaster.listeners,
				current: deps.broadcaster.current,
				readyCount,
				generating: deps.generator.generating,
				audioError: deps.generator.audioError,
				themeErrors: deps.generator.themeErrors,
				totalPlays: deps.stateStore.totalPlays,
				textApi: deps.llm()?.resolvedApi,
				textService: Shared.instance.textService,
				textErrors: Shared.instance.textErrors,
				counts
			} );
		} );

		// GET /stream (omitted here when a dedicated stream listener is configured)
		if( false !== deps.includeStream ) {
			Routes._registerStream( app, deps );
		}

		// Static assets from www (development fallback only; Nginx serves www in
		// production). Only the request path "/" is rewritten to index.html;
		// missing static files stay 404 rather than falling back to the index.
		app.get( '/', serveStatic( {
			root: deps.wwwDir,
			rewriteRequestPath: ( _requestPath: string ): string => '/index.html'
		} ) );
		app.use( '*', serveStatic( {
			root: deps.wwwDir
		} ) );

		Routes._installErrorHandler( app );

		return app;
	}

	private static _installErrorHandler( app: Hono ): void {
		app.onError( ( error: Error, c: Context ) => {
			// Explicit HTTPException: keep the official status and response body exactly.
			if( error instanceof HTTPException ) {
				return error.getResponse();
			}
			// Top-level catch for every unhandled route failure. Fixed category
			// only: never the error, its message, stack, or request values.
			Log.line( 'routes', 'unhandled request failure' );
			return c.json( { error: 'Internal server error' }, 500 );
		} );
	}

	/** The response of a model list request. */
	private static _modelsReply<T>( c: Context, result: ListResult<T> ): Response {
		let returnValue: Response;
		if( 'ok' === result.outcome ) {
			returnValue = c.json( { models: result.models } );
		} else if( 'timeout' === result.outcome ) {
			returnValue = c.json( { error: 'Model discovery timed out' }, 504 );
		} else {
			returnValue = c.json( { error: 'Model discovery failed' }, 502 );
		}
		return returnValue;
	}

	private static _isPlainObject( value: unknown ): value is Record<string, unknown> {
		return 'object' === typeof value && !!value && !Array.isArray( value );
	}

	/** The body of a request as a plain object; any other body ends the request. */
	private static async _body( c: Context ): Promise<Record<string, unknown>> {
		let body: unknown;
		try {
			body = await c.req.json();
		} catch( error: unknown ) {
			// invalid JSON: rejected below
		}
		if( !Routes._isPlainObject( body ) ) {
			throw new HTTPException( 400, { res: c.json( { error: 'Invalid request: expected a JSON object' }, 400 ) } );
		}
		return body;
	}

	private static _trimmed( value: unknown ): unknown {
		return 'string' === typeof value ? value.trim() : value;
	}

	/** A submitted section over the saved one; any other value is kept for validation to report. */
	private static _merged( saved: unknown, submitted: unknown ): unknown {
		let returnValue: unknown = saved;
		if( Routes._isPlainObject( submitted ) ) {
			returnValue = { ...saved as Undefinedable<Record<string, unknown>>, ...submitted };
		} else if( undefined !== submitted ) {
			returnValue = submitted;
		}
		return returnValue;
	}

	/** The theme to save from a submitted row; validation judges the values. */
	private static _themeRow( row: unknown ): unknown {
		let returnValue: unknown = row;
		if( Routes._isPlainObject( row ) ) {
			const { band, prompt, audioDuration, ...rest } = row;
			const text: unknown = Routes._trimmed( prompt );
			returnValue = {
				...rest,
				band: Routes._trimmed( band ),
				...( undefined !== text && '' !== text && { prompt: text } ),
				...( ![ undefined, '', 0 ].includes( audioDuration as Undefinedable<number> ) && { audioDuration } )
			};
		}
		return returnValue;
	}

	private static _bandResponse( band: Band ): BandResponse {
		const { id, ...members } = band;
		return { bandKey: id, ...members };
	}

	private static _themeResponse( theme: Theme ): ThemeResponse {
		return { ...theme, themeKey: Keys.themeKey( theme.prompt ) };
	}

	private static _isSlot( bandKey: string, themeKey: string ): ( slot: ThemeSlot ) => boolean {
		return ( slot: ThemeSlot ): boolean => slot.bandKey === bandKey && slot.themeKey === themeKey;
	}

	/**
	 * The service a discovery request is about: its type, address and key. An
	 * omitted key is the saved one of the service with the submitted id, for
	 * its own origin.
	 */
	private static async _textRequest( c: Context, text: TextConfig ): Promise<TextRequest | { error: string }> {
		let returnValue: TextRequest | { error: string };
		const body: Record<string, unknown> = await Routes._body( c );
		const type: Undefinedable<TextServiceType> = TextServices.types.find( ( known: TextServiceType ): boolean => known === body.type );
		if( !type ) {
			returnValue = { error: 'Invalid text service type' };
		} else {
			const base: Undefinedable<string> = Discovery.base( body.url );
			if( !base ) {
				returnValue = { error: 'Invalid text endpoint URL' };
			} else {
				const saved: Undefinedable<TextService> = text.services.find( ( service: TextService ): boolean => service.id === body.id );
				returnValue = { body: body, target: { type: type, base: base, apiKey: Routes._apiKeyFor( body.apiKey, base, Routes._savedEndpoint( saved ) ).trim() } };
			}
		}
		return returnValue;
	}

	/** The text section for a response: each service with a flag in place of its key. */
	private static _textResponse( text: TextConfig ): { active: string; services: Array<Omit<TextService, 'apiKey'> & { apiKeySet: boolean }> } {
		return { active: text.active, services: text.services.map( ( service: TextService ) => Routes._withoutKey( service ) ) };
	}

	/** The address and key saved for a service; empty when there is no service. */
	private static _savedEndpoint( service: Undefinedable<TextService> ): EndpointConfig {
		return service ? { url: TextServices.baseUrl( service ), apiKey: service.apiKey } : { url: '', apiKey: '' };
	}

	/**
	 * The text section to save from a submitted one. An omitted key (same
	 * origin) and temperature come from the saved service; an entry without an
	 * id is new. Values of the wrong type are kept for validation to report.
	 */
	private static _mergeText( text: Record<string, unknown>, rows: unknown[], current: TextConfig, errors: string[] ): { active: unknown; services: unknown[] } {
		const services: unknown[] = rows.map( ( row: unknown, index: number ): unknown => {
			let returnValue: unknown = row;
			if( Routes._isPlainObject( row ) ) {
				const isNew: boolean = undefined === row.id || '' === row.id;
				const saved: Undefinedable<TextService> = current.services.find( ( service: TextService ): boolean => service.id === row.id );
				if( !isNew && !saved && 'string' === typeof row.id ) {
					errors.push( `text.services[${ index }].id references an unknown service` );
				}
				const { reasoningEffort, sessionHeader, ...rest } = row;
				const url: string = TextServices.baseUrl( { url: 'string' === typeof row.url ? row.url : '' } );
				const level: unknown = Routes._trimmed( reasoningEffort );
				const temperature: unknown = undefined !== row.temperature ? row.temperature : saved?.temperature;
				returnValue = {
					...rest,
					id: isNew ? Keys.newId() : row.id,
					name: Routes._trimmed( row.name ),
					url: Routes._trimmed( row.url ),
					model: Routes._trimmed( row.model ),
					apiKey: undefined !== row.apiKey ? row.apiKey : Routes._apiKeyFor( undefined, url, Routes._savedEndpoint( saved ) ),
					...( undefined !== level && '' !== level && { reasoningEffort: level } ),
					...( undefined !== temperature && { temperature } ),
					...( undefined !== sessionHeader && false !== sessionHeader && { sessionHeader } )
				};
			}
			return returnValue;
		} );

		// A number is the position of an entry in the submitted list
		let active: unknown = text.active;
		if( 'number' === typeof active ) {
			const chosen: unknown = services[ active ];
			active = Routes._isPlainObject( chosen ) ? chosen.id : active;
		}
		const inUse: unknown = services.find( ( service: unknown ): boolean => Routes._isPlainObject( service ) && service.id === active );
		if( Routes._isPlainObject( inUse ) && '' === inUse.model ) {
			errors.push( 'The text service in use must have a model' );
		}

		return { active: active, services: services };
	}

	/** Endpoint settings for a response: a flag stands in for the API key. */
	private static _withoutKey<T extends { apiKey: string }>( endpoint: T ): Omit<T, 'apiKey'> & { apiKeySet: boolean } {
		const { apiKey, ...returnValue } = endpoint;
		return { ...returnValue, apiKeySet: '' !== apiKey };
	}

	/**
	 * The key to use with a url: the submitted one, or the saved one when the
	 * url has the origin the key was saved for. A saved key therefore only
	 * ever reaches its own server.
	 */
	private static _apiKeyFor( submitted: unknown, url: string, saved: EndpointConfig ): string {
		let returnValue: string = '';
		if( 'string' === typeof submitted ) {
			returnValue = submitted;
		} else if( url === saved.url || ( URL.canParse( url ) && URL.canParse( saved.url ) && new URL( url ).origin === new URL( saved.url ).origin ) ) {
			returnValue = saved.apiKey;
		}
		return returnValue;
	}

	private static _registerStream( app: Hono, deps: AppDeps ): void {
		app.get( '/stream', async ( c: Context ) => {
			const wantsIcy: Undefinedable<string> = c.req.header( 'icy-metadata' );
			const wantsIcyMeta: boolean = '1' === wantsIcy;
			const stationName: string = deps.configStore.config.stationName;

			let unsubscribe: Undefinedable<() => void>;
			let active: boolean = true;

			// Detach this listener once; optionally close the controller.
			const stop: ( controller: Undefinedable<ReadableStreamController<Uint8Array>> ) => void = ( controller: Undefinedable<ReadableStreamController<Uint8Array>> ): void => {
				if( active ) {
					active = false;
					if( unsubscribe ) {
						unsubscribe();
					}
					if( controller ) {
						try {
							controller.close();
						} catch( error: unknown ) {
							// The controller was already closed by the runtime.
						}
					}
				}
			};

			// Return a ReadableStream
			return c.newResponse(
				new ReadableStream( {
					start( controller: ReadableStreamController<Uint8Array> ): void {
						unsubscribe = deps.broadcaster.addListener( ( chunk: Buffer ) => {
							if( active ) {
								try {
									controller.enqueue( new Uint8Array( chunk ) );
								} catch( error: unknown ) {
									// The consumer disconnected mid-send; drop this listener.
									stop( undefined );
								}
							}
						}, wantsIcyMeta );

						// Handle abort (client closed the connection)
						if( c.req.raw.signal ) {
							c.req.raw.signal.addEventListener( 'abort', () => {
								stop( controller );
							} );
						}
					},
					cancel() {
						// The consumer cancelled the stream.
						stop( undefined );
					}
				} ),
				{
					headers: {
						'Content-Type': 'audio/mpeg',
						'Cache-Control': 'no-store',
						'icy-name': stationName,
						...( wantsIcyMeta && { 'icy-metaint': '16000' } )
					}
				}
			);
		} );
	}

	public static createStreamApp( deps: AppDeps ): Hono {
		const app: Hono = new Hono();
		Routes._registerStream( app, deps );
		Routes._installErrorHandler( app );
		return app;
	}
}
