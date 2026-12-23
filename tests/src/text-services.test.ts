import test from 'ava';
import type { ExecutionContext } from 'ava';
import { JSDOM } from 'jsdom';
import type Myopie from '@stefanobalocco/myopie.js';
import { levelChoices, parseLevels, parseModels, serviceName } from '#frontend/text-services.js';
import type { LevelChoices, LevelOption } from '#frontend/text-services.js';
import type { Nullable } from '#frontend/types.js';
import { settle } from './fixtures.js';

const standardNote: string = 'Standard list: the server gives no list for this model.';

function labels( choices: LevelChoices ): string[] {
	return choices.options.map( ( option: LevelOption ): string => option.label );
}

function selected( choices: LevelChoices ): string[] {
	return choices.options.filter( ( option: LevelOption ): boolean => option.selected ).map( ( option: LevelOption ): string => option.value );
}

test( 'a declared list starts with Model default and marks the declared default', ( t: ExecutionContext ) => {
	const choices: LevelChoices = levelChoices( { id: 'm', levels: [ 'low', 'high' ], defaultLevel: 'high' }, 'low' );
	t.deepEqual( labels( choices ), [ 'Model default', 'low', 'high (default)' ] );
	t.deepEqual( selected( choices ), [ 'low' ] );
	t.false( choices.disabled );
	t.is( choices.note, '' );
} );

test( 'an empty list disables the control', ( t: ExecutionContext ) => {
	const choices: LevelChoices = levelChoices( { id: 'm', levels: [] }, '' );
	t.deepEqual( labels( choices ), [ 'Not available for this model' ] );
	t.deepEqual( selected( choices ), [ '' ] );
	t.true( choices.disabled );
} );

test( 'a saved level of a model without levels stays visible and changeable', ( t: ExecutionContext ) => {
	const choices: LevelChoices = levelChoices( { id: 'm', levels: [] }, 'high' );
	t.deepEqual( labels( choices ), [ 'Model default', 'high (not listed)' ] );
	t.deepEqual( selected( choices ), [ 'high' ] );
	t.false( choices.disabled );
	t.is( choices.note, 'Not available for this model' );
} );

test( 'nothing declared offers the standard levels with a note', ( t: ExecutionContext ) => {
	for( const model of [ undefined, { id: 'm' } ] ) {
		const choices: LevelChoices = levelChoices( model, '' );
		t.deepEqual( labels( choices ), [ 'Model default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max' ] );
		t.deepEqual( selected( choices ), [ '' ] );
		t.false( choices.disabled );
		t.is( choices.note, standardNote );
	}
} );

test( 'a saved level outside the list stays visible and selected', ( t: ExecutionContext ) => {
	const choices: LevelChoices = levelChoices( { id: 'm', levels: [ 'low' ] }, 'turbo' );
	t.deepEqual( labels( choices ), [ 'Model default', 'low', 'turbo (not listed)' ] );
	t.deepEqual( selected( choices ), [ 'turbo' ] );
} );

test( 'replies are read into models and levels, leaving out what has another shape', ( t: ExecutionContext ) => {
	t.deepEqual( parseModels( { models: [ { id: 'a', levels: [ 'low', 7 ], defaultLevel: 'low' }, { id: 'b', levels: [] }, { id: 'c', defaultLevel: 5 }, 'x', null ] } ), [
		{ id: 'a', levels: [ 'low' ], defaultLevel: 'low' },
		{ id: 'b', levels: [] },
		{ id: 'c' }
	] );
	t.deepEqual( parseModels( null ), [] );
	t.deepEqual( parseLevels( { levels: [ 'high' ] } ), { levels: [ 'high' ] } );
	t.deepEqual( parseLevels( {} ), {} );
	t.deepEqual( parseLevels( null ), {} );
} );

test( 'a service is called by its name, or by type, host and path', ( t: ExecutionContext ) => {
	t.is( serviceName( { name: ' Attic ', type: 'openai', url: 'http://attic/v1' } ), 'Attic' );
	t.is( serviceName( { name: ' ', type: 'openai', url: 'https://example.com/foo/bar' } ), 'openai-example.com-foo-bar' );
	t.is( serviceName( { name: '', type: 'anthropic', url: 'http://localhost:8080/' } ), 'anthropic-localhost:8080' );
	for( const url of [ '', 'not an address', 'localhost:8080' ] ) {
		t.is( serviceName( { name: '', type: 'openai', url: url } ), 'OpenAI compatible' );
	}
} );

