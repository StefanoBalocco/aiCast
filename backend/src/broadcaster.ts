import CodecParser from 'codec-parser';
import type { CodecFrame } from 'codec-parser';
import type { Undefinedable } from './types.js';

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
	audio: Buffer;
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

interface Sender {
	send: ( chunk: Buffer ) => void;
	wantsIcy: boolean;
	injector: IcyInjector;
}

/** A frame sent to the listeners, and when its sound ends. */
interface SentFrame {
	bytes: Buffer;
	title: string;
	end: number;
}

export class Broadcaster {
	// How far the sending runs ahead of the sound
	private static readonly _aheadMs: number = 2000;

	private _provider: SongProvider;
	private _onListenersChange: ( count: number ) => void;
	private _onSongStart: Undefinedable<( meta: NowPlaying ) => Promise<void> | void>;
	private _sleep: ( ms: number ) => Promise<void>;
	private _now: () => number;
	private _listeners: number;
	private _onAir: boolean;
	private _current: Undefinedable<NowPlaying>;
	private _senders: Sender[];
	private _sent: SentFrame[];
	private _soundEnd: number;
	private _loopRunning: boolean;
	private _wake: PromiseWithResolvers<void>;

	public constructor( deps: BroadcasterDeps ) {
		this._provider = deps.provider;
		this._onListenersChange = deps.onListenersChange;
		this._onSongStart = deps.onSongStart;
		this._sleep = deps.sleep ?? ( async ( ms: number ) => new Promise( ( resolve: ( value: void ) => void ) => setTimeout( resolve, ms ) ) );
		this._now = deps.now ?? ( () => performance.now() );
		this._listeners = 0;
		this._onAir = false;
		this._senders = [];
		this._sent = [];
		this._soundEnd = 0;
		this._loopRunning = false;
		this._wake = Promise.withResolvers<void>();
	}

	public get listeners(): number {
		return this._listeners;
	}

	public get onAir(): boolean {
		return this._onAir;
	}

	public get current(): Undefinedable<NowPlaying> {
		return this._current;
	}

	public addListener( send: ( chunk: Buffer ) => void, wantsIcy: boolean ): () => void {
		const senderEntry: Sender = { send, wantsIcy, injector: new IcyInjector( 16000 ) };
		// The same store of sound as the others, against a late delivery
		this._unheard().forEach( ( frame: SentFrame ): void => Broadcaster._deliver( senderEntry, frame ) );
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
				this._current = undefined;
				this._onAir = false;
				this._loopRunning = false;
			} );
		}

		// Return unsubscribe function
		return () => {
			this._senders = this._senders.filter( ( sender: Sender ): boolean => sender !== senderEntry );
			this._listeners--;
			this._onListenersChange( this._listeners );
			this.kick();
		};
	}

	/** Something changed that may give a song to play. */
	public kick(): void {
		this._wake.resolve();
	}

	private static _deliver( sender: Sender, frame: SentFrame ): void {
		sender.send( sender.wantsIcy ? sender.injector.push( frame.bytes, frame.title ) : frame.bytes );
	}

	// The frames sent whose sound has not ended
	private _unheard(): SentFrame[] {
		const now: number = this._now();
		return this._sent.filter( ( frame: SentFrame ): boolean => now < frame.end );
	}

	private async _playLoop(): Promise<void> {
		while( 0 < this._listeners ) {
			// Renewed before the provider is asked: a kick during the call ends the wait
			this._wake = Promise.withResolvers<void>();
			// Selected at the transition, so a freshly-set next override is the
			// immediate next track; the time sent ahead absorbs the latency
			const song: Undefinedable<NextSong> = await this._provider();

			if( !song ) {
				await this._wake.promise;
			} else {
				const currentMeta: NowPlaying = song.meta;
				this._current = currentMeta;
				this._onAir = true;

				// Notify that a song has started playing and wait for it to complete
				if( this._onSongStart ) {
					await this._onSongStart( currentMeta );
				}

				// Parse frames; codec-parser skips a leading ID3v2 tag during
				// sync, so frame.data slices are pure MPEG audio.
				const parser: CodecParser<CodecFrame> = new CodecParser<CodecFrame>( 'audio/mpeg', { enableFrameCRC32: false } );
				const frames: CodecFrame[] = parser.parseAll( song.audio );

				const title: string = `${ currentMeta.bandName } - ${ currentMeta.title }`;
				// The song follows the previous one, or starts now after a silence
				this._soundEnd = Math.max( this._soundEnd, this._now() );

				// Send each frame to all listeners
				for( const frame of frames ) {
					// codec-parser: data is the complete encoded frame (header
					// included), duration is in milliseconds.
					this._soundEnd += frame.duration;
					const sent: SentFrame = { bytes: Buffer.from( frame.data ), title, end: this._soundEnd };
					this._sent = [ ...this._unheard(), sent ];
					this._senders.forEach( ( sender: Sender ): void => Broadcaster._deliver( sender, sent ) );

					const early: number = this._soundEnd - this._now() - Broadcaster._aheadMs;
					if( 0 < early ) {
						await this._sleep( early );
					}
				}

				this._current = undefined;
				this._onAir = false;
			}
		}

		this._loopRunning = false;
	}
}
