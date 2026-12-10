#!/usr/bin/env python3
"""Disposable offline-only guards. No real Docker, SSH, provider or server actions."""
import copy,contextlib,gzip,hashlib,importlib.machinery,importlib.util,io,json,os,tempfile,sys
sys.dont_write_bytecode=True
from pathlib import Path
from unittest.mock import patch
OUT=Path(__file__).resolve().parent;ROOT=OUT.parents[1]
loader=importlib.machinery.SourceFileLoader('campaign_successor',str(OUT/'installer.pyfrag'));spec=importlib.util.spec_from_loader(loader.name,loader);m=importlib.util.module_from_spec(spec);loader.exec_module(m)
FROZEN=json.loads(gzip.decompress((OUT/'payload.json.gz').read_bytes()));sha=lambda b:hashlib.sha256(b).hexdigest();canon=lambda o:json.dumps(o,sort_keys=True,separators=(',',':')).encode()
BEFORE=(ROOT/'outputs/campaign-dispatch-access-2026-12-10/before'/next(iter(m.SOURCE_HASHES))).read_bytes()
IMAGES={s:'sha256:'+c*64 for s,c in [('api','a'),('web','b'),('worker','c'),('caddy','d'),('built','e'),('foreign','f')]}
def write(p,b):p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b);p.chmod(0o600)
def rehash(p):p['payloadSha256']=sha(canon({k:v for k,v in p.items()if k!='payloadSha256'}))
class Fixture:
 def __init__(self,root):
  root=root.resolve();self.root=root;self.calls=[];self.posts=0;self.builds=0;self.fail_build=False;self.fail_restart=None;self.after_build=None;self.bad_proof=False;self.worker_count=1;self.bad_contract=None
  m.RELEASE=root/'release';m.RELEASE.mkdir();m.CURRENT=root/'current';m.CURRENT.symlink_to(m.RELEASE);m.ENV_FILE=root/'production.env';write(m.ENV_FILE,b'DUMMY_ONLY=1\n');m.ROOT_UID=os.getuid();m.BACKUP=root/'rollback';m.PREDECESSOR_DIR=root/'customer'
  self.payload=copy.deepcopy(FROZEN);p=self.payload
  self.states={s:{'id':c*64,'image':IMAGES[s],'status':'running','startedAt':'before-'+s}for s,c in [('api','1'),('web','2'),('worker','3'),('caddy','4')]}
  self.labels={IMAGES['api']:{'com.nexaflow.customer-bugs.api-source':p['priorReceipt']['apiSourceSha256'],'com.nexaflow.customer-bugs.build-context':p['priorReceipt']['buildContextSha256']},IMAGES['web']:{'com.nexaflow.customer-bugs.web-source':p['priorReceipt']['webSourceSha256'],'com.nexaflow.customer-bugs.build-context':p['priorReceipt']['buildContextSha256']}}
  self.images={'nexaflow-api:local':'sha256:'+'5'*64,'nexaflow-web:local':'sha256:'+'6'*64};self.active={'fixture':'Caddy'};m.command=self.command
  target=next(iter(m.SOURCE_HASHES));write(m.RELEASE/target,BEFORE)
  deps={}
  for name,h in p['priorReceipt']['files'].items():
   raw=(ROOT/name).read_bytes();assert sha(raw)==h;write(m.RELEASE/name,raw);deps[name]=h
  for name in ['deploy/vps/Caddyfile','apps/api/Dockerfile','apps/web/src/lib/portalLinks.ts']:
   raw=(ROOT/name).read_bytes();write(m.RELEASE/name,raw);deps[name]=sha(raw)
  p['dependencies']=deps;p['sourceBeforeStates']={target:m.file_state(m.RELEASE/target)}
  p['baseline']={'containers':{s:m.identity(s)for s in self.states},'contracts':{s:m.service_contract(s)for s in self.states},'env':m.file_state(m.ENV_FILE),'localTags':dict(self.images),'activeCaddyConfigSha256':sha(canon(self.active)),'apks':{}}
  for v in ['026','027']:
   path=root/(v+'.apk');write(path,('DUMMY_APK_'+v).encode());p['baseline']['apks'][str(path)]={'bytes':path.stat().st_size,'sha256':sha(path.read_bytes())}
  r=p['priorReceipt']
  for s,field in [('api','api'),('web','web'),('worker','unchangedWorker'),('caddy','unchangedCaddy')]:r[field]={k:v for k,v in m.identity(s).items()if k!='status'}
  r['androidPublication']={**r['androidPublication'],'apkSha256':p['baseline']['apks'][str(root/'027.apk')]['sha256'],'apkBytes':(root/'027.apk').stat().st_size}
  b={'environmentSha256':p['baseline']['env']['sha256'],'localTags':dict(self.images),'contracts':p['baseline']['contracts']};baseline=canon(b);write(m.PREDECESSOR_DIR/'baseline.json',baseline);r['baselineSha256']=sha(baseline);receipt=canon(r);write(m.PREDECESSOR_DIR/'result.json',receipt)
  p['receiptHashes']={str(m.PREDECESSOR_DIR/'result.json'):sha(receipt),str(m.PREDECESSOR_DIR/'baseline.json'):sha(baseline)}
  manifest=json.loads((OUT/'customer-manifest.json').read_bytes());manifest['customerBugBatchPatch']['files']=r['files'];manifest['androidPreview027Publication']=r['androidPublication'];self.manifest=canon(manifest);write(m.RELEASE/m.MANIFEST,self.manifest);p['manifestBeforeSha256']=sha(self.manifest);p['manifestBeforeState']=m.file_state(m.RELEASE/m.MANIFEST)
  p['buildContextSha256']=sha(canon({**deps,target:m.SOURCE_HASHES[target][1]}));rehash(p);m.PAYLOAD=p
  self.original=copy.deepcopy(self.states);self.original_labels=copy.deepcopy(self.labels);self.local_tags=dict(self.images);self.env=m.ENV_FILE.read_bytes();self.apks={name:Path(name).read_bytes()for name in p['baseline']['apks']};self.calls=[]
 def command(self,args,missing=False):
  self.calls.append(args)
  if args[:2]==['docker','inspect']:
   service=next(s for s,name in m.CONTAINERS.items()if name==args[2]);r=self.states.get(service)
   if r is None:
    if missing:return None
    raise RuntimeError('Missing fixture service')
   if args[-1]=='{{json .}}':
    env=['DUMMY_ONLY=1','APP_MODE='+service]
    if self.bad_contract==service:env=['FOREIGN=1']
    return json.dumps({'Id':r['id'],'Image':r['image'],'State':{'Status':r['status'],'StartedAt':r['startedAt']},'Config':{'Image':r['image'],'Env':env,'Entrypoint':['node'],'Cmd':[service],'User':'node','WorkingDir':'/app','Healthcheck':None,'ExposedPorts':{}},'HostConfig':{'NetworkMode':'nexaflow','Binds':[],'PortBindings':{}},'Mounts':[]})
   return r['status']+' healthy'
  if args[:3]==['docker','image','inspect']:
   if args[-1]=='{{json .Config.Labels}}':return json.dumps(self.labels.get(args[3],{}))
   if args[3]not in self.images and not missing:raise RuntimeError('Unknown fixture image')
   return self.images.get(args[3])
  if args[:3]==['docker','image','tag']:self.images[args[4]]=args[3];return ''
  if args[:2]==['docker','ps']:return '\n'.join([m.CONTAINERS['worker']]*self.worker_count)if self.states.get('worker')else ''
  if args[:2]==['docker','run']:
   assert args[args.index('--network')+1]=='none'and '--read-only'in args and '--cap-drop'in args and args[args.index('--entrypoint')+1]=='node'
   assert json.dumps(self.payload['runtimeProofFiles'])in args[-1]and '/app/'in args[-1]
   if self.bad_proof:raise RuntimeError('fixture built proof failed')
   return ''
  if args[:2]==['docker','exec']:
   if args[2]==m.CONTAINERS['caddy']:assert args[3:]==['wget','-qO-','http://127.0.0.1:2019/config/'];return json.dumps(self.active)
   service=next(s for s,n in m.CONTAINERS.items()if n==args[2]);assert service in m.SERVICES and args[3:5]==['node','-e']
   if '/app/'in args[-1]:
    expected=self.payload['runtimeProofFiles']if self.states[service]['image']==IMAGES['built']else self.payload['beforeRuntimeProofFiles'][service]
    assert json.dumps(expected)in args[-1],service
   else:assert 'http://127.0.0.1:3001'in args[-1]
   return ''
  assert args[:2]==['docker','compose']and 'web'not in args and 'caddy'not in args,args
  override=json.loads(Path(args[args.index('-f',args.index('-f')+1)+1]).read_bytes())
  if 'build'in args:
   self.builds+=1;assert args[-1]=='api'and set(override['services'])=={'api'}
   if self.fail_build:raise RuntimeError('fixture build failed')
   row=override['services']['api'];self.images[row['image']]=IMAGES['built'];self.labels[IMAGES['built']]=row['build']['labels']
   if self.after_build:self.after_build()
   return ''
  assert 'up'in args and '--no-deps'in args and '--no-build'in args and args[args.index('--scale')+1]=='worker=1'and args[-2:]==['api','worker'];self.posts+=1
  for service in m.SERVICES:
   chosen=override['services'][service]['image'];image=self.images.get(chosen,chosen)
   assert image in [IMAGES['api'],IMAGES['worker'],IMAGES['built']]
   if self.fail_restart and self.posts==1 and service==self.fail_restart[0]:
    mode=self.fail_restart[1]
    if mode=='missing':self.states.pop(service,None)
    else:self.states[service]={**self.states[service],'image':IMAGES['foreign']if mode=='foreign'else image,'status':'stopped'if mode=='stopped'else'running'}
    raise RuntimeError('fixture partial startup failed')
   self.states[service]={'id':str(self.posts)*64,'image':image,'status':'running','startedAt':'post-'+str(self.posts)+'-'+service}
  return ''
 def install(self):m.BACKUP.mkdir(exist_ok=True);m.install(self.payload)
 def preserved(self):
  assert self.states['web']==self.original['web']and self.states['caddy']==self.original['caddy']and m.ENV_FILE.read_bytes()==self.env
  assert all(self.images[k]==v for k,v in self.local_tags.items())and all(Path(k).read_bytes()==v for k,v in self.apks.items())
 def restored(self):
  self.preserved();assert (m.RELEASE/m.MANIFEST).read_bytes()==self.manifest
  assert (m.RELEASE/next(iter(m.SOURCE_HASHES))).read_bytes()==BEFORE
  assert all(self.states[s]['image']==IMAGES[s]for s in m.SERVICES)
 def preflight(self):
  with patch.object(m.os,'geteuid',return_value=0),patch.object(m.subprocess,'check_output',return_value=m.TARGET_IP+' '):m.preflight(self.payload)
