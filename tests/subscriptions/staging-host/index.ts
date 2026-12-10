import {createStagingEnvironment} from './staging-lock.ts';

// Check the target before loading the candidate. The assembled candidate also
// creates its own immutable adapter before client initialization, so importing
// that entrypoint directly retains the same identity and explicit OFF guards.
createStagingEnvironment(Deno.env);
await import('./candidate/index.ts');
