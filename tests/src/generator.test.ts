import test from 'ava';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Generator } from '#backend/generator.js';
import type { GeneratorDeps } from '#backend/generator.js';
import { ConfigStore } from '#backend/config.js';
import { StateStore } from '#backend/state.js';
import { Library } from '#backend/library.js';
import MP3Tag from 'mp3tag.js';
import { Keys } from '#backend/keys.js';
import type { Config } from '#backend/keys.js';
import type { Undefinedable } from '#backend/types.js';
import { Failure, Rejection } from '#backend/failure.js';
import { AceStepClient } from '#backend/acestep.js';
import type { AudioRequest } from '#backend/audio.js';
import { testBandId } from './fixtures.js';

// mp3tag.js ships CJS with ESM-style declarations; under NodeNext the default
// import types as the module namespace, so the constructor is narrowed here.
type MP3TagInstance = {
	read: ( options: { id3v1: boolean; id3v2: boolean } ) => void;
	tags: { artist?: string; title?: string; v2?: unknown };
};
const MP3TagCtor: new ( data: Buffer ) => MP3TagInstance = MP3Tag as unknown as new ( data: Buffer ) => MP3TagInstance;

type FakeLlm = {
	style: ( _d: string, _l: string ) => Promise<string>;
	bandName: ( _p: string, _l: string ) => Promise<string>;
	song: ( _p: string, _l: string, theme: Undefinedable<string> ) => Promise<{ title: string; lyrics: Undefinedable<string> }>;
};

type FakeAudio = {
	generate: ( req: { audioDuration: Undefinedable<number>; seed: number; quality?: number; lyrics: Undefinedable<string> } ) => Promise<Buffer>;
};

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
			onSongReady: () => {},
			llm: () => undefined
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
			onSongReady: () => {},
			llm: () => undefined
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

		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
		cfg.themes = [ { band: sk, prompt: 'rain', enabled: true } ];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		let listenersActive: boolean = true;
		let audioCalls: number = 0;

		// Fake Llm that supplies valid lyrical output
		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'Fake Style',
			bandName: async () => 'Fake Band',
			song: async () => ( { title: 'Fake Song', lyrics: '[verse]\nfake rain lyrics' } )
		};

		let resolveAudioStarted: ( value: void ) => void = () => {};
		const audioStarted: Promise<void> = new Promise<void>( ( resolve: ( value: void ) => void ) => { resolveAudioStarted = resolve; } );
		let resolveReleaseAudio: ( value: void ) => void = () => {};
		const releaseAudio: Promise<void> = new Promise<void>( ( resolve: ( value: void ) => void ) => { resolveReleaseAudio = resolve; } );

		// Fake AudioClient that reports when generation starts and holds until released
		const fakeAudioClient: FakeAudio = {
			generate: async (): Promise<Buffer> => {
				audioCalls = audioCalls + 1;
				resolveAudioStarted();
				await releaseAudio;
				return makeValidMpegFrame();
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
			llm: () => fakeLlm as never,
			audioFactory: () => fakeAudioClient as never
		};

		const generator: Generator = new Generator( deps );

		// First kick - starts the loop and the audio job
		generator.kick();
		await audioStarted;
		t.is( generator.generating, true );
		t.is( audioCalls, 1 );

		// Second kick while generating - must not schedule a second loop/job
		generator.kick();
		t.is( audioCalls, 1 );

		// Stop the loop and release the pending audio job
		listenersActive = false;
		resolveReleaseAudio();
		await waitForIdle( generator );
		t.is( generator.generating, false );
		t.is( audioCalls, 1 );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

// ── helpers for pipeline tests ────────────────────────────────────────────────

function makeValidMpegFrame(): Buffer {
	// MPEG1, Layer III, 160 kbps (index 10), 44100 Hz (index 0), no padding
	const byte2: number = ( 10 << 4 ) | ( 0 << 2 ) | ( 0 << 1 );
	const header: Buffer = Buffer.from( [ 0xff, 0xfb, byte2, 0x00 ] );
	// frame length = floor(144 * 160000 / 44100) = 522 bytes total
	const frameLen: number = Math.floor( ( 144 * 160 * 1000 ) / 44100 );
	return Buffer.concat( [ header, Buffer.alloc( frameLen - 4 ) ] );
}

function waitForIdle( generator: Generator ): Promise<void> {
	return new Promise<void>( ( resolve: () => void, reject: ( e: Error ) => void ) => {
		const deadline: number = Date.now() + 9000;
		const tick: () => void = (): void => {
			if( !generator.generating && !generator.audioQueue.running ) {
				resolve();
			} else if( Date.now() > deadline ) {
				reject( new Error( 'Generator did not become idle within 9 s' ) );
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
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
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

		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: theme ? '[verse]\nla' : undefined
			} )
		};

		// Backend returns ID3v2.4-prefixed MP3 with footer (simulates a real backend that embeds its own tags)
		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => {
				// ID3v2.4 header: "ID3" + version 04 00 + flags 0x10 (footer) + synchsafe size 64
				const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x04, 0x00, 0x10, 0x00, 0x00, 0x00, 0x40 ] );
				const tagPayload: Buffer = Buffer.alloc( 64, 0x00 );
				const footer: Buffer = Buffer.alloc( 10, 0x00 );
				return Buffer.concat( [ id3Header, tagPayload, footer, makeValidMpegFrame() ] );
			}
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );

		const sKey: string = testBandId( 'dark pop', 'en' );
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
		const mp3Tag: MP3TagInstance = new MP3TagCtor( mp3Data );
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

		t.true( 0x49 === mp3Data[ 0 ] && 0x44 === mp3Data[ 1 ] && 0x33 === mp3Data[ 2 ], 'the saved file must begin with an ID3v2 tag' );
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
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: 'B', description: '', language: 'en' } ];
		cfg.themes = [ { band: sk, prompt: 'rain', enabled: true, audioDuration: 90 } ];
		cfg.generation.lookahead = 1;
		cfg.generation.quality = 3;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();
		const library: Library = new Library( libDir );

		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async (): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: theme ? '[verse]\nla' : undefined
			} )
		};

		let captured: Undefinedable<{ audioDuration: Undefinedable<number>; seed: number; quality?: number }>;
		const fakeAudio: FakeAudio = {
			generate: async ( req: { audioDuration: Undefinedable<number>; seed: number; quality?: number } ): Promise<Buffer> => {
				captured = { audioDuration: req.audioDuration, seed: req.seed, quality: req.quality };
				return makeValidMpegFrame();
			}
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			sleep: async (): Promise<void> => {},
			llm: () => fakeLlm as never,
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
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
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
		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => { bandNameCalls++; return 'B'; },
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: theme ? '[verse]\nla' : undefined
			} )
		};

		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			sleep: async ( _ms: number ): Promise<void> => {},
			llm: () => fakeLlm as never,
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

test( 'Generator with empty theme sends [Instrumental] lyrics and saves the title as its txt', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-inst-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
		cfg.themes = [
			{ band: sk, prompt: '', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		let capturedLyrics: Undefinedable<string>;
		let capturedDuration: Undefinedable<number> = 'UNSET' as unknown as undefined;
		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, _theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: undefined
			} )
		};

		const fakeAudio: FakeAudio = {
			generate: async ( req: { lyrics: Undefinedable<string>; audioDuration: Undefinedable<number> } ): Promise<Buffer> => {
				capturedLyrics = req.lyrics;
				capturedDuration = req.audioDuration;
				return makeValidMpegFrame();
			}
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );

		t.is( capturedLyrics, '[Instrumental]' );
		t.not( capturedDuration, null );
		t.not( capturedDuration, undefined );

		const sKey: string = testBandId( 'dark pop', 'en' );
		const mp3Path: string = path.join( libDir, `${ sKey }_instrumental_00001.mp3` );
		const txtPath: string = path.join( libDir, `${ sKey }_instrumental_00001.txt` );

		// Wait a tick for the audio queue's .then() handler to clear running state
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );
		const mp3Exists: boolean = await fs.access( mp3Path ).then( () => true, () => false );
		t.true( mp3Exists );
		t.is( await fs.readFile( txtPath, 'utf8' ), 'T' );

		// Instrumental MP3 must not contain USLT lyrics
		const mp3Data: Buffer = await fs.readFile( mp3Path );
		const mp3Tag: MP3TagInstance = new MP3TagCtor( mp3Data );
		mp3Tag.read( { id3v1: false, id3v2: true } );
		const v2: Record<string, unknown> = mp3Tag.tags.v2 as Record<string, unknown>;
		t.falsy( ( v2.USLT as Undefinedable<unknown[]> )?.length );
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
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
		cfg.themes = [
			{ band: sk, prompt: 'love', enabled: true }
		];
		cfg.generation.lookahead = 1;
		cfg.generation.audioDuration = 123;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		let capturedLyrics: Undefinedable<string>;
		let capturedDuration: Undefinedable<number> = 'UNSET' as unknown as undefined;
		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, _theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: 'la la la'
			} )
		};

		const fakeAudio: FakeAudio = {
			generate: async ( req: { lyrics: Undefinedable<string>; audioDuration: Undefinedable<number> } ): Promise<Buffer> => {
				capturedLyrics = req.lyrics;
				capturedDuration = req.audioDuration;
				return makeValidMpegFrame();
			}
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => fakeLlm as never,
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
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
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

		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: theme ? '[verse]\nla' : undefined
			} )
		};

		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );
		// Wait a tick for the audio queue's .then() handler to clear running state
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );

		const sKey: string = testBandId( 'dark pop', 'en' );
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
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: 'B', description: '', language: 'en' } ];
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
		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async (): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => {
				songThemes.push( theme );
				return { title: 'T', lyrics: '[verse]\nla' };
			}
		};
		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 4;
		};

		const deps: GeneratorDeps = {
			configStore,
			stateStore,
			library,
			fetchImpl: globalThis.fetch,
			hasListeners,
			onSongReady: () => {},
			sleep: async (): Promise<void> => {},
			llm: () => fakeLlm as never,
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
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
		cfg.themes = [
			{ band: sk, prompt: 'rain', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: theme ? '[verse]\nla' : undefined
			} )
		};

		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => Buffer.from( 'OggSdummycontent' )
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => fakeLlm as never,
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

test( 'Generator rejects ID3-prefixed audio with no complete MPEG frame and writes nothing', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-id3garbage-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
		cfg.themes = [
			{ band: sk, prompt: 'rain', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: theme ? '[verse]\nla' : undefined
			} )
		};

		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => {
				// ID3v2.3 header + payload followed by trailing garbage: no
				// complete MPEG frame, so the sniff guard must reject it.
				const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40 ] );
				const tagPayload: Buffer = Buffer.alloc( 64, 0x00 );
				const garbage: Buffer = Buffer.concat( [ Buffer.from( 'TAG' ), Buffer.alloc( 125 ) ] );
				return Buffer.concat( [ id3Header, tagPayload, garbage ] );
			}
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => fakeLlm as never,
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

test( 'Generator rejects raw sync audio with no complete MPEG frame and writes nothing', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-rawsync-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
		cfg.themes = [
			{ band: sk, prompt: 'rain', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: theme ? '[verse]\nla' : undefined
			} )
		};

		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => Buffer.concat( [ Buffer.from( [ 0xff, 0xfb, 0x90, 0x00 ] ), Buffer.alloc( 500, 1 ) ] )
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => fakeLlm as never,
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
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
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

		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: theme ? '[verse]\nla' : undefined
			} )
		};

		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => fakeLlm as never,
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
		t.true( await library.has( sk, rainKey, playsBefore + 1, 'mp3' ) );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

test( 'Generator never overwrites a manual band name saved while the LLM name promise is deferred', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-race-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const configPath: string = path.join( tempDir, 'config.json' );
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: 'original desc', language: 'en' } ];
		cfg.themes = [ { band: sk, prompt: 'rain', enabled: true } ];
		cfg.generation.lookahead = 1;
		await fs.writeFile( configPath, JSON.stringify( cfg ) );
		const configStore: ConfigStore = new ConfigStore( configPath );
		await configStore.load();

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();
		const library: Library = new Library( libDir );

		let releaseName: ( name: string ) => void = () => {};
		const nameDeferred: Promise<string> = new Promise<string>( ( resolve: ( value: string ) => void ) => { releaseName = resolve; } );
		let bandNameCalls: number = 0;
		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => {
				bandNameCalls++;
				return nameDeferred;
			},
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: theme ? '[verse]\nla' : undefined
			} )
		};
		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};
		const generator: Generator = new Generator( deps );
		generator.kick();

		// Wait until the deferred bandName call is in flight, then land a manual
		// PUT /api/bands equivalent (a manual save with a name) while it is pending.
		const deadline: number = Date.now() + 9000;
		while( 0 === bandNameCalls && Date.now() < deadline ) {
			await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 2 ) );
		}
		t.is( bandNameCalls, 1 );

		const manual: Config = structuredClone( configStore.config );
		manual.bands[ 0 ].name = 'Manual Name';
		await configStore.save( manual );

		releaseName( 'LLM Name' );
		await waitForIdle( generator );
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );

		// The manual name wins in memory, on disk, and in the MP3 artist tag
		t.is( bandNameCalls, 1 );
		t.is( configStore.nameOf( sk ), 'Manual Name' );
		const onDisk: Config = JSON.parse( await fs.readFile( configPath, 'utf8' ) ) as Config;
		t.is( onDisk.bands[ 0 ].name, 'Manual Name' );
		t.is( onDisk.bands[ 0 ].style, 'dark pop' );
		t.is( onDisk.bands[ 0 ].description, 'original desc' );
		t.is( onDisk.bands[ 0 ].id, sk );

		const rainKey: string = Keys.themeKey( 'rain' );
		const mp3Path: string = path.join( libDir, `${ sk }_${ rainKey }_00001.mp3` );
		const mp3Data: Buffer = await fs.readFile( mp3Path );
		const mp3Tag: MP3TagInstance = new MP3TagCtor( mp3Data );
		mp3Tag.read( { id3v1: false, id3v2: true } );
		t.is( mp3Tag.tags.artist, 'Manual Name' );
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
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
		cfg.themes = [
			{ band: sk, prompt: 'rain', enabled: true }
		];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		const library: Library = new Library( libDir );

		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => 'B',
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: ' T\r\n ',
				lyrics: theme ? ' [verse]\r\nla\r ' : undefined
			} )
		};

		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => fakeLlm as never,
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );

		const sKey: string = testBandId( 'dark pop', 'en' );
		const rainKey: string = Keys.themeKey( 'rain' );
		const txtPath: string = path.join( libDir, `${ sKey }_${ rainKey }_00001.txt` );
		const mp3Path: string = path.join( libDir, `${ sKey }_${ rainKey }_00001.mp3` );

		// Wait for audio queue .then() to finalize file writes
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );

		const txtContent: string = await fs.readFile( txtPath, 'utf8' );
		t.is( txtContent, 'T\n\n[verse]\nla' );

		const mp3Data: Buffer = await fs.readFile( mp3Path );
		const mp3Tag: MP3TagInstance = new MP3TagCtor( mp3Data );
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

// ── log leakage contracts ──

test.serial( 'Generator logs no style, prompt, generated name, or error values and never console.errors the error', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-leak-' ) );
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );

		const secretStyle: string = 'distinct-style-secret';
		const secretPrompt: string = 'distinct-prompt-secret';
		const secretName: string = 'distinct-name-secret';
		const secretError: string = 'distinct-error-secret';

		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = testBandId( secretStyle, 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: secretStyle, name: '', description: '', language: 'en' } ];
		cfg.themes = [ { band: sk, prompt: secretPrompt, enabled: true } ];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();
		const library: Library = new Library( libDir );

		const fakeLlm: FakeLlm = {
			style: async ( _d: string, _l: string ): Promise<string> => 'B',
			bandName: async ( _p: string, _l: string ): Promise<string> => {
				throw new Error( secretError );
			},
			song: async ( _p: string, _l: string, _theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
				title: 'T',
				lyrics: undefined
			} )
		};
		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
			hasListenersCallCount++;
			return hasListenersCallCount <= 2;
		};

		const capturedLogs: string[] = [];
		const capturedErrors: string[] = [];
		const originalLog: typeof console.log = console.log;
		const originalError: typeof console.error = console.error;
		console.log = ( ...args: unknown[] ): void => {
			capturedLogs.push( args.map( ( a: unknown ) => String( a ) ).join( ' ' ) );
		};
		console.error = ( ...args: unknown[] ): void => {
			capturedErrors.push( args.map( ( a: unknown ) => String( a ) ).join( ' ' ) );
		};

		try {
			const deps: GeneratorDeps = {
				configStore,
				stateStore,
				library,
				fetchImpl: globalThis.fetch,
				hasListeners,
				onSongReady: () => {},
				sleep: async ( _ms: number ): Promise<void> => {},
				llm: () => fakeLlm as never,
				audioFactory: () => fakeAudio as never
			};
			const generator: Generator = new Generator( deps );
			generator.kick();
			await waitForIdle( generator );

			// console.error must never be used for generation failures
			t.is( capturedErrors.length, 0, `console.error was called: ${ capturedErrors.join( ' | ' ) }` );

			// Every log line must stay free of style, prompt, name, and error values
			for( const line of capturedLogs ) {
				t.false( line.includes( secretStyle ), `log line must not contain the style: ${ line }` );
				t.false( line.includes( secretPrompt ), `log line must not contain the prompt: ${ line }` );
				t.false( line.includes( secretName ), `log line must not contain the generated name: ${ line }` );
				t.false( line.includes( secretError ), `log line must not contain the error: ${ line }` );
			}

			// The safe static category line is present
			t.true( capturedLogs.some( ( line: string ) => line.includes( 'generation cycle failed' ) ), `expected the safe category log, got: ${ capturedLogs.join( ' | ' ) }` );
		} finally {
			console.log = originalLog;
			console.error = originalError;
		}
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

// Runs one generation cycle over a single themed band with the given audio
// client and returns every console.log line.
async function captureCycleLogs( audio: FakeAudio, prompt: string, llm: Undefinedable<FakeLlm> ): Promise<string[]> {
	const returnValue: string[] = [];
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-failure-' ) );
	const originalLog: typeof console.log = console.log;
	try {
		const libDir: string = path.join( tempDir, 'library' );
		await fs.mkdir( libDir );
		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const bandId: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: bandId, style: 'dark pop', name: 'Band', description: '', language: 'en' } ];
		cfg.themes = [ { band: bandId, prompt, enabled: true } ];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );
		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();

		let hasListenersCallCount: number = 0;
		console.log = ( ...args: unknown[] ): void => {
			returnValue.push( args.map( ( a: unknown ) => String( a ) ).join( ' ' ) );
		};
		const generator: Generator = new Generator( {
			configStore,
			stateStore,
			library: new Library( libDir ),
			fetchImpl: globalThis.fetch,
			hasListeners: (): boolean => {
				hasListenersCallCount++;
				return hasListenersCallCount <= 2;
			},
			onSongReady: () => {},
			sleep: async ( _ms: number ): Promise<void> => {},
			llm: () => llm as never,
			audioFactory: () => audio as never
		} );
		generator.kick();
		await waitForIdle( generator );
		await generator.audioQueue.run( 'drain', async (): Promise<void> => {} );
	} finally {
		console.log = originalLog;
		await fs.rm( tempDir, { recursive: true } );
	}
	return returnValue;
}

const failureLlm: FakeLlm = {
	style: async ( _d: string, _l: string ): Promise<string> => 'B',
	bandName: async ( _p: string, _l: string ): Promise<string> => 'Band',
	song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( {
		title: 'T',
		lyrics: theme ? '[Verse]\nline' : undefined
	} )
};

for( const prompt of [ 'rain', '' ] ) {
	const kind: string = '' === prompt ? 'instrumental' : 'lyrical';

	test.serial( `Generator logs why a ${ kind } audio job failed when the backend returns no MP3`, async ( t ) => {
		const logs: string[] = await captureCycleLogs( { generate: async (): Promise<Buffer> => Buffer.from( 'not audio at all' ) }, prompt, failureLlm );
		t.true( logs.some( ( line: string ) => line.includes( 'audio generation failed: Backend did not return MP3' ) ), logs.join( ' | ' ) );
	} );
}

test.serial( 'Generator logs the network error code of a failed audio job and keeps the raw message out', async ( t ) => {
	const cause: Error = Object.assign( new Error( 'connect ECONNREFUSED secret-host:8001' ), { code: 'ECONNREFUSED' } );
	const logs: string[] = await captureCycleLogs( {
		generate: async (): Promise<Buffer> => {
			throw new TypeError( 'fetch failed for secret-host', { cause } );
		}
	}, 'rain', failureLlm );
	t.true( logs.some( ( line: string ) => line.includes( 'audio generation failed: TypeError (ECONNREFUSED)' ) ), logs.join( ' | ' ) );
	t.false( logs.join( '\n' ).includes( 'secret-host' ) );
} );

test.serial( 'Generator logs why a generation cycle failed', async ( t ) => {
	const logs: string[] = await captureCycleLogs( { generate: async (): Promise<Buffer> => makeValidMpegFrame() }, 'rain', undefined );
	t.true( logs.some( ( line: string ) => line.includes( 'generation cycle failed: no enabled text service with a model' ) ), logs.join( ' | ' ) );
} );

