/* More apps: Peter's other apps, from the Cave (lib/more-apps.cts fetches and
   caches the list in the main process). Grouped Out now, In beta, Coming
   soon; Screen Color itself is left out. Get it and Learn more both open the
   app's Cave page, never an installer. The same page as in Kinora, Swift
   Downloader, Slipstream and PlayTime. Cards are built with DOM calls and
   textContent only: nothing from the network becomes markup. */
import { createBrowserAPI } from './browser-api';
import { query,all,message } from './dom';
import type { MoreApp,MoreAppsMode,MoreAppsResult,MoreAppStage } from '../shared/types';

const api=window.screenColor||createBrowserAPI();
const CAVE_APPS='https://peters-cave.vercel.app/apps';
const GROUPS: {stage: MoreAppStage;label: string}[]=[
  {stage:'out',label:'Out now'},{stage:'beta',label:'In beta'},{stage:'soon',label:'Coming soon'}
];
const SVG='http://www.w3.org/2000/svg';

function el<K extends keyof HTMLElementTagNameMap>(tag: K,className?: string,text?: string): HTMLElementTagNameMap[K] {
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!==undefined)node.textContent=text;
  return node;
}
function icon(name: string): HTMLSpanElement {
  const span=el('span');span.dataset.icon=name;span.setAttribute('aria-hidden','true');return span;
}
// The four-point star either side of the stage tag.
function sparkle(): SVGSVGElement {
  const svg=document.createElementNS(SVG,'svg');svg.setAttribute('class','ma-spark');svg.setAttribute('viewBox','0 0 10 10');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(SVG,'path');path.setAttribute('d','M5 0C5.4 3 7 4.6 10 5 7 5.4 5.4 7 5 10 4.6 7 3 5.4 0 5 3 4.6 4.6 3 5 0Z');path.setAttribute('fill','currentColor');
  svg.append(path);return svg;
}

async function open(url: string): Promise<void> {
  try{await api.action('openMoreApp',url);}catch(error){console.error('More apps: '+message(error));}
}

function tile(app: MoreApp): HTMLSpanElement {
  if(app.logoData){
    const span=el('span','ma-tile');const img=el('img');img.alt='';img.draggable=false;img.src=app.logoData;span.append(img);return span;
  }
  // No logo: the app's icon from the Cave, painted in the accent colour
  // (a mask, so any theme or accent recolours it).
  const span=el('span','ma-tile ma-glyph');span.setAttribute('aria-hidden','true');
  if(app.iconData){const mask=el('span','ma-icon');mask.style.setProperty('-webkit-mask-image',`url("${app.iconData}")`);span.append(mask);}
  else span.append(icon('Element3'));
  return span;
}

function card(app: MoreApp): HTMLElement {
  const article=el('article','ma-card');
  const top=el('div','ma-top');
  const id=el('div','ma-id');id.append(el('h3',undefined,app.name));if(app.platform)id.append(el('span','ma-platform',app.platform));
  const pill=el('span',`ma-pill ma-pill-${app.stage}`);pill.append(sparkle(),GROUPS.find(g=>g.stage===app.stage)?.label||'',sparkle());
  top.append(tile(app),id,pill);
  const actions=el('div','ma-actions');
  if(app.stage==='out'){
    const get=el('button','accent-button');get.append(icon('DocumentDownload'),'Get it');get.addEventListener('click',()=>void open(app.page));actions.append(get);
  }
  // Same page as Get it: the softer way in for someone still deciding.
  const more=el('button','quiet-button');more.append('Learn more',icon('ArrowRight'));more.addEventListener('click',()=>void open(app.page));actions.append(more);
  article.append(top,el('p','ma-tagline',app.tagline),actions);
  return article;
}

let busy=false;
function render(state: MoreAppsResult|null): void {
  const body=query('#more-apps-body');body.replaceChildren();
  if(!state){
    const grid=el('div','ma-grid');for(let i=0;i<3;i++)grid.append(el('div','ma-card ma-ghost'));body.append(grid);return;
  }
  if(state.offline){
    const note=el('div','ma-offline');
    note.append(el('span',undefined,state.source==='builtin'
      ?'Couldn’t reach Peter’s Cave, so this is the list that came with Screen Color.'
      :'Showing the list from your last visit. Peter’s Cave couldn’t be reached just now.'));
    const retry=el('button','quiet-button');retry.append(icon('Refresh'),'Try again');retry.disabled=busy;retry.addEventListener('click',()=>void load('force'));
    note.append(retry);body.append(note);
  }
  for(const group of GROUPS){
    const apps=state.apps.filter(a=>a.stage===group.stage);if(!apps.length)continue;
    const section=el('section','ma-group');const grid=el('div','ma-grid');
    for(const app of apps)grid.append(card(app));
    section.append(el('h3','ma-h',group.label),grid);body.append(section);
  }
  const cave=el('button','ma-cave');const words=el('span');
  words.append(el('strong',undefined,'See everything on Peter’s Cave'),el('span',undefined,'Screenshots, release notes and what’s coming next'));
  cave.append(words,icon('ArrowRight'));cave.addEventListener('click',()=>void open(CAVE_APPS));body.append(cave);
  window.ScreenIcons.paint();
}

let current: MoreAppsResult|null=null;
// The first answer comes at once (the saved list); a stale one is swapped for the fresh list when it lands.
async function load(mode: MoreAppsMode): Promise<void> {
  if(busy)return;busy=true;if(!current)render(null);
  try{
    current=await api.moreApps(mode);
    if(current.stale){render(current);current=await api.moreApps('fresh');}
  }catch(error){console.error('More apps: '+message(error));}
  finally{busy=false;render(current);}
}
// Loaded when the page is opened (instant: the main process answers from its saved copy).
for(const button of all('[data-view="more-apps"]'))button.addEventListener('click',()=>void load('now'));
