import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const origin='http://127.0.0.1:8123';
const server=spawn(process.execPath,['serve.js','8123'],{stdio:'inherit'});
let browser;
try{
  let ready=false;
  for(let i=0;i<60;i++){try{if((await fetch(origin)).ok){ready=true;break;}}catch{}await delay(200);}
  assert.ok(ready,'Local server did not start');
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.stack||e.message);});
  page.on('console',m=>{if(m.type()==='error'&&/\[finora\]/.test(m.text()))errors.push(m.text());});
  page.on('framenavigated',frame=>{if(frame===page.mainFrame())console.log('MAIN NAV',frame.url());});
  await page.goto(origin);
  await page.waitForFunction(()=>!!document.body);
  await page.locator('#profile-name').fill('QA Test');
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('button',{name:/Start empty/}).click();
  await page.locator('#shell').waitFor({state:'visible'}).catch(async error=>{console.error('Onboarding diagnostics',await page.evaluate(()=>({body:document.body?.innerText.slice(0,2000)||'',url:location.href,contentType:document.contentType,root:document.documentElement?.outerHTML.slice(0,800),readyState:document.readyState,shellHidden:document.querySelector('#shell')?.hidden,host:!!document.querySelector('#onboarding-host'),shellDisplay:document.querySelector('#shell')?getComputedStyle(document.querySelector('#shell')).display:null})),errors);throw error;});
  const navigate=async(route)=>{
    await page.evaluate(route=>{location.hash=route},route);
    await page.waitForFunction(route=>location.hash===route,route);
    await page.waitForFunction(()=>document.querySelector('#main h1')?.textContent?.length>0);
    await delay(150);
    assert.equal(await page.getByText('This screen could not be displayed',{exact:true}).count(),0);
  };
  for(const route of ['#/transactions','#/budgets','#/recurring','#/goals','#/analytics','#/accounts','#/planning','#/debts','#/settings']){
    await navigate(route);
    assert.equal(await page.locator('#main h1').count(),1);
  }
  console.log('PASS desktop navigation and all view renders');
  await navigate('#/accounts');
  const create=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Create account',exact:true})});
  await create.getByLabel('Account name',{exact:true}).fill('QA Wallet');
  await create.getByLabel('Opening balance',{exact:true}).fill('100');
  await create.getByRole('button',{name:'Create account',exact:true}).click();
  await page.getByRole('heading',{name:'QA Wallet',exact:true}).waitFor();
  console.log('PASS account creation');
  const transfer=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Record a transfer',exact:true})});
  await transfer.getByRole('combobox',{name:'From account',exact:true}).selectOption({label:'QA Wallet (USD)'});
  await transfer.getByRole('combobox',{name:'To account',exact:true}).selectOption({label:'Everyday account (USD)'});
  await transfer.getByLabel('Amount',{exact:true}).fill('20');
  await transfer.getByRole('button',{name:'Save transfer',exact:true}).click();
  await page.getByText('QA Wallet → Everyday account',{exact:true}).waitFor();
  await page.evaluate(async()=>{const {flush}=await import('/js/store.js');await flush();});
  await page.reload();
  await page.getByText('QA Wallet → Everyday account',{exact:true}).waitFor();
  console.log('PASS transfer and persistent reload');
  await page.setViewportSize({width:390,height:844});
  for(const route of ['#/','#/accounts','#/planning','#/debts','#/settings?panel=data']){
    await navigate(route);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Mobile horizontal overflow on '+route);
  }
  console.log('PASS mobile viewport and responsive pages');
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:20000});
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#shell').waitFor({state:'visible'});
  await navigate('#/accounts');
  await page.getByText('QA Wallet → Everyday account',{exact:true}).waitFor();
  console.log('PASS offline reload and local data access');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('4 browser smoke checks passed');
}finally{if(browser)await browser.close();server.kill();}
