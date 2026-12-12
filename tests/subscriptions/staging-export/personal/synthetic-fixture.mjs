// Synthetic values declared independently of the application projection/collector.
import {readFileSync} from 'node:fs';
export const contract=JSON.parse(readFileSync(new URL('./projection-contract.json',import.meta.url)));
export const specs=contract.categories;
export const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const canary='PERSONAL_EXPORT_PRIVATE_SENTINEL';
export function personalRows(actor,household,index=0,parents={}){
 const rows={};const time='2026-12-12T08:00:00+00:00';
 const rid=table=>uuid(400+Object.keys(specs).indexOf(table)*10+index);
 for(const [table,spec] of Object.entries(specs)){
  const row={[spec.key]:spec.key==='id'?rid(table):actor,[spec.owner]:spec.owner==='family_profile_id'?household:actor};
  for(const [key,type] of Object.entries(spec.fields)){
   if(Object.hasOwn(row,key))continue;
   row[key]=type==='boolean'?true:type==='number'?1:type==='uuids'?[]:type==='coaching'?{listening:'SYNTHETIC_LISTENING',internal_payload:canary}:
    key.endsWith('_at')?time:key==='walk_date'?'2026-12-12':key.startsWith('quiet_hours')?'20:00:00':`SYNTHETIC_${index}_${table}_${key}`;
  }
  Object.assign(row,{internal_payload:canary,access_token:canary,refresh_token:canary});
  rows[table]=[row];
 }
 const patch=(table,values)=>Object.assign(rows[table][0],values);
 for(const table of ['bible_bookmarks','bible_chapter_notes','bible_highlights','bible_keyword_marks','bible_notes','bible_reading_history'])patch(table,{translation:'WEB',book:'Psalms'});
 patch('bible_highlights',{color_key:'gold'});patch('bible_keywords',{color_key:'gold',mark_style:'highlight'});patch('bible_notes',{note_type:'general'});
 patch('activity_notifications',{event_type:'family_prayer_added',source_kind:'family_prayer',family_profile_id:household,circle_id:null,
  actor_profile_id:actor,actor_label:canary,scope_label:canary,source_id:parents.family_prayers??uuid(10+index),source_event_key:'synthetic-event-'+index});
 patch('beta_feedback',{status:'open',feedback_type:'bug'});patch('legacy_designated_persons',{status:'draft',person_email:`synthetic-contact-${index}@example.invalid`,selected_record_ids:[parents.legacy_events??uuid(10+index)]});
 patch('catechism_progress',{catechism_type:'westminster_shorter',user_id:actor});
 patch('walks',{status:'complete',estimated_minutes:7});patch('prayer_updates',{update_type:'update'});
 const recording='synthetic-recording-'+index,job=uuid(800+index);
 patch('sermon_transcripts',{recording_id:recording,status:'completed',current_job_id:job,failure_code:canary});
 patch('sermon_transcript_parts',{recording_id:recording,part_index:0,job_id:job});
 for(const [table,spec] of Object.entries(specs))if(spec.parent){
  const [fk,parent,pk]=spec.parent;
  rows[table][0][fk]=rows[parent]?.[0][pk]??parents[parent]??uuid(10+index);
 }
 return rows;
}
export function addPersonalRows(state,actorA=uuid(1),actorB=uuid(2),houseA=uuid(100),houseB=uuid(200)){
 const a=personalRows(actorA,houseA,0),b=personalRows(actorB,houseB,1);
 for(const table of Object.keys(specs))state.rows[table]=[...a[table],...b[table]];
 return {a,b};
}
