import type { AudioEndpointConfig } from './keys.js';
import type { Undefinedable } from './types.js';
import { AudioHttp } from './audio.js';
import type { AudioClient, AudioRequest } from './audio.js';
import { Failure } from './failure.js';
import { MultipartParser } from './multipart.js';
import type { MultipartPart } from './multipart.js';

interface TaskEntry {
	task_id?: string;
	status?: number;
	result?: string;
}

/** A server that takes a song as a task, to be polled until its audio is ready. */
abstract class TaskClient implements AudioClient {
	protected _config: AudioEndpointConfig;
	private _fetch: typeof fetch;
	private _sleep: ( ms: number ) => Promise<void>;

	public constructor( config: AudioEndpointConfig, fetchImpl: typeof fetch, sleep?: ( ms: number ) => Promise<void> ) {
		this._config = config;
		this._fetch = fetchImpl;
		this._sleep = sleep ?? ( async ( ms: number ) => new Promise( ( resolve: ( value: void ) => void ) => setTimeout( resolve, ms ) ) );
	}

	public abstract generate( request: AudioRequest ): Promise<Buffer>;

	/** The request that hands the song to the server. */
	protected async _submit( path: string, payload: object ): Promise<Response> {
		return this._send( path, payload, true );
	}

	/** A GET, or a POST of the given payload. */
	protected async _send( path: string, payload?: object, carriesSong: boolean = false ): Promise<Response> {
		const response: Response = await this._fetch( AudioHttp.url( this._config, path ), {
			method: payload ? 'POST' : 'GET',
			headers: AudioHttp.headers( this._config ),
			...( payload && { body: JSON.stringify( payload ) } )
		} );
		if( !response.ok ) {
			throw await AudioHttp.failure( this._config, response, carriesSong );
		}
		return response;
	}

	/** Asks every 2 seconds, for up to 10 minutes, until there is an answer. */
	protected async _poll<T>( ask: () => Promise<Undefinedable<T>> ): Promise<T> {
		const deadline: number = Date.now() + 10 * 60 * 1000;
		let returnValue: Undefinedable<T>;
		while( undefined === returnValue && Date.now() < deadline ) {
			await this._sleep( 2000 );
			returnValue = await ask();
		}
		if( undefined === returnValue ) {
			throw new Failure( `${ this._config.api } polling timeout` );
		}
		return returnValue;
	}
}

export class AceStepClient extends TaskClient {
	public async generate( request: AudioRequest ): Promise<Buffer> {
		AudioHttp.logRequest( this._config, request );
		const release: Response = await this._submit( '/release_task', {
			prompt: request.prompt,
			lyrics: request.lyrics,
			vocal_language: request.vocalLanguage,
			audio_duration: request.audioDuration,
			inference_steps: request.inferenceSteps,
			audio_format: 'mp3',
			batch_size: 1,
			thinking: false,
			sample_mode: false,
			use_format: false,
			seed: request.seed,
			use_random_seed: false
		} );
		const taskId: Undefinedable<string> = ( await release.json() as { data?: { task_id?: string } } ).data?.task_id;
		if( !taskId ) {
			throw new Failure( 'No task_id in release_task response' );
		}

		const file: string = await this._poll<string>( async (): Promise<Undefinedable<string>> => {
			let returnValue: Undefinedable<string>;
			const query: Response = await this._send( '/query_result', { task_id_list: [ taskId ] } );
			const task: Undefinedable<TaskEntry> = ( await query.json() as { data?: TaskEntry[] } ).data?.find( ( entry: TaskEntry ): boolean => taskId === entry.task_id );
			if( 1 === task?.status || 2 === task?.status ) {
				// The result is a JSON text with one entry per song of the task
				const result: Undefinedable<{ file?: string; error?: string }> = ( JSON.parse( task.result || '[]' ) as Array<{ file?: string; error?: string }> )[ 0 ];
				if( 2 === task.status ) {
					throw new Failure( `AceStep task failed: ${ AudioHttp.explanation( this._config, result?.error || 'no explanation' ) }` );
				}
				returnValue = result?.file ?? '';
			}
			return returnValue;
		} );

		const returnValue: Buffer = Buffer.from( await ( await this._send( file ) ).arrayBuffer() );
		AudioHttp.logResult( this._config, returnValue );
		return returnValue;
	}
}

export class AceStepCppClient extends TaskClient {
	public async generate( request: AudioRequest ): Promise<Buffer> {
		AudioHttp.logRequest( this._config, request );
		const synth: Response = await this._submit( '/synth', {
			caption: request.prompt,
			lyrics: request.lyrics,
			vocal_language: request.vocalLanguage,
			duration: request.audioDuration,
			inference_steps: request.inferenceSteps,
			output_format: 'mp3',
			seed: request.seed,
			synth_batch_size: 1,
			quality: request.quality
		} );
		const jobId: Undefinedable<string> = ( await synth.json() as { id?: string } ).id;
		if( !jobId ) {
			throw new Failure( 'No id in synth response' );
		}
		const job: string = `/job?id=${ encodeURIComponent( jobId ) }`;

		await this._poll<true>( async (): Promise<Undefinedable<true>> => {
			const { status, error } = await ( await this._send( job ) ).json() as { status?: string; error?: string };
			if( 'done' !== status && 'running' !== status ) {
				throw new Failure( `acestep.cpp job ${ AudioHttp.explanation( this._config, `${ status }${ error ? `: ${ error }` : '' }` ) }` );
			}
			return 'done' === status ? true : undefined;
		} );

		const result: Response = await this._send( `${ job }&result=1` );
		const contentType: string = result.headers.get( 'content-type' ) ?? '';
		let returnValue: Buffer = Buffer.from( await result.arrayBuffer() );
		if( contentType.includes( 'multipart' ) ) {
			const audio: Undefinedable<MultipartPart> = MultipartParser.parseMixed( returnValue, contentType ).find( ( part: MultipartPart ): boolean => true === part.headers[ 'content-type' ]?.startsWith( 'audio/' ) );
			if( !audio?.data.length ) {
				throw new Failure( 'No audio part in multipart response' );
			}
			returnValue = audio.data;
		}
		AudioHttp.logResult( this._config, returnValue );
		return returnValue;
	}
}
