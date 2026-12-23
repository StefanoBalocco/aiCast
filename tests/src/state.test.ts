import test from 'ava';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { StateStore } from '#backend/state.js';
import type { NextOverride, PlayCursor } from '#backend/state.js';
import { Log } from '#backend/log.js';
import { Keys } from '#backend/keys.js';
import type { Undefinedable } from '#backend/types.js';
import { testBandId } from './fixtures.js';

test( 'slotPlays returns 0 for unknown bandKey', ( t ) => {
	const store: StateStore = new StateStore( '/tmp/nonexistent' );
	const plays: number = store.slotPlays( 'unknown', 'instrumental' );
	t.is( plays, 0 );
} );

test( 'setLastPlayedIndex persists and round-trips', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = testBandId( 'test', 'en' );
		const tKey: string = Keys.themeKey( 'rain' );

		const store1: StateStore = new StateStore( statePath );
		await store1.setLastPlayedIndex( bKey, tKey, 5 );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		const plays: number = store2.slotPlays( bKey, tKey );
		t.is( plays, 5 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'state.json.bak is created on second write', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = testBandId( 'test', 'en' );
		const tKey: string = 'instrumental';

		const store: StateStore = new StateStore( statePath );
		await store.setLastPlayedIndex( bKey, tKey, 1 );
		await store.setLastPlayedIndex( bKey, tKey, 2 );

		const files: string[] = await fs.readdir( tmpDir );
		t.true( files.includes( 'state.json' ) );
		t.true( files.includes( 'state.json.bak' ) );
		t.false( files.some( ( f: string ) => f.endsWith( '.tmp' ) ) );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'getCursor returns undefined initially', ( t ) => {
	const store: StateStore = new StateStore( '/tmp/nonexistent' );
	const cursor: Undefinedable<PlayCursor> = store.getCursor();
	t.is( cursor, undefined );
} );

test( 'setCursor and getCursor round-trip', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store1: StateStore = new StateStore( statePath );
		await store1.setCursor( 'band-key', 'lyrics-key', 5 );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		const cursor: Undefinedable<PlayCursor> = store2.getCursor();
		t.not( cursor, undefined );
		t.is( cursor?.bandKey, 'band-key' );
		t.is( cursor?.themeKey, 'lyrics-key' );
		t.is( cursor?.position, 5 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'reset all clears cursor', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store: StateStore = new StateStore( statePath );
		await store.setCursor( 'band-key', 'lyrics-key', 5 );

		await store.reset();

		const cursor: Undefinedable<PlayCursor> = store.getCursor();
		t.is( cursor, undefined );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'reset by bandKey preserves cursor', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = testBandId( 'test', 'en' );
		const tKey: string = Keys.themeKey( 'rain' );

		const store: StateStore = new StateStore( statePath );
		await store.setLastPlayedIndex( bKey, tKey, 5 );
		await store.setCursor( 'band-key', 'lyrics-key', 10 );

		await store.reset( bKey );

		const cursor: Undefinedable<PlayCursor> = store.getCursor();
		t.not( cursor, undefined );
		t.is( cursor?.bandKey, 'band-key' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'resetSlot zeroes a single slot lastPlayedIndex', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = testBandId( 'test', 'en' );
		const tKey: string = Keys.themeKey( 'rain' );

		const store: StateStore = new StateStore( statePath );
		await store.setLastPlayedIndex( bKey, tKey, 5 );
		t.is( store.slotPlays( bKey, tKey ), 5 );

		await store.resetSlot( bKey, tKey );
		t.is( store.slotPlays( bKey, tKey ), 0 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'new cursor shape {bandKey,themeKey,position} round-trips through save/load', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-newshape-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store1: StateStore = new StateStore( statePath );
		await store1.setCursor( 'sk2', 'instrumental', 3 );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		const cursor: Undefinedable<PlayCursor> = store2.getCursor();
		t.not( cursor, undefined );
		t.is( cursor?.bandKey, 'sk2' );
		t.is( cursor?.themeKey, 'instrumental' );
		t.is( cursor?.position, 3 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'reset all leaves playCursor out of state.json', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-nocursor-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store: StateStore = new StateStore( statePath );
		await store.setCursor( 'band-key', 'lyrics-key', 5 );
		await store.reset();

		const content: string = await fs.readFile( statePath, 'utf8' );
		const parsed: Record<string, unknown> = JSON.parse( content );
		t.false( 'playCursor' in parsed );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );


test( 'load accepts persisted playCursor with position 0', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-zeropos-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		await fs.writeFile( statePath, JSON.stringify( { entries: {}, playCursor: { bandKey: 'b', themeKey: 't', position: 0 } } ) );
		const store: StateStore = new StateStore( statePath );
		await store.load();
		const cursor: Undefinedable<PlayCursor> = store.getCursor();
		t.not( cursor, undefined );
		t.is( cursor?.bandKey, 'b' );
		t.is( cursor?.themeKey, 't' );
		t.is( cursor?.position, 0 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

type CursorReason = 'non-object' | 'missing fields' | 'invalid key types' | 'invalid position';

interface MalformedCursorCase {
	name: string;
	playCursorJson: string;
	reason: CursorReason;
}

const malformedCursorCases: MalformedCursorCase[] = [
	{ name: 'null', playCursorJson: JSON.stringify( null ), reason: 'non-object' },
	{ name: 'number primitive', playCursorJson: JSON.stringify( 42 ), reason: 'non-object' },
	{ name: 'string primitive', playCursorJson: JSON.stringify( 'cursor' ), reason: 'non-object' },
	{ name: 'array', playCursorJson: JSON.stringify( [] ), reason: 'missing fields' },
	{ name: 'empty object', playCursorJson: JSON.stringify( {} ), reason: 'missing fields' },
	{ name: 'missing themeKey and position', playCursorJson: JSON.stringify( { bandKey: 'b' } ), reason: 'missing fields' },
	{ name: 'missing position', playCursorJson: JSON.stringify( { bandKey: 'b', themeKey: 't' } ), reason: 'missing fields' },
	{ name: 'bandKey wrong type', playCursorJson: JSON.stringify( { bandKey: 1, themeKey: 't', position: 0 } ), reason: 'invalid key types' },
	{ name: 'themeKey wrong type', playCursorJson: JSON.stringify( { bandKey: 'b', themeKey: 2, position: 0 } ), reason: 'invalid key types' },
	{ name: 'position wrong type', playCursorJson: JSON.stringify( { bandKey: 'b', themeKey: 't', position: 'x' } ), reason: 'invalid key types' },
	{ name: 'negative position', playCursorJson: JSON.stringify( { bandKey: 'b', themeKey: 't', position: -1 } ), reason: 'invalid position' },
	{ name: 'fractional position', playCursorJson: JSON.stringify( { bandKey: 'b', themeKey: 't', position: 0.5 } ), reason: 'invalid position' },
	// 1e999 is the only way JSON text can represent a nonfinite number: JSON.parse yields Infinity
	{ name: 'nonfinite position', playCursorJson: '{ "bandKey": "b", "themeKey": "t", "position": 1e999 }', reason: 'invalid position' },
	// 1e308 is finite but exceeds MAX_SAFE_INTEGER: parseable, yet not a safe integer
	{ name: 'unsafe integer position', playCursorJson: JSON.stringify( { bandKey: 'b', themeKey: 't', position: 1e308 } ), reason: 'invalid position' },
	{ name: 'deeply nested bandKey', playCursorJson: JSON.stringify( { bandKey: { nested: [ 1, 2 ] }, themeKey: 't', position: 0 } ), reason: 'invalid key types' }
];

malformedCursorCases.forEach( ( cursorCase: MalformedCursorCase ): void => {
	test.serial( `load ignores malformed playCursor (${ cursorCase.name }), keeps counters and bytes, logs one bounded reason`, async ( t ) => {
		const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-malformedcursor-' ) );
		const messages: string[] = [];
		const originalLine: typeof Log.line = Log.line;
		Log.line = ( _tag: string, message: string ): void => {
			messages.push( message );
		};
		t.teardown( () => {
			Log.line = originalLine;
		} );
		try {
			const statePath: string = path.join( tmpDir, 'state.json' );
			const bKey: string = testBandId( 'test', 'en' );
			const tKey: string = Keys.themeKey( 'rain' );
			const content: string = '{ "entries": ' + JSON.stringify( { [ bKey ]: { themes: { [ tKey ]: { lastPlayedIndex: 5 } } } } ) + ', "totalPlays": 7, "playCursor": ' + cursorCase.playCursorJson + ' }';
			await fs.writeFile( statePath, content );
			const store: StateStore = new StateStore( statePath );
			await store.load();
			t.is( store.getCursor(), undefined );
			t.is( store.slotPlays( bKey, tKey ), 5 );
			t.is( store.totalPlays, 7 );
			const after: string = await fs.readFile( statePath, 'utf8' );
			t.is( after, content );
			t.deepEqual( messages, [ 'ignoring invalid playCursor: ' + cursorCase.reason ] );
		} finally {
			await fs.rm( tmpDir, { recursive: true } );
		}
	} );
} );

test.serial( 'load without playCursor field logs nothing and yields undefined cursor', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-nocursorlog-' ) );
	const messages: string[] = [];
	const originalLine: typeof Log.line = Log.line;
	Log.line = ( _tag: string, message: string ): void => {
		messages.push( message );
	};
	t.teardown( () => {
		Log.line = originalLine;
	} );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		await fs.writeFile( statePath, JSON.stringify( { entries: {}, totalPlays: 3 } ) );
		const store: StateStore = new StateStore( statePath );
		await store.load();
		t.is( store.getCursor(), undefined );
		t.deepEqual( messages, [] );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'totalPlays defaults to 0', ( t ) => {
	const store: StateStore = new StateStore( '/tmp/nonexistent' );
	t.is( store.totalPlays, 0 );
} );

test( 'incrementTotalPlays increments and persists', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-plays-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store1: StateStore = new StateStore( statePath );
		await store1.incrementTotalPlays();
		t.is( store1.totalPlays, 1 );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		t.is( store2.totalPlays, 1 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'resetTotalPlays resets to 0 and persists', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-reset-plays-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store1: StateStore = new StateStore( statePath );
		await store1.incrementTotalPlays();
		await store1.incrementTotalPlays();
		t.is( store1.totalPlays, 2 );

		await store1.resetTotalPlays();
		t.is( store1.totalPlays, 0 );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		t.is( store2.totalPlays, 0 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'reset() does not affect totalPlays', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-reset-independent-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = testBandId( 'test', 'en' );
		const tKey: string = Keys.themeKey( 'rain' );

		const store: StateStore = new StateStore( statePath );
		await store.setLastPlayedIndex( bKey, tKey, 5 );
		await store.incrementTotalPlays();
		await store.incrementTotalPlays();
		t.is( store.totalPlays, 2 );

		await store.reset();
		t.is( store.totalPlays, 2 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'setNext and getNext survive save/load', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-next-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store1: StateStore = new StateStore( statePath );
		await store1.setNext( 'band-key', 'lyrics-key' );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		const next: Undefinedable<NextOverride> = store2.getNext();
		t.not( next, undefined );
		t.is( next?.bandKey, 'band-key' );
		t.is( next?.themeKey, 'lyrics-key' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'clearNext removes nextOverride from disk and reload returns undefined', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-clearnext-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store1: StateStore = new StateStore( statePath );
		await store1.setNext( 'band-key', 'lyrics-key' );
		await store1.clearNext();

		const content: string = await fs.readFile( statePath, 'utf8' );
		const parsed: Record<string, unknown> = JSON.parse( content );
		t.false( 'nextOverride' in parsed );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		t.is( store2.getNext(), undefined );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'reset() removes nextOverride from disk and reload returns undefined', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-resetnext-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store1: StateStore = new StateStore( statePath );
		await store1.setNext( 'band-key', 'lyrics-key' );
		await store1.reset();

		const content: string = await fs.readFile( statePath, 'utf8' );
		const parsed: Record<string, unknown> = JSON.parse( content );
		t.false( 'nextOverride' in parsed );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		t.is( store2.getNext(), undefined );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'reset( bKey ) preserves nextOverride across reload', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-resetnext-band-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = testBandId( 'test', 'en' );
		const tKey: string = Keys.themeKey( 'rain' );

		const store1: StateStore = new StateStore( statePath );
		await store1.setLastPlayedIndex( bKey, tKey, 5 );
		await store1.setNext( 'band-key', 'lyrics-key' );
		await store1.reset( bKey );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		const next: Undefinedable<NextOverride> = store2.getNext();
		t.not( next, undefined );
		t.is( next?.bandKey, 'band-key' );
		t.is( next?.themeKey, 'lyrics-key' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'load tolerates malformed persisted nextOverride and yields undefined', async ( t ) => {
	const malformed: unknown[] = [ null, [], 'override', 42, {}, { themeKey: 't' }, { bandKey: 'b' }, { bandKey: 1, themeKey: 't' }, { bandKey: 'b', themeKey: 2 } ];
	for( const nextOverride of malformed ) {
		const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-badnext-' ) );
		try {
			const statePath: string = path.join( tmpDir, 'state.json' );
			await fs.writeFile( statePath, JSON.stringify( { entries: {}, nextOverride } ) );
			const store: StateStore = new StateStore( statePath );
			await store.load();
			t.is( store.getNext(), undefined );
		} finally {
			await fs.rm( tmpDir, { recursive: true } );
		}
	}
} );

test( 'nextOverride and playCursor coexist and survive reload', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-both-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store1: StateStore = new StateStore( statePath );
		await store1.setCursor( 'band-key', 'lyrics-key', 3 );
		await store1.setNext( 'band-key', 'lyrics-key' );

		const content: string = await fs.readFile( statePath, 'utf8' );
		const parsed: Record<string, unknown> = JSON.parse( content );
		t.true( 'playCursor' in parsed );
		t.true( 'nextOverride' in parsed );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		const cursor: Undefinedable<PlayCursor> = store2.getCursor();
		const next: Undefinedable<NextOverride> = store2.getNext();
		t.not( cursor, undefined );
		t.is( cursor?.bandKey, 'band-key' );
		t.is( cursor?.position, 3 );
		t.not( next, undefined );
		t.is( next?.bandKey, 'band-key' );
		t.is( next?.themeKey, 'lyrics-key' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'concurrent mutators serialize persistence: disk matches final memory with no tmp files', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-concurrent-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = testBandId( 'test', 'en' );
		const tKey: string = Keys.themeKey( 'rain' );

		const store: StateStore = new StateStore( statePath );
		await Promise.all( [
			store.setLastPlayedIndex( bKey, tKey, 1 ),
			store.setCursor( 'band-key', 'lyrics-key', 5 ),
			store.setNext( 'band-key', 'lyrics-key' ),
			store.incrementTotalPlays(),
			store.resetSlot( bKey, tKey ),
			store.incrementTotalPlays(),
			store.clearNext(),
			store.resetTotalPlays()
		] );

		const reloaded: StateStore = new StateStore( statePath );
		await reloaded.load();
		t.is( reloaded.slotPlays( bKey, tKey ), 0 );
		const cursor: Undefinedable<PlayCursor> = reloaded.getCursor();
		t.not( cursor, undefined );
		t.is( cursor?.bandKey, 'band-key' );
		t.is( cursor?.position, 5 );
		t.is( reloaded.getNext(), undefined );
		t.is( reloaded.totalPlays, 0 );

		const files: string[] = await fs.readdir( tmpDir );
		t.false( files.some( ( f: string ) => f.endsWith( '.tmp' ) ) );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'clearNextIf with matching override clears and persists', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-clearnextif-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store1: StateStore = new StateStore( statePath );
		await store1.setNext( 'band-key', 'lyrics-key' );

		const cleared: boolean = await store1.clearNextIf( { bandKey: 'band-key', themeKey: 'lyrics-key' } );
		t.true( cleared );
		t.is( store1.getNext(), undefined );

		const content: string = await fs.readFile( statePath, 'utf8' );
		const parsed: Record<string, unknown> = JSON.parse( content );
		t.false( 'nextOverride' in parsed );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		t.is( store2.getNext(), undefined );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'clearNextIf with mismatching override preserves the later override and writes nothing', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-clearnextif-mismatch-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store: StateStore = new StateStore( statePath );
		await store.setNext( 'band-key', 'lyrics-key' );
		await store.setNext( 'band-key', 'other-key' );
		const before: string = await fs.readFile( statePath, 'utf8' );

		const cleared: boolean = await store.clearNextIf( { bandKey: 'band-key', themeKey: 'lyrics-key' } );
		t.false( cleared );

		const after: string = await fs.readFile( statePath, 'utf8' );
		t.is( after, before );
		const next: Undefinedable<NextOverride> = store.getNext();
		t.not( next, undefined );
		t.is( next?.themeKey, 'other-key' );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		const reloadedNext: Undefinedable<NextOverride> = store2.getNext();
		t.not( reloadedNext, undefined );
		t.is( reloadedNext?.themeKey, 'other-key' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'clearNextIf with no override returns false and writes no file', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-clearnextif-empty-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const store: StateStore = new StateStore( statePath );

		const cleared: boolean = await store.clearNextIf( { bandKey: 'band-key', themeKey: 'lyrics-key' } );
		t.false( cleared );

		let exists: boolean = true;
		try {
			await fs.access( statePath );
		} catch( error: unknown ) {
			exists = false;
		}
		t.false( exists );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'failed write rejects the caller but a later queued mutation still runs', async ( t ) => {
	const tmpRoot: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-failwrite-' ) );
	await fs.rm( tmpRoot, { recursive: true } );
	try {
		const statePath: string = path.join( tmpRoot, 'state.json' );
		const store: StateStore = new StateStore( statePath );

		const first: Promise<void> = store.incrementTotalPlays();
		await t.throwsAsync( first );
		t.is( store.totalPlays, 1 );

		// The directory now exists, so a mutation queued after the failed write
		// must still run its own write instead of inheriting the stale rejection.
		await fs.mkdir( tmpRoot );
		const second: Promise<void> = store.incrementTotalPlays();
		await second;
		t.is( store.totalPlays, 2 );

		const reloaded: StateStore = new StateStore( statePath );
		await reloaded.load();
		t.is( reloaded.totalPlays, 2 );
	} finally {
		await fs.rm( tmpRoot, { recursive: true } );
	}
} );
