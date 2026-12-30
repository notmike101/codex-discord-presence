import net from 'node:net'
import {randomUUID} from 'node:crypto'

export function frame(op,data) {
  const body = Buffer.from(JSON.stringify(data))
  const head = Buffer.alloc(8)
  head.writeUInt32LE(op)
  head.writeUInt32LE(body.length,4)
  return Buffer.concat([head,body])
}
export class Rpc {
  constructor(app, pipes=Array.from({length:10},(_,i)=>'\\\\.\\pipe\\discord-ipc-'+i)) {
    if (!/^\d{17,20}$/.test(app)) throw Error('Application ID required')
    this.app = app
    this.pipes = pipes
  }
  close() {
    this.socket?.destroy()
    this.socket = null
    this.last = undefined
  }
  async connect() {
    for (const pipe of this.pipes) {
      const socket = this.socket = net.createConnection(pipe)
      let buf = Buffer.alloc(0)
      const end = ()=>{
        if (socket !== this.socket) return
        this.close()
        this.pending?.reject(Error('Disconnected'))
      }
      socket.on('error',end).on('close',end).on('data',chunk=>{
        if (socket!==this.socket) return
        buf = Buffer.concat([buf,chunk])
        try {
          while (buf.length>=8) {
            const op=buf.readUInt32LE(), size=buf.readUInt32LE(4)
            if (size>1048576 || op===2) return end()
            if (buf.length<8+size) return
            const data=JSON.parse(buf.subarray(8,8+size))
            buf=buf.subarray(8+size)
            if (op===3) socket.write(frame(4,data))
            if (op!==1 || !this.pending) continue
            if (data.evt==='ERROR') this.pending.reject(Error('Discord error'))
            else if (this.pending.nonce ? data.nonce===this.pending.nonce : data.evt==='READY')
              this.pending.resolve({
                type:data.data?.type,
                proxy:data.data?.assets?.large_image?.startsWith('mp:')===true,
                imageId:/^\d{17,20}$/.test(data.data?.assets?.large_image) ? data.data.assets.large_image : undefined,
                hasImage:Boolean(data.data?.assets?.large_image),
                displayMatched:this.pending.display===1 ? data.data?.status_display_type===1 : undefined,
                tooltipMatched:this.pending.tooltip ? this.pending.tooltip===data.data?.assets?.large_text : undefined,
                stateMatched:this.pending.state ? this.pending.state===data.data?.state : undefined,
                startMatched:this.pending.start ? data.data?.timestamps?.start===this.pending.start*1000 : undefined,
                detailsLinkMatched:this.pending.link ? data.data?.details_url===this.pending.link : undefined,
                buttonCount:data.data?.buttons?.length,
                urlCount:data.data?.metadata?.button_urls?.length,
                hasButtons:Boolean(data.data?.buttons?.length),
                hasURLs:Boolean(data.data?.metadata?.button_urls?.length)
              })
          }
        } catch { end() }
      })
      try {
        await this.request(0,{v:1,client_id:this.app})
        return
      } catch { this.close() }
    }
    throw Error('Discord unavailable')
  }
  async request(op,data) {
    let timer
    try {
      return await new Promise((resolve,reject)=>{
        this.pending={resolve,reject,nonce:data.nonce,start:data.args?.activity?.timestamps?.start,
          link:data.args?.activity?.details_url,display:data.args?.activity?.status_display_type,
          tooltip:data.args?.activity?.assets?.large_text,state:data.args?.activity?.state}
        timer=setTimeout(()=>reject(Error('Timeout')),3000)
        this.socket.write(frame(op,data))
      })
    } finally { clearTimeout(timer); this.pending=null }
  }
  async update(card) {
    if (card!==null && card.type!==3) throw Error('Watching only')
    if (!card && !this.socket) return
    const serialized=JSON.stringify(card)
    if (serialized===this.last) return
    try {
      if (!this.socket) await this.connect()
      const ack=await this.request(1,{cmd:'SET_ACTIVITY',args:{pid:process.pid,activity:card},nonce:randomUUID()})
      this.last=serialized
      if (!card) this.close()
      return ack
    } catch (err) { this.close(); throw err }
  }
}
