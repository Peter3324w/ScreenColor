/* The More apps page: Peter's other apps, as listed on Peter's Cave.

   The list comes from the Cave's /api/apps (built from the site's own app
   list), so a new app shows up here without an update. The main process
   fetches it, turns each logo and icon into a data: URL (the page may only
   show images from itself or data:) and keeps the last good copy on disk.
   Offline, or when the Cave can't be reached, the page shows that copy, and
   on a first run with no copy at all, BUILTIN below.

   Kinora, Swift Downloader, Slipstream and PlayTime share this logic as
   src/shared/more-apps.mjs. This is the same code typed for Screen Color's
   CommonJS build: change one, change the other. */
import type {MoreApp,MoreAppsResult,MoreAppStage} from '../shared/types';

export const CAVE_URL='https://peters-cave.vercel.app';
/** A fresh copy is used as is; an older one is shown while a new one loads. */
export const FRESH_MS=6*60*60*1000;
/** Bumped when the cached shape changes, so an older copy is fetched again. */
export const CACHE_VERSION=2;
const FETCH_TIMEOUT_MS=8000;
const LOGO_MAX_BYTES=256*1024;
const ICON_MAX_CHARS=8*1024;
const STAGES: readonly MoreAppStage[]=['out','beta','soon'];

type Seed={slug: string;name: string;stage: MoreAppStage;platform: string;tagline: string};
/* For a first run with no internet. Kept short: the live list replaces it. */
export const BUILTIN: readonly MoreApp[]=([
  {slug:'playtime',name:'PlayTime',stage:'out',platform:'Windows',tagline:'Tracks every hour you play across every launcher, then turns your sessions into stats, streaks and achievements.'},
  {slug:'video-library',name:'Kinora',stage:'out',platform:'Windows',tagline:'Every movie and show on your PC in one place, with covers, and it remembers exactly where you stopped.'},
  {slug:'swift-downloader',name:'Swift Downloader',stage:'out',platform:'Windows',tagline:'Catch downloads and videos from your browser, pick a quality, and resume downloads even after their links expire.'},
  {slug:'screen-color',name:'Screen Color',stage:'out',platform:'Windows',tagline:'Adjust your desktop’s saturation, contrast and warmth, then keep your favourite look a click away in the tray.'},
  {slug:'slipstream',name:'Slipstream',stage:'out',platform:'Windows',tagline:'A lightweight desktop Twitch client, so you can watch without a heavy browser tab.'}
] satisfies Seed[]).map(a=>({...a,logo:null,logoData:null,iconData:null,page:`${CAVE_URL}/apps/${a.slug}`,download:null}));

/* https only, except a local Cave in development (CAVE_URL=http://localhost:3055). */
function onHost(url: unknown,hosts: string[]): url is string {
  if(typeof url!=='string')return false;
  try{
    const u=new URL(url);
    const local=u.protocol==='http:'&&(u.hostname==='localhost'||u.hostname==='127.0.0.1');
    return (u.protocol==='https:'||local)&&hosts.includes(u.hostname);
  }catch{return false;}
}

/* Base64 without Buffer: this file is also bundled into the browser preview. */
function base64(bytes: Uint8Array): string {
  let binary='';
  for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return btoa(binary);
}

/* The app's icon as the Cave draws it (plain SVG markup). It's only ever
   used as a CSS mask, where scripts can't run; anything odd is dropped. */
export function iconToData(svg: unknown): string|null {
  if(typeof svg!=='string'||svg.length>ICON_MAX_CHARS||!/^<svg[\s>]/.test(svg))return null;
  if(/<script|<foreignObject|\son\w+=|href=/i.test(svg))return null;
  return `data:image/svg+xml;base64,${base64(new TextEncoder().encode(svg))}`;
}

const text=(v: unknown,max: number)=>typeof v==='string'?v.trim().slice(0,max):'';
const record=(v: unknown): v is Record<string,unknown>=>typeof v==='object'&&v!==null;

/** Keep only well-formed entries with links this app is willing to open. */
export function cleanList(json: unknown,caveUrl=CAVE_URL): MoreApp[]|null {
  if(!record(json)||!Array.isArray(json.apps))return null;
  const cave=new URL(caveUrl).hostname;
  const linkOk=(url: unknown): url is string=>onHost(url,[cave,'github.com']);
  const apps: MoreApp[]=[];
  for(const a of json.apps as unknown[]){
    if(!record(a))continue;
    const slug=text(a.slug,60),name=text(a.name,60),stage=a.stage as MoreAppStage;
    if(!/^[a-z0-9-]+$/.test(slug)||!name||!STAGES.includes(stage)||!linkOk(a.page))continue;
    apps.push({slug,name,stage,platform:text(a.platform,30),tagline:text(a.tagline,240),page:a.page,
      download:linkOk(a.download)?a.download:null,logo:onHost(a.logo,[cave])?a.logo:null,logoData:null,iconData:iconToData(a.icon)});
  }
  return apps.length?apps:null;
}

/** A link the More apps page may open: an app's page on the Cave (or a local
 *  Cave in development), or GitHub. Anything else is refused. */