// ── reuse of LLM results across audio attempts ──

interface ReuseRun {
	libDir: string;
	stem: string;
	songCalls: number;
	prompts: string[];
	pauses: number;
}

// Keeps a generator listening over a single theme while check runs. The LLM
// numbers its titles, so a reused title is recognizable in the audio prompts.
async function whileGenerating( options: { prompt: string; lookahead: number; saved?: string; generate: ( attempt: number ) => Promise<Buffer>; pause?: () => Promise<void> }, check: ( run: ReuseRun ) => Promise<void> ): Promise<void> {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-reuse-' ) );
	let listening: boolean = true;
	let generator: Undefinedable<Generator>;
	try {
		const bandId: string = testBandId( 'dark pop', 'en' );
		const run: ReuseRun = { libDir: path.join( tempDir, 'library' ), stem: `${ bandId }_${ Keys.themeKey( options.prompt ) }_`, songCalls: 0, prompts: [], pauses: 0 };
		await fs.mkdir( run.libDir );
		if( options.saved ) {
			await fs.writeFile( path.join( run.libDir, `${ run.stem }00001.txt` ), options.saved );
		}
		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: bandId, style: 'dark pop', name: 'Band', description: '', language: 'en' } ];
		cfg.themes = [ { band: bandId, prompt: options.prompt, enabled: true } ];
		cfg.generation.lookahead = options.lookahead;
		await configStore.save( cfg );
		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();
		const llm: FakeLlm = {
			...failureLlm,
			song: async ( _p: string, _l: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => {
				run.songCalls++;
				return { title: `Title ${ run.songCalls }`, lyrics: theme ? '[Verse]\nline' : undefined };
			}
		};
		generator = new Generator( {
			configStore,
			stateStore,
			library: new Library( run.libDir ),
			fetchImpl: globalThis.fetch,
			hasListeners: (): boolean => listening,
			onSongReady: () => {},
			sleep: async ( ms: number ): Promise<void> => {
				if( 30000 === ms ) {
					run.pauses++;
					await options.pause?.();
				}
				await new Promise<void>( ( resolve: () => void ) => setTimeout( resolve, 1 ) );
			},
			llm: () => llm as never,
			audioFactory: () => ( {
				generate: async ( request: { prompt: string } ): Promise<Buffer> => {
					run.prompts.push( request.prompt );
					return options.generate( run.prompts.length );
				}
			} ) as never
		} );
		generator.kick();
		await check( run );
	} finally {
		listening = false;
		if( generator ) {
			generator.kick();
			await waitForIdle( generator );
		}
		await fs.rm( tempDir, { recursive: true } );
	}
}

async function until( condition: () => boolean | Promise<boolean> ): Promise<void> {
	const deadline: number = Date.now() + 9000;
	while( !await condition() && Date.now() < deadline ) {
		await new Promise<void>( ( resolve: () => void ) => setTimeout( resolve, 2 ) );
	}
}

async function fileExists( file: string ): Promise<boolean> {
	return fs.access( file ).then( () => true, () => false );
}

for( const prompt of [ 'rain', '' ] ) {
	const kind: string = '' === prompt ? 'instrumental' : 'lyrical';

	test( `Generator asks the LLM once for a ${ kind } song and pauses after each failed audio attempt`, async ( t ) => {
		await whileGenerating( {
			prompt,
			lookahead: 1,
			generate: async ( attempt: number ): Promise<Buffer> => {
				if( attempt < 4 ) {
					throw new TypeError( 'fetch failed' );
				}
				return makeValidMpegFrame();
			}
		}, async ( run: ReuseRun ): Promise<void> => {
			await until( async () => fileExists( path.join( run.libDir, `${ run.stem }00001.mp3` ) ) );
			t.true( await fileExists( path.join( run.libDir, `${ run.stem }00001.mp3` ) ) );
			t.is( run.songCalls, 1 );
			t.deepEqual( run.prompts, Array( 4 ).fill( 'dark pop. Title: "Title 1"' ) );
			t.is( run.pauses, 3 );
		} );
	} );
}

test( 'Generator reuses an instrumental title saved by an earlier run', async ( t ) => {
	await whileGenerating( { prompt: '', lookahead: 1, saved: 'Saved title', generate: async (): Promise<Buffer> => makeValidMpegFrame() }, async ( run: ReuseRun ): Promise<void> => {
		await until( async () => fileExists( path.join( run.libDir, `${ run.stem }00001.mp3` ) ) );
		t.deepEqual( run.prompts, [ 'dark pop. Title: "Saved title"' ] );
		t.is( run.songCalls, 0 );
	} );
} );

for( const prompt of [ 'rain', '' ] ) {
	const kind: string = '' === prompt ? 'instrumental' : 'lyrical';

	test( `Generator prepares the next ${ kind } song while the audio queue pauses`, async ( t ) => {
		let resume: () => void = () => {};
		const held: Promise<void> = new Promise<void>( ( resolve: () => void ) => {
			resume = resolve;
		} );
		await whileGenerating( {
			prompt,
			lookahead: 2,
			generate: async ( attempt: number ): Promise<Buffer> => {
				if( 1 === attempt ) {
					throw new TypeError( 'fetch failed' );
				}
				return makeValidMpegFrame();
			},
			pause: () => held
		}, async ( run: ReuseRun ): Promise<void> => {
			await until( async () => fileExists( path.join( run.libDir, `${ run.stem }00002.txt` ) ) );
			// Leave the loop time for any further request
			await new Promise<void>( ( resolve: () => void ) => setTimeout( resolve, 50 ) );
			const attempts: number = run.prompts.length;
			const songCalls: number = run.songCalls;
			resume();
			t.is( attempts, 1 );
			t.is( songCalls, 2 );
			await until( async () => fileExists( path.join( run.libDir, `${ run.stem }00001.mp3` ) ) );
			t.true( await fileExists( path.join( run.libDir, `${ run.stem }00001.mp3` ) ) );
			t.true( await fileExists( path.join( run.libDir, `${ run.stem }00002.mp3` ) ) );
			t.is( run.songCalls, 2 );
		} );
	} );
}

test( 'Generator asks for one title per instrumental song while the audio is being generated', async ( t ) => {
	let release: () => void = () => {};
	const held: Promise<void> = new Promise<void>( ( resolve: () => void ) => {
		release = resolve;
	} );
	await whileGenerating( {
		prompt: '',
		lookahead: 2,
		generate: async (): Promise<Buffer> => {
			await held;
			return makeValidMpegFrame();
		}
	}, async ( run: ReuseRun ): Promise<void> => {
		await until( () => 1 <= run.prompts.length && 2 <= run.songCalls );
		// Leave the loop time for any further request
		await new Promise<void>( ( resolve: () => void ) => setTimeout( resolve, 50 ) );
		const songCalls: number = run.songCalls;
		release();
		t.is( songCalls, 2 );
	} );
} );

