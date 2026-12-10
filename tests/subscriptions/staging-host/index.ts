import {lockStagingEnvironment} from './staging-lock.ts';

// Dynamic import is intentional: no candidate client/server is initialized
// until the exact staging target and four explicit OFF flags are established.
lockStagingEnvironment(Deno.env);
await import('./candidate/index.ts');
