import test from 'ava';
import { IcyInjector, Broadcaster } from '#backend/broadcaster.js';
import type { BroadcasterDeps, NextSong, NowPlaying } from '#backend/broadcaster.js';
import type { Undefinedable } from '#backend/types.js';

type Provider = () => Promise<Undefinedable<NextSong>>;
type ChunkCollector = { collect: ( chunk: Buffer ) => void; done: Promise<Buffer[]> };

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
	const provider: Provider = async (): Promise<Undefinedable<NextSong>> => {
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
	t.is( broadcaster.current, undefined );
} );

test( 'Broadcaster.addListener() increments listener count', async ( t ) => {
	const provider: Provider = async (): Promise<Undefinedable<NextSong>> => {
		return undefined;
	};

	let changeCount: number = 0;
	const deps: BroadcasterDeps = {
		provider,
		onListenersChange: ( count: number ) => { changeCount = count; },
		sleep: async () => {}
	};

	const broadcaster: Broadcaster = new Broadcaster( deps );
	const unsubscribe1: () => void = broadcaster.addListener( () => {}, false );

	t.is( broadcaster.listeners, 1 );
	t.is( changeCount, 1 );

	const unsubscribe2: () => void = broadcaster.addListener( () => {}, false );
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

function makeAudio( frameCount: number ): Buffer {
	return Buffer.concat( Array.from( { length: frameCount }, makeMpegFrame ) );
}

function makeMeta( title: string ): NowPlaying {
	return { prompt: 'test', bandName: 'B', title, index: 1, bandKey: 'sk', themeKey: 'lk', position: 0 };
}

function waitForChunks( count: number ): { collect: ( chunk: Buffer ) => void; done: Promise<Buffer[]> } {
	const chunks: Buffer[] = [];
	let resolve: ( c: Buffer[] ) => void = () => {};
	const done: Promise<Buffer[]> = new Promise<Buffer[]>( ( res: ( c: Buffer[] ) => void ) => { resolve = res; } );
	const collect: ( chunk: Buffer ) => void = ( chunk: Buffer ): void => {
		chunks.push( chunk );
		if( chunks.length >= count ) {
			resolve( chunks );
		}
	};
	return { collect, done };
}

// ── play-loop tests ───────────────────────────────────────────────────────────

test( 'Broadcaster play-loop sends exact frame bytes to plain listener', async ( t ) => {
	const audio: Buffer = makeAudio( 2 );
	const frame: Buffer = makeMpegFrame();
	const expectedBytes: Buffer = Buffer.concat( [ frame, frame ] );

	let callCount: number = 0;
	const provider: Provider = async (): Promise<Undefinedable<NextSong>> => {
		callCount++;
		if( 1 === callCount ) {
			return { audio, meta: makeMeta( 'S1' ) };
		}
		return undefined;
	};

	const { collect, done }: ChunkCollector = waitForChunks( 2 );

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
} );

test( 'Broadcaster play-loop wantsIcy listener receives metadata in output', async ( t ) => {
	// Need enough frames to cross the 16000-byte metaint boundary
	const frameLen: number = Math.floor( ( 144 * 64 * 1000 ) / 44100 ); // 208 bytes
	const frameCount: number = Math.ceil( 16000 / frameLen ) + 2; // enough to cross

	const audio: Buffer = makeAudio( frameCount );

	let callCount: number = 0;
	const provider: Provider = async (): Promise<Undefinedable<NextSong>> => {
		callCount++;
		if( 1 === callCount ) {
			return { audio, meta: makeMeta( 'IcyTitle' ) };
		}
		return undefined;
	};

	const { collect, done }: ChunkCollector = waitForChunks( frameCount );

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
} );

test( 'Broadcaster play-loop strips a leading ID3v2 tag and sends exact frame bytes', async ( t ) => {
	const frame: Buffer = makeMpegFrame();
	// ID3v2.3 header with synchsafe size 2 → tag total = 12 bytes
	const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02 ] );
	const tagPayload: Buffer = Buffer.alloc( 2, 0x00 );
	const audio: Buffer = Buffer.concat( [ id3Header, tagPayload, frame, frame ] );

	let callCount: number = 0;
	const provider: Provider = async (): Promise<Undefinedable<NextSong>> => {
		callCount++;
		if( 1 === callCount ) {
			return { audio, meta: makeMeta( 'Id3Song' ) };
		}
		return undefined;
	};

	const { collect, done }: ChunkCollector = waitForChunks( 2 );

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
	t.true( totalReceived.equals( Buffer.concat( [ frame, frame ] ) ), 'listeners must receive only the frames, never the ID3 tag' );
} );

