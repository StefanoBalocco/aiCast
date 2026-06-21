export class AsyncQueue {
    _running;
    _currentKey;
    _currentPromise;
    _currentFollowers;
    _queue;
    constructor() {
        this._running = false;
        this._currentKey = undefined;
        this._currentPromise = undefined;
        this._currentFollowers = [];
        this._queue = [];
    }
    get running() {
        return this._running;
    }
    get pending() {
        return this._queue.length;
    }
    run(key, fn) {
        let returnValue = new Promise(() => { });
        if (this._running && this._currentKey === key && undefined !== this._currentPromise) {
            returnValue = new Promise((resolve, reject) => {
                this._currentFollowers.push({
                    resolve: (v) => resolve(v),
                    reject
                });
            });
        }
        else {
            let found = false;
            const cL1 = this._queue.length;
            for (let iL1 = 0; iL1 < cL1 && !found; iL1++) {
                const entry = this._queue[iL1];
                if (entry.key === key) {
                    returnValue = new Promise((resolve, reject) => {
                        entry.followers.push({
                            resolve: (v) => resolve(v),
                            reject
                        });
                    });
                    found = true;
                }
            }
            if (!found) {
                returnValue = new Promise((resolve, reject) => {
                    const entry = {
                        key,
                        fn: fn,
                        resolve: (v) => resolve(v),
                        reject,
                        followers: []
                    };
                    this._queue.push(entry);
                    this._process();
                });
            }
        }
        return returnValue;
    }
    _process() {
        if (this._running || 0 === this._queue.length) {
        }
        else {
            const entry = this._queue.shift();
            this._running = true;
            this._currentKey = entry.key;
            this._currentFollowers = entry.followers;
            const jobPromise = entry.fn();
            this._currentPromise = jobPromise;
            const followers = this._currentFollowers;
            jobPromise.then((value) => {
                this._running = false;
                this._currentKey = undefined;
                this._currentPromise = undefined;
                this._currentFollowers = [];
                entry.resolve(value);
                const cL1 = followers.length;
                for (let iL1 = 0; iL1 < cL1; iL1++) {
                    followers[iL1].resolve(value);
                }
                this._process();
            }, (reason) => {
                this._running = false;
                this._currentKey = undefined;
                this._currentPromise = undefined;
                this._currentFollowers = [];
                entry.reject(reason);
                const cL1 = followers.length;
                for (let iL1 = 0; iL1 < cL1; iL1++) {
                    followers[iL1].reject(reason);
                }
                this._process();
            });
        }
    }
}
//# sourceMappingURL=queue.js.map