def rejected(fn,marker=''):
 try:fn()
 except BaseException as e:
  if marker:assert marker in str(e),(marker,str(e))
 else:raise AssertionError('Expected guarded refusal')
results=[]
def case(name,fn):
 with tempfile.TemporaryDirectory(prefix='nexa-campaign-guards-')as d:
  f=Fixture(Path(d))
  with contextlib.redirect_stdout(io.StringIO()),contextlib.redirect_stderr(io.StringIO()):fn(f)
 results.append(name);print('PASS',name)
def success(f):
 f.install();f.preserved();assert f.builds==f.posts==1 and all(f.states[s]['image']==IMAGES['built']for s in m.SERVICES)
 oldbuild=f.builds;f.install();assert f.builds==oldbuild and f.posts==1
case('one shared API/worker image; distinct originals; exact completed idempotence',success)
def readonly(f):
 before={str(x.relative_to(f.root)):x.read_bytes()for x in f.root.rglob('*')if x.is_file()};f.preflight();after={str(x.relative_to(f.root)):x.read_bytes()for x in f.root.rglob('*')if x.is_file()};assert before==after and not m.BACKUP.exists()and f.builds==f.posts==0
case('read-only preflight is byte-identical and creates no backup or service',readonly)
for name,change,marker in [
 ('env drift',lambda f:write(m.ENV_FILE,b'FOREIGN=1'),'ENV_DRIFT'),
 ('active Caddy drift',lambda f:f.active.update(foreign=True),'ACTIVE_CADDY'),
 ('actual APK026 drift',lambda f:write(f.root/'026.apk',b'changed'),'APK_CONTENT'),
 ('actual APK027 drift',lambda f:write(f.root/'027.apk',b'changed'),'APK_CONTENT'),
 ('default image alias drift',lambda f:f.images.update({'nexaflow-api:local':IMAGES['foreign']}),'LOCAL_IMAGE_TAG'),
 ('preserved web identity drift',lambda f:f.states['web'].update(id='f'*64),'containers differ'),
 ('preserved Caddy identity drift',lambda f:f.states['caddy'].update(id='f'*64),'containers differ'),
 ('customer web labels drift',lambda f:f.labels[IMAGES['web']].update({'com.nexaflow.customer-bugs.web-source':'foreign'}),'image provenance'),
 ('customer API labels drift',lambda f:f.labels[IMAGES['api']].update({'com.nexaflow.customer-bugs.api-source':'foreign'}),'image provenance'),
 ('extra worker',lambda f:setattr(f,'worker_count',2),'exactly one'),
 ('selected source mode drift',lambda f:(m.RELEASE/next(iter(m.SOURCE_HASHES))).chmod(0o644),'METADATA'),
 ('manifest mode drift',lambda f:(m.RELEASE/m.MANIFEST).chmod(0o644),'METADATA'),
 ('dependency drift',lambda f:write(m.RELEASE/'apps/api/Dockerfile',b'foreign'),'DEPENDENCY'),
 ('Caddy source drift',lambda f:write(m.RELEASE/'deploy/vps/Caddyfile',b'foreign'),'DEPENDENCY'),
 ('customer receipt drift',lambda f:write(m.PREDECESSOR_DIR/'result.json',b'{}'),'receipt drift'),
 ('customer baseline drift',lambda f:write(m.PREDECESSOR_DIR/'baseline.json',b'{}'),'receipt drift'),
 ('campaign before drift',lambda f:write(m.RELEASE/next(iter(m.SOURCE_HASHES)),b'foreign'),'SOURCE_DRIFT'),
 ('manifest contents drift',lambda f:write(m.RELEASE/m.MANIFEST,b'{}'),'MANIFEST_DRIFT')]:
 def run(f,change=change,marker=marker):change(f);rejected(f.preflight,marker);assert not f.builds and not f.posts and not m.BACKUP.exists()
 case('preflight refuses '+name,run)
