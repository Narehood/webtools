import { useEffect, useRef, useState, type Ref } from "react";
import { Link, useNavigate } from "react-router-dom";
import { categories, tools, type Tool } from "../data/tools";
import { catalogTools } from "../lib/catalog";
import { FavoriteButton } from "./FavoriteButton";
import { Icon } from "./Icon";

export function ToolSearch({ query, onChange, first, inputRef, onOpen }: {
  query: string;
  onChange: (query: string) => void;
  first?: Tool;
  inputRef?: Ref<HTMLInputElement>;
  onOpen?: () => void;
}) {
  const navigate = useNavigate();
  return (
    <form className="tool-search" role="search" onSubmit={event => {
      event.preventDefault();
      if (!first) return;
      onOpen?.();
      navigate(`/${first.slug}`);
    }}>
      <Icon name="search" />
      <input
        type="search"
        ref={inputRef}
        value={query}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Escape" && query) {
            event.preventDefault();
            onChange("");
          }
        }}
        autoComplete="off"
        placeholder={`Search all ${tools.length} tools`}
        aria-label="Search tools"
        aria-keyshortcuts="/"
      />
      {!query && <kbd aria-hidden="true">/</kbd>}
    </form>
  );
}

export function ToolList({ items, grid, onOpen }: { items: Tool[]; grid?: boolean; onOpen?: () => void }) {
  return (
    <ul className={`tool-list${grid ? " tool-grid" : ""}`}>
      {items.map(tool => (
        <li key={tool.slug}>
          <Link to={`/${tool.slug}`} onClick={onOpen} title={tool.blurb}>
            <span className="tool-symbol" data-category={tool.category}><Icon name={tool.slug} /></span>
            <span className="tool-name">{tool.name}</span>
            <span className="tool-category">{categories.find(c => c.id === tool.category)?.label}</span>
            <span className="tool-place" title={tool.local ? "On device" : "This server"}>
              <Icon name={tool.local ? "laptop" : "server"} />
              <span>{tool.local ? "On device" : "This server"}</span>
            </span>
            {grid && <span className="tool-description">{tool.blurb}</span>}
          </Link>
          <FavoriteButton slug={tool.slug} />
        </li>
      ))}
    </ul>
  );
}

export function ToolFinder({ onDismiss }: { onDismiss: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const items = catalogTools({ query });
  const close = () => dialogRef.current?.close();
  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="tool-finder"
      aria-label="Find a tool"
      onClose={onDismiss}
      onKeyDown={event => event.stopPropagation()}
      onClick={event => { if (event.target === event.currentTarget) close(); }}
    >
      <div className="finder-head">
        <ToolSearch query={query} onChange={setQuery} first={items[0]} onOpen={close} />
        <button className="icon-btn" type="button" onClick={close} aria-label="Close search"><Icon name="close" /></button>
      </div>
      <p role="status" className={items.length ? "sr-only" : "empty"}>
        {items.length ? `${items.length} ${items.length === 1 ? "tool" : "tools"} found.` : "No matching tools."}
      </p>
      {items.length > 0 && <ToolList items={items} onOpen={close} />}
    </dialog>
  );
}
