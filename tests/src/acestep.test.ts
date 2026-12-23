import test from 'ava';
import { AceStepClient, AceStepCppClient } from '#backend/acestep.js';
import { AudioClientFactory } from '#backend/audio-factory.js';
import type { AudioRequest } from '#backend/audio.js';
import { Failure, Rejection } from '#backend/failure.js';
import { MultipartParser } from '#backend/multipart.js';
import type { AudioEndpointConfig } from '#backend/keys.js';
import type { Undefinedable } from '#backend/types.js';

test( 'parseMultipartMixed parses boundary from content-type', ( t ) => {
	const contentType: string = 'multipart/mixed; boundary=abc123';
	const body: Buffer = Buffer.concat( [
		Buffer.from( '--abc123\r\nContent-Type: text/plain\r\n\r\n' ),
		Buffer.from( 'Part 1' ),
		Buffer.from( '\r\n--abc123\r\nContent-Type: audio/mpeg\r\n\r\n' ),
		Buffer.from( [ 0xff, 0xfb ] ),
		Buffer.from( '\r\n--abc123--' )
	] );

	const parts: Array<{ headers: Record<string, string>; data: Buffer }> = MultipartParser.parseMixed( body, contentType );
	t.is( parts.length, 2 );
	t.is( parts[ 0 ].data.toString(), 'Part 1' );
	t.deepEqual( parts[ 1 ].data, Buffer.from( [ 0xff, 0xfb ] ) );
} );

test( 'parseMultipartMixed extracts headers with lowercase keys', ( t ) => {
	const contentType: string = 'multipart/mixed; boundary=xyz';
	const body: Buffer = Buffer.concat( [
		Buffer.from( '--xyz\r\nContent-Type: text/plain\r\nX-Custom: value\r\n\r\n' ),
		Buffer.from( 'data' ),
		Buffer.from( '\r\n--xyz--' )
	] );

	const parts: Array<{ headers: Record<string, string>; data: Buffer }> = MultipartParser.parseMixed( body, contentType );
	t.is( parts[ 0 ].headers[ 'content-type' ], 'text/plain' );
	t.is( parts[ 0 ].headers[ 'x-custom' ], 'value' );
} );

test( 'parseMultipartMixed throws on missing boundary', ( t ) => {
	const contentType: string = 'multipart/mixed';
	const body: Buffer = Buffer.from( 'data' );
	const error: Undefinedable<{ message: string }> = t.throws( () => MultipartParser.parseMixed( body, contentType ) );
	t.true( !!error );
} );

test( 'parseMultipartMixed handles quoted boundary', ( t ) => {
	const contentType: string = 'multipart/mixed; boundary="quote-bound"';
	const body: Buffer = Buffer.concat( [
		Buffer.from( '--quote-bound\r\nContent-Type: text/plain\r\n\r\n' ),
		Buffer.from( 'data' ),
		Buffer.from( '\r\n--quote-bound--' )
	] );

	const parts: Array<{ headers: Record<string, string>; data: Buffer }> = MultipartParser.parseMixed( body, contentType );
	t.is( parts.length, 1 );
} );

test( 'AudioClientFactory.create returns AceStepClient for acestep', ( t ) => {
	const config: AudioEndpointConfig = {
		url: 'http://localhost:8001',
		apiKey: '',
		api: 'acestep',
		model: ''
	};

	const client: unknown = AudioClientFactory.create( config, async ( ) => new Response() );
	t.truthy( client );
	t.true( 'generate' in ( client as Record<string, unknown> ) );
} );

test( 'AudioClientFactory.create returns AceStepCppClient for acestep.cpp', ( t ) => {
	const config: AudioEndpointConfig = {
		url: 'http://localhost:8001',
		apiKey: '',
		api: 'acestep.cpp',
		model: ''
	};

	const client: unknown = AudioClientFactory.create( config, async ( ) => new Response() );
	t.truthy( client );
	t.true( 'generate' in ( client as Record<string, unknown> ) );
} );

// ── scripted-fetch helpers ────────────────────────────────────────────────────

interface FakeCall {
	url: string;
	headers: Record<string, string>;
	method: string;
	body: unknown;
}

interface QueueEntry {
	jsonData?: unknown;
	bytes?: Buffer;
	contentType?: string;
	ok?: boolean;
	status?: number;
}

type QueuedFetch = { fakeFetch: typeof fetch; calls: FakeCall[] };
type MultipartBody = { body: Buffer; contentType: string };