// ────── Panel ──────

interface Service {
	id: string;
	enabled: boolean;
	name: string;
	type: string;
	url: string;
	apiKeySet: boolean;
	model: string;
	reasoningEffort?: string;
	temperature?: number;
	sessionHeader?: boolean;
}

interface Sent {
	path: string;
	body: Record<string, unknown>;
}

interface Panel {
	doc: Document;
	sent: ( path: string ) => Record<string, unknown>[];
	select: ( name: string ) => HTMLSelectElement;
	chosen: ( name: string ) => string;
	pick: ( element: Element, value: string ) => Promise<void>;
	click: ( selector: string ) => Promise<void>;
	field: ( card: number, name: string ) => HTMLInputElement;
	cards: () => number;
	poll: () => Promise<void>;
	note: ( card: number ) => Nullable<string>;
}

type Reply = ( body: Record<string, unknown> ) => unknown;

const home: Service = { id: 'a', enabled: true, name: 'Home server', type: 'openai', url: 'http://localhost:8080/api/v1', apiKeySet: true, model: 'small', reasoningEffort: 'high', temperature: 1 };
const claude: Service = { id: 'b', enabled: true, name: 'Claude', type: 'anthropic', url: 'http://localhost:9000/v1', apiKeySet: true, model: 'kimi', reasoningEffort: 'low' };

const homeModels: unknown = { models: [ { id: 'big', levels: [ 'low' ] }, { id: 'plain' }, { id: 'small', levels: [ 'low', 'high' ], defaultLevel: 'high' } ] };
const claudeModels: unknown = { models: [ { id: 'kimi', levels: [ 'low', 'max' ] } ] };

const defaultModels: Reply = ( body: Record<string, unknown> ): unknown => 'b' === body.id ? claudeModels : homeModels;

let _boots: number = 0;

async function bootPanel( services: Service[], replies: { models?: Reply; levels?: Reply; textErrors?: () => unknown; textService?: () => unknown } = {} ): Promise<Panel> {
	const dom: JSDOM = new JSDOM( '<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' } );
	const log: Sent[] = [];
	const config: Record<string, unknown> = {
		stationName: 'Test Station',
		listen: { host: '127.0.0.1', port: 8008 },
		dataDir: './data',
		bands: [],
		themes: [],
		audio: { url: 'http://localhost:8001', apiKeySet: false, api: 'acestep' },
		text: { active: services[ 0 ]?.id ?? '', services: services },
		generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
	};
	globalThis.window = dom.window as unknown as Window & typeof globalThis;
	globalThis.document = dom.window.document;
	globalThis.Node = dom.window.Node;
	globalThis.HTMLElement = dom.window.HTMLElement;
	globalThis.Element = dom.window.Element;
	globalThis.location = dom.window.location;
	Object.defineProperty( globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true } );
	let tick: () => void = (): void => {};
	globalThis.setInterval = ( ( handler: () => void ): number => {
		tick = handler;
		return 0;
	} ) as unknown as typeof globalThis.setInterval;
	globalThis.fetch = async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
		const path: string = input.toString();
		const body: Record<string, unknown> = 'string' === typeof init?.body ? JSON.parse( init.body ) : {};
		let payload: unknown = null;
		log.push( { path: path, body: body } );
		if( '/api/config' === path ) {
			payload = JSON.parse( JSON.stringify( config ) );
		} else if( '/api/status' === path && replies.textErrors ) {
			payload = { onAir: false, listeners: 0, readyCount: 0, generating: false, totalPlays: 0, textErrors: replies.textErrors(), themeErrors: [], textService: replies.textService?.(), counts: [] };
		} else if( '/api/text/models' === path ) {
			payload = await ( replies.models ?? defaultModels )( body );
		} else if( '/api/text/levels' === path ) {
			payload = await ( replies.levels ?? ( (): unknown => ( {} ) ) )( body );
		} else if( '/api/settings' === path ) {
			payload = {};
		}
		return new Response( JSON.stringify( payload ), { status: payload ? 200 : 404 } );
	};

	const MyopieClass: typeof Myopie = ( await import( '@stefanobalocco/myopie.js' ) ).default;
	( MyopieClass as unknown as { t: Document } ).t = dom.window.document;
	_boots++;
	await import( '#frontend/app.js?text-services-' + _boots );
	await settle();

	const doc: Document = dom.window.document;
	const select: Panel[ 'select' ] = ( name: string ): HTMLSelectElement => doc.querySelector( 'select[name="' + name + '"]' ) as HTMLSelectElement;
	const returnValue: Panel = {
		doc: doc,
		select: select,
		sent: ( path: string ): Record<string, unknown>[] => log.filter( ( entry: Sent ): boolean => entry.path === path ).map( ( entry: Sent ): Record<string, unknown> => entry.body ),
		chosen: ( name: string ): string => select( name ).selectedOptions[ 0 ]?.textContent ?? '',
		pick: async ( element: Element, value: string ): Promise<void> => {
			( element as HTMLInputElement ).value = value;
			element.dispatchEvent( new dom.window.Event( 'input', { bubbles: true } ) );
			element.dispatchEvent( new dom.window.Event( 'change', { bubbles: true } ) );
			await settle();
		},
		click: async ( selector: string ): Promise<void> => {
			( doc.querySelector( selector ) as HTMLElement ).click();
			await settle();
		},
		field: ( card: number, name: string ): HTMLInputElement => doc.querySelector( '[data-collection="services"] [data-idx="' + card + '"] [data-field="' + name + '"]' ) as HTMLInputElement,
		cards: (): number => doc.querySelectorAll( '[data-collection="services"] [data-idx]' ).length,
		poll: async (): Promise<void> => {
			tick();
			await settle();
		},
		note: ( card: number ): Nullable<string> => doc.querySelector( '[data-collection="services"] [data-idx="' + card + '"] .endpoint-note' )?.textContent ?? null
	};
	await returnValue.click( '#tab-endpoints' );
	return returnValue;
}

