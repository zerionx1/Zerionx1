"use client";
import { DragEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, GripVertical, Plus, Save, Trash2 } from "lucide-react";
type Page = {
  id: string;
  title: string;
  slug: string;
  status: "draft" | "published";
  seo_title?: string;
  seo_description?: string;
};
type Block = {
  id: string;
  page_id: string;
  block_type: string;
  title: string;
  subtitle: string;
  body: string;
  button_label: string;
  button_href: string;
  visible: boolean;
  position: number;
};
const types = [
  ["hero", "Hero"],
  ["rich_text", "Text section"],
  ["feature_grid", "Feature cards"],
  ["pricing", "Pricing"],
  ["cta", "Call to action"],
  ["notice", "Notice"],
  ["stats", "Stats"],
  ["faq", "FAQ"],
] as const;
export function CmsVisualStudio() {
  const [status,show]=useState("");
  const request=useCallback(async (url:string,init:RequestInit)=>{
    try{
     const result=await fetch(url,init);
     if(!result.ok||result.redirected||!(await result.clone().json()).ok)throw Error();
     if(init.method)show("Saved");
     return result
    }catch{
     show("Couldn’t complete the request. Check your access and retry.");
     throw Error("CMS request failed")
    }
  },[]);
  const [pages, setPages] = useState<Page[]>([]),
    [selectedId, setSelectedId] = useState(""),
    [page, setPage] = useState<Page | null>(null),
    [blocks, setBlocks] = useState<Block[]>([]),
    [selectedBlock, setSelectedBlock] = useState("");
  const current = useMemo(
    () => blocks.find((b) => b.id === selectedBlock) ?? null,
    [blocks, selectedBlock],
  );
  const loadPages = useCallback(async () => {
    const r = await request("/api/admin/cms/pages", { cache: "no-store" }),
      j = await r.json(),
      rows = j.data?.pages ?? [];
    setPages(rows);
    if (!selectedId && rows[0]?.id) setSelectedId(rows[0].id);
  }, [selectedId,request]);
  const loadPage = useCallback(async (id: string) => {
    if (!id) return;
    const r = await request(`/api/admin/cms/pages/${id}`, { cache: "no-store" }),
      j = await r.json();
    setPage(j.data?.page ?? null);
    setBlocks(j.data?.blocks ?? []);
  }, [request]);
  useEffect(() => {
    void loadPages();
  }, [loadPages]);
  useEffect(() => {
    void loadPage(selectedId);
  }, [selectedId, loadPage]);
  async function createPage() {
    const title = window.prompt("Page title"),
      slug = window.prompt("Page slug, for example: home or about");
    if (!title || !slug) return;
    await request("/api/admin/cms/pages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, slug }),
    });
    await loadPages();
  }
  async function addBlock(blockType: string) {
    if (!page) return;
    await request(`/api/admin/cms/pages/${page.id}/blocks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ blockType, position: blocks.length }),
    });
    await loadPage(page.id);
  }
  async function savePage() {
    if (!page) return;
    await request(`/api/admin/cms/pages/${page.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: page.title,
        slug: page.slug,
        status: page.status,
        seoTitle: page.seo_title ?? "",
        seoDescription: page.seo_description ?? "",
      }),
    });
    await loadPages();
  }
  async function saveBlock(b: Block) {
    await request(`/api/admin/cms/blocks/${b.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: b.title,
        subtitle: b.subtitle,
        body: b.body,
        buttonLabel: b.button_label,
        buttonHref: b.button_href,
        visible: b.visible,
        position: b.position,
      }),
    });
  }
  async function removeBlock(id: string) {
    await request(`/api/admin/cms/blocks/${id}`, { method: "DELETE" });
    if (page) await loadPage(page.id);
  }
  function updateBlock(id: string, p: Partial<Block>) {
    setBlocks((v) => v.map((b) => (b.id === id ? { ...b, ...p } : b)));
  }
  async function drop(e: DragEvent, target: number) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain"),
      source = blocks.findIndex((b) => b.id === id);
    if (source < 0 || source === target) return;
    const next = [...blocks];
    const [m] = next.splice(source, 1);
    if (!m) return;
    next.splice(target, 0, m);
    const norm = next.map((b, i) => ({ ...b, position: i }));
    setBlocks(norm);
    await Promise.all(norm.map(saveBlock));
  }
  return (
    <div className="zx-cms-studio">
      {status&&<p className="col-span-full" role="status">{status}</p>}
      <aside className="zx-cms-left">
        <div className="zx-cms-panel-head">
          <div>
            <p className="eyebrow">Pages</p>
            <h2>Site structure</h2>
          </div>
          <button onClick={() => void createPage()}>
            <Plus />
          </button>
        </div>
        <div className="zx-cms-page-list">
          {pages.map((p) => (
            <button
              key={p.id}
              className={selectedId === p.id ? "is-active" : ""}
              onClick={() => setSelectedId(p.id)}
            >
              <strong>{p.title}</strong>
              <span>/{p.slug}</span>
            </button>
          ))}
        </div>
        <p className="eyebrow zx-cms-add-label">Add block</p>
        <div className="zx-cms-block-library">
          {types.map(([k, l]) => (
            <button key={k} onClick={() => void addBlock(k)}>
              <Plus />
              {l}
            </button>
          ))}
        </div>
      </aside>
      <main className="zx-cms-canvas">
        {!page ? (
          <div className="zx-cms-empty">Create or select a page.</div>
        ) : (
          <>
            <div className="zx-cms-page-toolbar">
              <input
                value={page.title}
                onChange={(e) => setPage({ ...page, title: e.target.value })}
              />
              <input
                value={page.slug}
                onChange={(e) => setPage({ ...page, slug: e.target.value })}
              />
              <select
                value={page.status}
                onChange={(e) =>
                  setPage({
                    ...page,
                    status: e.target.value as "draft" | "published",
                  })
                }
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
              </select>
              <button
                className="zx-primary-action"
                onClick={() => void savePage()}
              >
                <Save />
                Save page
              </button>
            </div>
            <section className="zx-cms-drop-zone">
              {blocks.map((b, i) => (
                <article
                  key={b.id}
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData("text/plain", b.id)
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => void drop(e, i)}
                  onClick={() => setSelectedBlock(b.id)}
                  className={`zx-cms-block ${selectedBlock === b.id ? "is-selected" : ""}`}
                >
                  <GripVertical />
                  <div>
                    <span>{b.block_type.replaceAll("_", " ")}</span>
                    <strong>{b.title || "Untitled block"}</strong>
                    <p>{b.subtitle || b.body || "Click to edit this block."}</p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      const n = { ...b, visible: !b.visible };
                      updateBlock(b.id, { visible: n.visible });
                      void saveBlock(n);
                    }}
                  >
                    {b.visible ? <Eye /> : <EyeOff />}
                  </button>
                </article>
              ))}
            </section>
          </>
        )}
      </main>
      <aside className="zx-cms-inspector">
        <p className="eyebrow">Inspector</p>
        {!current ? (
          <p>Select a block to edit it.</p>
        ) : (
          <div className="zx-cms-fields">
            <label>
              Heading
              <input
                value={current.title}
                onChange={(e) =>
                  updateBlock(current.id, { title: e.target.value })
                }
              />
            </label>
            <label>
              Subtitle
              <input
                value={current.subtitle}
                onChange={(e) =>
                  updateBlock(current.id, { subtitle: e.target.value })
                }
              />
            </label>
            <label>
              Content
              <textarea
                rows={8}
                value={current.body}
                onChange={(e) =>
                  updateBlock(current.id, { body: e.target.value })
                }
              />
            </label>
            <label>
              Button text
              <input
                value={current.button_label}
                onChange={(e) =>
                  updateBlock(current.id, { button_label: e.target.value })
                }
              />
            </label>
            <label>
              Button link
              <input
                value={current.button_href}
                onChange={(e) =>
                  updateBlock(current.id, { button_href: e.target.value })
                }
              />
            </label>
            <button
              className="zx-primary-action"
              onClick={() => void saveBlock(current)}
            >
              <Save />
              Save block
            </button>
            <button
              className="zx-danger-action"
              onClick={() => void removeBlock(current.id)}
            >
              <Trash2 />
              Delete block
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
