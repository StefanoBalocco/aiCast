import test from 'ava';
import type { ExecutionContext } from 'ava';
import { Discovery } from '#backend/discovery.js';
import type { DiscoveryTarget, Levels, ModelDiscoveryResult } from '#backend/discovery.js';
import type { TextServiceType } from '#backend/keys.js';

const base: string = 'http://host:8080/api/v1/';

type Reply = unknown | 'hang' | 'network' | 'denied' | 'junk';

interface Seen {
	url: string;
	method: string;
	headers: Record<string, string>;
	authorization: string | null;
	body: unknown;
}

/** A fetch answering by path; an unlisted path gets 404. */
function stub( replies: Record<string, Reply>, seen: Seen[] = [] ): typeof fetch {
	return async ( input: string | URL | Request, init?: RequestInit ): Promise<Response> => {
		const url: string = String( input );
		const pathname: string = new URL( url ).pathname;
		seen.push( { url, method: init?.method ?? 'GET', headers: Object.fromEntries( new Headers( init?.headers ) ), authorization: new Headers( init?.headers ).get( 'authorization' ), body: 'string' === typeof init?.body ? JSON.parse( init.body ) : undefined } );
		const reply: Reply = replies[ pathname ];
		if( 'hang' === reply ) {
			return new Promise<Response>( ( _resolve: ( value: Response ) => void, reject: ( reason: unknown ) => void ) => {
				init?.signal?.addEventListener( 'abort', () => reject( init.signal?.reason ) );
			} );
		}
		if( 'network' === reply ) {
			throw new TypeError( 'fetch failed' );
		}
		if( 'junk' === reply ) {
			return new Response( '<html>', { status: 200 } );
		}
		if( !reply || 'denied' === reply ) {
			return new Response( 'no', { status: 404 } );
		}
		return new Response( JSON.stringify( reply ), { status: 200 } );
	};
}

function signal(): AbortSignal {
	return new AbortController().signal;
}

// ── base ──

test( 'base() validates the address and ends it with a slash', ( t ) => {
	t.is( Discovery.base( '  http://host:8080/api/v1///  ' ), base );
	t.is( Discovery.base( 'http://host' ), 'http://host/' );
	for( const url of [ undefined, 5, '', '  ', 'not a url', 'localhost:8080', 'ftp://host', 'http://user:pass@host', 'http://user@host', 'http://host?key=1', 'http://host#frag' ] as unknown[] ) {
		t.is( Discovery.base( url ), undefined, String( url ) );
	}
} );

// ── levelsOf ──

function reads( t: ExecutionContext, row: Record<string, unknown>, expected: Levels ): void {
	t.deepEqual( Discovery.levelsOf( row ), expected, JSON.stringify( row ) );
}

test( 'levelsOf() reads OpenCode entries', ( t ) => {
	const reasoning: ( value: unknown ) => Record<string, unknown> = ( value: unknown ) => ( { id: 'm', type: 'chat', capabilities: { reasoning: value } } );
	reads( t, reasoning( { supported: true, effort: [ 'low', 'high', 'max' ] } ), { levels: [ 'low', 'high', 'max' ] } );
	reads( t, reasoning( { supported: true, toggle: true, effort: [ 'low', 'medium', 'high', 'xhigh', 'max' ] } ), { levels: [ 'none', 'low', 'medium', 'high', 'xhigh', 'max' ] } );
	reads( t, reasoning( { supported: true, toggle: true } ), { levels: [ 'none' ] } );
	reads( t, reasoning( { supported: true } ), { levels: [] } );
	reads( t, reasoning( { supported: false } ), { levels: [] } );
	reads( t, reasoning( { supported: true, default: { type: 'effort', value: 'max' }, effort: [ 'low', 'high', 'max' ] } ), { levels: [ 'low', 'high', 'max' ], defaultLevel: 'max' } );
} );

