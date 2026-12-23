import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
export class LongRequest {
    static async post(url, headers, body, signal) {
        const send = 'https:' === new URL(url).protocol ? httpsRequest : httpRequest;
        const reply = await new Promise((resolve, reject) => {
            send(url, { method: 'POST', headers: headers, signal: signal, agent: false }, resolve).on('error', reject).end(body);
        });
        const chunks = [];
        for await (const chunk of reply) {
            chunks.push(chunk);
        }
        const data = Buffer.concat(chunks);
        return new Response(0 === data.length ? null : new Uint8Array(data), {
            status: reply.statusCode,
            headers: { 'Content-Type': reply.headers['content-type'] ?? '' }
        });
    }
}
//# sourceMappingURL=long-request.js.map