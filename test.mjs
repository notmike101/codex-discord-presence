import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as sleep} from 'node:timers/promises'
import {activity,hook,hooks,project,local,ttl,snapshotTtl,save} from './activity.mjs'
import {Rpc,frame} from './rpc.mjs'

const now=Date.now()
const root=path.join(import.meta.dirname,'runtime')
function scratch(t) {
  fs.mkdirSync(root,{recursive:true})
  const dir=fs.mkdtempSync(path.join(root,'test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
const event=(id,dir)=>({id,project:project(dir),time:now,active:true})
test('anonymous grouping, retired path labels, aggregate art and no dynamic fields',()=>{
  const cfg={publicProjects:{[project('D:\\Sample')]:'Example'},art:{parallel:'https://example.org/pet.gif'}}
  const card=activity([event('a','D:\\sample'),event('b','private'),event('c','private'),event('d','D:\\sample\\private')],cfg,now)
  assert.deepEqual(card,{type:3,status_display_type:1,timestamps:{start:Math.floor((now)/1000)},details:'Private projects (3)',state:'Codex · 4 active sessions · 3 projects',assets:{large_image:cfg.art.parallel,large_text:'3 private projects'}})
  assert.equal(activity([event('b','private')],{art:{working:'file:///secret'}},now).assets,undefined)
  assert.throws(()=>new Rpc(''))
  const events=Array.from({length:100},(_,i)=>event(i,'p'+i))
  const verified=new Map(events.map(e=>[e.project,'owner/project-'+e.id]))
  for(const e of events) e.repo=e.project
  const many=activity(events,cfg,now,null,verified)
  assert.ok(many.details.length<=128 && many.details.includes('more'))
})
test('remote opt-in, counts only, timeout and clock skew',()=>{
  const feed={sessions:3,projects:2,time:now,name:'secret'}
  assert.equal(activity([],{},now,feed),null)
  assert.deepEqual(activity([],{remote:true},now,feed),{type:3,status_display_type:1,timestamps:{start:Math.floor((now)/1000)},state:'Codex · 3 active sessions · 2 projects',details:'Private projects (2)'})
  for(const time of [now-ttl,now+1]) assert.equal(activity([],{remote:true},now,{...feed,time}),null)
})
test('SQLite active, stale, archived and completed turns plus hook deduplication',t=>{
  const dir=scratch(t)
  let db=new DatabaseSync(path.join(dir,'state_5.sqlite'))
  db.exec("CREATE TABLE threads(id,cwd,archived); INSERT INTO threads VALUES ('a','secret',0),('b','other',0),('c','hidden',1)")
  db.close()
  db=new DatabaseSync(path.join(dir,'thread_history_1.sqlite'))
  db.exec("CREATE TABLE thread_turns(thread_id,turn_id,started_at,status,completed_at,rollout_ordinal); CREATE TABLE thread_items(thread_id,turn_id,created_at_ms,completed_at_ms,started_at_ms); INSERT INTO thread_turns VALUES ('a',1,0,'inProgress',NULL,1),('b',2,0,'inProgress',NULL,2),('c',3,0,'inProgress',NULL,3)")
  for (const [id,n] of [['a',1],['c',3]]) db.prepare('INSERT INTO thread_items VALUES(?,?,?,NULL,NULL)').run(id,n,now)
  const rows=local(dir,now)
  assert.equal(rows.length,1)
  assert.deepEqual(local(dir,now+ttl),[])
  hook(dir,{session_id:'a',cwd:'secret',hook_event_name:'PostToolUse',prompt:'sensitive'},now)
  assert.equal(activity([...rows,...hooks(dir,now)],{},now).state,'Codex · 1 active session · 1 project')
  hook(dir,{session_id:'a',cwd:'secret',hook_event_name:'Stop'},now)
  assert.equal(activity([...rows,...hooks(dir,now)],{},now),null)
  db.exec("INSERT INTO thread_turns VALUES('a',4,0,'completed',1,4)")
  db.close()
  assert.deepEqual(local(dir,now),[])
})
test('real CLI, isolated mock pipe, fragmented READY, PONG, Watching and clear', {timeout:30000},async t=>{
  const dir=scratch(t)
  for (const f of ['main.mjs','hook.mjs','rpc.mjs','activity.mjs','server.mjs','feed.mjs','public.mjs']) fs.copyFileSync(f,path.join(dir,f))
  const pipe='\\\\.\\pipe\\presence-test-'+randomUUID()
  const frames=[]
  const server=net.createServer(socket=>{
    socket.on('error',()=>{})
    let buf=Buffer.alloc(0)
    socket.on('data',chunk=>{
      buf=Buffer.concat([buf,chunk])
      while(buf.length>=8 && buf.length>=8+buf.readUInt32LE(4)) {
        const op=buf.readUInt32LE(),end=8+buf.readUInt32LE(4)
        const data=JSON.parse(buf.subarray(8,end))
        buf=buf.subarray(end)
        frames.push({op,data})
        if(op===0) {
          const ready=frame(1,{evt:'READY'})
          socket.write(ready.subarray(0,3))
          setTimeout(()=>socket.write(Buffer.concat([ready.subarray(3),frame(3,{ping:1})])),20)
        } else if(op===1) socket.write(frame(1,{nonce:data.nonce}))
      }
    })
  })
  server.listen(pipe)
  await once(server,'listening')
  t.after(()=>server.close())
  const rpc=new Rpc('10000000000000000',[pipe])
  await assert.rejects(rpc.update({type:0}))
  // Redirect every connection in the isolated copy, never target Discord.
  fs.writeFileSync(path.join(dir,'mock.mjs'),"import net from 'node:net';const connect=net.createConnection;net.createConnection=()=>connect("+JSON.stringify(pipe)+")")
  const options={cwd:dir,windowsHide:true,env:{...process.env,CODEX_HOME:dir}}
  const send=name=>{
    const r=spawnSync(process.execPath,['hook.mjs'],{...options,input:JSON.stringify({session_id:'synthetic',cwd:'concealed',hook_event_name:name,prompt:'sensitive'})})
    assert.equal(r.status,0)
    assert.equal(r.stdout.length,0)
  }
  send('UserPromptSubmit')
  const events=path.join(dir,'runtime','events')
  assert.doesNotMatch(fs.readFileSync(path.join(events,fs.readdirSync(events)[0]),'utf8'),/synthetic|concealed|sensitive/)
  save(path.join(dir,'config.json'),{applicationId:'10000000000000000'})
  const enabled=path.join(dir,'runtime','enabled')
  save(enabled,true)
  const child=spawn(process.execPath,['--import','./mock.mjs','main.mjs'],options)
  const exited=once(child,'exit')
  t.after(()=>{if(child.exitCode===null) child.kill()})
  for(let i=0;i<50&&!frames.some(f=>f.op===1);i++) await sleep(100)
  send('Stop')
  for(let i=0;i<100&&frames.filter(f=>f.op===1).length<2;i++) await sleep(100)
  fs.unlinkSync(enabled)
  assert.equal((await exited)[0],0)
  assert.ok(frames.some(f=>f.op===4))
  const cards=frames.filter(f=>f.op===1).map(f=>f.data.args.activity)
  assert.ok(cards[0].timestamps.start>=Math.floor(now/1000) && cards[0].timestamps.start<=Math.floor(Date.now()/1000))
  assert.deepEqual(cards,[{type:3,status_display_type:1,details:'Private projects (1)',state:'Codex · 1 active session · 1 project',timestamps:{start:cards[0].timestamps.start}},null])
})

test('read-only app-server adapter limits returned fields and observes parallel turns',async()=>{
  const {Observer}=await import('./server.mjs')
  const obs=new Observer('')
  obs.connect=async()=>true
  obs.call=async(method,params)=>{
    if (method==='thread/loaded/list') return {data:['first','second','third']}
    assert.equal(method,'thread/read')
    assert.equal(params.includeTurns,false)
    return {thread:{id:params.threadId,cwd:'confidential',preview:'hidden',status:{type:params.threadId==='third'?'idle':'active'}}}
  }
  const rows=await obs.snapshot()
  assert.doesNotMatch(JSON.stringify(rows),/first|second|third|confidential|hidden/)
  const sampled=Date.now()
  assert.deepEqual(activity(rows,{},sampled),{type:3,status_display_type:1,timestamps:{start:Math.floor((sampled)/1000)},state:'Codex · 2 active sessions · 1 project',details:'Private projects (1)'})
})
test('reconnect after lost IPC without resending unchanged activity', {timeout:6000},async t=>{
  const pipe='\\\\.\\pipe\\presence-test-'+randomUUID()
  let calls=0, peer
  const server=net.createServer(socket=>{
    peer=socket
    socket.on('error',()=>{})
    socket.on('data',buf=>{
      if (buf.readUInt32LE()===0) socket.write(frame(1,{evt:'READY'}))
      else {
        calls++
        socket.write(frame(1,{nonce:JSON.parse(buf.subarray(8)).nonce,data:{assets:{large_image:calls===1?'10000000000000001':'mp:external/example'}}}))
      }
    })
  })
  server.listen(pipe)
  await once(server,'listening')
  const rpc=new Rpc('10000000000000000',[pipe])
  t.after(()=>{rpc.close();server.close()})
  const card={type:3,details:'Example'}
  assert.equal((await rpc.update(card)).imageId,'10000000000000001')
  await rpc.update(card)
  assert.equal(calls,1)
  const closed=once(rpc.socket,'close')
  peer.destroy()
  await closed
  assert.equal((await rpc.update(card)).imageId,undefined)
  assert.equal(calls,2)
  await rpc.update(null)
  assert.equal(calls,3)
})

test('per-source snapshots deduplicate, expire independently and force private grouping',async t=>{
  const {publish,feeds}=await import('./feed.mjs')
  const dir=scratch(t)
  const one={source:'west',time:now,sessions:[{id:'unit1',group:'classified'},{id:'unit1',group:'classified'}]}
  const two={source:'east',time:now+1,sessions:[{id:'unit1',group:'classified'},{id:'unit2',group:'classified'}]}
  publish(dir,one,now)
  publish(dir,two,now+1)
  const rows=feeds(dir,now+1)
  assert.equal(rows.length,3)
  const cfg={publicProjects:{[rows[0].project]:'forbidden'}}
  assert.deepEqual(activity(rows,cfg,now+1),{type:3,status_display_type:1,timestamps:{start:Math.floor((now+1)/1000)},state:'Codex · 2 active sessions · 1 project',details:'Private projects (1)'})
  assert.equal(feeds(dir,now+snapshotTtl).length,2)
  assert.equal(activity(feeds(dir,now+snapshotTtl+1),cfg,now+snapshotTtl+1),null)
  for (const file of fs.readdirSync(dir)) assert.doesNotMatch(file+fs.readFileSync(path.join(dir,file),'utf8'),/classified|west|east|unit1|unit2/)
  publish(dir,{...two,time:now+2,sessions:[]},now+2)
  assert.equal(activity(feeds(dir,now+2),cfg,now+2).state,'Codex · 1 active session · 1 project')
  assert.throws(()=>publish(dir,two,now+3))
  assert.throws(()=>publish(dir,one,now-1))
  assert.throws(()=>publish(dir,{...one,source:'../outside'},now))
  assert.throws(()=>publish(dir,{...one,sessions:[{id:'secret text'}]},now))
  publish(dir,{...one,time:now+3,sessions:[]},now+3)
  assert.equal(activity(feeds(dir,now+3),cfg,now+3),null)
})

test('feed CLI takes current thread from environment without exposing it',async t=>{
  const dir=scratch(t)
  for (const f of ['feed.mjs','activity.mjs','public.mjs']) fs.copyFileSync(f,path.join(dir,f))
  const run=(mode,id)=>spawnSync(process.execPath,['feed.mjs',mode],{cwd:dir,windowsHide:true,env:{...process.env,CODEX_THREAD_ID:id}})
  const {feeds}=await import('./feed.mjs')
  const sample=()=>activity([...feeds(path.join(dir,'runtime','feeds'),Date.now()),...hooks(path.join(dir,'events'),Date.now())],{},Date.now())
  for (const id of ['one','two','one']) assert.equal(run('active',id).status,0)
  assert.equal(sample().state,'Codex · 2 active sessions · 1 project')
  hook(path.join(dir,'events'),{session_id:'one',hook_event_name:'PostToolUse',cwd:dir},Date.now())
  assert.equal(sample().state,'Codex · 2 active sessions · 1 project')
  hook(path.join(dir,'events'),{session_id:'one',hook_event_name:'Stop'},Date.now())
  assert.equal(sample().state,'Codex · 1 active session · 1 project')
  assert.equal(run('stop','two').status,0)
  assert.equal(sample(),null)
  assert.equal(run('active','').status,1)
})

test('five-minute monitor tolerates jitter while native activity stays short and Stop wins',async t=>{
  const {publish,feeds}=await import('./feed.mjs')
  const dir=scratch(t), native=path.join(dir,'native')
  const data={source:'monitor',time:now,sessions:[{id:'same'}]}
  const card=time=>activity([...hooks(native,time),...feeds(dir,time)],{},time)
  const signal=(name,time)=>hook(native,{session_id:'same',cwd:'example',hook_event_name:name},time)
  signal('PreToolUse',now)
  assert.equal(card(now+180000),null)
  publish(dir,data,now)
  assert.equal(card(now+390000).state,'Codex · 1 active session · 1 project')
  assert.equal(card(now+420000),null)
  assert.throws(()=>publish(dir,data,now+420000))
  signal('Stop',now)
  assert.equal(card(now),null)
  assert.equal(card(now+390000),null)
  signal('PostToolUse',now+1)
  assert.equal(card(now+1).state,'Codex · 1 active session · 1 project')
  signal('SessionEnd',now+2)
  assert.equal(card(now+390000),null)
  publish(dir,{...data,time:now+391000},now+391000)
  assert.equal(card(now+391000).state,'Codex · 1 active session · 1 project')
  publish(dir,{...data,time:now+392000,sessions:[]},now+392000)
  assert.equal(card(now+392000),null)
  assert.deepEqual(feeds(dir,now+392000+86400001),[])
  assert.equal(fs.readdirSync(dir).filter(n=>n.endsWith('.json')).length,0)
})

test('public remote label binds verified source, session and group only',async t=>{
  const {remoteKey}=await import('./activity.mjs')
  const {publish,feeds}=await import('./feed.mjs')
  const dir=scratch(t)
  publish(dir,{source:'trusted',time:now,sessions:[{id:'one',group:'public',label:'sensitive'}]},now)
  const [entry]=feeds(dir,now)
  const allowed={repository:'owner/example',label:'Example'}
  const cfg={verifiedRemote:{[remoteKey(entry)]:allowed}}
  const {fingerprint}=await import('./public.mjs')
  const verified=new Map([[fingerprint('owner/example'),'owner/example']])
  assert.equal(activity([entry],cfg,now).details,'Private projects (1)')
  assert.deepEqual(activity([entry],cfg,now,null,verified).buttons,[{label:'Example',url:'https://github.com/owner/example'}])
  for(const field of ['origin','id','project']) assert.equal(activity([{...entry,[field]:'a'.repeat(64)}],cfg,now,null,verified).details,'Private projects (1)')
  assert.equal(activity([entry,{...entry,id:'a'.repeat(64)}],cfg,now,null,verified).details,'Private projects (1)')
  allowed.label='anything else'
  assert.equal(activity([entry],cfg,now,null,verified).details,'Private projects (1)')
})

test('only owner public repos are linked, at most two buttons',async()=>{
  const {catalogue,fingerprint}=await import('./public.mjs')
  const verified=await catalogue('owner',async url=>{
    assert.equal(url,'https://api.github.com/users/owner/repos?type=owner&per_page=100&page=1')
    return {ok:true,headers:new Map(),json:async()=>['owner/one','owner/two','owner/three','outsider/other','owner/work','owner/oops?url'].map(full_name=>({full_name,private:full_name.endsWith('/work'),visibility:'public'}))}
  })
  assert.equal(verified.size,3)
  const card=activity(['one','two','three','work'].map(n=>({...event(n,n),repo:fingerprint('owner/'+n)})),{},now,null,verified)
  assert.equal(card.details,'Private projects (1) | one | three | two')
  assert.deepEqual(card.buttons.map(b=>b.url),['https://github.com/owner/one','https://github.com/owner/three'])
})

test('trusted Git metadata requires a current public match and stores no origin',async t=>{
  const {publish,feeds}=await import('./feed.mjs')
  const {fingerprint}=await import('./public.mjs')
  const dir=scratch(t), verified=new Map([[fingerprint('owner/example'),'owner/example']])
  const sample=(source,originUrl)=>{
    publish(dir,{source:'monitor',sessions:[{id:'x',label:'ignored',gitInfo:{originUrl}}],time:now},now)
    const rows=feeds(dir,now)
    assert.doesNotMatch(fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0]),'utf8'),/owner|example|github|ignored/i)
    return activity(rows,{gitSource:source},now,null,verified)
  }
  assert.equal(sample('other','https://github.com/owner/example').buttons,undefined)
  for(const url of ['owner/example','https://github.com/owner/private','https://user@github.com/owner/example','https://github.com/owner/example?x','https://github.com.other/owner/example'])
    assert.equal(sample('monitor',url).buttons,undefined)
  assert.equal(sample('monitor','git@github.com:owner/example.git').buttons[0].url,'https://github.com/owner/example')
})

