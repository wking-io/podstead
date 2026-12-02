import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';

const browser=await chromium.launch({channel:'chrome',headless:true});

try{
const page=await browser.newPage();
await page.goto('http://127.0.0.1:4173/agent-head.html');

const frames=await page.evaluate(async()=>{
 const {renderRunningSink}=await import('/src/landing/artwork.js');
 const settings={tool:'carbon',seed:'REAPER-028',width:1,pressure:1,wobble:1.05,grain:1.35,textureScale:3,ink:'#38409c',paper:'transparent'};
 const frames=[];

 for(let i=0;i<12;i++){
  const c=document.createElement('canvas');renderRunningSink(c,settings,{scale:1,boilFrame:Math.floor(i/2)%3,boilAmount:1,motionFrame:i});
  const crop=document.createElement('canvas');crop.width=600;crop.height=420;
  const ctx=crop.getContext('2d');ctx.fillStyle='#151a33';ctx.fillRect(0,0,600,420);ctx.drawImage(c,330,395,220,154,0,0,600,420);
  frames.push(crop.toDataURL().split(',')[1]);
 }

 return frames;
});

for(const[i,data]of frames.entries()){await writeFile(`outputs/landing-motion/live/impact-${String(i).padStart(2,'0')}.png`,Buffer.from(data,'base64'));}
}finally{await browser.close()}
