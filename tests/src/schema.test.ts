import test from 'ava';
import { Settings } from '#backend/schema.js';
import type { ConfigPatchResult } from '#backend/schema.js';
import { ConfigStore } from '#backend/config.js';
import { apiErrorMessages } from '#frontend/error-messages.js';
import type { Config, TextService } from '#backend/keys.js';
import { textConfig, textServiceId } from './fixtures.js';

// Marks a field to be removed from the configuration
const missing: symbol = Symbol( 'missing' );

function baseConfig(): Record<string, unknown> {
	return { ...ConfigStore.defaultConfig(), streamListen: { host: '0.0.0.0', port: 9000 } };
}

function errors( raw: unknown ): string[] {
	const checked: ConfigPatchResult = Settings.check( raw );
	return 'errors' in checked ? checked.errors : [];
}

function withValue( path: string, value: unknown ): Record<string, unknown> {
	const returnValue: Record<string, unknown> = baseConfig();
	const keys: string[] = path.split( '.' );
	const last: string = keys.pop() as string;
	const target: Record<string, unknown> = keys.reduce<Record<string, unknown>>( ( node: Record<string, unknown>, key: string ): Record<string, unknown> => node[ key ] as Record<string, unknown>, returnValue );
	if( missing === value ) {
		delete target[ last ];
	} else {
		target[ last ] = value;
	}
	return returnValue;
}

const text: string = 'must be a non-empty string';
const port: string = 'must be an integer between 1 and 65535';
const section: string = 'must be an object';
const duration: string = 'must be an integer between 10 and 600';
const steps: string = 'must be an integer between 1 and 200';
const quality: string = 'must be an integer between 0 and 8';
const lookahead: string = 'must be an integer >= 1';
const api: string = 'must be one of: acestep, acestep.cpp, audio.cpp';

const rows: Array<[ string, string, unknown[] ]> = [
	[ 'stationName', text, [ missing, 5, '  ' ] ],
	[ 'dataDir', text, [ missing, 5, '' ] ],
	[ 'listen.host', text, [ missing, 5, ' ' ] ],
	[ 'streamListen.host', text, [ missing, 5, '' ] ],
	[ 'audio.url', text, [ missing, 5, '' ] ],
	[ 'listen.port', port, [ missing, '80', 0, 65536, 80.5 ] ],
	[ 'streamListen.port', port, [ missing, '80', 0, 65536, 80.5 ] ],
	[ 'listen', section, [ missing, 'x', null, [] ] ],
	[ 'streamListen', section, [ 5, null, [] ] ],
	[ 'audio', section, [ missing, 'x', null, [] ] ],
	[ 'generation', section, [ missing, 'x', null, [] ] ],
	[ 'audio.apiKey', 'must be a string', [ missing, 5, null ] ],
	[ 'audio.api', api, [ missing, 5, 'suno' ] ],
	[ 'generation.audioDuration', duration, [ missing, '120', 9, 601, 10.5 ] ],
	[ 'generation.inferenceSteps', steps, [ null, '8', 0, 201, 1.5 ] ],
	[ 'generation.quality', quality, [ '2', null, -1, 9, 1.5 ] ],
	[ 'generation.lookahead', lookahead, [ missing, '1', 0, 1.5 ] ],
	[ 'generation.disableRejectedThemes', 'must be a boolean', [ null, 'true', 0, 1 ] ]
];

test( 'Settings.check accepts a valid configuration', ( t ) => {
	for( const config of [ baseConfig(), ConfigStore.defaultConfig() ] ) {
		t.deepEqual( Settings.check( config ), { config: config as Config } );
	}
} );

test( 'Settings.check accepts an absent quality', ( t ) => {
	t.deepEqual( errors( withValue( 'generation.quality', missing ) ), [] );
} );

for( const [ path, message, values ] of rows ) {
	test( `Settings.check reports ${ path } once, with its full path`, ( t ) => {
		for( const value of values ) {
			t.deepEqual( errors( withValue( path, value ) ), [ `${ path } ${ message }` ], `value ${ String( JSON.stringify( value ) ?? 'missing' ) }` );
		}
	} );
}

test( 'Settings.check asks audio.cpp for a model id', ( t ) => {
	const message: string[] = [ 'audio.model must be a non-empty string' ];
	const audio: Record<string, unknown> = { url: 'http://localhost:8080', apiKey: '', api: 'audio.cpp' };
	t.deepEqual( errors( withValue( 'audio', { ...audio, model: 'ace-music-flash' } ) ), [] );
	for( const model of [ '', ' ', 5, undefined ] ) {
		t.deepEqual( errors( withValue( 'audio', { ...audio, model } ) ), message );
	}
	t.deepEqual( errors( withValue( 'audio', { ...audio, api: 'acestep', model: '' } ) ), [] );
	t.deepEqual( errors( withValue( 'audio', { ...audio, api: 'acestep' } ) ), message );
	t.deepEqual( apiErrorMessages( { errors: message }, 'x' ), message );
} );

