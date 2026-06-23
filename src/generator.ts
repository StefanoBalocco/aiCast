import * as fs from 'node:fs/promises';
import { type ConfigStore } from './config.js';
import { type StateStore } from './state.js';
import { Library } from './library.js';
import { Scheduler, type ThemeSlot } from './scheduler.js';
import { type Config, type AudioEndpointConfig, type TextEndpointConfig, type Band, Keys } from './keys.js';
import { LlmClient, type LlmSong } from './llm.js';
import { type AudioClient, type AceStepRequest, AudioClientFactory } from './acestep.js';
import { AudioEncoding } from './encode.js';
import { Mp3 } from './mp3.js';
import MP3Tag, { type MP3Buffer } from 'mp3tag.js';
import { Log } from './log.js';
import type { Undefinedable } from './types.js';
import { AsyncQueue } from './queue.js';

export interface GeneratorDeps {
	configStore: ConfigStore;
	stateStore: StateStore;
	library: Library;
	fetchImpl: typeof fetch;
	hasListeners: () => boolean;
	onSongReady: () => void;
	sleep?: ( ms: number ) => Promise<void>;
	llmFactory?: ( config: TextEndpointConfig, fetchImpl: typeof fetch ) => LlmClient;
	audioFactory?: ( config: AudioEndpointConfig, fetchImpl: typeof fetch ) => AudioClient;
	llmQueue?: AsyncQueue;
	audioQueue?: AsyncQueue;
}

export class Generator {
	private _configStore: ConfigStore;
	private _stateStore: StateStore;
	private _library: Library;
	private _fetchImpl: typeof fetch;
	private _hasListeners: () => boolean;
	private _onSongReady: () => void;
	private _sleep: ( ms: number ) => Promise<void>;
	private _llmFactory: ( config: TextEndpointConfig, fetchImpl: typeof fetch ) => LlmClient;
	private _audioFactory: ( config: AudioEndpointConfig, fetchImpl: typeof fetch ) => AudioClient;
	private _llmQueue: AsyncQueue;
	private _audioQueue: AsyncQueue;
	private _generating: boolean;
	private _plannedKeys: Set<string>;

	public constructor( deps: GeneratorDeps ) {
		this._configStore = deps.configStore;
		this._stateStore = deps.stateStore;
		this._library = deps.library;
		this._fetchImpl = deps.fetchImpl;
		this._hasListeners = deps.hasListeners;
		this._onSongReady = deps.onSongReady;
		this._sleep = deps.sleep ?? ( async ( ms: number ) => new Promise( ( resolve: ( value: void ) => void ) => setTimeout( resolve, ms ) ) );
		this._llmFactory = deps.llmFactory ?? ( ( config: TextEndpointConfig, fetchImpl: typeof fetch ) => new LlmClient( config, fetchImpl ) );
		this._audioFactory = deps.audioFactory ?? AudioClientFactory.create;
		this._llmQueue = deps.llmQueue ?? new AsyncQueue();
		this._audioQueue = deps.audioQueue ?? new AsyncQueue();
		this._generating = false;
		this._plannedKeys = new Set();
	}

	public get generating(): boolean {
		return this._generating;
	}

	public get llmQueue(): AsyncQueue {
		return this._llmQueue;
	}

	public get audioQueue(): AsyncQueue {
		return this._audioQueue;
	}

