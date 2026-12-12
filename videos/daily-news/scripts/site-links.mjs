const SITE_LINK = /https:\/\/aidr\.today(?:\/[^\s<>"')\]]*)?/g;

export function siteLink(url, { source, medium, campaign, content }) {
  const u = new URL(url);
  if ([...u.searchParams.keys()].some((k) => k.startsWith("utm_"))) return url;
  u.searchParams.set("utm_source", source);
  u.searchParams.set("utm_medium", medium);
  u.searchParams.set("utm_campaign", campaign);
  if (content) u.searchParams.set("utm_content", content);
  return u.toString();
}

export function tagSiteLinks(text, tag) {
  return text.replace(SITE_LINK, (match) => {
    const [, link, tail] = match.match(/^(.*?)([.,;:!?]*)$/);
    return siteLink(link, tag) + tail;
  });
}
