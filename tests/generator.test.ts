import test from 'ava';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Generator, type GeneratorDeps } from '#dist/generator.js';
import { ConfigStore } from '#dist/config.js';
import { StateStore } from '#dist/state.js';
import { Library } from '#dist/library.js';
import { Mp3 } from '#dist/mp3.js';
import MP3Tag from 'mp3tag.js';
import { Keys } from '#dist/keys.js';
import type { Undefinedable } from '#dist/types.js';

test( 'Generator initializes without error', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-' ) );
	try {
		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		const library: Library = new Library( path.join( tempDir, 'library' ) );

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners: () => false,
			onSongReady: () => {}
		};

		const generator: Generator = new Generator( deps );
		t.is( generator.generating, false );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator.readyCount() returns 0 with empty library', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-' ) );
	try {
		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		const library: Library = new Library( path.join( tempDir, 'library' ) );

		await configStore.load();
		await stateStore.load();
		await fs.mkdir( path.join( tempDir, 'library' ), { recursive: true } );

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners: () => false,
			onSongReady: () => {}
		};

		const generator: Generator = new Generator( deps );
		const count: number = await generator.readyCount();
		t.is( count, 0 );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator.kick() returns immediately when already generating', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-' ) );
	try {
		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		const library: Library = new Library( path.join( tempDir, 'library' ) );

		await configStore.load();
		await stateStore.load();
		await fs.mkdir( path.join( tempDir, 'library' ), { recursive: true } );

		const sk = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		cfg.themes = [ { band: sk, prompt: 'rain', enabled: true } ];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		let listenersActive: boolean = true;
		let generationCanProceed: boolean = false;

		// Fake LlmClient that never returns
		const fakeLlmClient = {
			bandName: async () => 'Fake Band',
			song: async () => ({ title: 'Fake Song', lyrics: undefined })
		};

		// Fake AudioClient that waits for a signal before returning
		const fakeAudioClient = {
			generate: async () => {
				if( !generationCanProceed ) {
					await new Promise( resolve => {
						const interval = setInterval( () => {
							if( generationCanProceed ) {
								clearInterval( interval );
								resolve( undefined );
							}
						}, 1 );
					} );
				}
				return Buffer.from( [] );
			}
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners: () => listenersActive,
			onSongReady: () => {},
			sleep: async () => {},
			llmFactory: () => fakeLlmClient as never,
			audioFactory: () => fakeAudioClient as never
		};

		const generator: Generator = new Generator( deps );

		// First kick - starts the loop
		generator.kick();
		t.is( generator.generating, true );

		// Give the loop a moment to start
		await new Promise( resolve => setTimeout( resolve, 5 ) );

		// Second kick should return immediately (loop already running)
		generator.kick();
		t.is( generator.generating, true );

		// Allow generation to proceed
		generationCanProceed = true;

		// Wait a moment for the loop to process
		await new Promise( resolve => setTimeout( resolve, 10 ) );

		// Now deactivate listeners to stop the loop
		listenersActive = false;

		// Wait for the loop to stop
		await new Promise( resolve => {
			const interval = setInterval( () => {
				if( !generator.generating ) {
					clearInterval( interval );
					resolve( undefined );
				}
			}, 1 );
		} );

		t.is( generator.generating, false );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

// ── helpers for pipeline tests ────────────────────────────────────────────────

function makeValidMpegFrame(): Buffer {
	// MPEG1, Layer III, 160 kbps (index 5), 44100 Hz (index 0), no padding
	const byte2: number = ( 5 << 4 ) | ( 0 << 2 ) | ( 0 << 1 );
	const header: Buffer = Buffer.from( [ 0xff, 0xfb, byte2, 0x00 ] );
	// frame length = floor(144 * 160000 / 44100) = 522 bytes total
	const frameLen: number = Math.floor( ( 144 * 160 * 1000 ) / 44100 );
	return Buffer.concat( [ header, Buffer.alloc( frameLen - 4 ) ] );
}

function waitForIdle( generator: Generator ): Promise<void> {
	return new Promise<void>( ( resolve: () => void, reject: ( e: Error ) => void ) => {
		const deadline: number = Date.now() + 5000;
		const tick = (): void => {
			if( !generator.generating && !generator.audioQueue.running ) {
				resolve();
			} else if( Date.now() > deadline ) {
				reject( new Error( 'Generator did not become idle within 5 s' ) );
			} else {
				setTimeout( tick, 2 );
			}
		};
		tick();
	} );
}

// ── pipeline tests ────────────────────────────────────────────────────────────

test( 'Generator kick creates mp3 and txt with correct ID3 tags', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-pipe-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		cfg.themes = [
			{ band: sk, prompt: 'rain', enabled: true },
			{ band: sk, prompt: '', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		await stateStore.setLastPlayedIndex( sk, 'instrumental', 1 );

		const library: Library = new Library( libDir );

		const fakeLlm = {
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: undefined === theme ? undefined : '[verse]\nla'
			} )
		};

		// Backend returns ID3v2.4-prefixed MP3 with footer (simulates a real backend that embeds its own tags)
		const fakeAudio = {
			generate: async (): Promise<Buffer> => {
				// ID3v2.4 header: "ID3" + version 04 00 + flags 0x10 (footer) + synchsafe size 64
				const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x04, 0x00, 0x10, 0x00, 0x00, 0x00, 0x40 ] );
				const tagPayload: Buffer = Buffer.alloc( 64, 0x00 );
				const footer: Buffer = Buffer.alloc( 10, 0x00 );
				return Buffer.concat( [ id3Header, tagPayload, footer, makeValidMpegFrame() ] );
			}
		};

		let hasListenersCallCount: number = 0;
		const hasListeners = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 1;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async ( _ms: number ): Promise<void> => {},
			llmFactory: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );

		const sKey: string = Keys.bandKey( 'dark pop', 'en' );
		const rainKey: string = Keys.themeKey( 'rain' );
		const mp3Path: string = path.join( libDir, `${ sKey }_${ rainKey }_00001.mp3` );
		const txtPath: string = path.join( libDir, `${ sKey }_${ rainKey }_00001.txt` );

		// Wait for audio queue .then() to finalize file writes
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );
		const mp3Exists: boolean = await fs.access( mp3Path ).then( () => true, () => false );
		const txtExists: boolean = await fs.access( txtPath ).then( () => true, () => false );
		t.true( mp3Exists );
		t.true( txtExists );

		const mp3Data: Buffer = await fs.readFile( mp3Path );
		const mp3Tag: MP3Tag = new MP3Tag( mp3Data );
		mp3Tag.read( { id3v1: false, id3v2: true } );
		t.is( mp3Tag.tags.title, 'T' );
		t.is( mp3Tag.tags.artist, 'B' );
		const v2: Record<string, unknown> = mp3Tag.tags.v2 as Record<string, unknown>;
		const uslt: Array<{ text: string }> = v2.USLT as Array<{ text: string }>;
		t.true( Array.isArray( uslt ) );
		t.true( 0 < uslt.length );
		t.is( uslt[ 0 ].text, '[verse]\nla' );

		const comm: Array<{ text: string }> = v2.COMM as Array<{ text: string }>;
		t.true( Array.isArray( comm ) && 0 < comm.length );
		t.regex( comm[ 0 ].text, /^seed: \d+$/ );

		const tagLen: number = Mp3.audioDataOffset( mp3Data );
		t.true( 0 < tagLen );
		const remainder: Buffer = mp3Data.subarray( tagLen );
		t.false( 0x49 === remainder[ 0 ] && 0x44 === remainder[ 1 ] && 0x33 === remainder[ 2 ] );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator applies per-theme audioDuration and forwards seed and quality', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-dur-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: 'B', comment: '' } ];
		cfg.themes = [ { band: sk, prompt: 'rain', enabled: true, audioDuration: 90 } ];
		cfg.generation.lookahead = 1;
		cfg.generation.quality = 3;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();
		const library: Library = new Library( libDir );

		const fakeLlm = {
			bandName: async (): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: undefined === theme ? undefined : '[verse]\nla'
			} )
		};

		let captured: Undefinedable<{ audioDuration: Undefinedable<number>; seed: number; quality?: number }>;
		const fakeAudio = {
			generate: async ( req: { audioDuration: Undefinedable<number>; seed: number; quality?: number } ): Promise<Buffer> => {
				captured = { audioDuration: req.audioDuration, seed: req.seed, quality: req.quality };
				return makeValidMpegFrame();
			}
		};

		let hasListenersCallCount: number = 0;
		const hasListeners = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 1;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async (): Promise<void> => {},
			llmFactory: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};
		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );

		t.truthy( captured );
		t.is( captured?.audioDuration, 90 );
		t.is( captured?.quality, 3 );
		t.true( Number.isInteger( captured?.seed ?? -1 ) && ( captured?.seed ?? -1 ) >= 0 );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator calls bandName exactly once across two generations', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-band-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configPath: string = path.join( tempDir, 'config.json' );
		const sk: string = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		cfg.themes = [
			{ band: sk, prompt: 'rain', enabled: true },
			{ band: sk, prompt: '', enabled: true }
		];
		cfg.generation.lookahead = 2;
		await fs.writeFile( configPath, JSON.stringify( cfg ) );
		const configStore: ConfigStore = new ConfigStore( configPath );
		await configStore.load();

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		let bandNameCalls: number = 0;
		const fakeLlm = {
			bandName: async ( _p: string, _l: string ): Promise<string> => { bandNameCalls++; return 'B'; },
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: undefined === theme ? undefined : '[verse]\nla'
			} )
		};

		const fakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 2;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async ( _ms: number ): Promise<void> => {},
			llmFactory: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );

		t.is( bandNameCalls, 1 );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator with empty theme sends undefined lyrics and creates no txt', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-inst-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		cfg.themes = [
			{ band: sk, prompt: '', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		let capturedLyrics: Undefinedable<string> = 'UNSET' as unknown as undefined;
		let capturedDuration: Undefinedable<number> = 'UNSET' as unknown as undefined;
		const fakeLlm = {
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, _theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: undefined
			} )
		};

		const fakeAudio = {
			generate: async ( req: { lyrics: Undefinedable<string>; audioDuration: Undefinedable<number> } ): Promise<Buffer> => {
				capturedLyrics = req.lyrics;
				capturedDuration = req.audioDuration;
				return makeValidMpegFrame();
			}
		};

		let hasListenersCallCount: number = 0;
		const hasListeners = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 1;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async ( _ms: number ): Promise<void> => {},
			llmFactory: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );

		t.is( capturedLyrics, undefined );
		t.not( capturedDuration, null );
		t.not( capturedDuration, undefined );

		const sKey: string = Keys.bandKey( 'dark pop', 'en' );
		const mp3Path: string = path.join( libDir, `${ sKey }_instrumental_00001.mp3` );
		const txtPath: string = path.join( libDir, `${ sKey }_instrumental_00001.txt` );

		// Wait a tick for the audio queue's .then() handler to clear running state
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );
		const mp3Exists: boolean = await fs.access( mp3Path ).then( () => true, () => false );
		const txtExists: boolean = await fs.access( txtPath ).then( () => true, () => false );
		t.true( mp3Exists );
		t.false( txtExists );

		// Instrumental MP3 must not contain USLT lyrics
		const mp3Data: Buffer = await fs.readFile( mp3Path );
		const mp3Tag: MP3Tag = new MP3Tag( mp3Data );
		mp3Tag.read( { id3v1: false, id3v2: true } );
		const v2: Record<string, unknown> = mp3Tag.tags.v2 as Record<string, unknown>;
		t.true( undefined === v2.USLT || 0 === ( v2.USLT as Array<unknown> ).length );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator with lyric theme sends configured audioDuration', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-dur-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		cfg.themes = [
			{ band: sk, prompt: 'love', enabled: true }
		];
		cfg.generation.lookahead = 1;
		cfg.generation.audioDuration = 123;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		let capturedLyrics: Undefinedable<string> = 'UNSET' as unknown as undefined;
		let capturedDuration: Undefinedable<number> = 'UNSET' as unknown as undefined;
		const fakeLlm = {
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, _theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: 'la la la'
			} )
		};

		const fakeAudio = {
			generate: async ( req: { lyrics: Undefinedable<string>; audioDuration: Undefinedable<number> } ): Promise<Buffer> => {
				capturedLyrics = req.lyrics;
				capturedDuration = req.audioDuration;
				return makeValidMpegFrame();
			}
		};

		let hasListenersCallCount: number = 0;
		const hasListeners = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 1;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async ( _ms: number ): Promise<void> => {},
			llmFactory: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );

		t.is( capturedLyrics as Undefinedable<string>, 'la la la' );
		t.is( capturedDuration as Undefinedable<number>, 123 );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator picks first enabled slot in round-robin order', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-slot-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		const rainKey: string = Keys.themeKey( 'rain' );
		const loveKey: string = Keys.themeKey( 'love' );
		cfg.themes = [
			{ band: sk, prompt: 'rain', enabled: true },
			{ band: sk, prompt: 'love', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		const fakeLlm = {
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: undefined === theme ? undefined : '[verse]\nla'
			} )
		};

		const fakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 1;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async ( _ms: number ): Promise<void> => {},
			llmFactory: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );
		// Wait a tick for the audio queue's .then() handler to clear running state
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );

		const sKey: string = Keys.bandKey( 'dark pop', 'en' );
		const rainPath: string = path.join( libDir, `${ sKey }_${ rainKey }_00001.mp3` );
		const lovePath: string = path.join( libDir, `${ sKey }_${ loveKey }_00001.mp3` );

		// First enabled slot (rain) should be generated, not love
		const rainExists: boolean = await fs.access( rainPath ).then( () => true, () => false );
		const loveExists: boolean = await fs.access( lovePath ).then( () => true, () => false );
		t.true( rainExists );
		t.false( loveExists );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator fills the lookahead buffer in round-robin playback order', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-order-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: 'B', comment: '' } ];
		cfg.themes = [
			{ band: sk, prompt: 'a', enabled: true },
			{ band: sk, prompt: 'b', enabled: true },
			{ band: sk, prompt: 'c', enabled: true }
		];
		cfg.generation.lookahead = 3;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();
		const library: Library = new Library( libDir );

		const songThemes: Array<Undefinedable<string>> = [];
		const fakeLlm = {
			bandName: async (): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => {
				songThemes.push( theme );
				return { title: 'T', lyrics: '[verse]\nla' };
			}
		};
		const fakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 3;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async (): Promise<void> => {},
			llmFactory: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};
		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );

		t.deepEqual( songThemes, [ 'a', 'b', 'c' ] );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator survives when audio backend does not return MP3 and sets generating false', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-ogg-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		cfg.themes = [
			{ band: sk, prompt: 'rain', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		const fakeLlm = {
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: undefined === theme ? undefined : '[verse]\nla'
			} )
		};

		const fakeAudio = {
			generate: async (): Promise<Buffer> => Buffer.from( 'OggSdummycontent' )
		};

		let hasListenersCallCount: number = 0;
		const hasListeners = (): boolean => {
			hasListenersCallCount++;
			return 1 === hasListenersCallCount;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async ( _ms: number ): Promise<void> => {},
			llmFactory: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );

		t.is( generator.generating, false );

		const files: string[] = await fs.readdir( libDir );
		const mp3Files: string[] = files.filter( ( f: string ) => f.endsWith( '.mp3' ) );
		t.is( mp3Files.length, 0 );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator does not touch playback state (provider owns lastPlayedIndex and cursor)', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-noplay-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		cfg.themes = [
			{ band: sk, prompt: 'rain', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );
		const rainKey: string = Keys.themeKey( 'rain' );
		const playsBefore: number = stateStore.slotPlays( sk, rainKey );

		const fakeLlm = {
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: undefined === theme ? undefined : '[verse]\nla'
			} )
		};

		const fakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 1;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async ( _ms: number ): Promise<void> => {},
			llmFactory: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );
		// Wait a tick for the audio queue's .then() handler to clear running state
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );

		// The generator must not advance playback state.
		t.is( stateStore.slotPlays( sk, rainKey ), playsBefore );
		t.is( stateStore.getCursor(), undefined );

		// The freshly generated track must be servable from the pre-generation plays value.
		t.is( await library.nextReady( sk, rainKey, playsBefore ), 1 );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator normalizes CRLF and trims title/lyrics on txt write', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-norm-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = Keys.bandKey( 'dark pop', 'en' );
		const cfg = ConfigStore.defaultConfig();
		cfg.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		cfg.themes = [
			{ band: sk, prompt: 'rain', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		const fakeLlm = {
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: ' T\r\n ',
				lyrics: undefined === theme ? undefined : ' [verse]\r\nla\r '
			} )
		};

		const fakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 1;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async ( _ms: number ): Promise<void> => {},
			llmFactory: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );

		const sKey: string = Keys.bandKey( 'dark pop', 'en' );
		const rainKey: string = Keys.themeKey( 'rain' );
		const txtPath: string = path.join( libDir, `${ sKey }_${ rainKey }_00001.txt` );
		const mp3Path: string = path.join( libDir, `${ sKey }_${ rainKey }_00001.mp3` );

		// Wait for audio queue .then() to finalize file writes
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );

		const txtContent: string = await fs.readFile( txtPath, 'utf8' );
		t.is( txtContent, 'T\n\n[verse]\nla' );

		const mp3Data: Buffer = await fs.readFile( mp3Path );
		const mp3Tag: MP3Tag = new MP3Tag( mp3Data );
		mp3Tag.read( { id3v1: false, id3v2: true } );
		t.is( mp3Tag.tags.title, 'T' );
		const v2: Record<string, unknown> = mp3Tag.tags.v2 as Record<string, unknown>;
		const uslt: Array<{ text: string }> = v2.USLT as Array<{ text: string }>;
		t.true( Array.isArray( uslt ) );
		t.true( 0 < uslt.length );
		t.is( uslt[ 0 ].text, '[verse]\nla' );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );
