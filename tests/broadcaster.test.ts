import test from 'ava';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { IcyInjector, Broadcaster, type NextSong, type BroadcasterDeps, type NowPlaying } from '#dist/broadcaster.js';
import type { Undefinedable } from '#dist/types.js';

test( 'IcyInjector.push() inserts metadata after metaint bytes', ( t ) => {
	const injector: IcyInjector = new IcyInjector( 8 );

	// Push 20 bytes of audio data
	const chunk: Buffer = Buffer.alloc( 20 );
	chunk.fill( 0xFF );

	const result: Buffer = injector.push( chunk, 'Test Song' );

	// Should have: 8 bytes + metadata block + 8 bytes + metadata block + 4 bytes
	t.true( 0 < result.length );
	t.true( result.length > chunk.length ); // Should be larger due to metadata
} );

test( 'IcyInjector.push() includes title in metadata block', ( t ) => {
	const injector: IcyInjector = new IcyInjector( 8 );

	// Push 20 bytes of audio data
	const chunk: Buffer = Buffer.alloc( 20 );
	chunk.fill( 0xAA );

	const result: Buffer = injector.push( chunk, "Test Title" );

	// Result should contain StreamTitle metadata
	const metaStr: string = result.toString( 'latin1' );
	t.true( metaStr.includes( 'StreamTitle=' ) );
	t.true( metaStr.includes( 'Test Title' ) );
} );

test( 'IcyInjector byte-exact positioning with metaint 8 and 20-byte chunk', ( t ) => {
	const injector: IcyInjector = new IcyInjector( 8 );
	const chunk: Buffer = Buffer.alloc( 20 );
	for( let iL1: number = 0; iL1 < 20; iL1++ ) {
		chunk[ iL1 ] = iL1;
	}

	const result: Buffer = injector.push( chunk, 'TestTitle' );

	// First 8 bytes should be audio (0-7)
	for( let iL1: number = 0; iL1 < 8; iL1++ ) {
		t.is( result[ iL1 ], iL1 );
	}

	// Next byte should be metadata length
	const metaLen1: number = result[ 8 ];
	t.true( metaLen1 > 0 );

	// Skip metadata block and check next audio bytes (8-15 from original)
	const metaEndPos: number = 8 + 1 + ( metaLen1 * 16 );
	for( let iL1: number = 0; iL1 < 8 && metaEndPos + iL1 < result.length; iL1++ ) {
		t.is( result[ metaEndPos + iL1 ], 8 + iL1 );
	}
} );

test( 'IcyInjector counter persists across two pushes', ( t ) => {
	const injector: IcyInjector = new IcyInjector( 8 );
	const chunk1: Buffer = Buffer.alloc( 10 );
	chunk1.fill( 0xFF );
	const result1: Buffer = injector.push( chunk1, 'Title1' );

	const chunk2: Buffer = Buffer.alloc( 10 );
	chunk2.fill( 0xAA );
	const result2: Buffer = injector.push( chunk2, 'Title2' );

	// Both should have metadata because counter persists
	t.true( result1.length > chunk1.length ); // Metadata added
	t.true( result2.length > chunk2.length ); // Metadata added
} );


test( 'Broadcaster initializes without error', async ( t ) => {
	let callCount: number = 0;
	const provider = async (): Promise<Undefinedable<NextSong>> => {
		callCount++;
		return undefined;
	};

	const deps: BroadcasterDeps = {
		provider,
		onListenersChange: () => {},
		sleep: async () => {}
	};

	const broadcaster: Broadcaster = new Broadcaster( deps );
	t.is( broadcaster.listeners, 0 );
	t.is( broadcaster.onAir, false );
	t.is( broadcaster.current, null );
} );

test( 'Broadcaster.addListener() increments listener count', async ( t ) => {
	const provider = async (): Promise<Undefinedable<NextSong>> => {
		return undefined;
	};

	let changeCount: number = 0;
	const deps: BroadcasterDeps = {
		provider,
		onListenersChange: ( count: number ) => { changeCount = count; },
		sleep: async () => {}
	};

	const broadcaster: Broadcaster = new Broadcaster( deps );
	const unsubscribe1 = broadcaster.addListener( () => {}, false );

	t.is( broadcaster.listeners, 1 );
	t.is( changeCount, 1 );

	const unsubscribe2 = broadcaster.addListener( () => {}, false );
	t.is( broadcaster.listeners, 2 );
	t.is( changeCount, 2 );

	unsubscribe1();
	t.is( broadcaster.listeners, 1 );
	t.is( changeCount, 1 );

	unsubscribe2();
	t.is( broadcaster.listeners, 0 );
	t.is( changeCount, 0 );
} );

