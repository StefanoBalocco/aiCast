import type { ExecutionContext } from 'ava';
import test from 'ava';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createSongProvider } from '#backend/provider.js';
import type { NextSong, SongProvider } from '#backend/broadcaster.js';
import { StateStore } from '#backend/state.js';
import type { NextOverride } from '#backend/state.js';
import { Keys } from '#backend/keys.js';
import type { Band, Config, Theme } from '#backend/keys.js';
import type { Undefinedable } from '#backend/types.js';
import { testBandId, textConfig } from './fixtures.js';

const bandKey: string = testBandId( 'test', 'en' );
const band: Band = { id: bandKey, style: 'test', name: 'Test Band', description: '', language: 'en' };

function makeConfig( themePrompts: readonly string[] ): Config {
	const themes: Theme[] = [];
	const cL1: number = themePrompts.length;
	for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
		themes.push( { band: bandKey, prompt: themePrompts[ iL1 ], enabled: true } );
	}
	return {
		stationName: 'test',
		listen: { host: '127.0.0.1', port: 8008 },
		dataDir: './data',
		bands: [ band ],
		themes,
		audio: { url: '', apiKey: '', api: 'acestep', model: '' },
		text: textConfig(),
		generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
	};
}

interface Request {
	themeKey: string;
	index: number;
	/** Tells the provider whether the song is there. */
	resolve: ( found: boolean ) => void;
}

interface Station {
	provider: SongProvider;
	stateStore: StateStore;
	statePath: string;
	/** The songs asked for, in order. */
	requests: Request[];
	kicks: () => number;
	stop: () => Promise<void>;
}

/** A provider whose songs are found or missing as the test says. */
async function station( prompts: readonly string[] ): Promise<Station> {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-provider-' ) );
	const statePath: string = path.join( tmpDir, 'state.json' );
	const stateStore: StateStore = new StateStore( statePath );
	const config: Config = makeConfig( prompts );
	const requests: Request[] = [];
	let kicks: number = 0;
	const provider: SongProvider = createSongProvider( {
		configStore: {
			config,
			entryForBandKey: ( bKey: string ): Undefinedable<Band> => ( bKey === bandKey ? band : undefined )
		},
		stateStore,
		generator: { kick: (): void => { kicks++; } },
		buildSong: async ( prompt: string, bKey: string, tKey: string, index: number ): Promise<Undefinedable<NextSong>> => {
			const found: boolean = await new Promise<boolean>( ( resolve: ( value: boolean ) => void ): void => { requests.push( { themeKey: tKey, index, resolve } ); } );
			return found ? { audio: Buffer.alloc( 0 ), meta: { prompt, bandName: 'Test Band', title: 'Test Song', index, bandKey: bKey, themeKey: tKey, position: 0 } } : undefined;
		}
	} );
	return { provider, stateStore, statePath, requests, kicks: (): number => kicks, stop: (): Promise<void> => fs.rm( tmpDir, { recursive: true } ) };
}

/** Answers the next requests of the provider and waits for its song. */
async function answer( current: Station, call: Promise<Undefinedable<NextSong>>, ...found: boolean[] ): Promise<Undefinedable<NextSong>> {
	for( const value of found ) {
		const seen: number = current.requests.length;
		current.requests[ seen - 1 ].resolve( value );
		await new Promise<void>( ( resolve: () => void ): void => { setImmediate( resolve ); } );
	}
	return call;
}

/** The songs asked for, as theme and number. */
function asked( current: Station ): Array<[ string, number ]> {
	return current.requests.map( ( request: Request ): [ string, number ] => [ request.themeKey, request.index ] );
}

const rain: string = Keys.themeKey( 'rain' );
const sun: string = Keys.themeKey( 'sun' );
const love: string = Keys.themeKey( 'love' );

test( 'a theme whose next number is missing is skipped, and gives that number once it is there', async ( t: ExecutionContext ): Promise<void> => {
	const current: Station = await station( [ 'rain', 'sun' ] );
	try {
		await current.stateStore.setLastPlayedIndex( bandKey, rain, 1 );
		const skipped: Undefinedable<NextSong> = await answer( current, current.provider(), false, true );
		t.deepEqual( asked( current ), [ [ rain, 2 ], [ sun, 1 ] ] );
		t.is( skipped?.meta.themeKey, sun );
		t.is( skipped?.meta.position, 1 );

		current.requests.length = 0;
		const back: Undefinedable<NextSong> = await answer( current, current.provider(), true );
		t.deepEqual( asked( current ), [ [ rain, 2 ] ] );
		t.is( back?.meta.index, 2 );
		t.is( current.kicks(), 0 );
	} finally {
		await current.stop();
	}
} );

test( 'with every next number missing there is no song and the generator is kicked once', async ( t: ExecutionContext ): Promise<void> => {
	const current: Station = await station( [ 'rain', 'sun' ] );
	try {
		const song: Undefinedable<NextSong> = await answer( current, current.provider(), false, false );
		t.is( song, undefined );
		t.deepEqual( asked( current ), [ [ rain, 1 ], [ sun, 1 ] ] );
		t.is( current.kicks(), 1 );
	} finally {
		await current.stop();
	}
} );