test( 'levelsOf() reads OpenRouter entries', ( t ) => {
	const parameters: string[] = [ 'temperature', 'reasoning' ];
	reads( t, { reasoning: { mandatory: true, supported_efforts: [ 'max', 'xhigh', 'high', 'medium', 'low' ], default_effort: 'medium' }, supported_parameters: parameters }, { levels: [ 'low', 'medium', 'high', 'xhigh', 'max' ], defaultLevel: 'medium' } );
	reads( t, { reasoning: { mandatory: false, supported_efforts: [ 'high', 'medium', 'none' ], default_effort: 'high' }, supported_parameters: parameters }, { levels: [ 'none', 'medium', 'high' ], defaultLevel: 'high' } );
	reads( t, { reasoning: { mandatory: false }, supported_parameters: parameters }, { levels: [ 'none' ] } );
	reads( t, { reasoning: { mandatory: true, default_enabled: true }, supported_parameters: parameters }, { levels: [] } );
	reads( t, { reasoning: { mandatory: false, supported_efforts: null } }, { levels: [ 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max' ] } );
	reads( t, { reasoning: { mandatory: true, supported_efforts: null } }, { levels: [ 'minimal', 'low', 'medium', 'high', 'xhigh', 'max' ] } );
	reads( t, { reasoning: { mandatory: true, supported_efforts: [ 'none', 'low' ], default_effort: 'none' } }, { levels: [ 'low' ] } );
	reads( t, { reasoning: null, supported_parameters: [ 'temperature' ] }, { levels: [] } );
	reads( t, { supported_parameters: [ 'temperature' ] }, { levels: [] } );
	reads( t, { reasoning: null, supported_parameters: parameters }, {} );
	reads( t, { supported_parameters: parameters }, {} );
} );

test( 'levelsOf() reads Anthropic entries', ( t ) => {
	const yes: { supported: boolean } = { supported: true };
	const no: { supported: boolean } = { supported: false };
	const effort: Record<string, unknown> = { supported: true, low: yes, medium: yes, high: yes, xhigh: null, max: yes };
	const thinking: ( disabled: unknown ) => Record<string, unknown> = ( disabled: unknown ) => ( { supported: true, types: { disabled: disabled, adaptive: yes } } );
	reads( t, { capabilities: { effort, thinking: thinking( yes ) } }, { levels: [ 'none', 'low', 'medium', 'high', 'max' ] } );
	reads( t, { capabilities: { effort: { ...effort, xhigh: yes, medium: no }, thinking: thinking( no ) } }, { levels: [ 'low', 'high', 'xhigh', 'max' ] } );
	reads( t, { capabilities: { effort, thinking: no } }, { levels: [] } );
	reads( t, { capabilities: { effort: no, thinking: thinking( yes ) } }, {} );
} );

test( 'levelsOf() declares nothing for plain and unreadable entries', ( t ) => {
	reads( t, { id: 'm', object: 'model' }, {} );
	reads( t, { capabilities: null }, {} );
	reads( t, { capabilities: [ 'completion' ] }, {} );
	reads( t, { capabilities: { reasoning: true } }, {} );
	reads( t, { reasoning: { supported_efforts: 'high' } }, {} );
	reads( t, { reasoning: { supported_efforts: [ 'no good', 7 ] } }, {} );
} );

test( 'levelsOf() keeps usable names, ordered from least to most, then others as given', ( t ) => {
	reads( t, { reasoning: { supported_efforts: [ 'turbo', 'max', 'a b', '', 'x'.repeat( 33 ), 3, null, 'none', 'deep_1', 'low', 'low', 'minimal' ], default_effort: 'off' } }, { levels: [ 'none', 'minimal', 'low', 'max', 'turbo', 'deep_1' ], defaultLevel: 'none' } );
	reads( t, { reasoning: { supported_efforts: [ 'low' ], default_effort: 'high' } }, { levels: [ 'low' ] } );
	reads( t, { capabilities: { reasoning: { effort: [ 'low' ], toggle: true, default: { value: false } } } }, { levels: [ 'none', 'low' ], defaultLevel: 'none' } );
} );

// ── models ──

function target( type: TextServiceType = 'openai', apiKey: string = '' ): DiscoveryTarget {
	return { type, base, apiKey };
}

test( 'models() lists every row with an id once, with its levels, sorted by id', async ( t ) => {
	const result: ModelDiscoveryResult = await Discovery.models( stub( { '/api/v1/models': { data: [
		{ id: ' z ', capabilities: { reasoning: { supported: true, effort: [ 'low' ] } } },
		{ id: 'b', type: 'language' },
		{ id: 'embed', type: 'embedding' },
		{ id: 'z' },
		{ id: '  ' },
		null
	] } } ), target(), 1000, signal() );
	t.deepEqual( result, { outcome: 'ok', models: [ { id: 'b' }, { id: 'embed' }, { id: 'z', levels: [ 'low' ] } ] } );
} );

test( 'models() leaves out the rows declaring output modalities without text', async ( t ) => {
	const result: ModelDiscoveryResult = await Discovery.models( stub( { '/api/v1/models': { data: [
		{ id: 'a', modalities: { output: [ 'text' ] } },
		{ id: 'b', modalities: { output: [ 'audio' ] } },
		{ id: 'c', architecture: { output_modalities: [ 'image', 'text' ] } },
		{ id: 'd', architecture: { output_modalities: [ 'image' ] } },
		{ id: 'e', modalities: { input: [ 'audio' ] }, architecture: {} }
	] } } ), target(), 1000, signal() );
	t.deepEqual( result, { outcome: 'ok', models: [ { id: 'a' }, { id: 'c' }, { id: 'e' } ] } );
} );

const credentials: Array<[ TextServiceType, string, string, Record<string, string> ]> = [
	[ 'openai', 'sekret', 'http://host:8080/api/v1/models', { accept: 'application/json', authorization: 'Bearer sekret' } ],
	[ 'openai', '', 'http://host:8080/api/v1/models', { accept: 'application/json' } ],
	[ 'anthropic', 'sekret', 'http://host:8080/api/v1/models?limit=1000', { accept: 'application/json', 'x-api-key': 'sekret', 'anthropic-version': '2023-06-01' } ],
	[ 'anthropic', '', 'http://host:8080/api/v1/models?limit=1000', { accept: 'application/json', 'anthropic-version': '2023-06-01' } ]
];

test( 'models() sends the credential of the service type', async ( t ) => {
	for( const [ type, apiKey, url, headers ] of credentials ) {
		const seen: Seen[] = [];
		await Discovery.models( stub( {}, seen ), target( type, apiKey ), 1000, signal() );
		t.deepEqual( seen.map( ( request: Seen ) => [ request.url, request.headers ] ), [ [ url, headers ] ] );
	}
} );

test( 'models() reports failure and timeout', async ( t ) => {
	for( const reply of [ 'network', 'denied', 'junk', { data: {} }, [] ] as Reply[] ) {
		t.deepEqual( await Discovery.models( stub( { '/api/v1/models': reply } ), target(), 1000, signal() ), { outcome: 'failed' } );
	}
	t.deepEqual( await Discovery.models( stub( { '/api/v1/models': 'hang' } ), target(), 20, signal() ), { outcome: 'timeout' } );
} );

// ── levels ──

const ollama: unknown = { thinking: { values: [ false, 'low', 'high' ], default: 'high' } };
const lmStudio: unknown = { models: [ { key: 'other' }, { key: 'm', capabilities: { reasoning: { allowed_options: [ 'off', 'on', 'low', 'medium' ], default: 'low' } } } ] };
const llamaCpp: unknown = { chat_template_caps: { reasoning_effort_levels: [ 'low', 'medium', 'high' ] } };

const fromOllama: Levels = { levels: [ 'none', 'low', 'high' ], defaultLevel: 'high' };
const fromLmStudio: Levels = { levels: [ 'none', 'low', 'medium' ], defaultLevel: 'low' };
const fromLlamaCpp: Levels = { levels: [ 'none', 'low', 'medium', 'high' ] };

async function levels( replies: Record<string, Reply>, timeoutMs: number = 1000, seen: Seen[] = [] ): Promise<Levels> {
	return Discovery.levels( stub( replies, seen ), target(), 'm', timeoutMs, signal() );
}

test( 'levels() reads each server', async ( t ) => {
	t.deepEqual( await levels( { '/api/show': ollama } ), fromOllama );
	t.deepEqual( await levels( { '/api/v1/models': lmStudio } ), fromLmStudio );
	t.deepEqual( await levels( { '/props': llamaCpp } ), fromLlamaCpp );
	t.deepEqual( await levels( { '/api/show': { thinking: { values: [ true, false ], default: false } } } ), { levels: [ 'none' ], defaultLevel: 'none' } );
} );

test( 'levels() asks the origin of the address, with the key', async ( t ) => {
	const seen: Seen[] = [];
	await Discovery.levels( stub( {}, seen ), target( 'openai', 'sekret' ), 'm', 1000, signal() );
	t.deepEqual( seen.map( ( request: Seen ) => [ request.method, request.url, request.authorization, request.body ] ), [
		[ 'POST', 'http://host:8080/api/show', 'Bearer sekret', { model: 'm' } ],
		[ 'GET', 'http://host:8080/api/v1/models', 'Bearer sekret', undefined ],
		[ 'GET', 'http://host:8080/props', 'Bearer sekret', undefined ]
	] );
} );

test( 'levels() asks an anthropic service with its credential', async ( t ) => {
	const seen: Seen[] = [];
	t.deepEqual( await Discovery.levels( stub( { '/props': llamaCpp }, seen ), target( 'anthropic', 'sekret' ), 'm', 1000, signal() ), fromLlamaCpp );
	for( const request of seen ) {
		t.is( request.headers[ 'x-api-key' ], 'sekret' );
		t.is( request.headers[ 'anthropic-version' ], '2023-06-01' );
		t.is( request.authorization, null );
	}
} );

test( 'levels() takes the first server in order that declares levels', async ( t ) => {
	t.deepEqual( await levels( { '/api/show': ollama, '/api/v1/models': lmStudio, '/props': llamaCpp } ), fromOllama );
	t.deepEqual( await levels( { '/api/v1/models': lmStudio, '/props': llamaCpp } ), fromLmStudio );
	t.deepEqual( await levels( { '/api/show': { thinking: { values: [ true, 'a b' ] } }, '/props': llamaCpp } ), fromLlamaCpp );
	t.deepEqual( await levels( { '/api/show': { thinking: { values: [] } }, '/props': llamaCpp } ), { levels: [] } );
	t.deepEqual( await levels( { '/api/v1/models': { models: [ { key: 'm', capabilities: { reasoning: { allowed_options: [] } } } ] }, '/props': llamaCpp } ), { levels: [] } );
} );

test( 'levels() declares nothing for missing, broken or empty replies', async ( t ) => {
	t.deepEqual( await levels( {} ), {} );
	t.deepEqual( await levels( { '/api/show': 'network', '/api/v1/models': 'junk', '/props': 'denied' } ), {} );
	t.deepEqual( await levels( { '/api/show': null, '/api/v1/models': { models: 'x' }, '/props': { chat_template_caps: {} } } ), {} );
	t.deepEqual( await levels( { '/api/show': { thinking: {} }, '/api/v1/models': { models: [ { key: 'm' } ] }, '/props': { chat_template_caps: { reasoning_effort_levels: [] } } } ), {} );
} );

test( 'levels() uses an answer given while another server hangs until the timeout', async ( t ) => {
	t.deepEqual( await levels( { '/api/show': 'hang', '/props': llamaCpp }, 30 ), fromLlamaCpp );
	t.deepEqual( await levels( { '/api/show': 'hang', '/api/v1/models': 'hang', '/props': 'hang' }, 30 ), {} );
} );

test( 'levels() ends when the caller cancels', async ( t ) => {
	const controller: AbortController = new AbortController();
	const pending: Promise<Levels> = Discovery.levels( stub( { '/api/show': 'hang', '/api/v1/models': 'hang', '/props': 'hang' } ), target(), 'm', 60000, controller.signal );
	controller.abort();
	t.deepEqual( await pending, {} );
} );