test('static recovery preserves activity and does not retry an external fallback',async ()=>{
  const {fallbackCard}=await import('./activity.mjs')
  const art={working:'https://example.org/a.gif',parallel:'https://example.org/b.gif',fallback:'one',parallelFallback:'two'}
  const card=activity([event('a','x'),event('b','x')],{art},now)
  assert.equal(fallbackCard(card,art).assets.large_image,'two')
  assert.equal(fallbackCard(card,{fallback:art.working}).assets,undefined)
  assert.equal(fallbackCard(card,art).state,card.state)
})

test('visibility loss and offline refresh remove links without losing session evidence', async t=>{
  const {catalogue,gitOrigin}=await import('./public.mjs')
  const {publish,feeds}=await import('./feed.mjs')
  const dir=scratch(t), cfg={gitSource:'monitor'}
  const originFingerprint=gitOrigin('https://github.com/Sample/Widget.git')
  publish(dir,{source:'monitor',sessions:[{id:'one',gitInfo:{originFingerprint}}],time:now},now)
  let at=now, mode='public'
  const request=async()=>{
    if(mode==='offline') throw Error('offline')
    return {ok:true,headers:new Map(),json:async()=>[{full_name:'sample/widget',visibility:mode,private:mode==='private'}]}
  }
  const sample=async()=>activity(feeds(dir,at),cfg,at,null,await catalogue('sample',request,()=>at))
  assert.equal((await sample()).buttons[0].url,'https://github.com/sample/widget')
  for(const next of ['private','public','offline']){
    at+=90001
    mode=next
    const card=await sample()
    if(next==='public') assert.equal(card.details,'widget')
    else assert.deepEqual(card,{type:3,status_display_type:1,timestamps:{start:Math.floor((at)/1000)},details:'Private projects (1)',state:'Codex · 1 active session · 1 project'})
  }
  at=now+snapshotTtl
  assert.equal(await sample(),null)
})

