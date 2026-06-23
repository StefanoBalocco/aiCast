import test from 'ava';
import { LlmClient } from '#dist/llm.js';
import { type TextEndpointConfig } from '#dist/keys.js';
import type { Undefinedable } from '#dist/types.js';

test( 'songFromResponse extracts title from TITLE line', ( t ) => {
	const response: string = 'TITLE: Ashes\n\n[verse]\nFalling down\n[chorus]\nAshes to ashes';
	const song: { title: string; lyrics: Undefinedable<string> } = LlmClient.songFromResponse( response, true );
	t.is( song.title, 'Ashes' );
} );

test( 'songFromResponse extracts lyrics after TITLE when withLyrics is true', ( t ) => {
	const response: string = 'TITLE: Ashes\n\n[verse]\nFalling down';
	const song: { title: string; lyrics: Undefinedable<string> } = LlmClient.songFromResponse( response, true );
	t.is( song.lyrics, '[verse]\nFalling down' );
} );

test( 'songFromResponse returns undefined lyrics when withLyrics is false', ( t ) => {
	const response: string = 'TITLE: Ashes\n\n[verse]\nFalling down';
	const song: { title: string; lyrics: Undefinedable<string> } = LlmClient.songFromResponse( response, false );
	t.is( song.lyrics, undefined );
} );

test( 'songFromResponse strips quotes from title', ( t ) => {
	const response: string = 'TITLE: "Ashes"\nmore content';
	const song: { title: string; lyrics: Undefinedable<string> } = LlmClient.songFromResponse( response, false );
	t.is( song.title, 'Ashes' );
} );

test( 'songFromResponse throws when TITLE line missing', ( t ) => {
	const response: string = 'No title here\njust lyrics';
	const error: Undefinedable<{ message: string }> = t.throws( () => LlmClient.songFromResponse( response, false ) );
	t.true( null !== error );
} );

test( 'songFromResponse throws when withLyrics true but no body', ( t ) => {
	const response: string = 'TITLE: Ashes';
	const error: Undefinedable<{ message: string }> = t.throws( () => LlmClient.songFromResponse( response, true ) );
	t.true( null !== error );
} );

test( 'nameFromResponse returns non-empty string', ( t ) => {
	const result: string = LlmClient.nameFromResponse( 'Band Name' );
	t.is( result, 'Band Name' );
} );

test( 'nameFromResponse throws on empty response', ( t ) => {
	const error: Undefinedable<{ message: string }> = t.throws( () => LlmClient.nameFromResponse( '' ) );
	t.true( null !== error );
} );

test( 'nameFromResponse strips whitespace', ( t ) => {
	const result: string = LlmClient.nameFromResponse( '  Band Name  ' );
	t.is( result, 'Band Name' );
} );

test( 'LlmClient bandName makes correct request', async ( t ) => {
	const config: TextEndpointConfig = {
		url: 'http://localhost:8080/api/v1',
		apiKey: 'test-key',
		model: 'gpt-4'
	};

	let capturedRequest: { method: string; url: string; body: unknown; headers: Record<string, string> } = {
		method: '',
		url: '',
		body: null,
		headers: {}
	};

	const fakeFetch: typeof fetch = async ( url: string | URL | Request, init?: RequestInit ) => {
		capturedRequest = {
			method: init?.method ?? 'GET',
			url: url.toString(),
			body: init?.body ? JSON.parse( init.body.toString() ) : null,
			headers: ( init?.headers as Record<string, string> ) ?? {}
		};

		return new Response( JSON.stringify( {
			choices: [ { message: { content: 'Test Band' } } ]
		} ), { status: 200 } );
	};

	const client: LlmClient = new LlmClient( config, fakeFetch );
	const result: string = await client.bandName( 'dark pop', 'en' );

	t.is( result, 'Test Band' );
	t.is( capturedRequest.method, 'POST' );
	t.true( capturedRequest.url.includes( '/chat/completions' ) );
	t.is( capturedRequest.headers[ 'Authorization' ], 'Bearer test-key' );
} );

test( 'LlmClient song makes correct request with theme', async ( t ) => {
	const config: TextEndpointConfig = {
		url: 'http://localhost:8080/api/v1',
		apiKey: 'test-key',
		model: 'gpt-4'
	};

	let requestCount: number = 0;
	let capturedUserMessage: string = '';

	const fakeFetch: typeof fetch = async ( _url: string | URL | Request, init?: RequestInit ) => {
		requestCount++;
		if( init?.body ) {
			const parsed: { messages?: Array<{ role: string; content: string }> } = JSON.parse( init.body.toString() );
			if( parsed.messages && parsed.messages[ 1 ] ) {
				capturedUserMessage = parsed.messages[ 1 ].content;
			}
		}
		return new Response( JSON.stringify( {
			choices: [ { message: { content: 'TITLE: Test Song\n[verse]\nLyrics here' } } ]
		} ), { status: 200 } );
	};

	const client: LlmClient = new LlmClient( config, fakeFetch );
	const result: { title: string; lyrics: Undefinedable<string> } = await client.song( 'dark pop', 'en', 'rain', 180 );

	t.is( result.title, 'Test Song' );
	t.true( undefined !== result.lyrics );
	t.is( requestCount, 1 );
	t.true( capturedUserMessage.includes( 'TITLE: ' ), 'prompt must instruct TITLE: prefix' );
	t.true( capturedUserMessage.includes( 'rain' ), 'prompt must include the theme' );
} );

