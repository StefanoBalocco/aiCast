import { type AudioEndpointConfig } from './keys.js';
import type { Undefinedable } from './types.js';
import { Log } from './log.js';

export interface AceStepRequest {
	prompt: string;
	lyrics: Undefinedable<string>;
	vocalLanguage?: string;
	audioDuration: Undefinedable<number>;
	inferenceSteps: number;
	seed: number;
	quality?: number;
}

export interface AudioClient {
	generate( request: AceStepRequest ): Promise<Buffer>;
}

export interface MultipartPart {
	headers: Record<string, string>;
	data: Buffer;
}

export class MultipartParser {
	public static parseMixed( body: Buffer, contentType: string ): MultipartPart[] {
		let returnValue: MultipartPart[] = [];

		// Extract boundary from content-type
		const boundaryMatch: RegExpMatchArray | null = contentType.match( /boundary="?([^";]+)"?/ );
		if( null !== boundaryMatch ) {
			const boundary: string = boundaryMatch[ 1 ];
			const boundaryBytes: Buffer = Buffer.from( `--${ boundary }` );
			const closingBytes: Buffer = Buffer.from( `--${ boundary }--` );

			let currentPos: number = 0;

			// Skip preamble
			const firstBoundaryPos: number = body.indexOf( boundaryBytes );
			if( -1 !== firstBoundaryPos ) {

				currentPos = firstBoundaryPos + boundaryBytes.length;

				let done: boolean = false;
				while( !done && currentPos < body.length ) {
					// Skip \r\n after boundary
					if( currentPos + 2 <= body.length && 0x0d === body[ currentPos ] && 0x0a === body[ currentPos + 1 ] ) {
						currentPos += 2;
					}

					// Find next boundary
					const nextBoundaryPos: number = body.indexOf( boundaryBytes, currentPos );
					if( -1 === nextBoundaryPos ) {
						done = true;
					} else {
						// Extract part data
						const partData: Buffer = body.subarray( currentPos, nextBoundaryPos );

						// Check if this is the closing boundary
						const closingCheck: Buffer = body.subarray( nextBoundaryPos, nextBoundaryPos + closingBytes.length );
						if( closingCheck.equals( closingBytes ) ) {
							// Process final part if it exists
							if( partData.length > 0 ) {
								const headerEndPos: number = partData.indexOf( Buffer.from( [ 0x0d, 0x0a, 0x0d, 0x0a ] ) );
								if( -1 !== headerEndPos ) {
									const headers: Record<string, string> = MultipartParser._parseHeaders( partData.subarray( 0, headerEndPos ) );
									let data: Buffer = partData.subarray( headerEndPos + 4 );
									if( data.length >= 2 && 0x0d === data[ data.length - 2 ] && 0x0a === data[ data.length - 1 ] ) {
										data = data.subarray( 0, data.length - 2 );
									}
									returnValue.push( { headers: headers, data: data } );
								}
							}
							done = true;
						} else {
							// Parse headers and data
							const headerEndPos: number = partData.indexOf( Buffer.from( [ 0x0d, 0x0a, 0x0d, 0x0a ] ) );
							if( -1 !== headerEndPos ) {
								const headers: Record<string, string> = MultipartParser._parseHeaders( partData.subarray( 0, headerEndPos ) );
								let data: Buffer = partData.subarray( headerEndPos + 4 );

								// Strip trailing \r\n
								if( data.length >= 2 && 0x0d === data[ data.length - 2 ] && 0x0a === data[ data.length - 1 ] ) {
									data = data.subarray( 0, data.length - 2 );
								}

								returnValue.push( { headers: headers, data: data } );
							}

							currentPos = nextBoundaryPos + boundaryBytes.length;
						}
					}
				}
			}
		} else {
			throw new Error( 'No boundary found in content-type' );
		}

