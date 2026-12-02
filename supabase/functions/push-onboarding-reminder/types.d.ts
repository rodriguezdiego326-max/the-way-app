// Local type shims for targeted typechecking only. The edge runtime provides
// these globals at deploy time; this file is never imported at runtime.

declare interface Response {
  constructor(body: BodyInit | null, init?: ResponseInit): Response;
}
declare type BodyInit = unknown;
declare interface ResponseInit {
  status?: number;
  headers?: Record<string, string>;
}
declare interface RequestLike {
  method: string;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}
declare const crypto: {
  randomUUID(): string;
};
declare interface Console {
  error(...data: unknown[]): void;
  warn(...data: unknown[]): void;
}
declare var console: Console;
declare function structuredClone<T>(value: T): T;

declare module "jsr:@supabase/functions-js/edge-runtime.d.ts" {
  export {};
}

declare const Deno: {
  env: {
    get(name: string): string | undefined;
  };
  serve(handler: (req: RequestLike) => Promise<Response>): void;
};

declare module "npm:@supabase/supabase-js@2" {
  export function createClient(
    url: string,
    key: string,
    options?: Record<string, unknown>,
  ): {
    rpc: (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
  };
}
