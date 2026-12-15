import assert from 'node:assert/strict';
// Transform the already-generated strict screen probe only. Neither shipping
// code nor original strict/simulator harness or signer is modified.
function replace(s,needle,value){assert.equal(s.split(needle).length,2,needle);return s.replace(needle,()=>value);}
export function physicalProbe(base,helper,source,number){
 assert.match(source,/^[0-9a-f]{40}$/);
 assert.ok(Number.isSafeInteger(number)&&number>0);
 let probe=base;
 const prefix=source.slice(0,12);
 assert.equal(probe.split('ScreenCheckEvidence').length,3);
 probe=probe.replaceAll('ScreenCheckEvidence','PhysicalEvidence-'+prefix);
 probe=replace(probe,'        #if targetEnvironment(simulator)\n        let documents','        #if !targetEnvironment(simulator)\n        let documents');
 // Only the physical session can persist a protected restart marker.
 const start=probe.indexOf('        case "ready":');
 const end=probe.indexOf('        case "verify",',start);
 assert.ok(start>0&&end>start);
 probe=probe.slice(0,start)+'        case "ready": throw URLError(.unsupportedURL)\n'+probe.slice(end);
 // The existing strict result endpoint is deliberately disabled in this target.
 const first=probe.indexOf('            if let report = call.getString("report") {');
 const last=probe.indexOf('            let token = call.getString("token")',first);
 assert.ok(first>0&&last>first);
 probe=probe.slice(0,first)+'            if call.getString("report") != nil { throw URLError(.unsupportedURL) }\n'+probe.slice(last);
 probe=replace(probe,'    @objc func probe(_ call: CAPPluginCall) {\n        do {',`    @objc func probe(_ call: CAPPluginCall) {
        if let phase = call.getString("physicalPhase") {
            DispatchQueue.main.async {
                PhysicalProofSession.shared.handle(phase,call:call,original:self.fileURL(for:ScreenRestartFixture.names[4]))
            }
            return
        }
        do {`);
 // Use the original template (not substituted 339) for the new actual number.
 probe+='\n'+helper;
 return probe.replaceAll('/*SOURCE_PREFIX*/',prefix).replaceAll('/*SOURCE*/',source).replaceAll('/*BUILD*/0',String(number));
}
