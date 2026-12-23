import test from 'ava';
import { AsyncQueue } from '#backend/queue.js';
import type { Undefinedable } from '#backend/types.js';

test( 'AsyncQueue executes a single job', async ( t ) => {
	const queue: AsyncQueue = new AsyncQueue();
	const result: string = await queue.run<string>( 'job-1', async () => 'done' );
	t.is( result, 'done' );
} );

test( 'AsyncQueue executes jobs sequentially', async ( t ) => {
	const queue: AsyncQueue = new AsyncQueue();
	const order: number[] = [];

	const p1: Promise<void> = queue.run<void>( 'j1', async () => {
		order.push( 1 );
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 20 ) );
		order.push( 2 );
	} );

	const p2: Promise<void> = queue.run<void>( 'j2', async () => {
		order.push( 3 );
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 10 ) );
		order.push( 4 );
	} );

	await Promise.all( [ p1, p2 ] );
	t.deepEqual( order, [ 1, 2, 3, 4 ] );
} );

test( 'AsyncQueue deduplicates running job by key', async ( t ) => {
	const queue: AsyncQueue = new AsyncQueue();
	let callCount: number = 0;

	const p1: Promise<number> = queue.run<number>( 'same', async () => {
		callCount++;
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 30 ) );
		return 1;
	} );

	const p2: Promise<number> = queue.run<number>( 'same', async () => {
		callCount++;
		return 2;
	} );

	const [ r1, r2 ]: [ number, number ] = await Promise.all( [ p1, p2 ] );
	t.is( r1, 1 );
	t.is( r2, 1 );
	t.is( callCount, 1 );
} );

test( 'AsyncQueue deduplicates queued job by key', async ( t ) => {
	const queue: AsyncQueue = new AsyncQueue();
	let callCount: number = 0;

	const p1: Promise<number> = queue.run<number>( 'same', async () => {
		callCount++;
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 30 ) );
		return 10;
	} );

	// Wait until p1 is running
	await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );

	const p2: Promise<number> = queue.run<number>( 'same', async () => {
		callCount++;
		return 20;
	} );

	// Enqueue a third with the same key
	const p3: Promise<number> = queue.run<number>( 'same', async () => {
		callCount++;
		return 30;
	} );

	const [ r1, r2, r3 ]: [ number, number, number ] = await Promise.all( [ p1, p2, p3 ] );
	t.is( r1, 10 );
	t.is( r2, 10 );
	t.is( r3, 10 );
	t.is( callCount, 1 );
} );

test( 'AsyncQueue does not deduplicate different keys', async ( t ) => {
	const queue: AsyncQueue = new AsyncQueue();
	let callCount: number = 0;

	const p1: Promise<number> = queue.run<number>( 'a', async () => {
		callCount++;
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 10 ) );
		return 1;
	} );

	const p2: Promise<number> = queue.run<number>( 'b', async () => {
		callCount++;
		return 2;
	} );

	const [ r1, r2 ]: [ number, number ] = await Promise.all( [ p1, p2 ] );
	t.is( r1, 1 );
	t.is( r2, 2 );
	t.is( callCount, 2 );
} );

test( 'AsyncQueue propagates errors', async ( t ) => {
	const queue: AsyncQueue = new AsyncQueue();
	const error: Error = new Error( 'fail' );

	const p1: Promise<void> = queue.run<void>( 'j1', async () => {
		throw error;
	} );

	const caught: Undefinedable<Error> = await t.throwsAsync( () => p1 );
	t.is( caught, error );
} );

test( 'AsyncQueue continues after error', async ( t ) => {
	const queue: AsyncQueue = new AsyncQueue();

	const p1: Promise<string> = queue.run<string>( 'j1', async () => {
		throw new Error( 'fail' );
	} );

	await t.throwsAsync( () => p1 );

	const result: string = await queue.run<string>( 'j2', async () => 'ok' );
	t.is( result, 'ok' );
} );

test( 'Two AsyncQueue instances run concurrently', async ( t ) => {
	const q1: AsyncQueue = new AsyncQueue();
	const q2: AsyncQueue = new AsyncQueue();
	const order: string[] = [];

	const p1: Promise<string> = q1.run<string>( 'a', async () => {
		order.push( 'q1-start' );
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 30 ) );
		order.push( 'q1-end' );
		return 'a';
	} );

	const p2: Promise<string> = q2.run<string>( 'b', async () => {
		order.push( 'q2-start' );
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 10 ) );
		order.push( 'q2-end' );
		return 'b';
	} );

	await Promise.all( [ p1, p2 ] );
	// q2 should finish before q1 since q2 is faster
	t.true( order.indexOf( 'q2-end' ) < order.indexOf( 'q1-end' ) );
} );

test( 'AsyncQueue handles many concurrent requests', async ( t ) => {
	const queue: AsyncQueue = new AsyncQueue();
	const order: number[] = [];
	const promises: Array<Promise<number>> = [];

	const cL1: number = 5;
	for( let iL1: number = 0; iL1 < cL1; iL1++ ) {
		const idx: number = iL1;
		promises.push( queue.run<number>( `j${ iL1 }`, async () => {
			order.push( idx );
			await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );
			return idx;
		} ) );
	}

	await Promise.all( promises );
	t.is( order.length, 5 );
	// Should execute in order
	t.deepEqual( order, [ 0, 1, 2, 3, 4 ] );
} );

test( 'AsyncQueue exposes running and pending counts', async ( t ) => {
	const queue: AsyncQueue = new AsyncQueue();
	t.is( queue.running, false );
	t.is( queue.pending, 0 );

	const blocker: Promise<void> = queue.run<void>( 'blocker', async () => {
		await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 50 ) );
	} );

	// Wait for the job to start
	await new Promise( ( r: ( v: void ) => void ) => setTimeout( r, 5 ) );
	t.is( queue.running, true );

	// Enqueue a second job
	const p2: Promise<string> = queue.run<string>( 'second', async () => 'ok' );
	t.is( queue.pending, 1 );

	await blocker;
	await p2;

	t.is( queue.running, false );
	t.is( queue.pending, 0 );
} );

test( 'AsyncQueue returns typed values from run()', async ( t ) => {
	const queue: AsyncQueue = new AsyncQueue();

	const numResult: number = await queue.run<number>( 'num', async () => 42 );
	t.is( numResult, 42 );

	const strResult: string = await queue.run<string>( 'str', async () => 'hello' );
	t.is( strResult, 'hello' );

	const objResult: { a: number } = await queue.run<{ a: number }>( 'obj', async () => ( { a: 1 } ) );
	t.deepEqual( objResult, { a: 1 } );
} );