test( 'Generator obtains the LLM client via the deps llm accessor during generation', async ( t ) => {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-llm-accessor-' ) );
	try {
		const configStore: ConfigStore = new ConfigStore( path.join( tempDir, 'config.json' ) );
		await configStore.load();
		const sk: string = testBandId( 'dark pop', 'en' );
		const cfg: Config = ConfigStore.defaultConfig();
		cfg.bands = [ { id: sk, style: 'dark pop', name: '', description: '', language: 'en' } ];
		cfg.themes = [ { band: sk, prompt: 'rain', enabled: true } ];
		cfg.generation.lookahead = 1;
		await configStore.save( cfg );

		const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
		await stateStore.load();
		const library: Library = new Library( path.join( tempDir, 'library' ) );
		await fs.mkdir( path.join( tempDir, 'library' ), { recursive: true } );

		let accessorCalls: number = 0;
		const fakeLlm: FakeLlm = {
			style: async (): Promise<string> => 'S',
			bandName: async (): Promise<string> => 'B',
			song: async (): Promise<{ title: string; lyrics: Undefinedable<string> }> => ( { title: 'T', lyrics: '[verse]\nla' } )
		};
		const fakeAudio: FakeAudio = {
			generate: async (): Promise<Buffer> => makeValidMpegFrame()
		};

		let hasListenersCallCount: number = 0;
		const hasListeners: () => boolean = (): boolean => {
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
			llm: () => {
				accessorCalls++;
				return fakeLlm as never;
			},
			audioFactory: () => fakeAudio as never
		};

		const generator: Generator = new Generator( deps );
		generator.kick();
		await waitForIdle( generator );

		t.true( 1 <= accessorCalls, 'the accessor must be used to obtain the LLM client' );
	} finally {
		await fs.rm( tempDir, { recursive: true } );
	}
} );

// ── refused songs and the last audio failure ─────────────────────────────────

interface Radio {
	generator: Generator;
	stateStore: StateStore;
	library: Library;
	libDir: string;
	titles: () => number;
	themes: Array<Undefinedable<string>>;
	sleeps: number[];
	/** How many times the generator has asked for listeners. */
	checks: () => number;
	/** How many songs the generator has reported as ready. */
	ready: () => number;
	/** The last listener leaves. */
	leave: () => void;
	configStore: ConfigStore;
	configPath: string;
	/** The themes of the saved file: prompt and switch. */
	saved: () => Promise<Array<[ string, boolean ]>>;
	stop: () => Promise<void>;
}

interface RadioOptions {
	prompts?: string[];
	lookahead?: number;
	/** Whether a rejected theme is turned off. */
	disable?: boolean;
	/** What the pause after a failure waits for. */
	pause?: Promise<void>;
}

/** A generator whose songs are titled Song1, Song2, ..., of two themes unless said otherwise. */
async function radio( audio: ( title: string, generator: Generator, request: AudioRequest ) => Buffer | Promise<Buffer>, options: RadioOptions = {} ): Promise<Radio> {
	const tempDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-gen-reject-' ) );
	const libDir: string = path.join( tempDir, 'library' );
	await fs.mkdir( libDir );
	const configPath: string = path.join( tempDir, 'config.json' );
	const configStore: ConfigStore = new ConfigStore( configPath );
	await configStore.load();
	const sk: string = testBandId( 'dark pop', 'en' );
	const cfg: Config = ConfigStore.defaultConfig();
	cfg.bands = [ { id: sk, style: 'dark pop', name: 'B', description: '', language: 'en' } ];
	cfg.themes = ( options.prompts ?? [ 'rain', 'sun' ] ).map( ( prompt: string ) => ( { band: sk, prompt, enabled: true } ) );
	cfg.generation.lookahead = options.lookahead ?? 1;
	cfg.generation.disableRejectedThemes = options.disable ?? false;
	await configStore.save( cfg );
	const stateStore: StateStore = new StateStore( path.join( tempDir, 'state.json' ) );
	await stateStore.load();
	const library: Library = new Library( libDir );
	let titles: number = 0;
	let listening: boolean = true;
	let checks: number = 0;
	let ready: number = 0;
	const themes: Array<Undefinedable<string>> = [];
	const sleeps: number[] = [];
	const fakeLlm: FakeLlm = {
		style: async (): Promise<string> => 'B',
		bandName: async (): Promise<string> => 'B',
		song: async ( _style: string, _language: string, theme: Undefinedable<string> ): Promise<{ title: string; lyrics: Undefinedable<string> }> => {
			themes.push( theme );
			return { title: `Song${ ++titles }`, lyrics: '[verse]\nla' };
		}
	};
	const generator: Generator = new Generator( {
		configStore,
		stateStore,
		library,
		fetchImpl: globalThis.fetch,
		hasListeners: (): boolean => {
			checks++;
			return listening;
		},
		onSongReady: (): void => { ready++; },
		sleep: async ( ms: number ): Promise<void> => {
			sleeps.push( ms );
			await ( 30000 === ms && options.pause ? options.pause : new Promise<void>( ( resolve: () => void ): void => { setImmediate( resolve ); } ) );
		},
		llm: () => fakeLlm as never,
		audioFactory: () => ( { generate: async ( request: AudioRequest ): Promise<Buffer> => audio( /Title: "(.*)"/.exec( request.prompt )![ 1 ], generator, request ) } )
	} );
	return {
		generator,
		stateStore,
		library,
		libDir,
		configStore,
		configPath,
		saved: async (): Promise<Array<[ string, boolean ]>> => ( JSON.parse( await fs.readFile( configPath, 'utf8' ) ) as Config ).themes.map( ( theme ): [ string, boolean ] => [ theme.prompt ?? '', theme.enabled ] ),
		titles: (): number => titles,
		themes,
		sleeps,
		checks: (): number => checks,
		ready: (): number => ready,
		leave: (): void => {
			listening = false;
			generator.kick();
		},
		stop: async (): Promise<void> => {
			listening = false;
			generator.kick();
			await waitForIdle( generator );
			await fs.rm( tempDir, { recursive: true } );
		}
	};
}

/** The saved texts of the library. */
async function texts( libDir: string ): Promise<string[]> {
	const files: string[] = await fs.readdir( libDir );
	return Promise.all( files.filter( ( file: string ): boolean => file.endsWith( '.txt' ) ).sort().map( ( file: string ): Promise<string> => fs.readFile( path.join( libDir, file ), 'utf8' ) ) );
}

const delay: ( ms: number ) => Promise<void> = ( ms: number ): Promise<void> => new Promise<void>( ( resolve: () => void ): void => { setTimeout( resolve, ms ); } );

/** Waits until the generator stops checking and no file is being read or written. */
async function quiet( station: Radio ): Promise<void> {
	let seen: number = -1;
	for( let still: number = 0; still < 10; still++ ) {
		await delay( 5 );
		if( seen !== station.checks() || process.getActiveResourcesInfo().includes( 'FSReqPromise' ) ) {
			seen = station.checks();
			still = 0;
		}
	}
}

/** Kicks the generator a few times, waiting for it to be quiet after each. */
async function cycles( station: Radio ): Promise<void> {
	for( let iL1: number = 0; iL1 < 5; iL1++ ) {
		station.generator.kick();
		await quiet( station );
	}
}

const sun: string = Keys.themeKey( 'sun' );
const rain: string = Keys.themeKey( 'rain' );