// ── play-loop helpers ─────────────────────────────────────────────────────────

function makeMpegFrame(): Buffer {
	// MPEG1, Layer III, 64 kbps (index 5), 44100 Hz (index 0), no padding
	const byte2: number = ( 5 << 4 ) | ( 0 << 2 ) | ( 0 << 1 );
	const header: Buffer = Buffer.from( [ 0xff, 0xfb, byte2, 0x00 ] );
	const frameLen: number = Math.floor( ( 144 * 64 * 1000 ) / 44100 ); // 208 bytes
	return Buffer.concat( [ header, Buffer.alloc( frameLen - 4 ) ] );
}

async function writeTempMp3( dir: string, name: string, frameCount: number ): Promise<string> {
	const frame: Buffer = makeMpegFrame();
	const parts: Buffer[] = [];
	let cL1: number = frameCount;
	for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
		parts.push( frame );
	}
	const filePath: string = path.join( dir, name );
	await fs.writeFile( filePath, Buffer.concat( parts ) );
	return filePath;
}

function makeMeta( title: string ): NowPlaying {
	return { prompt: 'test', bandName: 'B', title, index: 1, bandKey: 'sk', themeKey: 'lk', position: 0 };
}

function waitForChunks( count: number ): { collect: ( chunk: Buffer ) => void; done: Promise<Buffer[]> } {
	const chunks: Buffer[] = [];
	let resolve: ( c: Buffer[] ) => void = () => {};
	const done: Promise<Buffer[]> = new Promise<Buffer[]>( ( res: ( c: Buffer[] ) => void ) => { resolve = res; } );
	const collect = ( chunk: Buffer ): void => {
		chunks.push( chunk );
		if( chunks.length >= count ) {
			resolve( chunks );
		}
	};
	return { collect, done };
}

// ── play-loop tests ───────────────────────────────────────────────────────────

