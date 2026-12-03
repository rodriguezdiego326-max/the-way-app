import nodemailer from 'npm:nodemailer@10.6.3';
import {handle} from './auth.mjs';
import {sendTest} from './core.mjs';
// Manual test only: fixed sender/recipient. No schedule, trigger, or automatic retry.
Deno.serve((req:Request)=>handle(req,(name:string)=>Deno.env.get(name),
(password:string)=>sendTest(password,(options:object)=>nodemailer.createTransport(options))));