/** The song of a slot starts: its counter and the cursor advance and the generator is kicked, as the daemon does. */
async function play( station: Radio, themeKey: string ): Promise<void> {
	const band: string = testBandId( 'dark pop', 'en' );
	await Promise.all( [ station.stateStore.setLastPlayedIndex( band, themeKey, 1 ), station.stateStore.setCursor( band, themeKey, 1 ) ] );
	station.generator.kick();
}

test.serial( 'Generator passes over a rejected theme until the next song starts', async ( t ) => {
	const logs: string[] = [];
	const original: typeof console.log = console.log;
	const errors: Array<Undefinedable<string>> = [];
	const station = await radio( ( title: string, generator: Generator ): Buffer => {
		errors.push( generator.audioError );
		if( 'Song1' === title ) {
			throw new Rejection( 'refused' );
		}
		return makeValidMpegFrame();
	} );
	console.log = ( line: string ): void => { logs.push( line ); };
	try {
		station.generator.kick();
		await until( (): boolean => 2 === errors.length && !station.generator.audioError );
		await cycles( station );
		t.deepEqual( errors, [ undefined, 'refused' ] );
		t.deepEqual( station.themes, [ 'rain', 'sun' ] );
		t.deepEqual( await station.saved(), [ [ 'rain', true ], [ 'sun', true ] ] );
		t.deepEqual( station.generator.themeErrors, [] );
		t.deepEqual( await texts( station.libDir ), [ 'Song2\n\n[verse]\nla' ] );
		t.false( station.sleeps.includes( 30000 ) );
		t.true( logs.some( ( line: string ): boolean => line.endsWith( '[generator] song "Song1" rejected, on to the next theme: refused' ) ), logs.join( ' | ' ) );
		await play( station, sun );
		await until( (): boolean => 3 === station.themes.length && !station.generator.audioQueue.running );
		t.deepEqual( station.themes, [ 'rain', 'sun', 'rain' ] );
	} finally {
		console.log = original;
		await station.stop();
	}
} );

for( const [ name, prompts, themes, pauses ] of [
	[ 'two themes', [ 'rain', 'sun' ], [ 'rain', 'sun', 'rain', 'sun', 'rain' ], [ 0, 0, 1, 1, 2 ] ],
	[ 'one theme', [ 'rain' ], [ 'rain', 'rain', 'rain' ], [ 0, 1, 2 ] ]
] as Array<[ string, string[], string[], number[] ]> ) {
	test( `Generator pauses once per round of rejections with ${ name }`, async ( t ) => {
		const seen: number[] = [];
		const station: Radio = await radio( ( title: string ): Buffer => {
			seen.push( station.sleeps.filter( ( ms: number ): boolean => 30000 === ms ).length );
			if( `Song${ themes.length }` !== title ) {
				throw new Rejection( 'refused' );
			}
			return makeValidMpegFrame();
		}, { prompts } );
		try {
			station.generator.kick();
			await until( (): boolean => themes.length === seen.length && !station.generator.audioError );
			t.deepEqual( seen, pauses );
			t.deepEqual( station.themes.slice( 0, themes.length ), themes );
		} finally {
			await station.stop();
		}
	} );
}

test( 'Generator takes every theme back when the ones left are all passed over', async ( t ) => {
	const station: Radio = await radio( async ( title: string ): Promise<Buffer> => {
		if( 'Song1' === title ) {
			throw new Rejection( 'refused' );
		}
		if( 'Song2' === title ) {
			// The second theme is turned off by hand
			await station.configStore.transact( ( current: Config ) => ( { config: { ...current, themes: [ current.themes[ 0 ], { ...current.themes[ 1 ], enabled: false } ] } } ) );
		}
		return makeValidMpegFrame();
	} );
	try {
		station.generator.kick();
		await until( (): boolean => 3 === station.themes.length && !station.generator.audioQueue.running );
		t.deepEqual( station.themes, [ 'rain', 'sun', 'rain' ] );
	} finally {
		await station.stop();
	}
} );

test.serial( 'Generator turns off the theme of a refused song and goes on with the next one', async ( t ) => {
	const logs: string[] = [];
	const original: typeof console.log = console.log;
	let submitted: number = 0;
	const fakeFetch: typeof fetch = async (): Promise<Response> => 1 === ++submitted
		? Response.json( { detail: 'no such\nvoice' }, { status: 400 } )
		: Response.json( { data: { task_id: 'a' } } );
	const client: AceStepClient = new AceStepClient( { url: 'http://ace', apiKey: '', api: 'acestep', model: '' }, fakeFetch, async (): Promise<void> => {} );
	const station = await radio( async ( title: string, _generator: Generator, request: AudioRequest ): Promise<Buffer> => 'Song1' === title ? client.generate( request ) : makeValidMpegFrame(), { disable: true } );
	console.log = ( line: string ): void => { logs.push( line ); };
	try {
		station.generator.kick();
		await until( async (): Promise<boolean> => ( await fs.readdir( station.libDir ) ).some( ( file: string ): boolean => file.endsWith( '.mp3' ) ) );
		t.deepEqual( station.themes, [ 'rain', 'sun' ] );
		t.deepEqual( await station.saved(), [ [ 'rain', false ], [ 'sun', true ] ] );
		t.deepEqual( await texts( station.libDir ), [ 'Song2\n\n[verse]\nla' ] );
		t.false( station.sleeps.includes( 30000 ) );
		t.is( station.generator.audioError, undefined );
		t.deepEqual( station.generator.themeErrors, [ { band: testBandId( 'dark pop', 'en' ), themeKey: rain, reason: 'acestep answered 400: no such voice' } ] );
		t.true( logs.some( ( line: string ): boolean => line.endsWith( '[generator] theme off after "Song1": acestep answered 400: no such voice' ) ), logs.join( ' | ' ) );
	} finally {
		console.log = original;
		await station.stop();
	}
} );

test( 'Generator asks for nothing once every theme is refused, until one is turned on again', async ( t ) => {
	const calls: string[] = [];
	const station = await radio( ( title: string ): Buffer => {
		calls.push( title );
		if( 'Song3' !== title ) {
			throw new Rejection( 'refused' );
		}
		return makeValidMpegFrame();
	}, { disable: true } );
	try {
		station.generator.kick();
		await until( (): boolean => 2 === station.generator.themeErrors.length );
		await cycles( station );
		t.deepEqual( calls, [ 'Song1', 'Song2' ] );
		t.is( station.titles(), 2 );
		t.deepEqual( await station.saved(), [ [ 'rain', false ], [ 'sun', false ] ] );
		t.deepEqual( await texts( station.libDir ), [] );
		// The themes are saved with the second one turned on
		await station.configStore.transact( ( current: Config ) => ( { config: { ...current, themes: [ current.themes[ 0 ], { ...current.themes[ 1 ], enabled: true } ] } } ) );
		station.generator.clearThemeErrors();
		station.generator.kick();
		await until( (): boolean => 3 === calls.length && !station.generator.audioError );
		t.deepEqual( station.themes, [ 'rain', 'sun', 'sun' ] );
		t.deepEqual( station.generator.themeErrors, [] );
	} finally {
		await station.stop();
	}
} );

