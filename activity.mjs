import {originKey,fingerprint} from './public.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createHash, randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'

export const ttl = 180000
export const digest = value => createHash('sha256').update(value).digest('hex')
const key = /^[a-f0-9]{64}$/
export const snapshotTtl = 420000
const fresh = (time, now, lifetime=ttl) => Number.isSafeInteger(time) && time <= now && time > now - lifetime
export function project(cwd) {
  if (typeof cwd !== 'string' || !cwd) return digest('unknown')
  return digest(path.win32.normalize(cwd.replace(/^\\\\\?\\/, '')).replace(/\\$/, '').toLowerCase())
}
export function local(home, now) {
  const databases = []
  function open(file) {
    const db = new DatabaseSync(path.join(home, file), {readOnly:true, timeout:150})
    databases.push(db)
    return db
  }
  try {
    const history = open('thread_history_1.sqlite')
    const state = open('state_5.sqlite')
    const lookup = state.prepare('SELECT cwd FROM threads WHERE id=? AND archived=0')
    // Old interrupted runs can stay inProgress indefinitely. Only consider the latest turn.
    const rows = history.prepare(
      "SELECT t.thread_id AS id, t.started_at*1000 AS start, " +
      "(SELECT max(max(coalesce(i.created_at_ms,0),coalesce(i.completed_at_ms,0),coalesce(i.started_at_ms,0))) " +
      "FROM thread_items i WHERE i.thread_id=t.thread_id AND i.turn_id=t.turn_id) AS last " +
      "FROM thread_turns t WHERE t.status='inProgress' AND t.completed_at IS NULL " +
      "AND NOT EXISTS (SELECT 1 FROM thread_turns n WHERE n.thread_id=t.thread_id AND n.rollout_ordinal>t.rollout_ordinal)"
    ).all()
    const events = []
    for (const row of rows) {
      const time = Math.max(row.start, row.last ?? 0)
      if (!fresh(time,now)) continue
      const thread = lookup.get(row.id)
      if (thread) events.push({id:digest(row.id), project:project(thread.cwd),repo:originKey(thread.cwd), time, active:true})
    }
    return events
  } finally {
    for (const db of databases) db.close()
  }
}
export function save(file, data) {
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const tmp = file + '.' + randomUUID()
  fs.writeFileSync(tmp,JSON.stringify(data))
  fs.renameSync(tmp,file)
}
export function hook(dir, input, now) {
  const {session_id:id, cwd, hook_event_name:name} = input
  if (typeof id !== 'string' || !id || input.agent_id) return
  if (!['UserPromptSubmit','PreToolUse','PostToolUse','Stop','SessionEnd'].includes(name)) return
  save(path.join(dir,digest(id)+'.json'),{project:project(cwd),repo:originKey(cwd),time:now,active:!['Stop','SessionEnd'].includes(name)})
}
export function hooks(dir,now) {
  const events = []
  if (!fs.existsSync(dir)) return events
  for (const file of fs.readdirSync(dir)) {
    if (!/^[a-f0-9]{64}\.json$/.test(file)) continue
    const location = path.join(dir,file)
    try {
      const {project,time,active,repo} = JSON.parse(fs.readFileSync(location,'utf8'))
      if (time < now-86400000) fs.unlinkSync(location)
      else if (fresh(time,now,active ? ttl : snapshotTtl) && typeof active==='boolean' && key.test(project))
        events.push({id:file.slice(0,-5),project,time,active,repo})
    } catch {}
  }
  return events
}
function image(value) {
  if (typeof value!=='string') return
  if (/^[a-z0-9_-]{1,64}$/.test(value)) return value
  // Only explicit public asset URLs. Never derive them from event data.
  if (/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/[a-zA-Z0-9_./-]+\.(gif|webp|avif|png|jpg)$/.test(value) && value.length<=256)
    return value
}
export function fallbackCard(card,art={}) {
  const {assets,...plain}=card
  const key=(assets?.large_image===art.parallel && image(art.parallelFallback)) || image(art.fallback)
  if (!key || key.includes(':') || key===assets?.large_image) return plain
  return {...plain,assets:{...assets,large_image:key}}
}
export function remoteKey({origin,id,project}) {
  return digest([origin,id,project].join(':'))
}
export function remoteLabel(entry,cfg) {
  if (entry.source!=='snapshot' || ![entry.origin,entry.id,entry.project].every(v=>typeof v==='string' && key.test(v))) return
  const record=cfg.verifiedRemote?.[remoteKey(entry)]
  if (!record || !/^[A-Za-z0-9-]+\/[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(record.repository)) return
  if (typeof record.label==='string' && record.label.toLowerCase()===record.repository.split('/')[1].toLowerCase()) return record.label
}
export function activity(events, cfg, now, remote, verified=new Map()) {
  const latest = new Map()
  for (const e of events) {
    // Retain stop records until all earlier monitor snapshots have expired.
    const lifetime = e.source==="snapshot" || !e.active ? snapshotTtl : ttl
    if (!fresh(e.time,now,lifetime)) continue
    const prior=latest.get(e.id)
    if (!prior || e.time>prior.time || (e.time===prior.time && (!e.active || prior.active && prior.source==="snapshot"))) latest.set(e.id,e)
  }
  const active = [...latest.values()].filter(e=>e.active)
  const trusted=typeof cfg.gitSource==='string' && cfg.gitSource ? digest(cfg.gitSource) : null
  const names = new Set()
  const links = new Map()
  let privateCount = 0, sessions = active.length
  for (const id of new Set(active.map(e=>e.project))) {
    const group=active.filter(e=>e.project===id)
    const labels=new Set(group.map(e=>{
      const hasOrigin=e.source==='snapshot' && e.git!==undefined
      const alias=e.privateOnly && !hasOrigin ? remoteLabel(e,cfg) : undefined
      let identity
      if (alias) identity=fingerprint(cfg.verifiedRemote[remoteKey(e)].repository)
      else if (!e.privateOnly) identity=e.repo
      else if (trusted && e.origin===trusted && hasOrigin) identity=e.git
      const repo=identity && verified.get(identity)
      if (!repo) return
      const label=alias ?? repo.split('/')[1]
      links.set(label,'https://github.com/'+repo)
      return label
    }))
    const name=labels.size===1 ? [...labels][0] : undefined
    if (typeof name==='string' && /^[A-Za-z0-9][A-Za-z0-9 _.+-]{0,39}$/.test(name)) names.add(name)
    else privateCount++
  }
  if (cfg.remote===true && remote && fresh(remote.time,now) &&
      Number.isSafeInteger(remote.sessions) && Number.isSafeInteger(remote.projects) &&
      remote.sessions<=999 && remote.projects>0 && remote.projects<=remote.sessions) {
    privateCount += remote.projects
    sessions += remote.sessions
  }
  if (!sessions) return null
  const parts = privateCount ? ['Private projects ('+privateCount+')'] : []
  const sorted = [...names].sort()
  while (sorted.length && [...parts,sorted[0]].join(' | ').length<=110) parts.push(sorted.shift())
  if (sorted.length) parts.push('+'+sorted.length+' more')
  const card = {type:3,details:parts.join(' | '),state:sessions+' active session'+(sessions===1?'':'s')}
  const buttons=[...names].filter(name=>links.has(name)).slice(0,2).map(name=>({label:name.slice(0,32),url:links.get(name)}))
  if (buttons.length) card.buttons=buttons
  const art = cfg.art ?? {}
  const asset = (sessions>1 && image(art.parallel)) || image(art.working) || image(art.fallback)
  if (asset) card.assets = {large_image:asset,large_text:card.state}
  return card
}