test( 'the default configuration leaves the inference steps out', ( t ) => {
	t.false( 'inferenceSteps' in ConfigStore.defaultConfig().generation );
	t.deepEqual( errors( baseConfig() ), [] );
} );

test( 'rejected themes stay on by default', ( t ) => {
	t.false( ConfigStore.defaultConfig().generation.disableRejectedThemes );
	t.deepEqual( errors( withValue( 'generation.disableRejectedThemes', missing ) ), [] );
} );

test( 'Settings.check reports a streamListen equal to listen', ( t ) => {
	const config: Record<string, unknown> = baseConfig();
	config.streamListen = { ...config.listen as Record<string, unknown> };
	t.deepEqual( errors( config ), [ 'streamListen must differ from listen (same host and port)' ] );
} );

test( 'Settings.check reports every invalid field', ( t ) => {
	const config: Record<string, unknown> = withValue( 'stationName', 5 );
	config.generation = { audioDuration: 1, inferenceSteps: 8, lookahead: 1 };
	t.deepEqual( errors( config ), [ `stationName ${ text }`, `generation.audioDuration ${ duration }` ] );
} );

test( 'Settings.check drops unknown members', ( t ) => {
	const config: Record<string, unknown> = withValue( 'listen.extra', true );
	config.extra = { anything: 1 };
	const known: Record<string, unknown> = structuredClone( config );
	delete known.extra;
	delete ( known.listen as Record<string, unknown> ).extra;
	t.deepEqual( Settings.check( config ), { config: known as unknown as Config } );
} );

test( 'Settings.check requires a plain object', ( t ) => {
	for( const value of [ undefined, null, 5, 'x', [] ] ) {
		t.deepEqual( errors( value ), [ 'Config must be an object' ] );
	}
} );

const idMessage: string = 'must be 32 lowercase hex characters';
const level: string = 'must be 1 to 32 letters, digits, hyphens or underscores';
const temperature: string = 'must be a number between 0.75 and 2';
const serviceTypes: string = 'must be one of: openai, anthropic';
const anthropicLevel: string = 'must be one of: none, minimal, low, medium, high, xhigh, max';

// Member of the only service, message, rejected values
const serviceRows: Array<[ string, string, unknown[] ]> = [
	[ 'name', 'must be a string', [ missing, 5, null ] ],
	[ 'enabled', 'must be a boolean', [ missing, 'true', 1 ] ],
	[ 'url', text, [ missing, 5, '' ] ],
	[ 'type', serviceTypes, [ missing, 5, 'ollama' ] ],
	[ 'apiKey', 'must be a string', [ missing, 5, null ] ],
	[ 'model', 'must be a string', [ missing, 5, null ] ],
	[ 'reasoningEffort', level, [ '', 5, null, 'très', 'x'.repeat( 33 ) ] ],
	[ 'temperature', temperature, [ '1', null, 0.5, 2.5, NaN ] ],
	[ 'sessionHeader', 'must be a boolean', [ 'true', 1, null ] ]
];

function withService( member: string, value: unknown ): Record<string, unknown> {
	const config: Record<string, unknown> = { ...baseConfig(), text: textConfig() };
	const service: Record<string, unknown> = ( config.text as { services: Array<Record<string, unknown>> } ).services[ 0 ];
	if( missing === value ) {
		delete service[ member ];
	} else {
		service[ member ] = value;
	}
	return config;
}

function textErrors( value: unknown ): string[] {
	return errors( { ...baseConfig(), text: value } );
}

for( const [ member, message, values ] of serviceRows ) {
	test( `Settings.check reports text.services[0].${ member } once`, ( t ) => {
		for( const value of values ) {
			t.deepEqual( errors( withService( member, value ) ), [ `text.services[0].${ member } ${ message }` ], `value ${ String( JSON.stringify( value ) ?? 'missing' ) }` );
		}
	} );
}

test( 'Settings.check reports a service id of the wrong shape', ( t ) => {
	for( const value of [ 'abc', 'A'.repeat( 32 ) ] ) {
		t.deepEqual( textErrors( { active: value, services: textConfig( { id: value } ).services } ), [ `text.services[0].id ${ idMessage }` ] );
	}
	t.deepEqual( textErrors( { active: 5, services: textConfig( { id: 5 as unknown as string } ).services } ), [ 'text.active must be the id of a service', `text.services[0].id ${ idMessage }` ] );
} );

