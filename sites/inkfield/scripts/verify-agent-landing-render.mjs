import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const browser = await chromium.launch({channel:'chrome',headless:true});

try {
 const page=await browser.newPage({reducedMotion:'reduce'});
 await page.goto('http://127.0.0.1:5180/');

 const result=await page.evaluate(async()=>{
  const {createLandingAgent}=await import('/vendor/inkfield/dist/index.js');
  const settings={tool:'carbon',seed:'REAPER-028',width:1,pressure:1,wobble:1.05,grain:1.35,textureScale:3,ink:'#A60079',paper:'transparent'};
  const art=document.createElement('canvas');
  const renderer=createLandingAgent(art,settings);
  const get=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  const checks=[];

  for(const [yaw,pitch,blink] of [[24,-12,0],[-38,30,0],[55,-35,1]]) {
   for(let frame=0;frame<3;frame++) {
    const start=performance.now();
    const layers=renderer.render(yaw,pitch,{blink,gazeX:0,gazeY:0},frame);
    const elapsed=performance.now()-start;
    const a=get(art), mask=get(layers.silhouette), front=get(layers.foreground), back=get(layers.text);
    let mismatch=0,overlap=0; let hash=2_166_136_261;

    for(let i=3;i<a.length;i+=4) {
     if(mask[i]===255) {if(a[i]!==front[i]){mismatch++;}

 if(back[i]>20){overlap++;}}

     hash=Math.imul(hash^a[i],16_777_619);
    }

    checks.push({yaw,pitch,blink,frame,elapsed,mismatch,overlap,hash:hash>>>0});
   }
  }

  const times=[];

  for(let i=0;i<24;i++) {const start=performance.now();renderer.render(24+i,-12+i/2,{blink:0,gazeX:0,gazeY:0},i%3);times.push(performance.now()-start);}

  times.sort((a,b)=>a-b);

  return {checks,motion:{median:times[12],p95:times[22]},cache:renderer.cachedTextFrames};
 });

 for(const check of result.checks){assert.equal(check.mismatch,0);assert.ok(check.overlap>100);}

 assert.equal(new Set(result.checks.slice(0,3).map(c=>c.hash)).size,3);
 assert.equal(result.cache,3);
 await writeFile('outputs/agent-landing/render-verification.json',JSON.stringify(result,null,2));
 console.log(JSON.stringify(result));
}finally{await browser.close()}
