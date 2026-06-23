import test from 'ava';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { StateStore } from '#dist/state.js';
import { Keys } from '#dist/keys.js';

test( 'slotPlays returns 0 for unknown bandKey', ( t ) => {
	const store: StateStore = new StateStore( '/tmp/nonexistent' );
	const plays: number = store.slotPlays( 'unknown', 'instrumental' );
	t.is( plays, 0 );
} );

test( 'entryPlays returns 0 for unknown bandKey', ( t ) => {
	const store: StateStore = new StateStore( '/tmp/nonexistent' );
	const plays: number = store.entryPlays( 'unknown' );
	t.is( plays, 0 );
} );

test( 'setLastPlayedIndex persists and round-trips', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = Keys.bandKey( 'test', 'en' );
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

test( 'entryPlays sums over all slots', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = Keys.bandKey( 'test', 'en' );
		const tKey1: string = Keys.themeKey( 'rain' );
		const tKey2: string = Keys.themeKey( 'love' );

		const store1: StateStore = new StateStore( statePath );
		await store1.setLastPlayedIndex( bKey, tKey1, 3 );
		await store1.setLastPlayedIndex( bKey, tKey2, 4 );

		const store2: StateStore = new StateStore( statePath );
		await store2.load();
		const plays: number = store2.entryPlays( bKey );
		t.is( plays, 7 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'state.json.bak is created on second write', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = Keys.bandKey( 'test', 'en' );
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
	const cursor = store.getCursor();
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
		const cursor = store2.getCursor();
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

		const cursor = store.getCursor();
		t.is( cursor, undefined );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'reset by bandKey preserves cursor', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		const bKey: string = Keys.bandKey( 'test', 'en' );
		const tKey: string = Keys.themeKey( 'rain' );

		const store: StateStore = new StateStore( statePath );
		await store.setLastPlayedIndex( bKey, tKey, 5 );
		await store.setCursor( 'band-key', 'lyrics-key', 10 );

		await store.reset( bKey );

		const cursor = store.getCursor();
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
		const bKey: string = Keys.bandKey( 'test', 'en' );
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
		const cursor = store2.getCursor();
		t.not( cursor, undefined );
		t.is( cursor?.bandKey, 'sk2' );
		t.is( cursor?.themeKey, 'instrumental' );
		t.is( cursor?.position, 3 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'reset all does not write playCursor: null to state.json', async ( t ) => {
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

test( 'load ignores null playCursor field in state.json', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-state-nullcursor-' ) );
	try {
		const statePath: string = path.join( tmpDir, 'state.json' );
		// Write state with playCursor: null (old format)
		await fs.writeFile( statePath, JSON.stringify( { entries: {}, playCursor: null } ) );
		const store: StateStore = new StateStore( statePath );
		await store.load();
		const cursor = store.getCursor();
		t.is( cursor, undefined );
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
		const bKey: string = Keys.bandKey( 'test', 'en' );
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
