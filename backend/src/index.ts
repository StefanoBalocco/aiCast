import * as fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import type { Hono } from 'hono';
import { ConfigStore } from './config.js';
import { StateStore } from './state.js';
import { Library } from './library.js';
import { Generator } from './generator.js';
import { Broadcaster } from './broadcaster.js';
import type { NextSong, NowPlaying, SongProvider } from './broadcaster.js';
import { createSongProvider } from './provider.js';
import { Routes } from './routes.js';
import type { AppDeps } from './routes.js';
import { Shared } from './shared.js';
import type { Config, ListenConfig } from './keys.js';
import MP3Tag from 'mp3tag.js';
import type { MP3Tag as MP3TagClass } from 'mp3tag.js';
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

		// Shared LLM client, rebuilt whenever the configuration changes
		Shared.applyConfig( configStore );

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
		const buildSong: ( style: string, bKey: string, tKey: string, index: number ) => Promise<Undefinedable<NextSong>> = async ( style: string, bKey: string, tKey: string, index: number ): Promise<Undefinedable<NextSong>> => {
			let returnValue: Undefinedable<NextSong>;
			const filePath: string = library.pathFor( bKey, tKey, index, 'mp3' );
			try {
				const audioData: Buffer = await fs.readFile( filePath );
				// mp3tag.js ships CJS whose runtime default is the class, but its
				// ESM-style types type the default as the module namespace; cast
				// the value to the class constructor to reconcile the two.
				const mp3: MP3TagClass = new ( MP3Tag as unknown as typeof MP3TagClass )( audioData );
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
					audio: audioData,
					meta: {
						prompt: style,
						bandName: readArtist,
						title: readTitle,
						index: index,
						bandKey: bKey,
						themeKey: tKey,
						position: 0
					}
				};
			} catch( error: unknown ) {
				// A song that cannot be read counts as missing
			}
			return returnValue;
		};

		// Create the broadcast provider that syncs state. The generator is not
		// constructed yet: the kick closure defers access until first call.
		const provider: SongProvider = createSongProvider( {
			configStore,
			stateStore,
			generator: { kick: (): void => generator.kick() },
			buildSong
		} );

		// Create broadcaster
		const broadcaster: Broadcaster = new Broadcaster( {
			provider,
			// With no listeners left the kick ends the wait of the generator
			onListenersChange: () => generator.kick(),
			onSongStart: async ( meta: NowPlaying ) => {
				// Each changes memory at the call: the generator sees all three or none
				await Promise.all( [ stateStore.setLastPlayedIndex( meta.bandKey, meta.themeKey, meta.index ), stateStore.setCursor( meta.bandKey, meta.themeKey, meta.position ), stateStore.incrementTotalPlays() ] );
				generator.kick();
			}
		} );

		// Create generator
		const generator: Generator = new Generator( {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners: () => 0 < broadcaster.listeners,
			onSongReady: () => broadcaster.kick(),
			llm: () => Shared.instance.llm,
			llmQueue
		} );

		// Create and start HTTP server(s)
		const config: Config = configStore.config;
		const streamListen: Undefinedable<ListenConfig> = config.streamListen;
		const baseDeps: AppDeps = {
			configStore,
			stateStore,
			broadcaster,
			generator,
			fetchImpl: globalThis.fetch,
			llmQueue,
			llm: () => Shared.instance.llm,
			wwwDir: path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..', '..', 'www' )
		};
		const app: Hono = Routes.createApp( { ...baseDeps, includeStream: !streamListen } );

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
		if( streamListen ) {
			const streamApp: Hono = Routes.createStreamApp( baseDeps );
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