test( 'Settings.check accepts optional members and an empty list', ( t ) => {
	t.deepEqual( textErrors( textConfig( { model: '', reasoningEffort: 'x_High-2', temperature: 0.75, sessionHeader: true } ) ), [] );
	t.deepEqual( textErrors( textConfig( { type: 'anthropic', reasoningEffort: 'xhigh', temperature: 2, sessionHeader: false } ) ), [] );
	t.deepEqual( textErrors( { active: '', services: [] } ), [] );
} );

test( 'Settings.check requires a standard level for an anthropic service', ( t ) => {
	t.deepEqual( textErrors( textConfig( { type: 'anthropic', reasoningEffort: 'turbo' } ) ), [ `text.services[0].reasoningEffort ${ anthropicLevel }` ] );
	t.deepEqual( textErrors( textConfig( { type: 'anthropic', reasoningEffort: 'très' } ) ), [ `text.services[0].reasoningEffort ${ level }` ] );
} );

test( 'Settings.check requires the url of every service', ( t ) => {
	t.deepEqual( textErrors( textConfig( { type: 'anthropic', url: '' } ) ), [ `text.services[0].url ${ text }` ] );
} );

test( 'Settings.check reports a text section, list or entry of the wrong kind', ( t ) => {
	t.deepEqual( textErrors( 'x' ), [ 'text must be an object' ] );
	t.deepEqual( textErrors( undefined ), [ 'text must be an object' ] );
	t.deepEqual( textErrors( { active: '', services: {} } ), [ 'text.services must be an array' ] );
	t.deepEqual( textErrors( { active: '', services: [ 5 ] } ), [ 'text.services[0] must be an object' ] );
} );

test( 'Settings.check reports a repeated service id', ( t ) => {
	const service: unknown = textConfig().services[ 0 ];
	const other: unknown = textConfig( { url: 'http://other/v1' } ).services[ 0 ];
	t.deepEqual( textErrors( { active: textServiceId, services: [ service, other ] } ), [ 'text.services[1] duplicates text.services[0]: same id' ] );
} );

test( 'Settings.check requires active to name a service, and to be empty with an empty list', ( t ) => {
	const services: unknown = textConfig().services;
	for( const active of [ undefined, '', 'f'.repeat( 32 ), 0 ] ) {
		t.deepEqual( textErrors( { active, services } ), [ 'text.active must be the id of a service' ] );
	}
	t.deepEqual( textErrors( { active: textServiceId, services: [] } ), [ 'text.active must be the id of a service' ] );
} );

test( 'Settings.check reports services with the same type and address', ( t ) => {
	const second: string = 'f'.repeat( 32 );
	const pair: ( first: Partial<TextService>, other: Partial<TextService> ) => string[] = ( first: Partial<TextService>, other: Partial<TextService> ): string[] => textErrors( { active: textServiceId, services: [ textConfig( first ).services[ 0 ], textConfig( { ...other, id: second } ).services[ 0 ] ] } );
	const duplicate: string[] = [ 'text.services[1] duplicates text.services[0]: same type and address' ];
	t.deepEqual( pair( { url: 'http://example.com/v1' }, { url: ' HTTP://Example.COM/v1// ' } ), duplicate );
	t.deepEqual( pair( { url: 'http://example.com' }, { url: 'http://example.com/', name: 'Other' } ), duplicate );
	t.deepEqual( pair( { url: 'not a url' }, { url: 'not a url/' } ), duplicate );
	t.deepEqual( pair( { url: 'http://example.com/v1' }, { url: 'http://example.com/V1' } ), [] );
	t.deepEqual( pair( { url: 'http://example.com/v1' }, { url: 'http://example.com/v1', type: 'anthropic' } ), [] );
	t.deepEqual( pair( { url: '' }, { url: '' } ), [ `text.services[0].url ${ text }`, `text.services[1].url ${ text }` ] );
} );

const bandId: string = 'a'.repeat( 32 );
const band: Record<string, unknown> = { id: bandId, name: '', style: 'dark pop', description: '' };
const theme: Record<string, unknown> = { band: bandId, prompt: 'rain', enabled: true };

function library( bands: unknown, themes: unknown ): Record<string, unknown> {
	return { ...baseConfig(), bands, themes };
}

// Member of a band or of a theme, message, rejected values
const bandRows: Array<[ string, string, unknown[] ]> = [
	[ 'id', idMessage, [ missing, '', 'A'.repeat( 32 ), 'a'.repeat( 31 ) ] ],
	[ 'name', 'must be a string', [ missing, 5 ] ],
	[ 'style', text, [ missing, 5, ' ' ] ],
	[ 'description', 'must be a string', [ missing, 5, null ] ],
	[ 'language', 'must be exactly 2 ISO 639-1 letters', [ '', 'i', 'ita', 'it-IT', 5, null ] ]
];
const themeRows: Array<[ string, string, unknown[] ]> = [
	[ 'band', 'references an unknown bandKey', [ missing, 5, '', 'b'.repeat( 32 ) ] ],
	[ 'prompt', 'must be a string or omitted', [ 5, null ] ],
	[ 'enabled', 'must be a boolean', [ missing, 'yes' ] ],
	[ 'audioDuration', duration, [ '120', 0, null, 9, 601, 10.5 ] ]
];

