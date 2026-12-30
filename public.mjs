import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

const valid=/^[a-zA-Z0-9-]+\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/
export const fingerprint=repo=>createHash('sha256').update(repo.toLowerCase()).digest('hex')

// Exact GitHub transports only. Discard credentials, enterprise hosts and URL suffixes.
export function gitOrigin(value) {
  if(typeof value!=='string' || /\s/.test(value)) return
  const repo=value.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)(.+)$/i)?.[1].replace(/\.git$/i,'')
  if(repo && valid.test(repo)) return fingerprint(repo)
}

// Only a simple, exact local checkout. No git execution, includes, redirects or UNC access.
export function originKey(cwd) {
  if (typeof cwd!=='string' || !/^[a-z]:[\\/]/i.test(cwd)) return
  try {
    const git=path.join(cwd,'.git'), file=path.join(git,'config')
    if (!fs.lstatSync(git).isDirectory() || !fs.lstatSync(file).isFile() || fs.statSync(file).size>65536) return
    const text=fs.readFileSync(file,'utf8')
    if (/^\s*\[(include|url\s)/im.test(text)) return
    const origin=text.split(/^\s*\[/m).filter(s=>/^remote "origin"\]\s*$/im.test(s))
    if (origin.length!==1) return
    const urls=origin[0].split(/\r?\n/).filter(l=>/^\s*url\s*=/i.test(l))
    if (urls.length!==1) return
    return gitOrigin(urls[0].trim().replace(/^url\s*=\s*/i,''))
  } catch {}
}

let cache
export async function catalogue(owner,request=fetch,clock=Date.now) {
  if (typeof owner!=='string' || !/^[a-zA-Z0-9-]{1,39}$/.test(owner)) return new Map()
  if (cache?.owner===owner && cache.until>clock()) return cache.repos
  const repos=new Map()
  try {
    const signal=AbortSignal.timeout(4000)
    let pages=0
    for (let page=1;page<=6;page++) {
      pages++
      const res=await request('https://api.github.com/users/'+owner+'/repos?type=owner&per_page=100&page='+page,{signal,redirect:'error'})
      if (!res.ok) throw Error()
      for (const item of await res.json()) {
        if (item.private!==false || item.visibility!=='public' || !valid.test(item.full_name) ||
            item.full_name.split('/')[0].toLowerCase()!==owner.toLowerCase()) continue
        repos.set(fingerprint(item.full_name),item.full_name)
      }
      if (!res.headers.get('link')?.includes('rel="next"')) break
    }
    cache={owner,repos,until:clock()+pages*90000}
  } catch {
    repos.clear()
    cache={owner,repos,until:clock()+120000}
  }
  return repos
}
