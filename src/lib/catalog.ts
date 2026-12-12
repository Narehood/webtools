import { getTool, tools, type Tool } from "../data/tools.ts";

const alphabetical = [...tools].sort((a, b) => a.name.localeCompare(b.name, "en"));

type Filters = {
  query: string;
  localOnly?: boolean;
  slugs?: string[];
};

export function catalogTools({ query, localOnly = false, slugs }: Filters) {
  const source = slugs ? slugs.map(getTool).filter((tool): tool is Tool => !!tool) : alphabetical;
  const phrase = query.toLowerCase().trim().replace(/\s+/g, " ");
  const words = phrase.split(" ");
  const matches = source.filter(tool => {
    if (localOnly && !tool.local) return false;
    if (!phrase) return true;
    const text = `${tool.name} ${tool.slug} ${tool.category} ${tool.blurb}`.toLowerCase();
    return words.every(word => text.includes(word));
  });
  // Enter opens the first result, so name matches come before mentions in descriptions.
  if (phrase) {
    const rank = (tool: Tool) => {
      const name = tool.name.toLowerCase();
      if (name === phrase || tool.slug === phrase) return 3;
      if (name.startsWith(phrase)) return 2;
      return words.every(word => name.includes(word)) ? 1 : 0;
    };
    matches.sort((a, b) => rank(b) - rank(a));
  }
  return matches;
}