for( const [ list, rows_, base ] of [ [ 'bands', bandRows, band ], [ 'themes', themeRows, theme ] ] as const ) {
	for( const [ member, message, values ] of rows_ ) {
		test( `Settings.check reports ${ list }[0].${ member } once`, ( t ) => {
			for( const value of values ) {
				const row: Record<string, unknown> = { ...base, [ member ]: value };
				if( missing === value ) {
					delete row[ member ];
				}
				const config: Record<string, unknown> = 'bands' === list ? library( [ row ], [] ) : library( [ band ], [ row ] );
				t.deepEqual( errors( config ), [ `${ list }[0].${ member } ${ message }` ], `value ${ String( JSON.stringify( value ) ?? 'missing' ) }` );
			}
		} );
	}
}

test( 'Settings.check accepts optional members of bands and themes', ( t ) => {
	const config: Record<string, unknown> = library( [ { ...band, language: 'EN' } ], [ { ...theme, audioDuration: 10 }, { band: bandId, enabled: false } ] );
	t.deepEqual( Settings.check( config ), { config: config as unknown as Config } );
} );

test( 'Settings.check reports band and theme lists or entries of the wrong kind', ( t ) => {
	t.deepEqual( errors( library( 'x', undefined ) ), [ 'bands must be an array', 'themes must be an array' ] );
	t.deepEqual( errors( library( [ null ], [ 'x' ] ) ), [ 'bands[0] must be an object', 'themes[0] must be an object' ] );
} );

test( 'Settings.check reports repeated bands and themes against the first one', ( t ) => {
	t.deepEqual( errors( library( [ band, { ...band, style: 'other' } ], [] ) ), [ 'bands[1] duplicates bands[0]: same band id' ] );
	const repeated: string[] = [ 'themes[1] duplicates themes[0]: same band and themeKey', 'themes[2] duplicates themes[0]: same band and themeKey' ];
	t.deepEqual( errors( library( [ band ], [ theme, { ...theme, prompt: ' RAIN ', enabled: false }, theme ] ) ), repeated );
	t.deepEqual( errors( library( [ band ], [ { band: bandId, enabled: true }, { band: bandId, prompt: '  ', enabled: true } ] ) ), repeated.slice( 0, 1 ) );
	t.deepEqual( errors( library( [ band, { ...band, id: 'b'.repeat( 32 ) } ], [ theme, { ...theme, band: 'b'.repeat( 32 ) } ] ) ), [] );
} );

test( 'Settings.check reports the problems of every section together', ( t ) => {
	const config: Record<string, unknown> = { ...library( [ band ], [ { ...theme, band: '' } ] ), stationName: '' };
	t.deepEqual( errors( config ), [ `stationName ${ text }`, 'themes[0].band references an unknown bandKey' ] );
} );

test( 'the panel shows every band and theme message', ( t ) => {
	const messages: string[] = [
		'bands must be an array',
		'bands[0] must be an object',
		'bands[1] duplicates bands[0]: same band id',
		'themes must be an array',
		'themes[0] must be an object',
		'themes[1] duplicates themes[0]: same band and themeKey',
		...bandRows.map( ( [ member, message ] ): string => `bands[0].${ member } ${ message }` ),
		...themeRows.map( ( [ member, message ] ): string => `themes[0].${ member } ${ message }` )
	];
	t.deepEqual( apiErrorMessages( { errors: messages }, 'fallback' ), messages );
} );

test( 'the panel shows every text message', ( t ) => {
	const messages: string[] = [
		'text must be an object',
		'text.services must be an array',
		'text.services[0] must be an object',
		`text.services[0].id ${ idMessage }`,
		'text.services[1] duplicates text.services[0]: same id',
		'text.services[1] duplicates text.services[0]: same type and address',
		...serviceRows.map( ( [ member, message ] ): string => `text.services[0].${ member } ${ message }` ),
		`text.services[0].reasoningEffort ${ anthropicLevel }`,
		'text.active must be the id of a service',
		'text.services[0].id references an unknown service',
		'The text service in use must have a model'
	];
	t.deepEqual( apiErrorMessages( { errors: messages }, 'fallback' ), messages );
} );

test( 'the panel shows every Settings message', ( t ) => {
	for( const [ path, message ] of rows ) {
		t.deepEqual( apiErrorMessages( { errors: [ `${ path } ${ message }` ] }, 'fallback' ), [ `${ path } ${ message }` ] );
	}
} );