async function save( panel: Panel ): Promise<Record<string, unknown>> {
	await panel.click( '[data-action="saveEndpoints"]' );
	return panel.sent( '/api/settings' ).at( -1 )?.text as Record<string, unknown>;
}

test.serial( 'switching service restores its model and level and asks for its models', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home, claude ] );
	t.is( panel.chosen( 'text-service' ), 'Home server' );
	t.is( panel.chosen( 'text-model' ), 'small' );
	t.is( panel.chosen( 'text-level' ), 'high (default)' );
	t.deepEqual( panel.sent( '/api/text/models' ), [ { id: 'a', type: 'openai', url: home.url } ] );

	await panel.pick( panel.select( 'text-service' ), 'b' );
	t.is( panel.chosen( 'text-model' ), 'kimi' );
	t.is( panel.chosen( 'text-level' ), 'low' );
	t.deepEqual( panel.sent( '/api/text/models' ).at( -1 ), { id: 'b', type: 'anthropic', url: claude.url } );
	t.is( panel.doc.querySelector( 'select[name="text-model"] option[value="big"]' ), null );

	await panel.pick( panel.select( 'text-service' ), 'a' );
	t.is( panel.chosen( 'text-model' ), 'small' );
	t.is( panel.chosen( 'text-level' ), 'high (default)' );
	t.is( panel.sent( '/api/text/levels' ).length, 0 );
} );

test.serial( 'changing to a model without the current level selects Model default', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home ] );
	await panel.pick( panel.select( 'text-model' ), 'big' );
	t.is( panel.chosen( 'text-level' ), 'Model default' );
	t.false( 'reasoningEffort' in ( ( await save( panel ) ).services as Record<string, unknown>[] )[ 0 ] );
	t.is( panel.sent( '/api/text/levels' ).length, 0 );
} );

test.serial( 'the levels of a model are asked for when its entry declares nothing', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home ], { levels: (): unknown => ( { levels: [ 'low' ], defaultLevel: 'low' } ) } );
	t.is( panel.sent( '/api/text/levels' ).length, 0 );
	await panel.pick( panel.select( 'text-model' ), 'plain' );
	t.deepEqual( panel.sent( '/api/text/levels' ), [ { id: 'a', type: 'openai', url: home.url, model: 'plain' } ] );
	t.is( panel.chosen( 'text-level' ), 'Model default' );
	t.truthy( panel.doc.querySelector( 'select[name="text-level"] option[value="low"]' ) );
	t.is( panel.doc.querySelector( 'select[name="text-level"] option[value="high"]' ), null );
} );