test( 'Broadcaster play-loop drops the trailing frame when garbage follows the last complete frame', async ( t ) => {
	const frame: Buffer = makeMpegFrame();
	// N complete frames followed by trailing garbage: codec-parser drops the
	// last frame because no valid header follows it, so exactly N-1 frames
	// are sent.
	const garbage: Buffer = Buffer.concat( [ Buffer.from( 'TAG' ), Buffer.alloc( 125 ) ] );
	const audio: Buffer = Buffer.concat( [ frame, frame, frame, garbage ] );

	let callCount: number = 0;
	const provider: Provider = async (): Promise<Undefinedable<NextSong>> => {
		callCount++;
		if( 1 === callCount ) {
			return { audio, meta: makeMeta( 'TrailSong' ) };
		}
		return undefined;
	};

	const { collect, done }: ChunkCollector = waitForChunks( 2 );

	const deps: BroadcasterDeps = {
		provider,
		onListenersChange: () => {},
		sleep: async ( _ms: number ): Promise<void> => {}
	};

	const broadcaster: Broadcaster = new Broadcaster( deps );
	const unsubscribe: () => void = broadcaster.addListener( collect, false );
	const received: Buffer[] = await done;

	// Wait for the song to end so any extra frames have been sent too.
	const deadline: number = Date.now() + 5000;
	while( broadcaster.current && Date.now() < deadline ) {
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 2 ) );
	}
	unsubscribe();

	t.is( received.length, 2, 'exactly N-1 frames must be sent when trailing garbage follows N complete frames' );
	const totalReceived: Buffer = Buffer.concat( received );
	t.true( totalReceived.equals( Buffer.concat( [ frame, frame ] ) ), 'the sent frames must be the leading complete frames only' );
} );

