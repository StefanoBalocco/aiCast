import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const buildCommand: string = 'pnpm';
const buildArguments: string[] = [ 'build:frontend' ];
const indexHtmlPath: string = path.resolve( 'www', 'index.html' );

function contentHash( bytes: Buffer ): string {
	return createHash( 'shake256', { outputLength: 12 } ).update( bytes ).digest( 'base64url' );
}

function runBuild(): Promise<void> {
	return new Promise( ( resolve, reject ) => {
		const childProcess: ChildProcess = spawn( buildCommand, buildArguments, { stdio: 'inherit' } );
		childProcess.on( 'error', ( error: Error ) => {
			reject( new Error( `failed to start ${ buildCommand } ${ buildArguments.join( ' ' ) }: ${ error.message }` ) );
		} );
		childProcess.on( 'close', ( code: number | null, signal: NodeJS.Signals | null ) => {
			if( 0 === code ) {
				resolve();
			} else {
				const signalDescription: string = signal ? ` (signal ${ signal })` : '';
				reject( new Error( `${ buildCommand } ${ buildArguments.join( ' ' ) } exited with code ${ code }${ signalDescription }` ) );
			}
		} );
	} );
}

async function main(): Promise<void> {
	await runBuild();
	const firstBytes: Buffer = await fs.readFile( indexHtmlPath );
	await runBuild();
	const secondBytes: Buffer = await fs.readFile( indexHtmlPath );
	const firstDigest: string = contentHash( firstBytes );
	const secondDigest: string = contentHash( secondBytes );
	if( !firstBytes.equals( secondBytes ) ) {
		throw new Error(
			`www/index.html is not byte-identical across two sequential frontend builds: ` +
			`first build produced ${ firstBytes.length } bytes (shake256-96 ${ firstDigest }), ` +
			`second build produced ${ secondBytes.length } bytes (shake256-96 ${ secondDigest })`
		);
	}
	console.log( `www/index.html is byte-identical across two sequential frontend builds (${ firstBytes.length } bytes, shake256-96 ${ firstDigest })` );
}

main().catch( ( error: unknown ) => {
	console.error( error );
	process.exitCode = 1;
} );