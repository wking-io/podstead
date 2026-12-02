import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const output='outputs/agent-landing';

await mkdir(output,{recursive:true});

const browser=await chromium.launch({channel:'chrome',headless:true});

try {
 const page=await browser.newPage({reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));

 for(const [width,height,scheme] of [[1512,982,'light'],[390,844,'light'],[320,720,'dark']]) {
  await page.setViewportSize({width,height});await page.emulateMedia({colorScheme:scheme});
  await page.goto('http://127.0.0.1:5180/');
  await page.waitForSelector('.agent-art[data-ready="true"]');
  await page.screenshot({path:`${output}/landing-${width}.png`,fullPage:true});
 }

 await page.setViewportSize({width:1512,height:982});
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.waitForTimeout(4000);
 console.log('STATE', await page.locator('.agent-art').evaluate(c=>({...c.dataset})),errors);
 const before=await page.locator('.agent-art').evaluate(c=>({...c.dataset}));
 await page.mouse.move(1450,900);await page.waitForTimeout(1200);
 const after=await page.locator('.agent-art').evaluate(c=>({...c.dataset}));
 await writeFile(`${output}/initial-review.json`,JSON.stringify({before,after,errors},null,2));
 console.log({before,after,errors});
} finally {await browser.close()}