test.serial( 'a saved level outside the list of its model stays visible and saved', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ { ...home, model: 'plain', reasoningEffort: 'turbo' } ], { levels: (): unknown => ( { levels: [ 'low' ] } ) } );
	t.is( panel.chosen( 'text-level' ), 'turbo (not listed)' );
	t.is( ( ( await save( panel ) ).services as Record<string, unknown>[] )[ 0 ].reasoningEffort, 'turbo' );
} );

test.serial( 'the Thinking control follows an empty list and a missing one', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ { ...home, reasoningEffort: undefined } ], { models: (): unknown => ( { models: [ { id: 'small', levels: [] }, { id: 'plain' } ] } ) } );
	t.true( panel.select( 'text-level' ).disabled );
	t.is( panel.chosen( 'text-level' ), 'Not available for this model' );
	await panel.pick( panel.select( 'text-model' ), 'plain' );
	t.false( panel.select( 'text-level' ).disabled );
	t.is( panel.select( 'text-level' ).options.length, 8 );
	t.true( ( panel.doc.querySelector( '#panel-endpoints' )?.textContent ?? '' ).includes( 'Standard list: the server gives no list for this model.' ) );
} );

test.serial( 'services are added and removed, keeping the one in use', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home, claude ] );
	await panel.click( '[data-action="addService"]' );
	t.is( panel.cards(), 3 );
	t.is( panel.field( 2, 'name' ).value, '' );
	t.is( panel.field( 2, 'type' ).value, 'openai' );
	t.false( panel.field( 2, 'sessionHeader' ).checked );
	t.true( panel.field( 2, 'enabled' ).checked );
	await panel.pick( panel.field( 2, 'name' ), 'Attic' );
	await panel.pick( panel.field( 2, 'url' ), 'http://attic/v1' );
	t.is( panel.chosen( 'text-service' ), 'Home server' );

	await panel.pick( panel.select( 'text-service' ), 'b' );
	await panel.click( '[data-idx="0"] [data-action="removeService"]' );
	t.is( panel.chosen( 'text-service' ), 'Claude' );
	t.is( panel.field( 0, 'name' ).value, 'Claude' );
	t.is( panel.field( 1, 'name' ).value, 'Attic' );
	t.is( panel.field( 1, 'url' ).value, 'http://attic/v1' );

	await panel.click( '[data-idx="0"] [data-action="removeService"]' );
	t.is( panel.chosen( 'text-service' ), 'Attic', 'the first remaining service takes over' );
	t.is( panel.cards(), 1 );
	t.is( panel.doc.querySelector( '[data-idx="0"] [data-action="removeService"]' )?.getAttribute( 'aria-label' ), 'Remove service Attic' );
} );

test.serial( 'the type selector offers the two compatibility kinds', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home ] );
	const options: HTMLOptionElement[] = Array.from( ( panel.field( 0, 'type' ) as unknown as HTMLSelectElement ).options );
	t.deepEqual( options.map( ( option: HTMLOptionElement ): string => option.textContent ?? '' ), [ 'OpenAI compatible', 'Anthropic compatible' ] );
	t.deepEqual( options.map( ( option: HTMLOptionElement ): string => option.value ), [ 'openai', 'anthropic' ] );
} );

test.serial( 'every type has an address field, and a type change keeps name and address', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home, claude ] );
	t.is( panel.field( 0, 'url' ).value, home.url );
	t.is( panel.field( 1, 'url' ).value, claude.url );

	await panel.pick( panel.field( 0, 'type' ), 'anthropic' );
	t.is( panel.field( 0, 'name' ).value, 'Home server' );
	t.is( panel.field( 0, 'url' ).value, home.url );
	await settle( 450 );
	t.deepEqual( panel.sent( '/api/text/models' ).at( -1 ), { id: 'a', type: 'anthropic', url: home.url } );

	await panel.click( '[data-action="addService"]' );
	await panel.pick( panel.field( 2, 'type' ), 'anthropic' );
	t.is( panel.field( 2, 'name' ).value, '' );
	t.is( panel.field( 2, 'url' ).value, '' );
} );

