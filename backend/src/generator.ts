import * as fs from 'node:fs/promises';
import type { ConfigStore } from './config.js';
import type { PlayCursor, StateStore } from './state.js';
import { Library } from './library.js';
import { Scheduler } from './scheduler.js';
import type { ThemeSlot } from './scheduler.js';
import { Keys } from './keys.js';
import type { AudioEndpointConfig, Band, Config } from './keys.js';
import type { Llm } from './llm.js';
import type { LlmSong } from './llm.js';
import { AudioClientFactory } from './audio-factory.js';
import type { AudioClient, AudioRequest } from './audio.js';
import { AudioEncoding } from './encode.js';
import MP3Tag from 'mp3tag.js';
import type { MP3Buffer, MP3Tag as MP3TagClass } from 'mp3tag.js';
import CodecParser from 'codec-parser';
import type { CodecFrame } from 'codec-parser';
import { Failure, Rejection } from './failure.js';
import { Log } from './log.js';
import { Reports } from './reports.js';
import type { Undefinedable } from './types.js';
import { AsyncQueue } from './queue.js';

interface SongTags { title: string; artist: string; lyrics: Undefinedable<string>; seed: number; }

/** A theme the daemon turned off, and why. */
export interface ThemeError { band: string; themeKey: string; reason: string; }

export interface GeneratorDeps {
	configStore: ConfigStore;
	stateStore: StateStore;
	library: Library;
	fetchImpl: typeof fetch;
	hasListeners: () => boolean;
	onSongReady: () => void;
	sleep?: ( ms: number ) => Promise<void>;
	llm: () => Undefinedable<Llm>;
	audioFactory?: ( config: AudioEndpointConfig, fetchImpl: typeof fetch ) => AudioClient;
	llmQueue?: AsyncQueue;
	audioQueue?: AsyncQueue;
}

export class Generator {
	private static readonly _retryDelay: number = 30000;

	private _configStore: ConfigStore;
	private _stateStore: StateStore;
	private _library: Library;
	private _fetchImpl: typeof fetch;
	private _hasListeners: () => boolean;
	private _onSongReady: () => void;
	private _sleep: ( ms: number ) => Promise<void>;
	private _llm: () => Undefinedable<Llm>;
	private _audioFactory: ( config: AudioEndpointConfig, fetchImpl: typeof fetch ) => AudioClient;
	private _llmQueue: AsyncQueue;
	private _audioQueue: AsyncQueue;
	private _generating: boolean;
	private _wake: PromiseWithResolvers<void>;
	private _plannedKeys: Set<string>;
	private _audioError: Undefinedable<string>;
	private _themeErrors: ThemeError[];
	// The rejected themes left on, each with the cursor of its rejection
	private _passedOver: Map<string, Undefinedable<PlayCursor>>;

	public constructor( deps: GeneratorDeps ) {
		this._configStore = deps.configStore;
		this._stateStore = deps.stateStore;
		this._library = deps.library;
		this._fetchImpl = deps.fetchImpl;
		this._hasListeners = deps.hasListeners;
		this._onSongReady = deps.onSongReady;
		this._sleep = deps.sleep ?? ( async ( ms: number ) => new Promise( ( resolve: ( value: void ) => void ) => setTimeout( resolve, ms ) ) );
		this._llm = deps.llm;
		this._audioFactory = deps.audioFactory ?? AudioClientFactory.create;
		this._llmQueue = deps.llmQueue ?? new AsyncQueue();
		this._audioQueue = deps.audioQueue ?? new AsyncQueue();
		this._generating = false;
		this._wake = Promise.withResolvers<void>();
		this._plannedKeys = new Set();
		this._themeErrors = [];
		this._passedOver = new Map();
	}

	public get generating(): boolean {
		return this._generating;
	}

	/** Why the last audio request failed. */
	public get audioError(): Undefinedable<string> {
		return this._audioError;
	}

	/** The themes turned off after a refusal, while the configuration has them. */
	public get themeErrors(): ThemeError[] {
		return this._themeErrors.filter( ( entry: ThemeError ): boolean => -1 !== Scheduler.configPosition( this._configStore.config, entry.band, entry.themeKey ) );
	}

	public clearThemeErrors(): void {
		this._themeErrors = [];
	}

	/** Forgets the last audio failure. */
	public clearAudioError(): void {
		this._audioError = undefined;
	}

	public get llmQueue(): AsyncQueue {
		return this._llmQueue;
	}

	public get audioQueue(): AsyncQueue {
		return this._audioQueue;
	}