		return returnValue;
	}

	private static _parseHeaders( headerBuffer: Buffer ): Record<string, string> {
		let returnValue: Record<string, string> = {};

		const headerText: string = headerBuffer.toString( 'utf8' );
		const lines: string[] = headerText.split( '\r\n' );

		const cL1: number = lines.length;
		for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
			const line: string = lines[ iL1 ];
			const colonPos: number = line.indexOf( ':' );
			if( -1 !== colonPos ) {
				const key: string = line.substring( 0, colonPos ).trim().toLowerCase();
				const value: string = line.substring( colonPos + 1 ).trim();
				returnValue[ key ] = value;
			}
		}

		return returnValue;
	}
}

export class AudioClientFactory {
	public static create( config: AudioEndpointConfig, fetchImpl: typeof fetch, sleep?: ( ms: number ) => Promise<void> ): AudioClient {
		let returnValue: AudioClient;

		if( 'acestep.cpp' === config.api ) {
			returnValue = new AceStepCppClient( config, fetchImpl, sleep );
		} else {
			returnValue = new AceStepClient( config, fetchImpl, sleep );
		}

		return returnValue;
	}
}

export class AceStepClient implements AudioClient {
	private _config: AudioEndpointConfig;
	private _fetch: typeof fetch;
	private _sleep: ( ms: number ) => Promise<void>;

	public constructor( config: AudioEndpointConfig, fetchImpl: typeof fetch, sleep?: ( ms: number ) => Promise<void> ) {
		this._config = config;
		this._fetch = fetchImpl;
		this._sleep = sleep ?? ( async ( ms: number ) => new Promise( ( resolve: ( value: void ) => void ) => setTimeout( resolve, ms ) ) );
	}

