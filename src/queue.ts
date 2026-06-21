import type { Undefinedable } from './types.js';

interface QueueFollower {
	resolve: ( value: unknown ) => void;
	reject: ( reason: unknown ) => void;
}

interface QueueEntry {
	key: string;
	fn: () => Promise<unknown>;
	resolve: ( value: unknown ) => void;
	reject: ( reason: unknown ) => void;
	followers: Array<QueueFollower>;
}

export class AsyncQueue {
	private _running: boolean;
	private _currentKey: Undefinedable<string>;
	private _currentPromise: Undefinedable<Promise<unknown>>;
	private _currentFollowers: Array<QueueFollower>;
	private _queue: Array<QueueEntry>;

	public constructor() {
		this._running = false;
		this._currentKey = undefined;
		this._currentPromise = undefined;
		this._currentFollowers = [];
		this._queue = [];
	}

	public get running(): boolean {
		return this._running;
	}

	public get pending(): number {
		return this._queue.length;
	}

	public run<T>( key: string, fn: () => Promise<T> ): Promise<T> {
		let returnValue: Promise<T> = new Promise<T>( () => {} ); // initialized; every branch overwrites

		// Deduplicate against currently running job
		if( this._running && this._currentKey === key && undefined !== this._currentPromise ) {
			returnValue = new Promise<T>( ( resolve: ( value: T ) => void, reject: ( reason: unknown ) => void ) => {
				this._currentFollowers.push( {
					resolve: ( v: unknown ) => resolve( v as T ),
					reject
				} );
			} );
		} else {
			// Deduplicate against queued job
			let found: boolean = false;
			const cL1: number = this._queue.length;
			for( let iL1: number = 0; iL1 < cL1 && !found; iL1++ ) {
				const entry: QueueEntry = this._queue[ iL1 ];
				if( entry.key === key ) {
					returnValue = new Promise<T>( ( resolve: ( value: T ) => void, reject: ( reason: unknown ) => void ) => {
						entry.followers.push( {
							resolve: ( v: unknown ) => resolve( v as T ),
							reject
						} );
					} );
					found = true;
				}
			}

			if( !found ) {
				returnValue = new Promise<T>( ( resolve: ( value: T ) => void, reject: ( reason: unknown ) => void ) => {
					const entry: QueueEntry = {
						key,
						fn: fn as () => Promise<unknown>,
						resolve: ( v: unknown ) => resolve( v as T ),
						reject,
						followers: []
					};
					this._queue.push( entry );
					this._process();
				} );
			}
		}

		return returnValue;
	}

	private _process(): void {
		if( this._running || 0 === this._queue.length ) {
			// idle
		} else {
			const entry: QueueEntry = this._queue.shift()!;
			this._running = true;
			this._currentKey = entry.key;
			this._currentFollowers = entry.followers;

			const jobPromise: Promise<unknown> = entry.fn();
			this._currentPromise = jobPromise;

			const followers: Array<QueueFollower> = this._currentFollowers;

			jobPromise.then(
				( value: unknown ) => {
					this._running = false;
					this._currentKey = undefined;
					this._currentPromise = undefined;
					this._currentFollowers = [];
					entry.resolve( value );
					const cL1: number = followers.length;
					for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
						followers[ iL1 ].resolve( value );
					}
					this._process();
				},
				( reason: unknown ) => {
					this._running = false;
					this._currentKey = undefined;
					this._currentPromise = undefined;
					this._currentFollowers = [];
					entry.reject( reason );
					const cL1: number = followers.length;
					for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
						followers[ iL1 ].reject( reason );
					}
					this._process();
				}
			);
		}
	}
}
