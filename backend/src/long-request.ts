import { request as httpRequest } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';

/** A request whose reply may take as long as the signal of the caller allows. */
export class LongRequest {
	public static async post( url: string, headers: Record<string, string>, body: string, signal: AbortSignal ): Promise<Response> {
		const send: typeof httpRequest = 'https:' === new URL( url ).protocol ? httpsRequest : httpRequest;
		const reply: IncomingMessage = await new Promise<IncomingMessage>( ( resolve: ( value: IncomingMessage ) => void, reject: ( reason: unknown ) => void ): void => {
			// A connection of its own: the reply may arrive long after any shared one expires
			send( url, { method: 'POST', headers: headers, signal: signal, agent: false }, resolve ).on( 'error', reject ).end( body );
		} );
		const chunks: Buffer[] = [];
		for await( const chunk of reply ) {
			chunks.push( chunk as Buffer );
		}
		const data: Buffer = Buffer.concat( chunks );
		return new Response( 0 === data.length ? null : new Uint8Array( data ), {
			status: reply.statusCode,
			headers: { 'Content-Type': reply.headers[ 'content-type' ] ?? '' }
		} );
	}
}
