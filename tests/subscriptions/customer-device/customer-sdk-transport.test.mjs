import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {customerFixtureFetchV2} from './customer-network-v2.mjs';

test('locked Supabase SDK uses actual native fixture allowances for Auth, profile, paging and six exports',async()=>{
  const origin='https://axlfbhiedcrefyffmfvs.supabase.co';
  const email='solapath-owner-features-sdk-fixture@example.invalid', id='a54596bf-7248-4e60-a144-2312b631bfb0';
  const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const exp=Math.floor(Date.now()/1000)+3600;
  const token=[enc({alg:'HS256',typ:'JWT'}),enc({sub:id,exp,role:'authenticated',session_id:'b54596bf-7248-4e60-a144-2312b631bfb0'}),'synthetic_signature'].join('.');
  const user={id,email,aud:'authenticated',role:'authenticated',created_at:'2026-12-20T00:00:00Z',app_metadata:{solapath_fixture:'customer-device-qualification-v1'},user_metadata:{}};
  const calls=[];
  const scoped=customerFixtureFetchV2(origin,async req=>{
    const u=new URL(req.url);const body=req.method==='POST'||req.method==='PATCH'?await req.clone().json().catch(()=>null):null;
    calls.push({path:u.pathname,query:u.searchParams,method:req.method,body});
    if(u.pathname==='/auth/v1/token')return Response.json({user,access_token:token,token_type:'bearer',expires_in:3600,expires_at:exp,refresh_token:'synthetic_refresh'});
    if(u.pathname==='/auth/v1/user')return Response.json(user);
    if(u.pathname==='/auth/v1/logout')return new Response(null,{status:204});
    if(u.pathname==='/rest/v1/profiles')return Response.json(req.method==='PATCH'?{id,app_language:body.app_language}:[{id,app_language:'en'}]);
    if(u.pathname==='/rest/v1/ask_messages')return Response.json([{id,user_id:id}],{headers:{'content-range':'0-0/1'}});
    if(u.pathname.startsWith('/rest/v1/rpc/export_my_'))return Response.json({schema_version:1});
    throw Error('unexpected SDK request');
  },{fixtures:{[email]:id},families:{}});
  const client=createClient(origin,'sb_publishable_offline_fixture_only',{global:{fetch:scoped},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const login=await client.auth.signInWithPassword({email,password:'synthetic-password'});assert.equal(login.error,null);assert.equal(login.data.user.id,id);
  assert.equal((await client.auth.getUser()).data.user.id,id);
  assert.equal((await client.from('profiles').select('*').eq('id',id).maybeSingle()).data.id,id);
  const patch=await client.from('profiles').update({app_language:'es'}).eq('id',id).select('id,app_language').maybeSingle();assert.equal(patch.error,null);assert.equal(patch.data.app_language,'es');
  const rows=await client.from('ask_messages').select('id,user_id',{count:'exact'}).eq('user_id',id).order('id',{ascending:true}).range(0,99);assert.equal(rows.error,null);assert.equal(rows.count,1);assert.equal(rows.data[0].user_id,id);
  for(const route of ['push_records','billing_records','community_records','former_household_invitations','communication_preferences','communication_email_history']){
    const value=await client.rpc('export_my_'+route+'_v1',{});assert.equal(value.error,null);assert.equal(value.data.schema_version,1);
  }
  const before=calls.length;
  const denied=await client.rpc('export_my_billing_records_v1',{p_profile_id:'foreign'});assert.ok(denied.error);assert.equal(calls.length,before);
  assert.equal((await client.auth.signOut()).error,null);assert.equal(calls.at(-1).query.get('scope'),'local');
});