	public async generate( request: AceStepRequest ): Promise<Buffer> {
		let returnValue: Buffer = Buffer.alloc( 0 );

		// Prepare payload
		const payload: {
			prompt: string;
			lyrics: string;
			vocal_language?: string;
			audio_duration?: number;
			inference_steps: number;
			audio_format: string;
			batch_size: number;
			thinking: boolean;
			sample_mode: boolean;
			use_format: boolean;
			seed: number;
			use_random_seed: boolean;
		} = {
			prompt: request.prompt,
			lyrics: undefined === request.lyrics ? '[inst]' : request.lyrics,
			vocal_language: request.vocalLanguage,
			audio_duration: ( undefined === request.audioDuration ) ? undefined : request.audioDuration,
			inference_steps: request.inferenceSteps,
			audio_format: 'mp3',
			batch_size: 1,
			thinking: false,
			sample_mode: false,
			use_format: false,
			seed: request.seed,
			use_random_seed: false
		};

		const headers: Record<string, string> = { 'Content-Type': 'application/json' };
		if( '' !== this._config.apiKey ) {
			headers[ 'Authorization' ] = `Bearer ${ this._config.apiKey }`;
		}

		// Release task
		const releaseUrl: string = this._config.url + '/release_task';
		Log.line( 'acestep', `request POST ${ releaseUrl } duration=${ request.audioDuration }s steps=${ request.inferenceSteps } format=mp3 seed=${ request.seed }` );
		const releaseResponse: Response = await this._fetch( releaseUrl, {
			method: 'POST',
			headers: headers,
			body: JSON.stringify( payload )
		} );

		if( releaseResponse.ok ) {
			const releaseData: unknown = await releaseResponse.json();
			const typedRelease: { data?: unknown; code?: number; error?: string } = releaseData as { data?: unknown; code?: number; error?: string };
			const taskData: unknown = typedRelease.data;
			const taskId: Undefinedable<string> = ( 'string' === typeof taskData ) ? taskData : ( taskData as Record<string, unknown> )?.task_id as Undefinedable<string>;
			Log.line( 'acestep', `response ${ releaseResponse.status }, task_id=${ taskId ?? 'MISSING' }` );
			if( taskId ) {

				// Poll for completion
				const deadline: number = Date.now() + 10 * 60 * 1000; // 10 minutes
				let done: boolean = false;
				let filePath: string = '';
				let pollError: Undefinedable<string>;

				while( !done && Date.now() < deadline && undefined === pollError ) {
					await this._sleep( 2000 );

					const queryUrl: string = this._config.url + '/query_result';
					const queryPayload: { task_id: string } = { task_id: taskId };
					const queryResponse: Response = await this._fetch( queryUrl, {
						method: 'POST',
						headers: headers,
						body: JSON.stringify( queryPayload )
					} );

					if( queryResponse.ok ) {
						const queryData: unknown = await queryResponse.json();
						const typedQuery: { data?: unknown; code?: number; error?: string } = queryData as { data?: unknown; code?: number; error?: string };
						const status: Undefinedable<number> = typedQuery.code;

						Log.line( 'acestep', `poll task ${ taskId } code=${ String( status ) }` );

						if( 1 === status ) {
							done = true;
							let result: unknown = typedQuery.data;
							if( 'string' === typeof result ) {
								result = JSON.parse( result );
							}
							filePath = ( result as Record<string, unknown> )?.file as string ?? '';
							Log.line( 'acestep', `task completed, file=${ filePath }` );
						} else if( 2 === status ) {
							pollError = `AceStep task failed: ${ typedQuery.error ?? 'unknown error' }`;
						}
					} else {
						Log.line( 'acestep', `response ${ queryResponse.status } from query_result` );
						pollError = `AceStep query_result failed: ${ queryResponse.status }`;
					}
				}

				if( undefined !== pollError ) {
					throw new Error( pollError );
				}

				if( !done ) {
					throw new Error( 'AceStep polling timeout' );
				}

				// Download audio from pre-formatted path
				const downloadUrl: string = `${ this._config.url }${ filePath }`;
				const downloadResponse: Response = await this._fetch( downloadUrl, {
					headers: { Authorization: headers[ 'Authorization' ] ?? '' }
				} );

				if( downloadResponse.ok ) {
					const buffer: ArrayBuffer = await downloadResponse.arrayBuffer();
					returnValue = Buffer.from( buffer );

					Log.line( 'acestep', `downloaded ${ returnValue.length } bytes` );
				} else {
					Log.line( 'acestep', `response ${ downloadResponse.status } from download` );
					throw new Error( `AceStep download failed: ${ downloadResponse.status }` );
				}
			} else {
				throw new Error( 'No task_id in release_task response' );
			}
		} else {
			Log.line( 'acestep', `response ${ releaseResponse.status } from release_task` );
			throw new Error( `AceStep release_task failed: ${ releaseResponse.status }` );
		}
		return returnValue;
	}
}

export class AceStepCppClient implements AudioClient {
	private _config: AudioEndpointConfig;
	private _fetch: typeof fetch;
	private _sleep: ( ms: number ) => Promise<void>;

	public constructor( config: AudioEndpointConfig, fetchImpl: typeof fetch, sleep?: ( ms: number ) => Promise<void> ) {
		this._config = config;
		this._fetch = fetchImpl;
		this._sleep = sleep ?? ( async ( ms: number ) => new Promise( ( resolve: ( value: void ) => void ) => setTimeout( resolve, ms ) ) );
	}