test( 'LlmClient song with undefined theme requests title only', async ( t ) => {
	const config: TextEndpointConfig = {
		url: 'http://localhost:8080/api/v1',
		apiKey: 'test-key',
		model: 'gpt-4'
	};

	let capturedUserMessage: string = '';

	const fakeFetch: typeof fetch = async ( _url: string | URL | Request, init?: RequestInit ) => {
		if( init?.body ) {
			const parsed: { messages?: Array<{ role: string; content: string }> } = JSON.parse( init.body.toString() );
			if( parsed.messages && parsed.messages[ 1 ] ) {
				capturedUserMessage = parsed.messages[ 1 ].content;
			}
		}
		return new Response( JSON.stringify( {
			choices: [ { message: { content: 'TITLE: Instrumental' } } ]
		} ), { status: 200 } );
	};

	const client: LlmClient = new LlmClient( config, fakeFetch );
	const result: { title: string; lyrics: Undefinedable<string> } = await client.song( 'dark pop', 'en', undefined, 120 );

	t.is( result.title, 'Instrumental' );
	t.is( result.lyrics, undefined );
	t.true( capturedUserMessage.includes( 'TITLE: ' ), 'prompt must instruct TITLE: prefix' );
} );

test( 'LlmClient throws on non-2xx response', async ( t ) => {
	const config: TextEndpointConfig = {
		url: 'http://localhost:8080/api/v1',
		apiKey: 'test-key',
		model: 'gpt-4'
	};

	const fakeFetch: typeof fetch = async ( ) => {
		return new Response( 'Not Found', { status: 404 } );
	};

	const client: LlmClient = new LlmClient( config, fakeFetch );
	const error: Undefinedable<{ message: string }> = await t.throwsAsync( () => client.bandName( 'dark pop', 'en' ) );
	t.true( null !== error );
} );

test( 'LlmClient does not send Authorization header when apiKey is empty', async ( t ) => {
	const config: TextEndpointConfig = {
		url: 'http://localhost:8080/api/v1',
		apiKey: '',
		model: 'gpt-4'
	};

	let headers: Record<string, string> = {};

	const fakeFetch: typeof fetch = async ( _url: string | URL | Request, init?: RequestInit ) => {
		headers = ( init?.headers as Record<string, string> ) ?? {};
		return new Response( JSON.stringify( {
			choices: [ { message: { content: 'Test Band' } } ]
		} ), { status: 200 } );
	};

	const client: LlmClient = new LlmClient( config, fakeFetch );
	await client.bandName( 'dark pop', 'en' );

	t.false( 'Authorization' in headers );
} );

test( 'LlmClient includes reasoning_effort in request when configured', async ( t ) => {
	const config: TextEndpointConfig = {
		url: 'http://localhost:8080/api/v1',
		apiKey: 'test-key',
		model: 'gpt-4',
		reasoningEffort: 'high'
	};

	let capturedBody: unknown = null;

	const fakeFetch: typeof fetch = async ( _url: string | URL | Request, init?: RequestInit ) => {
		if( init?.body ) {
			capturedBody = JSON.parse( init.body.toString() );
		}
		return new Response( JSON.stringify( {
			choices: [ { message: { content: 'Test Band' } } ]
		} ), { status: 200 } );
	};

	const client: LlmClient = new LlmClient( config, fakeFetch );
	await client.bandName( 'dark pop', 'en' );

	t.true( null !== capturedBody );
	const body: { reasoning_effort?: string } = capturedBody as { reasoning_effort?: string };
	t.is( body.reasoning_effort, 'high' );
} );

test( 'LlmClient omits reasoning_effort from request when undefined', async ( t ) => {
	const config: TextEndpointConfig = {
		url: 'http://localhost:8080/api/v1',
		apiKey: 'test-key',
		model: 'gpt-4'
	};

	let capturedBody: unknown = null;

	const fakeFetch: typeof fetch = async ( _url: string | URL | Request, init?: RequestInit ) => {
		if( init?.body ) {
			capturedBody = JSON.parse( init.body.toString() );
		}
		return new Response( JSON.stringify( {
			choices: [ { message: { content: 'Test Band' } } ]
		} ), { status: 200 } );
	};

	const client: LlmClient = new LlmClient( config, fakeFetch );
	await client.bandName( 'dark pop', 'en' );

	t.true( null !== capturedBody );
	const body: Record<string, unknown> = capturedBody as Record<string, unknown>;
	t.false( 'reasoning_effort' in body );
} );

test( 'songFromResponse parses title with lazy regex stripping trailing spaces', ( t ) => {
	const response: string = 'TITLE: My Song   \n[verse]\nLyrics';
	const song: { title: string; lyrics: Undefinedable<string> } = LlmClient.songFromResponse( response, true );
	t.is( song.title, 'My Song' );
} );
