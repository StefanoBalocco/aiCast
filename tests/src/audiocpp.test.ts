import test from 'ava';
import type { ExecutionContext } from 'ava';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AudioClientFactory } from '#backend/audio-factory.js';
import type { AudioRequest } from '#backend/audio.js';
import { AudioCppClient } from '#backend/audiocpp.js';
import type { AudioCppModel } from '#backend/audiocpp.js';
import { Failure, Rejection } from '#backend/failure.js';
import type { AudioEndpointConfig } from '#backend/keys.js';
import { LongRequest } from '#backend/long-request.js';
import type { Undefinedable } from '#backend/types.js';

interface Call { method: string; url: string; authorization: Undefinedable<string>; body: unknown; }
interface Reply { status?: number; body?: unknown; delay?: number; }

const mp3: Buffer = Buffer.from( [ 0xff, 0xfb, 0x90, 0x00, 0x01, 0x02 ] );
const wav: Buffer = Buffer.from( 'RIFF\x24\x00\x00\x00WAVEfmt ', 'latin1' );
const wavMessage: string = 'audio.cpp answered with WAV: build its server with the mp3_encode module';

const request: AudioRequest = { prompt: 'dark pop. Title: "T"', lyrics: '[verse]\nrain', vocalLanguage: 'it', audioDuration: 180, seed: 12345 };
const instrumental: AudioRequest = { prompt: 'jazz. Title: "I"', lyrics: '[Instrumental]', audioDuration: 90, seed: 7 };

const everything: AudioCppModel = {
	id: 'm', mode: 'offline',
	params: [ { name: 'lyrics' }, { name: 'language' }, { name: 'duration_sec', min: 0.08, max: 600 }, { name: 'num_inference_steps', min: 1 }, { name: 'seed', min: 0, max: 4294967295 }, { name: 'abc' } ]
};

/** A server answering as the handler says, with the requests it received. */
async function serve( t: ExecutionContext, handler: ( call: Call ) => Reply ): Promise<{ url: string; calls: Call[] }> {
	const calls: Call[] = [];
	const server: Server = createServer( ( incoming: IncomingMessage, response: ServerResponse ): void => {
		const chunks: Buffer[] = [];
		incoming.on( 'data', ( chunk: Buffer ): void => { chunks.push( chunk ); } );
		incoming.on( 'end', (): void => {
			const text: string = Buffer.concat( chunks ).toString();
			const call: Call = { method: incoming.method ?? '', url: incoming.url ?? '', authorization: incoming.headers.authorization, body: '' === text ? undefined : JSON.parse( text ) };
			calls.push( call );
			const reply: Reply = handler( call );
			const body: Buffer | string = Buffer.isBuffer( reply.body ) ? reply.body : JSON.stringify( reply.body ?? {} );
			setTimeout( (): void => {
				response.writeHead( reply.status ?? 200, { 'Content-Type': Buffer.isBuffer( reply.body ) ? 'audio/mpeg' : 'application/json' } );
				response.end( body );
			}, reply.delay ?? 0 );
		} );
	} );
	await new Promise<void>( ( resolve: () => void ): void => { server.listen( 0, '127.0.0.1', resolve ); } );
	t.teardown( (): void => {
		server.closeAllConnections();
		server.close();
	} );
	return { url: `http://127.0.0.1:${ ( server.address() as AddressInfo ).port }`, calls };
}

function config( url: string, apiKey: string = '' ): AudioEndpointConfig {
	return { url, apiKey, api: 'audio.cpp', model: 'm' };
}

/** A server with the model `m`, answering a speech request with the given reply. */
function withModel( speech: Reply, model: AudioCppModel = everything ): ( call: Call ) => Reply {
	return ( call: Call ): Reply => call.url.startsWith( '/v1/models' ) ? { body: { object: 'list', data: [ { id: 'other', params: [] }, model ] } } : speech;
}