	public async readyCount(): Promise<number> {
		let returnValue: number = 0;
		for( const slot of Scheduler.activeSlots( this._configStore.config ) ) {
			const plays: number = this._stateStore.slotPlays( slot.bandKey, slot.themeKey );
			const ready: number = await this._library.countReady( slot.bandKey, slot.themeKey, plays );
			returnValue += ready;
		}
		return returnValue;
	}

	/** Something changed that may give a song to generate, or the last listener left. */
	public kick(): void {
		if( this._generating ) {
			this._wake.resolve();
		} else if( this._hasListeners() ) {
			this._generating = true;
			void this._loop();
		}
	}

	private async _loop(): Promise<void> {
		while( this._hasListeners() ) {
			// Renewed before the check: a kick during it ends the wait
			this._wake = Promise.withResolvers<void>();
			Log.line( 'generator', `listeners=yes ready=${ await this.readyCount() } inflight=${ this._plannedKeys.size }/${ this._configStore.config.generation.lookahead }` );
			try {
				if( !await this._scheduleOne() ) {
					await this._wake.promise;
				}
			} catch( error: unknown ) {
				// Safe description only: never the error message, style,
				// prompt, generated name, or endpoint data.
				Log.line( 'generator', `generation cycle failed: ${ Failure.describe( error ) }` );
				await this._sleep( Generator._retryDelay );
			}
		}
		Log.line( 'generator', 'loop idle' );
		this._generating = false;
	}

	/** Queues the first song missing among the ones ahead, in playback order; tells whether it did. */
	private async _scheduleOne(): Promise<boolean> {
		let returnValue: boolean = false;
		// One snapshot: the state can change during the reads that follow
		const config: Config = this._configStore.config;
		const ordered: ThemeSlot[] = Scheduler.fromCursor( config, Scheduler.activeSlots( config ), this._stateStore.getCursor() );
		const planned: Set<string> = new Set( this._plannedKeys );
		let open: ThemeSlot[] = ordered.filter( ( slot: ThemeSlot ): boolean => !this._isPassedOver( slot ) );
		if( 0 === open.length ) {
			// A change of the themes left only passed over ones: they all come back
			this._passedOver.clear();
			open = ordered;
		}
		const plays: number[] = open.map( ( slot: ThemeSlot ): number => this._stateStore.slotPlays( slot.bandKey, slot.themeKey ) );

		const lookahead: number = 0 === open.length ? 0 : config.generation.lookahead;
		let targetSlot: Undefinedable<ThemeSlot>;
		let index: number = 0;
		for( let position: number = 0; position < lookahead && !targetSlot; position++ ) {
			const turn: number = position % open.length;
			const slot: ThemeSlot = open[ turn ];
			index = plays[ turn ] + 1 + Math.floor( position / open.length );
			if( !planned.has( Library.fileStem( slot.bandKey, slot.themeKey, index ) ) && !await this._library.has( slot.bandKey, slot.themeKey, index, 'mp3' ) ) {
				targetSlot = slot;
			}
		}

		if( targetSlot ) {
			// A saved .txt serves every audio attempt of its song, so the LLM is asked once
			if( !await this._library.has( targetSlot.bandKey, targetSlot.themeKey, index, 'txt' ) ) {
				await this._writeText( targetSlot, index );
			}
			// Audio generation runs without blocking the loop
			this._enqueueAudio( targetSlot, index );
			returnValue = true;
		}

		return returnValue;
	}

	/** Asks the text service for the title (and the lyrics of a lyrical song) and saves them. */
	private async _writeText( slot: ThemeSlot, index: number ): Promise<void> {
		const band: Undefinedable<Band> = this._configStore.entryForBandKey( slot.bandKey );
		if( !band ) {
			throw new Failure( 'unknown band for theme' );
		}
		// Safe static log: never the style, prompt, or language values
		Log.line( 'generator', 'generating' );

		await this._bandName( band );

		const llmKey: string = `llm_song_${ slot.bandKey }_${ slot.themeKey }_${ index }`;
		const llmDuration: number = slot.audioDuration ?? this._configStore.config.generation.audioDuration;
		const song: LlmSong = await this._llmQueue.run<LlmSong>( llmKey, async () => this._client().song( band.style, band.language ?? Keys.defaultLanguage, slot.prompt, llmDuration ) );

		const txtPath: string = this._library.pathFor( slot.bandKey, slot.themeKey, index, 'txt' );
		const txtContent: string = [ song.title, song.lyrics ?? '' ].map( ( part: string ): string => part.replace( /\r\n?/g, '\n' ).trim() ).join( '\n\n' ).trim();
		await fs.writeFile( txtPath + '.part', txtContent );
		await fs.rename( txtPath + '.part', txtPath );
	}

