import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const out='outputs/landing-motion/live';

await mkdir(out,{recursive:true});

const browser=await chromium.launch({channel:'chrome',headless:true});

const findings=[];

try {
 for (const width of [1512,390,320]) {
  const context=await browser.newContext({viewport:{width,height:width===1512?982:844},reducedMotion:'no-preference'});
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:5180/');
  await page.waitForFunction(()=>document.querySelector('.reaper-art')?.dataset.slashState==='ready'&&document.querySelector('.sink-art')?.dataset.boilFrames==='12');
  const art=page.locator('.reaper-art');const trigger=page.locator('.reaper-trigger');
  await trigger.hover();
  await art.evaluate(async node=>{
   const action=node.getAnimations().find(a=>a.effect?.getTiming().duration===1000);

   if(!action){throw Error('No slash');}

action.pause();action.currentTime=340;
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  });

  for(const colorScheme of ['light','dark']){
   await page.emulateMedia({colorScheme});
   await page.screenshot({path:`${out}/${width}-${colorScheme}.png`,fullPage:true});
  }

  findings.push({width,errors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)});

  if(width===1512){
   for(let i=0;i<16;i++){
    await art.evaluate(async(node,i)=>{const a=node.getAnimations().find(a=>a.effect?.getTiming().duration===1000);a.currentTime=i/15*999;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));},i);
    await trigger.screenshot({path:`${out}/slash-${String(i).padStart(2,'0')}.png`});
   }

   const sink=page.locator('.sink-art');

   for(let i=0;i<12;i++){
    await sink.evaluate(async(node,i)=>{const a=node.getAnimations()[0];a.pause();a.currentTime=i/12*1000+1;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));},i);
    await sink.screenshot({path:`${out}/water-${String(i).padStart(2,'0')}.png`});
   }
  }

  await context.close();
 }

 await writeFile(`${out}/findings.json`,JSON.stringify(findings,null,2));
 console.log(JSON.stringify(findings));
}finally{await browser.close()}
