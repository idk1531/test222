"use client";

import React, { useMemo, useState } from "react";
import type { CardData } from "./KnowledgeCardNode";
import type { CardPaperTheme } from "./CardPaperSections";
import { useCardEdit } from "./CardPaperEditor";
import { MathText } from "./MathText";
import {
  ALL_CARD_PAPER_FIELDS,
  CARD_PAPER_FIELD_LABELS,
  CROSS_SYSTEM_TARGET_KIND_LABELS,
  createLinkedCrossSystemRef,
  createUnbuiltCrossSystemRef,
  formatSourceFieldLabel,
  formatStatusTag,
  getUnbuiltAndDanglingRefs,
  listCitableTargetsForSystem,
  resolveCrossSystemRef,
  type CardPaperField,
  type CardPaperRecord,
  type CrossSystemRef,
  type CrossSystemRefTargetKind,
} from "@/lib/cardPapers";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Link2,
  Plus,
  Trash2,
  Unlink,
} from "lucide-react";

const UI_FONT = "'Varela Round', sans-serif";
const TARGET_KINDS: CrossSystemRefTargetKind[] = ["reading", "perspective", "output-entry"];

function findPaperIdForSource(
  papers: CardPaperRecord[],
  sourceField: CardPaperField,
  sourceInquiryId?: string,
): string | undefined {
  return papers.find(
    (p) =>
      p.field === sourceField &&
      (!sourceField.startsWith("inquiry-") || p.inquiryId === sourceInquiryId),
  )?.id;
}

/** Inline binder to turn a 〔未建〕 or dangling ref into a linked cross-system reference. */
function BindExistingRefForm({
  card,
  targetRef,
  allCards,
  theme,
  onCancel,
  onBind,
}: {
  card: CardData;
  targetRef: CrossSystemRef;
  allCards: Array<Record<string, any>>;
  theme: CardPaperTheme;
  onCancel: () => void;
  onBind: (next: CrossSystemRef) => void;
}) {
  const otherSystems = useMemo(
    () => allCards.filter((c) => c && c.id !== card.id),
    [allCards, card.id],
  );
  const [selectedSystemId, setSelectedSystemId] = useState<string>(
    otherSystems.find((c) => c.id === targetRef.targetSystemId)?.id || otherSystems[0]?.id || "",
  );
  const [targetKind, setTargetKind] = useState<CrossSystemRefTargetKind>(targetRef.targetKind);

  const selectedSystem = otherSystems.find((c) => c.id === selectedSystemId);
  const citable = useMemo(
    () => (selectedSystem ? listCitableTargetsForSystem(selectedSystem) : null),
    [selectedSystem],
  );
  const options =
    targetKind === "reading"
      ? citable?.readings || []
      : targetKind === "perspective"
        ? citable?.perspectives || []
        : citable?.outputEntries || [];

  const [selectedItemId, setSelectedItemId] = useState<string>(options[0]?.itemId || "");
  const effectiveItem = options.find((o) => o.itemId === selectedItemId) || options[0];

  if (!otherSystems.length) {
    return (
      <div
        className="mt-2 rounded border p-2 text-[10px]"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg, color: theme.mutedTextColor }}
      >
        目前工作區沒有其他知識系統可綁定；請先建立目標知識系統，再回來連結。
        <button type="button" onClick={onCancel} className="ml-2 underline">
          取消
        </button>
      </div>
    );
  }

  return (
    <div
      className="mt-2 rounded border p-2.5 space-y-2 text-[11px] print:hidden"
      style={{ borderColor: theme.accentColor, backgroundColor: theme.paperBg, color: theme.textColor }}
    >
      <div className="font-bold text-[10px]" style={{ color: theme.accentColor, fontFamily: UI_FONT }}>
        綁定至既有知識系統（僅限別的系統的 讀法 ｜ 視角 ｜ 輸出條目）
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        <select
          value={selectedSystemId}
          onChange={(e) => {
            setSelectedSystemId(e.target.value);
            setSelectedItemId("");
          }}
          className="rounded border px-2 py-1 text-[11px]"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
        >
          {otherSystems.map((sys) => (
            <option key={sys.id} value={sys.id}>
              {sys.title || sys.id}
            </option>
          ))}
        </select>
        <select
          value={targetKind}
          onChange={(e) => {
            setTargetKind(e.target.value as CrossSystemRefTargetKind);
            setSelectedItemId("");
          }}
          className="rounded border px-2 py-1 text-[11px]"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
        >
          {TARGET_KINDS.map((kind) => {
            const count =
              kind === "reading"
                ? citable?.readings.length || 0
                : kind === "perspective"
                  ? citable?.perspectives.length || 0
                  : citable?.outputEntries.length || 0;
            return (
              <option key={kind} value={kind}>
                {CROSS_SYSTEM_TARGET_KIND_LABELS[kind]}（{count}）
              </option>
            );
          })}
        </select>
      </div>
      {options.length > 0 ? (
        <select
          value={effectiveItem?.itemId || ""}
          onChange={(e) => setSelectedItemId(e.target.value)}
          className="w-full rounded border px-2 py-1 text-[11px]"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
        >
          {options.map((opt) => (
            <option key={`${opt.inquiryId || ""}:${opt.itemId}`} value={opt.itemId}>
              {opt.label}
            </option>
          ))}
        </select>
      ) : (
        <p className="text-[10px] italic" style={{ color: theme.mutedTextColor }}>
          「{selectedSystem?.title}」目前尚無可引用的{CROSS_SYSTEM_TARGET_KIND_LABELS[targetKind]}
          {targetKind === "output-entry" ? "（註：輸出開頭一段不可被引用，僅條目可被引用）" : ""}。
        </p>
      )}
      <div className="flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          className="rounded border px-2 py-0.5 text-[10px]"
          style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
        >
          取消
        </button>
        <button
          type="button"
          disabled={!effectiveItem}
          onClick={() => {
            if (!effectiveItem || !selectedSystem) return;
            onBind({
              ...targetRef,
              state: "linked",
              targetKind,
              targetSystemId: selectedSystem.id,
              targetSystemTitle: selectedSystem.title || selectedSystem.id,
              ...(targetKind === "output-entry" && effectiveItem.inquiryId
                ? { targetInquiryId: effectiveItem.inquiryId }
                : { targetInquiryId: undefined }),
              targetItemId: effectiveItem.itemId,
              targetItemLabel: effectiveItem.label,
            });
          }}
          className="rounded border px-2.5 py-0.5 text-[10px] font-bold disabled:opacity-40"
          style={{ borderColor: theme.accentColor, backgroundColor: theme.accentColor, color: "#fff" }}
        >
          確認綁定
        </button>
      </div>
    </div>
  );
}

