// Standalone local check. Requires playwright-core and Chromium on the test host.
// Use the verified simulator web payload, never a URL or an existing browser profile.
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve, sep} from 'node:path';
import assert from 'node:assert/strict';

const {chromium} = createRequire(import.meta.url)('playwright-core');
assert.equal(process.argv.length,3,'supply the offline web directory');
const root = resolve(process.argv[2]);
execFileSync(process.execPath,['scripts/verify-deletion-recovery-bundle.mjs','--verify',root],{stdio:'inherit'});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_BIN,headless:true});
const origin = 'https://simulator.invalid';
async function check(es) {
  const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const errors = [];
  const events = [];
  try {
    await context.route('**/*',async route=>{
      const r=route.request(), url = new URL(r.url());
      const path = resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
      if (url.origin!==origin || r.method()!=='GET' || !path.startsWith(root+sep)) {
        errors.push('unexpected browser request');
        return route.abort();
      }
      // Match an ordinary file server for a missing auxiliary asset, including
      // the historical /vite.svg favicon. Never fall through to a network load.
      if (!existsSync(path)) {
        if (!['/vite.svg','/favicon.ico'].includes(url.pathname)) errors.push('missing local asset '+url.pathname);
        return route.fulfill({status:404,body:''});
      }
      await route.fulfill({path});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(25000);
    page.on('pageerror',err=>errors.push(err.message.slice(0,130)));
    await page.exposeFunction('recordRequest', (method,path)=>events.push([method,path]));
    await page.addInitScript(()=>{
      const user = {id:'75000000-0000-4000-8000-000000000001',email:'synthetic@example.invalid',
        aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
      const token = 'offline-fixture';
      if (!sessionStorage.seeded) {
        localStorage.setItem('solapath_auth_sb-recovery-auth-token',JSON.stringify({
          access_token:token,token_type:'bearer',refresh_token:'offline-refresh',
          expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user,
        }));
        sessionStorage.seeded='true';
      }
      // Do not intercept component code, routing or the Supabase SDK. Only its
      // boundary with the synthetic service is simulated, including a lost Auth step.
      const assets = window.fetch.bind(window);
      window.fetch = async (input,init)=>{
        const request = new Request(input,init);
        const url = new URL(request.url);
        if (url.origin===location.origin) return assets(request);
        const path=url.pathname;
        await window.recordRequest(request.method,path);
        if(url.origin!=='https://recovery.invalid' || request.headers.get('authorization')!=='Bearer '+token)
          return Response.json({error:'denied'},{status:403});
        if(request.method==='GET' && path==='/rest/v1/profiles') return Response.json([]);
        // Startup also checks advisory activity and walk badges. The isolated
        // client has no grants on those resources. Recovery must still work.
        if(request.method==='GET' && ['/rest/v1/activity_notifications','/rest/v1/walks'].includes(path))
          return Response.json({code:'42501',message:'access denied'},{status:403});
        if(request.method==='GET' && path==='/auth/v1/user') return Response.json(user);
        if(request.method==='POST' && path==='/functions/v1/delete-account') {
          if(!sessionStorage.failed) {
            sessionStorage.failed='1';
            return Response.json({error:'deletion_failed',step:'auth'},{status:500});
          }
          return Response.json({ok:true});
        }
        if(request.method==='POST' && path==='/auth/v1/logout') return new Response(null,{status:204});
        return Response.json({error:'unexpected route'},{status:400});
      };
    });
    const button = label=>page.getByRole('button',{name:label,exact:true});
    const count = path=>events.filter(e=>e[1]===path).length;
    const deletion = '/functions/v1/delete-account';
    const action = es?'Eliminar mi cuenta':'Delete My Account';
    const word = es?'ELIMINAR':'DELETE';
    const field = page.locator('#account-deletion-confirmation');
    async function open() {
      await page.locator('summary').waitFor();
      await button(es?'Español':'English').click();
      await page.getByText(es?'Opciones de cuenta':'Account options',{exact:true}).click();
      await button(action).click();
      await button(es?'Entiendo, continuar':'I Understand, Continue').click();
      assert.equal(await field.inputValue(),'');
      assert.ok(await button(action).isDisabled());
    }
    try {
      await page.goto(origin);
      await open();
      await field.fill(es?'DELETE':'ELIMINAR');
      assert.ok(await button(action).isDisabled());
      await button(es?'Cancelar':'Cancel').click();
      assert.equal(count(deletion),0);
      await button(es?'Entiendo, continuar':'I Understand, Continue').click();
      assert.equal(await field.inputValue(),'');
      await field.fill(word);
      await button(action).click();
      await page.getByRole('alert').filter({hasText:es?'Se eliminó tu perfil':'Your profile was removed'}).waitFor();
      assert.equal(await field.inputValue(),'');
      assert.ok(await button(action).isDisabled());
      assert.equal(count(deletion),1);
      await page.reload();
      await open();
      assert.equal(count(deletion),1);
      await field.fill(word);
      await Promise.all([page.waitForEvent('domcontentloaded'),button(action).click()]);
      assert.equal(count(deletion),2);
      assert.equal(count('/auth/v1/logout'),1);
      assert.ok(count('/rest/v1/profiles')>=2);
      assert.equal(await page.evaluate(()=>localStorage.getItem('solapath_auth_sb-recovery-auth-token')),null);
      for(const [method,path] of events) {
        assert.ok(['GET /rest/v1/profiles','GET /rest/v1/activity_notifications','GET /rest/v1/walks',
          'GET /auth/v1/user','POST /functions/v1/delete-account','POST /auth/v1/logout'].includes(method+' '+path));
      }
      assert.deepEqual(errors,[]);
      console.log(es?'Spanish':'English','mobile web cancellation, interrupted deletion, relaunch, explicit retry and sign-out passed');
    } catch (e) {
      console.error({es,events,errors,screen:(await page.locator('body').innerText()).slice(0,260)});
      throw e;
    }
  } finally { await context.close(); }
}
try {
  await Promise.all([check(false),check(true)]);
} finally { await browser.close(); }
