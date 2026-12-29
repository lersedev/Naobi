const $=s=>document.querySelector(s)
let lang='ru'
try{lang=localStorage.language||lang}catch{}
let page=0,root='',disks=[],mac=true,busy='',report=null,notice='',selected=new Set(),t
const paths=[
'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
'M10 3Q10 12 2 13Q10 14 10 22Q11 14 19 13Q11 12 10 3Z M19 2v6M16 5h6',
'M9 8h10q2 0 2 2v9q0 2-2 2H10q-2 0-2-2v-9q0-2 2-2M15 5V4q0-2-2-2H5Q3 2 3 4v10q0 2 2 2',
'M3 13l3-9h12l3 9v5q0 2-2 2H5q-2 0-2-2zM3 13h18M7 16.5h.1M11 16.5h.1',
'M20 10a8 8 0 1 0-1 7M20 4v6h-6',
'M6 18L18 6M7 6h11v11',
'M12 2l9 4v5q0 7-9 11Q3 18 3 11V6zM8 12l3 3 5-6',
'M3 8Q17-6 20 6T5 20Q-3 15 14 7Q25 3 18 14L8 20']
const icon=i=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[i]}"/></svg>`
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function size(n,large=false){
 let i=Math.min(4,Math.max(0,Math.floor(Math.log10(n||1)/3)))
 let val=(n/1000**i).toLocaleString(lang,{maximumFractionDigits:1})
 return val+' <span>'+['B','KB','MB','GB','TB'][i]+'</span>'
}
function post(cmd,data={}){window.ipc.postMessage(JSON.stringify({cmd,...data}))}
function receive(key,d){
 if(key==='init'){({root,disks,mac}=d)}
 if(key==='root'){root=d;reset()}
 if(key==='results'){report=busy==='cancel'?null:d;busy=''}
 if(key==='moved'){notice=t[21]+' '+d+' / '+selected.size;busy='';selected.clear();report=null;post('init')}
 if(['blocked','error'].includes(key)){busy='';notice=t[key==='blocked'?25:26]}
 render()
}
function reset(){report=null;selected.clear();notice=''}
function go(n){if(!busy){page=n;reset();render();$('main').scrollTop=0}}
function render(){
 t=strings[Object.keys(languages).indexOf(lang)]||strings[0]
 document.documentElement.lang=lang
 $('aside').innerHTML='<div class="logo"><i>'+icon(7)+'</i>Luma</div>'+[0,1,2,3].map(i=>`<button data-go="${i}" class="${page===i?'active':''}" ${busy?'disabled':''}>${icon(i)}${t[i]}</button>`).join('')+`<div class="bottom"><select aria-label="Language" ${busy?'disabled':''}>${Object.entries(languages).map(([k,v])=>`<option value="${k}" ${k===lang?'selected':''}>${v}</option>`).join('')}</select><small>${icon(6)}${t[29]}</small></div>`
 let d=disks[0]
 let html=`<header><h1>${t[page]}</h1>${page===0||page===3?`<button id="refresh" title="${t[28]}">${icon(4)}</button>`:''}</header>`
 if(page===0){
 html+=d?`<section class="hero"><canvas></canvas><div class="name">${icon(3)}${esc(d.name||d.mount)}</div><div class="gap badge">${t[4]}</div><strong>${size(d.free)}</strong><div class="stats"><b>${t[5]} · ${size(d.size-d.free)}</b><b>${t[6]} · ${size(d.size)}</b></div></section>`:`<section>${t[26]}</section>`
 html+='<h2>'+t[7]+'</h2><div class="grid">'+[1,2].map(i=>`<button class="card" data-go="${i}"><div class="row"><i class="tile ${i===2?'purple':''}">${icon(i)}</i>${icon(5)}</div><h3>${t[i]}</h3><p>${t[i+7]}</p></button>`).join('')+'</div>'
 }else if(page===3){
 html+=disks.map(x=>`<section><h3>${esc(x.name||x.mount)}</h3><p class="path">${esc(x.mount)} · ${esc(x.fs)} · ${t[4]} ${size(x.free)} / ${size(x.size)}</p><progress value="${x.size-x.free}" max="${x.size}"></progress></section>`).join('')+`<section><h3>${t[22]}</h3><p>${t[23]}</p><div class="row">${mac?'APFS · exFAT · FAT':'NTFS · exFAT · FAT32'}<button class="primary" id="utility">${t[24]}${icon(5)}</button></div></section>`
 }else{
 html+=`<section><h3 class="path">${esc(root||t[11])}</h3><p>${t[page+7]}</p><div class="row">${busy? t[busy==='move'?30:12]+(busy==='scan'?`<button id="cancel">${t[13]}</button>`:''):`<button class="light" id="folder">${t[11]}</button><button id="scan" class="primary" ${root?'':'disabled'}>${icon(page)}${t[10]}</button>`}</div></section>`
 if(report&&!busy){
 html+=`<section><p>${t[16]} ${report.checked} · ${t[17]} ${report.skipped} ${report.limited?t[27]:''}</p>`+(report.items.map((x,i)=>`<label><input type="checkbox" value="${i}" ${selected.has(i)?'checked':''}><div class="path">${esc(x.path)}${x.keep?`<small>${t[15]} · ${esc(x.keep)}</small>`:''}</div>${size(x.size)}</label>`).join('')||t[18])+'</section>'+(report.items.length?'<footer></footer>':'')
 }
 }
 $('main').innerHTML=html+(notice?`<section class="gap" role="status">${notice}</section>`:'')
 if($('canvas'))ring(1-d.free/d.size)
 footer()
}
function summary(){return t[19]+' '+selected.size+' · '+size([...selected].reduce((a,i)=>a+report.items[i].size,0))}
function footer(){if($('footer'))$('footer').innerHTML=summary()+`<button class="primary" id="review" ${selected.size?'':'disabled'}>${t[14]}</button>`}
document.onchange=e=>{
 let x=e.target
 if(x.tagName==='SELECT'){lang=x.value;try{localStorage.language=lang}catch{}notice='';render()}
 if(x.type==='checkbox'){selected[x.checked?'add':'delete'](+x.value);footer()}
}
document.onclick=e=>{
 let b=e.target.closest('button');if(!b)return
 if(b.dataset.go)return go(+b.dataset.go)
 switch(b.id){
 case 'refresh':post('init');break
 case 'folder':case 'utility':post(b.id);break
 case 'scan':reset();busy='scan';render();post('scan',{dup:page===2});break
 case 'cancel':busy='cancel';post('cancel');render();break
 case 'review':$('dialog').innerHTML=`<h3>${summary()}</h3><p>${t[20]}</p><div class="row"><button id="back">${t[13]}</button><button id="confirm" class="primary">${t[14]}</button></div>`;$('dialog').showModal();break
 case 'back':$('dialog').close();break
 case 'confirm':$('dialog').close();busy='move';render();post('move',{ids:[...selected]});break
 }
}
function ring(ratio){
 const c=$('canvas'),g=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight
 c.width=w*2;c.height=h*2;g.scale(2,2)
 for(let j=0;j<38;j++){
 g.beginPath();g.moveTo(w*.23,h+30+j*3);g.bezierCurveTo(w*.58,h*.28+j*5,w*.69,h*1.32-j*6,w+10,h*.17+j*3);g.strokeStyle='#ffffff52';g.lineWidth=.75;g.stroke()
 }
 g.translate(w*.755,h*.5);let scale=Math.min(h/250,w/680);g.scale(scale,scale)
 let a=g.createRadialGradient(0,0,2,0,0,98);a.addColorStop(0,'#5d57ec66');a.addColorStop(1,'#5d57ec00')
 g.save();g.translate(0,100);g.scale(1,.13);g.fillStyle=a;g.fillRect(-100,-100,200,200);g.restore()
 g.rotate(-Math.PI/2)
 let arc=(radius,width,start,end,color)=>{g.strokeStyle=color;g.lineWidth=width;g.beginPath();g.arc(0,0,radius,start,end);g.stroke()}
 let full=Math.PI*2
 g.shadowBlur=30;g.shadowColor='#5150da44';g.shadowOffsetY=14
 arc(81,44,0,full,'#effbffaa');g.shadowColor='transparent'
 arc(103,1,0,full,'white');arc(59,1,0,full,'white')
 let color=g.createConicGradient(0,0,0)
 ;['#24dbff','#1b9dff','#3454ff','#7547ff','#b885ff','#3eeaff'].forEach((v,i)=>color.addColorStop(i/5,v))
 g.lineCap='round'
 if(ratio>0)arc(81,43,0,full*ratio,color)
 for(let j=-21;j<=21;j++){
 let alpha=.5*Math.exp(-(((j-13)/5)**2))+.28*Math.exp(-(((j+17)/3)**2))
 arc(81+j,1.3,0,full,'rgba(255,255,255,'+alpha+')')
 }
 g.rotate(Math.PI/2);g.textAlign='center';g.fillStyle='#192e65';g.font='800 31px Manrope, sans-serif';g.fillText(Math.round(100*ratio)+'%',0,6);g.font='600 11px Manrope, sans-serif';g.fillText(t[5],0,25)
}
onresize=()=>{if($('canvas'))ring(1-disks[0].free/disks[0].size)}
render();post('init')
