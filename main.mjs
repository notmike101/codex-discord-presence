import {catalogue} from './public.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {setTimeout as sleep} from 'node:timers/promises'
import {local,hooks,activity,save,project,fallbackCard} from './activity.mjs'
import {feeds} from './feed.mjs'
import {Observer} from './server.mjs'
import {Rpc} from './rpc.mjs'

const base=import.meta.dirname
const run=path.join(base,'runtime')
const file=path.join(base,'config.json')
const home=process.env.CODEX_HOME || path.join(os.homedir(),'.codex')
function json(location) {
  try { return JSON.parse(fs.readFileSync(location,'utf8').replace(/^\uFEFF/,'')) } catch { return null }
}
const observer=new Observer(home)
const view={}
async function sample(cfg) {
  const observed=cfg.observeServer===false ? null : await observer.snapshot()
  const now=Date.now()
  let history='available', events=[]
  try { events=local(home,now) } catch { history='unavailable' }
  if (cfg.feeds!==false) events.push(...feeds(path.join(run,'feeds'),now))
  events.push(...hooks(path.join(run,'events'),now))
  events.push(...(observed ?? []))
  history+=observed ? ' + server' : ' / no server'
  const remote=cfg.remote===true ? json(path.join(run,'remote.json')) : null
  const verified=events.some(e=>e.active && (e.repo || e.privateOnly)) ? await catalogue(cfg.githubOwner) : new Map()
  return {history,card:activity(events,cfg,Date.now(),remote,verified,view)}
}
function configured(cfg) {
  return typeof cfg?.applicationId==='string' && /^\d{17,20}$/.test(cfg.applicationId)
}
async function start() {
  const lock=path.join(run,'pid')
  fs.mkdirSync(run,{recursive:true})
  const pid=json(lock)
  if (Number.isSafeInteger(pid) && pid>0) {
    try { process.kill(pid,0); return } catch {}
    fs.unlinkSync(lock)
  }
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'})
  process.on('exit',()=>{if(json(lock)===process.pid) fs.unlinkSync(lock)})
  let basic=false
  let rpc, stopping=false, lastStatus, failedImage, retryAt=0
  const stop=()=>{stopping=true}
  process.on('SIGINT',stop)
  process.on('SIGTERM',stop)
  while (!stopping && fs.existsSync(path.join(run,'enabled'))) {
    const cfg=json(file)
    let status='needs-configuration'
    try {
      if (rpc && rpc.app!==cfg?.applicationId) {
        await rpc.update(null).catch(()=>{})
        rpc.close()
        rpc=null
      }
      if (configured(cfg)) {
        rpc ??= new Rpc(cfg.applicationId)
        const {history,card}=await sample(cfg)
        status=history+' / '+(card?'watching':'idle')
        const send=async value=>{
          const plainFields=()=>{
            const {status_display_type,details_url,timestamps,...compatible}=value
            return compatible
          }
          let ack
          try { ack=await rpc.update(basic && value ? plainFields() : value) }
          catch (error) {
            if (basic || !value || error.message!=='Discord error') throw error
            ack=await rpc.update(plainFields())
            basic=true
          }
          if (ack && value) save(path.join(run,"last-ack.json"),{time:Date.now(),...ack})
          if (ack && value?.assets && !ack.hasImage) throw Error('Missing asset')
          if (ack && value?.assets?.large_image.startsWith('https://') && !ack.proxy)
            throw Error('Media proxy unavailable')
        }
        try {
          const suppressed=card?.assets && card.assets.large_image===failedImage && Date.now()<retryAt
          if (!suppressed) {
            try { await send(card) }
            catch (err) {
              if (!card?.assets) throw err
              failedImage=card.assets.large_image
              retryAt=Date.now()+300000
            }
          }
          if (card?.assets && card.assets.large_image===failedImage && Date.now()<retryAt) {
            const fallback=fallbackCard(card,cfg.art)
            if (fallback.assets) {
              try { await send(fallback) } catch { delete fallback.assets }
            }
            if (!fallback.assets) await send(fallback)
            status=fallback.assets?'watching-static':'watching-without-art'
          }
        } catch { status='discord-unavailable' }
      }
    } catch { rpc?.close() }
    if (lastStatus!==status) {
      save(path.join(run,'health.json'),{status,time:Date.now()})
      lastStatus=status
    }
    await sleep(6000)
  }
  observer.close()
  if (rpc) {
    await rpc.update(null).catch(()=>{})
    rpc.close()
  }
}
if (process.argv[2]==='--check') {
  const cfg=json(file) ?? {}
  const {history,card}=await sample(cfg)
  observer.close()
  console.log(JSON.stringify({configured:configured(cfg),history,activity:card?.state.split(' · ')[1] ?? 'idle'}))
} else if (process.argv[2]==='--project-key' && process.argv[3]) {
  console.log(project(path.resolve(process.argv[3])))
} else {
  await start()
}