	public async readyCount(): Promise<number> {
		let returnValue: number = 0;
		const config: Config = this._configStore.config;
		const slots: ThemeSlot[] = Scheduler.activeSlots( config );
		const cL1: number = slots.length;
		for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
			const slot: ThemeSlot = slots[ iL1 ];
			const plays: number = this._stateStore.slotPlays( slot.bandKey, slot.themeKey );
			const ready: number = await this._library.countReady( slot.bandKey, slot.themeKey, plays );
			returnValue += ready;
		}
		return returnValue;
	}

	public kick(): void {
		if( this._generating ) {
			// already running
		} else {
			this._generating = true;
			void this._loop();
		}
	}

	private _plannedCountForSlot( bandKey: string, themeKey: string ): number {
		let returnValue: number = 0;
		const prefix: string = bandKey + '_' + themeKey + '_';
		for( const key of this._plannedKeys ) {
			if( key.startsWith( prefix ) ) {
				returnValue = returnValue + 1;
			}
		}
		return returnValue;
	}

	private async _loop(): Promise<void> {
		let run: boolean = true;
		while( run ) {
			const listening: boolean = this._hasListeners();
			if( listening ) {
				const slots: ThemeSlot[] = Scheduler.activeSlots( this._configStore.config );
				if( 0 === slots.length ) {
					await this._sleep( 1000 );
				} else {
					const config: Config = this._configStore.config;
					const ready: number = await this.readyCount();
					const inFlight: number = this._plannedKeys.size;
					Log.line( 'generator', `listeners=yes ready=${ ready } inflight=${ inFlight }/${ config.generation.lookahead }` );
					try {
						const plannedKey: Undefinedable<string> = await this._scheduleOne();
						if( undefined !== plannedKey ) {
							this._onSongReady();
						} else {
							// Buffer complete in playback order — wait and recheck
							await this._sleep( 1000 );
						}
					} catch( error: unknown ) {
						console.error( 'Generation error:', error );
						await this._sleep( 30000 );
					}
				}
			} else {
				run = false;
			}
		}
		Log.line( 'generator', 'loop idle' );
		this._generating = false;
	}

	private async _scheduleOne(): Promise<Undefinedable<string>> {
		let returnValue: Undefinedable<string>;
		let failureMessage: Undefinedable<string>;
		const config: Config = this._configStore.config;
		const slots: ThemeSlot[] = Scheduler.activeSlots( config );

		if( 0 === slots.length ) {
			failureMessage = 'no enabled themes';
		}

		if( !failureMessage ) {
			// Compute starting position from cursor
			const cursor: Undefinedable<import('./state.js').PlayCursor> = this._stateStore.getCursor();
			let start: number = Scheduler.startAfterCursor( slots, cursor );

			// Phase 1: Check for orphan .txt files (txt without mp3) — prioritize audio for these
			const cL2: number = slots.length;
			for( let iL2: number = 0; iL2 < cL2; iL2++ ) {
				const pos: number = ( start + iL2 ) % slots.length;
				const slot: ThemeSlot = slots[ pos ];

				// Delete orphan .txt files for instrumental slots (instrumentals must never have .txt)
				if( undefined === slot.prompt ) {
					const deleted: number[] = await this._library.deleteTxtOrphans( slot.bandKey, slot.themeKey );
					if( 0 < deleted.length ) {
						Log.line( 'generator', `deleted ${ deleted.length } orphan instrumental .txt file(s) at index(es) ${ deleted.join( ', ' ) }` );
					}
				} else {
					const plays: number = this._stateStore.slotPlays( slot.bandKey, slot.themeKey );
					const orphans: number[] = await this._library.findOrphans( slot.bandKey, slot.themeKey );
					let orphanFound: boolean = false;
					const cL3: number = orphans.length;
					for( let iL3: number = 0; iL3 < cL3; iL3++ ) {
						const orphanIndex: number = orphans[ iL3 ];
						// Respect lastPlayedIndex: do not generate for already-played indexes
						if( orphanIndex <= plays || orphanFound ) {
							// skip
						} else {
							const jobKey: string = `${ slot.bandKey }_${ slot.themeKey }_${ orphanIndex }`;
							if( !this._plannedKeys.has( jobKey ) ) {
								Log.line( 'generator', `orphan .txt found at index ${ orphanIndex }, enqueueing audio` );
								this._plannedKeys.add( jobKey );
								this._audioQueue.run( jobKey, async () => {
									try {
										await this._generateAudioForIndex( slot, orphanIndex );
										this._onSongReady();
									} finally {
										this._plannedKeys.delete( jobKey );
									}
								} ).catch( ( _error: unknown ) => {} );
								returnValue = jobKey;
								orphanFound = true;
							}
						}
					}
				}
			}

			// Phase 2: pick the next uncovered playback position (round-robin from the cursor)
			if( undefined === returnValue ) {
				let targetSlot: Undefinedable<ThemeSlot>;
				const slotCount: number = slots.length;
				const lookahead: number = config.generation.lookahead;
				for( let iL2: number = 0; iL2 < lookahead && undefined === targetSlot; iL2++ ) {
					const pos: number = ( start + iL2 ) % slotCount;
					const slot: ThemeSlot = slots[ pos ];
					const plays: number = this._stateStore.slotPlays( slot.bandKey, slot.themeKey );
					const ready: number = await this._library.countReady( slot.bandKey, slot.themeKey, plays );
					const have: number = ready + this._plannedCountForSlot( slot.bandKey, slot.themeKey );
					const round: number = Math.floor( iL2 / slotCount );
					if( have <= round ) {
						targetSlot = slot;
					}
				}

				if( undefined !== targetSlot ) {
					const band: Undefinedable<Band> = this._configStore.entryForBandKey( targetSlot.bandKey );
					if( band ) {
						Log.line( 'generator', `generating "${ band.prompt }" (${ band.language ?? Keys.defaultLanguage }), prompt=${ targetSlot.prompt ?? '[instrumental]' }` );

						// Generate band name through LLM queue if needed
						let bandName: string = this._configStore.bandNameOf( targetSlot.bandKey ) ?? '';
						if( !bandName ) {
							const bkJobKey: string = `bandName_${ targetSlot.bandKey }`;
							bandName = await this._llmQueue.run<string>( bkJobKey, async () => {
								const llm: LlmClient = this._llmFactory( config.text, this._fetchImpl );
								const generatedName: string = await llm.bandName( band.prompt, band.language ?? Keys.defaultLanguage );
								await this._configStore.setBandName( band, generatedName );
								return generatedName;
							} );
						}

						// Allocate index
						const playsCount: number = this._stateStore.slotPlays( targetSlot.bandKey, targetSlot.themeKey );
						const index: number = await this._library.allocateIndex( targetSlot.bandKey, targetSlot.themeKey, playsCount );

						if( targetSlot.prompt ) {
							// Lyrical song: get title+lyrics via LLM, save .txt immediately, then enqueue audio
							const llmKey: string = `llm_song_${ targetSlot.bandKey }_${ targetSlot.themeKey }_${ index }`;
							const llmDuration: number = targetSlot.audioDuration ?? config.generation.audioDuration;
							const song: LlmSong = await this._llmQueue.run<LlmSong>( llmKey, async () => {
								const llm: LlmClient = this._llmFactory( config.text, this._fetchImpl );
								return llm.song( band.prompt, band.language ?? Keys.defaultLanguage, targetSlot.prompt, llmDuration );
							} );

							// Normalize title/lyrics at the write site
							const normalizedTitle: string = song.title.replace( /\r\n/g, '\n' ).replace( /\r/g, '\n' ).trim();
							const normalizedLyrics: string = song.lyrics!.replace( /\r\n/g, '\n' ).replace( /\r/g, '\n' ).trim();

							// Save .txt before audio generation
							const txtPath: string = this._library.pathFor( targetSlot.bandKey, targetSlot.themeKey, index, 'txt' );
							await fs.writeFile( txtPath, normalizedTitle + '\n\n' + normalizedLyrics );

							// Enqueue audio generation without blocking the loop
							const audioKey: string = `${ targetSlot.bandKey }_${ targetSlot.themeKey }_${ index }`;
							this._plannedKeys.add( audioKey );
							this._audioQueue.run( audioKey, async () => {
								try {
									await this._generateAudioForIndex( targetSlot, index, normalizedTitle, normalizedLyrics );
									this._onSongReady();
								} finally {
									this._plannedKeys.delete( audioKey );
								}
							} ).catch( ( _error: unknown ) => {} );
							returnValue = audioKey;
						} else {
							// Instrumental: get title via LLM, then enqueue audio (no .txt, no lyrics)
							const llmKey: string = `llm_song_${ targetSlot.bandKey }_${ targetSlot.themeKey }_${ index }`;
							const llmDuration: number = targetSlot.audioDuration ?? config.generation.audioDuration;
							const song: LlmSong = await this._llmQueue.run<LlmSong>( llmKey, async () => {
								const llm: LlmClient = this._llmFactory( config.text, this._fetchImpl );
								return llm.song( band.prompt, band.language ?? Keys.defaultLanguage, undefined, llmDuration );
							} );

							// Enqueue audio generation without blocking the loop
							const audioKey: string = `${ targetSlot.bandKey }_${ targetSlot.themeKey }_${ index }`;
							this._plannedKeys.add( audioKey );
							this._audioQueue.run( audioKey, async () => {
								try {
									await this._generateAudioForIndex( targetSlot, index, song.title );
									this._onSongReady();
								} finally {
									this._plannedKeys.delete( audioKey );
								}
							} ).catch( ( _error: unknown ) => {} );
							returnValue = audioKey;
						}
					} else {
						failureMessage = 'unknown band for theme';
					}
				}
			}
		}

		if( failureMessage ) {
			throw new Error( failureMessage );
		}

		return returnValue;
	}

	private async _generateAudioForIndex( slot: ThemeSlot, index: number, title?: string, lyrics?: string ): Promise<void> {
		const config: Config = this._configStore.config;
		let failureMessage: Undefinedable<string>;

		const band: Undefinedable<Band> = this._configStore.entryForBandKey( slot.bandKey );
		if( band ) {
			// Generate band name through LLM queue if needed
			let bandName: string = this._configStore.bandNameOf( slot.bandKey ) ?? '';
			if( !bandName ) {
				const bkJobKey: string = `bandName_${ slot.bandKey }`;
				bandName = await this._llmQueue.run<string>( bkJobKey, async () => {
					const llm: LlmClient = this._llmFactory( config.text, this._fetchImpl );
					const generatedName: string = await llm.bandName( band.prompt, band.language ?? Keys.defaultLanguage );
					await this._configStore.setBandName( band, generatedName );
					return generatedName;
				} );
			}

			if( slot.prompt ) {
				// Lyrical: if no title/lyrics provided, read and parse .txt; throw if invalid
				if( undefined === title || undefined === lyrics ) {
					const txtPath: string = this._library.pathFor( slot.bandKey, slot.themeKey, index, 'txt' );
					const txtContent: string = await fs.readFile( txtPath, 'utf8' );

					const lines: string[] = txtContent.split( '\n' );

					lines.find( ( item: string, index: number ): boolean => {
						let returnValue: boolean = !!item;
						if( returnValue ) {
							lines.slice( index + 1 ).find( ( innerItem: string, innerIndex: number ): boolean => {
								if( !innerItem ) {
									const tmpValue: string = lines.slice( index + innerIndex + 2 ).join( '\n' ).trim();
									if( tmpValue ) {
										title = item;
										lyrics = tmpValue;
									}
								}
								return !innerItem;
							} );
						}
						return returnValue;
					} );
					if( !title || !lyrics ) {
						failureMessage = 'Invalid saved lyrics text';
					}
				}
			} // otherwise Instrumental: never read .txt, generate directly with no lyrics

			if( !failureMessage ) {
				// Build audio request
				const audioLyrics: Undefinedable<string> = lyrics;
				const requestTitle: string = title!;
				const duration: number = slot.audioDuration ?? config.generation.audioDuration;
				const seed: number = Math.floor( Math.random() * 0x100000000 );
				const audioClient: AudioClient = this._audioFactory( config.audio, this._fetchImpl );
				const audioRequest: AceStepRequest = {
					prompt: band.prompt + '. Title: "' + requestTitle + '"',
					lyrics: audioLyrics,
					vocalLanguage: audioLyrics ? ( band.language ?? Keys.defaultLanguage ) : undefined,
					audioDuration: duration,
					inferenceSteps: config.generation.inferenceSteps,
					seed: seed,
					quality: config.generation.quality
				};
				let audio: Buffer = await audioClient.generate( audioRequest );

				// Backend must return MP3 directly (lame/WAV transcode removed)
				const kind: string = AudioEncoding.sniff( audio );
				if( 'mp3' !== kind ) {
					failureMessage = 'Backend did not return MP3';
				}

				if( !failureMessage ) {
					// Apply ID3 tags and write
					const year: string = String( new Date().getFullYear() );
					const comment: string = 'seed: ' + String( seed );
					const id3Length: number = Mp3.audioDataOffset( audio );
					const audioData: Buffer = audio.subarray( id3Length );
					const mp3: MP3Tag = new MP3Tag( audioData );
					mp3.tags.title = requestTitle;
					mp3.tags.artist = bandName;
					mp3.tags.year = year;
					mp3.tags.comment = comment;
					mp3.tags.v2 = {};
					mp3.tags.v2.TIT2 = requestTitle;
					mp3.tags.v2.TPE1 = bandName;
					mp3.tags.v2.TYER = year;
					mp3.tags.v2.COMM = [ { language: 'eng', descriptor: '', text: comment } ];
					if( audioLyrics ) {
						mp3.tags.v2.USLT = [ { language: 'eng', descriptor: '', text: audioLyrics } ];
					}
					const saved: MP3Buffer = mp3.save( {
						id3v1: { include: false },
						id3v2: { include: true, version: 3, padding: 0 }
					} );
					if( mp3.error ) {
						failureMessage = `mp3tag.js save failed: ${ mp3.error }`;
					}

					if( !failureMessage ) {
						let tagged: Buffer;
						if( Buffer.isBuffer( saved ) ) {
							tagged = saved;
						} else {
							tagged = Buffer.from( new Uint8Array( saved ) );
						}
						const basePath: string = this._library.pathFor( slot.bandKey, slot.themeKey, index, '' ).slice( 0, -1 );
						const mp3Path: string = basePath + '.mp3';
						const mp3TmpPath: string = mp3Path + '.part';

						await fs.writeFile( mp3TmpPath, tagged );
						await fs.rename( mp3TmpPath, mp3Path );
					}
				}
			}
		} else {
			failureMessage = 'unknown band for theme';
		}

		if( failureMessage ) {
			throw new Error( failureMessage );
		}
	}
}
