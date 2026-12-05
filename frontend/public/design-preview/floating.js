import { assets, events } from './assets.js'

const $ = s => document.querySelector(s)
const groups = {'Repositories':['repo'],'Web, apps & APIs':['web','api','app'],'Cloud & network':['cloud','gateway'],'IoT & automotive':[]}
let selected=null, tab='', mode='List'
const visible=()=>assets.filter(a=>!groups[$('#group').value] || groups[$('#group').value].includes(a.id))
const current=()=>assets.find(a=>a.id===selected)
const scope=()=>current()?.name || $('#group').value
const scoped=()=>selected?[current()]:visible()
const issues=()=>scoped().filter(a=>a.tone==='warning')
const history=new Map()
const row=a=>`<button class="row" data-pick="${a.id}"><span class="glyph">${a.glyph}</span><strong>${a.name}<small>${a.type}</small></strong><span class="badge ${a.tone}">${a.status}</span><span class="meta">${a.visibility}</span><span aria-hidden="true">›</span></button>`
function drawer(){
 if(!tab)return ''
 const list=scoped(), flagged=issues()
 let body=''
 if(tab==='Findings')body=flagged.length?flagged.map(a=>`<h3>${a.headline}</h3><p>${a.detail}</p><button class="action" data-inspect="${a.id}">Investigate · ${a.name} →</button>`).join(''):'<p>No open findings in this sample scope.</p>'
 if(tab==='Logs')body=list.map(a=>`<h3>${events[a.id][0]} UTC · ${events[a.id][2]}</h3><p>${a.name} / ${events[a.id][1]} — ${events[a.id][3]}</p>`).join('')
 if(tab==='Watch')body=list.length?list.map(a=>`<p><strong>${a.name}</strong> · ${a.visibility}<br>${a.evidence} · ${a.age}</p>`).join(''):'<p>No connected feeds in this workspace.</p>'
 if(['Plans','Exercises','Results'].includes(tab)){
 const worker=list.some(a=>a.id==='app')
 body=worker?({Plans:'Weekly logging readiness check for Payments worker. Owner: Payments team. Next rehearsal: 16:00 UTC.',Exercises:'Isolated staging rehearsal: a synthetic missed heartbeat is used to check alert delivery to a test channel.',Results:'Previous sample rehearsal: detection confirmed. Delivery to the test channel still needs verification.'})[tab]:'No '+tab.toLowerCase()+' recorded for this scope.'
 body='<p>'+body+'</p>'
 }
 return `<section class="panel"><div class="chathead"><span class="over">${['Plans','Exercises','Results'].includes(tab)?'Offensive':'Defense'} / ${scope()}</span><button data-dismiss aria-label="Close panel">×</button></div><h2>${tab}</h2>${body}</section>`
}
function draw(){
 const a=current(), list=visible()
 $('#scope').textContent=scope()
 $('#answer').textContent=history.get(scope()) || 'Ask about the condition, evidence, or recovery status for '+scope()+'.'
 document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)))
 $('#stage').innerHTML=a?`<button class="back" data-return>← ${$('#group').value}</button><h1>${a.name}</h1><p class="sub">${a.type} · ${a.environment} · ${a.owner}</p>`+ (tab?drawer():`<section class="panel"><span class="over">${a.status}</span><h2>${a.headline}</h2><p>${a.detail}</p><p>Evidence · ${a.evidence}</p><button class="action" data-log>Inspect evidence →</button></section>`):
 `<div class="over">Atlas Systems / Asset workspace</div><h1>${$('#group').value==='All assets'?'Company assets':scope()}</h1><p class="sub">${list.length} assets · ${issues().length} need attention · ${list.filter(a=>a.visibility==='Feed delayed').length} delayed feeds</p>`+(tab?drawer():`<div class="bar"><h2>Asset landscape</h2><div class="mode">${['List','Map'].map(m=>`<button data-mode="${m}" aria-pressed="${mode===m}">${m}</button>`).join('')}</div></div>`+(list.length?(mode==='List'?`<div class="list">${list.map(row).join('')}</div>`:`<section class="panel"><span class="over">Sample service relationships</span>${[['Customer experience',['repo','web','api']],['Payment processing',['app','cloud']],['Corporate connectivity',['gateway']]].map(([name,ids])=>{const members=list.filter(a=>ids.includes(a.id));return members.length?`<h3>${name}</h3><div class="map">${members.map(a=>`<button data-pick="${a.id}">${a.name}<small>${a.type} · ${a.status}</small></button>`).join('')}</div>`:''}).join('')}</section>`):'<section class="panel"><h2>No connected assets yet</h2><p>This workspace is reserved for future device and vehicle coverage.</p></section>'))
}
function reset(){selected=null;tab='';draw()}
$('#group').onchange=reset
$('#home').onclick=()=>{$('#group').value='All assets';reset()}
document.onclick=e=>{
 const b=e.target.closest('button');if(!b)return
 if(b.dataset.pick){selected=b.dataset.pick;tab='';draw()}
 if(b.dataset.inspect){selected=b.dataset.inspect;tab='Logs';draw()}
 if(b.hasAttribute('data-return'))reset()
 if(b.dataset.mode){mode=b.dataset.mode;draw()}
 if(b.dataset.tab){tab=tab===b.dataset.tab?'':b.dataset.tab;draw()}
 if(b.hasAttribute('data-log')){tab='Logs';draw()}
 if(b.hasAttribute('data-dismiss')){tab='';draw()}
}
function chat(open){$('#chat').hidden=!open;$('#ask').setAttribute('aria-expanded',String(open));if(open)$('input').focus();else $('#ask').focus()}
$('#ask').onclick=()=>chat($('#chat').hidden)
$('#closechat').onclick=()=>chat(false)
function reply(q){
 const a=current()
 let msg
 if(!/fix|resolv|recover|status|evidence|why|happen|cause|issue|attention|what|asset/i.test(q))msg='This demo can summarize recorded issues, evidence and verification. Try “What needs attention?”'
 else if(!a)msg=issues().length?'Open items: '+issues().map(x=>x.name+' — '+x.headline).join('. ')+'. Select an asset to inspect its evidence.':'No open findings recorded in this sample workspace.'
 else if(/fix|resolv|recover/i.test(q))msg=a.tone==='warning'?'Still open. No verified recovery is recorded. Source: '+a.evidence+'.':'No verified fix is recorded here. Latest condition: '+a.status+'.'
 else msg=a.detail+' Source: '+a.evidence+'.'
 history.set(scope(),msg);$('#answer').textContent=msg
}
$('form').onsubmit=e=>{e.preventDefault();reply($('input').value);$('input').value=''}
$('#fixed').onclick=()=>reply('fixed')
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('#chat').hidden)chat(false);else if(tab){tab='';draw()}}})
draw()
