import type { AudioEndpointConfig } from './keys.js';
import type { Undefinedable } from './types.js';
import { Failure, Rejection } from './failure.js';
import { Log } from './log.js';

export interface AudioRequest {
	prompt: string;
	lyrics: string;
	vocalLanguage?: string;
	audioDuration: Undefinedable<number>;
	inferenceSteps?: number;
	seed: number;
	quality?: number;
}

export interface AudioClient {
	generate( request: AudioRequest ): Promise<Buffer>;
}

/** What the requests of the audio clients share. */
export class AudioHttp {
	public static url( config: AudioEndpointConfig, path: string ): string {
		return config.url.replace( /\/+$/, '' ) + path;
	}

	public static headers( config: AudioEndpointConfig ): Record<string, string> {
		return {
			'Content-Type': 'application/json',
			...( '' !== config.apiKey && { 'Authorization': `Bearer ${ config.apiKey }` } )
		};
	}

	/** A text of the server, ready for one log line, without the API key. */
	public static explanation( config: AudioEndpointConfig, text: string ): string {
		return Log.clean( '' === config.apiKey ? text : text.replaceAll( config.apiKey, '***' ) );
	}

	/**
	 * The failure of a reply with an error status. A 400 or a 422 to the request
	 * that carries the song is a rejection of the song.
	 */
	public static async failure( config: AudioEndpointConfig, response: Response, carriesSong: boolean = false ): Promise<Failure> {
		const body: string = await response.text();
		let message: unknown;
		try {
			const data: { error?: unknown; detail?: unknown } = JSON.parse( body ) as { error?: unknown; detail?: unknown };
			message = ( data.error as Undefinedable<{ message?: unknown }> )?.message ?? data.error ?? data.detail;
		} catch( error: unknown ) {
			// A body that is not JSON is the explanation itself
		}
		const text: string = `${ config.api } answered ${ response.status }: ${ AudioHttp.explanation( config, 'string' === typeof message ? message : body ) }`;
		return carriesSong && ( 400 === response.status || 422 === response.status ) ? new Rejection( text ) : new Failure( text );
	}

	/** The one line of a request: API, what is asked of it, duration and steps. */
	public static logRequest( config: AudioEndpointConfig, request: AudioRequest, detail: string = '' ): void {
		Log.line( config.api, `request${ detail } duration=${ request.audioDuration }s steps=${ request.inferenceSteps ?? 'default' } seed=${ request.seed }` );
	}

	public static logResult( config: AudioEndpointConfig, audio: Buffer ): void {
		Log.line( config.api, `received ${ audio.length } bytes` );
	}
}
