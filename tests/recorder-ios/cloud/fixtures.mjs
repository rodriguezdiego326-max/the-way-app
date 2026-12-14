export const origin='https://axlfbhiedcrefyffmfvs.supabase.co';
export const actor='86282b29-ff25-40d3-a971-19405976320d';
export const cancelId='ea6d928b-e606-42af-970e-f6214ec4d8e0';
export const clips=[
 {lang:'en',id:'ea6d928b-e606-42af-970e-f6214ec4d8e1',expected:'we walk by faith and we love our neighbors',hash:'70fb33c9efa9c72b1ba68110ed398cade88b98c54c7f8522b07ca903afd987d6'},
 {lang:'es',id:'ea6d928b-e606-42af-970e-f6214ec4d8e2',expected:'caminamos por la fe y amamos a nuestros vecinos',hash:'74952bb742c0d149ac9c057d45935236eb2bb049162bd09f792b6cc8d1150130'}
];
export const bucket='sermon-transcription-temp';
export function check(ok){if(!ok)throw Error('Device check failed');}
export function allowed(url){
 const u=new URL(url);
 return u.origin===origin && /^\/(auth\/v1\/(token|user|logout)$|rest\/v1\/a17_(probe_jobs|probe_parts|direct_slots)$|functions\/v1\/a17-direct-speech$|storage\/v1\/object\/(list\/)?sermon-transcription-temp(\/|$))/.test(u.pathname);
}