	// The client of the text service in use
	private _client(): Llm {
		const returnValue: Undefinedable<Llm> = this._llm();
		if( !returnValue ) {
			throw new Failure( 'no enabled text service with a model' );
		}
		return returnValue;
	}

	/** The saved name of the band, asking the text service for a missing one. */
	private async _bandName( band: Band ): Promise<string> {
		if( !this._configStore.nameOf( band.id ) ) {
			await this._llmQueue.run<void>( `bandName_${ band.id }`, async (): Promise<void> => {
				const name: string = await this._client().bandName( band.style, band.language ?? Keys.defaultLanguage );
				// A manual name saved while the request was pending wins
				await this._configStore.setNameIfEmpty( band.id, name );
			} );
		}
		return this._configStore.nameOf( band.id ) ?? '';
	}

	/** Queues the audio of a song whose .txt is saved. */
	private _enqueueAudio( slot: ThemeSlot, index: number ): void {
		const key: string = Library.fileStem( slot.bandKey, slot.themeKey, index );
		this._plannedKeys.add( key );
		void this._audioQueue.run( key, async (): Promise<void> => {
			try {
				// The queued song of a theme turned off or passed over waits, with its text saved
				if( !this._isPassedOver( slot ) && Scheduler.activeSlots( this._configStore.config ).some( ( active: ThemeSlot ): boolean => active.bandKey === slot.bandKey && active.themeKey === slot.themeKey ) ) {
					if( await this._generateAudioForIndex( slot, index ) ) {
						this._onSongReady();
					}
				}
			} catch( error: unknown ) {
				Log.line( 'generator', `audio generation failed: ${ Failure.describe( error ) }` );
				// Pausing inside the job holds the whole audio queue, while the
				// loop keeps preparing the text of the next songs
				await this._sleep( Generator._retryDelay );
			} finally {
				this._plannedKeys.delete( key );
				this.kick();
			}
		} );
	}

	/** Makes and saves the audio of a song; tells whether it was saved. */
	private async _generateAudioForIndex( slot: ThemeSlot, index: number ): Promise<boolean> {
		let returnValue: boolean = false;
		const config: Config = this._configStore.config;
		let failureMessage: Undefinedable<string>;

		const band: Undefinedable<Band> = this._configStore.entryForBandKey( slot.bandKey );
		if( band ) {
			const bandName: string = await this._bandName( band );

			// The first line is the title; the lyrics follow the first blank line
			const txtPath: string = this._library.pathFor( slot.bandKey, slot.themeKey, index, 'txt' );
			const lines: string[] = ( await fs.readFile( txtPath, 'utf8' ) ).trim().split( '\n' );
			const requestTitle: string = lines[ 0 ];
			const blankLine: number = lines.indexOf( '' );
			const audioLyrics: Undefinedable<string> = slot.prompt && 0 < blankLine ? lines.slice( blankLine + 1 ).join( '\n' ).trim() : undefined;
			if( !requestTitle || ( slot.prompt && !audioLyrics ) ) {
				failureMessage = 'Invalid saved lyrics text';
			}

			if( !failureMessage ) {
				// Build audio request
				const duration: number = slot.audioDuration ?? config.generation.audioDuration;
				const seed: number = Math.floor( Math.random() * 0x100000000 );
				const audioClient: AudioClient = this._audioFactory( config.audio, this._fetchImpl );
				const audioRequest: AudioRequest = {
					prompt: band.style + '. Title: "' + requestTitle + '"',
					lyrics: audioLyrics ?? '[Instrumental]',
					vocalLanguage: audioLyrics ? ( band.language ?? Keys.defaultLanguage ) : undefined,
					audioDuration: duration,
					inferenceSteps: config.generation.inferenceSteps,
					seed: seed,
					quality: config.generation.quality
				};
				let audioData: Undefinedable<Buffer>;
				try {
					audioData = Generator._mpegAudio( await audioClient.generate( audioRequest ) );
				} catch( error: unknown ) {
					this._audioError = Failure.describe( error );
					if( !( error instanceof Rejection ) ) {
						throw error;
					}
					// The server refuses this song for good: its .txt goes
					await fs.rm( txtPath );
					// Read now: the settings can change while the request is open
					if( this._configStore.config.generation.disableRejectedThemes ) {
						await this._turnThemeOff( slot, requestTitle, error.category );
						// The reason is with the theme
						this._audioError = undefined;
					} else {
						this._passOver( slot, requestTitle, error );
					}
				}

				if( audioData ) {
					this._audioError = undefined;
					await this._store( slot, index, audioData, { title: requestTitle, artist: bandName, lyrics: audioLyrics, seed } );
					returnValue = true;
				}
			}
		} else {
			failureMessage = 'unknown band for theme';
		}

		if( failureMessage ) {
			throw new Failure( failureMessage );
		}

		return returnValue;
	}