export function moreAppLink(url: unknown,caveUrl=CAVE_URL): string {
  if(!onHost(url,[new URL(caveUrl).hostname,'github.com']))throw new Error('That link can’t be opened from More apps.');
  return url;
}

/** What the page shows: this app left out, Out now first. */
export function forPage(apps: readonly MoreApp[],self: string): MoreApp[] {
  return apps.filter(a=>a.slug!==self).sort((x,y)=>STAGES.indexOf(x.stage)-STAGES.indexOf(y.stage));
}

type FetchLike=(url: string,init?: {signal?: AbortSignal})=>Promise<Response>;
export interface MoreAppsIo {fetch: FetchLike;readCache(): unknown;writeCache(cache: unknown): void;now(): number;caveUrl?: string|undefined}
type Cache={v: number;fetchedAt: number;apps: MoreApp[]};

async function fetchWithTimeout(fetchImpl: FetchLike,url: string): Promise<Response> {
  const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),FETCH_TIMEOUT_MS);
  try{return await fetchImpl(url,{signal:ctrl.signal});}finally{clearTimeout(timer);}
}

async function logoToData(fetchImpl: FetchLike,url: string): Promise<string|null> {
  const res=await fetchWithTimeout(fetchImpl,url);
  if(!res.ok)return null;
  const type=(res.headers.get('content-type')||'').split(';')[0]!.trim();
  if(!/^image\/(png|svg\+xml|webp|jpeg)$/.test(type))return null;
  const bytes=new Uint8Array(await res.arrayBuffer());
  if(bytes.length>LOGO_MAX_BYTES)return null;
  return `data:${type};base64,${base64(bytes)}`;
}

function readSaved(io: MoreAppsIo): Cache|null {
  let cache: unknown=null;
  try{cache=io.readCache();}catch{}
  return record(cache)&&cache.v===CACHE_VERSION&&Array.isArray(cache.apps)&&cache.apps.length&&typeof cache.fetchedAt==='number'?cache as Cache:null;
}

/** Fetches the list (or uses a fresh saved copy) and waits for it. offline is true only when the Cave couldn't be reached. Never throws. */
export async function loadMoreApps(self: string,io: MoreAppsIo,{force=false}: {force?: boolean}={}): Promise<MoreAppsResult> {
  const cached=readSaved(io);
  const now=io.now();
  if(cached&&!force&&now-cached.fetchedAt<FRESH_MS)return {apps:forPage(cached.apps,self),source:'cache',fetchedAt:cached.fetchedAt,offline:false,stale:false};
  try{
    const caveUrl=io.caveUrl||CAVE_URL;
    const res=await fetchWithTimeout(io.fetch,`${caveUrl}/api/apps`);
    if(!res.ok)throw new Error(`HTTP ${res.status}`);
    const apps=cleanList(await res.json(),caveUrl);
    if(!apps)throw new Error('empty list');
    // A logo that hasn't moved is reused from the cache instead of fetched again.
    const old=new Map((cached?.apps||[]).map(a=>[a.logo,a.logoData]));
    await Promise.all(apps.map(async a=>{
      if(!a.logo||a.slug===self)return;
      a.logoData=old.get(a.logo)||await logoToData(io.fetch,a.logo).catch(()=>null);
    }));
    try{io.writeCache({v:CACHE_VERSION,fetchedAt:now,apps} satisfies Cache);}catch{}
    return {apps:forPage(apps,self),source:'live',fetchedAt:now,offline:false,stale:false};
  }catch{
    if(cached)return {apps:forPage(cached.apps,self),source:'cache',fetchedAt:cached.fetchedAt,offline:true,stale:false};
    return {apps:forPage(BUILTIN,self),source:'builtin',fetchedAt:null,offline:true,stale:false};
  }
}

/**
 * What the main process hands the page. list(mode): 'now' (default) answers at once, never waiting on the
 * network: a fresh saved copy, or else the saved copy (BUILTIN on a first run) marked stale while a refresh runs.
 * 'fresh' waits for that refresh; 'force' fetches again (Try again). One fetch at a time; warm() fetches early.
 */
export function moreAppsSource(self: string,io: MoreAppsIo): {list(mode?: unknown): Promise<MoreAppsResult>;warm(): Promise<MoreAppsResult>} {
  let running: Promise<MoreAppsResult>|null=null;
  const refresh=(force: boolean): Promise<MoreAppsResult>=>running??=loadMoreApps(self,io,{force}).finally(()=>{running=null;});
  return {
    async list(mode){
      if(mode==='force')return refresh(true);
      if(mode==='fresh')return refresh(false);
      const saved=readSaved(io);
      if(saved&&io.now()-saved.fetchedAt<FRESH_MS)return {apps:forPage(saved.apps,self),source:'cache',fetchedAt:saved.fetchedAt,offline:false,stale:false};
      void refresh(false);
      return saved?{apps:forPage(saved.apps,self),source:'cache',fetchedAt:saved.fetchedAt,offline:false,stale:true}
        :{apps:forPage(BUILTIN,self),source:'builtin',fetchedAt:null,offline:false,stale:true};
    },
    warm:()=>refresh(false),
  };
}
