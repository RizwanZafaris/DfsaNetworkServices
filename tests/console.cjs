// Run after cargo build. A fresh state directory, isolated operator and loopback test receiver are used.
const {chromium}=require("playwright");
const {spawn}=require("node:child_process");
const {once}=require("node:events");
const fs=require("node:fs"), os=require("node:os"), http=require("node:http"), path=require("node:path");
const assert=require("node:assert/strict");
async function exercise(){
 const state=fs.mkdtempSync(path.join(os.tmpdir(),"network-ui-"));
 let receiverCalls=0;
 const receiver=http.createServer((req,res)=>{
   assert.equal(req.url,"/test-events");
   assert.equal(req.method,"POST");
   receiverCalls++;
   res.setHeader("Content-Type","application/json");
   res.end(JSON.stringify({received:true,mode:"sandbox",processed:false}));
 });
 receiver.listen(0,"127.0.0.1");await once(receiver,"listening");
 const server=spawn(path.resolve("target/debug/dfsa-network-services"),[],{env:{PATH:process.env.PATH,NETWORK_STATE_DIR:state,NETWORK_PORT:"0",NETWORK_TEST_RECEIVER:"http://127.0.0.1:"+receiver.address().port+"/test-events"},stdio:["ignore","pipe","inherit"]});
 let browser;
 try{
    const [line]=await Promise.race([once(server.stdout,"data"),once(server,"exit").then(()=>{throw Error("Service failed to start")})]);
    const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined});
    const page=await browser.newPage();
    const issues=[];
    page.on('pageerror',e=>issues.push(e.message));
    page.on('console',m=>{if(m.type()==='error')issues.push(m.text())});
    const click=a=>page.locator('[data-action="'+a+'"]').first().click();
    const idle=()=>page.waitForFunction(()=>!document.querySelector('#app').inert);
    await page.goto(url);
    await click("guide");await click("enable");await idle();
    await page.locator("#scenario").selectOption("signature");await click("run");await idle();
    assert.match(await page.locator("pre").innerText(),/Rejected/);
    await page.locator("#scenario").selectOption("success");await click("run");await idle();
    assert.match(await page.locator("pre").innerText(),/Received/);
    assert.equal(receiverCalls,0);
    await click("nav:routes");await page.locator("#env").selectOption("sandbox");
    await click("save");await idle();await click("nav:play");await click("run");await idle();
    assert.equal(receiverCalls,1);assert.match(await page.locator("pre").innerText(),/Acknowledged/);
    await click("trace");assert.equal(await page.locator("tbody tr").count(),2);
    await click("nav:heart");await page.locator("#interval").selectOption("300");await click("schedule");await idle();
    await page.reload();await click("nav:heart");assert.equal(await page.locator("#interval").inputValue(),"300");
    assert.equal(await page.locator(".bars .up").count(),0);
    for(const width of [1440,1100,850,390,320]){
        await page.setViewportSize({width,height:900});
        for(const v of ["home","routes","play","heart","logs","lock"]){
           await click("nav:"+v);
           assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),v+" overflows at "+width);
        }
    }
    assert.deepEqual(issues,[]);
    console.log("Passed: local console, callback outcomes, isolated receiver, audit trace, schedule, six views at five widths.");
 }finally{
    if(browser)await browser.close();
    if(server.exitCode===null&&server.signalCode===null){const stopped=once(server,"exit");server.kill("SIGINT");await stopped}
    receiver.close();
    fs.rmSync(state,{recursive:true,force:true});
 }
}
exercise().catch(e=>{console.error(e);process.exitCode=1})