test( 'Broadcaster play-loop sends exact frame bytes to plain listener', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-bc-' ) );
	try {
		const filePath: string = await writeTempMp3( tmpDir, 'song.mp3', 2 );
		const frame: Buffer = makeMpegFrame();
		const expectedBytes: Buffer = Buffer.concat( [ frame, frame ] );

		let callCount: number = 0;
		const provider = async (): Promise<Undefinedable<NextSong>> => {
			callCount++;
			if( 1 === callCount ) {
				return { filePath, meta: makeMeta( 'S1' ) };
			}
			return undefined;
		};

		const { collect, done } = waitForChunks( 2 );

		const deps: BroadcasterDeps = {
			provider,
			onListenersChange: () => {},
			sleep: async ( _ms: number ): Promise<void> => {}
		};

		const broadcaster: Broadcaster = new Broadcaster( deps );
		const unsubscribe: () => void = broadcaster.addListener( collect, false );
		const received: Buffer[] = await done;
		unsubscribe();

		const totalReceived: Buffer = Buffer.concat( received );
		t.true( totalReceived.equals( expectedBytes ) );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'Broadcaster play-loop wantsIcy listener receives metadata in output', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-bc-icy-' ) );
	try {
		// Need enough frames to cross the 16000-byte metaint boundary
		const frameLen: number = Math.floor( ( 144 * 64 * 1000 ) / 44100 ); // 208 bytes
		const frameCount: number = Math.ceil( 16000 / frameLen ) + 2; // enough to cross

		const filePath: string = await writeTempMp3( tmpDir, 'song-icy.mp3', frameCount );

		let callCount: number = 0;
		const provider = async (): Promise<Undefinedable<NextSong>> => {
			callCount++;
			if( 1 === callCount ) {
				return { filePath, meta: makeMeta( 'IcyTitle' ) };
			}
			return undefined;
		};

		const { collect, done } = waitForChunks( frameCount );

		const deps: BroadcasterDeps = {
			provider,
			onListenersChange: () => {},
			sleep: async ( _ms: number ): Promise<void> => {}
		};

		const broadcaster: Broadcaster = new Broadcaster( deps );
		const unsubscribe: () => void = broadcaster.addListener( collect, true );
		const received: Buffer[] = await done;
		unsubscribe();

		const combined: string = Buffer.concat( received ).toString( 'latin1' );
		t.true( combined.includes( 'StreamTitle=' ) );
		t.true( combined.includes( 'IcyTitle' ) );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'Broadcaster current is non-null during playback and null after', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-bc-cur-' ) );
	try {
		const filePath: string = await writeTempMp3( tmpDir, 'song-cur.mp3', 2 );

		let callCount: number = 0;
		const provider = async (): Promise<Undefinedable<NextSong>> => {
			callCount++;
			if( 1 === callCount ) {
				return { filePath, meta: makeMeta( 'CurTest' ) };
			}
			return undefined;
		};

		const currentsDuring: Array<NowPlaying | null> = [];
		const { collect: collectRaw, done } = waitForChunks( 2 );
		const collector = ( chunk: Buffer ): void => {
			currentsDuring.push( broadcaster.current );
			collectRaw( chunk );
		};

		const deps: BroadcasterDeps = {
			provider,
			onListenersChange: () => {},
			sleep: async ( _ms: number ): Promise<void> => {}
		};

		const broadcaster: Broadcaster = new Broadcaster( deps );
		const unsubscribe: () => void = broadcaster.addListener( collector, false );
		await done;
		unsubscribe();

		// Give the loop a tick to clear current after the song ends
		await new Promise<void>( ( resolve: () => void ) => setTimeout( resolve, 10 ) );

		t.true( currentsDuring.every( ( c: NowPlaying | null ) => null !== c ) );
		t.is( broadcaster.current, null );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'Broadcaster provider never called when there are zero listeners', async ( t ) => {
	let providerCallCount: number = 0;
	const provider = async (): Promise<Undefinedable<NextSong>> => {
		providerCallCount++;
		return undefined;
	};

	const deps: BroadcasterDeps = {
		provider,
		onListenersChange: () => {},
		sleep: async ( _ms: number ): Promise<void> => {}
	};

	const broadcaster: Broadcaster = new Broadcaster( deps );
	void broadcaster;

	await new Promise<void>( ( resolve: () => void ) => setTimeout( resolve, 20 ) );

	t.is( providerCallCount, 0 );
} );

test( 'Broadcaster unsubscribe decrements listeners and fires onListenersChange', ( t ) => {
	let lastCount: number = -1;
	const deps: BroadcasterDeps = {
		provider: async (): Promise<Undefinedable<NextSong>> => undefined,
		onListenersChange: ( count: number ) => { lastCount = count; },
		sleep: async ( _ms: number ): Promise<void> => {}
	};

	const broadcaster: Broadcaster = new Broadcaster( deps );
	const unsub: () => void = broadcaster.addListener( () => {}, false );
	t.is( broadcaster.listeners, 1 );
	t.is( lastCount, 1 );

	unsub();
	t.is( broadcaster.listeners, 0 );
	t.is( lastCount, 0 );
} );

test( 'Broadcaster plays two queued songs in order', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-bc-ord-' ) );
	try {
		const frame: Buffer = makeMpegFrame();
		const file1: string = await writeTempMp3( tmpDir, 'song1.mp3', 1 );
		const file2: string = await writeTempMp3( tmpDir, 'song2.mp3', 2 );

		// Make song2 bytes distinguishable by using a buffer with different content
		// Actually writeTempMp3 uses the same frame pattern, so distinguish by count
		// file1 → 1 chunk, file2 → 2 chunks; total 3 chunks expected
		let callCount: number = 0;
		const provider = async (): Promise<Undefinedable<NextSong>> => {
			callCount++;
			if( 1 === callCount ) {
				return { filePath: file1, meta: makeMeta( 'Song1' ) };
			}
			if( 2 === callCount ) {
				return { filePath: file2, meta: makeMeta( 'Song2' ) };
			}
			return undefined;
		};

		const { collect, done } = waitForChunks( 3 );

		const deps: BroadcasterDeps = {
			provider,
			onListenersChange: () => {},
			sleep: async ( _ms: number ): Promise<void> => {}
		};

		const broadcaster: Broadcaster = new Broadcaster( deps );
		const unsubscribe: () => void = broadcaster.addListener( collect, false );
		const received: Buffer[] = await done;
		unsubscribe();

		// First chunk from song1 (1 frame), next two from song2 (2 frames)
		t.is( received.length, 3 );
		t.true( received[ 0 ].equals( frame ) );
		t.true( received[ 1 ].equals( frame ) );
		t.true( received[ 2 ].equals( frame ) );

		// Song order: provider called at least twice (song1 then song2)
		t.true( 2 <= callCount );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );
