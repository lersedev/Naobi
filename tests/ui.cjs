// Run from the repository root with Node.js. No host filesystem operations are mocked as successful moves.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
let calls = [],
  els = { "#brand": { src: "data:" } },
  window = { ipc: { postMessage: (s) => calls.push(JSON.parse(s)) } },
  document = {
    body: { classList: { toggle() {} } },
    documentElement: {},
    querySelectorAll: () => [],
    querySelector: (s) => {
      if (
        s === "canvas" ||
        (["#tree", "#find", "#list"].includes(s) &&
          !els.main.innerHTML.includes('id="' + s.slice(1) + '"'))
      )
        return null;
      return (els[s] ??= { showModal() {}, close() {} });
    },
  };
eval(
  ["lang", "app"]
    .map((k) => fs.readFileSync("ui/" + k + ".js", "utf8"))
    .join("\n") +
    `
function click(id){document.onclick({target:{closest:()=>({dataset:{id}})}})}
for(const k of Object.keys(languages)){
lang=k;receive('init',{root:'/demo',downloads:'/demo',options:{roots:['/demo'],excluded:[],cache:false},mac:true,disks:[{size:500,free:210,name:'Test',fs:'APFS'}]})
assert(storageCard({size:512,free:186.4,name:'<img>'}).includes('64%'))
assert(!storageCard({size:512,free:0,name:'<img>'}).includes('<img>'))
assert(storageCard({size:512,free:0}).includes('100%'))
assert(storageCard({size:512,free:512}).includes('>0%'))
assert(!storageCard({size:0,free:0}).includes('NaN'))
assert.equal(z.length,26);assert.equal(x.length,36);assert.equal(t.length,32)
click('quick');assert.equal(calls.at(-1).fast,true)
const reportData={checked:2,skipped:0,protected:0,items:[],bytes:150,hashed:0,elapsed_ms:17}
receive('results',{...reportData,fast:true})
assert.equal(page,'map');assert.equal(calls.at(-1).query.folder,'/demo')
receive('view',{folder:'/demo',folders:[['/demo/<img>',150,2]],types:{doc:150},count:2,bytes:150,largest:[[0,{path:'/demo/<img>/a',bytes:75,age:30}]]})
assert(!els['#tree'].innerHTML.includes('<img>'));click('down0');assert.equal(calls.at(-1).query.folder,'/demo/<img>')
click('all');assert(!els.main.innerHTML.includes('id="list"'))
click('scan');assert.equal(calls.at(-1).fast,false)
receive('results',{...reportData,protected:1,items:[{path:'<img>',keep:'original',kind:'dup',size:75,age:2}]})
assert(!els['#list'].innerHTML.includes('<img>'))
const previous=report
click('scan');click('cancel');assert.equal(calls.at(-1).cmd,'cancel')
receive('cancelled',null);assert.equal(report,previous);assert.equal(busy,'')
assert(els["#list"].innerHTML.includes("original"))
document.onchange({target:{type:'checkbox',value:'0',checked:true}})
assert.equal(els['#list button[data-id="bulk"]'].textContent,x[13]+" (1)")
click('bulk');assert.equal(selected.size,0)
assert.equal(basename('/tmp/other/abc.txt'),'abc.txt')
click('bulk');click('bulk');assert.equal(selected.size,0)
click('retain0');assert.equal(calls.at(-1).cmd,'retain')
receive('retained',[{path:'original',keep:'<img>',kind:'dup',size:75,age:2}])
click('bulk');click('dup');assert.equal(selected.size,1)
click('junk');assert(els.footer.innerHTML.includes(w[15]));click('dup')
const beforeFolder=calls.length
click('folder');assert.equal(calls.length,beforeFolder)
click('quick');assert.equal(selected.size,1)
const before=calls.length
click('review');click('back');assert.equal(calls.length,before)
click('review');click('confirm');assert.deepEqual(calls.at(-1),{cmd:'move',ids:[0]})
receive('moved',{moved:0,bytes:0,failed:['<img>'],changed:[]})
assert(!els.main.innerHTML.includes('<img>'))
for(const id of Object.keys(labels)){click(id);assert(!els.main.innerHTML.includes('undefined'))}
click('home');click('downloads');assert.deepEqual(calls.at(-1),{cmd:'source',which:'downloads'})
receive('results',reportData)
receive('root',{options:{roots:['/tmp/alt'],excluded:[],cache:false},readonly:true})
assert.equal(report,null);assert.equal(root,'/tmp/alt');assert.equal(selected.size,0)
}
console.log('10 locales passed')
`,
);
