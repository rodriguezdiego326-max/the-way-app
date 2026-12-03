import nodemailer from 'npm:nodemailer@10.6.3';
import { checkConnection } from './core.mjs';
import { handle } from './auth.mjs';
// Platform JWT checking is off ONLY because this handler validates the
// project's exact server-injected secret key on apikey before accessing Gmail.
Deno.serve((req: Request) => handle(req, (name: string) => Deno.env.get(name),
  (password: string) => checkConnection(password, (options: object) => nodemailer.createTransport(options))));