test( 'Generator forgets the error of a theme that is gone', async ( t ) => {
	const station = await radio( (): Buffer => { throw new Rejection( 'refused' ); }, { disable: true } );
	try {
		station.generator.kick();
		await until( (): boolean => 2 === station.generator.themeErrors.length );
		await station.configStore.transact( ( current: Config ) => ( { config: { ...current, themes: [ current.themes[ 1 ] ] } } ) );
		t.deepEqual( station.generator.themeErrors.map( ( error ): string => error.themeKey ), [ sun ] );
	} finally {
		await station.stop();
	}
} );

for( const [ name, prompts ] of [ [ 'edited', [ 'snow', 'sun' ] ], [ 'removed', [ 'sun' ] ] ] as Array<[ string, string[] ]> ) {
	test( `Generator turns nothing off when the refused theme is ${ name } during the request`, async ( t ) => {
		const calls: string[] = [];
		const station = await radio( async ( title: string ): Promise<Buffer> => {
			calls.push( title );
			if( 'Song1' === title ) {
				await station.configStore.transact( ( current: Config ) => ( { config: { ...current, themes: prompts.map( ( prompt: string ) => ( { ...current.themes[ 0 ], prompt } ) ) } } ) );
				throw new Rejection( 'refused' );
			}
			return makeValidMpegFrame();
		}, { disable: true } );
		try {
			station.generator.kick();
			await until( (): boolean => 2 === calls.length && !station.generator.audioError );
			t.deepEqual( await station.saved(), prompts.map( ( prompt: string ): [ string, boolean ] => [ prompt, true ] ) );
			t.deepEqual( station.generator.themeErrors, [] );
			t.deepEqual( await texts( station.libDir ), [ 'Song2\n\n[verse]\nla' ] );
			t.false( station.sleeps.includes( 30000 ) );
		} finally {
			await station.stop();
		}
	} );
}

test.serial( 'Generator pauses when the theme turned off cannot be saved', async ( t ) => {
	const logs: string[] = [];
	const original: typeof console.log = console.log;
	let release: () => void = (): void => {};
	const pause: Promise<void> = new Promise<void>( ( resolve: () => void ): void => { release = resolve; } );
	const station = await radio( async ( title: string ): Promise<Buffer> => {
		if( 'Song1' === title ) {
			// A folder in place of the file makes the save fail
			await fs.rm( station.configPath );
			await fs.mkdir( station.configPath );
			throw new Rejection( 'refused' );
		}
		return makeValidMpegFrame();
	}, { pause, disable: true } );
	console.log = ( line: string ): void => { logs.push( line ); };
	try {
		station.generator.kick();
		await until( (): boolean => station.sleeps.includes( 30000 ) );
		await cycles( station );
		t.is( station.titles(), 1 );
		t.is( station.generator.audioError, 'refused' );
		t.deepEqual( station.generator.themeErrors, [] );
		t.true( station.configStore.config.themes[ 0 ].enabled );
		t.true( logs.some( ( line: string ): boolean => line.includes( 'saving the theme turned off failed: ' ) ), logs.join( ' | ' ) );
		release();
		await until( (): boolean => 2 === station.titles() && !station.generator.audioError );
	} finally {
		release();
		console.log = original;
		await station.stop();
	}
} );

test( 'Generator leaves the queued songs of a theme that is off', async ( t ) => {
	const calls: string[] = [];
	let release: () => void = (): void => {};
	const hold: Promise<void> = new Promise<void>( ( resolve: () => void ): void => { release = resolve; } );
	const station = await radio( async ( title: string ): Promise<Buffer> => {
		calls.push( title );
		await hold;
		throw new Rejection( 'refused' );
	}, { prompts: [ 'rain' ], lookahead: 2, disable: true } );
	try {
		station.generator.kick();
		await until( (): boolean => 2 === station.titles() && 1 === calls.length );
		await cycles( station );
		release();
		await until( (): boolean => 1 === station.generator.themeErrors.length && !station.generator.audioQueue.running );
		await cycles( station );
		t.deepEqual( calls, [ 'Song1' ] );
		t.is( station.titles(), 2 );
	} finally {
		release();
		await station.stop();
	}
} );

for( const [ name, refusal ] of [
	[ 'a failed task', [ { data: { task_id: 'a' } }, { data: [ { task_id: 'a', status: 2, result: '[{"error":"out of memory"}]' } ] } ] ],
	[ 'a 503', [ 503 ] ]
] as Array<[ string, unknown[] ]> ) {
	test( `Generator sends the saved text again after ${ name } of ACE-Step`, async ( t ) => {
		const replies: unknown[] = [ ...refusal, { data: { task_id: 'b' } }, { data: [ { task_id: 'b', status: 1, result: '[{"file":"/a.mp3"}]' } ] } ];
		const sent: Array<{ prompt: string; lyrics: string }> = [];
		const fakeFetch: typeof fetch = async ( input: string | URL | Request, init?: RequestInit ): Promise<Response> => {
			if( String( input ).endsWith( '/release_task' ) ) {
				const { prompt, lyrics } = JSON.parse( init!.body as string ) as { prompt: string; lyrics: string };
				sent.push( { prompt, lyrics } );
			}
			const reply: unknown = replies.shift();
			return !reply ? new Response( new Uint8Array( makeValidMpegFrame() ) )
				: 'number' === typeof reply ? new Response( '', { status: reply } ) : Response.json( reply );
		};
		const client: AceStepClient = new AceStepClient( { url: 'http://ace', apiKey: '', api: 'acestep', model: '' }, fakeFetch, async (): Promise<void> => {} );
		const station = await radio( ( _title: string, _generator: Generator, request: AudioRequest ): Promise<Buffer> => client.generate( request ) );
		try {
			station.generator.kick();
			await until( async (): Promise<boolean> => ( await fs.readdir( station.libDir ) ).some( ( file: string ): boolean => file.endsWith( '.mp3' ) ) );
			t.is( sent.length, 2 );
			t.deepEqual( sent[ 1 ], sent[ 0 ] );
			t.is( station.titles(), 1 );
			t.deepEqual( await texts( station.libDir ), [ 'Song1\n\n[verse]\nla' ] );
			t.deepEqual( await station.saved(), [ [ 'rain', true ], [ 'sun', true ] ] );
			t.deepEqual( station.generator.themeErrors, [] );
		} finally {
			await station.stop();
		}
	} );
}

test( 'Generator keeps a song through other failures and reports the last one', async ( t ) => {
	const reported: Array<Undefinedable<string>> = [];
	let attempts: number = 0;
	const station = await radio( ( _title: string, generator: Generator ): Buffer => {
		reported.push( generator.audioError );
		attempts++;
		if( 6 > attempts ) {
			throw new Failure( `busy ${ attempts }` );
		}
		return makeValidMpegFrame();
	} );
	try {
		station.generator.kick();
		await until( (): boolean => 6 === attempts && !station.generator.audioError );
		t.deepEqual( reported, [ undefined, 'busy 1', 'busy 2', 'busy 3', 'busy 4', 'busy 5' ] );
		t.is( station.titles(), 1 );
	} finally {
		await station.stop();
	}
} );

test( 'Generator reports audio that is not MP3 until the audio error is cleared', async ( t ) => {
	const station = await radio( (): Buffer => Buffer.from( 'OggSdummycontent' ) );
	try {
		station.generator.kick();
		await until( (): boolean => !!station.generator.audioError );
		t.is( station.generator.audioError, 'Backend did not return MP3' );
	} finally {
		await station.stop();
	}
	station.generator.clearAudioError();
	t.is( station.generator.audioError, undefined );
} );