test.serial( 'an unnamed service shows type, host and path while its name stays empty', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home ] );
	await panel.click( '[data-action="addService"]' );
	t.is( panel.field( 1, 'name' ).placeholder, 'OpenAI compatible' );
	await panel.pick( panel.field( 1, 'url' ), 'https://example.com/foo/bar' );
	t.is( panel.field( 1, 'name' ).value, '' );
	t.is( panel.field( 1, 'name' ).placeholder, 'openai-example.com-foo-bar' );
	t.is( panel.select( 'text-service' ).options[ 1 ].textContent, 'openai-example.com-foo-bar' );
	t.is( panel.doc.querySelector( '[data-idx="1"] [data-action="removeService"]' )?.getAttribute( 'aria-label' ), 'Remove service openai-example.com-foo-bar' );

	await panel.pick( panel.field( 1, 'type' ), 'anthropic' );
	t.is( panel.field( 1, 'name' ).placeholder, 'anthropic-example.com-foo-bar' );

	await panel.pick( panel.field( 1, 'name' ), 'Cellar' );
	t.is( panel.field( 1, 'name' ).placeholder, 'anthropic-example.com-foo-bar' );
	t.is( panel.select( 'text-service' ).options[ 1 ].textContent, 'Cellar' );
	await panel.pick( panel.field( 1, 'name' ), '' );
	t.is( ( ( await save( panel ) ).services as Record<string, unknown>[] )[ 1 ].name, '' );
} );

test.serial( 'a service that is off is marked in the selector and saved as off', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home, { ...claude, enabled: false } ] );
	t.is( panel.field( 0, 'enabled' ).closest( 'label' )?.textContent?.trim(), 'Enabled' );
	t.true( panel.field( 0, 'enabled' ).checked );
	t.false( panel.field( 1, 'enabled' ).checked );
	t.is( panel.select( 'text-service' ).options[ 1 ].textContent, '(disabled) Claude' );

	panel.field( 0, 'enabled' ).click();
	await settle();
	t.is( panel.chosen( 'text-service' ), '(disabled) Home server' );
	t.deepEqual( ( ( await save( panel ) ).services as Record<string, unknown>[] ).map( ( service: Record<string, unknown> ): unknown => service.enabled ), [ false, false ] );
} );

test.serial( 'a text error turns its service off once, with the reason on its card', async ( t: ExecutionContext ) => {
	let textErrors: unknown = [];
	const panel: Panel = await bootPanel( [ home, claude ], { textErrors: (): unknown => textErrors } );
	await panel.poll();
	t.true( panel.field( 1, 'enabled' ).checked );
	t.is( panel.note( 1 ), null );

	textErrors = [ { service: 'b', reason: 'the key was refused' } ];
	await panel.poll();
	t.false( panel.field( 1, 'enabled' ).checked );
	t.true( panel.field( 0, 'enabled' ).checked );
	t.is( panel.note( 1 ), 'Disabled after an error: the key was refused' );
	t.is( panel.note( 0 ), null );
	t.is( panel.select( 'text-service' ).options[ 1 ].textContent, '(disabled) Claude' );
	t.is( ( ( await save( panel ) ).services as Record<string, unknown>[] )[ 1 ].enabled, false );

	// The saved configuration is loaded again, and its next poll applies the error.
	await panel.poll();
	panel.field( 1, 'enabled' ).click();
	await settle();
	await panel.poll();
	t.true( panel.field( 1, 'enabled' ).checked );
	t.is( panel.note( 1 ), null );

	// A failed poll in between leaves the choice of the person
	const reported: unknown = textErrors;
	textErrors = undefined;
	await panel.poll();
	textErrors = reported;
	await panel.poll();
	t.true( panel.field( 1, 'enabled' ).checked );

	// An error of another service leaves that choice
	textErrors = [ { service: 'b', reason: 'the key was refused' }, { service: 'a', reason: 'no quota' } ];
	await panel.poll();
	t.true( panel.field( 1, 'enabled' ).checked );
	t.false( panel.field( 0, 'enabled' ).checked );
	t.is( panel.note( 0 ), 'Disabled after an error: no quota' );
} );

test.serial( 'every reported service is turned off, each with its reason', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home, claude ], { textErrors: (): unknown => [ { service: 'a', reason: 'no quota' }, { service: 'b', reason: 'the key was refused' } ] } );
	await panel.poll();
	t.false( panel.field( 0, 'enabled' ).checked );
	t.false( panel.field( 1, 'enabled' ).checked );
	t.is( panel.note( 0 ), 'Disabled after an error: no quota' );
	t.is( panel.note( 1 ), 'Disabled after an error: the key was refused' );
} );