def bad_worker(f):f.payload['beforeRuntimeProofFiles']['worker']=f.payload['beforeRuntimeProofFiles']['api'];rehash(f.payload);rejected(f.preflight,'API18/worker9')
case('old worker9 proof cannot be replaced by API18',bad_worker)
def failed_build(f):f.fail_build=True;rejected(f.install,'build failed');f.restored();assert f.posts==0;f.install();assert f.posts==0
case('build failure restores exact source/manifest without restart; rollback idempotence',failed_build)
def failed_proof(f):f.bad_proof=True;rejected(f.install,'built proof failed');f.restored();assert f.posts==0
case('networkless source proof failure restores before startup',failed_proof)
for service in ['api','worker']:
 for mode in ['missing','stopped']:
  def run(f,service=service,mode=mode):f.fail_restart=(service,mode);rejected(f.install,'partial startup');f.restored();assert f.posts==2
  case('partial '+service+' '+mode+' restores distinct old API and worker images',run)
def foreign(f):f.fail_restart=('api','foreign');rejected(f.install,'ROLLBACK_REFUSED_CONCURRENT_SERVICE');assert not (m.BACKUP/'result.json').exists()
case('foreign partial-start service refuses overwrite',foreign)
for name,change,marker in [
 ('selected source metadata',lambda f:(m.RELEASE/next(iter(m.SOURCE_HASHES))).chmod(0o644),'METADATA'),
 ('manifest metadata',lambda f:(m.RELEASE/m.MANIFEST).chmod(0o644),'METADATA'),
 ('unowned manifest',lambda f:write(m.RELEASE/m.MANIFEST,b'FOREIGN'),'CONCURRENT_MANIFEST'),
 ('web service',lambda f:f.states['web'].update(id='f'*64),'WEB_OR_CADDY'),
 ('APK content',lambda f:write(f.root/'027.apk',b'FOREIGN'),'APK_CONTENT'),
 ('environment',lambda f:write(m.ENV_FILE,b'FOREIGN'),'ENV_DRIFT'),
 ('service contract',lambda f:setattr(f,'bad_contract','api'),'SERVICE_CONTRACT')]:
 def run(f,change=change,marker=marker):f.after_build=lambda:change(f);rejected(f.install,marker);assert not f.posts and not (m.BACKUP/'result.json').exists()
 case('concurrent '+name+' change refuses deployment/rollback overwrite',run)
