import {sermonRecorderNative as realNative,isSermonRecorderAvailable} from '../../src/lib/sermonRecorderNative.ts';
export {realNative,isSermonRecorderAvailable};
export const sermonRecorderNative=new Proxy({}, {get:(_,key)=>(...args)=>globalThis.__flow.native[key](...args)});