test.serial( 'the service in use shows while it differs from the saved choice', async ( t: ExecutionContext ) => {
	let textService: unknown = 'a';
	const panel: Panel = await bootPanel( [ home, claude ], { textErrors: (): unknown => [], textService: (): unknown => textService } );
	const line: () => Nullable<string> = (): Nullable<string> => Array.from( panel.doc.querySelectorAll( '#panel-endpoints small' ) ).find( ( entry: Element ): boolean => true === entry.textContent?.startsWith( 'In use now:' ) )?.textContent ?? null;
	await panel.poll();
	t.is( line(), null );
	await panel.pick( panel.select( 'text-service' ), 'b' );
	t.is( line(), null, 'an unsaved choice leaves the line out' );

	textService = 'b';
	await panel.poll();
	t.is( line(), 'In use now: Claude (kimi)' );
	t.is( panel.chosen( 'text-service' ), 'Claude' );
	await panel.pick( panel.select( 'text-service' ), 'a' );
	t.is( panel.chosen( 'text-service' ), 'Home server' );
	await panel.pick( panel.field( 1, 'name' ), 'Cellar' );
	t.is( line(), 'In use now: Claude (kimi)', 'the line follows the saved configuration' );

	textService = null;
	await panel.poll();
	t.is( line(), null );
} );

test.serial( 'a poll without an error leaves a card that is not saved yet ticked', async ( t: ExecutionContext ) => {
	let textErrors: unknown = [];
	const panel: Panel = await bootPanel( [ home, claude ], { textErrors: (): unknown => textErrors } );
	await panel.click( '[data-action="addService"]' );
	await panel.poll();
	t.true( panel.field( 2, 'enabled' ).checked );

	textErrors = [ { service: 'b', reason: 'the key was refused' } ];
	await panel.poll();
	textErrors = [];
	await panel.poll();
	t.true( panel.field( 2, 'enabled' ).checked );
} );

test.serial( 'the session header checkbox follows its service and is sent when checked', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home, { ...claude, sessionHeader: true } ] );
	t.is( panel.field( 0, 'sessionHeader' ).closest( 'label' )?.textContent?.trim(), 'Send session header (OpenCode Go)' );
	t.false( panel.field( 0, 'sessionHeader' ).checked );
	t.true( panel.field( 1, 'sessionHeader' ).checked );
	const asked: number = panel.sent( '/api/text/models' ).length;

	panel.field( 0, 'sessionHeader' ).click();
	await settle( 450 );
	t.true( panel.field( 0, 'sessionHeader' ).checked );
	t.is( panel.sent( '/api/text/models' ).length, asked );

	await panel.pick( panel.select( 'text-service' ), 'b' );
	t.true( panel.field( 0, 'sessionHeader' ).checked );
	t.true( panel.field( 1, 'sessionHeader' ).checked );

	panel.field( 1, 'sessionHeader' ).click();
	await settle();
	let services: Record<string, unknown>[] = ( await save( panel ) ).services as Record<string, unknown>[];
	t.is( services[ 0 ].sessionHeader, true );
	t.false( 'sessionHeader' in services[ 1 ] );

	// The saved configuration is loaded again after a save.
	t.false( panel.field( 0, 'sessionHeader' ).checked );
	await panel.click( '[data-action="addService"]' );
	panel.field( 2, 'sessionHeader' ).click();
	await settle();
	await panel.click( '[data-idx="1"] [data-action="removeService"]' );
	t.false( panel.field( 0, 'sessionHeader' ).checked );
	t.true( panel.field( 1, 'sessionHeader' ).checked );
	services = ( await save( panel ) ).services as Record<string, unknown>[];
	t.deepEqual( services.map( ( service: Record<string, unknown> ): unknown => service.sessionHeader ), [ undefined, true ] );
} );

test.serial( 'the levels of an Anthropic compatible model are asked for when its entry declares nothing', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ { ...claude, model: 'kimi' } ], {
		models: (): unknown => ( { models: [ { id: 'kimi' }, { id: 'plain' } ] } ),
		levels: (): unknown => ( { levels: [ 'low' ] } )
	} );
	await panel.pick( panel.select( 'text-model' ), 'plain' );
	t.deepEqual( panel.sent( '/api/text/levels' ).at( -1 ), { id: 'b', type: 'anthropic', url: claude.url, model: 'plain' } );
	t.is( panel.doc.querySelector( 'select[name="text-level"] option[value="high"]' ), null );
} );