test('button rotation is fair, stable, and resets on visibility changes and idle',()=>{
  const view={}
  const names=['alpha','beta','gamma']
  const verified=new Map(names.map(name=>[name,'owner/'+name]))
  const sample=(ms,list=names)=>activity(list.map(name=>({...event(name,name),repo:name,time:now+ms})),
    {},now+ms,null,verified,view)
  const start=sample(0)
  const visits=new Map(names.map(name=>[name,0]))
  for(let ms=0;ms<180000;ms+=6000) {
    const card=sample(ms,[...names].reverse())
    if(ms<60000) assert.deepEqual(card,start)
    assert.equal(card.details_url,undefined)
    assert.equal(card.timestamps.start,start.timestamps.start)
    assert.equal(card.buttons.length,2)
    for(const b of card.buttons) {
      assert.equal(b.url,'https://github.com/owner/'+b.label)
      visits.set(b.label,visits.get(b.label)+1)
    }
  }
  assert.deepEqual([...visits.values()],[20,20,20])
  verified.delete('beta')
  const mixed=sample(180000)
  assert.deepEqual(mixed.buttons.map(b=>b.label),['alpha','gamma'])
  assert.doesNotMatch(JSON.stringify(mixed),/beta/)
  assert.equal(mixed.state,'Codex · 3 active sessions · 3 projects')
  assert.equal(sample(186000,['alpha','beta']).details_url,undefined)
  const single=sample(192000,['gamma'])
  assert.equal(single.details_url,single.buttons[0].url)
  assert.equal(single.timestamps.start,start.timestamps.start)
  assert.equal(sample(198000,[]),null)
  assert.equal(sample(204000).timestamps.start,Math.floor((now+204000)/1000))
  assert.equal(sample(240000).timestamps.start,Math.floor((now+240000)/1000))
})

