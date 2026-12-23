export const checkerPath = "/dashboard/channel-checker";

export function channelName(input: string) {
  const match = input.trim().toLowerCase().match(
    /^(?:(?:https?:\/\/)?(?:www\.)?kick\.com\/)?@?([a-z0-9_-]{2,30})\/?(?:[?#].*)?$/
  );
  return match?.[1] || "";
}

export function checkerLink(slug: string) {
  return checkerPath + "?channel=" + encodeURIComponent(slug);
}