	public async generate( request: AceStepRequest ): Promise<Buffer> {
		let returnValue: Buffer = Buffer.alloc( 0 );

		// Prepare payload
		const payload: {
			caption: string;
			lyrics: string;
			vocal_language?: string;
			duration?: number;
			inference_steps: number;
			output_format: string;
			seed: number;
			synth_batch_size: number;
			quality?: number;
		} = {
			caption: request.prompt,
			lyrics: undefined === request.lyrics ? '[Instrumental]' : request.lyrics,
			vocal_language: request.vocalLanguage,
			duration: ( undefined === request.audioDuration ) ? undefined : request.audioDuration,
			inference_steps: request.inferenceSteps,
			output_format: 'mp3',
			seed: request.seed,
			synth_batch_size: 1
		};
		if( undefined !== request.quality ) {
			payload.quality = request.quality;
		}

		const headers: Record<string, string> = { 'Content-Type': 'application/json' };
		if( '' !== this._config.apiKey ) {
			headers[ 'Authorization' ] = `Bearer ${ this._config.apiKey }`;
		}

		// Synthesize
		const synthUrl: string = this._config.url + '/synth';
		Log.line( 'acestep.cpp', `request POST ${ synthUrl } duration=${ request.audioDuration }s steps=${ request.inferenceSteps } format=mp3 seed=${ request.seed } quality=${ undefined === request.quality ? 'default' : String( request.quality ) }` );
		const synthResponse: Response = await this._fetch( synthUrl, {
			method: 'POST',
			headers: headers,
			body: JSON.stringify( payload )
		} );

		if( synthResponse.ok ) {
			const synthData: unknown = await synthResponse.json();
			const jobId: Undefinedable<string> = ( synthData as { id?: string } ).id;
			Log.line( 'acestep.cpp', `response ${ synthResponse.status }, id=${ jobId ?? 'MISSING' }` );
			if( jobId ) {

				// Poll for completion
				const deadline: number = Date.now() + 10 * 60 * 1000; // 10 minutes
				let done: boolean = false;
				let pollError: Undefinedable<string>;

				while( !done && Date.now() < deadline && undefined === pollError ) {
					await this._sleep( 2000 );

					const jobUrl: string = `${ this._config.url }/job?id=${ encodeURIComponent( jobId ) }`;
					const jobResponse: Response = await this._fetch( jobUrl );

					if( jobResponse.ok ) {
						const jobData: { status?: string } = (await jobResponse.json()) as { status?: string };

						if( 'done' === jobData.status ) {
							done = true;
							Log.line( 'acestep.cpp', `poll job ${ jobId } status=${ jobData.status }` );
						} else if( 'running' !== jobData.status ) {
							pollError = `AceStepCpp job ${ jobData.status }`;
						}
					} else {
						Log.line( 'acestep.cpp', `response ${ jobResponse.status } from job query` );
						pollError = `AceStepCpp job query failed: ${ jobResponse.status }`;
					}
				}

				if( undefined !== pollError ) {
					throw new Error( pollError );
				}

				if( !done ) {
					throw new Error( 'AceStepCpp polling timeout' );
				}

				// Download result
				const resultUrl: string = `${ this._config.url }/job?id=${ encodeURIComponent( jobId ) }&result=1`;
				const resultResponse: Response = await this._fetch( resultUrl );

				if( resultResponse.ok ) {
					const contentType: string = resultResponse.headers.get( 'content-type' ) ?? '';
					const resultBody: ArrayBuffer = await resultResponse.arrayBuffer();
					const resultBuffer: Buffer = Buffer.from( resultBody );

					// Parse multipart if needed
					if( contentType.includes( 'multipart' ) ) {
						const parts: MultipartPart[] = MultipartParser.parseMixed( resultBuffer, contentType );
						let foundAudio: boolean = false;
						const cL1: number = parts.length;
						for( let iL1: number = 0; iL1 < cL1 && !foundAudio; iL1++ ) {
							const part: MultipartPart = parts[ iL1 ];
							if( part.headers[ 'content-type' ]?.startsWith( 'audio/' ) ) {
								returnValue = part.data;
								foundAudio = true;
							}
						}
						if( 0 === returnValue.length ) {
							throw new Error( 'No audio part in multipart response' );
						}
					} else {
						returnValue = resultBuffer;
					}

					Log.line( 'acestep.cpp', `downloaded ${ returnValue.length } bytes` );
				} else {
					Log.line( 'acestep.cpp', `response ${ resultResponse.status } from result fetch` );
					throw new Error( `AceStepCpp result fetch failed: ${ resultResponse.status }` );
				}
			} else {
				throw new Error( 'No id in synth response' );
			}
		} else {
			Log.line( 'acestep.cpp', `response ${ synthResponse.status } from synth` );
			throw new Error( `AceStepCpp synth failed: ${ synthResponse.status }` );
		}

		return returnValue;
	}
}
