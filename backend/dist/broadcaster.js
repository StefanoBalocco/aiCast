import CodecParser from 'codec-parser';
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
    static _aheadMs = 2000;
    _provider;
    _onListenersChange;
    _onSongStart;
    _sleep;
    _now;
    _listeners;
    _onAir;
    _current;
    _senders;
    _sent;
    _soundEnd;
    _loopRunning;
    _wake;
    constructor(deps) {
        this._provider = deps.provider;
        this._onListenersChange = deps.onListenersChange;
        this._onSongStart = deps.onSongStart;
        this._sleep = deps.sleep ?? (async (ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        this._now = deps.now ?? (() => performance.now());
        this._listeners = 0;
        this._onAir = false;
        this._senders = [];
        this._sent = [];
        this._soundEnd = 0;
        this._loopRunning = false;
        this._wake = Promise.withResolvers();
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
        const senderEntry = { send, wantsIcy, injector: new IcyInjector(16000) };
        this._unheard().forEach((frame) => Broadcaster._deliver(senderEntry, frame));
        this._senders.push(senderEntry);
        this._listeners++;
        this._onListenersChange(this._listeners);
        if (!this._loopRunning) {
            this._loopRunning = true;
            this._playLoop().catch((error) => {
                console.error('Play loop crashed:', error);
                this._current = undefined;
                this._onAir = false;
                this._loopRunning = false;
            });
        }
        return () => {
            this._senders = this._senders.filter((sender) => sender !== senderEntry);
            this._listeners--;
            this._onListenersChange(this._listeners);
            this.kick();
        };
    }
    kick() {
        this._wake.resolve();
    }
    static _deliver(sender, frame) {
        sender.send(sender.wantsIcy ? sender.injector.push(frame.bytes, frame.title) : frame.bytes);
    }
    _unheard() {
        const now = this._now();
        return this._sent.filter((frame) => now < frame.end);
    }
    async _playLoop() {
        while (0 < this._listeners) {
            this._wake = Promise.withResolvers();
            const song = await this._provider();
            if (!song) {
                await this._wake.promise;
            }
            else {
                const currentMeta = song.meta;
                this._current = currentMeta;
                this._onAir = true;
                if (this._onSongStart) {
                    await this._onSongStart(currentMeta);
                }
                const parser = new CodecParser('audio/mpeg', { enableFrameCRC32: false });
                const frames = parser.parseAll(song.audio);
                const title = `${currentMeta.bandName} - ${currentMeta.title}`;
                this._soundEnd = Math.max(this._soundEnd, this._now());
                for (const frame of frames) {
                    this._soundEnd += frame.duration;
                    const sent = { bytes: Buffer.from(frame.data), title, end: this._soundEnd };
                    this._sent = [...this._unheard(), sent];
                    this._senders.forEach((sender) => Broadcaster._deliver(sender, sent));
                    const early = this._soundEnd - this._now() - Broadcaster._aheadMs;
                    if (0 < early) {
                        await this._sleep(early);
                    }
                }
                this._current = undefined;
                this._onAir = false;
            }
        }
        this._loopRunning = false;
    }
}
//# sourceMappingURL=broadcaster.js.map