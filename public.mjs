import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

const valid=/^[a-zA-Z0-9-]+\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/
export const fingerprint=repo=>createHash('sha256').update(repo.toLowerCase()).digest('hex')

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
    const name=urls[0].trim().match(/^url\s*=\s*(?:https:\/\/github\.com\/|git@github\.com:)([^\s]+)$/i)?.[1].replace(/\.git$/i,'')
    if (name && valid.test(name)) return fingerprint(name)
  } catch {}
}

let cache
export async function catalogue(owner,request=fetch) {
  if (typeof owner!=='string' || !/^[a-zA-Z0-9-]{1,39}$/.test(owner)) return new Map()
  if (cache?.owner===owner && cache.until>Date.now()) return cache.repos
  const repos=new Map()
  try {
    const signal=AbortSignal.timeout(4000)
    for (let page=1;page<=6;page++) {
      const res=await request('https://api.github.com/users/'+owner+'/repos?type=owner&per_page=100&page='+page,{signal,redirect:'error'})
      if (!res.ok) throw Error()
      for (const item of await res.json()) {
        if (item.private!==false || item.visibility!=='public' || !valid.test(item.full_name) ||
            item.full_name.split('/')[0].toLowerCase()!==owner.toLowerCase()) continue
        repos.set(fingerprint(item.full_name),item.full_name)
      }
      if (!res.headers.get('link')?.includes('rel="next"')) break
    }
    cache={owner,repos,until:Date.now()+900000}
  } catch {
    repos.clear()
    cache={owner,repos,until:Date.now()+120000}
  }
  return repos
}
