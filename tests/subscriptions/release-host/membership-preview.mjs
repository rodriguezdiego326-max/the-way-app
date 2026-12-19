// Offline review only. There is no live or example mail action in this preview.
import {readFileSync} from 'node:fs';
import {subscriptionHelp} from './subscription-help-fragment.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const draft=readFileSync(new URL('membership-pages.draft.html',import.meta.url),'utf8');
const pair=subscriptionHelp('access@example.invalid')
 .replace(/<a href="mailto:[^"]+">([^<]+)<\/a> at access@example.invalid/g,'$1 <em>[approved email needed]</em>')
 .replace(/<a href="mailto:[^"]+">([^<]+)<\/a> a access@example.invalid/g,'$1 <em>[falta el correo aprobado]</em>');
assert.doesNotMatch(pair,/mailto:|example.invalid/);
export const preview=draft.replace('</main>','<aside>Support · Confirm a monitored contact and test the reply. The placeholders below cannot send email.</aside>\n<div>\n'+pair+'</div>\n</main>')
 .replace('Pair these additions with the signed-out billing help draft. ','');
assert.equal(preview.match(/<section lang=/g).length,8);
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(preview);
