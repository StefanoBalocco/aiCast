export declare class Daemon {
    static configPathFromArgv(argv: readonly string[]): string;
    static main(): Promise<void>;
}
