import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-gpu-sandbox','--enable-unsafe-swiftshader']});
const url='https://byh-playground.github.io/bloom-numori/?debug=1&seed=193';
const errors=[];
const open=async (context, xp, stage)=>{
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url,{waitUntil:'domcontentloaded'});
 assert.equal(await page.evaluate(()=>globalThis.NumoriVersion),'0.25.4');
 await page.evaluate(xp=>localStorage.setItem('numori.campaign.progress.v3',JSON.stringify({xp,cleared:[]})),xp);
 await page.locator('#titleScreen [data-act="campaign"]').click();
 await page.locator('#modal [data-stage="'+stage+'"]').click();
 await page.locator('#gameScreen:not([hidden]) .kids-editor').waitFor();
 return page;
};
try{
 for(const [stage,width,height] of [[1,320,700],[10,390,844],[11,780,360],[20,320,700],[20,780,360],[20,1440,900]]){
  const context=await browser.newContext({viewport:{width,height},isMobile:width<1000,hasTouch:width<1000,serviceWorkers:'block',deviceScaleFactor:1});
  const page=await open(context,3000,stage);
  const layout=await page.evaluate(()=>{
   const doc=globalThis.document;
   const bounds=(selector)=>{const n=doc.querySelector(selector);const r=n?.getBoundingClientRect();return r&&[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),Math.round(r.right),Math.round(r.bottom)]};
   const visible=(selector)=>{const n=doc.querySelector(selector);return n&&n.getBoundingClientRect().width>0};
   const editor=doc.querySelector('.kids-editor'),equation=doc.querySelector('.ki-equation');
   return {stage:globalThis.Numori.learning.stage,viewport:[globalThis.innerWidth,globalThis.innerHeight],equation:bounds('.ki-equation'),slots:[bounds('[data-slot="0"]'),bounds('[data-slot="1"]')],launch:bounds('.ki-produce'),key:bounds('.ki-numbers button'),field:bounds('.field'),scroll:[editor.scrollWidth,editor.clientWidth,equation.scrollWidth,equation.clientWidth],toast:visible('.ki-stage-toast'),op:editor.dataset.op};
  });
  console.log('QA_LAYOUT '+JSON.stringify({stage,width,height,...layout}));
  if(width<500||height<400){
   const jpeg=await page.screenshot({type:'jpeg',quality:48,animations:'disabled'});
   console.log('QA_JPEG '+stage+'-'+width+'x'+height+' '+jpeg.toString('base64'));
  }
  await context.close();
 }
 // Existing profile is a single snapshot; verify whether concurrent tabs lose progress.
 const ctx=await browser.newContext({viewport:{width:780,height:360},serviceWorkers:'block'});
 const a=await open(ctx,0,1);
 const b=await open(ctx,0,1);
 const award=async(page,count,tower)=>page.evaluate(({count,tower})=>{
   const game=globalThis.Numori;const battle=game.battle;
   if(count){battle.spawn(1,'archer',count);for(const u of battle.units.filter(u=>u.side===1&&u.hp>0))battle.damage(u,battle.bases[0],1e6,0);}
   if(tower)battle.damage(battle.towers[1].bridge,battle.bases[0],1e6,0);
   game.advance(1);
   globalThis.dispatchEvent(new globalThis.Event('pagehide'));
   return {earned:game.learning.earned.total,saved:JSON.parse(localStorage.getItem('numori.campaign.progress.v3')).xp};
 },{count,tower});
 const first=await award(a,11,false);
 const second=await award(b,0,true);
 console.log('QA_CONCURRENT_XP '+JSON.stringify({first,second,expected:first.earned+second.earned,stored:second.saved}));
 await ctx.close();
 assert.deepEqual(errors,[]);
 console.log('QA_LIVE_PASS');
}finally{await browser.close();}
