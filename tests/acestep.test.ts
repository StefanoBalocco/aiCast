import test from 'ava';
import { MultipartParser, AudioClientFactory, AceStepClient, AceStepCppClient, type AceStepRequest } from '#dist/acestep.js';
import { type AudioEndpointConfig } from '#dist/keys.js';
import type { Undefinedable } from '#dist/types.js';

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
	t.true( null !== error );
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
		api: 'acestep'
	};

	const client: unknown = AudioClientFactory.create( config, async ( ) => new Response() );
	t.truthy( client );
	t.true( 'generate' in ( client as Record<string, unknown> ) );
} );

test( 'AudioClientFactory.create returns AceStepCppClient for acestep.cpp', ( t ) => {
	const config: AudioEndpointConfig = {
		url: 'http://localhost:8001',
		apiKey: '',
		api: 'acestep.cpp'
	};

	const client: unknown = AudioClientFactory.create( config, async ( ) => new Response() );
	t.truthy( client );
	t.true( 'generate' in ( client as Record<string, unknown> ) );
} );

// ── scripted-fetch helpers ────────────────────────────────────────────────────

interface FakeCall {
	url: string;
	method: string;
	body: unknown;
}

interface QueueEntry {
	jsonData?: unknown;
	bytes?: Buffer;
	contentType?: string;
	ok?: boolean;
}

function makeQueuedFetch( queue: QueueEntry[] ): { fakeFetch: typeof fetch; calls: FakeCall[] } {
	const calls: FakeCall[] = [];
	let idx: number = 0;
	const fakeFetch = async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
		const entry: QueueEntry = queue[ idx++ ] ?? { jsonData: {} };
		const rawBody: Undefinedable<BodyInit | null> = init?.body;
		const bodyText: string = ( null !== rawBody && undefined !== rawBody ) ? String( rawBody ) : '';
		let parsedBody: unknown = null;
		if( '' !== bodyText ) {
			try { parsedBody = JSON.parse( bodyText ); } catch { parsedBody = bodyText; }
		}
		calls.push( { url: String( input ), method: init?.method ?? 'GET', body: parsedBody } );
		const ct: string = entry.contentType ?? 'application/json';
		const status: number = ( false === entry.ok ) ? 500 : 200;
		const body: BodyInit = ( entry.bytes !== undefined ) ? ( entry.bytes as unknown as BodyInit ) : JSON.stringify( entry.jsonData ?? {} );
		return new Response( body, { status, headers: { 'Content-Type': ct } } );
	};
	return { fakeFetch: fakeFetch as typeof fetch, calls };
}

const noopSleep = async ( _ms: number ): Promise<void> => {};

const nativeConfig: AudioEndpointConfig = { url: 'http://localhost:8001', apiKey: '', api: 'acestep' };
const cppConfig: AudioEndpointConfig = { url: 'http://localhost:8001', apiKey: '', api: 'acestep.cpp' };

const baseRequest: AceStepRequest = {
	prompt: 'dark pop. Title: "T"',
	lyrics: undefined,
	vocalLanguage: 'en',
	audioDuration: 180,
	inferenceSteps: 8,
	seed: 12345
};

const fakeAudioBytes: Buffer = Buffer.from( [ 0xff, 0xfb, 0x90, 0x00, 0x01, 0x02 ] );

function nativeHappyQueue( audioBytes: Buffer = fakeAudioBytes ): QueueEntry[] {
	return [
		{ jsonData: { data: { task_id: 'task-1' } } },
		{ jsonData: { code: 0 } },
		{ jsonData: { code: 1, data: { file: '/v1/audio?path=abc.mp3' } } },
		{ bytes: audioBytes, contentType: 'audio/mpeg' }
	];
}

// ── AceStepClient (native) ────────────────────────────────────────────────────