function makeQueuedFetch( queue: QueueEntry[] ): { fakeFetch: typeof fetch; calls: FakeCall[] } {
	const calls: FakeCall[] = [];
	let idx: number = 0;
	const fakeFetch: ( input: RequestInfo | URL, init?: RequestInit ) => Promise<Response> = async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
		const entry: QueueEntry = queue[ idx++ ] ?? { jsonData: {} };
		const rawBody: Undefinedable<BodyInit | null> = init?.body;
		const bodyText: string = String( rawBody ?? '' );
		let parsedBody: unknown = null;
		if( '' !== bodyText ) {
			try { parsedBody = JSON.parse( bodyText ); } catch { parsedBody = bodyText; }
		}
		calls.push( { url: String( input ), headers: ( init?.headers ?? {} ) as Record<string, string>, method: init?.method ?? 'GET', body: parsedBody } );
		const ct: string = entry.contentType ?? 'application/json';
		const status: number = entry.status ?? ( ( false === entry.ok ) ? 500 : 200 );
		const body: BodyInit = ( entry.bytes ) ? ( entry.bytes as unknown as BodyInit ) : JSON.stringify( entry.jsonData ?? {} );
		return new Response( body, { status, headers: { 'Content-Type': ct } } );
	};
	return { fakeFetch: fakeFetch as typeof fetch, calls };
}

const noopSleep: ( _ms: number ) => Promise<void> = async ( _ms: number ): Promise<void> => {};

const nativeConfig: AudioEndpointConfig = { url: 'http://localhost:8001', apiKey: '', api: 'acestep', model: '' };
const cppConfig: AudioEndpointConfig = { url: 'http://localhost:8001', apiKey: '', api: 'acestep.cpp', model: '' };

const baseRequest: AudioRequest = {
	prompt: 'dark pop. Title: "T"',
	lyrics: '[Instrumental]',
	vocalLanguage: 'en',
	audioDuration: 180,
	inferenceSteps: 8,
	seed: 12345
};

const fakeAudioBytes: Buffer = Buffer.from( [ 0xff, 0xfb, 0x90, 0x00, 0x01, 0x02 ] );

/** The reply of /query_result for one task. */
function queried( taskId: string, status: number, result: unknown[] = [] ): QueueEntry {
	return { jsonData: { code: 200, data: [ { task_id: 'another', status: 2, result: '[]' }, { task_id: taskId, status, result: JSON.stringify( result ) } ] } };
}

function nativeHappyQueue( audioBytes: Buffer = fakeAudioBytes ): QueueEntry[] {
	return [
		{ jsonData: { code: 200, data: { task_id: 'task-1', status: 'queued' } } },
		queried( 'task-1', 0 ),
		queried( 'task-1', 1, [ { file: '/v1/audio?path=abc.mp3' }, { file: '/v1/audio?path=other.mp3' } ] ),
		{ bytes: audioBytes, contentType: 'audio/mpeg' }
	];
}

// ── AceStepClient (native) ────────────────────────────────────────────────────

test( 'AceStepClient happy path resolves with downloaded bytes and one release_task call', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	const result: Buffer = await client.generate( baseRequest );

	t.true( result.equals( fakeAudioBytes ) );
	const releaseCount: number = calls.filter( ( c: FakeCall ) => c.url.includes( 'release_task' ) ).length;
	t.is( releaseCount, 1 );
} );

test( 'AceStepClient release_task body has required fields and the lyrics of the request', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	await client.generate( baseRequest );

	const body: Record<string, unknown> = calls[ 0 ].body as Record<string, unknown>;
	t.is( body[ 'vocal_language' ], 'en' );
	t.is( body[ 'audio_duration' ], 180 );
	t.is( body[ 'inference_steps' ], 8 );
	t.is( body[ 'audio_format' ], 'mp3' );
	t.is( body[ 'batch_size' ], 1 );
	t.is( body[ 'thinking' ], false );
	t.is( body[ 'sample_mode' ], false );
	t.is( body[ 'use_format' ], false );
	t.is( body[ 'seed' ], 12345 );
	t.is( body[ 'use_random_seed' ], false );
	t.false( 'quality' in body );
	t.is( body[ 'lyrics' ], '[Instrumental]' );
} );

test( 'AceStepClient omits audio_duration when audioDuration is undefined', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	const requestWithoutDuration: AudioRequest = { ...baseRequest, audioDuration: undefined };
	await client.generate( requestWithoutDuration );

	const body: Record<string, unknown> = calls[ 0 ].body as Record<string, unknown>;
	t.false( 'audio_duration' in body );
	t.is( body[ 'inference_steps' ], 8 );
} );

test( 'AceStepClient follows the documented task API', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( { ...nativeConfig, apiKey: 'k' }, fakeFetch, noopSleep );
	await client.generate( baseRequest );

	t.deepEqual( calls.map( ( call: FakeCall ): string => `${ call.method } ${ call.url.slice( nativeConfig.url.length ) }` ), [ 'POST /release_task', 'POST /query_result', 'POST /query_result', 'GET /v1/audio?path=abc.mp3' ] );
	t.deepEqual( calls[ 1 ].body, { task_id_list: [ 'task-1' ] } );
	t.true( calls.every( ( call: FakeCall ): boolean => 'Bearer k' === call.headers[ 'Authorization' ] ) );
} );

test( 'AceStepClient takes a failed task as a failure with the explanation of the server', async ( t ) => {
	const { fakeFetch }: QueuedFetch = makeQueuedFetch( [
		{ jsonData: { code: 200, data: { task_id: 'task-fail' } } },
		queried( 'task-fail', 2, [ { error: 'out of\nmemory' } ] )
	] );
	const error: Undefinedable<Failure> = await t.throwsAsync<Failure>( new AceStepClient( nativeConfig, fakeFetch, noopSleep ).generate( baseRequest ) );
	t.false( error instanceof Rejection );
	t.is( Failure.describe( error ), 'AceStep task failed: out of memory' );
} );

for( const [ status, rejected ] of [ [ 400, true ], [ 422, true ], [ 401, false ], [ 429, false ], [ 500, false ] ] as Array<[ number, boolean ]> ) {
	test( `AceStep clients answered ${ status } on submission ${ rejected ? 'reject the song' : 'fail' }`, async ( t ) => {
		for( const client of [ AceStepClient, AceStepCppClient ] ) {
			const { fakeFetch }: QueuedFetch = makeQueuedFetch( [ { status, jsonData: { detail: 'key secret-key refused' } } ] );
			const error: Undefinedable<Failure> = await t.throwsAsync<Failure>( new client( { ...nativeConfig, apiKey: 'secret-key' }, fakeFetch, noopSleep ).generate( baseRequest ) );
			t.is( error instanceof Rejection, rejected );
			t.true( Failure.describe( error ).endsWith( `answered ${ status }: key *** refused` ) );
		}
	} );
}

test( 'AceStep clients take an error while polling as a failure about the server', async ( t ) => {
	for( const client of [ AceStepClient, AceStepCppClient ] ) {
		const { fakeFetch }: QueuedFetch = makeQueuedFetch( [ { jsonData: { id: 'x', data: { task_id: 'x' } } }, { status: 400, jsonData: {} } ] );
		const error: Undefinedable<Failure> = await t.throwsAsync<Failure>( new client( nativeConfig, fakeFetch, noopSleep ).generate( baseRequest ) );
		t.false( error instanceof Rejection );
	}
} );

test( 'AceStep clients leave absent inference steps out of the request', async ( t ) => {
	for( const [ client, queue ] of [ [ AceStepClient, nativeHappyQueue() ], [ AceStepCppClient, cppHappyQueue() ] ] as const ) {
		const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( queue );
		await new client( nativeConfig, fakeFetch, noopSleep ).generate( { ...baseRequest, inferenceSteps: undefined } );
		t.false( 'inference_steps' in ( calls[ 0 ].body as Record<string, unknown> ) );
	}
} );

test( 'AceStepClient rejects with timeout error when polling never completes', async ( t ) => {
	const origDateNow: () => number = Date.now;
	let fakeTime: number = origDateNow();
	Date.now = (): number => fakeTime;

	try {
		const timeoutFetch: ( input: RequestInfo | URL, _init?: RequestInit ) => Promise<Response> = async ( input: RequestInfo | URL, _init?: RequestInit ): Promise<Response> => {
			const url: string = String( input );
			let jsonData: unknown;
			if( url.includes( 'release_task' ) ) {
				jsonData = { data: { task_id: 'task-timeout' } };
			} else {
				jsonData = { data: [ { task_id: 'task-timeout', status: 0, result: '[]' } ] };
			}
			return new Response( JSON.stringify( jsonData ), { status: 200 } );
		};
		const clockSleep: ( ms: number ) => Promise<void> = async ( ms: number ): Promise<void> => { fakeTime += ms; };
		const client: AceStepClient = new AceStepClient( nativeConfig, timeoutFetch as typeof fetch, clockSleep );
		const error: Undefinedable<{ message: string }> = await t.throwsAsync( client.generate( baseRequest ) );
		t.true( !!error && error.message.toLowerCase().includes( 'timeout' ) );
	} finally {
		Date.now = origDateNow;
	}
} );

// ── AceStepCppClient ──────────────────────────────────────────────────────────

function buildMultipartAudioBody( audioPart: Buffer ): { body: Buffer; contentType: string } {
	const boundary: string = 'testboundary1';
	const header: Buffer = Buffer.from( `--${ boundary }\r\nContent-Type: audio/mpeg\r\n\r\n` );
	const trailer: Buffer = Buffer.from( `\r\n--${ boundary }--` );
	return {
		body: Buffer.concat( [ header, audioPart, trailer ] ),
		contentType: `multipart/mixed; boundary=${ boundary }`
	};
}

function cppHappyQueue( audioPart: Buffer = fakeAudioBytes ): QueueEntry[] {
	const { body, contentType }: MultipartBody = buildMultipartAudioBody( audioPart );
	return [
		{ jsonData: { id: 'job-1' } },
		{ jsonData: { status: 'running' } },
		{ jsonData: { status: 'done' } },
		{ bytes: body, contentType }
	];
}

test( 'AceStepCppClient synth body has caption, synth_batch_size, seed and the lyrics of the request', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	await client.generate( baseRequest );

	const body: Record<string, unknown> = calls[ 0 ].body as Record<string, unknown>;
	t.is( body[ 'caption' ], baseRequest.prompt );
	t.is( body[ 'synth_batch_size' ], 1 );
	t.is( body[ 'seed' ], 12345 );
	t.is( body[ 'output_format' ], 'mp3' );
	t.false( 'quality' in body );
	t.is( body[ 'lyrics' ], '[Instrumental]' );
} );

test( 'AceStepCppClient sends quality when set', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	await client.generate( { ...baseRequest, quality: 3 } );
	const body: Record<string, unknown> = calls[ 0 ].body as Record<string, unknown>;
	t.is( body[ 'quality' ], 3 );
} );

test( 'AceStepCppClient sends quality 0', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	await client.generate( { ...baseRequest, quality: 0 } );
	const body: Record<string, unknown> = calls[ 0 ].body as Record<string, unknown>;
	t.is( body[ 'quality' ], 0 );
} );

test( 'AceStepCppClient omits duration when audioDuration is undefined', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	const requestWithoutDuration: AudioRequest = { ...baseRequest, audioDuration: undefined };
	await client.generate( requestWithoutDuration );

	const body: Record<string, unknown> = calls[ 0 ].body as Record<string, unknown>;
	t.false( 'duration' in body );
	t.is( body[ 'inference_steps' ], 8 );
} );

test( 'AceStepCppClient happy path resolves with audio bytes from multipart body', async ( t ) => {
	const { fakeFetch }: QueuedFetch = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	const result: Buffer = await client.generate( baseRequest );
	t.true( result.equals( fakeAudioBytes ) );
} );

test( 'AceStepCppClient takes a failed job as a failure', async ( t ) => {
	const queue: QueueEntry[] = [
		{ jsonData: { id: 'job-fail' } },
		{ jsonData: { status: 'failed' } }
	];
	const { fakeFetch }: QueuedFetch = makeQueuedFetch( queue );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	const error: Undefinedable<{ message: string }> = await t.throwsAsync( client.generate( baseRequest ) );
	t.true( !!error && error.message.includes( 'failed' ) );
	t.false( error instanceof Rejection );
} );

test( 'AceStepClient omits vocal_language from payload when vocalLanguage is undefined', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	const requestWithoutLanguage: AudioRequest = { ...baseRequest, vocalLanguage: undefined };
	await client.generate( requestWithoutLanguage );

	const body: Record<string, unknown> = calls[ 0 ].body as Record<string, unknown>;
	t.false( 'vocal_language' in body );
} );

test( 'AceStepClient includes vocal_language in payload when vocalLanguage is defined', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	await client.generate( baseRequest );

	const body: Record<string, unknown> = calls[ 0 ].body as Record<string, unknown>;
	t.true( 'vocal_language' in body );
	t.is( body[ 'vocal_language' ], 'en' );
} );

test( 'AceStepCppClient omits vocal_language from payload when vocalLanguage is undefined', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	const requestWithoutLanguage: AudioRequest = { ...baseRequest, vocalLanguage: undefined };
	await client.generate( requestWithoutLanguage );

	const body: Record<string, unknown> = calls[ 0 ].body as Record<string, unknown>;
	t.false( 'vocal_language' in body );
} );

test( 'AceStepCppClient includes vocal_language in payload when vocalLanguage is defined', async ( t ) => {
	const { fakeFetch, calls }: QueuedFetch = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	await client.generate( baseRequest );

	const body: Record<string, unknown> = calls[ 0 ].body as Record<string, unknown>;
	t.true( 'vocal_language' in body );
	t.is( body[ 'vocal_language' ], 'en' );
} );
