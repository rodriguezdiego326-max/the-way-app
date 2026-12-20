// Exercise the actual unread hook with simulated hook slots and held reads.
// Real React scheduling, realtime subscriptions and hosted queries are not used.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const source=readFileSync(new URL('../../../src/hooks/useActivityUnread.ts',import.meta.url),'utf8');
const i=source.indexOf('export function useActivityUnread(');
assert.ok(i>=0);
const code=stripTypeScriptTypes(source.slice(i).replace('export function','function'),{mode:'strip'})+'\nreturn useActivityUnread;';
const counts=n=>({total:n,family:n,circle:0,byFamily:{fixture:n},byCircle:{}});
function harness(){
  let slot=0;const slots=[],readers=[],subscriptions=[],effects=[];
  const defer=()=>{const item=Promise.withResolvers();readers.push(item);return item.promise;};
  function changed(before,after){return !before||before.length!==after.length||after.some((v,i)=>v!==before[i]);}
  const deps={
    useState(initial){const n=slot++;if(!slots[n])slots[n]={value:initial};return [slots[n].value,value=>{slots[n].value=typeof value==='function'?value(slots[n].value):value}];},
    useRef(initial){const n=slot++;if(!slots[n])slots[n]={current:initial};return slots[n];},
    useCallback(cb,dependencies){const n=slot++;if(changed(slots[n]?.dependencies,dependencies))slots[n]={cb,dependencies};return slots[n].cb;},
    useEffect(cb,dependencies){const n=slot++;if(changed(slots[n]?.dependencies,dependencies))effects.push(()=>{slots[n]?.cleanup?.();slots[n]={dependencies,cleanup:cb()}});},
    fetchUnreadCounts:defer,
    subscribeToActivity:(user,fn)=>{const s={user,fn,closed:false};subscriptions.push(s);return ()=>s.closed=true;},
    document:{visibilityState:'visible',addEventListener(){},removeEventListener(){}},
  };
  const hook=Function(...Object.keys(deps),code)(...Object.values(deps));
  const render=(user,generation)=>{slot=0;const result=hook(user,generation);while(effects.length)effects.shift()();return result;};
  const settle=async(i,value)=>{readers[i].resolve(value);await Promise.resolve();await Promise.resolve();};
  return {render,readers,subscriptions,settle};
}
test('Account change immediately hides the previous Family badge while the new read is pending',async()=>{
  const h=harness();h.render('A',0);await h.settle(0,counts(7));assert.deepEqual(h.render('A',0).counts,counts(7));
  assert.equal(h.render('B',1).counts,null);assert.equal(h.subscriptions[0].closed,true);
  await h.settle(1,counts(2));assert.deepEqual(h.render('B',1).counts,counts(2));
});
test('Same-profile replacement invalidates the previous count and starts a new subscription',async()=>{
  const h=harness();h.render('A',0);await h.settle(0,counts(7));
  assert.equal(h.render('A',1).counts,null);
  assert.equal(h.readers.length,2);assert.equal(h.subscriptions[0].closed,true);
  await h.settle(1,counts(3));assert.deepEqual(h.render('A',1).counts,counts(3));
});
test('Late response from replaced same-profile login cannot overwrite the new count',async()=>{
  const h=harness();h.render('A',0);h.render('A',1);
  assert.equal(h.readers.length,2);await h.settle(1,counts(2));await h.settle(0,counts(9));
  assert.deepEqual(h.render('A',1).counts,counts(2));
});
test('An obsolete refresh callback cannot dispatch a new read after replacement',async()=>{
  const h=harness(),old=h.render('A',0);h.render('B',1);
  const before=h.readers.length;const refresh=old.refresh();await Promise.resolve();
  assert.equal(h.readers.length,before);await refresh;
});
test('Sign-out hides the previous count on the first render; ordinary same-generation rerender retains it',async()=>{
  const h=harness();h.render('A',0);await h.settle(0,counts(5));
  assert.deepEqual(h.render('A',0).counts,counts(5));assert.equal(h.readers.length,1);
  assert.equal(h.render(null,1).counts,null);assert.equal(h.subscriptions[0].closed,true);
});
