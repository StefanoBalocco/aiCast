import test from 'ava';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Library } from '#backend/library.js';
import { Keys } from '#backend/keys.js';
import { testBandId } from './fixtures.js';

test( 'fileStem formats correctly', ( t ) => {
	const sA: string = testBandId( 'dark pop', 'en' );
	const lA: string = Keys.themeKey( 'rain' );
	const name: string = Library.fileStem( sA, lA, 1 );
	t.true( name.includes( sA ) );
	t.true( name.includes( lA ) );
	t.true( name.endsWith( '_00001' ) );
} );

test( 'the library counts the MP3 files of one band and theme', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-lib-' ) );
	try {
		const libDir: string = path.join( tmpDir, 'library' );
		await fs.mkdir( libDir );

		const sA: string = testBandId( 'dark pop', 'en' );
		const lA: string = Keys.themeKey( 'rain' );

		// Create files
		await fs.writeFile( path.join( libDir, Library.fileStem( sA, lA, 1 ) + '.mp3' ), 'data' );
		await fs.writeFile( path.join( libDir, Library.fileStem( sA, lA, 3 ) + '.mp3' ), 'data' );
		await fs.writeFile( path.join( libDir, Library.fileStem( sA, 'instrumental', 1 ) + '.mp3' ), 'data' );
		await fs.writeFile( path.join( libDir, 'garbage.mp3' ), 'data' );

		const library: Library = new Library( libDir );
		t.is( await library.countReady( sA, lA, 0 ), 2 );
		t.is( await library.countReady( sA, 'instrumental', 0 ), 1 );
		t.is( await new Library( path.join( tmpDir, 'missing' ) ).countReady( sA, lA, 0 ), 0 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'has() tells whether a file of a song is saved', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-lib-' ) );
	try {
		const sA: string = testBandId( 'dark pop', 'en' );
		const lA: string = Keys.themeKey( 'rain' );
		await fs.writeFile( path.join( tmpDir, Library.fileStem( sA, lA, 2 ) + '.mp3' ), 'data' );
		await fs.writeFile( path.join( tmpDir, Library.fileStem( sA, lA, 3 ) + '.txt' ), 'data' );

		const library: Library = new Library( tmpDir );
		t.true( await library.has( sA, lA, 2, 'mp3' ) );
		t.false( await library.has( sA, lA, 2, 'txt' ) );
		t.true( await library.has( sA, lA, 3, 'txt' ) );
		t.false( await library.has( sA, lA, 3, 'mp3' ) );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'countReady counts files after lastPlayed', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-lib-' ) );
	try {
		const libDir: string = path.join( tmpDir, 'library' );
		await fs.mkdir( libDir );

		const sA: string = testBandId( 'dark pop', 'en' );
		const lA: string = Keys.themeKey( 'rain' );

		await fs.writeFile( path.join( libDir, Library.fileStem( sA, lA, 1 ) + '.mp3' ), 'data' );
		await fs.writeFile( path.join( libDir, Library.fileStem( sA, lA, 3 ) + '.mp3' ), 'data' );

		const library: Library = new Library( libDir );

		const count1: number = await library.countReady( sA, lA, 0 );
		t.is( count1, 2 );

		const count2: number = await library.countReady( sA, lA, 1 );
		t.is( count2, 1 );

		const count3: number = await library.countReady( sA, lA, 3 );
		t.is( count3, 0 );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );
