"use strict";
// Execute inside the newly built web image, before any live cutover.
// The caller must use --network none, --read-only and no additional mounts.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const http = require("node:http");
const { spawn } = require("node:child_process");

const flags = ["NEXT_PUBLIC_META_WHATSAPP_SIGNUP_PUBLIC_ENABLED", "NEXT_PUBLIC_META_SOCIAL_PUBLIC_ENABLED", "NEXT_PUBLIC_META_ADS_PUBLIC_ENABLED"];
const workflows = ["social", "ads"];
const uiBatchProbe = (() => { const module = { exports: {} };
"use strict";
// Additive presence/CSS proof against the built image, not a provider or UI behavior test.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const normalize = source => source.replace(/\\u2026/gi, "…");
const groups = {
  compiledCompactAiDraft: ["nx_ai_bar_hidden", "AI draft", "Draft with AI", "mb-2 flex justify-end", "invisible", "pointer-events-none fixed inset-x-0 bottom-20", "max-w-lg", "max-h-[calc(100dvh-7rem)]"],
  compiledCompactFlowHeader: ["flow-settings-dialog", "Loop limits", "Reply channels", "Schedules", "showModal"],
  compiledCompactFlowCanvas: ["Chatbot builder controls", "nx-scroll sticky top-0", "xl:grid-cols-[12rem_minmax(0,1fr)_18rem]", "xl:overflow-visible", "max-h-40"],
  compiledEmbeddedReplyChannels: ["/channel-bindings", "Reply channels", "Save reply channels", "hidden", "embedded"],
  compiledInboxUi: ["Realtime connected", "text-[rgb(18,98,72)]", "dark:text-[rgb(217,253,211)]", "bg-[rgb(11,133,96)]", "dark:bg-[rgb(110,231,183)]", "grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]", "nx-workspace-field !min-h-11 w-full truncate text-sm"],
  compiledTemplateCategoryContrast: ["MARKETING", "UTILITY", "AUTHENTICATION", "text-[rgb(221,214,254)]", "text-[rgb(167,243,208)]", "text-[rgb(252,211,77)]"],
  compiledNavigationFeedback: ["Opening page…", "motion-safe:animate-spin", "inline-flex shrink-0"],
};
function decodeSelector(value) {
  return value.replace(/\\(?:([0-9a-fA-F]{1,6})\s?|([^\r\n0-9a-fA-F]))/g, (_m, hex, literal) => hex ? String.fromCodePoint(parseInt(hex, 16)) : literal);
}
function verifySources(sources, css, serverSources) {
  const normalized = sources.map(normalize), result = {};
  for (const [name, markers] of Object.entries(groups)) {
    assert.ok(normalized.some(source => markers.every(marker => source.includes(marker))), "Built UI group missing: " + name);
    result[name] = true;
  }
  assert.ok(serverSources.map(normalize).some(source => ["Loading page", "Opening page…", "aria-busy"].every(marker => source.includes(marker))), "Built root loading fallback missing");
  result.compiledRootLoading = true;
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({ selector: decodeSelector(match[1]), body: match[2] }));
  for (const [selector, body] of [
    [".max-w-lg", /max-width\s*:\s*(?:32rem|512px)\b/],
    [".min-h-8", /min-height\s*:\s*(?:2rem|32px)\b/],
    [".xl:grid-cols-[12rem_minmax(0,1fr)_18rem]", /grid-template-columns\s*:\s*12rem\s+minmax\(0\s*,\s*1fr\)\s+18rem/],
    [".bg-[rgb(11,133,96)]", /background-color\s*:\s*(?:#0b8560\b|rgb\(11[\s,]+133[\s,]+96(?:\s*\/|\s*\)))/],
    [".dark:bg-[rgb(110,231,183)]", /background-color\s*:\s*(?:#6ee7b7\b|rgb\(110[\s,]+231[\s,]+183(?:\s*\/|\s*\)))/],
    ["text-[rgb(221,214,254)]", /color\s*:\s*(?:#ddd6fe\b|rgb\(221[\s,]+214[\s,]+254(?:\s*\/|\s*\)))/],
    ["text-[rgb(167,243,208)]", /color\s*:\s*(?:#a7f3d0\b|rgb\(167[\s,]+243[\s,]+208(?:\s*\/|\s*\)))/],
    ["text-[rgb(252,211,77)]", /color\s*:\s*(?:#fcd34d\b|rgb\(252[\s,]+211[\s,]+77(?:\s*\/|\s*\)))/],
  ]) assert.ok(rules.some(rule => rule.selector.includes(selector) && body.test(rule.body)), "Built UI CSS rule missing: " + selector);
  result.compiledUiBatchCss = true;
  return { ...result, compiledUiBatch: true, compiledUiProofKind: "actual-image-markers-and-css", actualProviderAcceptance: false };
}
function readFiles(directory, extension) {
  const sources = [];
  function scan(folder) {
    for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
      const filename = path.join(folder, item.name);
      if (item.isDirectory()) scan(filename);
      else if (item.isFile() && filename.endsWith(extension)) sources.push(fs.readFileSync(filename, "utf8"));
    }
  }
  scan(directory);
  assert.ok(sources.length, "Built image directory is empty: " + directory);
  return sources;
}
function compiledUiBatchProof(chunkDirectory, cssDirectory, serverDirectory) {
  return verifySources(readFiles(chunkDirectory, ".js"), readFiles(cssDirectory, ".css").join("\n"), readFiles(serverDirectory, ".js"));
}
module.exports = { compiledUiBatchProof, verifySources, groups, decodeSelector };

return module.exports; })();
const authPreviewProbe = (() => { const module = { exports: {} };
"use strict";
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
function verifyFactories(factories){
 const candidates=[...factories.values()].map(fn=>fn.toString()).filter(s=>s.includes('One inbox. Clear ownership.')&&s.includes('Prepare your WhatsApp campaign.'));
 assert.ok(candidates.length,'Actual compiled auth preview module missing');
 for(const source of candidates){
  for(const text of ['Campaigns','Template library','WhatsApp campaigns','Shared inbox','Chatbots & flows'])assert.ok(source.includes(text),'Reviewed auth preview copy missing: '+text);
  assert.ok(!/Social publishing|Ad preparation/.test(source),'Legacy deferred promotion remains in auth preview');
 }
 return{compiledAuthPreview:true,compiledAuthPreviewModules:candidates.length,authPreviewLegacyPromotionsAbsent:true};
}
function verifyMarkup(html){
 const clean=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'');
 const section=clean.match(/<section\b(?=[^>]*aria-label=["']Product feature preview["'])[^>]*>[\s\S]*?<\/section>/i)?.[0];
 assert.ok(section,'Rendered auth preview section missing');
 for(const text of ['Template library','WhatsApp campaigns','Shared inbox','Chatbots &amp; flows'])assert.ok(section.includes(text),'Rendered auth preview chip missing: '+text);
 assert.match(section,/>Campaigns<\/button>/);
 assert.match(section,/lucide-file-text\b/,'Actual rendered template-library icon missing');
 assert.doesNotMatch(section,/Social publishing|Ad preparation/);
 return{authPreviewMarkupVerified:true,authPreviewTemplateIconVerified:true};
}
function compiledAuthPreviewProof(directory){
 const factories=new Map(),registry=[];
 registry.push=entry=>{for(const[id,fn]of Object.entries(entry[1]||{}))if(typeof fn==='function')factories.set(id,fn);return 0;};
 const context=vm.createContext({self:{webpackChunk_N_E:registry},console:{log(){},warn(){},error(){}}});
 function scan(folder){for(const e of fs.readdirSync(folder,{withFileTypes:true})){const f=path.join(folder,e.name);if(e.isDirectory())scan(f);else if(e.isFile()&&f.endsWith('.js')){const s=fs.readFileSync(f,'utf8');if(!s.includes('One inbox. Clear ownership.'))continue;try{new vm.Script(s,{filename:f}).runInContext(context,{timeout:2000});}catch{}}}}
 scan(directory);return verifyFactories(factories);
}
module.exports={verifyFactories,verifyMarkup,compiledAuthPreviewProof};

return module.exports; })();
const signupProbe = (() => { const module = { exports: {} };
"use strict";
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const APP = '111111111111', CONFIG = '222222222222';
const URL = '/api/v1/whatsapp/embedded-signup/config';
function reactState() {
  const states=[],refs=[],effects=[]; let index=0,refIndex=0,effectIndex=0;
  return {states,refs,effects,begin(){index=refIndex=effectIndex=0;},
    useState(initial){const at=index++;if(!(at in states))states[at]=typeof initial==='function'?initial():initial;return[states[at],v=>{states[at]=typeof v==='function'?v(states[at]):v;}];},
    useRef(initial){const at=refIndex++;return refs[at]??=( {current:initial} );},
    useEffect(action,deps){const at=effectIndex++;if(!effects[at])effects[at]={action,deps,cleanup:null};},
    run(){for(const e of effects)if(!e.ran){e.ran=true;e.cleanup=e.action();}},
    cleanup(){for(const e of effects)e.cleanup?.();},
  };
}
function namespaces(react, actions) {
  const generic=function(...args){return actions.invoke(...args);};
  return new Proxy(generic,{get(_target,key){
    if(key==='then')return undefined;
    if(['useState','useRef','useEffect'].includes(key))return react[key].bind(react);
    if(key==='get')return actions.get;
    if(key==='post')return actions.post??(()=>{throw Error('Unexpected API write in compiled hook');});
    if(key==='jsx'||key==='jsxs')return(type,props)=>({type,props:props||{}});
    if(key==='Fragment')return 'fragment';
    if(key==='__esModule')return true;
    return namespaces(react,actions);
  }});
}
function exportsOf(factory, dependencies) {
  const mod={exports:{}};
  const webpack=id=>dependencies(id);
  webpack.d=(target,getters)=>{for(const [key,get]of Object.entries(getters))Object.defineProperty(target,key,{enumerable:true,get});};
  webpack.r=target=>Object.defineProperty(target,'__esModule',{value:true});
  webpack.o=(target,key)=>Object.hasOwn(target,key);
  webpack.n=value=>{const f=()=>value;f.a=value;return f;};
  factory(mod,mod.exports,webpack);
  return Object.values(mod.exports).filter(value=>typeof value==='function');
}
async function tick(){for(let i=0;i<12;i++)await Promise.resolve();}
async function hookCase(factory, kind) {
  const react=reactState(),gets=[],sdkLoads=[];let resolveConfig;
  const sdk={id:'controlled-sdk',login(){throw Error('Hook preparation must not open a popup');}};
  const pending=new Promise(resolve=>{resolveConfig=resolve;});
  const deps=namespaces(react,{
    get(url,options){assert.equal(url,URL);assert.ok(options.signal instanceof AbortSignal);gets.push({url,signal:options.signal});if(kind==='request-error')return Promise.reject(Error('Controlled config failure'));if(kind==='cancel')return pending;return Promise.resolve(kind==='missing'?null:{appId:APP,configId:CONFIG});},
    invoke(app){assert.equal(app,APP,'Unexpected imported function instead of SDK loader');sdkLoads.push(app);return Promise.resolve(sdk);},
  });
  const functions=exportsOf(factory,()=>deps);
  assert.equal(functions.length,1,'Compiled hook export must be uniquely identifiable');
  const hook=functions[0];react.begin();const first=hook(kind!=='disabled','controlled-scope');
  assert.equal(typeof first?.retry,'function');assert.ok(Object.hasOwn(first,'setup'));
  react.run();
  if(kind==='cancel'){assert.equal(gets.length,1);react.cleanup();assert.equal(gets[0].signal.aborted,true);resolveConfig({appId:APP,configId:CONFIG});}
  await tick();react.begin();const value=hook(kind!=='disabled','controlled-scope');
  if(kind==='valid'){assert.equal(gets.length,1);assert.deepEqual(sdkLoads,[APP]);assert.equal(value.setup.configId,CONFIG);assert.equal(value.setup.sdk,sdk);assert.equal(value.error,null);}
  else if(kind==='missing'){assert.equal(gets.length,1);assert.equal(sdkLoads.length,0);assert.equal(value.setup,null);assert.equal(value.error,null);}
  else if(kind==='request-error'){assert.equal(value.setup,null);assert.match(value.error,/Meta sign-in could not load/);assert.equal(sdkLoads.length,0);}
  else if(kind==='disabled'){assert.equal(gets.length,0);assert.equal(sdkLoads.length,0);assert.equal(value.setup,undefined);}
  else{assert.equal(sdkLoads.length,0);assert.equal(value.setup,undefined);}
  return true;
}
async function probeHook(factory){for(const kind of['valid','missing','request-error','disabled','cancel'])await hookCase(factory,kind);return{compiledSignupHookCases:5,whatsappSignupPreparedDespiteLegacyFalseFlag:true};}
async function probeWidget(factory) {
  const react=reactState();let launch=0,posts=0;const signalList=[];
  const sdk={id:'controlled-sdk'};
  const setup={setup:{sdk,configId:CONFIG},error:null,retry(){}};
  const actions={get(){throw Error('Widget should use its prepared setup hook');},post(){posts++;throw Error('Cancelled popup cannot write');},invoke(...args){
    if(args.length===0)return setup;
    if(args.length===5&&args[0]===sdk&&args[1]===CONFIG){launch++;assert.ok(args[2]instanceof AbortSignal);signalList.push(args[2]);return Promise.reject(Error('Controlled Meta cancellation'));}
    if(args.length===1&&args[0]===setup)return;
    throw Error('Unexpected imported widget operation');
  }};
  const generic=namespaces(react,actions);
  const module={exports:{}};const webpack=id=>generic;
  webpack.d=(target,getters)=>{for(const[key,get]of Object.entries(getters))Object.defineProperty(target,key,{enumerable:true,get});};webpack.r=target=>Object.defineProperty(target,'__esModule',{value:true});webpack.o=(target,key)=>Object.hasOwn(target,key);webpack.n=()=>()=>()=>null;
  factory(module,module.exports,webpack);
  const components=Object.values(module.exports).filter(x=>typeof x==='function');assert.equal(components.length,1);
  react.begin();const view=components[0]({numberId:'owned-existing-extra',onConnected(){throw Error('Cancellation cannot connect');}});react.run();
  function find(node){if(!node||typeof node!=='object')return null;if(node.type==='button')return node;const children=node.props?.children;for(const child of Array.isArray(children)?children:[children]){const found=find(child);if(found)return found;}return null;}
  const button=find(view);assert.ok(button&&button.props.disabled===false,'Prepared existing extra-number action must be enabled');
  assert.equal(launch,0);button.props.onClick();assert.equal(launch,1,'Popup launch must happen synchronously in the click');await tick();assert.equal(posts,0);assert.equal(signalList.length,1);
  return{compiledExtraNumberSynchronousPopup:true,compiledCancelDoesNotSave:true};
}
function collectFactories(directory){
 const factories=new Map();const registry=[];registry.push=entry=>{for(const[id,f]of Object.entries(entry[1]||{}))if(typeof f==='function')factories.set(id,f);return 0;};
 const context=vm.createContext({self:{webpackChunk_N_E:registry},window:{},AbortController,AbortSignal,Error,console:{log(){},warn(){},error(){}},process:{env:{NEXT_PUBLIC_META_WHATSAPP_SIGNUP_PUBLIC_ENABLED:'false',NEXT_PUBLIC_META_SOCIAL_PUBLIC_ENABLED:'false',NEXT_PUBLIC_META_ADS_PUBLIC_ENABLED:'false'}},fetch(){throw Error('External network forbidden in compiled probe');}});
 function scan(folder){for(const e of fs.readdirSync(folder,{withFileTypes:true})){const file=path.join(folder,e.name);if(e.isDirectory())scan(file);else if(e.isFile()&&e.name.endsWith('.js')){const source=fs.readFileSync(file,'utf8');if(!source.includes(URL)&&!source.includes('Connect automatically with Meta'))continue;try{new vm.Script(source,{filename:file}).runInContext(context,{timeout:2000});}catch{}}}}
 scan(directory);return factories;
}
async function compiledSignupProof(directory){
 const factories=collectFactories(directory);let hook,widget;
 for(const factory of factories.values()){
  const source=factory.toString();if(!hook&&source.includes(URL)){try{hook=await probeHook(factory);}catch{}}
  if(!widget&&source.includes('Connect automatically with Meta')&&source.includes('Refresh Meta connection')){try{widget=await probeWidget(factory);}catch{}}
 }
 assert.ok(hook,'Actual compiled WhatsApp setup hook was not proved; keep old web running');assert.ok(widget,'Actual compiled extra-number synchronous popup/cancel behavior was not proved; keep old web running');return{...hook,...widget,controlledDependenciesOnly:true,actualMetaAcceptance:false};
}
module.exports={compiledSignupProof,probeHook,probeWidget,collectFactories};

return module.exports; })();
const templateContrastProbe = (() => { const module = { exports: {} };
"use strict";
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const APPROVED = 'border-transparent bg-[var(--nx-live-soft)] text-[rgb(18,98,72)] [[data-portal-appearance=dark]_&]:text-emerald-200';
const OLD = 'border-transparent bg-[var(--nx-live-soft)] text-[#126248]';
function decodeSelector(value) {
  return value.replace(/\\(?:([0-9a-fA-F]{1,6})\s?|([^\r\n0-9a-fA-F]))/g, (_m,hex,literal) => hex ? String.fromCodePoint(parseInt(hex,16)) : literal);
}
function verifyFactoriesAndCss(factories, css) {
  const candidates = [...factories.values()].map(factory => factory.toString()).filter(source => source.includes('/api/v1/templates') && source.includes(APPROVED) && source.includes('bg-red-100 text-red-800'));
  assert.ok(candidates.length && candidates.every(source => !source.includes(OLD)), 'Actual compiled Templates Approved status must use the reviewed RGB/dark mint classes');
  let light=false,dark=false;
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector=decodeSelector(match[1]),body=match[2];
    if(selector.includes('.text-[rgb(18,98,72)]') && /\bcolor\s*:\s*(?:#126248\b|rgb\(\s*18[\s,]+98[\s,]+72(?:\s*\/|\s*\)))/.test(body)) light=true;
    if(selector.replace(/["']/g,'').split(',').some(part => part.trim().startsWith('[data-portal-appearance=dark] ') && part.trim().endsWith('.[[data-portal-appearance=dark]_&]:text-emerald-200')) && /\bcolor\s*:\s*(?:#a7f3d0\b|rgb\(\s*167[\s,]+243[\s,]+208(?:\s*\/|\s*\)))/.test(body)) dark=true;
  }
  assert.ok(light && dark, 'Actual compiled stylesheet must include both reviewed Approved status colors');
  return {compiledApprovedTemplateContrast:true,compiledApprovedTemplateContrastModules:candidates.length,compiledApprovedTemplateLightColor:true,compiledApprovedTemplateDarkColor:true};
}
function compiledTemplateContrastProof(chunkDirectory, cssDirectory) {
  const factories=new Map(),registry=[];
  registry.push=entry=>{for(const[id,factory]of Object.entries(entry[1]||{}))if(typeof factory==='function')factories.set(id,factory);return 0;};
  const context=vm.createContext({self:{webpackChunk_N_E:registry},console:{log(){},warn(){},error(){}}});
  function scan(folder,visit){for(const e of fs.readdirSync(folder,{withFileTypes:true})){const file=path.join(folder,e.name);if(e.isDirectory())scan(file,visit);else if(e.isFile())visit(file);}}
  scan(chunkDirectory,file=>{if(!file.endsWith('.js'))return;const source=fs.readFileSync(file,'utf8');if(!source.includes('/api/v1/templates'))return;try{new vm.Script(source,{filename:file}).runInContext(context,{timeout:2000});}catch{}});
  let css='';scan(cssDirectory,file=>{if(file.endsWith('.css'))css+=fs.readFileSync(file,'utf8')+'\n';});
  return verifyFactoriesAndCss(factories,css);
}
module.exports={compiledTemplateContrastProof,verifyFactoriesAndCss,decodeSelector,APPROVED,OLD};

return module.exports; })();
const customerToolProbe = (() => { const module = { exports: {} };
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const KEYS=['adsPlanner','googleAds','reviewRequests','socialPublishing'];
const SLUG='customer-tool-availability',ENDPOINT='/api/v1/public/cms/PAGE/';
const hidden=Object.fromEntries(KEYS.map(key=>[key,false])),shown=Object.fromEntries(KEYS.map(key=>[key,true]));
function exportsOf(factory,dependency){const module={exports:{}};const webpack=id=>dependency(id);webpack.d=(target,getters)=>{for(const[key,get]of Object.entries(getters))Object.defineProperty(target,key,{enumerable:true,get});};webpack.r=target=>Object.defineProperty(target,'__esModule',{value:true});webpack.o=(target,key)=>Object.hasOwn(target,key);webpack.n=value=>{const get=()=>value;get.a=value;return get;};factory(module,module.exports,webpack);return module.exports;}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function purePolicy(factory){
 const exports=exportsOf(factory,()=>{throw Error('Pure policy cannot import application dependencies');});const values=Object.values(exports),functions=values.filter(x=>typeof x==='function');
 assert.ok(values.some(x=>x&&typeof x==='object'&&!Array.isArray(x)&&equal(x,hidden)),'Actual default policy must hide exactly four fixed tools');
 const parser=functions.find(fn=>{try{return equal(fn({schemaVersion:1,tools:hidden}),hidden)&&equal(fn({schemaVersion:1,tools:shown}),shown)&&fn({schemaVersion:1,tools:{...hidden,unknown:true}})===null&&fn({schemaVersion:1,tools:{...hidden,adsPlanner:'true'}})===null;}catch{return false;}});
 assert.ok(parser,'Actual compiled policy must strictly validate the fixed boolean schema');
 const route=functions.find(fn=>{try{return ['/ads-planner','/google-ads','/review-requests','/partner/review-requests','/social'].every(href=>fn(href,hidden)===false&&fn(href,shown)===true)&&['/inbox','/whatsapp-settings','/templates','/youtube','/social?platform=YOUTUBE','/social?platform=LINKEDIN'].every(href=>fn(href,hidden)===true);}catch{return false;}});
 assert.ok(route,'Compiled discovery must preserve independent tools/direct routes under existing access');
 return exports;
}
async function hookCase(factory,pureId,pureExports,context,kind){
 const calls=[];context.fetch=async(url,options)=>{calls.push({url,options});assert.equal(url,'https://api.example.test'+ENDPOINT+SLUG+'?locale=en');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');assert.ok(options.signal instanceof AbortSignal);assert.equal(options.headers,undefined);if(kind==='error')throw Error('Controlled read failure');return{ok:kind!=='missing',text:async()=>kind==='oversized'?'x'.repeat(16385):JSON.stringify({success:true,data:{type:'PAGE',slug:SLUG,locale:'en',data:kind==='invalid'?{schemaVersion:1,tools:{...hidden,unknown:true}}:{schemaVersion:1,tools:kind==='shown'?shown:hidden}}})};};
 const dependencies=new Proxy({}, {get(_target,key){if(key==='useEffect')return()=>{};if(key==='useSyncExternalStore')return(_subscribe,get)=>get();if(key==='usePathname')return()=>'/inbox';if(key==='__esModule')return true;return'https://api.example.test';}});
 const exports=exportsOf(factory,id=>String(id)===String(pureId)?pureExports:dependencies),functions=Object.values(exports).filter(x=>typeof x==='function');
 const refresh=functions.find(fn=>fn.toString().includes('fetch'));
 const hook=functions.find(fn=>fn.toString().includes('useSyncExternalStore'));
 assert.ok(refresh&&hook,'Actual compiled policy hook/public refresh exports required');
 const a=refresh(),b=refresh();assert.equal(a,b,'Concurrent reads must share one bounded request');await a;
 const value=hook(false);assert.equal(calls.length,1);assert.equal(value.status,['missing','invalid','oversized','error'].includes(kind)?'unavailable':'ready');assert.ok(equal(value.policy,kind==='shown'?shown:hidden));
 return true;
}
async function verifyHook(factory,pureId,pureExports,context){for(const kind of['missing','hidden','shown','invalid','oversized','error'])await hookCase(factory,pureId,pureExports,context,kind);return true;}
function projectionPresence(factories,css){
 const sources=[...factories.values()].map(factory=>factory.toString());
 assert.ok(sources.some(source=>['data-customer-tool-ads-planner','data-customer-tool-google-ads','data-customer-tool-review-requests','data-customer-tool-social'].every(word=>source.includes(word))),'Actual compiled shell projection missing');
 assert.ok(sources.some(source=>source.includes('customer-menu-availability-heading')&&source.includes('Save menu availability')&&source.includes('/api/v1/admin/cms?type=PAGE&locale=en')),'Actual compiled explicit-save CMS editor missing');
 const rules=[...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
 for(const name of['ads-planner','google-ads','review-requests','social'])assert.ok(rules.some(match=>match[1].replace(/["']/g,'').includes('[data-customer-tool-'+name+'=hidden]')&&/\bdisplay\s*:\s*none\b/.test(match[2])),'Actual scoped discovery CSS missing: '+name);
 assert.ok(rules.some(match=>match[1].includes('social-tool-heading')&&/\bdisplay\s*:\s*none\b/.test(match[2])),'Actual scoped Social card projection missing');
 return true;
}
function collect(directory){
 const factories=new Map(),registry=[];registry.push=entry=>{for(const[id,factory]of Object.entries(entry[1]||{}))if(typeof factory==='function')factories.set(id,factory);return 0;};
 const context=vm.createContext({self:{webpackChunk_N_E:registry},URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,console:{log(){},warn(){},error(){}},fetch(){throw Error('Provider/network access forbidden');},window:{addEventListener(){},removeEventListener(){}},document:{visibilityState:'visible',addEventListener(){},removeEventListener(){}}});
 function scan(folder){for(const e of fs.readdirSync(folder,{withFileTypes:true})){const file=path.join(folder,e.name);if(e.isDirectory())scan(file);else if(e.isFile()&&file.endsWith('.js')){const source=fs.readFileSync(file,'utf8');if(!source.includes('customer-tool')&&!source.includes(ENDPOINT)&&!source.includes('customer-menu-availability-heading'))continue;try{new vm.Script(source,{filename:file}).runInContext(context,{timeout:2000});}catch{}}}}
 scan(directory);return{factories,context};
}
async function compiledCustomerToolProof(chunkDirectory,cssDirectory){
 const{factories,context}=collect(chunkDirectory);let pureId,pureExports,hookPassed=false;
 for(const[id,factory]of factories){const source=factory.toString();if(source.includes(SLUG)&&source.includes('schemaVersion')&&source.includes('URLSearchParams')){try{pureExports=purePolicy(factory);pureId=id;break;}catch{}}}
 assert.ok(pureExports,'Actual compiled fixed customer policy not proved');
 for(const factory of factories.values()){const source=factory.toString();if(source.includes(ENDPOINT)&&source.includes('useSyncExternalStore')){try{await verifyHook(factory,pureId,pureExports,context);hookPassed=true;break;}catch{}}}
 assert.ok(hookPassed,'Actual compiled public read/fallback behavior not proved');
 let css='';function scanCss(folder){for(const e of fs.readdirSync(folder,{withFileTypes:true})){const file=path.join(folder,e.name);if(e.isDirectory())scanCss(file);else if(e.isFile()&&file.endsWith('.css'))css+=fs.readFileSync(file,'utf8')+'\n';}}scanCss(cssDirectory);projectionPresence(factories,css);
 return{compiledCustomerToolPolicy:true,compiledCustomerToolPublicRead:true,compiledCustomerToolHookCases:6,compiledCustomerToolDefaultHidden:true,compiledCustomerToolEditorPresent:true,compiledCustomerToolScopedCss:true,controlledCustomerToolCmsWrites:false};
}
module.exports={compiledCustomerToolProof,exportsOf,purePolicy,verifyHook,projectionPresence,hidden,shown};

return module.exports; })();
const same = (left, right) => JSON.stringify(Array.from(left)) === JSON.stringify(right);

function probe(factory) {
  const module = { exports: {} };
  const webpack = () => { throw new Error("Availability module must be independently evaluable"); };
  webpack.d = (target, getters) => { for (const [key, get] of Object.entries(getters)) Object.defineProperty(target, key, { enumerable: true, get }); };
  webpack.r = target => Object.defineProperty(target, "__esModule", { value: true });
  webpack.o = (object, key) => Object.hasOwn(object, key);
  factory(module, module.exports, webpack);
  const exports = Object.values(module.exports);
  assert.ok(exports.some(value => typeof value === "string" && value.includes("Coming soon") && value.includes("Meta approval pending")));
  const functions = exports.filter(value => typeof value === "function");
  const check = action => { try { return action(); } catch { return false; } };
  assert.ok(functions.some(fn => check(() => fn(undefined) === true && fn("/instagram") === true && workflows.every(workflow => fn(workflow) === true))), "Both deferred social and Ads workflows must stay paused");
  assert.ok(functions.some(fn => check(() => ["/instagram", "/instagram/chatbots/example", "/meta-ads", "/whatsapp-ads/setup"].every(href => fn(href) === false) && ["/whatsapp-settings", "/dashboard/templates", "/inbox", "/social", "/youtube"].every(href => fn(href) === true))), "Compiled navigation projection must hide only deferred Meta discovery");
  const input = ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT"];
  assert.ok(functions.some(fn => check(() => same(fn(input, "ALL"), ["WHATSAPP", "WEBCHAT"]) && same(fn(input, "INSTAGRAM"), ["WHATSAPP", "INSTAGRAM", "WEBCHAT"]) && same(input, ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT"]))), "Compiled Inbox projection must preserve selected history and source access");
}

function compiledProof(directory) {
  const factories = new Map();
  const registry = [];
  registry.push = entry => {
    for (const [id, factory] of Object.entries(entry[1] || {})) if (typeof factory === "function") factories.set(id, factory);
    return 0;
  };
  const self = { webpackChunk_N_E: registry };
  const context = vm.createContext({ self, console: { log() {}, warn() {}, error() {} } });
  let candidates = 0, pickerOptIn = false;
  function scan(folder) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const filename = path.join(folder, entry.name);
      if (entry.isDirectory()) scan(filename);
      else if (entry.isFile() && entry.name.endsWith(".js")) {
        const source = fs.readFileSync(filename, "utf8");
        if (source.includes("approved-templates?explainUnavailable=1")) pickerOptIn = true;
        if (!source.includes("Meta approval pending")) continue;
        candidates++;
        try { new vm.Script(source, { filename }).runInContext(context, { timeout: 2000 }); } catch { /* Runtime-only chunks are not a substitute for the pure compiled module. */ }
      }
    }
  }
  scan(directory);
  let passed = false;
  for (const factory of factories.values()) {
    if (!factory.toString().includes("Meta approval pending")) continue;
    try { probe(factory); passed = true; break; } catch { /* No partial or label-only proof is accepted. */ }
  }
  assert.ok(candidates && passed, "Cannot prove actual compiled availability behavior; cutover must remain blocked");
  assert.ok(pickerOptIn, "Compiled backward-compatible template picker opt-in missing");
  return { compiledAvailability: true, relevantChunks: candidates, compiledTemplatePickerOptIn: true };
}

function homepageProof(html) {
  const withoutScripts = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
  const main = withoutScripts.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1];
  assert.ok(main, "Homepage main content missing");
  assert.match(main, /WhatsApp/);
  assert.match(main, /Campaigns|campaigns/);
  assert.doesNotMatch(main, /Instagram|Messenger|Facebook|Click-to-WhatsApp ads|Ads report|Post scheduling/);
  return { homepageWhatsAppFirst: true };
}

function requestPage(port, pathname) {
  return new Promise((resolve, reject) => {
    const request = http.get({ hostname: "127.0.0.1", port, path: pathname, timeout: 1500 }, response => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => {
        body += chunk;
        if (Buffer.byteLength(body) > 5 * 1024 * 1024) { request.destroy(); reject(new Error("Bounded public page response exceeded")); }
      });
      response.on("end", () => resolve({ status: response.statusCode, body }));
    });
    request.on("timeout", () => request.destroy(new Error("Public page check timed out")));
    request.on("error", reject);
  });
}

function publicMain(html) {
  const clean = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
  const main = clean.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1];
  assert.ok(main, "Public feature main missing");
  return main;
}

async function authPreviewPageProof(port, read = requestPage) {
  const page=await read(port, '/login');
  assert.equal(page.status,200,'Anonymous login preview must render in isolated candidate');
  return authPreviewProbe.verifyMarkup(page.body);
}

async function featureCatalogProof(port, read = requestPage) {
  const channels = await read(port, "/features/channels");
  assert.equal(channels.status, 200);
  const main = publicMain(channels.body);
  assert.doesNotMatch(main, /Instagram|Facebook|Messenger|social publishing/i);
  for (const word of ["WhatsApp", "website", "YouTube", "email campaigns", "SMS"]) assert.match(main, new RegExp(word));
  const description = channels.body.match(/<meta\b[^>]*name=["']description["'][^>]*>/i)?.[0];
  assert.ok(description, "Feature metadata description missing");
  assert.match(description, /WhatsApp/);
  assert.doesNotMatch(description, /Instagram|Facebook|Messenger/i);
  const directory = await read(port, "/features");
  assert.equal(directory.status, 200);
  assert.doesNotMatch(publicMain(directory.body), /Instagram|Facebook|Messenger|Comment to DM|Social Publishing|href=["']\/features\/(social|comment-to-dm)/);
  const sitemap = await read(port, "/sitemap.xml");
  assert.equal(sitemap.status, 200);
  assert.doesNotMatch(sitemap.body, /<loc>[^<]*\/features\/(social|comment-to-dm)<\/loc>/);
  assert.match(sitemap.body, /\/features\/channels<\/loc>/);
  for (const pathname of ["/features/social", "/features/comment-to-dm"]) assert.equal((await read(port, pathname)).status, 404, "Deferred public feature must not claim availability");
  const mobile = await read(port, "/mobile");
  assert.equal(mobile.status, 200);
  const mobileMain = publicMain(mobile.body).replace(/<!--[\s\S]*?-->/g, "");
  assert.match(mobileMain, /href=["']https:\/\/whatsapp\.nexadly\.com\/downloads\/Nexa-Flow-Preview-0\.2\.8\.apk["']/);
  assert.match(mobileMain, /Android preview 0\.2\.8/);
  assert.doesNotMatch(mobileMain, /Nexa-Flow-Preview-0\.2\.[67]\.apk/);
  assert.match(mobileMain, /choose Set up alerts and allow notifications/);
  assert.match(mobileMain, /The native iPhone app is not available for download yet/);
  const mobileDescription = mobile.body.match(/<meta\b[^>]*name=["']description["'][^>]*>/i)?.[0];
  assert.ok(mobileDescription); assert.match(mobileDescription, /Android preview/);
  return { featureCatalogVerified: true, channelsIndependentToolsPreserved: true, metaOnlyPublicDetailsNotFound: 2, directoryAndSitemapVerified: true, mobilePreviewDownloadVerified: true, androidPreviewVersion: "0.2.8", physicalPushVerified: false };
}

function requestHomepage(port) {
  return new Promise((resolve, reject) => {
    const request = http.get({ hostname: "127.0.0.1", port, path: "/", timeout: 1500 }, response => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => {
        body += chunk;
        if (Buffer.byteLength(body) > 5 * 1024 * 1024) { request.destroy(); reject(new Error("Bounded homepage response exceeded")); }
      });
      response.on("end", () => response.statusCode === 200 ? resolve(body) : reject(new Error("Homepage did not return HTTP 200")));
    });
    request.on("timeout", () => request.destroy(new Error("Homepage check timed out")));
    request.on("error", reject);
  });
}

async function serverHomepageProof() {
  const port = 39117;
  const child = spawn(process.execPath, ["/app/apps/web/server.js"], { cwd: "/app", env: { ...process.env, HOSTNAME: "127.0.0.1", PORT: String(port), ...Object.fromEntries(flags.map(key => [key, "false"])) }, stdio: "ignore" });
  try {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (child.exitCode !== null) throw new Error("Isolated candidate web failed to start");
      try { return { ...homepageProof(await requestHomepage(port)), ...await featureCatalogProof(port), ...await authPreviewPageProof(port) }; } catch (error) {
        if (attempt === 79) throw error;
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    }
  } finally {
    child.kill("SIGTERM");
    const stopped = await Promise.race([new Promise(resolve => child.once("exit", () => resolve(true))), new Promise(resolve => setTimeout(() => resolve(false), 2000))]);
    if (!stopped) child.kill("SIGKILL");
  }
}

async function main() {
  if (process.argv.includes("--self-test")) {
    const good = function (module, exports, webpack) {
      webpack.d(exports, { a: () => "Coming soon — Meta approval pending", b: () => () => true, c: () => href => !/^\/(instagram|meta-ads|whatsapp-ads)(\/|$)/.test(href), d: () => (channels, selected) => channels.filter(channel => !["INSTAGRAM", "FACEBOOK"].includes(channel) || channel === selected) });
    };
    probe(good);
    const directory = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "meta-picker-proof-"));
    try {
      const bundle = "self.webpackChunk_N_E.push([[0],{1:" + good.toString() + "}]);";
      fs.writeFileSync(path.join(directory, "proof.js"), bundle);
      assert.throws(() => compiledProof(directory), /template picker opt-in missing/);
      fs.writeFileSync(path.join(directory, "proof.js"), bundle + "/* approved-templates?explainUnavailable=1 */");
      assert.equal(compiledProof(directory).compiledTemplatePickerOptIn, true);
    } finally { fs.rmSync(directory, { recursive: true, force: true }); }

    const mixedWrongWhatsApp = function (module, exports, webpack) {
      webpack.d(exports, { a: () => "Coming soon — Meta approval pending", b: () => workflow => workflow !== "social", c: () => href => !/^\/(instagram|meta-ads|whatsapp-ads)(\/|$)/.test(href), d: () => (channels, selected) => channels.filter(channel => !["INSTAGRAM", "FACEBOOK"].includes(channel) || channel === selected) });
    };
    assert.throws(() => probe(mixedWrongWhatsApp), /Both deferred social and Ads workflows must stay paused/);
    for (const factory of [() => {}, (module, exports, webpack) => webpack.d(exports, { a: () => "Meta approval pending" }), (module, exports, webpack) => webpack.d(exports, { a: () => "Coming soon — Meta approval pending", b: () => workflow => workflow !== "ads" })]) assert.throws(() => probe(factory));
    homepageProof("<main>WhatsApp Campaigns <div aria-label='WhatsApp and website chat'></div></main><footer>Instagram trademark</footer><script>Facebook</script>");
    assert.throws(() => homepageProof("<main>WhatsApp campaigns Instagram</main>"));
    assert.throws(() => homepageProof("<main>WhatsApp campaigns <div aria-label='Facebook'></div></main>"));
    const pages = {
      "/features/channels": { status: 200, body: '<meta name="description" content="WhatsApp and website"><main>WhatsApp website YouTube email campaigns SMS</main><footer>Instagram trademark</footer>' },
      "/features": { status: 200, body: "<main>WhatsApp campaigns channels</main>" },
      "/sitemap.xml": { status: 200, body: "<loc>https://example.test/features/channels</loc>" },
      "/features/social": { status: 404, body: "not found" },
      "/features/comment-to-dm": { status: 404, body: "not found" },
      "/mobile": { status: 200, body: '<meta name="description" content="Android preview"><main><a href="https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.8.apk">Download Android preview</a>Android preview <!-- -->0.2.8 choose Set up alerts and allow notifications The native iPhone app is not available for download yet</main>' },
    };
    await featureCatalogProof(0, async (_port, pathname) => pages[pathname]);
    for (const [pathname, replacement] of [
      ["/features/channels", { status: 200, body: '<meta name="description" content="WhatsApp Instagram"><main>WhatsApp website YouTube email campaigns SMS Instagram</main>' }],
      ["/features", { status: 200, body: "<main>WhatsApp Instagram</main>" }],
      ["/sitemap.xml", { status: 200, body: "<loc>https://example.test/features/channels</loc><loc>https://example.test/features/social</loc>" }],
      ["/features/comment-to-dm", { status: 200, body: "available" }],
      ["/mobile", { status: 200, body: '<meta name="description" content="Android preview"><main><a href="https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.6.apk">Download Android preview</a>Android preview 0.2.6</main>' }],
    ]) await assert.rejects(() => featureCatalogProof(0, async (_port, requested) => requested === pathname ? replacement : pages[requested]));
    const authHtml='<section aria-label="Product feature preview"><span>Shared inbox Chatbots &amp; flows Template library WhatsApp campaigns</span><svg class="lucide lucide-file-text"></svg><button role="tab">Campaigns</button></section>';
    await authPreviewPageProof(0,async()=>({status:200,body:authHtml}));
    await assert.rejects(()=>authPreviewPageProof(0,async()=>({status:302,body:authHtml})));
    await assert.rejects(()=>authPreviewPageProof(0,async()=>({status:200,body:authHtml.replace('lucide-file-text','lucide-calendar-days')})));
    console.log(JSON.stringify({ status: "proof_harness_self_tests_passed", cases: 19, noDockerBuildOrProviderAccess: true }));
    return;
  }
  for (const flag of flags) assert.equal(process.env[flag], "false", "Image proof runtime flag mismatch");
  const uiBatch = uiBatchProbe.compiledUiBatchProof("/app/apps/web/.next/static/chunks", "/app/apps/web/.next/static/css", "/app/apps/web/.next/server");
  if (process.argv.includes("--runtime-feature-check")) {
    console.log(JSON.stringify({ status: "running_feature_catalog_verified", ...uiBatch, ...await featureCatalogProof(3000), ...await signupProbe.compiledSignupProof("/app/apps/web/.next/static/chunks"), ...templateContrastProbe.compiledTemplateContrastProof("/app/apps/web/.next/static/chunks", "/app/apps/web/.next/static/css"), ...await customerToolProbe.compiledCustomerToolProof("/app/apps/web/.next/static/chunks", "/app/apps/web/.next/static/css"), ...authPreviewProbe.compiledAuthPreviewProof("/app/apps/web/.next/static/chunks"), ...await authPreviewPageProof(3000) }));
    return;
  }
  const compiled = compiledProof("/app/apps/web/.next/static/chunks");
  const signup = await signupProbe.compiledSignupProof("/app/apps/web/.next/static/chunks");
  const contrast = templateContrastProbe.compiledTemplateContrastProof("/app/apps/web/.next/static/chunks", "/app/apps/web/.next/static/css");
  const customer = await customerToolProbe.compiledCustomerToolProof("/app/apps/web/.next/static/chunks", "/app/apps/web/.next/static/css");
  const auth = authPreviewProbe.compiledAuthPreviewProof("/app/apps/web/.next/static/chunks");
  const homepage = await serverHomepageProof();
  console.log(JSON.stringify({ status: "compiled_web_and_homepage_verified", ...uiBatch, ...compiled, ...signup, ...contrast, ...customer, ...auth, ...homepage, publicWorkflowsPaused: 2, networkIsolationRequired: true }));
}

main().catch(error => { console.error(JSON.stringify({ failed: true, name: error.name, message: error.message, stack: error.stack })); process.exitCode = 1; });