for name,mutate,marker in [
 ('foreign payload',lambda r:r.update(payloadSha256='foreign'),'Foreign or unbound'),
 ('foreign baseline',lambda r:r.update(baselineSha256='foreign'),'Foreign or unbound'),
 ('split API/worker image',lambda r:r['worker'].update(image=IMAGES['foreign']),'Shared candidate'),
 ('foreign proof map',lambda r:r.update(runtimeProofFiles={}),'receipt/runtime drift')]:
 def run(f,mutate=mutate,marker=marker):
  f.install();p=m.BACKUP/'result.json';r=json.loads(p.read_bytes());mutate(r);write(p,canon(r));rejected(f.install,marker);assert f.posts==1
 case('completed receipt refuses '+name,run)
def foreign_candidate(f):f.install();write(m.BACKUP/'candidate-image.json',b'{}');rejected(f.install,'candidate image record');assert f.posts==1
case('completed receipt must retain owned candidate image record',foreign_candidate)
def foreign_rollback(f):f.fail_build=True;rejected(f.install);p=m.BACKUP/'result.json';r=json.loads(p.read_bytes());r['payloadSha256']='foreign';write(p,canon(r));rejected(f.install,'Foreign or unbound');assert f.posts==0
case('foreign rolled-back receipt refuses idempotent ownership',foreign_rollback)
def root_review(f):
 old=m.__file__;m.__file__=str(f.root/'delivery.py');write(Path(m.__file__),b'DUMMY_DELIVERED_INSTALLER')
 try:
  rejected(lambda:m.root_review_gate(f.payload))
  approval={'status':'APPROVED_FOR_GUARDED_EXECUTION','payloadSha256':f.payload['payloadSha256'],'installerSha256':sha(Path(m.__file__).read_bytes())};write(Path(m.__file__).with_suffix('.review.json'),canon(approval));m.root_review_gate(f.payload)
  approval['installerSha256']='foreign';write(Path(m.__file__).with_suffix('.review.json'),canon(approval));rejected(lambda:m.root_review_gate(f.payload),'Root installer review');assert not m.BACKUP.exists()
 finally:m.__file__=old
case('default execution approval binds root-private exact installer and payload before writes',root_review)
(OUT/'guard-test-results.json').write_text(json.dumps({'status':'PASSED_OFFLINE_ONLY','passed':len(results),'cases':results,'realDocker':False,'serverActions':False,'providerCalls':False},indent=2)+'\n');print('ALL',len(results),'OFFLINE GUARDS PASSED')
