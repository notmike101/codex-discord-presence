import {gitOrigin} from './public.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {digest,save,snapshotTtl,project as directoryKey} from './activity.mjs'

const valid = value=>typeof value==='string' && /^[\w.-]{1,128}$/.test(value)
const hash = value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value)

// A source owns one complete snapshot. Replacing it drops omitted sessions.
// Stable IDs deduplicate across sources and with native hooks. No feed label is public.
export function publish(dir,{source,sessions,time},now=Date.now(),localDirectory) {
  if (!valid(source) || !Array.isArray(sessions) || sessions.length>100 ||
      !Number.isSafeInteger(time) || time>now || time<=now-snapshotTtl) throw Error('Invalid snapshot')
  const file=path.join(dir,digest(source)+'.json')
  const rows=new Map()
  for (const item of sessions) {
    if (!valid(item?.id) || (item.group!==undefined && !valid(item.group))) throw Error('Invalid entry')
    const id=digest(item.id)
    const url=item.gitInfo?.originUrl
    // An unsupported origin must suppress a stale manual mapping.
    const key=item.gitInfo?.originFingerprint
    let git
    if (key!=null) git=hash(key) && url==null ? key : false
    else if (url!=null) git=gitOrigin(url) ?? false
    const project=localDirectory ? directoryKey(localDirectory) : digest('anonymous-feed:'+ (item.group ?? (git || 'unknown')))
    rows.set(id,{id,git,project})
  }
  if (fs.existsSync(file) && JSON.parse(fs.readFileSync(file,'utf8')).time>time) throw Error('Old snapshot')
  save(file,{time,sessions:[...rows.values()]})
}
export function feeds(dir,now) {
  const events=[]
  if (!fs.existsSync(dir)) return events
  for (const name of fs.readdirSync(dir)) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue
    const file=path.join(dir,name)
    try {
      if (fs.statSync(file).size>32768) continue
      const {time,sessions}=JSON.parse(fs.readFileSync(file,'utf8'))
      if (!Number.isSafeInteger(time) || time>now || !Array.isArray(sessions) || sessions.length>100) continue
      if (time<=now-snapshotTtl) {
        if (time<now-86400000) fs.unlinkSync(file)
        continue
      }
      for (const row of sessions) if (hash(row?.id) && hash(row.project)) {
        const git=row.git===undefined || hash(row.git) ? row.git : false
        events.push({id:row.id,git,project:row.project,origin:name.slice(0,-5),
          privateOnly:true,source:"snapshot",time,active:true})
      }
    } catch {}
  }
  return events
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const mode=process.argv[2]
    let data
    if (mode==='active' || mode==='stop') {
      const id=process.env.CODEX_THREAD_ID
      if (!valid(id)) throw Error()
      data={source:'doot.'+digest(id),sessions:mode==='stop'?[]:[{id}],time:Date.now()}
    } else if (mode==='snapshot') {
      let input=''
      process.stdin.setEncoding('utf8')
      for await (const chunk of process.stdin) {
        input+=chunk
        if (input.length>32768) throw Error()
      }
      data=JSON.parse(input)
    } else throw Error()
    publish(path.join(import.meta.dirname,'runtime','feeds'),data,Date.now(),mode==='active'?process.cwd():undefined)
  } catch {
    console.error('Presence snapshot rejected')
    process.exitCode=1
  }
}
