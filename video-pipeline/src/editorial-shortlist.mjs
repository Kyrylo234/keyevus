const STOP_WORDS = new Set("a an and are as at be by for from has in is it of on says that the to was were will with".split(" "));

function titleWords(title) {
  return new Set(title.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu)
    ?.filter((word) => !STOP_WORDS.has(word)) ?? []);
}

function sameHeadline(a, b) {
  if (a.size < 5 || b.size < 5) return false;
  const shared = [...a].filter((word) => b.has(word)).length;
  const numbers = (words) => [...words].filter((word) => /^\d+$/.test(word)).sort().join(" ");
  return numbers(a) === numbers(b) && shared / Math.max(a.size, b.size) >= 0.85;
}

export function editorialShortlist({ asOfUtc, articles }) {
  const groups = [];
  const urls = new Map();
  for (const article of articles) {
    const words = titleWords(article.title);
    let group = urls.get(article.url) ?? groups.find((candidate) => sameHeadline(candidate.words, words));
    if (!group) {
      group = { words, articles: [] };
      groups.push(group);
    }
    urls.set(article.url, group);
    if (group.articles.some((entry) => entry.id === article.id)) continue;
    const { id, title, source, url, published_at, severity, location_country, recently_planned } = article;
    group.articles.push({ id, title, source, url, published_at, severity, location_country, recently_planned });
  }
  return {
    asOfUtc,
    articleCount: articles.length,
    groups: groups.map(({ articles: [lead, ...coverage] }) => ({ lead, coverage })),
  };
}
