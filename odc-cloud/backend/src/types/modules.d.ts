/**
 * Type declarations for modules without type definitions
 */

declare module 'morgan' {
  import { RequestHandler } from 'express';
  function morgan(format: string, options?: Record<string, unknown>): RequestHandler;
  export = morgan;
}

declare module 'better-sqlite3' {
  class Database {
    constructor(filename: string, options?: Record<string, unknown>);
    prepare(sql: string): Statement;
    exec(sql: string): void;
    pragma(pragma: string): unknown;
    close(): void;
  }

  class Statement {
    run(...params: unknown[]): { lastInsertRowid: number | bigint; changes: number };
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    iterate(...params: unknown[]): IterableIterator<unknown>;
  }

  export = Database;
}

declare module 'ssh2' {
  import { EventEmitter } from 'events';

  class Client extends EventEmitter {
    connect(config: {
      host: string;
      port: number;
      username: string;
      password?: string;
      privateKey?: string;
      readyTimeout?: number;
      keepaliveInterval?: number;
      keepaliveCountMax?: number;
    }): void;
    shell(options: {
      term: string;
      cols: number;
      rows: number;
    }, callback: (err: Error | undefined, stream: ClientChannel) => void): void;
    end(): void;
    destroy(): void;
  }

  class ClientChannel extends EventEmitter {
    write(data: string | Buffer): boolean;
    close(): void;
    setWindow(rows: number, cols: number): void;
  }

  export { Client, ClientChannel };
}
