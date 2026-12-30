import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {originKey,gitOrigin} from './public.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {digest,project} from './activity.mjs'

// Connect only to an existing Codex control socket. Never start a daemon or resume a thread.
export class Observer {
  constructor(home) {
    this.home=home
    this.retry=0
    this.seq=0
    this.pending=new Map()
  }
  close() {
    const child=this.child
    this.child=null
    child?.kill()
    for (const request of this.pending.values()) request(null)
    this.pending.clear()
    this.retry=Date.now()+120000
  }
  async call(method,params) {
    if (!this.child) return null
    const id=++this.seq
    return new Promise(resolve=>{
      const timer=setTimeout(()=>this.close(),1800)
      this.pending.set(id,result=>{
        clearTimeout(timer)
        this.pending.delete(id)
        resolve(result)
      })
      this.child.stdin.write(JSON.stringify({id,method,params})+'\n')
    })
  }
  async connect() {
    if (this.child) return true
    if (Date.now()<this.retry) return false
    this.retry=Date.now()+120000
    const executable=path.join(process.env.LOCALAPPDATA ?? '','Programs','OpenAI','Codex','bin','codex.exe')
    if (!fs.existsSync(executable) || !fs.existsSync(path.join(this.home,'app-server-control','app-server-control.sock'))) return false
    const child=this.child=spawn(executable,['app-server','proxy'],{
      windowsHide:true,stdio:['pipe','pipe','ignore'],env:{...process.env,CODEX_HOME:this.home}
    })
    const lost=()=>{if (this.child===child) this.close()}
    child.on('error',lost).on('exit',lost)
    child.stdin.on('error',lost)
    child.stdout.on('error',lost)
    createInterface({input:child.stdout}).on('error',lost).on('line',line=>{
      if (this.child!==child) return
      try {
        const msg=JSON.parse(line)
        if (!msg.method) this.pending.get(msg.id)?.(msg.result ?? null)
      } catch { lost() }
    })
    if (!await this.call('initialize',{clientInfo:{name:'presence_reader',title:'Presence Reader',version:'1.0'}}) || !this.child) {
      this.close()
      return false
    }
    child.stdin.write('{"method":"initialized"}\n')
    return true
  }
  async snapshot() {
    if (!await this.connect()) return null
    const list=await this.call('thread/loaded/list',{limit:50})
    if (!Array.isArray(list?.data)) {
      this.close()
      return null
    }
    const rows=await Promise.all(list.data.slice(0,50).map(async threadId=>{
      if (typeof threadId!=='string' || !threadId) return
      const response=await this.call('thread/read',{threadId,includeTurns:false})
      const thread=response?.thread
      if (thread?.id!==threadId || !['active','idle'].includes(thread.status?.type)) return
      const local=originKey(thread.cwd)
      const url=thread.gitInfo?.originUrl
      const reported=gitOrigin(url)
      const repo=url==null ? local : local && local!==reported ? undefined : reported
      return {id:digest(threadId),project:project(thread.cwd),repo,active:thread.status.type==='active',time:Date.now()}
    }))
    return rows.filter(Boolean)
  }
}
