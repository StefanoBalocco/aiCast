import { promises as fs } from 'node:fs';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { ConfigStore, type Config, type Band, type Theme } from './config.js';
import { type AudioApi, type TextEndpointConfig } from './keys.js';
import { type StateStore } from './state.js';
import { type Broadcaster } from './broadcaster.js';
import { type Generator } from './generator.js';
import { Keys } from './keys.js';
import { Scheduler, type ThemeSlot } from './scheduler.js';
import { html } from 'hono/html';
import { Log } from './log.js';
import type { Undefinedable } from './types.js';
import { LlmClient } from './llm.js';
import { AsyncQueue } from './queue.js';

export interface AppDeps {
	configStore: ConfigStore;
	stateStore: StateStore;
	broadcaster: Broadcaster;
	generator: Generator;
	fetchImpl: typeof fetch;
	publicDir: string;
	llmQueue: AsyncQueue;
	includeStream?: boolean;
}

export class Routes {
	public static createApp( deps: AppDeps ): Hono {
		const app: Hono = new Hono();

		// GET /api/config
		app.get( '/api/config', async ( c: Context ) => {
			const cfg: Config = deps.configStore.config;

			// Build response with derived keys
			const bandKeys: Map<number, string> = new Map();
			const responseBands: Array<{ bandKey: string; prompt: string; language?: string; bandName: string; comment: string }> = [];
			const cL1: number = cfg.bands.length;
			for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
				const band: Band = cfg.bands[ iL1 ];
				const bKey: string = Keys.bandKey( band.prompt, band.language );
				bandKeys.set( iL1, bKey );
				responseBands.push( {
					bandKey: bKey,
					prompt: band.prompt,
					language: band.language,
					bandName: band.bandName,
					comment: band.comment
				} );
			}

			// Build valid band key set for orphan detection
			const validBandKeys: Set<string> = new Set( responseBands.map( ( b: { bandKey: string; prompt: string; language?: string; bandName: string; comment: string } ) => b.bandKey ) );

			// Build themes with derived themeKey, dropping orphaned ones
			const responseThemes: Array<{ band: string; prompt?: string; themeKey: string; enabled: boolean; audioDuration?: number }> = [];
			const cL2: number = cfg.themes.length;
			for( let iL2: number = 0; iL2 < cL2; iL2++ ) {
				const theme: Theme = cfg.themes[ iL2 ];
				if( validBandKeys.has( theme.band ) ) {
					responseThemes.push( {
						band: theme.band,
						prompt: theme.prompt,
						themeKey: Keys.themeKey( theme.prompt ),
						enabled: theme.enabled,
						audioDuration: theme.audioDuration
					} );
				}
			}

			const returnValue: Record<string, unknown> = {
				...cfg,
				bands: responseBands,
				themes: responseThemes
			};

			return c.json( returnValue );
		} );