test( 'superseded override: O2 arrives while the song of O1 is read, O2 persists and the next call consumes it', async ( t: ExecutionContext ): Promise<void> => {
	const current: Station = await station( [ 'rain', 'love' ] );
	try {
		const o2: NextOverride = { bandKey, themeKey: love };
		await current.stateStore.setNext( bandKey, rain );
		const first: Promise<Undefinedable<NextSong>> = current.provider();
		await current.stateStore.setNext( o2.bandKey, o2.themeKey );
		t.is( await answer( current, first, true ), undefined );
		t.deepEqual( current.stateStore.getNext(), o2 );

		const reloaded: StateStore = new StateStore( current.statePath );
		await reloaded.load();
		t.deepEqual( reloaded.getNext(), o2 );

		const song: Undefinedable<NextSong> = await answer( current, current.provider(), true );
		t.is( song?.meta.themeKey, love );
		t.is( song?.meta.index, 1 );
		t.is( current.stateStore.getNext(), undefined );
		t.is( current.kicks(), 1 );
	} finally {
		await current.stop();
	}
} );

test( 'O1 missing while O2 arrives: no scan, and the next call consumes O2', async ( t: ExecutionContext ): Promise<void> => {
	const current: Station = await station( [ 'rain', 'sun', 'love' ] );
	try {
		const o2: NextOverride = { bandKey, themeKey: love };
		await current.stateStore.setNext( bandKey, rain );
		await current.stateStore.setCursor( bandKey, rain, 0 );
		const first: Promise<Undefinedable<NextSong>> = current.provider();
		await current.stateStore.setNext( o2.bandKey, o2.themeKey );
		t.is( await answer( current, first, false ), undefined );
		t.deepEqual( asked( current ), [ [ rain, 1 ] ] );
		t.deepEqual( current.stateStore.getNext(), o2 );

		const song: Undefinedable<NextSong> = await answer( current, current.provider(), true );
		t.is( song?.meta.themeKey, love );
		t.is( current.stateStore.getNext(), undefined );
		t.is( current.kicks(), 1 );
	} finally {
		await current.stop();
	}
} );

test( 'an override whose next number is missing stays set while the scan plays another theme', async ( t: ExecutionContext ): Promise<void> => {
	const current: Station = await station( [ 'rain', 'sun', 'love' ] );
	try {
		const o1: NextOverride = { bandKey, themeKey: rain };
		await current.stateStore.setLastPlayedIndex( bandKey, rain, 4 );
		await current.stateStore.setNext( o1.bandKey, o1.themeKey );
		await current.stateStore.setCursor( bandKey, rain, 0 );
		const song: Undefinedable<NextSong> = await answer( current, current.provider(), false, true );
		t.deepEqual( asked( current ), [ [ rain, 5 ], [ sun, 1 ] ] );
		t.is( song?.meta.themeKey, sun );
		t.deepEqual( current.stateStore.getNext(), o1 );
		t.is( current.kicks(), 0 );
	} finally {
		await current.stop();
	}
} );

for( const [ name, again ] of [ [ 'unchanged', false ], [ 'posted again', true ] ] as Array<[ string, boolean ]> ) {
	test( `an override ${ name } while its song is read is consumed`, async ( t: ExecutionContext ): Promise<void> => {
		const current: Station = await station( [ 'sun', 'rain' ] );
		try {
			await current.stateStore.setNext( bandKey, rain );
			const first: Promise<Undefinedable<NextSong>> = current.provider();
			if( again ) {
				await current.stateStore.setNext( bandKey, rain );
			}
			const song: Undefinedable<NextSong> = await answer( current, first, true );
			t.is( song?.meta.themeKey, rain );
			t.is( current.stateStore.getNext(), undefined );
			t.is( current.kicks(), 0 );

			const reloaded: StateStore = new StateStore( current.statePath );
			await reloaded.load();
			t.is( reloaded.getNext(), undefined );
		} finally {
			await current.stop();
		}
	} );
}

test( 'inactive override is cleared and the scan proceeds', async ( t: ExecutionContext ): Promise<void> => {
	const current: Station = await station( [ 'rain' ] );
	try {
		await current.stateStore.setNext( 'dead-band', 'dead-theme' );
		const first: Promise<Undefinedable<NextSong>> = current.provider();
		t.is( current.stateStore.getNext(), undefined );
		// Queued behind the clearing of the override: the scan has asked for its song
		await current.stateStore.setCursor( 'band-key', 'lyrics-key', 1 );
		const song: Undefinedable<NextSong> = await answer( current, first, true );
		t.is( song?.meta.themeKey, rain );

		const reloaded: StateStore = new StateStore( current.statePath );
		await reloaded.load();
		t.is( reloaded.getNext(), undefined );
	} finally {
		await current.stop();
	}
} );

test( 'no active slots: kicks the generator and returns undefined without scanning', async ( t: ExecutionContext ): Promise<void> => {
	const current: Station = await station( [] );
	try {
		t.is( await current.provider(), undefined );
		t.is( current.kicks(), 1 );
		t.is( current.requests.length, 0 );
	} finally {
		await current.stop();
	}
} );
