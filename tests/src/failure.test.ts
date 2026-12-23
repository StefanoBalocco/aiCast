import test from 'ava';
import { Failure } from '#backend/failure.js';

test( 'Failure describes itself by category and keeps the detail in its message', ( t ) => {
	const failure: Failure = new Failure( 'AceStep task failed', 'upstream text' );
	t.is( failure.message, 'AceStep task failed: upstream text' );
	t.is( Failure.describe( failure ), 'AceStep task failed' );
} );

test( 'Failure without a detail uses the category as its message', ( t ) => {
	t.is( new Failure( 'Empty response' ).message, 'Empty response' );
} );

test( 'Failure.describe reduces any other error to its class and code', ( t ) => {
	t.is( Failure.describe( new Error( 'private text' ) ), 'Error' );
	t.is( Failure.describe( Object.assign( new Error( 'private text' ), { code: 'ENOSPC' } ) ), 'Error (ENOSPC)' );
	t.is( Failure.describe( new TypeError( 'private text', { cause: { code: 'ECONNREFUSED' } } ) ), 'TypeError (ECONNREFUSED)' );
} );

test( 'Failure.describe drops names and codes that are not plain identifiers', ( t ) => {
	const error: Error = Object.assign( new Error( 'x' ), { name: 'private text', code: 'private text' } );
	t.is( Failure.describe( error ), 'Error' );
	t.is( Failure.describe( 'private text' ), 'unknown error' );
} );
