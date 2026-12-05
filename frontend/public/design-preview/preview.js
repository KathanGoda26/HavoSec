import { renderCase } from './case.js'

import { assets, events } from './assets.js'
const state = { filter: 'all', selected: 'api', watch: 'events', rehearsal: false }
const root = document.querySelector('#view')
const labels = {overview:'Asset overview', case:'Investigation', watch:'Watch', validation:'Security validation'}
const asset = () => assets.find(a => a.id === state.selected)
const byView = view => Object.hasOwn(labels, view) ? view : 'overview'
function go(view) {
  const target = byView(view)
  if (location.hash !== '#' + target) location.hash = target
  else render()
}
const mast = (section, title, description) => `<header class="masthead"><div class="eyebrow">${section}</div><h1>${title}</h1><p class="subtitle">${description}</p></header>`
const badge = a => `<span class="badge ${a.tone}">${a.status}</span>`
const count = id => assets.filter(a => match(a,id)).length
function match(a, filter) { return filter === 'all' || (filter === 'attention' ? a.tone === 'warning' : a.visibility === 'Feed delayed') }
function signalMap() {
  const nodes = [[16,29],[50,18],[84,29],[16,74],[50,85],[84,74]]
  return `<section class="signal-map" aria-label="Interactive asset map" data-paused="${!!state.paused}">
    <div class="map-heading"><strong>Signal map</strong><button data-motion aria-pressed="${!!state.paused}">${state.paused?'Resume motion':'Pause motion'}</button></div>
    <div class="map-field"><svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">${assets.map((a,i)=>`<path class="${a.id===state.selected?'chosen':''}" d="M50 50 L${nodes[i][0]} ${nodes[i][1]}"/>`).join('')}</svg>
    <img class="map-core" src="../havosec-mark.svg" alt="HavoSec">
    ${assets.map((a,i)=>`<button class="map-node" data-map-id="${a.id}" aria-label="Inspect ${a.name}" aria-pressed="${a.id===state.selected}" style="left:${nodes[i][0]}%;top:${nodes[i][1]}%"><i class="${a.tone}"></i>${a.name}</button>`).join('')}</div></section>`
} 
function overview() {
  const a = asset()
  const rows = assets.filter(item => match(item, state.filter)).map(item => `
    <tr data-id="${item.id}" data-selected="${item.id === a.id}"><th scope="row"><button class="asset-name" aria-pressed="${item.id === a.id}"><span class="asset-glyph" aria-hidden="true">${item.glyph}</span><span>${item.name}<small>${item.type}</small></span></button></th><td>${badge(item)}</td>
    <td><span class="signal"><i class="dot ${item.visibility === 'Feed delayed' ? 'amber' : item.visibility === 'Snapshot' ? 'grey' : ''}"></i>${item.visibility}</span><small class="last-seen">${item.age}</small></td></tr>`).join('')
  root.innerHTML = mast('Defense workspace', 'Asset overview', 'Review asset health, evidence coverage, and the work that needs your team.') + `
    ${signalMap()}<div class="workspace">
    <section class="inventory"><div class="panel-heading"><h2>Asset register</h2><span class="section-label">06 assets</span></div>
    <div class="filters" aria-label="Asset filters">${[['all','All assets'],['attention','Needs attention'],['gap','Visibility gap']].map(([id,title])=>`<button data-filter="${id}" aria-pressed="${state.filter===id}">${title} <span>${count(id)}</span></button>`).join('')}</div>
    <div class="table-scroll"><table class="asset-table"><thead><tr><th>Asset</th><th>Condition</th><th>Visibility</th></tr></thead><tbody>${rows}</tbody></table></div></section>
    <aside class="inspector" aria-label="Selected asset"><div class="kicker">Selected asset <span class="rail-index">${String(assets.indexOf(a)+1).padStart(2,'0')} / 06</span></div>
    <h2>${a.name}</h2>${badge(a)}<div class="inspector-story"><h3>${a.headline}</h3><p>${a.detail}</p></div>
    ${a.id === 'api' ? `<figure class="response-chart"><figcaption><span>401 response rate</span><strong>8.4%</strong></figcaption><svg viewBox="0 0 300 59" preserveAspectRatio="none" role="img" aria-label="Illustrative gateway trend rising from the 0.7% baseline to 8.4%"><path d="M0 49H300 M0 27H300 M0 5H300" fill="none" stroke="#888098" opacity=".2"/><path d="M0 49L18 49L34 47L51 49L68 48L86 49L104 47L121 48L138 46L154 47L170 45L186 46L201 41L217 39L232 24L246 29L262 18L277 20L288 12L300 9V59H0Z" fill="#ac99ff" opacity=".13"/><path d="M0 49L18 49L34 47L51 49L68 48L86 49L104 47L121 48L138 46L154 47L170 45L186 46L201 41L217 39L232 24L246 29L262 18L277 20L288 12L300 9" fill="none" stroke="#c2b0ff" stroke-width="2.6"/></svg><div><span>09:42 · Release</span><span>09:51 UTC</span></div></figure>` : ''}
    <dl class="facts"><dt>Owner</dt><dd>${a.owner}</dd><dt>Environment</dt><dd>${a.environment}</dd><dt>Evidence</dt><dd>${a.evidence}</dd><dt>Readiness</dt><dd>${a.readiness}</dd></dl>
    <button class="primary" data-open>${a.action} <span aria-hidden="true">↗</span></button></aside></div>
    <section class="activity-strip"><span class="section-label">Latest from Watch</span><strong>Cloud audit feed delayed</strong><span class="muted">Payments cloud</span><button class="text-button" data-feed>Inspect feed →</button></section>`
  root.querySelector('[data-motion]').onclick = () => { state.paused=!state.paused; overview();root.querySelector('[data-motion]').focus() }
  root.querySelectorAll('[data-map-id]').forEach(b=>b.onclick=()=>{
    state.selected=b.dataset.mapId
    if(!match(asset(),state.filter))state.filter='all'
    overview()
    root.querySelector('[data-map-id="'+state.selected+'"]').focus()
    root.querySelector('.inspector').scrollIntoView({block:'nearest'})
  })
  root.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => {
    state.filter = b.dataset.filter
    if (!match(asset(),state.filter)) state.selected = assets.find(a=>match(a,state.filter)).id
    overview(); root.querySelector('[data-filter="'+state.filter+'"]').focus()
  })
  root.querySelectorAll('[data-id]').forEach(row => row.onclick = () => {
    state.selected = row.dataset.id; overview();root.querySelector('[data-id="'+state.selected+'"] button').focus()
  })
  root.querySelector('[data-open]').onclick = () => {state.watch='events'; go(a.route)}
  root.querySelector('[data-feed]').onclick = () => {state.selected='cloud';state.watch='events';go('watch')}
}
function watch() {
  const intel = state.watch === 'intel'
  root.innerHTML = mast('Defense workspace','Watch','Inspect telemetry, feed health, and the relevance of threat intelligence to your assets.')+`
    <div class="filters"><button data-channel="events" aria-pressed="${!intel}">Asset events</button><button data-channel="intel" aria-pressed="${intel}">Intelligence</button></div>
    ${intel ? `<section class="validation-panel"><div class="section-label">Illustrative intelligence bulletin</div><h2>Authentication library advisory</h2><p>A dependency name matches the Customer Portal inventory. The installed version still needs confirmation.</p><dl class="report-facts"><dt>Relevance</dt><dd>Potential match</dd><dt>Evidence required</dt><dd>Installed package version</dd><dt>Observed impact</dt><dd>Unknown</dd></dl><p class="muted">This example bulletin is independent of the sign-in investigation.</p></section>` :
    `<section class="event-log"><div class="panel-heading"><h2>Signal log</h2><label>Asset <select id="event-asset">${assets.map(a=>`<option value="${a.id}" ${a.id===state.selected?'selected':''}>${a.name}</option>`).join('')}</select></label></div>
    <article class="log-entry"><div class="section-label">${events[state.selected][0]} UTC · ${events[state.selected][1]}</div><h3>${events[state.selected][2]}</h3><p>${events[state.selected][3]}</p></article></section>`}`
  root.querySelectorAll('[data-channel]').forEach(b=>b.onclick=()=>{state.watch=b.dataset.channel;watch();root.querySelector('[data-channel="'+state.watch+'"]').focus()})
  const sel=root.querySelector('select');if(sel)sel.onchange=()=>{state.selected=sel.value;watch();root.querySelector('select').focus()}
}
function validation() {
  root.innerHTML = mast('Security validation','Readiness rehearsal','Review a scheduled control check and the evidence needed to verify its outcome.') + `
    <section class="validation-panel"><div class="panel-heading"><div class="section-label">Payments worker · Isolated staging</div><span class="badge violet">${state.rehearsal?'Sample result':'Scheduled'}</span></div>
    <h2>Will on-call know when logging stops?</h2><p>Use a synthetic missing-heartbeat event to exercise the alert and notification path in staging.</p>
    <dl class="report-facts"><dt>Scope</dt><dd>Staging collector and test notification channel</dd><dt>Owner</dt><dd>Payments team</dd><dt>Schedule</dt><dd>16:00 UTC · Weekly</dd></dl>
    ${state.rehearsal?`<div class="result-band" role="status"><div class="section-label">Illustrative outcome</div><h3>Alert detected · Delivery unverified</h3><p>The sample collector recorded the alert. The evidence contains no acknowledgment from the test channel. Keep this check open until delivery is verified.</p></div>`:''}
    <button class="secondary" id="rehearsal">${state.rehearsal?'Back to plan':'Preview sample result'} →</button></section>`
  root.querySelector('#rehearsal').onclick=()=>{state.rehearsal=!state.rehearsal;validation();root.querySelector('#rehearsal').focus()}
}
function render(){
  const view=byView(location.hash.slice(1))
  document.title=labels[view]+' · HavoSec preview'
  document.querySelectorAll('.tabs button').forEach(b=>{if(b.dataset.view===view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')})
  if(view==='case')renderCase(root,state,go)
  else if(view==='watch')watch()
  else if(view==='validation')validation()
  else {if(!match(asset(),state.filter))state.filter='all';overview()}
}
document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>go(b.dataset.view))
window.addEventListener('hashchange',()=>{render();root.focus();window.scrollTo(0,0)})
render()
