import {defineConfig,loadEnv} from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({mode})=>{
  const env=loadEnv(mode,process.cwd(),'VITE_');
  if(mode!=='customer-sandbox'||env.VITE_SUPABASE_URL!=='https://axlfbhiedcrefyffmfvs.supabase.co'||
    !/^sb_publishable_[a-zA-Z0-9_-]{16,}$/.test(env.VITE_CUSTOMER_SANDBOX_PUBLIC_KEY??''))throw Error('customer_sandbox_configuration_required');
  return {base:'./',build:{outDir:'dist-customer-sandbox'},plugins:[react(),{
    name:'isolated-customer-sandbox',
    transformIndexHtml:{order:'pre' as const,handler(html:string){
      if(html.split('/src/main.tsx').length!==2) throw Error('unexpected_entry');
      return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
<meta name="theme-color" content="#0a0908"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src https://axlfbhiedcrefyffmfvs.supabase.co; base-uri 'none'; form-action 'none'"/>
<title>SOLAPATH · Apple Sandbox</title>
</head><body><div id="root"></div><script type="module" src="/src/customerSandboxMain.tsx"></script></body></html>`;
    }},
  },{
    name:'check-customer-sandbox',
    transformIndexHtml:{order:'post' as const,handler(html:string){
      return html.replace(/ crossorigin(="")?(?=[\s>])/gi,'');
    }},
    generateBundle(_options,bundle){
      const files=Object.values(bundle).flatMap(chunk=>chunk.type==='chunk'?Object.keys(chunk.modules):[]);
      if(!files.some(f=>f.endsWith('/src/customerSandboxMain.tsx'))||
         !files.some(f=>f.endsWith('/src/lib/customerSandbox.ts'))||
         files.some(f=>/\/src\/(?:App|main|lib\/(?:nativeInit|supabase|customerAppleSubscriptions|secureStorage|stagingFamilySandboxCheckout))\.tsx?$/.test(f)))
        throw Error('sandbox_module_isolation_failed');
    },
  }]};
});