test('overflow details include both current long names and preserve safe labels',()=>{
  const view={}
  const names=['a','b','c','d','e'].map(c=>c.repeat(40))
  const verified=new Map(names.map(n=>[n,'owner/'+n]))
  for(let ms=0;ms<=120000;ms+=6000){
    const rows=names.map(n=>({...event(n,n),repo:n}))
    const card=activity([...rows,event('private','secret')],{},now+ms,null,verified,view)
    assert.ok(card.details.length<=128)
    assert.match(card.details,/Private projects \(1\).*\+3 more/)
    for(const b of card.buttons){
      assert.ok(b.label.length<=32)
      assert.ok(card.details.includes(b.url.split('/').pop()))
    }
  }
})

test('member list state and pet hover describe the observed aggregate only',()=>{
  const art={nullSignal:true,working:'laptop',parallel:'running'}
  const one=activity([event('first','x')],{art},now)
  assert.equal(one.assets.large_text,'Null Signal · At the laptop · 1 private project')
  const two=activity([{...event('first','x'),repo:'known'},event('second','y')],{art},now,null,new Map([['known','owner/example']]))
  assert.equal(two.assets.large_text,'Null Signal · Running · 1 public / 1 private projects')
  assert.equal(two.state,'Codex · 2 active sessions · 2 projects')
  assert.equal(two.status_display_type,1)
  assert.equal(two.details_url,undefined)
  assert.equal(two.timestamps.end,undefined)
})
