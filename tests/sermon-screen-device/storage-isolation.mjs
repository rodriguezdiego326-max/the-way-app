// Isolate generated fixtures from every previously installed staging data store.
const prefix='solapath.screenCheck.'+__SOURCE__+'.';
export const localStorage={
 getItem:key=>window.localStorage.getItem(prefix+key),
 setItem:(key,value)=>window.localStorage.setItem(prefix+key,value),
 removeItem:key=>window.localStorage.removeItem(prefix+key),
 clear:()=>{for(const key of Object.keys(window.localStorage))if(key.startsWith(prefix))window.localStorage.removeItem(key);}
};
export const indexedDB={open:(name,version)=>{if(name!=='solapath-sermon-assistant')throw Error('Unexpected database');return window.indexedDB.open(prefix+name,version);}};
