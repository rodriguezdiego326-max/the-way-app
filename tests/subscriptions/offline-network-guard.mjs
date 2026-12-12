// Optional Node preload for in-process offline suites. Not an OS sandbox.
// Injected mock transports remain usable; real Node socket/DNS/fetch calls fail.
import net from 'node:net';
import tls from 'node:tls';
import dgram from 'node:dgram';
import dns from 'node:dns';
import {syncBuiltinESMExports} from 'node:module';

let attempted=false;
function blocked(){
 attempted=true;
 throw new Error('offline_network_forbidden');
}
globalThis.fetch=blocked;
net.connect=blocked;
net.createConnection=blocked;
net.Socket.prototype.connect=blocked;
tls.connect=blocked;
dgram.createSocket=blocked;
for(const target of [dns,dns.promises,dns.Resolver.prototype,dns.promises.Resolver.prototype]){
 for(const name of ['lookup','lookupService','resolve','resolve4','resolve6','resolveAny',
  'resolveCaa','resolveCname','resolveMx','resolveNaptr','resolveNs','resolvePtr',
  'resolveSoa','resolveSrv','resolveTxt','reverse']){
  if(typeof target[name]==='function')target[name]=blocked;
 }
}
syncBuiltinESMExports();
process.once('beforeExit',()=>{
 if(attempted){
  process.stderr.write('offline_network_attempt_blocked\n');
  process.exitCode=1;
 }
});
