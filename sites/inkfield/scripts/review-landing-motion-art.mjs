import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';

const browser=await chromium.launch({channel:'chrome',headless:true});

try {
 const page=await browser.newPage({reducedMotion:'reduce'});
 await page.goto('http://127.0.0.1:4173/agent-head.html');

 const images=await page.evaluate(async()=>{
  const {renderReaperSlash,renderRunningSink}=await import('/src/landing/artwork.js');
  const settings={tool:'carbon',seed:'REAPER-028',width:1,pressure:1,wobble:1.05,grain:1.35,textureScale:3,ink:'#161616',paper:'transparent'};
  const images={};

  for(const [name,render,phases] of [['reaper',renderReaperSlash,[0,.2,.3,.4,.6,1]],['water',renderRunningSink,[0,2,4,6,8,10]]]) {
   const sheet=document.createElement('canvas');sheet.width=1800;sheet.height=name==='reaper'?1500:1200;
   const ctx=sheet.getContext('2d');ctx.fillStyle='#f9f3e5';ctx.fillRect(0,0,sheet.width,sheet.height);
   phases.forEach((phase,i)=>{
    const c=document.createElement('canvas');render(c,settings,{scale:1,boilFrame:i%3,boilAmount:1,slashProgress:phase,motionFrame:phase});
    ctx.drawImage(c,i%3*600,Math.floor(i/3)*sheet.height/2,600,600*c.height/c.width);
   });
   images[name]=sheet.toDataURL().split(',')[1];
  }

  return images;
 });

 for(const[name,data]of Object.entries(images)){await writeFile(`outputs/landing-motion/${name}-frames.png`,Buffer.from(data,'base64'));}
}finally{await browser.close()}
