"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { normalizeItineraryTagName } from "@/lib/itinerary-tags";
import type { ItineraryStop } from "@/lib/itinerary";

export type Tag = { id: string; trip_id: string; name: string };

function TagIcon({ className = "", size = 12 }: { className?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
      <path d="M7 7h.01" />
    </svg>
  );
}

function CheckIcon({ className = "", size = 12 }: { className?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function CloseIcon({ className = "", size = 12 }: { className?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function PlusIcon({ className = "", size = 12 }: { className?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function PencilIcon({ className = "", size = 12 }: { className?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    </svg>
  );
}

function TrashIcon({ className = "", size = 12 }: { className?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    </svg>
  );
}

function SearchIcon({ className = "", size = 12 }: { className?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

export function useTagCatalog() {
  const [tags, setTags] = useState<Tag[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [missingSchema, setMissingSchema] = useState(false);

  const refresh = useCallback(async (isActive: () => boolean = () => true) => {
    const { data, error: cause } = await supabase.from("itinerary_tags").select("id,trip_id,name").order("name");
    if (!isActive()) return;
    if (cause) {
      setMissingSchema(cause.code === "42P01" || cause.code === "PGRST205");
      setError("Não foi possível carregar as tags. Verifique se a atualização do sistema foi aplicada.");
      setReady(false);
      return;
    }
    setTags((data || []) as Tag[]);
    setError("");
    setMissingSchema(false);
    setReady(true);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => refresh(() => active));
    return () => {
      active = false;
    };
  }, [refresh]);

  return { tags, error, setError, ready, missingSchema, refresh };
}

export function TagPicker({
  tripId,
  userId,
  selected,
  onChange,
  onReady,
}: {
  tripId: string;
  userId: string;
  selected: string[];
  onChange: (ids: string[]) => void;
  onReady: (status: "loading" | "ready" | "unavailable") => void;
}) {
  const { tags, error, setError, ready, missingSchema, refresh } = useTagCatalog();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    onReady(ready ? "ready" : missingSchema ? "unavailable" : "loading");
  }, [ready, missingSchema, onReady]);

  const current = tags.filter((tag) => tag.trip_id === tripId);
  const selectedTags = current.filter((tag) => selected.includes(tag.id));
  const suggestions = [
    ...new Map(
      tags
        .filter((tag) => tag.trip_id !== tripId && !current.some((t) => normalizeItineraryTagName(t.name) === normalizeItineraryTagName(tag.name)))
        .map((t) => [normalizeItineraryTagName(t.name), t.name]),
    ).values(),
  ];

  async function create(value: string) {
    const clean = value.trim().replace(/\s+/gu, " ");
    if (!clean || clean.length > 80) {
      setError("Informe uma tag com até 80 caracteres.");
      return;
    }
    const existing = current.find((tag) => normalizeItineraryTagName(tag.name) === normalizeItineraryTagName(clean));
    if (existing) {
      if (!selected.includes(existing.id)) {
        onChange([...selected, existing.id]);
      }
      setName("");
      return;
    }
    setBusy(true);
    setError("");
    const { data, error: cause } = await supabase
      .from("itinerary_tags")
      .insert({ trip_id: tripId, created_by: userId, name: clean })
      .select("id")
      .single();

    if (cause) {
      setError("Não foi possível criar a tag. Verifique se ela já existe e tente novamente.");
    } else {
      onChange([...selected, data.id as string]);
      setName("");
      await refresh();
    }
    setBusy(false);
  }

  const existingMatch = current.find((tag) => normalizeItineraryTagName(tag.name) === normalizeItineraryTagName(name.trim()));

  return (
    <div className="itinerary-tag-picker" aria-label="Tags da atividade">
      <div className="itinerary-tag-picker-header">
        <label htmlFor="itinerary-tag-input-field" className="field-label">Tags da atividade</label>
        <span className="itinerary-tag-picker-hint">Agrupe por redes ou tipo (ex.: Walmart, Outlet, Farmácia)</span>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      {/* Selected tags chip container */}
      {selectedTags.length > 0 && (
        <div className="itinerary-tag-selected-list" aria-label="Tags selecionadas">
          {selectedTags.map((tag) => (
            <span key={tag.id} className="itinerary-tag-selected-chip">
              <TagIcon size={11} />
              <span>{tag.name}</span>
              <button
                type="button"
                className="itinerary-tag-remove-btn"
                onClick={() => onChange(selected.filter((id) => id !== tag.id))}
                title={`Remover tag ${tag.name}`}
                aria-label={`Remover tag ${tag.name}`}
              >
                <CloseIcon size={10} />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Input row with create/add button */}
      <div className="itinerary-tag-input-row">
        <div className="itinerary-tag-input-wrapper">
          <span className="itinerary-tag-input-icon">
            <TagIcon size={14} />
          </span>
          <input
            id="itinerary-tag-input-field"
            type="text"
            className="field-control itinerary-tag-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (name.trim()) void create(name);
              } else if (e.key === "Backspace" && !name && selected.length > 0) {
                onChange(selected.slice(0, -1));
              }
            }}
            placeholder={selected.length === 0 ? "Buscar ou criar nova tag (ex.: Walmart)..." : "Adicionar outra tag..."}
            maxLength={80}
            aria-label="Nome da tag"
          />
        </div>
        {name.trim() && (
          <button
            type="button"
            className="primary-button itinerary-tag-create-btn"
            disabled={!ready || busy}
            onClick={() => void create(name)}
          >
            <PlusIcon size={13} />
            <span>{existingMatch ? "Adicionar" : `Criar "${name.trim()}"`}</span>
          </button>
        )}
      </div>

      {/* Quick toggle chips for existing tags */}
      {ready && current.length > 0 && (
        <div className="itinerary-tag-available-section">
          <span className="itinerary-tag-available-label">Tags da viagem:</span>
          <div className="itinerary-tag-available-pills">
            {current.map((tag) => {
              const isSelected = selected.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={`itinerary-tag-available-chip ${isSelected ? "is-selected" : ""}`}
                  onClick={() => {
                    if (isSelected) {
                      onChange(selected.filter((id) => id !== tag.id));
                    } else {
                      onChange([...selected, tag.id]);
                    }
                  }}
                  aria-pressed={isSelected}
                >
                  {isSelected ? <CheckIcon size={11} /> : <PlusIcon size={11} />}
                  <span>{tag.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Suggestions from other trips */}
      {suggestions.length > 0 && (
        <div className="itinerary-tag-suggestions-row">
          <span className="itinerary-tag-suggestions-label">Reutilizar de outra viagem:</span>
          <div className="itinerary-tag-suggestions-pills">
            {suggestions.map((label) => (
              <button
                key={label}
                type="button"
                className="itinerary-tag-suggestion-chip"
                disabled={busy}
                onClick={() => void create(label)}
              >
                <PlusIcon size={10} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function TagFilter({
  tags,
  selected,
  onChange,
  onOpenManager,
}: {
  tags: { id: string; name: string; count?: number }[];
  selected: string[];
  onChange: (ids: string[]) => void;
  onOpenManager?: () => void;
}) {
  if (!tags.length && !selected.length) return null;
  const labelText = `Tags ${selected.length ? `(${selected.length})` : ""}`;

  return (
    <div className="itinerary-tag-filter-bar" role="toolbar" aria-label="Filtro de opções por tags">
      <div className="itinerary-tag-filter-header">
        <span className="itinerary-tag-filter-icon"><TagIcon size={13} /></span>
        <span className="itinerary-tag-filter-title">{labelText}</span>
      </div>

      <div className="itinerary-tag-filter-pills" role="group" aria-label="Tags disponíveis">
        {tags.map((tag) => {
          const isSelected = selected.includes(tag.id);
          return (
            <label
              key={tag.id}
              className={`itinerary-tag-filter-chip ${isSelected ? "is-active" : ""}`}
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={isSelected}
                onChange={(e) =>
                  onChange(e.target.checked ? [...selected, tag.id] : selected.filter((id) => id !== tag.id))
                }
              />
              <span className="itinerary-tag-filter-chip-name">{tag.name}</span>
              {tag.count !== undefined && tag.count > 0 && (
                <span className="itinerary-tag-filter-chip-count">{tag.count}</span>
              )}
            </label>
          );
        })}
      </div>

      {selected.length > 0 && (
        <button
          type="button"
          className="itinerary-tag-filter-clear-btn"
          onClick={() => onChange([])}
        >
          <CloseIcon size={11} />
          <span>Limpar tags</span>
        </button>
      )}

      {onOpenManager && (
        <button
          type="button"
          className="itinerary-tag-filter-manage-btn"
          onClick={onOpenManager}
          title="Gerenciar tags da viagem"
        >
          <TagIcon size={11} />
          <span>Gerenciar</span>
        </button>
      )}
    </div>
  );
}

export function TagManagerDialog({
  tripId,
  userId,
  canEdit,
  stops,
  onChanged,
  isOpen,
  onClose,
}: {
  tripId: string;
  userId: string;
  canEdit: boolean;
  stops: ItineraryStop[];
  onChanged: () => Promise<void>;
  isOpen: boolean;
  onClose: () => void;
}) {
  const { tags, error, setError, ready, refresh } = useTagCatalog();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setEditingId(null);
      setDeletingId(null);
      setError("");
      setName("");
      setSearch("");
    }
  }, [isOpen, setError]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && isOpen) {
        if (editingId) {
          setEditingId(null);
        } else if (deletingId) {
          setDeletingId(null);
        } else {
          onClose();
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, editingId, deletingId, onClose]);

  if (!isOpen) return null;

  const current = tags.filter((tag) => tag.trip_id === tripId);
  const visible = current.filter((tag) =>
    normalizeItineraryTagName(tag.name).includes(normalizeItineraryTagName(search)),
  );

  const getTagUsageCount = (tagId: string) =>
    stops.flatMap((stop) => stop.items).filter((item) => item.tags?.some((t) => t.id === tagId)).length;

  async function create() {
    const clean = name.trim().replace(/\s+/gu, " ");
    if (!clean || clean.length > 80) {
      setError("Informe uma tag com até 80 caracteres.");
      return;
    }
    if (current.some((tag) => normalizeItineraryTagName(tag.name) === normalizeItineraryTagName(clean))) {
      setError("Esta tag já existe na viagem.");
      return;
    }
    setBusy(true);
    const { error: cause } = await supabase.from("itinerary_tags").insert({
      trip_id: tripId,
      created_by: userId,
      name: clean,
    });
    if (cause) {
      setError("Não foi possível criar a tag.");
    } else {
      setName("");
      setError("");
      await refresh();
      await onChanged();
    }
    setBusy(false);
  }

  async function handleSaveRename(tag: Tag) {
    const clean = editingName.trim().replace(/\s+/gu, " ");
    if (!clean || clean.length > 80) {
      setError("Informe uma tag com até 80 caracteres.");
      return;
    }
    if (clean === tag.name) {
      setEditingId(null);
      return;
    }
    setBusy(true);
    const { error: cause } = await supabase
      .from("itinerary_tags")
      .update({ name: clean })
      .eq("id", tag.id)
      .eq("trip_id", tripId)
      .select("id")
      .single();

    if (cause) {
      setError("Não foi possível renomear. Verifique se já existe uma tag com esse nome.");
    } else {
      setEditingId(null);
      setError("");
      await refresh();
      await onChanged();
    }
    setBusy(false);
  }

  async function handleConfirmDelete(tag: Tag) {
    setBusy(true);
    const { error: cause } = await supabase
      .from("itinerary_tags")
      .delete()
      .eq("id", tag.id)
      .eq("trip_id", tripId)
      .select("id")
      .single();

    if (cause) {
      setError("Não foi possível excluir a tag.");
    } else {
      setDeletingId(null);
      setError("");
      await refresh();
      await onChanged();
    }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop itinerary-modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={modalRef}
        className="modal-card itinerary-modal itinerary-tag-manager-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="itinerary-tag-manager-title"
      >
        <header className="modal-header itinerary-modal-header">
          <div>
            <p className="eyebrow">ORGANIZAÇÃO DA VIAGEM</p>
            <h3 id="itinerary-tag-manager-title">Tags da viagem</h3>
            <p className="itinerary-modal-subtitle">
              Crie e edite tags para agrupar redes, compras ou preferências e filtrar rapidamente no seu roteiro.
            </p>
          </div>
          <button
            type="button"
            className="modal-close itinerary-modal-close"
            onClick={onClose}
            aria-label="Fechar janela de gerenciamento de tags"
          >
            <CloseIcon size={16} />
          </button>
        </header>

        {error && <p className="form-error" role="alert">{error}</p>}

        {canEdit && (
          <div className="itinerary-tag-manager-create-row">
            <input
              className="field-control"
              aria-label="Nome da nova tag"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void create();
                }
              }}
              placeholder="Criar nova tag (ex.: Walmart, Outlet)..."
            />
            <button
              type="button"
              className="primary-button"
              disabled={busy || !ready || !name.trim()}
              onClick={() => void create()}
            >
              <PlusIcon size={13} />
              <span>Adicionar tag</span>
            </button>
          </div>
        )}

        {current.length >= 4 && (
          <div className="itinerary-tag-manager-search">
            <span className="itinerary-tag-manager-search-icon"><SearchIcon size={14} /></span>
            <input
              type="text"
              className="field-control itinerary-tag-manager-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar tags cadastradas..."
              aria-label="Pesquisar tags"
            />
          </div>
        )}

        <div className="itinerary-tag-manager-content">
          {ready && !current.length && (
            <div className="itinerary-tag-manager-empty">
              <span className="itinerary-tag-manager-empty-icon"><TagIcon size={24} /></span>
              <p>Nenhuma tag cadastrada nesta viagem ainda.</p>
              <small>Crie uma acima para começar a organizar seus lugares favoritos.</small>
            </div>
          )}

          {current.length > 0 && visible.length === 0 && (
            <p className="itinerary-tag-manager-empty">Nenhuma tag encontrada para &ldquo;{search}&rdquo;.</p>
          )}

          {visible.length > 0 && (
            <ul className="itinerary-tag-manager-list" aria-label="Lista de tags cadastradas">
              {visible.map((tag) => {
                const count = getTagUsageCount(tag.id);
                const isEditing = editingId === tag.id;
                const isDeleting = deletingId === tag.id;

                if (isEditing) {
                  return (
                    <li key={tag.id} className="itinerary-tag-manager-item is-editing">
                      <div className="itinerary-tag-manager-edit-row">
                        <input
                          type="text"
                          className="field-control itinerary-tag-edit-input"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleSaveRename(tag);
                            } else if (e.key === "Escape") {
                              setEditingId(null);
                            }
                          }}
                          autoFocus
                          maxLength={80}
                        />
                        <button
                          type="button"
                          className="primary-button itinerary-tag-btn-sm"
                          disabled={busy || !editingName.trim()}
                          onClick={() => void handleSaveRename(tag)}
                        >
                          Salvar
                        </button>
                        <button
                          type="button"
                          className="secondary-button itinerary-tag-btn-sm"
                          disabled={busy}
                          onClick={() => setEditingId(null)}
                        >
                          Cancelar
                        </button>
                      </div>
                    </li>
                  );
                }

                if (isDeleting) {
                  return (
                    <li key={tag.id} className="itinerary-tag-manager-item is-deleting">
                      <div className="itinerary-tag-delete-confirm">
                        <p>
                          Excluir <strong>&ldquo;{tag.name}&rdquo;</strong>?{" "}
                          {count > 0 ? (
                            <span>Ela será removida de {count} {count === 1 ? "lugar" : "lugares"}. Os lugares continuarão salvos.</span>
                          ) : (
                            <span>Nenhum lugar está usando esta tag.</span>
                          )}
                        </p>
                        <div className="itinerary-tag-delete-actions">
                          <button
                            type="button"
                            className="danger-button itinerary-tag-btn-sm"
                            disabled={busy}
                            onClick={() => void handleConfirmDelete(tag)}
                          >
                            Excluir tag
                          </button>
                          <button
                            type="button"
                            className="secondary-button itinerary-tag-btn-sm"
                            disabled={busy}
                            onClick={() => setDeletingId(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                }

                return (
                  <li key={tag.id} className="itinerary-tag-manager-item">
                    <div className="itinerary-tag-manager-item-info">
                      <span className="itinerary-tag-badge">
                        <TagIcon size={12} />
                        <span>{tag.name}</span>
                      </span>
                      <span className="itinerary-tag-usage">
                        {count > 0 ? `${count} ${count === 1 ? "lugar" : "lugares"}` : "Sem lugares vinculados"}
                      </span>
                    </div>
                    {canEdit && (
                      <div className="itinerary-tag-manager-item-actions">
                        <button
                          type="button"
                          className="itinerary-tag-action-icon-btn"
                          title={`Renomear ${tag.name}`}
                          aria-label={`Renomear tag ${tag.name}`}
                          disabled={busy}
                          onClick={() => {
                            setEditingId(tag.id);
                            setEditingName(tag.name);
                            setDeletingId(null);
                          }}
                        >
                          <PencilIcon size={13} />
                        </button>
                        <button
                          type="button"
                          className="itinerary-tag-action-icon-btn is-danger"
                          title={`Excluir ${tag.name}`}
                          aria-label={`Excluir tag ${tag.name}`}
                          disabled={busy}
                          onClick={() => {
                            setDeletingId(tag.id);
                            setEditingId(null);
                          }}
                        >
                          <TrashIcon size={13} />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <footer className="itinerary-modal-footer">
          <button type="button" className="secondary-button" onClick={onClose}>
            Concluir
          </button>
        </footer>
      </div>
    </div>
  );
}

/**
 * Backwards-compatible TagManager wrapper that can either be used inline or as a trigger button.
 */
export function TagManager({
  tripId,
  userId,
  canEdit,
  stops,
  onChanged,
}: {
  tripId: string;
  userId: string;
  canEdit: boolean;
  stops: ItineraryStop[];
  onChanged: () => Promise<void>;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const { tags } = useTagCatalog();
  const current = tags.filter((tag) => tag.trip_id === tripId);

  return (
    <>
      <div className="itinerary-tag-manager-trigger-wrapper">
        <button
          type="button"
          className="secondary-button itinerary-manage-tags-btn"
          onClick={() => setModalOpen(true)}
          title="Gerenciar tags da viagem"
        >
          <TagIcon size={13} />
          <span>Gerenciar tags {current.length > 0 ? `(${current.length})` : ""}</span>
        </button>
      </div>

      <TagManagerDialog
        tripId={tripId}
        userId={userId}
        canEdit={canEdit}
        stops={stops}
        onChanged={onChanged}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}
