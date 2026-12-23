import test from 'ava';
import { TextServices } from '#backend/services.js';
import type { TextConfig, TextService } from '#backend/keys.js';
import { textConfig } from './fixtures.js';

test( 'types lists the service types', ( t ) => {
	t.deepEqual( [ ...TextServices.types ], [ 'openai', 'anthropic' ] );
} );

test( 'standardLevels lists the level names from least to most', ( t ) => {
	t.deepEqual( [ ...TextServices.standardLevels ], [ 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max' ] );
} );

test( 'baseUrl trims the address and its trailing slashes', ( t ) => {
	t.is( TextServices.baseUrl( { url: '  http://localhost:8080/api/v1/// ' } ), 'http://localhost:8080/api/v1' );
} );

test( 'usable needs an enabled service with an address and a model', ( t ) => {
	const text: TextConfig = textConfig();
	t.is( TextServices.usable( text ), text.services[ 0 ] );
	t.is( TextServices.usable( { active: '', services: [] } ), undefined );
	t.is( TextServices.usable( textConfig( { model: '  ' } ) ), undefined );
	t.is( TextServices.usable( textConfig( { url: ' ' } ) ), undefined );
	t.is( TextServices.usable( textConfig( { enabled: false } ) ), undefined );
} );

test( 'usable takes the first usable service from the chosen one, wrapping around', ( t ) => {
	const services: TextService[] = [ 'first', 'second', 'third' ].map( ( name: string ): TextService => textConfig( { id: name } ).services[ 0 ] );
	const text: TextConfig = { active: 'second', services: services };
	t.is( TextServices.usable( text ), services[ 1 ] );
	services[ 1 ].enabled = false;
	t.is( TextServices.usable( text ), services[ 2 ] );
	services[ 2 ].model = '';
	t.is( TextServices.usable( text ), services[ 0 ] );
	services[ 0 ].url = '';
	t.is( TextServices.usable( text ), undefined );
} );
