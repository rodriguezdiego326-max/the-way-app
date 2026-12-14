export const phrases={'en-US':'The sun rises over the quiet lake.','es-US':'El sol sale sobre el lago tranquilo.'};
const normalize=s=>s.toLowerCase().replace(/[.,!?¿¡:;]/g,' ').replace(/\s+/g,' ').trim();
export function matches(locale,result){
  return result?.cleaned===true && typeof result.text==='string' && Object.hasOwn(phrases,locale)
    && normalize(result.text)===normalize(phrases[locale]);
}