test( 'Broadcaster current is set during playback and undefined after', async ( t ) => {
	const audio: Buffer = makeAudio( 2 );

	let callCount: number = 0;
	const provider: Provider = async (): Promise<Undefinedable<NextSong>> => {
		callCount++;
		if( 1 === callCount ) {
			return { audio, meta: makeMeta( 'CurTest' ) };
		}
		return undefined;
	};

	const currentsDuring: Array<Undefinedable<NowPlaying>> = [];
	const { collect: collectRaw, done }: ChunkCollector = waitForChunks( 2 );
	const collector: ( chunk: Buffer ) => void = ( chunk: Buffer ): void => {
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

	t.true( currentsDuring.every( ( c: Undefinedable<NowPlaying> ) => !!c ) );
	t.is( broadcaster.current, undefined );
} );

test( 'Broadcaster provider never called when there are zero listeners', async ( t ) => {
	let providerCallCount: number = 0;
	const provider: Provider = async (): Promise<Undefinedable<NextSong>> => {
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
	const frame: Buffer = makeMpegFrame();
	const file1: Buffer = makeAudio( 1 );
	const file2: Buffer = makeAudio( 2 );

	// Make song2 bytes distinguishable by using a buffer with different content
	// Actually writeTempMp3 uses the same frame pattern, so distinguish by count
	// file1 → 1 chunk, file2 → 2 chunks; total 3 chunks expected
	let callCount: number = 0;
	const provider: Provider = async (): Promise<Undefinedable<NextSong>> => {
		callCount++;
		if( 1 === callCount ) {
			return { audio: file1, meta: makeMeta( 'Song1' ) };
		}
		if( 2 === callCount ) {
			return { audio: file2, meta: makeMeta( 'Song2' ) };
		}
		return undefined;
	};

	const { collect, done }: ChunkCollector = waitForChunks( 3 );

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
} );

test( 'Broadcaster delays next-song selection until transition and observes a mid-playback override', async ( t ) => {
	// 90 frames keep the pacing sleep (2000 ms ahead) inside song 1 with a frozen clock.
	const file1: Buffer = makeAudio( 90 );
	const file2: Buffer = makeAudio( 2 );

	// Simulated next override, mirroring what stateStore.getNext() would return.
	let override: Undefinedable<{ bandKey: string; themeKey: string }>;
	let providerCallCount: number = 0;
	let secondCallSawOverride: boolean = false;
	const provider: Provider = async (): Promise<Undefinedable<NextSong>> => {
		providerCallCount++;
		if( 1 === providerCallCount ) {
			return { audio: file1, meta: makeMeta( 'Song1' ) };
		}
		if( 2 === providerCallCount ) {
			secondCallSawOverride = !!override;
			if( override ) {
				return { audio: file2, meta: makeMeta( 'Song2' ) };
			}
		}
		return undefined;
	};

	// Freeze the clock so the pacing sleep fires mid-song, then gate that first sleep.
	let pausedResolve: () => void = () => {};
	const paused: Promise<void> = new Promise<void>( ( resolve: () => void ) => { pausedResolve = resolve; } );
	let releaseResolve: () => void = () => {};
	const release: Promise<void> = new Promise<void>( ( resolve: () => void ) => { releaseResolve = resolve; } );
	let sleepCallCount: number = 0;
	const sleep: ( _ms: number ) => Promise<void> = async ( _ms: number ): Promise<void> => {
		sleepCallCount++;
		if( 1 === sleepCallCount ) {
			pausedResolve();
			await release;
		}
	};

	const { collect, done }: ChunkCollector = waitForChunks( 92 );
	const deps: BroadcasterDeps = {
		provider,
		onListenersChange: () => {},
		now: () => 0,
		sleep
	};

	const broadcaster: Broadcaster = new Broadcaster( deps );
	const unsubscribe: () => void = broadcaster.addListener( collect, false );

	// Song 1 is now paused mid-playback: the provider must not have been
	// asked for the next song yet.
	await paused;
	t.is( providerCallCount, 1 );

	// A next override arrives while song 1 is still playing.
	override = { bandKey: 'sk', themeKey: 'lk' };

	// Let song 1 finish; the second provider selection must observe the override.
	releaseResolve();
	const received: Buffer[] = await done;
	unsubscribe();

	t.true( secondCallSawOverride );
	t.is( received.length, 92 );
} );

// ── waiting for a song ────────────────────────────────────────────────────────

const delay: ( ms: number ) => Promise<void> = ( ms: number ): Promise<void> => new Promise<void>( ( resolve: () => void ) => { setTimeout( resolve, ms ); } );

async function until( condition: () => boolean ): Promise<void> {
	const deadline: number = Date.now() + 9000;
	while( !condition() && Date.now() < deadline ) {
		await delay( 2 );
	}
}

interface Waiting {
	broadcaster: Broadcaster;
	calls: () => number;
	/** The songs given to the next calls of the provider. */
	songs: NextSong[];
	chunks: Buffer[];
	listen: () => () => void;
}

function waiting( during: ( broadcaster: Broadcaster ) => void = (): void => {} ): Waiting {
	let calls: number = 0;
	const songs: NextSong[] = [];
	const chunks: Buffer[] = [];
	const broadcaster: Broadcaster = new Broadcaster( {
		provider: async (): Promise<Undefinedable<NextSong>> => {
			calls++;
			const song: Undefinedable<NextSong> = songs.shift();
			during( broadcaster );
			await delay( 1 );
			return song;
		},
		onListenersChange: () => {}
	} );
	return { broadcaster, calls: (): number => calls, songs, chunks, listen: (): ( () => void ) => broadcaster.addListener( ( chunk: Buffer ): void => { chunks.push( chunk ); }, false ) };
}

test( 'Broadcaster with no song asks once and waits', async ( t ) => {
	const current: Waiting = waiting();
	const unsubscribe: () => void = current.listen();
	await delay( 300 );
	t.is( current.calls(), 1 );
	unsubscribe();
} );

test( 'Broadcaster.kick() starts the playback of a new song', async ( t ) => {
	const current: Waiting = waiting();
	const unsubscribe: () => void = current.listen();
	await delay( 20 );
	current.songs.push( { audio: makeAudio( 2 ), meta: makeMeta( 'Kicked' ) } );
	current.broadcaster.kick();
	await until( (): boolean => 3 === current.calls() );
	t.is( current.chunks.length, 2 );
	// The second call is at the end of the song
	t.is( current.calls(), 3 );
	unsubscribe();
} );

test( 'Broadcaster keeps a kick that arrives while the provider is asked', async ( t ) => {
	let kicked: boolean = false;
	const current: Waiting = waiting( ( broadcaster: Broadcaster ): void => {
		if( !kicked ) {
			kicked = true;
			broadcaster.kick();
		}
	} );
	const unsubscribe: () => void = current.listen();
	await until( (): boolean => 2 === current.calls() );
	await delay( 20 );
	t.is( current.calls(), 2 );
	unsubscribe();
} );

test( 'Broadcaster ends the wait with its last listener and starts again with a new one', async ( t ) => {
	const current: Waiting = waiting();
	const first: () => void = current.listen();
	await delay( 20 );
	first();
	await delay( 20 );
	t.is( current.calls(), 1 );
	const second: () => void = current.listen();
	await delay( 20 );
	t.is( current.calls(), 2 );
	second();
} );

// ── pacing ────────────────────────────────────────────────────────────────────

const songFrames: number = 120;
const songMs: number = songFrames * 1152 / 44.1;

interface Paced {
	broadcaster: Broadcaster;
	/** A simulated clock: a pause of the broadcaster moves it on. */
	clock: { ms: number };
	/** Called at each pause, before the clock moves. */
	atPause: { run: () => void };
	/** When each song started. */
	starts: number[];
	/** The frames sent before each pause. */
	sentAtPause: number[];
	finished: Promise<void>;
}

/** Plays a song for each true of the list and finds none for a false, with a provider that takes 300 ms. */
function paced( available: boolean[] ): Paced {
	const clock: { ms: number } = { ms: 0 };
	const atPause: { run: () => void } = { run: (): void => {} };
	const starts: number[] = [];
	const sentAtPause: number[] = [];
	let sent: number = 0;
	const { promise: finished, resolve: finish }: PromiseWithResolvers<void> = Promise.withResolvers<void>();
	const broadcaster: Broadcaster = new Broadcaster( {
		provider: async (): Promise<Undefinedable<NextSong>> => {
			clock.ms += 300;
			const ready: Undefinedable<boolean> = available.shift();
			if( undefined === ready ) {
				finish();
			}
			return ready ? { audio: makeAudio( songFrames ), meta: makeMeta( 'Paced' ) } : undefined;
		},
		onListenersChange: () => {},
		onSongStart: (): void => { starts.push( clock.ms ); },
		now: (): number => clock.ms,
		sleep: async ( ms: number ): Promise<void> => {
			sentAtPause.push( sent );
			atPause.run();
			clock.ms += ms;
		}
	} );
	broadcaster.addListener( (): void => { sent++; }, false );
	return { broadcaster, clock, atPause, starts, sentAtPause, finished };
}

test( 'Broadcaster stays two seconds ahead of the sound, song after song', async ( t ) => {
	const current: Paced = paced( Array.from( { length: 20 }, (): boolean => true ) );
	await current.finished;
	t.is( current.starts.length, 20 );
	// The first song starts after 300 ms; the sound of song n starts n songs later
	const leads: number[] = current.starts.map( ( start: number, n: number ): number => 300 + n * songMs - start );
	t.true( leads.slice( 1 ).every( ( lead: number ): boolean => 1 > Math.abs( lead - 1700 ) ), `the lead at each start, less the 300 ms of the provider: ${ leads.map( Math.round ).join( ', ' ) }` );
} );

test( 'Broadcaster starts the clock again after a silence', async ( t ) => {
	const current: Paced = paced( [ true, false, true ] );
	await delay( 20 );
	const pauses: number = current.sentAtPause.length;
	current.clock.ms += 60000;
	current.broadcaster.kick();
	await current.finished;
	// Two seconds of sound at once, then one frame at a time
	t.is( current.sentAtPause[ pauses ] - songFrames, Math.floor( 2000 * 44.1 / 1152 ) + 1 );
} );

test( 'Broadcaster gives a new listener the sound the others still have ahead', async ( t ) => {
	const current: Paced = paced( [ true, true ] );
	const joins: number[] = [];
	const expected: number[] = [];
	current.atPause.run = (): void => {
		let received: number = 0;
		current.broadcaster.addListener( (): void => { received++; }, false )();
		joins.push( received );
		// The first frame starts after 300 ms, and each lasts songMs / songFrames
		expected.push( current.sentAtPause[ current.sentAtPause.length - 1 ] - Math.floor( ( current.clock.ms - 300 ) * songFrames / songMs ) );
	};
	await current.finished;
	t.true( 100 < joins.length );
	t.deepEqual( joins, expected );
} );

test( 'Broadcaster gives a listener that comes back the rest of the sound, on the same clock', async ( t ) => {
	const clock: { ms: number } = { ms: 0 };
	const { promise: ended, resolve: end }: PromiseWithResolvers<void> = Promise.withResolvers<void>();
	const songs: NextSong[] = [ { audio: makeAudio( 40 ), meta: makeMeta( 'First' ) }, { audio: makeAudio( songFrames ), meta: makeMeta( 'Second' ) } ];
	const pauses: number[] = [];
	let received: number = 0;
	const broadcaster: Broadcaster = new Broadcaster( {
		provider: async (): Promise<Undefinedable<NextSong>> => songs.shift(),
		onListenersChange: () => {},
		now: (): number => clock.ms,
		sleep: async ( ms: number ): Promise<void> => {
			pauses.push( received );
			clock.ms += ms;
			end();
		}
	} );
	broadcaster.addListener( (): void => {}, false )();
	await delay( 20 );
	// Half a second later: 20 of the 40 frames, the first of them half heard,
	// then the next song up to the frame that passes the 2 seconds
	clock.ms = 20.5 * songMs / songFrames;
	broadcaster.addListener( (): void => { received++; }, false );
	t.is( received, 20 );
	await ended;
	t.is( pauses[ 0 ], Math.floor( ( 2000 + 20.5 * songMs / songFrames ) * songFrames / songMs ) + 1 - 20 );
} );
