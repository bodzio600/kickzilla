import { NotFoundException, ServiceUnavailableException } from "@nestjs/common";

const label = (v: unknown) => typeof v === "string" ? v.trim().slice(0, 300) : "";
const count = (v: unknown) => /^\d+$/.test(String(v)) && Number.isSafeInteger(Number(v)) ? Number(v) : null;

export function profile(data: any, slug: string) {
  if (label(data?.slug).toLowerCase() !== slug || !("livestream" in data))
    throw new ServiceUnavailableException();
  const live = data.livestream;
  const chat = data.chatroom;
  const avatar = label(data.user?.profile_pic);
  return {
    slug, name: label(data.user?.username) || slug,
    avatar: /^https:\/\/(files|images)\.kick\.com\//i.test(avatar) ? avatar : "",
    bio: label(data.user?.bio), followers: count(data.followers_count),
    verified: data.verified === true, banned: data.is_banned === true,
    stream: live && live.is_live !== false ? {
      title: label(live.session_title), viewers: count(live.viewer_count),
      language: label(live.language), category: label(live.categories?.[0]?.name),
      mature: live.is_mature === true,
    } : null,
    recent: Array.isArray(data.recent_categories)
      ? data.recent_categories.slice(0,5).map((c:any) => label(c?.name)).filter(Boolean) : [],
    features: [
      data.is_affiliate && "Affiliate", data.vod_enabled && "VOD",
      data.subscription_enabled && "Subscriptions", data.can_host && "Hosting",
    ].filter(Boolean),
    chat: [
      chat?.followers_mode && "Followers only", chat?.subscribers_mode && "Subscribers only",
      chat?.emotes_mode && "Emotes only",
      chat?.slow_mode && ("Slow mode" + (count(chat.message_interval) ? ' (' + count(chat.message_interval) + 's)' : '')),
    ].filter(Boolean),
    updated: Date.now(),
  };
}

type Profile = ReturnType<typeof profile>;
const cache = new Map<string, Profile>();
const pending = new Map<string, Promise<Profile>>();

async function fetchProfile(slug: string) {
  const response = await fetch('https://kick.com/api/v2/channels/' + slug, {
    signal: AbortSignal.timeout(5000), redirect: "error", headers: {Accept:"application/json"},
  });
  if (response.status === 404) throw new NotFoundException("Channel not found");
  if (!response.ok) throw new ServiceUnavailableException();
  const result = profile(await response.json(), slug);
  if (cache.size >= 500) cache.delete(cache.keys().next().value!);
  cache.set(slug, result);
  return result;
}

export async function kickChannel(slug: string, refresh = false) {
  const previous = cache.get(slug);
  if (previous && Date.now() - previous.updated < (refresh ? 60000 : 86400000)) return previous;
  try {
    let request = pending.get(slug);
    if (!request) {
      if (pending.size >= 12) throw new ServiceUnavailableException();
      request = fetchProfile(slug).finally(() => pending.delete(slug));
      pending.set(slug, request);
    }
    return await request;
  } catch (error) {
    if (error instanceof NotFoundException) {
      cache.delete(slug);
      throw error;
    }
    if (previous && Date.now() - previous.updated < 172800000) return {...previous, stale:true};
    throw new ServiceUnavailableException("Kick preview unavailable");
  }
}
