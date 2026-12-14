export const clipboardFailure={value:false};
export const navigator=new Proxy(window.navigator,{get:(target,key)=>key==='clipboard'&&clipboardFailure.value?{writeText:async()=>{throw Error('synthetic denied clipboard');}}:Reflect.get(target,key,target)});
