export declare class AsyncQueue {
    private _running;
    private _currentKey;
    private _currentPromise;
    private _currentFollowers;
    private _queue;
    constructor();
    get running(): boolean;
    get pending(): number;
    run<T>(key: string, fn: () => Promise<T>): Promise<T>;
    private _process;
}
