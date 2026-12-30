import { Suspense, useEffect, useRef, useState, type RefObject } from "react";
import { Link, NavLink, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { FavoriteButton } from "../components/FavoriteButton";
import { Icon } from "../components/Icon";
import { ToolErrorBoundary } from "../components/ToolErrorBoundary";
import { ToolFinder } from "../components/ToolLibrary";
import { categories, getTool, type ToolCategory } from "../data/tools";
import { usePrefs } from "../prefs/Prefs";

const views = { library: "Library", favorites: "Favorites", recent: "Recent" };
const filterHistoryLimit = 100;
type LibraryFilters = { query: string; category: ToolCategory | "all" };

export type LibraryContext = {
  view: keyof typeof views;
  localOnly: boolean;
  setLocalOnly: (value: boolean) => void;
  grid: boolean;
  setGrid: (value: boolean) => void;
  filters: LibraryFilters;
  setFilters: (filters: LibraryFilters) => void;
  searchRef: RefObject<HTMLInputElement | null>;
};

export function Shell() {
  const { rememberTool, setTheme } = usePrefs();
  const [localOnly, setLocalOnly] = useState(false);
  const [grid, setGrid] = useState(false);
  // Restore recent searches on Back and Forward without putting them in URLs or storage.
  const [filterHistory, setFilterHistory] = useState<{ key: string; filters: LibraryFilters }[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const [finding, setFinding] = useState(false);
  const location = useLocation();
  const [params] = useSearchParams();
  const tab = params.get("view");
  const library = location.pathname === "/";
  const view = library && (tab === "favorites" || tab === "recent") ? tab : "library";
  const current = getTool(location.pathname.slice(1).replace(/\/$/, ""));
  const category = categories.find(item => item.id === current?.category);

  function setFilters(filters: LibraryFilters) {
    setFilterHistory(previous => [
      { key: location.key, filters },
      ...previous.filter(entry => entry.key !== location.key),
    ].slice(0, filterHistoryLimit));
  }

  useEffect(() => {
    if (current) rememberTool(current.slug);
  }, [current, rememberTool]);

  useEffect(() => {
    window.scrollTo(0, 0);
    setFinding(false);
  }, [location.key]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.closest("input, textarea, select, [role=textbox]") || target.isContentEditable)) return;
      event.preventDefault();
      if (searchRef.current) {
        searchRef.current.focus();
        searchRef.current.select();
      } else {
        setFinding(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <header className="masthead">
        <div className="folio-width masthead-inner">
          <Link to="/" className="brand" aria-label="WebTools home">
            <img src="/qutzl-logo.png" width="38" height="38" alt="Qutzl" />
            WebTools
          </Link>
          <nav className="library-tabs" aria-label="Tool library">
            {Object.entries(views).map(([key, label]) => (
              <Link
                key={key}
                to={key === "library" ? "/" : `/?view=${key}`}
                aria-current={library && view === key ? "page" : undefined}
              >{label}</Link>
            ))}
          </nav>
          <div className="masthead-actions">
            {library ? (
              <button
                type="button"
                className="device-filter"
                aria-pressed={localOnly}
                aria-label="On device only"
                title="Show only tools that run on this device"
                onClick={() => setLocalOnly(!localOnly)}
              >
                <Icon name="laptop" /><span>On device only</span>
              </button>
            ) : (
              <button className="icon-btn" type="button" aria-label="Search tools" title="Search tools (/)" onClick={() => setFinding(true)}>
                <Icon name="search" />
              </button>
            )}
            <button
              type="button"
              className="icon-btn theme-toggle"
              onClick={() => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark")}
            >
              <span className="to-light" title="Switch to light mode"><Icon name="sun" /><span className="sr-only">Switch to light mode</span></span>
              <span className="to-dark" title="Switch to dark mode"><Icon name="moon" /><span className="sr-only">Switch to dark mode</span></span>
            </button>
            <NavLink to="/settings" className="icon-btn" aria-label="Settings" title="Settings"><Icon name="settings" /></NavLink>
          </div>
        </div>
      </header>
      {finding && <ToolFinder onDismiss={() => setFinding(false)} />}
      <main className="folio-width main">
        {current && (
          <div className="crumb">
            <Link to="/" className="back"><Icon name="arrow-left" /> Library</Link>
            <span>/</span> {category?.label}
            <FavoriteButton slug={current.slug} />
          </div>
        )}
        <ToolErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<p className="lede" role="status">Loading tool…</p>}>
            <Outlet context={{
              view, localOnly, setLocalOnly, grid, setGrid, searchRef,
              filters: filterHistory.find(entry => entry.key === location.key)?.filters ?? { query: "", category: "all" },
              setFilters,
            } satisfies LibraryContext} />
          </Suspense>
        </ToolErrorBoundary>
      </main>
    </>
  );
}