/**
 * Reusable panel rendered on ANY field paper:
 *   跨系統引用：任何欄位 ──→ 別的系統的 讀法 ｜ 視角 ｜ 輸出條目
 * Also lets the author record a 〔未建〕引用 directly from any field.
 */
export function CrossSystemRefsPanel({
  card,
  sourceField,
  sourceInquiryId,
  subSlotSuggestions = [],
  allCards,
  theme,
  onOpenSystem,
}: {
  card: CardData;
  sourceField: CardPaperField;
  sourceInquiryId?: string;
  subSlotSuggestions?: string[];
  allCards: Array<Record<string, any>>;
  theme: CardPaperTheme;
  onOpenSystem?: (cardId: string) => void;
}) {
  const ed = useCardEdit();
  const editable = !!ed?.editable;
  const allRefs = useMemo(() => card.crossSystemRefs || [], [card.crossSystemRefs]);
  const fieldRefs = useMemo(
    () =>
      allRefs.filter(
        (r) =>
          r.sourceField === sourceField &&
          (!sourceField.startsWith("inquiry-") || r.sourceInquiryId === sourceInquiryId),
      ),
    [allRefs, sourceField, sourceInquiryId],
  );
  const otherSystems = useMemo(
    () => allCards.filter((c) => c && c.id !== card.id),
    [allCards, card.id],
  );

  const [showAdd, setShowAdd] = useState(false);
  const [addMode, setAddMode] = useState<"linked" | "unbuilt">(
    otherSystems.length > 0 ? "linked" : "unbuilt",
  );
  const [sourceSubSlot, setSourceSubSlot] = useState("");
  const [targetSystemId, setTargetSystemId] = useState(otherSystems[0]?.id || "");
  const [targetKind, setTargetKind] = useState<CrossSystemRefTargetKind>("reading");
  const [targetItemId, setTargetItemId] = useState("");
  const [unbuiltSystemTitle, setUnbuiltSystemTitle] = useState("");
  const [unbuiltItemLabel, setUnbuiltItemLabel] = useState("");
  const [note, setNote] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [bindingId, setBindingId] = useState<string | null>(null);

  const selectedSystem = otherSystems.find((c) => c.id === targetSystemId) || otherSystems[0];
  const citable = useMemo(
    () => (selectedSystem ? listCitableTargetsForSystem(selectedSystem) : null),
    [selectedSystem],
  );
  const options =
    targetKind === "reading"
      ? citable?.readings || []
      : targetKind === "perspective"
        ? citable?.perspectives || []
        : citable?.outputEntries || [];
  const effectiveOption = options.find((o) => o.itemId === targetItemId) || options[0];

  if (!editable && fieldRefs.length === 0) return null;

  const resetForm = () => {
    setSourceSubSlot("");
    setNote("");
    setUnbuiltSystemTitle("");
    setUnbuiltItemLabel("");
    setErrorMsg("");
    setShowAdd(false);
  };

  const handleAdd = () => {
    if (!editable) return;
    setErrorMsg("");
    if (addMode === "linked") {
      if (!selectedSystem || !effectiveOption) {
        setErrorMsg("目前沒有可選的目標項目，可切換為「〔未建〕引用」。");
        return;
      }
      const res = createLinkedCrossSystemRef(card.id, {
        sourceField,
        sourceInquiryId,
        sourceSubSlot,
        targetKind,
        targetSystemId: selectedSystem.id,
        targetSystemTitle: selectedSystem.title || selectedSystem.id,
        targetInquiryId: effectiveOption.inquiryId,
        targetItemId: effectiveOption.itemId,
        targetItemLabel: effectiveOption.label,
        note,
      });
      if (!res.ok) {
        setErrorMsg(res.reason);
        return;
      }
      ed?.patch({ crossSystemRefs: [...allRefs, res.ref] });
      resetForm();
    } else {
      if (!unbuiltSystemTitle.trim()) {
        setErrorMsg("請輸入目標知識系統名稱（將自動登錄到卡頭〔未建〕引用）。");
        return;
      }
      const ref = createUnbuiltCrossSystemRef({
        sourceField,
        sourceInquiryId,
        sourceSubSlot,
        targetKind,
        targetSystemTitle: unbuiltSystemTitle,
        targetItemLabel: unbuiltItemLabel,
        note,
      });
      ed?.patch({ crossSystemRefs: [...allRefs, ref] });
      resetForm();
    }
  };

  const handleRemove = (refId: string) => {
    ed?.patch({ crossSystemRefs: allRefs.filter((r) => r.id !== refId) });
  };

  const handleReplace = (next: CrossSystemRef) => {
    ed?.patch({ crossSystemRefs: allRefs.map((r) => (r.id === next.id ? next : r)) });
    setBindingId(null);
  };

  return (
    <div
      className="rounded-sm border p-2.5 space-y-2 text-[11px]"
      style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Link2 className="h-3.5 w-3.5 flex-shrink-0" style={{ color: theme.accentColor }} />
          <span className="font-bold text-[11px]" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
            跨系統引用（{fieldRefs.length}）
          </span>
          <span className="text-[10px] truncate" style={{ color: theme.mutedTextColor }}>
            ──→ 別的系統的 讀法 ｜ 視角 ｜ 輸出條目
          </span>
        </div>
        {editable && (
          <button
            type="button"
            onClick={() => {
              setAddMode(otherSystems.length > 0 ? "linked" : "unbuilt");
              setShowAdd((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold print:hidden"
            style={{ borderColor: theme.accentColor, color: theme.accentColor }}
          >
            <Plus className="h-3 w-3" /> {showAdd ? "收合" : "新增引用"}
          </button>
        )}
      </div>

      {fieldRefs.length > 0 && (
        <div className="space-y-1.5">
          {fieldRefs.map((ref) => {
            const resolved = resolveCrossSystemRef(ref, allCards, card.id);
            const isExpanded = !!expandedIds[ref.id];
            const isUnbuiltOrMissing =
              resolved.status === "unbuilt" ||
              resolved.status === "missing-system" ||
              resolved.status === "missing-item";
            return (
              <div
                key={ref.id}
                className="rounded border px-2.5 py-1.5 space-y-1"
                style={{
                  borderColor: isUnbuiltOrMissing ? "#d97706" : theme.borderColor,
                  backgroundColor: theme.paperBg,
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {ref.sourceSubSlot && (
                      <span
                        className="rounded border px-1.5 py-0.2 text-[9px] font-semibold"
                        style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
                      >
                        {ref.sourceSubSlot}
                      </span>
                    )}
                    {isUnbuiltOrMissing ? (
                      <span className="rounded bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.2 text-[9px] font-bold">
                        {resolved.status === "unbuilt" ? "〔未建〕" : "〔未建／待補〕"}
                      </span>
                    ) : resolved.status === "invalid-self" ? (
                      <span className="rounded bg-rose-100 text-rose-900 border border-rose-300 px-1.5 py-0.2 text-[9px] font-bold">
                        ⚠ 不可引用自身
                      </span>
                    ) : null}
                    <span
                      className="rounded border px-1.5 py-0.2 text-[9px] font-bold"
                      style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                    >
                      {CROSS_SYSTEM_TARGET_KIND_LABELS[ref.targetKind]}
                    </span>
                    <span className="font-bold text-[11px]" style={{ color: theme.headingColor }}>
                      {resolved.systemTitle}
                    </span>
                    <span style={{ color: theme.mutedTextColor }}>→</span>
                    <span className="text-[11px]" style={{ color: theme.textColor }}>
                      {resolved.itemLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0 print:hidden">
                    {resolved.status === "resolved" && resolved.previewText && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIds((prev) => ({ ...prev, [ref.id]: !prev[ref.id] }))
                        }
                        className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9px]"
                        style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
                      >
                        {isExpanded ? <ChevronDown className="h-2.5 w-2.5" /> : <ChevronRight className="h-2.5 w-2.5" />}
                        預覽
                      </button>
                    )}
                    {resolved.status === "resolved" && ref.targetSystemId && onOpenSystem && (
                      <button
                        type="button"
                        onClick={() => onOpenSystem(ref.targetSystemId!)}
                        className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9px] font-semibold"
                        style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                        title={`開啟「${resolved.systemTitle}」知識系統`}
                      >
                        前往 <ExternalLink className="h-2.5 w-2.5" />
                      </button>
                    )}
                    {editable && isUnbuiltOrMissing && (
                      <button
                        type="button"
                        onClick={() => setBindingId(bindingId === ref.id ? null : ref.id)}
                        className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9px] font-semibold text-amber-800 border-amber-400"
                      >
                        綁定系統
                      </button>
                    )}
                    {editable && (
                      <button
                        type="button"
                        onClick={() => handleRemove(ref.id)}
                        className="p-0.5 text-slate-400 hover:text-rose-600"
                        title="刪除此跨系統引用"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
                {ref.note && (
                  <p className="text-[10px] leading-relaxed" style={{ color: theme.mutedTextColor }}>
                    說明：{ref.note}
                  </p>
                )}
                {isExpanded && resolved.status === "resolved" && (
                  <div
                    className="mt-1 rounded border p-2 text-[11px] space-y-1 leading-relaxed"
                    style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
                  >
                    {resolved.statusTag && (
                      <div className="text-[9px] font-mono font-bold" style={{ color: theme.accentColor }}>
                        {formatStatusTag(resolved.statusTag, resolved.statusNote)}
                      </div>
                    )}
                    <MathText text={resolved.previewText || ""} />
                    {resolved.failureMode && (
                      <div className="text-[10px] border-t pt-1" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
                        失效模式：{resolved.failureMode}
                      </div>
                    )}
                  </div>
                )}
                {bindingId === ref.id && editable && (
                  <BindExistingRefForm
                    card={card}
                    targetRef={ref}
                    allCards={allCards}
                    theme={theme}
                    onCancel={() => setBindingId(null)}
                    onBind={handleReplace}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {showAdd && editable && (
        <div
          className="rounded border p-2.5 space-y-2 print:hidden"
          style={{ borderColor: theme.accentColor, backgroundColor: theme.paperBg }}
        >
          <div className="flex flex-wrap items-center gap-2 text-[10px]" style={{ fontFamily: UI_FONT }}>
            <button
              type="button"
              onClick={() => setAddMode("linked")}
              disabled={otherSystems.length === 0}
              className="rounded border px-2 py-0.5 font-bold disabled:opacity-40"
              style={{
                borderColor: addMode === "linked" ? theme.accentColor : theme.borderColor,
                backgroundColor: addMode === "linked" ? `${theme.accentColor}22` : "transparent",
                color: addMode === "linked" ? theme.accentColor : theme.mutedTextColor,
              }}
            >
              引用既有系統
            </button>
            <button
              type="button"
              onClick={() => setAddMode("unbuilt")}
              className="rounded border px-2 py-0.5 font-bold"
              style={{
                borderColor: addMode === "unbuilt" ? "#d97706" : theme.borderColor,
                backgroundColor: addMode === "unbuilt" ? "#fef3c722" : "transparent",
                color: addMode === "unbuilt" ? "#b45309" : theme.mutedTextColor,
              }}
            >
              新增〔未建〕引用（同步列於卡頭）
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <div>
              <label className="block text-[9px] font-bold mb-0.5" style={{ color: theme.mutedTextColor }}>
                來源子欄（選填）
              </label>
              <input
                list={subSlotSuggestions.length ? `subslot-${sourceField}-${sourceInquiryId || "top"}` : undefined}
                value={sourceSubSlot}
                onChange={(e) => setSourceSubSlot(e.target.value)}
                placeholder="例：條目 1 / 分支 2 / 讀法"
                className="w-full rounded border px-2 py-1 text-[11px]"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
              />
              {subSlotSuggestions.length > 0 && (
                <datalist id={`subslot-${sourceField}-${sourceInquiryId || "top"}`}>
                  {subSlotSuggestions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              )}
            </div>
            <div>
              <label className="block text-[9px] font-bold mb-0.5" style={{ color: theme.mutedTextColor }}>
                目標類型（僅限三種）
              </label>
              <select
                value={targetKind}
                onChange={(e) => {
                  setTargetKind(e.target.value as CrossSystemRefTargetKind);
                  setTargetItemId("");
                }}
                className="w-full rounded border px-2 py-1 text-[11px]"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
              >
                {TARGET_KINDS.map((kind) => {
                  const countSuffix =
                    addMode === "linked" && citable
                      ? `（${
                          kind === "reading"
                            ? citable.readings.length
                            : kind === "perspective"
                              ? citable.perspectives.length
                              : citable.outputEntries.length
                        }）`
                      : "";
                  return (
                    <option key={kind} value={kind}>
                      {CROSS_SYSTEM_TARGET_KIND_LABELS[kind]}
                      {countSuffix}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {addMode === "linked" ? (
            <div className="space-y-1.5">
              <div>
                <label className="block text-[9px] font-bold mb-0.5" style={{ color: theme.mutedTextColor }}>
                  目標知識系統（限別的系統）
                </label>
                <select
                  value={selectedSystem?.id || ""}
                  onChange={(e) => {
                    setTargetSystemId(e.target.value);
                    setTargetItemId("");
                  }}
                  className="w-full rounded border px-2 py-1 text-[11px]"
                  style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
                >
                  {otherSystems.map((sys) => (
                    <option key={sys.id} value={sys.id}>
                      {sys.title || sys.id}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[9px] font-bold mb-0.5" style={{ color: theme.mutedTextColor }}>
                  選擇目標{CROSS_SYSTEM_TARGET_KIND_LABELS[targetKind]}
                  {targetKind === "output-entry" ? "（開頭一段不可引用）" : ""}
                </label>
                {options.length > 0 ? (
                  <select
                    value={effectiveOption?.itemId || ""}
                    onChange={(e) => setTargetItemId(e.target.value)}
                    className="w-full rounded border px-2 py-1 text-[11px]"
                    style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
                  >
                    {options.map((opt) => (
                      <option key={`${opt.inquiryId || ""}:${opt.itemId}`} value={opt.itemId}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-dashed px-2 py-1.5 text-[10px]" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
                    <span>
                      「{selectedSystem?.title}」尚無{CROSS_SYSTEM_TARGET_KIND_LABELS[targetKind]}。
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setUnbuiltSystemTitle(selectedSystem?.title || "");
                        setAddMode("unbuilt");
                      }}
                      className="underline font-semibold"
                      style={{ color: theme.accentColor }}
                    >
                      改記為〔未建〕引用
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <div>
                <label className="block text-[9px] font-bold mb-0.5" style={{ color: theme.mutedTextColor }}>
                  目標知識系統名稱（尚未建立）
                </label>
                <input
                  value={unbuiltSystemTitle}
                  onChange={(e) => setUnbuiltSystemTitle(e.target.value)}
                  placeholder="例：熵與統計詮釋"
                  className="w-full rounded border px-2 py-1 text-[11px]"
                  style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
                />
              </div>
              <div>
                <label className="block text-[9px] font-bold mb-0.5" style={{ color: theme.mutedTextColor }}>
                  目標{CROSS_SYSTEM_TARGET_KIND_LABELS[targetKind]}名稱（選填）
                </label>
                <input
                  value={unbuiltItemLabel}
                  onChange={(e) => setUnbuiltItemLabel(e.target.value)}
                  placeholder={`例：待建${CROSS_SYSTEM_TARGET_KIND_LABELS[targetKind]}`}
                  className="w-full rounded border px-2 py-1 text-[11px]"
                  style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[9px] font-bold mb-0.5" style={{ color: theme.mutedTextColor }}>
              引用說明（選填）
            </label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="為何在此欄位引用這個項目？"
              className="w-full rounded border px-2 py-1 text-[11px]"
              style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
            />
          </div>

          {errorMsg && <p className="text-[10px] font-semibold text-rose-600">{errorMsg}</p>}

          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={resetForm}
              className="rounded border px-2 py-0.5 text-[10px]"
              style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleAdd}
              className="rounded border px-2.5 py-0.5 text-[10px] font-bold"
              style={{ borderColor: theme.accentColor, backgroundColor: theme.accentColor, color: "#fff" }}
            >
              {addMode === "linked" ? "加入引用" : "登錄〔未建〕引用"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 卡頭 dedicated section: 〔未建〕引用 registry.
 * Automatically surfaces every unbuilt ref and any linked ref whose target system/item is missing.
 */
export function UnbuiltRefsManager({
  card,
  papers,
  allCards,
  theme,
  onNavigatePaper,
}: {
  card: CardData;
  papers: CardPaperRecord[];
  allCards: Array<Record<string, any>>;
  theme: CardPaperTheme;
  onNavigatePaper?: (paperId: string) => void;
}) {
  const ed = useCardEdit();
  const editable = !!ed?.editable;
  const allRefs = card.crossSystemRefs || [];
  const inquiries = card.inquiries || [];
  const pendingRefs = useMemo(
    () => getUnbuiltAndDanglingRefs(card, allCards),
    [card, allCards],
  );

  const [showAdd, setShowAdd] = useState(false);
  const [sourceField, setSourceField] = useState<CardPaperField>("system-situation");
  const [sourceInquiryId, setSourceInquiryId] = useState<string>(inquiries[0]?.id || "");
  const [targetKind, setTargetKind] = useState<CrossSystemRefTargetKind>("reading");
  const [targetSystemTitle, setTargetSystemTitle] = useState("");
  const [targetItemLabel, setTargetItemLabel] = useState("");
  const [note, setNote] = useState("");
  const [bindingId, setBindingId] = useState<string | null>(null);

  const handleAddUnbuilt = () => {
    if (!editable || !targetSystemTitle.trim()) return;
    const ref = createUnbuiltCrossSystemRef({
      sourceField,
      sourceInquiryId: sourceField.startsWith("inquiry-") ? sourceInquiryId || inquiries[0]?.id : undefined,
      targetKind,
      targetSystemTitle,
      targetItemLabel,
      note,
    });
    ed?.patch({ crossSystemRefs: [...allRefs, ref] });
    setTargetSystemTitle("");
    setTargetItemLabel("");
    setNote("");
    setShowAdd(false);
  };

  return (
    <div
      className="rounded-sm border overflow-hidden"
      style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b"
        style={{ borderColor: theme.borderColor }}
      >
        <div className="flex items-center gap-1.5">
          <Unlink className="h-3.5 w-3.5 text-amber-600" />
          <h3 className="text-xs font-bold" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
            〔未建〕引用（{pendingRefs.length}）
          </h3>
          <span className="text-[10px]" style={{ color: theme.mutedTextColor }}>
            彙整本系統所有欄位指向尚未建立系統／項目的引用
          </span>
        </div>
        {editable && (
          <button
            type="button"
            onClick={() => setShowAdd((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold print:hidden"
            style={{ borderColor: theme.accentColor, color: theme.accentColor }}
          >
            <Plus className="h-3 w-3" /> {showAdd ? "收合" : "新增〔未建〕引用"}
          </button>
        )}
      </div>

      <div className="p-3 space-y-2 text-[11px]">
        {showAdd && editable && (
          <div
            className="rounded border p-2.5 space-y-2 print:hidden"
            style={{ borderColor: "#d97706", backgroundColor: theme.paperBg }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              <div>
                <label className="block text-[9px] font-bold mb-0.5" style={{ color: theme.mutedTextColor }}>
                  引用來源欄位
                </label>
                <select
                  value={sourceField}
                  onChange={(e) => setSourceField(e.target.value as CardPaperField)}
                  className="w-full rounded border px-2 py-1 text-[11px]"
                  style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
                >
                  {ALL_CARD_PAPER_FIELDS.map((field) => (
                    <option key={field} value={field}>
                      {CARD_PAPER_FIELD_LABELS[field]}
                    </option>
                  ))}
                </select>
              </div>
              {sourceField.startsWith("inquiry-") && (
                <div>
                  <label className="block text-[9px] font-bold mb-0.5" style={{ color: theme.mutedTextColor }}>
                    所屬探究
                  </label>
                  <select
                    value={sourceInquiryId || inquiries[0]?.id || ""}
                    onChange={(e) => setSourceInquiryId(e.target.value)}
                    className="w-full rounded border px-2 py-1 text-[11px]"
                    style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
                  >
                    {inquiries.map((inq, idx) => (
                      <option key={inq.id} value={inq.id}>
                        {inq.title || `探究 ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-[9px] font-bold mb-0.5" style={{ color: theme.mutedTextColor }}>
                  目標類型
                </label>
                <select
                  value={targetKind}
                  onChange={(e) => setTargetKind(e.target.value as CrossSystemRefTargetKind)}
                  className="w-full rounded border px-2 py-1 text-[11px]"
                  style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
                >
                  {TARGET_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {CROSS_SYSTEM_TARGET_KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              <input
                value={targetSystemTitle}
                onChange={(e) => setTargetSystemTitle(e.target.value)}
                placeholder="目標知識系統名稱（必填）"
                className="rounded border px-2 py-1 text-[11px]"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
              />
              <input
                value={targetItemLabel}
                onChange={(e) => setTargetItemLabel(e.target.value)}
                placeholder={`目標${CROSS_SYSTEM_TARGET_KIND_LABELS[targetKind]}名稱`}
                className="rounded border px-2 py-1 text-[11px]"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
              />
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="備註（選填）"
                className="rounded border px-2 py-1 text-[11px]"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
              />
            </div>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded border px-2 py-0.5 text-[10px]"
                style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
              >
                取消
              </button>
              <button
                type="button"
                disabled={!targetSystemTitle.trim()}
                onClick={handleAddUnbuilt}
                className="rounded border px-2.5 py-0.5 text-[10px] font-bold disabled:opacity-40"
                style={{ borderColor: theme.accentColor, backgroundColor: theme.accentColor, color: "#fff" }}
              >
                加入〔未建〕
              </button>
            </div>
          </div>
        )}

        {pendingRefs.length === 0 ? (
          <p className="text-[10px] italic" style={{ color: theme.mutedTextColor }}>
            目前沒有待建的〔未建〕引用。
          </p>
        ) : (
          <div className="space-y-1.5">
            {pendingRefs.map((resolved) => {
              const { ref } = resolved;
              const paperId = findPaperIdForSource(papers, ref.sourceField, ref.sourceInquiryId);
              const sourceLabel = formatSourceFieldLabel(
                card,
                ref.sourceField,
                ref.sourceInquiryId,
                ref.sourceSubSlot,
              );
              return (
                <div
                  key={ref.id}
                  className="rounded border px-2.5 py-1.5 space-y-1"
                  style={{ borderColor: "#d97706", backgroundColor: theme.paperBg }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="rounded bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.2 text-[9px] font-bold">
                        {resolved.status === "unbuilt"
                          ? "〔未建〕"
                          : resolved.status === "missing-system"
                            ? "〔系統已移除〕"
                            : "〔項目已移除〕"}
                      </span>
                      <span className="font-bold" style={{ color: theme.headingColor }}>
                        {resolved.systemTitle}
                      </span>
                      <span style={{ color: theme.mutedTextColor }}>·</span>
                      <span
                        className="rounded border px-1 py-0.2 text-[9px] font-bold"
                        style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                      >
                        {CROSS_SYSTEM_TARGET_KIND_LABELS[ref.targetKind]}
                      </span>
                      <span style={{ color: theme.textColor }}>{resolved.itemLabel}</span>
                      <span className="text-[10px]" style={{ color: theme.mutedTextColor }}>
                        （出處：
                        {paperId && onNavigatePaper ? (
                          <button
                            type="button"
                            onClick={() => onNavigatePaper(paperId)}
                            className="underline hover:opacity-80"
                            style={{ color: theme.accentColor }}
                          >
                            {sourceLabel}
                          </button>
                        ) : (
                          sourceLabel
                        )}
                        ）
                      </span>
                    </div>
                    {editable && (
                      <div className="flex items-center gap-1.5 print:hidden">
                        <button
                          type="button"
                          onClick={() => setBindingId(bindingId === ref.id ? null : ref.id)}
                          className="rounded border border-amber-400 px-1.5 py-0.5 text-[9px] font-semibold text-amber-800"
                        >
                          綁定既有系統
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            ed?.patch({ crossSystemRefs: allRefs.filter((r) => r.id !== ref.id) })
                          }
                          className="p-0.5 text-slate-400 hover:text-rose-600"
                          title="刪除〔未建〕引用"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                  {ref.note && (
                    <p className="text-[10px]" style={{ color: theme.mutedTextColor }}>
                      備註：{ref.note}
                    </p>
                  )}
                  {bindingId === ref.id && editable && (
                    <BindExistingRefForm
                      card={card}
                      targetRef={ref}
                      allCards={allCards}
                      theme={theme}
                      onCancel={() => setBindingId(null)}
                      onBind={(next) => {
                        ed?.patch({
                          crossSystemRefs: allRefs.map((r) => (r.id === next.id ? next : r)),
                        });
                        setBindingId(null);
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/** Warning list strip for invalid/stale output routes (used when any rule mismatch exists). */
export function RouteWarningsBanner({
  messages,
  theme,
}: {
  messages: string[];
  theme: CardPaperTheme;
}) {
  if (!messages.length) return null;
  return (
    <div
      className="rounded-sm border px-3 py-2 text-[10px] space-y-1"
      style={{ borderColor: "#d97706", backgroundColor: theme.boxBg, color: theme.textColor }}
    >
      <div className="flex items-center gap-1 font-bold text-amber-700" style={{ fontFamily: UI_FONT }}>
        <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
        <span>流向規則提醒（{messages.length}）</span>
      </div>
      <ul className="list-disc pl-4 space-y-0.5">
        {messages.map((msg, idx) => (
          <li key={idx}>{msg}</li>
        ))}
      </ul>
    </div>
  );
}
