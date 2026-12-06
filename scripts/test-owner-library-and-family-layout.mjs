import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const read=p=>fs.readFileSync(p,'utf8');
const js=ts.transpileModule(read('src/lib/ownerLibraryAccess.ts'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {libraryAccess,checkOwnerLibrary}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
test('only exact APP_OWNER with matching session before and after lookup',async()=>{
 for(const role of ['APP_ADMIN','PASTOR','CHURCH_ADMIN','ELDER','LEADER','MEMBER',null,'app_owner',{role:'APP_OWNER'}])assert.equal(await checkOwnerLibrary('a',async()=> 'a',async()=>role),false);
 assert.equal(await checkOwnerLibrary('a',async()=> 'a',async()=> 'APP_OWNER'),true);
 assert.equal(await checkOwnerLibrary('a',async()=> 'b',async()=> 'APP_OWNER'),false);
 let n=0;assert.equal(await checkOwnerLibrary('a',async()=> ++n===1?'a':'b',async()=> 'APP_OWNER'),false);
 assert.equal(await checkOwnerLibrary('a',async()=> 'a',async()=>{throw Error('offline');}),false);
});
test('loading, signed out, mismatched account and route fail closed',()=>{
 const grant={userId:'a',scope:'explore',allowed:true};
 assert.equal(libraryAccess('a','explore',grant),'allowed');
 assert.equal(libraryAccess('a','search',grant),'checking');
 assert.equal(libraryAccess('b','explore',grant),'checking');
 assert.equal(libraryAccess(null,'explore',grant),'denied');
 assert.equal(libraryAccess('a',null,grant),'denied');
 assert.equal(libraryAccess('a','explore',{...grant,allowed:false}),'denied');
});
test('all three menu entries, data loading and standalone route gated; guide no longer advertises hidden preview',()=>{
 const app=read('src/App.tsx'),you=read('src/screens/YouScreen.tsx'),guide=read('src/screens/AppGuideScreen.tsx');
 assert.match(you,/ownerLibraryAllowed \? \[\{ icon: Brain, label: t\('Theological Learning'\)/);
 assert.match(you,/\{ownerLibraryAllowed && \(<>[\s\S]*?t\('Theological Library'\)[\s\S]*?t\('Library Search'\)[\s\S]*?<\/>\)\}/);
 assert.ok(you.includes("if (subView === 'library' && ownerLibraryAllowed)"));
 assert.ok(you.includes("if (subView !== 'library' || !ownerLibraryAllowed)"));
 assert.ok(app.includes("if (ownerLibraryAccess !== 'allowed')"));
 assert.ok(app.includes("if (ownerLibraryAccess === 'allowed') setOverlay({ type: 'library_search' })"));
 assert.ok(!guide.includes('your theological library'));
 assert.ok(app.includes("<AskScreen")&&app.includes("<FamilyScreen")&&app.includes("<BibleScreen"));
});
test('Family subviews use constrained scroll areas and shared nav-safe clearance',()=>{
 for(const name of ['FamilyWalk','ChildAsked','FamilyJourney','Catechism','ParentGuide','FamilyPrayer','Family','EditFamilyMember']){
  const s=read('src/screens/'+name+'Screen.tsx');
  assert.ok(s.includes('h-[100dvh] min-h-0'),name+' constrained dynamic viewport overrides shared minimum height');
  assert.ok(s.includes('min-h-0 overflow-y-auto')||s.includes('flex-1 min-h-0 nav-safe-padding'),name+' constrained scrolling');
  assert.ok(s.includes('nav-safe-padding'),name+' navigation clearance');
 }
 const walk=read('src/screens/FamilyWalkScreen.tsx');
 assert.ok(walk.includes("phase === 'open' && !walkStarted ? 'nav-safe-padding' : 'pb-6'"));
 assert.equal((walk.match(/shrink-0 px-6 pt-3 nav-safe-padding/g)||[]).length,2);
 assert.ok(walk.includes('aria-expanded={showParentPrep}'));
 assert.ok(walk.includes('id="family-parent-prep"'));
 assert.ok(walk.includes("t('One Thing to Emphasize')"));
 assert.ok(read('src/index.css').includes('112px + env(safe-area-inset-bottom'));
});