// ── the next song and the wake-ups ────────────────────────────────────────────

/** The path of a file of the only band. */
function song( station: Radio, themeKey: string, index: number, extension: string ): string {
	return station.library.pathFor( testBandId( 'dark pop', 'en' ), themeKey, index, extension );
}

test( 'Generator fills a gap with the next number to play', async ( t ) => {
	const station: Radio = await radio( (): Buffer => makeValidMpegFrame(), { prompts: [ 'rain' ] } );
	try {
		await station.stateStore.setLastPlayedIndex( testBandId( 'dark pop', 'en' ), rain, 1 );
		await fs.writeFile( song( station, rain, 3, 'mp3' ), 'data' );
		station.generator.kick();
		await quiet( station );
		t.true( await fileExists( song( station, rain, 2, 'mp3' ) ) );
		t.false( await fileExists( song( station, rain, 4, 'mp3' ) ) );
		t.is( station.titles(), 1 );
	} finally {
		await station.stop();
	}
} );

test( 'Generator makes the audio of a saved text for its number', async ( t ) => {
	const sent: string[] = [];
	const station: Radio = await radio( ( title: string ): Buffer => {
		sent.push( title );
		return makeValidMpegFrame();
	}, { prompts: [ 'rain' ] } );
	try {
		await fs.writeFile( song( station, rain, 1, 'txt' ), 'Kept\n\n[verse]\nla' );
		station.generator.kick();
		await quiet( station );
		t.deepEqual( sent, [ 'Kept' ] );
		t.is( station.titles(), 0 );
		t.true( await fileExists( song( station, rain, 1, 'mp3' ) ) );
	} finally {
		await station.stop();
	}
} );

test( 'Generator waits without checking while the songs ahead are ready', async ( t ) => {
	const station: Radio = await radio( (): Buffer => makeValidMpegFrame(), { prompts: [ 'rain' ] } );
	try {
		await fs.writeFile( song( station, rain, 1, 'mp3' ), 'data' );
		station.generator.kick();
		await quiet( station );
		const seen: number = station.checks();
		await delay( 300 );
		t.is( station.checks(), seen );
		t.true( station.generator.generating );
		t.is( station.titles(), 0 );
		t.is( await station.generator.readyCount(), 1 );
	} finally {
		await station.stop();
	}
} );

test( 'Generator wakes when a song starts', async ( t ) => {
	const station: Radio = await radio( (): Buffer => makeValidMpegFrame(), { prompts: [ 'rain' ] } );
	try {
		station.generator.kick();
		await quiet( station );
		t.is( station.titles(), 1 );
		await play( station, rain );
		await quiet( station );
		t.is( station.titles(), 2 );
		t.true( await fileExists( song( station, rain, 2, 'mp3' ) ) );
	} finally {
		await station.stop();
	}
} );

test( 'Generator wakes when a theme is turned on', async ( t ) => {
	const station: Radio = await radio( (): Buffer => makeValidMpegFrame(), { prompts: [ 'rain' ] } );
	const turn: ( enabled: boolean ) => Promise<unknown> = ( enabled: boolean ): Promise<unknown> => station.configStore.transact( ( current: Config ) => ( { config: { ...current, themes: [ { ...current.themes[ 0 ], enabled } ] } } ) );
	try {
		await turn( false );
		station.generator.kick();
		await quiet( station );
		t.is( station.titles(), 0 );
		await turn( true );
		station.generator.kick();
		await quiet( station );
		t.is( station.titles(), 1 );
	} finally {
		await station.stop();
	}
} );

test( 'Generator wakes when a job ends', async ( t ) => {
	let attempts: number = 0;
	const station: Radio = await radio( (): Buffer => {
		if( 1 === ++attempts ) {
			throw new Failure( 'busy' );
		}
		return makeValidMpegFrame();
	}, { prompts: [ 'rain' ] } );
	try {
		station.generator.kick();
		await quiet( station );
		t.is( attempts, 2 );
		t.is( station.ready(), 1 );
	} finally {
		await station.stop();
	}
} );

test( 'Generator ends its wait when the last listener leaves', async ( t ) => {
	const station: Radio = await radio( (): Buffer => makeValidMpegFrame(), { prompts: [ 'rain' ] } );
	try {
		station.generator.kick();
		await quiet( station );
		t.true( station.generator.generating );
		station.leave();
		await until( (): boolean => !station.generator.generating );
		t.false( station.generator.generating );
		station.generator.kick();
		t.false( station.generator.generating );
	} finally {
		await station.stop();
	}
} );

test( 'Generator reports each saved song once, and a rejected one not at all', async ( t ) => {
	const station: Radio = await radio( ( title: string ): Buffer => {
		if( 'Song1' === title ) {
			throw new Rejection( 'refused' );
		}
		return makeValidMpegFrame();
	} );
	try {
		station.generator.kick();
		await quiet( station );
		t.is( station.titles(), 2 );
		t.is( station.ready(), 1 );
	} finally {
		await station.stop();
	}
} );

test( 'Generator keeps the queued songs of a rejected theme for its next turn', async ( t ) => {
	const calls: string[] = [];
	let release: () => void = (): void => {};
	const hold: Promise<void> = new Promise<void>( ( resolve: () => void ): void => { release = resolve; } );
	const station: Radio = await radio( async ( title: string ): Promise<Buffer> => {
		calls.push( title );
		await hold;
		if( 'Song1' === title ) {
			throw new Rejection( 'refused' );
		}
		return makeValidMpegFrame();
	}, { lookahead: 4 } );
	try {
		station.generator.kick();
		await until( (): boolean => 4 === station.titles() );
		await quiet( station );
		release();
		await quiet( station );
		t.deepEqual( station.themes, [ 'rain', 'sun', 'rain', 'sun', 'sun', 'sun' ] );
		t.deepEqual( calls, [ 'Song1', 'Song2', 'Song4', 'Song5', 'Song6' ] );
		t.is( await fs.readFile( song( station, rain, 2, 'txt' ), 'utf8' ), 'Song3\n\n[verse]\nla' );
		await play( station, sun );
		await quiet( station );
		t.deepEqual( calls.slice( 5 ), [ 'Song7', 'Song3' ] );
	} finally {
		release();
		await station.stop();
	}
} );

test( 'Generator asks once per theme in each round of rejections, with songs queued ahead', async ( t ) => {
	const rounds: string[][] = [];
	const station: Radio = await radio( ( title: string ): Buffer => {
		( rounds[ station.sleeps.filter( ( ms: number ): boolean => 30000 === ms ).length ] ??= [] ).push( station.themes[ Number( title.slice( 4 ) ) - 1 ]! );
		throw new Rejection( 'refused' );
	}, { lookahead: 6 } );
	try {
		station.generator.kick();
		await until( (): boolean => 6 <= rounds.length );
		t.deepEqual( rounds.slice( 0, 5 ).map( ( round: string[] ): string[] => round.toSorted() ), Array.from( { length: 5 }, (): string[] => [ 'rain', 'sun' ] ) );
	} finally {
		await station.stop();
	}
} );
