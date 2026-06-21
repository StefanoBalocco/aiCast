import { promises as fs } from 'node:fs';
import type { Undefinedable } from './types.js';

export class Library {
	private _directory: string;

	public constructor( directory: string ) {
		this._directory = directory;
	}

	public static fileStem( bKey: string, tKey: string, index: number ): string {
		return bKey + '_' + tKey + '_' + String( index ).padStart( 5, '0' );
	}

	public pathFor( bKey: string, tKey: string, index: number, extension: string ): string {
		return this._directory + '/' + Library.fileStem( bKey, tKey, index ) + '.' + extension;
	}

	public async scanIndexes( bKey: string, tKey: string ): Promise<Set<number>> {
		let returnValue: Set<number> = new Set();
		try {
			const files: string[] = await fs.readdir( this._directory );
			const pattern: RegExp = /^([0-9a-f]{32})_([0-9a-f]{32}|instrumental)_([0-9]{5})\.mp3$/;
			for( let iL1: number = 0; iL1 < files.length; iL1++ ) {
				const file: string = files[ iL1 ];
				const match: RegExpMatchArray | null = file.match( pattern );
				if( null !== match ) {
					const bk: string = match[ 1 ];
					const tk: string = match[ 2 ];
					const indexStr: string = match[ 3 ];
					if( bk === bKey && tk === tKey ) {
						const index: number = parseInt( indexStr, 10 );
						returnValue.add( index );
					}
				}
			}
		} catch( error: unknown ) {
			// directory doesn't exist or can't be read, return empty set
		}
		return returnValue;
	}

	public async scanTxtIndexes( bKey: string, tKey: string ): Promise<Set<number>> {
		let returnValue: Set<number> = new Set();
		try {
			const files: string[] = await fs.readdir( this._directory );
			const pattern: RegExp = /^([0-9a-f]{32})_([0-9a-f]{32}|instrumental)_([0-9]{5})\.txt$/;
			for( let iL1: number = 0; iL1 < files.length; iL1++ ) {
				const file: string = files[ iL1 ];
				const match: RegExpMatchArray | null = file.match( pattern );
				if( null !== match ) {
					const bk: string = match[ 1 ];
					const tk: string = match[ 2 ];
					const indexStr: string = match[ 3 ];
					if( bk === bKey && tk === tKey ) {
						const index: number = parseInt( indexStr, 10 );
						returnValue.add( index );
					}
				}
			}
		} catch( error: unknown ) {
			// directory doesn't exist or can't be read, return empty set
		}
		return returnValue;
	}

	public async nextReady( bKey: string, tKey: string, lastPlayed: number ): Promise<Undefinedable<number>> {
		let returnValue: Undefinedable<number>;
		const indexes: Set<number> = await this.scanIndexes( bKey, tKey );
		let best: number = Number.POSITIVE_INFINITY;
		const values: number[] = [ ...indexes ];
		const cL1: number = values.length;
		for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
			const index: number = values[ iL1 ];
			if( index > lastPlayed && index < best ) {
				best = index;
				returnValue = index;
			}
		}
		return returnValue;
	}

	public async countReady( bKey: string, tKey: string, lastPlayed: number ): Promise<number> {
		let returnValue: number = 0;
		const indexes: Set<number> = await this.scanIndexes( bKey, tKey );
		const values: number[] = [ ...indexes ];
		const cL1: number = values.length;
		for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
			const index: number = values[ iL1 ];
			if( index > lastPlayed ) {
				returnValue = returnValue + 1;
			}
		}
		return returnValue;
	}

	public async allocateIndex( bKey: string, tKey: string, lastPlayed: number ): Promise<number> {
		let returnValue: number = lastPlayed + 1;
		const mp3Indexes: Set<number> = await this.scanIndexes( bKey, tKey );
		const txtIndexes: Set<number> = await this.scanTxtIndexes( bKey, tKey );
		const occupied: Set<number> = new Set( [ ...mp3Indexes, ...txtIndexes ] );
		let candidate: number = lastPlayed + 1;
		const cL1: number = lastPlayed + 10000;
		let found: boolean = false;
		for( let iL1: number = candidate; iL1 < cL1 && !found; iL1++ ) {
			if( !occupied.has( iL1 ) ) {
				returnValue = iL1;
				found = true;
			}
		}
		return returnValue;
	}

	public async hasMp3( bKey: string, tKey: string, index: number ): Promise<boolean> {
		let returnValue: boolean = false;
		const mp3Path: string = this.pathFor( bKey, tKey, index, 'mp3' );
		try {
			await fs.access( mp3Path );
			returnValue = true;
		} catch( error: unknown ) {
			returnValue = false;
		}
		return returnValue;
	}

	public async hasTxt( bKey: string, tKey: string, index: number ): Promise<boolean> {
		let returnValue: boolean = false;
		const txtPath: string = this.pathFor( bKey, tKey, index, 'txt' );
		try {
			await fs.access( txtPath );
			returnValue = true;
		} catch( error: unknown ) {
			returnValue = false;
		}
		return returnValue;
	}

	public async findOrphans( bKey: string, tKey: string ): Promise<number[]> {
		let returnValue: number[] = [];
		try {
			const txtIndexes: Set<number> = await this.scanTxtIndexes( bKey, tKey );
			const mp3Indexes: Set<number> = await this.scanIndexes( bKey, tKey );

			const values: number[] = [ ...txtIndexes ];
			const cL1: number = values.length;
			for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
				const index: number = values[ iL1 ];
				if( !mp3Indexes.has( index ) ) {
					returnValue.push( index );
				}
			}

			returnValue.sort( ( a: number, b: number ) => a - b );
		} catch( error: unknown ) {
			// directory doesn't exist or can't be read
		}
		return returnValue;
	}

	public async deleteTxtOrphans( bKey: string, tKey: string ): Promise<number[]> {
		let returnValue: number[] = [];
		const orphans: number[] = await this.findOrphans( bKey, tKey );
		for( let iL1: number = 0; iL1 < orphans.length; iL1++ ) {
			const index: number = orphans[ iL1 ];
			const txtPath: string = this.pathFor( bKey, tKey, index, 'txt' );
			try {
				await fs.unlink( txtPath );
				returnValue.push( index );
			} catch( error: unknown ) {
				// file already gone or permissions issue
			}
		}
		return returnValue;
	}
}