	/** Tags the audio of a song and saves it in the library. */
	private async _store( slot: ThemeSlot, index: number, audio: Buffer, song: SongTags ): Promise<void> {
		const year: string = String( new Date().getFullYear() );
		const comment: string = 'seed: ' + String( song.seed );
		// mp3tag.js ships CJS whose runtime default is the class, but its
		// ESM-style types type the default as the module namespace; cast
		// the value to the class constructor to reconcile the two.
		const mp3: MP3TagClass = new ( MP3Tag as unknown as typeof MP3TagClass )( audio );
		mp3.tags.title = song.title;
		mp3.tags.artist = song.artist;
		mp3.tags.year = year;
		mp3.tags.comment = comment;
		mp3.tags.v2 = {};
		mp3.tags.v2.TIT2 = song.title;
		mp3.tags.v2.TPE1 = song.artist;
		mp3.tags.v2.TYER = year;
		mp3.tags.v2.COMM = [ { language: 'eng', descriptor: '', text: comment } ];
		if( song.lyrics ) {
			mp3.tags.v2.USLT = [ { language: 'eng', descriptor: '', text: song.lyrics } ];
		}
		const saved: MP3Buffer = mp3.save( {
			id3v1: { include: false },
			id3v2: { include: true, version: 3, padding: 0 }
		} );
		if( mp3.error ) {
			throw new Failure( 'mp3tag.js save failed' );
		}

		let tagged: Buffer;
		if( Buffer.isBuffer( saved ) ) {
			tagged = saved;
		} else {
			tagged = Buffer.from( new Uint8Array( saved ) );
		}
		const mp3Path: string = this._library.pathFor( slot.bandKey, slot.themeKey, index, 'mp3' );
		const mp3TmpPath: string = mp3Path + '.part';

		await fs.writeFile( mp3TmpPath, tagged );
		await fs.rename( mp3TmpPath, mp3Path );
	}

	// A theme edited or removed meanwhile has nothing to turn off
	private async _turnThemeOff( slot: ThemeSlot, title: string, reason: string ): Promise<void> {
		let disabled: boolean;
		try {
			disabled = await this._configStore.disableTheme( slot.bandKey, slot.themeKey );
		} catch( error: unknown ) {
			// The pause after a failure keeps the next request of this theme apart
			throw new Failure( `saving the theme turned off failed: ${ Failure.describe( error ) }` );
		}
		if( disabled ) {
			this._themeErrors = Reports.with( this._themeErrors, { band: slot.bandKey, themeKey: slot.themeKey, reason }, ( entry: ThemeError ): string => Generator._themeId( entry.band, entry.themeKey ) );
			Log.line( 'generator', `theme off after "${ Log.clean( title ) }": ${ reason }` );
		}
	}

	// The theme waits for the next song to start; a round with every theme rejected ends in a pause
	private _passOver( slot: ThemeSlot, title: string, rejection: Rejection ): void {
		this._passedOver.set( Generator._themeId( slot.bandKey, slot.themeKey ), this._stateStore.getCursor() );
		Log.line( 'generator', `song "${ Log.clean( title ) }" rejected, on to the next theme: ${ rejection.category }` );
		if( Scheduler.activeSlots( this._configStore.config ).every( ( active: ThemeSlot ): boolean => this._isPassedOver( active ) ) ) {
			this._passedOver.clear();
			throw rejection;
		}
	}

	// The cursor is a new object at every song start
	private _isPassedOver( slot: ThemeSlot ): boolean {
		const id: string = Generator._themeId( slot.bandKey, slot.themeKey );
		return this._passedOver.has( id ) && this._passedOver.get( id ) === this._stateStore.getCursor();
	}

	private static _themeId( bandKey: string, themeKey: string ): string {
		return `${ bandKey } ${ themeKey }`;
	}

	/**
	 * The MPEG frames of an audio reply. codec-parser skips a leading ID3v2 tag
	 * during sync, so the frames are the pure MPEG audio for mp3tag.js.
	 */
	private static _mpegAudio( audio: Buffer ): Buffer {
		const parser: CodecParser<CodecFrame> = new CodecParser<CodecFrame>( 'audio/mpeg', { enableFrameCRC32: false } );
		const frames: CodecFrame[] = 'mp3' === AudioEncoding.sniff( audio ) ? parser.parseAll( audio ) : [];
		if( 0 === frames.length ) {
			throw new Failure( 'Backend did not return MP3' );
		}
		return Buffer.concat( frames.map( ( frame: CodecFrame ): Buffer => Buffer.from( frame.data ) ) );
	}
}
