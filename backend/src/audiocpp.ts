import type { AudioEndpointConfig } from './keys.js';
import type { Undefinedable } from './types.js';
import { AudioHttp } from './audio.js';
import type { AudioClient, AudioRequest } from './audio.js';
import { AudioEncoding } from './encode.js';
import { Failure } from './failure.js';
import { Log } from './log.js';
import { LongRequest } from './long-request.js';

export interface AudioCppOption { name: string; min?: number; max?: number; required?: boolean; }
export interface AudioCppModel { id: string; mode: string; params: AudioCppOption[]; }
export type AudioCppOptions = Record<string, string | number | boolean>;

export class AudioCppClient implements AudioClient {
	/** The path of the models with the options each one declares. */
	public static readonly modelsPath: string = 'v1/models?include_params=true';

	private _config: AudioEndpointConfig;
	private _fetch: typeof fetch;
	private _limit: number;

	public constructor( config: AudioEndpointConfig, fetchImpl: typeof fetch, limitMs: number = 30 * 60 * 1000 ) {
		this._config = config;
		this._fetch = fetchImpl;
		this._limit = limitMs;
	}

	/** The options of a song: those the model declares, within its limits. */
	public static options( model: AudioCppModel, request: AudioRequest ): AudioCppOptions {
		const values: Map<string, Undefinedable<string | number>> = new Map<string, Undefinedable<string | number>>( [
			[ 'lyrics', request.lyrics ],
			[ 'language', request.vocalLanguage ],
			[ 'duration_sec', request.audioDuration ],
			[ 'num_inference_steps', request.inferenceSteps ],
			[ 'seed', request.seed ]
		] );
		const returnValue: AudioCppOptions = {};
		for( const option of model.params ) {
			const value: Undefinedable<string | number> = values.get( option.name );
			if( undefined !== value ) {
				returnValue[ option.name ] = 'number' === typeof value ? Math.min( Math.max( value, option.min ?? value ), option.max ?? value ) : value;
			}
		}
		return returnValue;
	}

	/** The entries of a model list that have an id. */
	public static models( rows: unknown[] ): AudioCppModel[] {
		return ( rows as Array<Undefinedable<Partial<AudioCppModel>>> )
			.filter( ( row: Undefinedable<Partial<AudioCppModel>> ): boolean => 'string' === typeof row?.id )
			.map( ( row: Undefinedable<Partial<AudioCppModel>> ): AudioCppModel => ( {
				id: row!.id as string,
				mode: row!.mode ?? '',
				params: Array.isArray( row!.params ) ? row!.params : []
			} ) );
	}

	/** The models that can sing the songs, sorted by id. */
	public static offered( rows: unknown[] ): Array<{ id: string }> {
		return AudioCppClient.models( rows )
			.filter( ( model: AudioCppModel ): boolean => {
				const names: string[] = model.params.map( ( option: AudioCppOption ): string => option.name );
				return 'offline' === model.mode && names.includes( 'lyrics' ) && names.includes( 'duration_sec' )
					&& model.params.every( ( option: AudioCppOption ): boolean => true !== option.required || 'lyrics' === option.name );
			} )
			.map( ( model: AudioCppModel ): { id: string } => ( { id: model.id } ) )
			.sort( ( first: { id: string }, second: { id: string } ): number => first.id < second.id ? -1 : 1 );
	}

	public async generate( request: AudioRequest ): Promise<Buffer> {
		const model: AudioCppModel = await this._model();
		AudioHttp.logRequest( this._config, request, ` model=${ Log.clean( model.id ) }` );

		const signal: AbortSignal = AbortSignal.timeout( this._limit );
		let response: Response;
		try {
			response = await LongRequest.post( AudioHttp.url( this._config, '/v1/audio/speech' ), AudioHttp.headers( this._config ), JSON.stringify( {
				model: model.id,
				input: request.prompt,
				response_format: 'mp3',
				options: AudioCppClient.options( model, request )
			} ), signal );
		} catch( error: unknown ) {
			throw signal.aborted ? new Failure( 'audio.cpp did not answer in time' ) : error;
		}
		if( !response.ok ) {
			throw await AudioHttp.failure( this._config, response, true );
		}

		const returnValue: Buffer = Buffer.from( await response.arrayBuffer() );
		if( 'wav' === AudioEncoding.sniff( returnValue ) ) {
			throw new Failure( 'audio.cpp answered with WAV: build its server with the mp3_encode module' );
		}
		AudioHttp.logResult( this._config, returnValue );
		return returnValue;
	}

	// The entry of the configured model, as the server declares it now
	private async _model(): Promise<AudioCppModel> {
		const response: Response = await this._fetch( AudioHttp.url( this._config, `/${ AudioCppClient.modelsPath }` ), { headers: AudioHttp.headers( this._config ) } );
		if( !response.ok ) {
			throw await AudioHttp.failure( this._config, response );
		}
		const rows: unknown = ( await response.json() as { data?: unknown } ).data;
		const returnValue: Undefinedable<AudioCppModel> = AudioCppClient.models( Array.isArray( rows ) ? rows : [] ).find( ( model: AudioCppModel ): boolean => this._config.model === model.id );
		if( !returnValue ) {
			throw new Failure( `audio.cpp has no model ${ Log.clean( this._config.model ) }` );
		}
		return returnValue;
	}
}
