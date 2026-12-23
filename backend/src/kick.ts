import type { Pool } from "pg";
import { NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from "@nestjs/common";

const label = (v: unknown) => typeof v === "string" ? v.trim().slice(0, 300) : "";
const count = (v: unknown) => (typeof v === "number" || typeof v === "string")
  && /^\d+$/.test(String(v)) && Number.isSafeInteger(Number(v)) ? Number(v) : null;
const seconds = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : count(v);
// Kick returns media as a string or a `{url}` object; only keep Kick-hosted
// images so a bad upstream value can never inject a foreign URL.
const image = (v: unknown) => {
  const raw = typeof v === "object" && v !== null ? (v as any).url ?? (v as any).src : v;
  const url = label(raw);
  return /^https:\/\/(files|images)\.kick\.com\//i.test(url) ? url : "";
};
// Kick start_time is "YYYY-MM-DD HH:MM:SS" in UTC; make it an ISO instant.
const iso = (v: unknown) => {
  const s = label(v);
  if (!s) return "";
  const normalized = s.includes("T") ? s : s.replace(" ", "T") + "Z";
  return Number.isFinite(Date.parse(normalized)) ? normalized : "";
};
// Social handles from the channel user, turned into links only when present.
function socials(user: any) {
  const links: { network: string; url: string }[] = [];
  const add = (network: string, base: string, value: unknown) => {
    const handle = label(value).replace(/^@/, "").replace(/^\/+|\/+$/g, "");
    if (handle && /^[A-Za-z0-9_./-]+$/.test(handle))
      links.push({ network, url: base + handle });
  };
  add("twitter", "https://x.com/", user?.twitter);
  add("instagram", "https://instagram.com/", user?.instagram);
  add("youtube", "https://youtube.com/", user?.youtube);
  add("tiktok", "https://tiktok.com/@", user?.tiktok);
  add("facebook", "https://facebook.com/", user?.facebook);
  return links;
}

export function profile(data: any, slug: string) {
  if (label(data?.slug).toLowerCase() !== slug || !("livestream" in data))
    throw new ServiceUnavailableException();
  const live = data.livestream;
  const chat = data.chatroom;
  const channelId = count(data.id);
  const flag = (value: unknown) => typeof value === "boolean" ? value : null;
  return {
    channelId, userId: count(data.user_id), createdAt: iso(chat?.created_at),
    discord: label(data.user?.discord), chatMode: flag(chat?.chat_mode) ?? label(chat?.chat_mode),
    followingMinutes: count(chat?.following_min_duration), slowSeconds: count(chat?.message_interval),
    settings: {
      VOD: flag(data.vod_enabled),
      Subscriptions: flag(data.subscription_enabled),
      Hosting: flag(data.can_host),
      "Slow mode": flag(chat?.slow_mode),
      "Followers only": flag(chat?.followers_mode),
      "Subscribers only": flag(chat?.subscribers_mode),
      "Emotes only": flag(chat?.emotes_mode),
    },
    slug, name: label(data.user?.username) || slug,
    avatar: image(data.user?.profile_pic),
    banner: image(data.banner_image) || image(data.offline_banner_image?.src) || image(data.offline_banner_image),
    bio: typeof data.user?.bio === "string" ? data.user.bio.trim().slice(0, 1000) : "", followers: count(data.followers_count),
    verified: data.verified === true, banned: data.is_banned === true,
    stream: live?.is_live === true ? {
      id: count(live.id),
      tags: Array.isArray(live.tags) ? live.tags.map(label).filter(Boolean) : [],
      title: label(live.session_title), viewers: count(live.viewer_count),
      language: label(live.language), category: label(live.categories?.[0]?.name),
      mature: live.is_mature === true,
      thumbnail: image(live.thumbnail) || (channelId
        ? `https://web.kick.com/api/v1/channels/${channelId}/thumbnail.jpeg?height=720` : ""),
      startedAt: iso(live.start_time),
    } : null,
    recent: Array.isArray(data.recent_categories)
      ? data.recent_categories.slice(0,8).map((c:any) => label(c?.name)).filter(Boolean) : [],
    features: [
      data.is_affiliate && "Affiliate", data.vod_enabled && "VOD",
      data.subscription_enabled && "Subscriptions", data.can_host && "Hosting",
    ].filter(Boolean),
    chat: [
      chat?.followers_mode && "Followers only", chat?.subscribers_mode && "Subscribers only",
      chat?.emotes_mode && "Emotes only",
      chat?.slow_mode && ("Slow mode" + (count(chat.message_interval) ? ' (' + count(chat.message_interval) + 's)' : '')),
    ].filter(Boolean),
    socials: socials(data.user),
    updated: Date.now(),
  };
}

// Clips come from the unofficial site API (not the public Kick API). Only Kick
// clip hosts are kept, so a bad upstream value can never inject a foreign URL.
const clipHost = /^https:\/\/clips\.kick\.com\//i;
const clipMedia = (v: unknown) => {
  const url = typeof v === "string" ? v.trim().slice(0, 2048) : "";
  return clipHost.test(url) ? url : "";
};
export type Clip = {
  id: string; title: string; thumbnail: string; video: string;
  duration: number | null; views: number | null; createdAt: string;
  creator: string; category: string; mature: boolean; page: string;
};

function mapClips(payload: any, slug: string): Clip[] {
  const list = Array.isArray(payload) ? payload
    : Array.isArray(payload?.clips) ? payload.clips
    : payload?.data;
  if (!Array.isArray(list)) throw new ServiceUnavailableException();
  return list.slice(0, 20).map((c: any): Clip => ({
    id: label(c?.id), title: label(c?.title) || "Untitled clip",
    thumbnail: clipMedia(c?.thumbnail_url) || image(c?.thumbnail_url),
    video: clipMedia(c?.video_url) || clipMedia(c?.clip_url),
    duration: seconds(c?.duration), views: count(c?.views) ?? count(c?.view_count),
    createdAt: iso(c?.created_at), creator: label(c?.creator?.username),
    category: label(c?.category?.name), mature: c?.is_mature === true,
    page: "https://kick.com/" + encodeURIComponent(slug) + "/clips/" + encodeURIComponent(label(c?.id)),
  })).filter((c: Clip) => /^[a-zA-Z0-9_-]+$/.test(c.id));
}

function mapVideos(payload: unknown, slug: string) {
  if (!Array.isArray(payload)) throw new ServiceUnavailableException();
  return payload.filter(v => v && typeof v === "object").map(v => {
    const uuid = label(v.video?.uuid);
    const milliseconds = count(v.duration);
    return {
      title: label(v.session_title), startedAt: iso(v.start_time),
      duration: milliseconds === null ? null : milliseconds / 1000,
      viewers: count(v.viewer_count), views: count(v.video?.views) ?? count(v.views),
      live: v.is_live === true, category: label(v.categories?.[0]?.name),
      language: label(v.language), mature: v.is_mature === true,
      thumbnail: image(v.thumbnail?.src),
      page: /^[a-zA-Z0-9_-]+$/.test(uuid) ? `https://kick.com/${slug}/videos/${uuid}` : null,
    };
  }).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const maxEntries = 500;
let retryAfter = 0;
let storage: Pool | undefined;

// The API runs as a single process. Keep hot lookups in RAM and restore long-lived
// media lists on demand after a deployment. Never persist session or playback tokens.
export function setKickStorage(pool: Pool) {
  storage = pool;
  const cleanup = () => pool.query(`DELETE FROM kick_media_cache WHERE expires_at<=now()
    OR path IN (SELECT path FROM kick_media_cache ORDER BY fetched_at DESC OFFSET 5000)`)
    .catch(()=>console.warn("Kick media cache cleanup failed"));
  void cleanup();
  const timer = setInterval(cleanup,hour);
  timer.unref();
  return () => clearInterval(timer);
}

function channelName(name: string) {
  const match = name.trim().toLowerCase().match(
    /^(?:(?:https?:\/\/)?(?:www\.)?kick\.com\/(@?[a-z0-9_-]+)\/?(?:[?#].*)?|(@?[a-z0-9_-]+))$/
  );
  const slug = (match?.[1] || match?.[2] || "").replace(/^@/, "");
  if (!/^[a-z0-9_-]{2,30}$/.test(slug))
    throw new UnprocessableEntityException("Enter a valid Kick channel name or link.");
  return slug;
}

async function requestKick(path: string) {
  if (Date.now() < retryAfter) throw new ServiceUnavailableException();
  const response = await fetch("https://kick.com/api/v2/channels/" + path, {
    signal: AbortSignal.timeout(8000), redirect: "error", headers: { Accept: "application/json" },
  });
  if (response.ok) return response.json();
  void response.body?.cancel().catch(() => {});
  if (response.status === 404) throw new NotFoundException("Channel not found");
  if (response.status === 429) {
    const value = response.headers.get("Retry-After") || "";
    const until = /^\d+$/.test(value) ? Date.now() + Number(value) * 1000 : Date.parse(value);
    retryAfter = Math.max(retryAfter, Number.isFinite(until) && until > Date.now() ? until : Date.now()+minute);
  }
  throw new ServiceUnavailableException("Kick returned HTTP " + response.status);
}

type Entry<T> = { value:T; updated:number };
type Failure = { error:ServiceUnavailableException | NotFoundException; until:number };
function remember<T>(map:Map<string,T>, key:string, value:T) {
  map.delete(key);
  if (map.size >= maxEntries) map.delete(map.keys().next().value!);
  map.set(key,value);
}

// Each upstream URL has one cache and one outstanding request. The caller
// chooses the maximum acceptable age, never a separate cache key.
function resource<T>(suffix:string, map:(data:any,slug:string)=>T, mediaTTL=0) {
  const entries = new Map<string,Entry<T>>();
  const failures = new Map<string,Failure>();
  const pending = new Map<string,Promise<T>>();
  async function load(slug:string, maxAge:number) {
    const key = slug + suffix;
    if (storage && mediaTTL && !entries.has(slug)) {
      try {
        const {rows} = await storage.query(
          "SELECT payload, fetched_at FROM kick_media_cache WHERE path=$1 AND expires_at>now()", [key]);
        if (rows[0]) {
          const entry = {value:rows[0].payload as T, updated:rows[0].fetched_at.getTime()};
          remember(entries,slug,entry);
          if (Date.now()-entry.updated < maxAge) return entry.value;
        }
      } catch { console.warn("Kick media cache read failed"); }
    }
    const started = Date.now();
    try {
      const value = map(await requestKick(key),slug);
      remember(entries,slug,{value,updated:started});
      failures.delete(slug);
      if (storage && mediaTTL) {
        try {
          await storage.query(
            `INSERT INTO kick_media_cache(path,payload,fetched_at,expires_at) VALUES($1,$2,$3,$4)
             ON CONFLICT(path) DO UPDATE SET payload=EXCLUDED.payload,
               fetched_at=EXCLUDED.fetched_at,expires_at=EXCLUDED.expires_at`,
            [key,JSON.stringify(value),new Date(started),new Date(started+mediaTTL)]);
        } catch { console.warn("Kick media cache write failed"); }
      }
      return value;
    } catch (e) {
      const missing = e instanceof NotFoundException;
      const error = missing || e instanceof ServiceUnavailableException ? e :
        new ServiceUnavailableException("Kick is unavailable. Try again later.");
      if (missing) entries.delete(slug);
      const cooldown = missing ? 10*minute : mediaTTL ? 5*minute : 30_000;
      remember(failures,slug,{error,until:Date.now()+cooldown});
      throw error;
    }
  }
  return async (slug:string, maxAge=mediaTTL, staleAge=0):Promise<T> => {
    const entry = entries.get(slug);
    if (entry && Date.now()-entry.updated < maxAge) {
      remember(entries,slug,entry);
      return entry.value;
    }
    try {
      const failure = failures.get(slug);
      if (failure && Date.now()<failure.until) throw failure.error;
      let request = pending.get(slug);
      if (!request) {
        if (pending.size >= 12) throw new ServiceUnavailableException();
        request = load(slug,maxAge).finally(()=>pending.delete(slug));
        pending.set(slug,request);
      }
      return await request;
    } catch (e) {
      if (!(e instanceof NotFoundException) && entry && Date.now()-entry.updated < staleAge)
        return {...entry.value,stale:true};
      throw e;
    }
  };
}

const getProfile = resource("",profile);
const getClips = resource("/clips?sort=view&time=all",mapClips,day);
const getVideos = resource("/videos",mapVideos,6*hour);

export function kickChannel(name:string, live=false) {
  return getProfile(channelName(name), live ? minute : day, live ? 5*minute : 2*day);
}

// Jobs never consume the stale fallback used in the dashboard.
export async function workerChannel(name:string, intervalSeconds:number) {
  const info = await getProfile(channelName(name), intervalSeconds*1000 - 500);
  if (!info.channelId || (info.stream && !info.stream.id)) throw new ServiceUnavailableException();
  return {
    id:info.channelId,
    livestream:info.stream && {id:info.stream.id, viewer_count:info.stream.viewers},
  };
}

export async function kickClips(name:string) {
  return (await getClips(channelName(name))).filter(c=>c.video).slice(0,12);
}

export async function checkChannel(name:string) {
  const slug = channelName(name);
  // Don't spend two extra requests on a typo or a blocked profile.
  const info = await kickChannel(slug,true);
  const [clips,videos] = await Promise.all([
    getClips(slug).catch(()=>null),
    getVideos(slug).catch(()=>null),
  ]);
  // A cached VOD list can still contain a stream that has since ended.
  const currentVideos = videos?.filter(video => !video.live ||
    (info.stream && video.startedAt && video.startedAt === info.stream.startedAt)) ?? null;
  return {info,clips,videos:currentVideos};
}