test( 'options holds every declared value of a song', ( t ) => {
	t.deepEqual( AudioCppClient.options( everything, { ...request, inferenceSteps: 20 } ), { lyrics: '[verse]\nrain', language: 'it', duration_sec: 180, num_inference_steps: 20, seed: 12345 } );
	t.deepEqual( AudioCppClient.options( everything, instrumental ), { lyrics: '[Instrumental]', duration_sec: 90, seed: 7 } );
} );

test( 'options holds only the declared names', ( t ) => {
	t.deepEqual( AudioCppClient.options( { ...everything, params: [ { name: 'seed' }, { name: 'constructor' } ] }, request ), { seed: 12345 } );
	t.deepEqual( AudioCppClient.options( { ...everything, params: [] }, request ), {} );
} );

test( 'options limits numbers to the declared minimum and maximum', ( t ) => {
	const model: AudioCppModel = { ...everything, params: [ { name: 'duration_sec', max: 120 }, { name: 'num_inference_steps', min: 4, max: 8 }, { name: 'seed', max: 100 } ] };
	t.deepEqual( AudioCppClient.options( model, { ...request, inferenceSteps: 1 } ), { duration_sec: 120, num_inference_steps: 4, seed: 100 } );
	t.deepEqual( AudioCppClient.options( model, { ...request, audioDuration: 60, inferenceSteps: 50, seed: 3 } ), { duration_sec: 60, num_inference_steps: 8, seed: 3 } );
} );

test( 'an instrumental sends its lyrics and only declared options, whatever the family of the model', ( t ) => {
	for( const family of [ 'ace_step', 'ace_music', 'other' ] ) {
		const [ model ]: AudioCppModel[] = AudioCppClient.models( [ { id: 'm', family, mode: 'offline', params: [ { name: 'lyrics' } ] } ] );
		t.deepEqual( AudioCppClient.options( model, instrumental ), { lyrics: '[Instrumental]' } );
		t.deepEqual( AudioCppClient.options( model, request ), { lyrics: '[verse]\nrain' } );
	}
} );

test( 'offered lists the models that can sing, sorted by id', ( t ) => {
	const singing: Array<Record<string, unknown>> = [ { name: 'lyrics', required: true }, { name: 'duration_sec' } ];
	const rows: unknown[] = [
		{ id: 'z', family: 'ace_step', mode: 'offline', params: singing },
		{ id: 'a', family: 'ace_music', mode: 'offline', params: singing },
		{ id: 'live', family: 'x', mode: 'streaming', params: singing },
		{ id: 'speech', family: 'x', mode: 'offline', params: [ { name: 'lyrics' } ] },
		{ id: 'mute', family: 'x', mode: 'offline', params: [ { name: 'duration_sec' } ] },
		{ id: 'cover', family: 'x', mode: 'offline', params: [ ...singing, { name: 'reference_audio', required: true } ] },
		{ id: 'bare', mode: 'offline' },
		null, { family: 'x' }
	];
	t.deepEqual( AudioCppClient.offered( rows ), [ { id: 'a' }, { id: 'z' } ] );
} );

test( 'generate reads the model, asks for MP3 and returns the audio', async ( t ) => {
	const { url, calls } = await serve( t, withModel( { body: mp3 } ) );
	const audio: Buffer = await AudioClientFactory.create( config( `${ url }/`, 'secret' ), globalThis.fetch ).generate( request );
	t.deepEqual( audio, mp3 );
	t.deepEqual( calls, [
		{ method: 'GET', url: '/v1/models?include_params=true', authorization: 'Bearer secret', body: undefined },
		{ method: 'POST', url: '/v1/audio/speech', authorization: 'Bearer secret', body: { model: 'm', input: request.prompt, response_format: 'mp3', options: { lyrics: '[verse]\nrain', language: 'it', duration_sec: 180, seed: 12345 } } }
	] );
} );

test( 'generate sends no credentials without a key', async ( t ) => {
	const { url, calls } = await serve( t, withModel( { body: mp3 } ) );
	await new AudioCppClient( config( url ), globalThis.fetch ).generate( request );
	t.deepEqual( calls.map( ( call: Call ): Undefinedable<string> => call.authorization ), [ undefined, undefined ] );
} );

test( 'generate reports a WAV reply', async ( t ) => {
	const { url } = await serve( t, withModel( { body: wav } ) );
	const error: Undefinedable<Failure> = await t.throwsAsync<Failure>( new AudioCppClient( config( url ), globalThis.fetch ).generate( request ) );
	t.is( Failure.describe( error ), wavMessage );
	t.false( error instanceof Rejection );
} );

for( const status of [ 400, 422, 401, 404, 429, 500, 503 ] ) {
	test( `generate carries the status ${ status } and the message of the server`, async ( t ) => {
		const { url } = await serve( t, withModel( { status, body: { error: { message: 'no\nsuch secret-key option', type: 'invalid_request_error' } } } ) );
		const error: Undefinedable<Failure> = await t.throwsAsync<Failure>( new AudioCppClient( config( url, 'secret-key' ), globalThis.fetch ).generate( request ) );
		t.is( Failure.describe( error ), `audio.cpp answered ${ status }: no such *** option` );
		t.is( error instanceof Rejection, 400 === status || 422 === status );
	} );
}

test( 'generate takes a failed model list as a failure about the server', async ( t ) => {
	const { url } = await serve( t, (): Reply => ( { status: 400, body: { error: { message: 'bad flag' } } } ) );
	const error: Undefinedable<Failure> = await t.throwsAsync<Failure>( new AudioCppClient( config( url ), globalThis.fetch ).generate( request ) );
	t.is( Failure.describe( error ), 'audio.cpp answered 400: bad flag' );
	t.false( error instanceof Rejection );
} );

test( 'generate reports a missing model', async ( t ) => {
	const { url, calls } = await serve( t, (): Reply => ( { body: { data: [] } } ) );
	const error: Undefinedable<Failure> = await t.throwsAsync<Failure>( new AudioCppClient( config( url ), globalThis.fetch ).generate( request ) );
	t.is( Failure.describe( error ), 'audio.cpp has no model m' );
	t.false( error instanceof Rejection );
	t.is( calls.length, 1 );
} );

test( 'generate waits for a slow reply within its limit', async ( t ) => {
	const { url } = await serve( t, withModel( { body: mp3, delay: 100 } ) );
	t.deepEqual( await new AudioCppClient( config( url ), globalThis.fetch, 5000 ).generate( request ), mp3 );
} );

test( 'generate gives up at its limit', async ( t ) => {
	const { url } = await serve( t, withModel( { body: mp3, delay: 5000 } ) );
	const error: Undefinedable<Failure> = await t.throwsAsync<Failure>( new AudioCppClient( config( url ), globalThis.fetch, 50 ).generate( request ) );
	t.is( Failure.describe( error ), 'audio.cpp did not answer in time' );
} );

test( 'the long request returns status, type and body of the reply', async ( t ) => {
	const { url, calls } = await serve( t, (): Reply => ( { status: 418, body: { tea: true } } ) );
	const response: Response = await LongRequest.post( `${ url }/x`, { 'Content-Type': 'application/json' }, '{"a":"è"}', AbortSignal.timeout( 5000 ) );
	t.is( response.status, 418 );
	t.is( response.headers.get( 'content-type' ), 'application/json' );
	t.deepEqual( await response.json(), { tea: true } );
	t.deepEqual( calls[ 0 ].body, { a: 'è' } );
} );

test( 'the long request rejects when nothing listens', async ( t ) => {
	const error: Undefinedable<Error> = await t.throwsAsync( LongRequest.post( 'http://127.0.0.1:1/x', {}, '', AbortSignal.timeout( 5000 ) ) );
	t.is( Failure.describe( error ), 'Error (ECONNREFUSED)' );
} );
