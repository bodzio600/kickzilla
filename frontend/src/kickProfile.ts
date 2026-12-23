import { api } from "./api";
import type { Profile } from "./ChannelPreview";

const profiles = new Map<string,Profile>();
const pending = new Map<string,Promise<Profile>>();

export function rememberProfile(info:Profile) {
  if (info.stale || (profiles.get(info.slug)?.updated ?? 0) > info.updated) return;
  profiles.delete(info.slug);
  if (profiles.size >= 50) profiles.delete(profiles.keys().next().value!);
  profiles.set(info.slug,info);
}

// Compare the original fetch time, not the time the browser received a cache hit.
export function readProfile(slug:string, live:boolean, poll=false) {
  const cached = profiles.get(slug);
  const age = cached && Date.now()-cached.updated;
  if (!poll && cached && age != null && age >= 0 && age < (live ? 55_000 : 86_400_000))
    return Promise.resolve(cached);
  const path = "/kick/"+slug+(live?"?live=1":"");
  const existing = pending.get(path);
  if (existing) return existing;
  const request = api<Profile>(path).then(info=>{
    rememberProfile(info);
    return info;
  }).finally(()=>pending.delete(path));
  pending.set(path,request);
  return request;
}