test.serial( 'an empty list is saved with no service in use', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home ] );
	await panel.click( '[data-action="removeService"]' );
	t.deepEqual( await save( panel ), { active: '', services: [] } );
} );

test.serial( 'the first service added to an empty list is the one in use', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [] );
	await panel.click( '[data-action="addService"]' );
	await panel.pick( panel.field( 0, 'type' ), 'anthropic' );
	await settle( 450 );
	t.is( panel.chosen( 'text-service' ), 'Anthropic compatible' );
	t.is( panel.sent( '/api/text/models' ).length, 0, 'models are asked for once the service has an address' );
	await panel.pick( panel.field( 0, 'url' ), 'http://localhost:9000/v1' );
	t.is( panel.chosen( 'text-service' ), 'anthropic-localhost:9000-v1' );
	await settle( 450 );
	await panel.pick( panel.select( 'text-model' ), 'big' );
	t.is( ( await save( panel ) ).active, 0 );
} );

test.serial( 'with two services added and the first removed, the second is saved as active', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [] );
	await panel.click( '[data-action="addService"]' );
	await panel.click( '[data-action="addService"]' );
	await panel.pick( panel.field( 1, 'url' ), 'http://localhost:9000/v1' );
	await panel.click( '[data-idx="0"] [data-action="removeService"]' );
	await settle( 450 );
	await panel.pick( panel.select( 'text-model' ), 'big' );
	t.deepEqual( await save( panel ), { active: 0, services: [ { enabled: true, name: '', type: 'openai', url: 'http://localhost:9000/v1', model: 'big' } ] } );
} );

test.serial( 'a model list that arrives after switching service changes nothing', async ( t: ExecutionContext ) => {
	let release: ( value: unknown ) => void = (): void => {};
	const panel: Panel = await bootPanel( [ home, claude ], {
		models: ( body: Record<string, unknown> ): unknown => 'b' === body.id ? claudeModels : new Promise<unknown>( ( resolve: ( value: unknown ) => void ): void => {
			release = resolve;
		} )
	} );
	await panel.pick( panel.select( 'text-service' ), 'b' );
	release( { models: [ { id: 'stale' } ] } );
	await settle();
	t.is( panel.doc.querySelector( 'select[name="text-model"] option[value="stale"]' ), null );
	t.is( panel.chosen( 'text-model' ), 'kimi' );
	t.false( panel.select( 'text-model' ).disabled );
} );

test.serial( 'a key is sent after its field is left, and saved keys are never shown', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home, claude ] );
	t.is( panel.field( 0, 'apiKey' ).value, '' );
	t.is( panel.field( 0, 'apiKey' ).type, 'password' );
	await panel.pick( panel.field( 0, 'apiKey' ), 'typed' );
	await settle( 450 );
	t.is( panel.sent( '/api/text/models' ).at( -1 )?.apiKey, 'typed' );

	await panel.click( '[data-idx="1"] [data-action="removeServiceKey"]' );
	t.is( panel.doc.querySelector( '[data-idx="1"] [data-action="removeServiceKey"]' ), null );
	t.truthy( panel.doc.querySelector( '[data-idx="0"] [data-action="removeServiceKey"]' ) );
	await panel.click( '[data-idx="0"] [data-action="removeService"]' );
	t.is( panel.field( 0, 'apiKey' ).value, '', 'the key of a removed card leaves with it' );
	t.deepEqual( ( await save( panel ) ).services, [ { id: 'b', enabled: true, name: 'Claude', type: 'anthropic', url: claude.url, apiKey: '', model: 'kimi', reasoningEffort: 'low' } ] );
} );

test.serial( 'save sends every service without temperature or untouched keys', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( [ home, claude ] );
	await panel.pick( panel.select( 'text-service' ), 'b' );
	await panel.pick( panel.select( 'text-level' ), 'max' );
	await panel.pick( panel.field( 0, 'name' ), 'Basement' );
	t.deepEqual( await save( panel ), {
		active: 'b',
		services: [
			{ id: 'a', enabled: true, name: 'Basement', type: 'openai', url: home.url, model: 'small', reasoningEffort: 'high' },
			{ id: 'b', enabled: true, name: 'Claude', type: 'anthropic', url: claude.url, model: 'kimi', reasoningEffort: 'max' }
		]
	} );
} );
