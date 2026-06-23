import * as fs from 'node:fs/promises';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { ConfigStore } from './config.js';
import { StateStore } from './state.js';
import { Library } from './library.js';
import { Generator } from './generator.js';
import { Broadcaster, type NextSong, type SongProvider } from './broadcaster.js';
import { Routes } from './routes.js';
import { Scheduler, type ThemeSlot } from './scheduler.js';
import { type Config, type Band, type ListenConfig } from './keys.js';
import MP3Tag from 'mp3tag.js';
import type { Undefinedable } from './types.js';
import { AsyncQueue } from './queue.js';

export class Daemon {
	public static configPathFromArgv( argv: readonly string[] ): string {
		let returnValue: string = './config.json';
		const cL1: number = argv.length;
		for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
			if( '--config' === argv[ iL1 ] ) {
				if( iL1 + 1 < cL1 ) {
					returnValue = argv[ iL1 + 1 ];
				} else {
					throw new Error( '--config requires a path argument' );
				}
			} else if( argv[ iL1 ].startsWith( '--config=' ) ) {
				const configPath: string = argv[ iL1 ].substring( '--config='.length );
				if( 0 !== configPath.length ) {
					returnValue = configPath;
				} else {
					throw new Error( '--config requires a path argument' );
				}
			}
		}
		return returnValue;
	}

	public static async main(): Promise<void> {
		const configPath: string = Daemon.configPathFromArgv( process.argv.slice( 2 ) );

		// The config file is the single configuration source; the data
		// directory (state + library) is resolved relative to it.
		const configStore: ConfigStore = new ConfigStore( configPath );
		await configStore.load();
		const dataDir: string = path.resolve( path.dirname( configPath ), configStore.config.dataDir );

		// Setup directories
		await fs.mkdir( path.join( dataDir, 'library' ), { recursive: true } );

		// Create the remaining stores
		const statePath: string = path.join( dataDir, 'state.json' );
		const stateStore: StateStore = new StateStore( statePath );
		const library: Library = new Library( path.join( dataDir, 'library' ) );
		await stateStore.load();

		// Shared LLM queue — used by both generator and /api/bands
		const llmQueue: AsyncQueue = new AsyncQueue();

		// Load a song file and read its embedded tags into NextSong metadata.
		const buildSong: ( prompt: string, bKey: string, tKey: string, index: number ) => Promise<Undefinedable<NextSong>> = async ( prompt: string, bKey: string, tKey: string, index: number ): Promise<Undefinedable<NextSong>> => {
			let returnValue: Undefinedable<NextSong>;
			const filePath: string = library.pathFor( bKey, tKey, index, 'mp3' );
			try {
				const audioData: Buffer = await fs.readFile( filePath );
				const mp3: MP3Tag = new MP3Tag( audioData );
				mp3.read( { id3v1: false, id3v2: true } );
				let readArtist: string = '';
				let readTitle: string = '';
				if( !mp3.error ) {
					if( mp3.tags.artist ) {
						readArtist = mp3.tags.artist;
					}
					if( mp3.tags.title ) {
						readTitle = mp3.tags.title;
					}
				}
				returnValue = {
					filePath: filePath,
					meta: {
						prompt: prompt,
						bandName: readArtist,
						title: readTitle,
						index: index,
						bandKey: bKey,
						themeKey: tKey,
						position: 0
					}
				};
			} catch( error: unknown ) {
				returnValue = undefined;
			}
			return returnValue;
		};

		// Create the broadcast provider that syncs state
		const provider: SongProvider = async () => {
			let returnValue: Undefinedable<NextSong>;
			const config: Config = configStore.config;
			const slots: ThemeSlot[] = Scheduler.activeSlots( config );

			if( 0 === slots.length ) {
				generator.kick();
			} else {
				// Scan from cursor position for a fresh track
				const cursor: Undefinedable<import('./state.js').PlayCursor> = stateStore.getCursor();
				const start: number = Scheduler.startAfterCursor( slots, cursor );

				let freshSlot: Undefinedable<ThemeSlot>;
				let freshIndex: number = 0;
				let freshPos: number = 0;
				const cL2: number = slots.length;
				for( let iL2: number = 0; iL2 < cL2; iL2++ ) {
					const pos: number = ( start + iL2 ) % slots.length;
					const slot: ThemeSlot = slots[ pos ];
					const plays: number = stateStore.slotPlays( slot.bandKey, slot.themeKey );
					const index: Undefinedable<number> = await library.nextReady( slot.bandKey, slot.themeKey, plays );
					if( undefined !== index && undefined === freshSlot ) {
						freshSlot = slot;
						freshIndex = index;
						freshPos = pos;
					}
				}

				if( undefined !== freshSlot ) {
					// Fresh track found: build song metadata but do NOT advance state yet.
					// State is advanced by onSongStart after the MP3 file is confirmed readable.
					const band: Undefinedable<Band> = configStore.entryForBandKey( freshSlot.bandKey );
					const bandPrompt: string = band ? band.prompt : '';
					const song: Undefinedable<NextSong> = await buildSong( bandPrompt, freshSlot.bandKey, freshSlot.themeKey, freshIndex );
					if( undefined !== song ) {
						song.meta.position = freshPos;
						returnValue = song;
					}
				}

				generator.kick();
			}

			return returnValue;
		};

		// Create broadcaster
		const broadcaster: Broadcaster = new Broadcaster( {
			provider,
			onListenersChange: ( count: number ) => {
				if( 0 < count ) {
					generator.kick();
				}
			},
			onSongStart: async ( meta: import('./broadcaster.js').NowPlaying ) => {
				// Advance playback state only after the file is confirmed readable
				await stateStore.setLastPlayedIndex( meta.bandKey, meta.themeKey, meta.index );
				await stateStore.setCursor( meta.bandKey, meta.themeKey, meta.position );
				await stateStore.incrementTotalPlays();
			}
		} );

		// Create generator
		const generator: Generator = new Generator( {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners: () => 0 < broadcaster.listeners,
			onSongReady: () => {
				// Provider already handles syncing; nothing to do here
			},
			llmQueue
		} );

		// Create and start HTTP server(s)
		const config: Config = configStore.config;
		const streamListen: Undefinedable<ListenConfig> = config.streamListen;
		const baseDeps = {
			configStore,
			stateStore,
			broadcaster,
			generator,
			fetchImpl: globalThis.fetch,
			llmQueue,
			publicDir: path.join( import.meta.dirname ?? '.', '..', 'public' )
		};
		const app: import('hono').Hono = Routes.createApp( { ...baseDeps, includeStream: undefined === streamListen } );

		// Handle graceful shutdown
		const handleShutdown: () => void = () => {
			console.log( 'Shutting down...' );
			process.exit( 0 );
		};

		process.on( 'SIGINT', handleShutdown );
		process.on( 'SIGTERM', handleShutdown );

		// Start admin server
		serve( {
			fetch: app.fetch,
			hostname: config.listen.host,
			port: config.listen.port
		} );
		console.log( `aiCast listening at http://${ config.listen.host }:${ config.listen.port }/` );

		// Start dedicated stream server when configured
		if( undefined !== streamListen ) {
			const streamApp: import('hono').Hono = Routes.createStreamApp( baseDeps );
			serve( {
				fetch: streamApp.fetch,
				hostname: streamListen.host,
				port: streamListen.port
			} );
			console.log( `aiCast stream listening at http://${ streamListen.host }:${ streamListen.port }/stream` );
		}

		console.log( `Data directory: ${ dataDir }` );
		console.log( `Bands: ${ config.bands.length }, themes: ${ config.themes.length }` );
	}
}

void Daemon.main().catch( ( error: Error ) => {
	console.error( 'Fatal error:', error );
	process.exit( 1 );
} );