test( 'AceStepClient happy path resolves with downloaded bytes and one release_task call', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	const result: Buffer = await client.generate( baseRequest );

	t.true( result.equals( fakeAudioBytes ) );
	const releaseCount: number = calls.filter( ( c: FakeCall ) => c.url.includes( 'release_task' ) ).length;
	t.is( releaseCount, 1 );
} );

test( 'AceStepClient release_task body has required fields and lyrics [inst] when lyrics undefined', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	await client.generate( baseRequest );

	const body = calls[ 0 ].body as Record<string, unknown>;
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
	t.is( body[ 'lyrics' ], '[inst]' );
} );

test( 'AceStepClient omits audio_duration when audioDuration is undefined', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	const requestWithoutDuration: AceStepRequest = { ...baseRequest, audioDuration: undefined };
	await client.generate( requestWithoutDuration );

	const body = calls[ 0 ].body as Record<string, unknown>;
	t.false( 'audio_duration' in body );
	t.is( body[ 'inference_steps' ], 8 );
} );

test( 'AceStepClient rejects when status code 2 returned', async ( t ) => {
	const queue: QueueEntry[] = [
		{ jsonData: { data: { task_id: 'task-fail' } } },
		{ jsonData: { code: 2, error: 'internal error' } }
	];
	const { fakeFetch } = makeQueuedFetch( queue );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	const error: Undefinedable<{ message: string }> = await t.throwsAsync( client.generate( baseRequest ) );
	t.true( null !== error && error.message.includes( 'AceStep task failed' ) );
} );

test( 'AceStepClient parses result data when delivered as a JSON string', async ( t ) => {
	const queue: QueueEntry[] = [
		{ jsonData: { data: { task_id: 'task-str' } } },
		{ jsonData: { code: 1, data: '{"file":"/v1/audio?path=strparsed.mp3"}' } },
		{ bytes: fakeAudioBytes, contentType: 'audio/mpeg' }
	];
	const { fakeFetch } = makeQueuedFetch( queue );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	const result: Buffer = await client.generate( baseRequest );
	t.true( result.equals( fakeAudioBytes ) );
} );

test( 'AceStepClient appends file field to base URL as-is for download', async ( t ) => {
	const filePath: string = '/v1/audio?path=abc.mp3';
	const queue: QueueEntry[] = [
		{ jsonData: { data: { task_id: 'task-url' } } },
		{ jsonData: { code: 1, data: { file: filePath } } },
		{ bytes: fakeAudioBytes, contentType: 'audio/mpeg' }
	];
	const { fakeFetch, calls } = makeQueuedFetch( queue );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	await client.generate( baseRequest );

	const downloadCall: Undefinedable<FakeCall> = calls.find( ( c: FakeCall ) => c.url.includes( '/v1/audio' ) );
	t.truthy( downloadCall );
	t.is( downloadCall?.url, nativeConfig.url + filePath );
} );

test( 'AceStepClient rejects with timeout error when polling never completes', async ( t ) => {
	const origDateNow: () => number = Date.now;
	let fakeTime: number = origDateNow();
	Date.now = (): number => fakeTime;

	try {
		const timeoutFetch = async ( input: RequestInfo | URL, _init?: RequestInit ): Promise<Response> => {
			const url: string = String( input );
			let jsonData: unknown;
			if( url.includes( 'release_task' ) ) {
				jsonData = { data: { task_id: 'task-timeout' } };
			} else {
				jsonData = { code: 0 };
			}
			return new Response( JSON.stringify( jsonData ), { status: 200 } );
		};
		const clockSleep = async ( ms: number ): Promise<void> => { fakeTime += ms; };
		const client: AceStepClient = new AceStepClient( nativeConfig, timeoutFetch as typeof fetch, clockSleep );
		const error: Undefinedable<{ message: string }> = await t.throwsAsync( client.generate( baseRequest ) );
		t.true( null !== error && error.message.toLowerCase().includes( 'timeout' ) );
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
	const { body, contentType } = buildMultipartAudioBody( audioPart );
	return [
		{ jsonData: { id: 'job-1' } },
		{ jsonData: { status: 'running' } },
		{ jsonData: { status: 'done' } },
		{ bytes: body, contentType }
	];
}

test( 'AceStepCppClient synth body has caption, synth_batch_size, seed and Instrumental lyrics when undefined', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	await client.generate( baseRequest );

	const body = calls[ 0 ].body as Record<string, unknown>;
	t.is( body[ 'caption' ], baseRequest.prompt );
	t.is( body[ 'synth_batch_size' ], 1 );
	t.is( body[ 'seed' ], 12345 );
	t.is( body[ 'output_format' ], 'mp3' );
	t.false( 'quality' in body );
	t.is( body[ 'lyrics' ], '[Instrumental]' );
	t.not( body[ 'lyrics' ], '' );
} );

test( 'AceStepCppClient sends quality when set', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	await client.generate( { ...baseRequest, quality: 3 } );
	const body = calls[ 0 ].body as Record<string, unknown>;
	t.is( body[ 'quality' ], 3 );
} );

test( 'AceStepCppClient sends quality 0', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	await client.generate( { ...baseRequest, quality: 0 } );
	const body = calls[ 0 ].body as Record<string, unknown>;
	t.is( body[ 'quality' ], 0 );
} );

test( 'AceStepCppClient omits duration when audioDuration is undefined', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	const requestWithoutDuration: AceStepRequest = { ...baseRequest, audioDuration: undefined };
	await client.generate( requestWithoutDuration );

	const body = calls[ 0 ].body as Record<string, unknown>;
	t.false( 'duration' in body );
	t.is( body[ 'inference_steps' ], 8 );
} );

test( 'AceStepCppClient happy path resolves with audio bytes from multipart body', async ( t ) => {
	const { fakeFetch } = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	const result: Buffer = await client.generate( baseRequest );
	t.true( result.equals( fakeAudioBytes ) );
} );

test( 'AceStepCppClient rejects when job status is failed', async ( t ) => {
	const queue: QueueEntry[] = [
		{ jsonData: { id: 'job-fail' } },
		{ jsonData: { status: 'failed' } }
	];
	const { fakeFetch } = makeQueuedFetch( queue );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	const error: Undefinedable<{ message: string }> = await t.throwsAsync( client.generate( baseRequest ) );
	t.true( null !== error && error.message.includes( 'failed' ) );
} );

test( 'AceStepClient omits vocal_language from payload when vocalLanguage is undefined', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	const requestWithoutLanguage: AceStepRequest = { ...baseRequest, vocalLanguage: undefined };
	await client.generate( requestWithoutLanguage );

	const body = calls[ 0 ].body as Record<string, unknown>;
	t.false( 'vocal_language' in body );
} );

test( 'AceStepClient includes vocal_language in payload when vocalLanguage is defined', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( nativeHappyQueue() );
	const client: AceStepClient = new AceStepClient( nativeConfig, fakeFetch, noopSleep );
	await client.generate( baseRequest );

	const body = calls[ 0 ].body as Record<string, unknown>;
	t.true( 'vocal_language' in body );
	t.is( body[ 'vocal_language' ], 'en' );
} );

test( 'AceStepCppClient omits vocal_language from payload when vocalLanguage is undefined', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	const requestWithoutLanguage: AceStepRequest = { ...baseRequest, vocalLanguage: undefined };
	await client.generate( requestWithoutLanguage );

	const body = calls[ 0 ].body as Record<string, unknown>;
	t.false( 'vocal_language' in body );
} );

test( 'AceStepCppClient includes vocal_language in payload when vocalLanguage is defined', async ( t ) => {
	const { fakeFetch, calls } = makeQueuedFetch( cppHappyQueue() );
	const client: AceStepCppClient = new AceStepCppClient( cppConfig, fakeFetch, noopSleep );
	await client.generate( baseRequest );

	const body = calls[ 0 ].body as Record<string, unknown>;
	t.true( 'vocal_language' in body );
	t.is( body[ 'vocal_language' ], 'en' );
} );