		// PUT /api/bands
		app.put( '/api/bands', async ( c: Context ) => {
			let returnValue: Response;
			const body: unknown = await c.req.json();
			const bodyObj: Record<string, unknown> = 'object' === typeof body && null !== body && !Array.isArray( body ) ? body as Record<string, unknown> : {};

			if( !Array.isArray( bodyObj.bands ) ) {
				returnValue = c.json( { error: 'Request must contain a bands array' }, 400 );
			} else {
				const inputBands: unknown[] = bodyObj.bands as unknown[];
				const config: Config = deps.configStore.config;
				const errors: string[] = [];

				// Compute new bandKeys, validate, and plan
				const computedKeys: string[] = [];
				const existingByName: Map<string, string> = new Map();
				// Build lookup of existing bands by their current key
				const existingByKey: Map<string, Band> = new Map();
				const cL1: number = config.bands.length;
				for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
					const band: Band = config.bands[ iL1 ];
					const bKey: string = Keys.bandKey( band.prompt, band.language );
					existingByKey.set( bKey, band );
					existingByName.set( band.prompt + '|' + band.language, band.bandName );
				}

				const newBands: Band[] = [];
				const oldToNewKey: Map<string, string> = new Map();
				const seenComputed: Set<string> = new Set();

				for( let iL1: number = 0; iL1 < inputBands.length; iL1++ ) {
					const raw: Record<string, unknown> = inputBands[ iL1 ] as Record<string, unknown>;

					// Trim and validate fields
					const prompt: string = 'string' === typeof raw.prompt ? raw.prompt.trim() : '';
					const language: string = 'string' === typeof raw.language ? raw.language.trim().toLowerCase() : '';
					const submittedBandKey: Undefinedable<string> = 'string' === typeof raw.bandKey && '' !== raw.bandKey.trim() ? raw.bandKey.trim() : undefined;
					const comment: string = 'string' === typeof raw.comment ? raw.comment.trim() : '';

					// bandName is never read from the client request; the server owns bandName lifecycle.

					if( 0 === prompt.length ) {
						errors.push( `bands[${ iL1 }].prompt must be a non-empty string` );
					}
					if( language && !/^[a-z]{2}$/.test( language ) ) {
						errors.push( `bands[${ iL1 }].language must be exactly 2 ISO 639-1 letters` );
					}

					if( 0 === errors.length ) {
						const computedKey: string = Keys.bandKey( prompt, language );
						computedKeys.push( computedKey );

						if( seenComputed.has( computedKey ) ) {
							errors.push( `Duplicate computed bandKey for bands[${ iL1 }]: prompt "${ prompt }", language "${ language }"` );
						}
						seenComputed.add( computedKey );

						// Determine bandName: reuse stored name if submittedBandKey exists and has non-empty name, else mark for generation
						let finalName: string = '';
						if( undefined !== submittedBandKey && existingByKey.has( submittedBandKey ) ) {
							const existing: Band = existingByKey.get( submittedBandKey )!;
							if( '' !== existing.bandName ) {
								finalName = existing.bandName;
							}
						}

						const band: Band = { prompt, bandName: finalName, comment };
						if( '' !== language ) {
							band.language = language;
						}
						newBands.push( band );

						// Track key remapping: if submittedBandKey differs from computedKey
						if( undefined !== submittedBandKey && submittedBandKey !== computedKey && existingByKey.has( submittedBandKey ) ) {
							oldToNewKey.set( submittedBandKey, computedKey );
						}
					}
				}

				if( 0 < errors.length ) {
					returnValue = c.json( { errors }, 400 );
				} else {
					// Generate missing band names via LLM
					let llmFailed: boolean = false;
					for( let iL1: number = 0; iL1 < newBands.length; iL1++ ) {
						const band: Band = newBands[ iL1 ];
						if( !band.bandName ) {
							try {
								const generatedName: string = await deps.llmQueue.run<string>( `bandName_putBands_${ iL1 }`, async () => {
									const llm: LlmClient = new LlmClient( config.text, deps.fetchImpl );
									return llm.bandName( band.prompt, band.language ?? Keys.defaultLanguage );
								} );
								band.bandName = generatedName;
							} catch( error: unknown ) {
								const msg: string = error instanceof Error ? error.message : String( error );
								Log.line( 'bands', `LLM name generation failed for "${ band.prompt }" (${ band.language }): ${ msg }` );
								llmFailed = true;
							}
						}
					}

					if( llmFailed ) {
						returnValue = c.json( { error: 'Band name generation failed' }, 500 );
					} else {
						// Persist: save new bands, remap themes
						const configToSave: Config = { ...config };
						configToSave.bands = newBands;

						// Remap themes: update band keys where old→new, drop themes for bands that no longer exist
						const validNewKeys: Set<string> = new Set( newBands.map( ( b: Band ) => Keys.bandKey( b.prompt, b.language ) ) );
						const remappedThemes: Theme[] = [];
						const cL2: number = config.themes.length;
						for( let iL2: number = 0; iL2 < cL2; iL2++ ) {
							const theme: Theme = config.themes[ iL2 ];
							let newBandKey: string = theme.band;

							// Apply remapping if this theme references a renamed band
							if( oldToNewKey.has( theme.band ) ) {
								newBandKey = oldToNewKey.get( theme.band )!;
							}

							if( validNewKeys.has( newBandKey ) ) {
								remappedThemes.push( { ...theme, band: newBandKey } );
							}
							// else: orphaned theme — drop it
						}
						configToSave.themes = remappedThemes;

						await deps.configStore.save( configToSave );

						// Return response with derived keys
						const responseBands: Array<{ bandKey: string; prompt: string; language?: string; bandName: string; comment: string }> = [];
						const cL3: number = newBands.length;
						for( let iL3: number = 0; iL3 < cL3; iL3++ ) {
							const band: Band = newBands[ iL3 ];
							responseBands.push( {
								bandKey: Keys.bandKey( band.prompt, band.language ),
								prompt: band.prompt,
								language: band.language,
								bandName: band.bandName,
								comment: band.comment
							} );
						}

						returnValue = c.json( { bands: responseBands } );
					}
				}
			}

			return returnValue;
		} );

		// PUT /api/themes
		app.put( '/api/themes', async ( c: Context ) => {
			let returnValue: Response;
			const body: unknown = await c.req.json();
			const bodyObj: Record<string, unknown> = 'object' === typeof body && null !== body && !Array.isArray( body ) ? body as Record<string, unknown> : {};

			if( !Array.isArray( bodyObj.themes ) ) {
				returnValue = c.json( { error: 'Request must contain a themes array' }, 400 );
			} else {
				const inputThemes: unknown[] = bodyObj.themes as unknown[];
				const config: Config = deps.configStore.config;
				const errors: string[] = [];

				// Build valid band key set from current config
				const validBandKeys: Set<string> = new Set();
				const cL1: number = config.bands.length;
				for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
					const band: Band = config.bands[ iL1 ];
					validBandKeys.add( Keys.bandKey( band.prompt, band.language ) );
				}

				const newThemes: Theme[] = [];

				for( let iL1: number = 0; iL1 < inputThemes.length; iL1++ ) {
					const raw: Record<string, unknown> = inputThemes[ iL1 ] as Record<string, unknown>;

					const band: string = 'string' === typeof raw.band ? raw.band.trim() : '';
					const prompt: Undefinedable<string> = 'string' === typeof raw.prompt ? raw.prompt.trim() : undefined;
					const enabled: boolean = 'boolean' === typeof raw.enabled ? raw.enabled : false;
					const audioDurationRaw: unknown = raw.audioDuration;
					let audioDuration: Undefinedable<number>;
					if( undefined !== audioDurationRaw && null !== audioDurationRaw && '' !== audioDurationRaw ) {
						const parsedDuration: number = Number( audioDurationRaw );
						if( Number.isInteger( parsedDuration ) && parsedDuration >= 10 && parsedDuration <= 600 ) {
							audioDuration = parsedDuration;
						} else {
							errors.push( `themes[${ iL1 }].audioDuration must be an integer between 10 and 600` );
						}
					}

					if( 0 === band.length ) {
						errors.push( `themes[${ iL1 }].band must be a non-empty string (bandKey)` );
					} else if( !validBandKeys.has( band ) ) {
						errors.push( `themes[${ iL1 }].band references unknown bandKey: "${ band }"` );
					}

					if( 0 === errors.length ) {
						const theme: Theme = { band, enabled };
						if( undefined !== prompt && '' !== prompt ) {
							theme.prompt = prompt;
						}
						if( undefined !== audioDuration ) {
							theme.audioDuration = audioDuration;
						}
						newThemes.push( theme );
					}
				}

				if( 0 < errors.length ) {
					returnValue = c.json( { errors }, 400 );
				} else {
					const configToSave: Config = { ...config, themes: newThemes };
					await deps.configStore.save( configToSave );

					// Return with derived themeKeys
					const responseThemes: Array<{ band: string; prompt?: string; themeKey: string; enabled: boolean; audioDuration?: number }> = [];
					const cL2: number = newThemes.length;
					for( let iL2: number = 0; iL2 < cL2; iL2++ ) {
						const theme: Theme = newThemes[ iL2 ];
						responseThemes.push( {
							band: theme.band,
							prompt: theme.prompt,
							themeKey: Keys.themeKey( theme.prompt ),
							enabled: theme.enabled,
							audioDuration: theme.audioDuration
						} );
					}

					returnValue = c.json( { themes: responseThemes } );
				}
			}

			return returnValue;
		} );

		// PUT /api/settings
		app.put( '/api/settings', async ( c: Context ) => {
			let returnValue: Response;
			const body: unknown = await c.req.json();
			const bodyObj: Record<string, unknown> = 'object' === typeof body && null !== body && !Array.isArray( body ) ? body as Record<string, unknown> : {};

			// Reject if bands or themes are present (separate save flows)
			if( undefined !== bodyObj.bands || undefined !== bodyObj.themes ) {
				returnValue = c.json( { error: 'Settings must not contain bands or themes' }, 400 );
			} else {
				const config: Config = deps.configStore.config;

				// Merge only scalar/object settings, preserving bands and themes
				const configToSave: Config = { ...config };
				if( undefined !== bodyObj.stationName && 'string' === typeof bodyObj.stationName ) {
					configToSave.stationName = bodyObj.stationName;
				}
				if( undefined !== bodyObj.dataDir && 'string' === typeof bodyObj.dataDir ) {
					configToSave.dataDir = bodyObj.dataDir;
				}
				if( undefined !== bodyObj.listen && 'object' === typeof bodyObj.listen && null !== bodyObj.listen ) {
					const listenRaw: Record<string, unknown> = bodyObj.listen as Record<string, unknown>;
					configToSave.listen = {
						host: 'string' === typeof listenRaw.host ? listenRaw.host : config.listen.host,
						port: 'number' === typeof listenRaw.port ? listenRaw.port : config.listen.port
					};
				}
				if( undefined !== bodyObj.audio && 'object' === typeof bodyObj.audio && null !== bodyObj.audio ) {
					const audioRaw: Record<string, unknown> = bodyObj.audio as Record<string, unknown>;
					configToSave.audio = {
						url: 'string' === typeof audioRaw.url ? audioRaw.url : config.audio.url,
						apiKey: 'string' === typeof audioRaw.apiKey ? audioRaw.apiKey : config.audio.apiKey,
						api: 'string' === typeof audioRaw.api && ( 'acestep' === audioRaw.api || 'acestep.cpp' === audioRaw.api ) ? audioRaw.api as AudioApi : config.audio.api
					};
				}
				if( undefined !== bodyObj.text && 'object' === typeof bodyObj.text && null !== bodyObj.text ) {
					const textRaw: Record<string, unknown> = bodyObj.text as Record<string, unknown>;
					const newText: TextEndpointConfig = {
						url: 'string' === typeof textRaw.url ? textRaw.url : config.text.url,
						apiKey: 'string' === typeof textRaw.apiKey ? textRaw.apiKey : config.text.apiKey,
						model: 'string' === typeof textRaw.model ? textRaw.model : config.text.model
					};
					if( undefined !== textRaw.temperature ) {
						newText.temperature = textRaw.temperature as number;
					}
					const reRaw: unknown = textRaw.reasoningEffort;
					if( 'string' === typeof reRaw ) {
						const trimmed: string = reRaw.trim();
						if( '' !== trimmed ) {
							newText.reasoningEffort = trimmed;
						}
					}
					configToSave.text = newText;
				}
				if( undefined !== bodyObj.generation && 'object' === typeof bodyObj.generation && null !== bodyObj.generation ) {
					const genRaw: Record<string, unknown> = bodyObj.generation as Record<string, unknown>;
					let quality: Undefinedable<number> = config.generation.quality;
					const qRaw: unknown = genRaw.quality;
					if( undefined !== qRaw ) {
						if( null === qRaw || '' === qRaw ) {
							quality = undefined;
						} else {
							quality = Number( qRaw );
						}
					}
					configToSave.generation = {
						audioDuration: 'number' === typeof genRaw.audioDuration ? genRaw.audioDuration : config.generation.audioDuration,
						inferenceSteps: 'number' === typeof genRaw.inferenceSteps ? genRaw.inferenceSteps : config.generation.inferenceSteps,
						quality: quality,
						lookahead: 'number' === typeof genRaw.lookahead ? genRaw.lookahead : config.generation.lookahead
					};
				}
				// streamListen: object sets it, null clears it, absent leaves it
				if( undefined !== bodyObj.streamListen ) {
					if( null === bodyObj.streamListen ) {
						delete configToSave.streamListen;
					} else if( 'object' === typeof bodyObj.streamListen ) {
						const slRaw: Record<string, unknown> = bodyObj.streamListen as Record<string, unknown>;
						configToSave.streamListen = {
							host: 'string' === typeof slRaw.host ? slRaw.host : ( config.streamListen?.host ?? '' ),
							port: 'number' === typeof slRaw.port ? slRaw.port : ( config.streamListen?.port ?? 0 )
						};
					}
				}

				// Validate the merged config
				const errors: string[] = ConfigStore.validate( configToSave );
				if( 0 < errors.length ) {
					returnValue = c.json( { errors }, 400 );
				} else {
					await deps.configStore.save( configToSave );
					returnValue = c.json( {
						stationName: configToSave.stationName,
						listen: configToSave.listen,
						streamListen: configToSave.streamListen,
						audio: configToSave.audio,
						text: configToSave.text,
						generation: configToSave.generation
					} );
				}
			}

			return returnValue;
		} );

		// POST /api/reset
		app.post( '/api/reset', async ( c: Context ) => {
			let returnValue: Response;
			const body: unknown = await c.req.json();

			// Only a plain empty object {} resets all; reject arrays, primitives, null, etc.
			if( null === body || 'object' !== typeof body || Array.isArray( body ) ) {
				returnValue = c.json( { error: 'Invalid reset request: expected a plain object' }, 400 );
			} else {
				const typed: Record<string, unknown> = body as Record<string, unknown>;

				// Only an exactly empty object resets all; reject anything with unexpected keys
				const keys: string[] = Object.keys( typed );
				if( 0 === keys.length ) {
					// {} — reset all
					await deps.stateStore.reset();
					returnValue = new Response( null, { status: 204 } );
				} else if( 1 === keys.length && 'string' === typeof typed.band && undefined === typed.theme ) {
					// { band } — reset all counters for that band
					const bKey: string = typed.band;
					// Validate band exists
					let found: boolean = false;
					const config: Config = deps.configStore.config;
					const cL1: number = config.bands.length;
					for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
						const band: Band = config.bands[ iL1 ];
						if( Keys.bandKey( band.prompt, band.language ) === bKey ) {
							found = true;
						}
					}
					if( found ) {
						await deps.stateStore.reset( bKey );
						returnValue = new Response( null, { status: 204 } );
					} else {
						returnValue = c.json( { error: 'Unknown bandKey' }, 400 );
					}
				} else if( 2 === keys.length && 'string' === typeof typed.band && 'string' === typeof typed.theme ) {
					// { band, theme } — reset specific series
					const bKey: string = typed.band;
					const tKey: string = Keys.themeKey( typed.theme );
					// Validate band exists
					let found: boolean = false;
					const config: Config = deps.configStore.config;
					const cL1: number = config.bands.length;
					for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
						const band: Band = config.bands[ iL1 ];
						if( Keys.bandKey( band.prompt, band.language ) === bKey ) {
							found = true;
						}
					}
					if( found ) {
						await deps.stateStore.resetSlot( bKey, tKey );
						returnValue = new Response( null, { status: 204 } );
					} else {
						returnValue = c.json( { error: 'Unknown bandKey' }, 400 );
					}
				} else if( undefined !== typed.theme && undefined === typed.band ) {
					// { theme } without band — 400
					returnValue = c.json( { error: 'theme without band is not allowed' }, 400 );
				} else {
					returnValue = c.json( { error: 'Invalid reset request' }, 400 );
				}
			}

			return returnValue;
		} );

		// POST /api/totalplays/reset
		app.post( '/api/totalplays/reset', async ( _c: Context ) => {
			await deps.stateStore.resetTotalPlays();
			return new Response( null, { status: 204 } );
		} );

		// GET /api/status
		app.get( '/api/status', async ( c: Context ) => {
			const readyCount: number = await deps.generator.readyCount();
			const config: Config = deps.configStore.config;

			const current = deps.broadcaster.current;
			const activeSlots: ThemeSlot[] = Scheduler.activeSlots( config );
			let nextSlot: Undefinedable<ThemeSlot>;
			if( null !== current ) {
				const curIdx: number = activeSlots.findIndex( ( slot: ThemeSlot ) => ( ( slot.bandKey === current.bandKey ) && ( slot.themeKey === current.themeKey ) ) );
				if( ( -1 !== curIdx ) && ( 1 < activeSlots.length ) ) {
					nextSlot = activeSlots[ ( curIdx + 1 ) % activeSlots.length ];
				}
			}

			const counts: Array<{ prompt: string; language?: string; bandName: string; slots: Array<{ name: string; plays: number; enabled: boolean; live: boolean; next: boolean }> }> = [];
			const cL1: number = config.bands.length;
			for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
				const band: Band = config.bands[ iL1 ];
				const bKey: string = Keys.bandKey( band.prompt, band.language );
				// Collect themes for this band in order
				const slots: Array<{ name: string; plays: number; enabled: boolean; live: boolean; next: boolean }> = [];
				const cL2: number = config.themes.length;
				for( let iL2: number = 0; iL2 < cL2; iL2++ ) {
					const theme: Theme = config.themes[ iL2 ];
					if( theme.band === bKey ) {
						const tKey: string = Keys.themeKey( theme.prompt );
						const displayName: string = ( undefined === theme.prompt || !theme.prompt.trim() ) ? '[instrumental]' : theme.prompt;
						slots.push( {
							name: displayName,
							plays: deps.stateStore.slotPlays( bKey, tKey ),
							enabled: theme.enabled,
							live: ( ( null !== current ) && ( current.bandKey === bKey ) && ( current.themeKey === tKey ) ),
							next: ( ( undefined !== nextSlot ) && ( nextSlot.bandKey === bKey ) && ( nextSlot.themeKey === tKey ) )
						} );
					}
				}
				counts.push( {
					prompt: band.prompt,
					language: band.language,
					bandName: band.bandName,
					slots: slots
				} );
			}

			return c.json( {
				onAir: deps.broadcaster.onAir,
				listeners: deps.broadcaster.listeners,
				current: deps.broadcaster.current,
				readyCount,
				generating: deps.generator.generating,
				totalPlays: deps.stateStore.totalPlays,
				counts
			} );
		} );

		// GET /stream (omitted here when a dedicated stream listener is configured)
		if( false !== deps.includeStream ) {
			Routes._registerStream( app, deps );
		}

		// GET / (panel)
		app.get( '/', async ( c: Context ) => {
			let scriptVersion: string = '0';
			try {
				const stat: { mtimeMs: number } = await fs.stat( path.join( deps.publicDir, 'panel.js' ) );
				scriptVersion = String( Math.floor( stat.mtimeMs ) );
			} catch( error: unknown ) {
				scriptVersion = '0';
			}
			const stationName: string = deps.configStore.config.stationName;
			return c.html( String( html`
<!DOCTYPE html>
<html data-theme="dark" lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<link rel="icon" href="data:,">
	<title>${ stationName } – aiCast</title>
	<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@picocss/pico@2/css/pico.min.css">
	<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Source+Code+Pro:wght@400;700&display=swap">
	<link rel="stylesheet" href="/public/aicast.css">
</head>
<body>
	<main id="app"></main>
	<template id="tpl">
		<!-- Status strip -->
		<section>
			<div class="status-strip">
				<div>
					<span class="lamp" data-tdal-attributes="class STRING:lamp{?status/onAir} on{/status/onAir}"></span>
					<span data-tdal-content="status/listeners | STRING:0"></span>
				</div>
				<div>
					<span data-tdal-content="status/current/bandName | STRING:—"></span>
					<span>—</span>
					<span data-tdal-content="status/current/title | STRING:—"></span>
					<span data-tdal-content="status/current/index | STRING:—"></span>
				</div>
				<div data-tdal-condition="status">
					<progress data-tdal-attributes="value status/readyCount ;; max config/generation/lookahead"></progress>
				</div>
				<div data-tdal-condition="status/generating">
					<span class="spinner"></span>
				</div>
				<div>
					Songs played: <span data-tdal-content="status/totalPlays | STRING:0"></span>
					<button data-action="resetTotalPlays" title="Reset songs played">↻</button>
				</div>
				<div>
					<a data-tdal-attributes="href streamUrl" data-tdal-content="streamUrl"></a>
					<button data-action="copyStream">Copy</button>
				</div>
			</div>
		</section>

		<!-- Error area -->
		<div data-tdal-condition="errors">
			<p>Validation errors:</p>
			<ul>
				<li data-tdal-repeat="err errors" data-tdal-content="err"></li>
			</ul>
		</div>

		<!-- Themes -->
		<section data-tdal-condition="config">
			<details data-section="themes" data-tdal-attributes="open? themesOpen">
				<summary>Themes</summary>
				<div class="section-body">
					<div data-tdal-condition="savingThemes" class="save-overlay"></div>
					<table>
						<thead>
							<tr>
								<th></th>
								<th>Band</th>
								<th>Theme</th>
								<th>Length (s)</th>
								<th>Enabled</th>
								<th>Plays</th>
								<th></th>
							</tr>
						</thead>
						<tbody data-collection="themes">
							<tr data-tdal-repeat="row config/themes" data-tdal-attributes="data-idx REPEAT/row/index ;; data-row-index REPEAT/row/index">
								<td class="drag-handle" data-drag-handle draggable="true">⠿</td>
								<td>
									<select data-field="band">
										<option data-tdal-repeat="opt row/options" data-tdal-attributes="value opt/value ;; selected? opt/selected" data-tdal-content="opt/label"></option>
									</select>
								</td>
								<td>
									<textarea data-field="prompt" data-tdal-content="row/prompt" placeholder="empty = instrumental"></textarea>
								</td>
								<td>
									<input type="number" data-field="audioDuration" data-tdal-attributes="value row/audioDuration ;; placeholder row/audioDurationPlaceholder" min="10" max="600">
								</td>
								<td>
									<button data-action="toggleTheme">
										<span data-tdal-condition="row/enabled">On</span>
										<span data-tdal-condition="!row/enabled">Off</span>
									</button>
								</td>
								<td data-tdal-content="row/plays"></td>
								<td class="theme-actions">
									<span class="ribbon ribbon-live" data-tdal-condition="row/ribbonLive"><span>live now</span></span>
									<span class="ribbon ribbon-next" data-tdal-condition="row/ribbonNext"><span>next</span></span>
									<button data-action="resetTheme" title="Reset play counter">↻</button>
									<button data-action="removeTheme">✕</button>
								</td>
							</tr>
						</tbody>
					</table>
					<button data-action="addTheme">Add entry</button>
					<button data-action="resetAll">Reset all plays</button>
					<button class="save" data-action="saveThemes" data-tdal-attributes="disabled? savingThemes">Save Themes</button>
					<span data-tdal-condition="savingThemes" class="spinner"></span>
				</div>
			</details>
		</section>

		<!-- Bands -->
		<section data-tdal-condition="config">
			<details data-section="bands" data-tdal-attributes="open? bandsOpen">
				<summary>Bands</summary>
				<div class="section-body">
					<div data-tdal-condition="savingBands" class="save-overlay"></div>
					<table>
						<thead>
							<tr>
								<th>Genre / Prompt</th>
								<th>Language</th>
								<th>Band Name</th>
								<th>Comment</th>
								<th></th>
							</tr>
						</thead>
						<tbody data-collection="bands">
							<tr data-tdal-repeat="entry config/bands" data-tdal-attributes="data-idx REPEAT/entry/index ;; class STRING:band-new{?entry/isNew} {/entry/isNew}">
								<td><textarea data-field="prompt" data-tdal-content="entry/prompt" placeholder="Music description"></textarea></td>
								<td><input type="text" data-field="language" data-tdal-attributes="value entry/language" size="5" placeholder="en"></td>
							<td>
								<span data-tdal-content="entry/bandName | STRING:—"></span>
							</td>
								<td><input type="text" data-field="comment" data-tdal-attributes="value entry/comment" placeholder="Notes (optional)"></td>
								<td>
									<button data-action="removeBand">✕</button>
								</td>
							</tr>
						</tbody>
					</table>
					<button data-action="addBand">Add entry</button>
					<button class="save" data-action="saveBands" data-tdal-attributes="disabled? savingBands">Save Bands</button>
					<span data-tdal-condition="savingBands" class="spinner"></span>
				</div>
			</details>
		</section>

		<!-- Endpoints -->
		<section data-tdal-condition="config">
			<details data-section="endpoints" data-tdal-attributes="open? endpointsOpen">
				<summary>Endpoints</summary>
				<div class="section-body">
					<div data-tdal-condition="savingSettings" class="save-overlay"></div>
					<div class="endpoint-group">
						<label>Audio URL: <input type="text" data-path="config/audio/url" data-tdal-attributes="value config/audio/url"></label>
						<label>API Key: <input type="password" data-path="config/audio/apiKey" data-tdal-attributes="value config/audio/apiKey"></label>
						<label>API:
							<select data-path="config/audio/api">
								<option value="acestep">acestep</option>
								<option value="acestep.cpp">acestep.cpp</option>
							</select>
						</label>
					</div>
					<div class="endpoint-group">
						<label>Text URL: <input type="text" data-path="config/text/url" data-tdal-attributes="value config/text/url"></label>
						<label>API Key: <input type="password" data-path="config/text/apiKey" data-tdal-attributes="value config/text/apiKey"></label>
						<label>Model: <input type="text" data-path="config/text/model" data-tdal-attributes="value config/text/model"></label>
						<label>Reasoning effort: <input type="text" data-path="config/text/reasoningEffort" data-tdal-attributes="value config/text/reasoningEffort"></label>
					</div>
					<button class="save" data-action="saveSettings" data-tdal-attributes="disabled? savingSettings">Save Endpoints</button>
					<span data-tdal-condition="savingSettings" class="spinner"></span>
				</div>
			</details>
		</section>

		<!-- Generation & Station -->
		<section data-tdal-condition="config">
			<details data-section="generation" data-tdal-attributes="open? generationOpen">
				<summary>Generation &amp; Station</summary>
				<div class="section-body">
					<div data-tdal-condition="savingSettings" class="save-overlay"></div>
					<label>Track duration (s): <input type="number" data-path="config/generation/audioDuration" data-tdal-attributes="value config/generation/audioDuration" min="10" max="600"></label>
					<label>Steps: <input type="number" data-path="config/generation/inferenceSteps" data-tdal-attributes="value config/generation/inferenceSteps" min="1" max="200"></label>
					<label>Quality:
						<select data-path="config/generation/quality">
							<option value="">unset</option>
							<option value="0">0 (best)</option>
							<option value="1">1</option>
							<option value="2">2 (default)</option>
							<option value="3">3</option>
							<option value="4">4</option>
							<option value="5">5</option>
							<option value="6">6</option>
							<option value="7">7</option>
							<option value="8">8 (worst)</option>
						</select>
					</label>
					<label>Lookahead: <input type="number" data-path="config/generation/lookahead" data-tdal-attributes="value config/generation/lookahead" min="1"></label>
					<label>Station name: <input type="text" data-path="config/stationName" data-tdal-attributes="value config/stationName"></label>
					<label>Listen host: <input type="text" data-path="config/listen/host" data-tdal-attributes="value config/listen/host"></label>
					<label>Listen port: <input type="number" data-path="config/listen/port" data-tdal-attributes="value config/listen/port"></label>
					<small>⚠ Host and port require restart</small>
					<details data-section="stream" data-tdal-attributes="open? streamOpen">
						<summary>Dedicated stream listener</summary>
						<label>Stream host: <input type="text" data-path="streamHost" data-tdal-attributes="value streamHost" placeholder="empty = /stream on admin listener"></label>
						<label>Stream port: <input type="number" data-path="streamPort" data-tdal-attributes="value streamPort" min="1" max="65535"></label>
						<small>⚠ Requires restart. Set BOTH host and port to enable; leave empty to serve /stream on the admin listener.</small>
					</details>
					<button class="save" data-action="saveSettings" data-tdal-attributes="disabled? savingSettings">Save Settings</button>
					<span data-tdal-condition="savingSettings" class="spinner"></span>
				</div>
			</details>
		</section>
	</template>
	<script type="module" src="/public/panel.js?v=${ scriptVersion }"></script>
</body>
</html>
			` ) );
		} );

		// GET /public/*
		app.use( '/public/*', serveStatic( {
			root: deps.publicDir,
			rewriteRequestPath: ( requestPath: string ): string => requestPath.replace( /^\/public/, '' )
		} ) );

		return app;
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
					if( undefined !== unsubscribe ) {
						unsubscribe();
					}
					if( undefined !== controller ) {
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
		return app;
	}
}
