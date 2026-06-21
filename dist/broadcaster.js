import * as fs from 'node:fs/promises';
import { Mp3 } from './mp3.js';
export class IcyInjector {
    _metaint;
    _counter;
    constructor(metaint) {
        this._metaint = metaint;
        this._counter = 0;
    }
    push(chunk, streamTitle) {
        let returnValue = Buffer.alloc(0);
        const result = [];
        let offset = 0;
        const chunkLength = chunk.length;
        while (offset < chunkLength) {
            const bytesUntilMeta = this._metaint - this._counter;
            const bytesToCopy = Math.min(bytesUntilMeta, chunkLength - offset);
            if (0 < bytesToCopy) {
                result.push(chunk.subarray(offset, offset + bytesToCopy));
                this._counter += bytesToCopy;
                offset += bytesToCopy;
            }
            if (this._counter >= this._metaint) {
                const sanitized = streamTitle.replace(/'/g, '\u2019');
                const payload = `StreamTitle='${sanitized}';`;
                const blockLength = Math.ceil(payload.length / 16);
                const metaBlock = Buffer.alloc(1 + blockLength * 16);
                metaBlock[0] = blockLength;
                metaBlock.write(payload, 1, 'latin1');
                result.push(metaBlock);
                this._counter = 0;
            }
        }
        if (0 < result.length) {
            returnValue = Buffer.concat(result);
        }
        return returnValue;
    }
}
export class Broadcaster {
    _provider;
    _onListenersChange;
    _onSongStart;
    _sleep;
    _now;
    _listeners;
    _onAir;
    _current;
    _senders;
    _loopRunning;
    _pending;
    constructor(deps) {
        this._provider = deps.provider;
        this._onListenersChange = deps.onListenersChange;
        this._onSongStart = deps.onSongStart;
        this._sleep = deps.sleep ?? (async (ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        this._now = deps.now ?? (() => Date.now());
        this._listeners = 0;
        this._onAir = false;
        this._current = null;
        this._senders = [];
        this._loopRunning = false;
        this._pending = undefined;
    }
    get listeners() {
        return this._listeners;
    }
    get onAir() {
        return this._onAir;
    }
    get current() {
        return this._current;
    }
    addListener(send, wantsIcy) {
        const injector = new IcyInjector(16000);
        const senderEntry = { send, wantsIcy, injector };
        this._senders.push(senderEntry);
        this._listeners++;
        this._onListenersChange(this._listeners);
        if (!this._loopRunning) {
            this._loopRunning = true;
            this._playLoop().catch((error) => {
                console.error('Play loop crashed:', error);
                this._current = null;
                this._onAir = false;
                this._loopRunning = false;
            });
        }
        return () => {
            const index = this._senders.indexOf(senderEntry);
            if (-1 !== index) {
                this._senders.splice(index, 1);
            }
            this._listeners--;
            this._onListenersChange(this._listeners);
        };
    }
    async _playLoop() {
        while (0 < this._listeners) {
            if (undefined === this._pending) {
                this._pending = await this._provider();
            }
            if (undefined !== this._pending) {
                const currentMeta = this._pending.meta;
                this._current = currentMeta;
                this._onAir = true;
                let audio;
                try {
                    audio = await fs.readFile(this._pending.filePath);
                }
                catch (error) {
                    this._current = null;
                    this._onAir = false;
                    this._pending = undefined;
                    audio = undefined;
                }
                if (undefined !== audio) {
                    if (undefined !== this._onSongStart) {
                        await this._onSongStart(currentMeta);
                    }
                    const nextPromise = this._provider();
                    const frames = Mp3.frames(audio);
                    let sentMs = 0;
                    const startedAt = this._now();
                    const cL1 = frames.length;
                    for (let iL1 = 0; iL1 < cL1; iL1++) {
                        const frame = frames[iL1];
                        const frameBytes = audio.subarray(frame.offset, frame.offset + frame.length);
                        const cL2 = this._senders.length;
                        for (let iL2 = 0; iL2 < cL2; iL2++) {
                            const sender = this._senders[iL2];
                            if (sender.wantsIcy) {
                                const title = `${currentMeta.bandName} - ${currentMeta.title}`;
                                const withMeta = sender.injector.push(frameBytes, title);
                                sender.send(withMeta);
                            }
                            else {
                                sender.send(frameBytes);
                            }
                        }
                        sentMs += frame.durationMs;
                        const now = this._now();
                        const elapsed = now - startedAt;
                        const ahead = sentMs - elapsed;
                        if (2000 < ahead) {
                            await this._sleep(ahead - 2000);
                        }
                    }
                    this._current = null;
                    this._onAir = false;
                    this._pending = await nextPromise;
                }
                else {
                    this._current = null;
                    this._onAir = false;
                }
            }
            else {
                await this._sleep(100);
            }
        }
        this._loopRunning = false;
    }
}
//# sourceMappingURL=broadcaster.js.map