import { Link, useOutletContext } from "react-router-dom";
import { Icon } from "../components/Icon";
import { ToolList, ToolSearch } from "../components/ToolLibrary";
import { categories, getTool } from "../data/tools";
import type { LibraryContext } from "../layout/Shell";
import { catalogTools } from "../lib/catalog";
import { usePrefs } from "../prefs/Prefs";

const covers = ["billable-hours", "json", "pdf-editor", "convert"].map(getTool).filter(tool => !!tool);
const titles = { library: "Tool library", favorites: "Favorites", recent: "Recent" };
const headings = { library: "All tools", favorites: "Starred tools", recent: "Recently used" };

export function Home() {
  const { view, localOnly, setLocalOnly, grid, setGrid, searchRef, filters, setFilters } = useOutletContext<LibraryContext>();
  const { favorites, recent, recentEnabled, setRecentEnabled } = usePrefs();
  const { query, category } = filters;
  const searching = query.trim().length > 0;
  const slugs = searching ? undefined : { library: undefined, favorites, recent: recentEnabled ? recent : [] }[view];
  const matches = catalogTools({ query, localOnly, slugs });
  const items = category === "all" ? matches : matches.filter(tool => tool.category === category);
  const categoryLabel = categories.find(item => item.id === category)?.label;
  const filtered = searching || localOnly || category !== "all";

  function clearFilters() {
    setFilters({ query: "", category: "all" });
    setLocalOnly(false);
  }

  return (
    <div className="library">
      <div className="library-intro">
        <h1>{titles[view]}<span>.</span></h1>
        <ToolSearch query={query} onChange={query => setFilters({ query, category })} first={items[0]} inputRef={searchRef} />
      </div>
      {view === "library" && !filtered && (
        <nav className="covers" aria-label="Quick access">
          {covers.map(tool => (
            <Link key={tool.slug} className="cover" data-category={tool.category} to={`/${tool.slug}`}>
              <img src={`/folio/${tool.slug}.svg`} width="240" height="135" alt="" />
              <span>{tool.name}<Icon name="arrow-up-right" /></span>
            </Link>
          ))}
        </nav>
      )}
      <div className="library-bar">
        <h2 aria-live="polite">
          {searching ? "Library results" : category === "all" ? headings[view] : categoryLabel}
          <span>{items.length}</span>
        </h2>
        <div className="library-controls">
          <label className="category-filter">
            <Icon name="filter" /> {category === "all" ? "Category" : categoryLabel} <Icon name="chevron-down" />
            <select
              aria-label="Filter by category"
              value={category}
              onChange={event => setFilters({ query, category: event.target.value as typeof category })}
            >
              {categories.map(item => (
                <option key={item.id} value={item.id}>
                  {item.label} ({item.id === "all" ? matches.length : matches.filter(tool => tool.category === item.id).length})
                </option>
              ))}
            </select>
          </label>
          <div className="view-switch" role="group" aria-label="Library layout">
            <button type="button" aria-label="List view" aria-pressed={!grid} onClick={() => setGrid(false)}><Icon name="list" /></button>
            <button type="button" aria-label="Grid view" aria-pressed={grid} onClick={() => setGrid(true)}><Icon name="grid-view" /></button>
          </div>
        </div>
      </div>
      {items.length > 0 ? (
        <ToolList items={items} grid={grid} />
      ) : (
        <div className="library-empty">
          {!searching && view === "recent" && !recentEnabled ? (
            <>
              <p>Recent tools are off. You can keep the last six tools you open in this browser.</p>
              <button className="btn" type="button" onClick={() => setRecentEnabled(true)}>Enable recent tools</button>
            </>
          ) : slugs?.length === 0 ? (
            <>
              <p>{view === "favorites" ? "Star a tool to add it to Favorites." : "Tools you open will appear here."}</p>
              <Link className="btn" to="/">Browse library</Link>
            </>
          ) : (
            <>
              <p>No matching tools.</p>
              <button className="btn ghost" type="button" onClick={clearFilters}>Clear filters</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
