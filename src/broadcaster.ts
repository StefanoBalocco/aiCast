import * as fs from 'node:fs/promises';
import { Mp3, type Mp3Frame } from './mp3.js';
import type { Nullable, Undefinedable } from './types.js';

export class IcyInjector {
	private _metaint: number;
	private _counter: number;

	public constructor( metaint: number ) {
		this._metaint = metaint;
		this._counter = 0;
	}

	public push( chunk: Buffer, streamTitle: string ): Buffer {
		let returnValue: Buffer = Buffer.alloc( 0 );
		const result: Buffer[] = [];

		let offset: number = 0;
		const chunkLength: number = chunk.length;

		while( offset < chunkLength ) {
			// Calculate how many bytes until the next metadata block
			const bytesUntilMeta: number = this._metaint - this._counter;
			const bytesToCopy: number = Math.min( bytesUntilMeta, chunkLength - offset );

			// Add the audio bytes
			if( 0 < bytesToCopy ) {
				result.push( chunk.subarray( offset, offset + bytesToCopy ) );
				this._counter += bytesToCopy;
				offset += bytesToCopy;
			}

			// If we've reached the metadata point, inject metadata
			if( this._counter >= this._metaint ) {
				// Sanitize title: replace single quotes with U+2019 (right single quotation mark)
				const sanitized: string = streamTitle.replace( /'/g, '\u2019' );
				const payload: string = `StreamTitle='${ sanitized }';`;
				const blockLength: number = Math.ceil( payload.length / 16 );
				const metaBlock: Buffer = Buffer.alloc( 1 + blockLength * 16 );
				metaBlock[ 0 ] = blockLength;
				metaBlock.write( payload, 1, 'latin1' );
				result.push( metaBlock );

				this._counter = 0;
			}
		}

		if( 0 < result.length ) {
			returnValue = Buffer.concat( result );
		}

		return returnValue;
	}
}

export interface NowPlaying {
	prompt: string;
	bandName: string;
	title: string;
	index: number;
	bandKey: string;
	themeKey: string;
	position: number;
}

export interface NextSong {
	filePath: string;
	meta: NowPlaying;
}

export type SongProvider = () => Promise<Undefinedable<NextSong>>;

export interface BroadcasterDeps {
	provider: SongProvider;
	onListenersChange: ( count: number ) => void;
	onSongStart?: ( meta: NowPlaying ) => Promise<void> | void;
	sleep?: ( ms: number ) => Promise<void>;
	now?: () => number;
}

export class Broadcaster {
	private _provider: SongProvider;
	private _onListenersChange: ( count: number ) => void;
	private _onSongStart: Undefinedable<( meta: NowPlaying ) => Promise<void> | void>;
	private _sleep: ( ms: number ) => Promise<void>;
	private _now: () => number;
	private _listeners: number;
	private _onAir: boolean;
	private _current: Nullable<NowPlaying>;
	private _senders: Array<{ send: ( chunk: Buffer ) => void; wantsIcy: boolean; injector: IcyInjector }>;
	private _loopRunning: boolean;
	private _pending: Undefinedable<NextSong>;

	public constructor( deps: BroadcasterDeps ) {
		this._provider = deps.provider;
		this._onListenersChange = deps.onListenersChange;
		this._onSongStart = deps.onSongStart;
		this._sleep = deps.sleep ?? ( async ( ms: number ) => new Promise( ( resolve: ( value: void ) => void ) => setTimeout( resolve, ms ) ) );
		this._now = deps.now ?? ( () => Date.now() );
		this._listeners = 0;
		this._onAir = false;
		this._current = null;
		this._senders = [];
		this._loopRunning = false;
		this._pending = undefined;
	}

	public get listeners(): number {
		return this._listeners;
	}

	public get onAir(): boolean {
		return this._onAir;
	}

	public get current(): Nullable<NowPlaying> {
		return this._current;
	}

	public addListener( send: ( chunk: Buffer ) => void, wantsIcy: boolean ): () => void {
		const injector: IcyInjector = new IcyInjector( 16000 );
		const senderEntry: { send: ( chunk: Buffer ) => void; wantsIcy: boolean; injector: IcyInjector } = { send, wantsIcy, injector };
		this._senders.push( senderEntry );
		this._listeners++;
		this._onListenersChange( this._listeners );

		// Start the play loop if not already running
		if( !this._loopRunning ) {
			this._loopRunning = true;
			this._playLoop().catch( ( error: unknown ) => {
				// An exception escaped the play loop: release the guard and the
				// on-air state so a later listener can restart playback.
				console.error( 'Play loop crashed:', error );
				this._current = null;
				this._onAir = false;
				this._loopRunning = false;
			} );
		}

		// Return unsubscribe function
		return () => {
			const index: number = this._senders.indexOf( senderEntry );
			if( -1 !== index ) {
				this._senders.splice( index, 1 );
			}
			this._listeners--;
			this._onListenersChange( this._listeners );
		};
	}

	private async _playLoop(): Promise<void> {
		while( 0 < this._listeners ) {
			// Fetch the next song if we don't have one yet
			if( undefined === this._pending ) {
				this._pending = await this._provider();
			}

			if( undefined !== this._pending ) {
				const currentMeta: NowPlaying = this._pending.meta;
				this._current = currentMeta;
				this._onAir = true;

				// Read the file
				let audio: Undefinedable<Buffer>;
				try {
					audio = await fs.readFile( this._pending.filePath );
				} catch( error: unknown ) {
					this._current = null;
					this._onAir = false;
					this._pending = undefined;
					audio = undefined;
				}

				if( undefined !== audio ) {
					// Notify that a song has started playing and wait for it to complete
					if( undefined !== this._onSongStart ) {
						await this._onSongStart( currentMeta );
					}

					// Start pre-fetching the next song while playing this one
					const nextPromise: Promise<Undefinedable<NextSong>> = this._provider();

					// Parse frames
					const frames: Mp3Frame[] = Mp3.frames( audio );

					let sentMs: number = 0;
					const startedAt: number = this._now();

					// Send each frame to all listeners
					const cL1: number = frames.length;
					for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
						const frame: Mp3Frame = frames[ iL1 ];
						const frameBytes: Buffer = audio.subarray( frame.offset, frame.offset + frame.length );

						// Send to each listener
						const cL2: number = this._senders.length;
						for( let iL2: number = 0; iL2 < cL2; iL2++ ) {
							const sender: { send: ( chunk: Buffer ) => void; wantsIcy: boolean; injector: IcyInjector } = this._senders[ iL2 ];
							if( sender.wantsIcy ) {
								const title: string = `${ currentMeta.bandName } - ${ currentMeta.title }`;
								const withMeta: Buffer = sender.injector.push( frameBytes, title );
								sender.send( withMeta );
							} else {
								sender.send( frameBytes );
							}
						}

						// Pacing: calculate how far ahead we are
						sentMs += frame.durationMs;
						const now: number = this._now();
						const elapsed: number = now - startedAt;
						const ahead: number = sentMs - elapsed;

						if( 2000 < ahead ) {
							await this._sleep( ahead - 2000 );
						}
					}

					this._current = null;
					this._onAir = false;

					// Wait for the pre-fetched next song
					this._pending = await nextPromise;
				} else {
					// Song file couldn't be read, mark as failed and wait
					this._current = null;
					this._onAir = false;
				}
			} else {
				// No song ready — wait briefly and retry
				await this._sleep( 100 );
			}
		}

		this._loopRunning = false;
	}
}


