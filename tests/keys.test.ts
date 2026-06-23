import test from 'ava';
import { Keys } from '#dist/keys.js';

test( 'Keys.bandKey produces 32 lowercase hex chars', ( t ) => {
	const key: string = Keys.bandKey( 'test', 'en' );
	t.is( key.length, 32 );
	t.true( /^[0-9a-f]{32}$/.test( key ) );
} );

test( 'Keys.bandKey is case and whitespace insensitive', ( t ) => {
	const key1: string = Keys.bandKey( 'Dark Pop ', 'EN' );
	const key2: string = Keys.bandKey( 'dark pop', 'en' );
	t.is( key1, key2 );
} );

test( 'different language produces different bandKey', ( t ) => {
	const key1: string = Keys.bandKey( 'test', 'en' );
	const key2: string = Keys.bandKey( 'test', 'fr' );
	t.not( key1, key2 );
} );

test( 'Keys.themeKey returns instrumental literal for missing prompt', ( t ) => {
	t.is( Keys.themeKey( undefined ), 'instrumental' );
	t.is( Keys.themeKey( '' ), 'instrumental' );
	t.is( Keys.themeKey( '   ' ), 'instrumental' );
} );

test( 'Keys.themeKey returns instrumental literal for literal instrumental', ( t ) => {
	// Literal "instrumental" is normal text and hashes normally
	const key: string = Keys.themeKey( 'instrumental' );
	t.is( key.length, 32 );
	t.true( /^[0-9a-f]{32}$/.test( key ) );
	// Only missing/empty prompt returns the literal instrumentalLiteral
	t.is( Keys.themeKey( undefined ), 'instrumental' );
	t.is( Keys.themeKey( '' ), 'instrumental' );
} );

test( 'Keys.themeKey produces 32 lowercase hex chars for non-instrumental themes', ( t ) => {
	const key: string = Keys.themeKey( 'a song about rain' );
	t.is( key.length, 32 );
	t.true( /^[0-9a-f]{32}$/.test( key ) );
} );

test( 'Keys.themeKey is case insensitive', ( t ) => {
	const key1: string = Keys.themeKey( 'rain' );
	const key2: string = Keys.themeKey( 'RAIN' );
	t.is( key1, key2 );
} );

test( 'Keys.bandKey with undefined or empty language equals key for en', ( t ) => {
	const keyUndefined: string = Keys.bandKey( 'test', undefined );
	const keyEmpty: string = Keys.bandKey( 'test', '' );
	const keyEn: string = Keys.bandKey( 'test', 'en' );
	t.is( keyUndefined, keyEn );
	t.is( keyEmpty, keyEn );
} );
