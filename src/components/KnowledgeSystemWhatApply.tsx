"use client";

import React, { useMemo, useState } from "react";
import type { CardData } from "./KnowledgeCardNode";
import {
  canRouteEntryFailureModeToCheck,
  canRouteEntryToApply,
  canRouteEntryToKnowledgePoint,
  canRouteEntryToReading,
  findBranchesReferencingReading,
  findOutputEntryRoutes,
  formatEntryRefLabel,
  formatStatusTag,
  getIncomingCrossSystemRefs,
  routeOutputEntryFailureModeToCheck,
  routeOutputEntryToApplyBranch,
  routeOutputEntryToApplyCan,
  routeOutputEntryToKnowledgePoint,
  routeOutputEntryToPerspective,
  routeOutputEntryToReading,
  toggleBranchReadingRef,
  validateKnowledgeSystemRoutes,
  type CardPaperRecord,
  type InquiryContextRef,
  type InquiryGroup,
  type InquiryOutputEntry,
  type KnowledgePointItem,
  type OutputEntryRef,
} from "@/lib/cardPapers";
import { EditableText, useCardEdit } from "./CardPaperEditor";
import { CardPaperTheme, V6PageFooter, V6PageHeaderBox } from "./CardPaperSections";
import { CrossSystemRefsPanel, RouteWarningsBanner } from "./CrossSystemRefsPanel";
import { MathText } from "./MathText";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Compass,
  GitBranch,
  KeyRound,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";

const UI_FONT = "'Varela Round', sans-serif";

function findPaperId(papers: CardPaperRecord[], field: string, inquiryId?: string): string | undefined {
  return papers.find((p) => p.field === field && (!inquiryId || p.inquiryId === inquiryId))?.id;
}

function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const next = index + delta;
  if (next < 0 || next >= list.length) return list;
  const copy = [...list];
  [copy[index], copy[next]] = [copy[next], copy[index]];
  return copy;
}

interface CandidateEntry {
  inquiry: InquiryGroup;
  inquiryIndex: number;
  entry: InquiryOutputEntry;
  entryIndex: number;
  label: string;
}

function collectCandidateEntries(
  inquiries: InquiryGroup[],
  predicate: (inquiry: InquiryGroup, entry: InquiryOutputEntry) => boolean,
): CandidateEntry[] {
  const list: CandidateEntry[] = [];
  inquiries.forEach((inquiry, inquiryIndex) => {
    const inqLabel = inquiry.title?.trim() || `探究 ${inquiryIndex + 1}`;
    (inquiry.output?.entries || []).forEach((entry, entryIndex) => {
      if (!predicate(inquiry, entry)) return;
      const preview =
        entry.title?.trim() ||
        (entry.content || "").trim().split(/\r?\n/)[0]?.slice(0, 32) ||
        `條目 ${entryIndex + 1}`;
      list.push({
        inquiry,
        inquiryIndex,
        entry,
        entryIndex,
        label: `${inqLabel} · 條目 ${entryIndex + 1}：${preview}`,
      });
    });
  });
  return list;
}

function EntryAdoptPicker({
  buttonLabel,
  emptyHint,
  candidates,
  isAlreadyAdopted,
  onAdopt,
  theme,
}: {
  buttonLabel: string;
  emptyHint: string;
  candidates: CandidateEntry[];
  isAlreadyAdopted: (inquiryId: string, entryId: string) => boolean;
  onAdopt: (inquiryId: string, entryId: string) => void;
  theme: CardPaperTheme;
}) {
  const available = candidates.filter((c) => !isAlreadyAdopted(c.inquiry.id, c.entry.id));
  const [selectedKey, setSelectedKey] = useState("");
  const effectiveKey =
    available.find((c) => `${c.inquiry.id}\u0000${c.entry.id}` === selectedKey)
      ? selectedKey
      : available[0]
        ? `${available[0].inquiry.id}\u0000${available[0].entry.id}`
        : "";

  if (!candidates.length) {
    return (
      <div
        className="rounded border border-dashed px-2.5 py-1.5 text-[10px] print:hidden"
        style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
      >
        {emptyHint}
      </div>
    );
  }
  if (!available.length) {
    return (
      <div
        className="rounded border px-2.5 py-1 text-[10px] print:hidden"
        style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
      >
        符合條件的探究輸出條目（{candidates.length} 條）皆已收入。
      </div>
    );
  }
  return (
    <div
      className="flex flex-wrap items-center gap-1.5 rounded border p-2 text-[11px] print:hidden"
      style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
    >
      <select
        value={effectiveKey}
        onChange={(e) => setSelectedKey(e.target.value)}
        className="min-w-0 flex-1 rounded border px-2 py-1 text-[11px]"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
      >
        {available.map((c) => {
          const key = `${c.inquiry.id}\u0000${c.entry.id}`;
          return (
            <option key={key} value={key}>
              {c.label}
            </option>
          );
        })}
      </select>
      <button
        type="button"
        onClick={() => {
          const [inquiryId, entryId] = effectiveKey.split("\u0000");
          if (inquiryId && entryId) onAdopt(inquiryId, entryId);
        }}
        className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10px] font-bold flex-shrink-0"
        style={{ borderColor: theme.accentColor, backgroundColor: theme.accentColor, color: "#fff" }}
      >
        <Plus className="h-3 w-3" /> {buttonLabel}
      </button>
    </div>
  );
}

function ProvenanceChip({
  card,
  papers,
  sourceRef,
  suffix,
  theme,
  onNavigatePaper,
}: {
  card: CardData;
  papers: CardPaperRecord[];
  sourceRef?: OutputEntryRef;
  suffix?: string;
  theme: CardPaperTheme;
  onNavigatePaper: (paperId: string, sectionId?: string) => void;
}) {
  if (!sourceRef) return null;
  const label = formatEntryRefLabel(card, sourceRef);
  const paperId = findPaperId(papers, "inquiry-output", sourceRef.inquiryId);
  return (
    <button
      type="button"
      onClick={() => paperId && onNavigatePaper(paperId)}
      disabled={!paperId}
      className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-semibold hover:underline disabled:opacity-60"
      style={{
        borderColor: theme.accentColor,
        color: theme.accentColor,
        backgroundColor: `${theme.accentColor}14`,
      }}
      title={paperId ? `跳轉至來源探究輸出紙：${label}` : label}
    >
      ← {label}
      {suffix ? ` · ${suffix}` : ""}
    </button>
  );
}

// =========================================================================
//  WHAT Paper: 知識點 · 讀法 · 視角
// =========================================================================

export function WhatPaper({
  card,
  pageNumber,
  papers,
  allCards,
  theme,
  font,
  onNavigatePaper,
  onAddInquiry,
  onOpenSystem,
}: {
  card: CardData;
  pageNumber: string;
  papers: CardPaperRecord[];
  allCards: Array<Record<string, any>>;
  theme: CardPaperTheme;
  font: string;
  onNavigatePaper: (paperId: string, sectionId?: string) => void;
  onAddInquiry: (options?: { contextRef?: Partial<InquiryContextRef>; isMethodInquiry?: boolean }) => void;
  onOpenSystem?: (cardId: string) => void;
}) {
  const ed = useCardEdit();
  const editable = !!ed?.editable;
  const inquiries = useMemo(() => card.inquiries || [], [card.inquiries]);
  const whatData = card.whatData || { summary: "", knowledgePoints: [], readings: [], perspectives: [], distinctionFromHow: "" };
  const knowledgePoints: KnowledgePointItem[] = whatData.knowledgePoints || [];
  const readings = whatData.readings || [];
  const readingQuestions = whatData.readingQuestions || [];
  const readingBridges = whatData.readingBridges || [];
  const perspectives = whatData.perspectives || [];

  const kpMap = Object.fromEntries(knowledgePoints.map((kp) => [kp.id, kp.title || "（未命名知識點）"]));
  const readingNameMap = Object.fromEntries(readings.map((r) => [r.id, r.name || "（未命名讀法）"]));

  const kpCandidates = useMemo(
    () => collectCandidateEntries(inquiries, (inq) => canRouteEntryToKnowledgePoint(inq)),
    [inquiries],
  );
  const kpContextCandidates = useMemo(
    () => collectCandidateEntries(inquiries, (inq) => canRouteEntryToReading(inq)),
    [inquiries],
  );

  const routeWarnings = useMemo(
    () =>
      validateKnowledgeSystemRoutes(card)
        .filter((w) =>
          [
            "kp-requires-system-situation",
            "reading-requires-kp-context",
            "perspective-requires-kp-context",
          ].includes(w.code),
        )
        .map((w) => w.message),
    [card],
  );

  const patchWhat = (partial: Partial<NonNullable<CardData["whatData"]>>) => {
    ed?.patch({ whatData: { ...whatData, ...partial } });
  };

  const applyPaperId = findPaperId(papers, "apply");
  const scrollLocal = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const legacyExt = whatData.extensions || {};
  const hasLegacyExtensions = Boolean(
    legacyExt.deeper ||
      legacyExt.shallower ||
      legacyExt.generalize ||
      legacyExt.specialize ||
      legacyExt.translate ||
      legacyExt.construct,
  );

  return (
    <div className="flex flex-col h-full space-y-4">
      <V6PageHeaderBox
        title="WHAT"
        subtitle="知識點 · 讀法 · 視角（由探究輸出條目依引用情境分流收入）"
        pageNumber={pageNumber}
        theme={theme}
      />

      {/* Quick sub-section navigation pills */}
      <div className="flex flex-wrap items-center gap-2 text-[10px] print:hidden" style={{ fontFamily: UI_FONT }}>
        <button
          type="button"
          onClick={() => scrollLocal(`section-what-kp-${card.id}`)}
          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-bold hover:opacity-80"
          style={{ borderColor: theme.accentColor, color: theme.accentColor, backgroundColor: theme.boxBg }}
        >
          <BookOpen className="h-3 w-3" /> 知識點（{knowledgePoints.length}）
        </button>
        <button
          type="button"
          onClick={() => scrollLocal(`section-what-readings-${card.id}`)}
          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-bold hover:opacity-80"
          style={{ borderColor: theme.borderColor, color: theme.headingColor, backgroundColor: theme.boxBg }}
        >
          <Compass className="h-3 w-3" /> 讀法（{readings.length}）
        </button>
        <button
          type="button"
          onClick={() => scrollLocal(`section-what-perspectives-${card.id}`)}
          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-bold hover:opacity-80"
          style={{ borderColor: theme.borderColor, color: theme.headingColor, backgroundColor: theme.boxBg }}
        >
          視角（{perspectives.length}）
        </button>
      </div>

      <RouteWarningsBanner messages={routeWarnings} theme={theme} />

      {/* =============================================================
          1. WHAT.知識點 ←── 探究.輸出條目（探究引用系統情境，且作者選擇收）
         ============================================================= */}
      <section
        id={`section-what-kp-${card.id}`}
        className="scroll-mt-8 rounded-sm border p-3 sm:p-4 space-y-3"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-2" style={{ borderColor: theme.borderColor }}>
          <div>
            <h3 className="text-xs font-bold" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
              1. WHAT · 知識點
            </h3>
            <p className="text-[10px] mt-0.5" style={{ color: theme.mutedTextColor }}>
              去向規則：<b style={{ color: theme.accentColor }}>WHAT.知識點 ←── 探究.輸出條目</b>（探究引用「系統情境」，且作者選擇收）
            </p>
          </div>
          {editable && (
            <button
              type="button"
              onClick={() =>
                patchWhat({
                  knowledgePoints: [
                    ...knowledgePoints,
                    { id: `kp-${Date.now()}`, title: `知識點 ${knowledgePoints.length + 1}`, content: "" },
                  ],
                })
              }
              className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold print:hidden"
              style={{ borderColor: theme.borderColor, color: theme.headingColor }}
            >
              <Plus className="h-3 w-3" /> 手動新增
            </button>
          )}
        </div>

        {editable && (
          <EntryAdoptPicker
            buttonLabel="收入知識點"
            emptyHint="尚無可收入的輸出條目：請在引用「系統情境」的探究中新增輸出條目後，於此或於輸出紙選擇收入。"
            candidates={kpCandidates}
            isAlreadyAdopted={(inqId, entryId) =>
              findOutputEntryRoutes(card, inqId, entryId).knowledgePointIds.length > 0
            }
            onAdopt={(inqId, entryId) => {
              const res = routeOutputEntryToKnowledgePoint(card, inqId, entryId);
              if (res.ok && res.patch) ed?.patch(res.patch as Partial<CardData>);
            }}
            theme={theme}
          />
        )}

        {knowledgePoints.length === 0 ? (
          <p className="rounded border border-dashed p-3 text-center text-[11px] italic" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
            尚未收入任何知識點。
          </p>
        ) : (
          <div className="space-y-2.5">
            {knowledgePoints.map((kp, idx) => {
              const citingInquiries = inquiries.filter(
                (inq) => inq.contextRef?.kind === "knowledge-point" && inq.contextRef.knowledgePointId === kp.id,
              );
              return (
                <div
                  key={kp.id}
                  className="rounded-sm border p-3 space-y-2"
                  style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                      <span className="text-[10px] font-mono font-bold" style={{ color: theme.accentColor }}>
                        KP{idx + 1}
                      </span>
                      <EditableText
                        value={kp.title}
                        onChange={(v) => {
                          const list = [...knowledgePoints];
                          list[idx] = { ...list[idx], title: v };
                          patchWhat({ knowledgePoints: list });
                        }}
                        placeholder={`知識點 ${idx + 1} 名稱`}
                        className="text-sm font-bold"
                        font={font}
                        style={{ color: theme.headingColor }}
                      />
                      {kp.statusTag && (
                        <span
                          className="rounded border px-1.5 py-0.2 text-[9px] font-mono font-bold"
                          style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
                        >
                          {formatStatusTag(kp.statusTag, kp.statusNote)}
                        </span>
                      )}
                    </div>
                    {editable && (
                      <div className="flex items-center gap-1 print:hidden">
                        <button
                          type="button"
                          onClick={() =>
                            onAddInquiry({
                              contextRef: { kind: "knowledge-point", knowledgePointId: kp.id },
                            })
                          }
                          className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9px] font-semibold"
                          style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                          title="開一個新的平等探究，引用此知識點（輸出可收入讀法／視角）"
                        >
                          <Plus className="h-2.5 w-2.5" /> 以此開新探究
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => patchWhat({ knowledgePoints: moveItem(knowledgePoints, idx, -1) })}
                          className="p-0.5 disabled:opacity-25"
                          title="上移"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === knowledgePoints.length - 1}
                          onClick={() => patchWhat({ knowledgePoints: moveItem(knowledgePoints, idx, 1) })}
                          className="p-0.5 disabled:opacity-25"
                          title="下移"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            patchWhat({ knowledgePoints: knowledgePoints.filter((item) => item.id !== kp.id) })
                          }
                          className="p-0.5 text-slate-400 hover:text-rose-600"
                          title="移除此知識點"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="text-xs leading-relaxed" style={{ color: theme.textColor }}>
                    <EditableText
                      multiline
                      rows={3}
                      value={kp.content}
                      onChange={(v) => {
                        const list = [...knowledgePoints];
                        list[idx] = { ...list[idx], content: v };
                        patchWhat({ knowledgePoints: list });
                      }}
                      placeholder="知識點內容（支援 LaTeX）"
                      className="block w-full whitespace-pre-wrap"
                      font={font}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t text-[9px]" style={{ borderColor: theme.borderColor }}>
                    <ProvenanceChip
                      card={card}
                      papers={papers}
                      sourceRef={kp.sourceRef}
                      theme={theme}
                      onNavigatePaper={onNavigatePaper}
                    />
                    {citingInquiries.length > 0 && (
                      <span className="inline-flex flex-wrap items-center gap-1" style={{ color: theme.mutedTextColor }}>
                        被探究引用：
                        {citingInquiries.map((inq) => {
                          const pid = findPaperId(papers, "inquiry-context-ref", inq.id);
                          return (
                            <button
                              key={inq.id}
                              type="button"
                              onClick={() => pid && onNavigatePaper(pid)}
                              className="rounded border px-1.5 py-0.2 font-semibold hover:underline"
                              style={{ borderColor: theme.borderColor, color: theme.textColor }}
                            >
                              {inq.title}
                            </button>
                          );
                        })}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* =============================================================
          2. WHAT.讀法 ←── 探究.輸出條目（探究引用某個知識點）
         ============================================================= */}
      <section
        id={`section-what-readings-${card.id}`}
        className="scroll-mt-8 rounded-sm border p-3 sm:p-4 space-y-3"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-2" style={{ borderColor: theme.borderColor }}>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-bold" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
                2. WHAT · 讀法
              </h3>
              {readings.length === 1 && (
                <span className="rounded bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.2 text-[9px] font-bold">
                  單一讀法，盲區未驗
                </span>
              )}
            </div>
            <p className="text-[10px] mt-0.5" style={{ color: theme.mutedTextColor }}>
              去向規則：<b style={{ color: theme.accentColor }}>WHAT.讀法 ←── 探究.輸出條目</b>（探究引用「某個知識點」）；可供 APPLY 分支與別的系統引用
            </p>
          </div>
          {editable && (
            <button
              type="button"
              onClick={() =>
                patchWhat({
                  readings: [
                    ...readings,
                    {
                      id: `rd-${Date.now()}`,
                      name: `讀法${readings.length + 1}：`,
                      description: "",
                      linkedPerspective: "",
                      onlyForUnderstanding: false,
                    },
                  ],
                })
              }
              className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold print:hidden"
              style={{ borderColor: theme.borderColor, color: theme.headingColor }}
            >
              <Plus className="h-3 w-3" /> 手動新增
            </button>
          )}
        </div>

        {editable && (
          <EntryAdoptPicker
            buttonLabel="收入讀法"
            emptyHint="尚無可收入的輸出條目：請先建立一個引用「某個知識點」的探究並填寫輸出條目。"
            candidates={kpContextCandidates}
            isAlreadyAdopted={(inqId, entryId) =>
              findOutputEntryRoutes(card, inqId, entryId).readingIds.length > 0
            }
            onAdopt={(inqId, entryId) => {
              const res = routeOutputEntryToReading(card, inqId, entryId);
              if (res.ok && res.patch) ed?.patch(res.patch as Partial<CardData>);
            }}
            theme={theme}
          />
        )}

        {readings.length === 0 ? (
          <p className="rounded border border-dashed p-3 text-center text-[11px] italic" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
            尚未建立讀法。
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {readings.map((r, rIdx) => {
              const citingBranches = findBranchesReferencingReading(card, r.id);
              const incoming = getIncomingCrossSystemRefs(card.id, "reading", r.id, allCards);
              const kpLabel = r.targetKnowledgePointId ? kpMap[r.targetKnowledgePointId] : undefined;
              return (
                <div
                  key={r.id || rIdx}
                  className="rounded-sm border p-3 space-y-1.5 flex flex-col justify-between"
                  style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-1.5">
                      <EditableText
                        value={r.name}
                        onChange={(v) => {
                          const list = [...readings];
                          list[rIdx] = { ...list[rIdx], name: v };
                          patchWhat({ readings: list });
                        }}
                        placeholder={`讀法 ${rIdx + 1} 名稱`}
                        className="text-xs font-bold flex-1"
                        font={font}
                        style={{ color: theme.headingColor }}
                      />
                      <div className="flex items-center gap-1 flex-shrink-0 print:hidden">
                        <label className="inline-flex items-center gap-0.5 text-[9px] cursor-pointer" style={{ color: theme.mutedTextColor }}>
                          <input
                            type="checkbox"
                            disabled={!editable}
                            checked={!!r.onlyForUnderstanding}
                            onChange={(e) => {
                              const list = [...readings];
                              list[rIdx] = { ...list[rIdx], onlyForUnderstanding: e.target.checked };
                              patchWhat({ readings: list });
                            }}
                          />
                          僅理解
                        </label>
                        {editable && (
                          <button
                            type="button"
                            onClick={() => patchWhat({ readings: readings.filter((_, x) => x !== rIdx) })}
                            className="p-0.5 text-slate-400 hover:text-rose-600"
                            title="刪除此讀法"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <EditableText
                      multiline
                      rows={3}
                      value={r.description}
                      onChange={(v) => {
                        const list = [...readings];
                        list[rIdx] = { ...list[rIdx], description: v };
                        patchWhat({ readings: list });
                      }}
                      placeholder="讀法具體表述（支援 LaTeX）"
                      className="block w-full text-xs leading-relaxed whitespace-pre-wrap"
                      font={font}
                      style={{ color: theme.textColor }}
                    />
                  </div>
                  <div className="space-y-1 pt-1.5 border-t text-[9px]" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
                    <div className="flex flex-wrap items-center gap-1">
                      <ProvenanceChip
                        card={card}
                        papers={papers}
                        sourceRef={r.sourceRef}
                        suffix={kpLabel ? `知識點：${kpLabel}` : undefined}
                        theme={theme}
                        onNavigatePaper={onNavigatePaper}
                      />
                      {citingBranches.length > 0 && (
                        <button
                          type="button"
                          onClick={() => applyPaperId && onNavigatePaper(applyPaperId, `section-apply-branches-${card.id}`)}
                          className="rounded border px-1.5 py-0.2 font-semibold hover:underline"
                          style={{ borderColor: theme.borderColor, color: theme.textColor }}
                        >
                          被 APPLY 分支引用（{citingBranches.map((b) => `分支${b.path}`).join("、")}）
                        </button>
                      )}
                      {r.onlyForUnderstanding && (
                        <span className="rounded border px-1.5 py-0.2" style={{ borderColor: theme.borderColor }}>
                          僅理解用
                        </span>
                      )}
                    </div>
                    {incoming.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <span>別的系統引用：</span>
                        {incoming.map((inc) => (
                          <button
                            key={inc.ref.id}
                            type="button"
                            onClick={() => onOpenSystem?.(inc.sourceSystemId)}
                            className="underline font-semibold"
                            style={{ color: theme.accentColor }}
                          >
                            {inc.sourceSystemTitle}
                          </button>
                        ))}
                      </div>
                    )}
                    {(editable || r.linkedPerspective) && (
                      <div className="flex items-center gap-1">
                        <span>配對視角：</span>
                        <EditableText
                          value={r.linkedPerspective || ""}
                          onChange={(v) => {
                            const list = [...readings];
                            list[rIdx] = { ...list[rIdx], linkedPerspective: v };
                            patchWhat({ readings: list });
                          }}
                          placeholder="（選填）"
                          className="text-[9px]"
                          font={font}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 問題 × 讀法表 & 讀法之橋 (preserved from v7 when present) */}
        {(readingQuestions.length > 0 || readingBridges.length > 0) && (
          <details
            open={readingQuestions.length > 0}
            className="rounded border p-2.5 text-[10px] space-y-2"
            style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg, color: theme.textColor }}
          >
            <summary className="cursor-pointer font-bold" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
              讀法對照輔助：問題×讀法表（{readingQuestions.length} 題）· 讀法之橋（{readingBridges.length} 座）
            </summary>
            {readingQuestions.length > 0 && readings.length > 0 && (
              <div className="overflow-x-auto pt-1">
                <table className="w-full min-w-[480px] border-collapse text-left text-[10px]">
                  <thead>
                    <tr className="border-b" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
                      <th className="px-2 py-1 font-bold">問題</th>
                      {readings.map((r) => (
                        <th key={r.id} className="px-2 py-1 font-bold">
                          {r.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {readingQuestions.map((rq, qi) => (
                      <tr key={rq.id || qi} className="border-b last:border-b-0 align-top" style={{ borderColor: theme.borderColor }}>
                        <td className="px-2 py-1.5 font-semibold">
                          <MathText text={rq.question} />
                        </td>
                        {readings.map((r) => {
                          const cell = rq.cells?.[r.id];
                          return (
                            <td key={r.id} className="px-2 py-1.5">
                              {cell?.isCheapest && (
                                <span className="mr-1 rounded bg-emerald-100 text-emerald-800 px-1 text-[8px] font-bold">
                                  ★最便宜
                                </span>
                              )}
                              {cell?.isInvisible && (
                                <span className="mr-1 rounded bg-rose-100 text-rose-800 px-1 text-[8px] font-bold">
                                  看不見
                                </span>
                              )}
                              <MathText text={cell?.text || "—"} />
                              {cell?.isInvisible && cell.pointsToReadingId && (
                                <span className="block text-[9px]" style={{ color: theme.accentColor }}>
                                  → 見 {readingNameMap[cell.pointsToReadingId] || cell.pointsToReadingId}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {readingBridges.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: theme.borderColor }}>
                <div className="font-bold" style={{ color: theme.headingColor }}>讀法之間的橋</div>
                {readingBridges.map((br, bi) => (
                  <div
                    key={br.id || bi}
                    className="rounded border px-2 py-1.5 space-y-0.5"
                    style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
                  >
                    <div className="flex flex-wrap items-center gap-1.5 font-bold">
                      <span>{readingNameMap[br.fromReadingId] || br.fromReadingId}</span>
                      <span>↔</span>
                      <span>{readingNameMap[br.toReadingId] || br.toReadingId}</span>
                      <span
                        className="rounded border px-1.5 py-0.2 text-[9px]"
                        style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                      >
                        {br.type}
                        {br.type === "走不通" && br.blockedMark ? ` ${br.blockedMark}` : ""}
                      </span>
                    </div>
                    {br.forwardProof && <div>正向：<MathText text={br.forwardProof} /></div>}
                    {br.backwardProof && <div>反向：<MathText text={br.backwardProof} /></div>}
                    {br.scopeCondition && <div>範圍：<MathText text={br.scopeCondition} /></div>}
                    {br.counterExample && <div>反例：<MathText text={br.counterExample} /></div>}
                    {br.blockedReason && <div>理由：<MathText text={br.blockedReason} /></div>}
                  </div>
                ))}
              </div>
            )}
          </details>
        )}
      </section>

      {/* =============================================================
          3. WHAT.視角 ←── 探究.輸出條目（探究引用某個知識點）
         ============================================================= */}
      <section
        id={`section-what-perspectives-${card.id}`}
        className="scroll-mt-8 rounded-sm border p-3 sm:p-4 space-y-3"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-2" style={{ borderColor: theme.borderColor }}>
          <div>
            <h3 className="text-xs font-bold" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
              3. WHAT · 視角
            </h3>
            <p className="text-[10px] mt-0.5" style={{ color: theme.mutedTextColor }}>
              去向規則：<b style={{ color: theme.accentColor }}>WHAT.視角 ←── 探究.輸出條目</b>（探究引用「某個知識點」）；可供別的系統引用
            </p>
          </div>
          {editable && (
            <div className="flex items-center gap-1 print:hidden">
              <button
                type="button"
                onClick={() =>
                  patchWhat({
                    perspectives: [
                      ...perspectives,
                      {
                        id: `persp-${Date.now()}`,
                        code: `視角 ${perspectives.length + 1}`,
                        label: "",
                        content: "",
                        kind: "perspective",
                        mappingTable: "",
                        derivedFact: "",
                      },
                    ],
                  })
                }
                className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold"
                style={{ borderColor: theme.borderColor, color: theme.headingColor }}
              >
                <Plus className="h-3 w-3" /> 視角
              </button>
              <button
                type="button"
                onClick={() =>
                  patchWhat({
                    perspectives: [
                      ...perspectives,
                      {
                        id: `persp-${Date.now()}`,
                        code: "[借鏡視角:待命名]",
                        label: "借鏡視角",
                        content: "",
                        kind: "mirror",
                        mappingTable: "",
                        derivedFact: "",
                      },
                    ],
                  })
                }
                className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold"
                style={{ borderColor: theme.borderColor, color: theme.accentColor }}
              >
                <Plus className="h-3 w-3" /> 借鏡視角
              </button>
            </div>
          )}
        </div>

        {editable && (
          <EntryAdoptPicker
            buttonLabel="收入視角"
            emptyHint="尚無可收入的輸出條目：請先建立一個引用「某個知識點」的探究並填寫輸出條目。"
            candidates={kpContextCandidates}
            isAlreadyAdopted={(inqId, entryId) =>
              findOutputEntryRoutes(card, inqId, entryId).perspectiveIds.length > 0
            }
            onAdopt={(inqId, entryId) => {
              const res = routeOutputEntryToPerspective(card, inqId, entryId);
              if (res.ok && res.patch) ed?.patch(res.patch as Partial<CardData>);
            }}
            theme={theme}
          />
        )}

        {perspectives.length === 0 ? (
          <p className="rounded border border-dashed p-3 text-center text-[11px] italic" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
            尚未建立視角。
          </p>
        ) : (
          <div className="space-y-2.5">
            {perspectives.map((p, pIdx) => {
              const pid = p.id || `persp-${pIdx}`;
              const incoming = p.id ? getIncomingCrossSystemRefs(card.id, "perspective", p.id, allCards) : [];
              const kpLabel = p.targetKnowledgePointId ? kpMap[p.targetKnowledgePointId] : undefined;
              const isMirror = p.kind === "mirror" || /借鏡視角|借镜视角/.test(p.code || "");
              return (
                <div
                  key={pid}
                  className="rounded-sm border p-3 space-y-1.5"
                  style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                      <span
                        className="rounded border px-1.5 py-0.2 text-[9px] font-bold"
                        style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                      >
                        {isMirror ? "借鏡視角" : "視角"}
                      </span>
                      <EditableText
                        value={p.code}
                        onChange={(v) => {
                          const list = [...perspectives];
                          list[pIdx] = { ...list[pIdx], code: v };
                          patchWhat({ perspectives: list });
                        }}
                        placeholder="視角名稱"
                        className="text-xs font-bold"
                        font={font}
                        style={{ color: theme.headingColor }}
                      />
                      <EditableText
                        value={p.label}
                        onChange={(v) => {
                          const list = [...perspectives];
                          list[pIdx] = { ...list[pIdx], label: v };
                          patchWhat({ perspectives: list });
                        }}
                        placeholder="副標（選填）"
                        className="text-[11px]"
                        font={font}
                        style={{ color: theme.mutedTextColor }}
                      />
                    </div>
                    {editable && (
                      <div className="flex items-center gap-1.5 print:hidden">
                        <label className="inline-flex items-center gap-0.5 text-[9px] cursor-pointer" style={{ color: theme.mutedTextColor }}>
                          <input
                            type="checkbox"
                            checked={!!p.isAlsoReading}
                            onChange={(e) => {
                              const list = [...perspectives];
                              list[pIdx] = { ...list[pIdx], isAlsoReading: e.target.checked };
                              patchWhat({ perspectives: list });
                            }}
                          />
                          同時為讀法
                        </label>
                        <button
                          type="button"
                          onClick={() => patchWhat({ perspectives: perspectives.filter((_, x) => x !== pIdx) })}
                          className="p-0.5 text-slate-400 hover:text-rose-600"
                          title="刪除此視角"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>

                  <EditableText
                    multiline
                    rows={3}
                    value={p.content}
                    onChange={(v) => {
                      const list = [...perspectives];
                      list[pIdx] = { ...list[pIdx], content: v };
                      patchWhat({ perspectives: list });
                    }}
                    placeholder="視角闡述（支援 LaTeX）"
                    className="block w-full text-xs leading-relaxed whitespace-pre-wrap"
                    font={font}
                    style={{ color: theme.textColor }}
                  />

                  {(editable || p.mappingTable || p.derivedFact) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-[10px]">
                      <div className="rounded border px-2 py-1" style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}>
                        <span className="font-bold mr-1" style={{ color: theme.mutedTextColor }}>對應表：</span>
                        <EditableText
                          value={p.mappingTable || ""}
                          onChange={(v) => {
                            const list = [...perspectives];
                            list[pIdx] = { ...list[pIdx], mappingTable: v };
                            patchWhat({ perspectives: list });
                          }}
                          placeholder="外部角色 ↔ 本知識點角色（選填）"
                          font={font}
                        />
                      </div>
                      <div className="rounded border px-2 py-1" style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}>
                        <span className="font-bold mr-1" style={{ color: theme.mutedTextColor }}>可核對事實：</span>
                        <EditableText
                          value={p.derivedFact || ""}
                          onChange={(v) => {
                            const list = [...perspectives];
                            list[pIdx] = { ...list[pIdx], derivedFact: v };
                            patchWhat({ perspectives: list });
                          }}
                          placeholder="由對應表導出的具體事實（選填）"
                          font={font}
                        />
                      </div>
                    </div>
                  )}

                  {(p.sourceRef || incoming.length > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t text-[9px]" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
                      <ProvenanceChip
                        card={card}
                        papers={papers}
                        sourceRef={p.sourceRef}
                        suffix={kpLabel ? `知識點：${kpLabel}` : undefined}
                        theme={theme}
                        onNavigatePaper={onNavigatePaper}
                      />
                      {incoming.length > 0 && (
                        <span>
                          別的系統引用：
                          {incoming.map((inc, idx) => (
                            <React.Fragment key={inc.ref.id}>
                              {idx > 0 && "、"}
                              <button
                                type="button"
                                onClick={() => onOpenSystem?.(inc.sourceSystemId)}
                                className="underline font-semibold"
                                style={{ color: theme.accentColor }}
                              >
                                {inc.sourceSystemTitle}
                              </button>
                            </React.Fragment>
                          ))}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {(editable || whatData.mirrorPerspectiveTriedNote) && (
          <div className="text-[10px] pt-1 flex items-center gap-1.5" style={{ color: theme.mutedTextColor }}>
            <span className="font-bold flex-shrink-0">借鏡視角註記：</span>
            <EditableText
              value={whatData.mirrorPerspectiveTriedNote || ""}
              onChange={(v) => patchWhat({ mirrorPerspectiveTriedNote: v })}
              placeholder="（若無借鏡視角，可註明：已嘗試尋找借鏡視角，未找到）"
              font={font}
            />
          </div>
        )}
      </section>

      {/* Legacy preserved v7 summary / six-direction extensions (read-only/collapsed so data is never lost) */}
      {(hasLegacyExtensions || whatData.v6DemoPreservedNote) && (
        <details
          className="rounded-sm border px-3 py-2 text-[10px]"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.mutedTextColor }}
        >
          <summary className="cursor-pointer font-bold" style={{ fontFamily: UI_FONT }}>
            舊版欄位保留（v7 六向延伸／示範註記，僅保留相容；可在進階表單編輯）
          </summary>
          <div className="mt-2 space-y-1.5 text-[11px]" style={{ color: theme.textColor }}>
            {whatData.v6DemoPreservedNote && (
              <p className="italic"><MathText text={whatData.v6DemoPreservedNote} /></p>
            )}
            {(
              [
                ["推深", legacyExt.deeper],
                ["推淺", legacyExt.shallower],
                ["推廣", legacyExt.generalize],
                ["推窄", legacyExt.specialize],
                ["翻譯", legacyExt.translate],
                ["造", legacyExt.construct],
              ] as Array<[string, string | undefined]>
            )
              .filter(([, text]) => Boolean(text && text.trim()))
              .map(([label, text]) => (
                <div key={label} className="rounded border px-2 py-1" style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}>
                  <span className="font-bold mr-1.5" style={{ color: theme.headingColor }}>{label}：</span>
                  <MathText text={text || ""} />
                </div>
              ))}
          </div>
        </details>
      )}

      <CrossSystemRefsPanel
        card={card}
        sourceField="what"
        subSlotSuggestions={["知識點", "讀法", "視角"]}
        allCards={allCards}
        theme={theme}
        onOpenSystem={onOpenSystem}
      />

      <V6PageFooter note="WHAT · 知識點｜讀法｜視角" theme={theme} />
    </div>
  );
}

// =========================================================================
//  APPLY Paper: CHECK · 分支 · CAN
// =========================================================================

type HowBranchNode = NonNullable<NonNullable<CardData["howData"]>["branches"]>[number];

function updateBranchTree(
  list: HowBranchNode[] | undefined,
  id: string,
  fn: (b: HowBranchNode) => HowBranchNode,
): HowBranchNode[] {
  return (list || []).map((b) =>
    b.id === id
      ? fn(b)
      : { ...b, ...(b.branches ? { branches: updateBranchTree(b.branches, id, fn) } : {}) },
  );
}

function removeBranchTree(list: HowBranchNode[] | undefined, id: string): HowBranchNode[] {
  return (list || [])
    .filter((b) => b.id !== id)
    .map((b) => (b.branches ? { ...b, branches: removeBranchTree(b.branches, id) } : b));
}

function addChildBranch(
  list: HowBranchNode[] | undefined,
  parentId: string,
  node: HowBranchNode,
): HowBranchNode[] {
  return (list || []).map((b) =>
    b.id === parentId
      ? { ...b, branches: [...(b.branches || []), node] }
      : { ...b, ...(b.branches ? { branches: addChildBranch(b.branches, parentId, node) } : {}) },
  );
}

export function ApplyPaper({
  card,
  pageNumber,
  papers,
  allCards,
  theme,
  font,
  onNavigatePaper,
  onOpenSystem,
}: {
  card: CardData;
  pageNumber: string;
  papers: CardPaperRecord[];
  allCards: Array<Record<string, any>>;
  theme: CardPaperTheme;
  font: string;
  onNavigatePaper: (paperId: string, sectionId?: string) => void;
  onOpenSystem?: (cardId: string) => void;
}) {
  const ed = useCardEdit();
  const editable = !!ed?.editable;
  const inquiries = useMemo(() => card.inquiries || [], [card.inquiries]);
  const howData = card.howData || { checks: [], branches: [], can: [], status: "uncompiled" as const };
  const checks = howData.checks || [];
  const branches = howData.branches || [];
  const cans = howData.can || [];
  const readings = card.whatData?.readings || [];
  const readingById = new Map(readings.map((r) => [r.id, r]));
  const whatPaperId = findPaperId(papers, "what");

  const methodCandidates = useMemo(
    () => collectCandidateEntries(inquiries, (inq) => canRouteEntryToApply(inq)),
    [inquiries],
  );
  const failureModeEntries = useMemo(
    () => collectCandidateEntries(inquiries, (_inq, entry) => canRouteEntryFailureModeToCheck(entry)),
    [inquiries],
  );

  const routeWarnings = useMemo(
    () =>
      validateKnowledgeSystemRoutes(card)
        .filter((w) =>
          [
            "apply-requires-method-inquiry",
            "check-requires-failure-mode",
            "dangling-branch-reading",
          ].includes(w.code),
        )
        .map((w) => w.message),
    [card],
  );

  const patchHow = (partial: Partial<NonNullable<CardData["howData"]>>) => {
    ed?.patch({ howData: { ...howData, status: howData.status ?? "uncompiled", ...partial } });
  };

  const renderBranchNode = (branch: HowBranchNode, path: string, depth: number): React.ReactNode => {
    const refIds = Array.isArray(branch.readingRefIds) ? branch.readingRefIds : [];
    const availableReadings = readings.filter((r) => !refIds.includes(r.id));
    return (
      <div
        key={branch.id}
        className="rounded-sm border p-3 space-y-2"
        style={{
          borderColor: depth === 0 ? theme.borderColor : theme.accentColor,
          backgroundColor: theme.paperBg,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
            <span className="text-[10px] font-mono font-bold" style={{ color: theme.accentColor }}>
              分支 {path}
            </span>
            <EditableText
              value={branch.title || ""}
              onChange={(v) =>
                patchHow({
                  branches: updateBranchTree(branches, branch.id, (x) => ({ ...x, title: v })),
                })
              }
              placeholder={`分支 ${path} 觸發條件／標題`}
              className="text-xs font-bold"
              font={font}
              style={{ color: theme.headingColor }}
            />
          </div>
          <div className="flex items-center gap-1.5 print:hidden">
            <label className="inline-flex items-center gap-1 text-[10px] cursor-pointer">
              <input
                type="checkbox"
                disabled={!editable}
                checked={!!branch.isCompiled}
                onChange={(e) =>
                  patchHow({
                    branches: updateBranchTree(branches, branch.id, (x) => ({
                      ...x,
                      isCompiled: e.target.checked,
                    })),
                  })
                }
              />
              <span className="font-bold" style={{ color: branch.isCompiled ? "#059669" : theme.mutedTextColor }}>
                {branch.isCompiled ? "✓展" : "⋯未編譯"}
              </span>
            </label>
            {editable && (
              <button
                type="button"
                onClick={() => patchHow({ branches: removeBranchTree(branches, branch.id) })}
                className="p-0.5 text-slate-400 hover:text-rose-600"
                title="刪除此分支"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {(editable || branch.constructionAction) && (
          <div className="rounded border px-2 py-1 text-[10px]" style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}>
            <span className="font-bold mr-1" style={{ color: theme.mutedTextColor }}>兩段式構造／識別：</span>
            <EditableText
              value={branch.constructionAction || ""}
              onChange={(v) =>
                patchHow({
                  branches: updateBranchTree(branches, branch.id, (x) => ({
                    ...x,
                    constructionAction: v,
                  })),
                })
              }
              placeholder="（選填）遇到看似無關題 → 想到把 ___ 設成 ___"
              font={font}
            />
          </div>
        )}

        <div className="text-xs leading-relaxed" style={{ color: theme.textColor }}>
          <EditableText
            multiline
            rows={2}
            value={branch.action || ""}
            onChange={(v) =>
              patchHow({
                branches: updateBranchTree(branches, branch.id, (x) => ({ ...x, action: v })),
              })
            }
            placeholder="可執行動作／步驟（支援 LaTeX）"
            className="block w-full whitespace-pre-wrap"
            font={font}
          />
        </div>

        {/* 分支 ──→ 引用 WHAT.讀法 */}
        <div
          className="flex flex-wrap items-center gap-1.5 rounded border px-2 py-1.5 text-[10px]"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
        >
          <span className="font-bold flex items-center gap-1" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
            <ArrowRight className="h-3 w-3" style={{ color: theme.accentColor }} />
            引用 WHAT.讀法：
          </span>
          {refIds.map((rid) => {
            const reading = readingById.get(rid);
            if (!reading) {
              return (
                <span
                  key={rid}
                  className="inline-flex items-center gap-1 rounded bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.2 text-[9px] font-bold"
                >
                  <AlertTriangle className="h-2.5 w-2.5" /> 讀法已移除
                  {editable && (
                    <button
                      type="button"
                      onClick={() =>
                        patchHow({ branches: toggleBranchReadingRef(branches, branch.id, rid) })
                      }
                      className="ml-0.5 hover:text-rose-700"
                      title="解除引用"
                    >
                      ×
                    </button>
                  )}
                </span>
              );
            }
            return (
              <span
                key={rid}
                className="inline-flex items-center gap-1 rounded border px-1.5 py-0.2 text-[9px] font-semibold"
                style={{
                  borderColor: theme.accentColor,
                  color: theme.accentColor,
                  backgroundColor: `${theme.accentColor}14`,
                }}
              >
                <button
                  type="button"
                  onClick={() => whatPaperId && onNavigatePaper(whatPaperId, `section-what-readings-${card.id}`)}
                  className="hover:underline"
                  title="跳轉至 WHAT.讀法"
                >
                  {reading.name}
                </button>
                {editable && (
                  <button
                    type="button"
                    onClick={() =>
                      patchHow({ branches: toggleBranchReadingRef(branches, branch.id, rid) })
                    }
                    className="opacity-70 hover:opacity-100 print:hidden"
                    title="移除此讀法引用"
                  >
                    ×
                  </button>
                )}
              </span>
            );
          })}
          {refIds.length === 0 && !editable && (
            <span className="italic" style={{ color: theme.mutedTextColor }}>未指定</span>
          )}
          {editable && availableReadings.length > 0 && (
            <select
              value=""
              onChange={(e) => {
                const rid = e.target.value;
                if (!rid) return;
                patchHow({ branches: toggleBranchReadingRef(branches, branch.id, rid) });
              }}
              className="rounded border px-1.5 py-0.5 text-[10px] print:hidden"
              style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg, color: theme.textColor }}
            >
              <option value="">+ 引用讀法…</option>
              {availableReadings.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
          {editable && readings.length === 0 && (
            <span className="text-[9px] italic" style={{ color: theme.mutedTextColor }}>
              （請先於 WHAT 建立讀法）
            </span>
          )}
        </div>

        {/* Local provenance & source tag */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[9px]" style={{ color: theme.mutedTextColor }}>
          <div className="flex flex-wrap items-center gap-1.5">
            <ProvenanceChip
              card={card}
              papers={papers}
              sourceRef={branch.sourceRef}
              suffix="方法型探究"
              theme={theme}
              onNavigatePaper={onNavigatePaper}
            />
            {(editable || branch.source) && (
              <span className="inline-flex items-center gap-1 font-mono">
                來源標籤：
                <EditableText
                  value={branch.source || ""}
                  onChange={(v) =>
                    patchHow({
                      branches: updateBranchTree(branches, branch.id, (x) => ({ ...x, source: v })),
                    })
                  }
                  placeholder="[源:WHAT-讀法1]"
                  className="text-[9px] font-mono"
                />
              </span>
            )}
          </div>
          {editable && (
            <div className="flex items-center gap-1.5 print:hidden">
              <button
                type="button"
                onClick={() =>
                  patchHow({
                    branches: updateBranchTree(branches, branch.id, (x) => ({
                      ...x,
                      checks: [...(x.checks || []), { id: `bc-${Date.now()}`, cue: "", check: "", keywords: [] }],
                    })),
                  })
                }
                className="rounded border px-1.5 py-0.5 text-[9px] font-semibold"
                style={{ borderColor: theme.borderColor, color: theme.headingColor }}
              >
                + 區域 CHECK
              </button>
              <button
                type="button"
                onClick={() =>
                  patchHow({
                    branches: addChildBranch(branches, branch.id, {
                      id: `brn-${Date.now()}`,
                      title: "",
                      action: "",
                      isCompiled: false,
                      readingRefIds: [],
                    }),
                  })
                }
                className="rounded border px-1.5 py-0.5 text-[9px] font-semibold"
                style={{ borderColor: theme.accentColor, color: theme.accentColor }}
              >
                + 子分支
              </button>
            </div>
          )}
        </div>

        {/* Local branch checks */}
        {(branch.checks || []).length > 0 && (
          <div className="pl-3 border-l-2 space-y-1.5" style={{ borderColor: theme.accentColor }}>
            <div className="text-[9px] font-bold" style={{ color: theme.accentColor, fontFamily: UI_FONT }}>
              分支 {path} 區域性 CHECK
            </div>
            {(branch.checks || []).map((chk, ci) => (
              <div
                key={chk.id || ci}
                className="rounded border p-2 text-[11px] space-y-1"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex-1 flex items-center gap-1">
                    <span className="font-bold">看到：</span>
                    <EditableText
                      value={chk.cue || ""}
                      onChange={(v) =>
                        patchHow({
                          branches: updateBranchTree(branches, branch.id, (x) => ({
                            ...x,
                            checks: (x.checks || []).map((cc, j) => (j === ci ? { ...cc, cue: v } : cc)),
                          })),
                        })
                      }
                      placeholder="特徵／線索"
                      font={font}
                    />
                  </div>
                  {editable && (
                    <button
                      type="button"
                      onClick={() =>
                        patchHow({
                          branches: updateBranchTree(branches, branch.id, (x) => ({
                            ...x,
                            checks: (x.checks || []).filter((_, j) => j !== ci),
                          })),
                        })
                      }
                      className="p-0.5 text-slate-400 hover:text-rose-600 print:hidden"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <span className="font-bold">→ 檢查：</span>
                  <EditableText
                    value={chk.check || ""}
                    onChange={(v) =>
                      patchHow({
                        branches: updateBranchTree(branches, branch.id, (x) => ({
                          ...x,
                          checks: (x.checks || []).map((cc, j) => (j === ci ? { ...cc, check: v } : cc)),
                        })),
                      })
                    }
                    placeholder="檢查條件"
                    font={font}
                  />
                </div>
                <ProvenanceChip
                  card={card}
                  papers={papers}
                  sourceRef={chk.failureModeSourceRef}
                  suffix="失效模式"
                  theme={theme}
                  onNavigatePaper={onNavigatePaper}
                />
              </div>
            ))}
          </div>
        )}

        {/* Nested sub-branches */}
        {(branch.branches || []).length > 0 && (
          <div className="pl-3 border-l-2 space-y-2" style={{ borderColor: theme.borderColor }}>
            {(branch.branches || []).map((child, ci) =>
              renderBranchNode(child, `${path}${String.fromCharCode(97 + ci)}`, depth + 1),
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full space-y-4">
      <V6PageHeaderBox
        title="APPLY"
        subtitle="CHECK · 分支 · CAN（方法型探究輸出與失效模式匯入處）"
        pageNumber={pageNumber}
        theme={theme}
      />

      {/* Flow bar */}
      <div
        className="rounded-sm border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[10px]"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, fontFamily: UI_FONT }}
      >
        <div className="flex flex-wrap items-center gap-2 font-bold" style={{ color: theme.headingColor }}>
          <span className="rounded border px-2 py-0.5" style={{ borderColor: theme.borderColor }}>
            ‖ CHECK（← 失效模式）
          </span>
          <span>──→</span>
          <span className="rounded border px-2 py-0.5" style={{ borderColor: theme.accentColor, color: theme.accentColor }}>
            ⑂ 分支（──→ 引用 WHAT.讀法）
          </span>
          <span>┄→</span>
          <span className="rounded border px-2 py-0.5" style={{ borderColor: theme.borderColor }}>
            ★ CAN
          </span>
        </div>
        <button
          type="button"
          disabled={!editable}
          onClick={() =>
            patchHow({ status: howData.status === "compiled" ? "uncompiled" : "compiled" })
          }
          className="rounded border px-2 py-0.5 text-[10px] font-mono font-bold disabled:cursor-default"
          style={{
            borderColor: howData.status === "compiled" ? "#059669" : "#d97706",
            color: howData.status === "compiled" ? "#059669" : "#b45309",
          }}
        >
          {howData.status === "compiled" ? "✓展 已編譯" : "⋯ 未編譯"}
        </button>
      </div>

      <RouteWarningsBanner messages={routeWarnings} theme={theme} />

      {/* =============================================================
          1. CHECK ←── 探究.輸出條目的失效模式
         ============================================================= */}
      <section
        id={`section-apply-check-${card.id}`}
        className="scroll-mt-8 rounded-sm border p-3 sm:p-4 space-y-3"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-2" style={{ borderColor: theme.borderColor }}>
          <div>
            <h3 className="text-xs font-bold flex items-center gap-1" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: theme.accentColor }} />
              1. APPLY · CHECK（前置關卡）
            </h3>
            <p className="text-[10px] mt-0.5" style={{ color: theme.mutedTextColor }}>
              去向規則：<b style={{ color: theme.accentColor }}>CHECK ←── 探究.輸出條目的失效模式</b>
            </p>
          </div>
          {editable && (
            <button
              type="button"
              onClick={() =>
                patchHow({
                  checks: [...checks, { id: `chk-${Date.now()}`, cue: "", check: "", keywords: [] }],
                })
              }
              className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold print:hidden"
              style={{ borderColor: theme.borderColor, color: theme.headingColor }}
            >
              <Plus className="h-3 w-3" /> 手動新增
            </button>
          )}
        </div>

        {/* Auto-detected output entry failure modes */}
        {failureModeEntries.length > 0 && (
          <div
            className="rounded border p-2.5 space-y-1.5 text-[10px]"
            style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
          >
            <div className="font-bold" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
              探究輸出條目的失效模式（{failureModeEntries.length}）
            </div>
            {failureModeEntries.map((item) => {
              const routed =
                findOutputEntryRoutes(card, item.inquiry.id, item.entry.id).checkIds.length > 0;
              return (
                <div
                  key={`${item.inquiry.id}:${item.entry.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1"
                  style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-bold" style={{ color: theme.headingColor }}>
                      {item.label}
                    </span>
                    <span className="mx-1.5" style={{ color: theme.mutedTextColor }}>·</span>
                    <span style={{ color: theme.textColor }}>失效模式：{item.entry.failureMode}</span>
                  </div>
                  {routed ? (
                    <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-emerald-700 flex-shrink-0">
                      <CheckCircle2 className="h-3 w-3" /> 已收入 CHECK
                    </span>
                  ) : editable ? (
                    <button
                      type="button"
                      onClick={() => {
                        const res = routeOutputEntryFailureModeToCheck(
                          card,
                          item.inquiry.id,
                          item.entry.id,
                        );
                        if (res.ok && res.patch) ed?.patch(res.patch as Partial<CardData>);
                      }}
                      className="rounded border px-2 py-0.5 text-[9px] font-bold flex-shrink-0 print:hidden"
                      style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                    >
                      + 收入 CHECK
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {checks.length === 0 ? (
          <p className="rounded border border-dashed p-3 text-center text-[11px] italic" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
            尚未填寫 CHECK 檢查項。
          </p>
        ) : (
          <div className="space-y-2">
            {checks.map((c, ci) => (
              <div
                key={c.id || ci}
                className="rounded-sm border p-2.5 space-y-1.5 text-xs"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 flex flex-wrap items-center gap-1 font-bold" style={{ color: theme.headingColor }}>
                    <span>看到：</span>
                    <EditableText
                      value={c.cue || ""}
                      onChange={(v) => {
                        const list = [...checks];
                        list[ci] = { ...list[ci], cue: v };
                        patchHow({ checks: list });
                      }}
                      placeholder="特徵／觸發線索"
                      font={font}
                    />
                  </div>
                  {editable && (
                    <button
                      type="button"
                      onClick={() => patchHow({ checks: checks.filter((_, x) => x !== ci) })}
                      className="p-0.5 text-slate-400 hover:text-rose-600 print:hidden"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {(editable || c.twoStageTransform) && (
                  <div className="rounded border px-2 py-1 text-[10px]" style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}>
                    <span className="font-bold mr-1" style={{ color: theme.mutedTextColor }}>→ 兩段式變換：</span>
                    <EditableText
                      value={c.twoStageTransform || ""}
                      onChange={(v) => {
                        const list = [...checks];
                        list[ci] = { ...list[ci], twoStageTransform: v };
                        patchHow({ checks: list });
                      }}
                      placeholder="（選填）"
                      font={font}
                    />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1" style={{ color: theme.textColor }}>
                  <span className="font-bold" style={{ color: theme.accentColor }}>→ 檢查：</span>
                  <EditableText
                    value={c.check || ""}
                    onChange={(v) => {
                      const list = [...checks];
                      list[ci] = { ...list[ci], check: v };
                      patchHow({ checks: list });
                    }}
                    placeholder="前置條件／失效模式檢查"
                    font={font}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t text-[9px]" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
                  <ProvenanceChip
                    card={card}
                    papers={papers}
                    sourceRef={c.failureModeSourceRef}
                    suffix="失效模式"
                    theme={theme}
                    onNavigatePaper={onNavigatePaper}
                  />
                  {(editable || c.source) && (
                    <span className="font-mono">
                      來源：
                      <EditableText
                        value={c.source || ""}
                        onChange={(v) => {
                          const list = [...checks];
                          list[ci] = { ...list[ci], source: v };
                          patchHow({ checks: list });
                        }}
                        placeholder="[源:失效模式]"
                        className="font-mono text-[9px]"
                      />
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* =============================================================
          2. 分支 ←── 方法型探究輸出條目；分支 ──→ 引用 WHAT.讀法
         ============================================================= */}
      <section
        id={`section-apply-branches-${card.id}`}
        className="scroll-mt-8 rounded-sm border p-3 sm:p-4 space-y-3"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-2" style={{ borderColor: theme.borderColor }}>
          <div>
            <h3 className="text-xs font-bold flex items-center gap-1" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
              <GitBranch className="h-3.5 w-3.5" style={{ color: theme.accentColor }} />
              2. APPLY · 分支
            </h3>
            <p className="text-[10px] mt-0.5" style={{ color: theme.mutedTextColor }}>
              去向規則：<b style={{ color: theme.accentColor }}>APPLY ←── 探究.輸出條目（方法型探究）</b> · <b style={{ color: theme.accentColor }}>分支 ──→ 引用 WHAT.讀法</b>
            </p>
          </div>
          {editable && (
            <button
              type="button"
              onClick={() =>
                patchHow({
                  branches: [
                    ...branches,
                    { id: `brn-${Date.now()}`, title: "", action: "", isCompiled: false, readingRefIds: [] },
                  ],
                })
              }
              className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold print:hidden"
              style={{ borderColor: theme.borderColor, color: theme.headingColor }}
            >
              <Plus className="h-3 w-3" /> 手動新增
            </button>
          )}
        </div>

        {editable && (
          <EntryAdoptPicker
            buttonLabel="收入分支"
            emptyHint="尚無可收入的輸出條目：請先將某組探究標記為「方法型探究」並填寫輸出條目。"
            candidates={methodCandidates}
            isAlreadyAdopted={(inqId, entryId) =>
              findOutputEntryRoutes(card, inqId, entryId).branchIds.length > 0
            }
            onAdopt={(inqId, entryId) => {
              const res = routeOutputEntryToApplyBranch(card, inqId, entryId);
              if (res.ok && res.patch) ed?.patch(res.patch as Partial<CardData>);
            }}
            theme={theme}
          />
        )}

        {branches.length === 0 ? (
          <p className="rounded border border-dashed p-3 text-center text-[11px] italic" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
            尚未建立分支。
          </p>
        ) : (
          <div className="space-y-2.5">
            {branches.map((branch, bi) => renderBranchNode(branch, `${bi + 1}`, 0))}
          </div>
        )}
      </section>

      {/* =============================================================
          3. CAN ←── 方法型探究輸出條目
         ============================================================= */}
      <section
        id={`section-apply-can-${card.id}`}
        className="scroll-mt-8 rounded-sm border p-3 sm:p-4 space-y-3"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-2" style={{ borderColor: theme.borderColor }}>
          <div>
            <h3 className="text-xs font-bold flex items-center gap-1" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
              <KeyRound className="h-3.5 w-3.5" style={{ color: theme.accentColor }} />
              3. APPLY · CAN（下游解鎖）
            </h3>
            <p className="text-[10px] mt-0.5" style={{ color: theme.mutedTextColor }}>
              去向規則：<b style={{ color: theme.accentColor }}>APPLY ←── 探究.輸出條目（方法型探究）</b>
            </p>
          </div>
          {editable && (
            <button
              type="button"
              onClick={() =>
                patchHow({
                  can: [...cans, { id: `can-${Date.now()}`, trigger: "", capability: "" }],
                })
              }
              className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold print:hidden"
              style={{ borderColor: theme.borderColor, color: theme.headingColor }}
            >
              <Plus className="h-3 w-3" /> 手動新增
            </button>
          )}
        </div>

        {editable && (
          <EntryAdoptPicker
            buttonLabel="收入 CAN"
            emptyHint="尚無可收入的輸出條目：請先將某組探究標記為「方法型探究」並填寫輸出條目。"
            candidates={methodCandidates}
            isAlreadyAdopted={(inqId, entryId) =>
              findOutputEntryRoutes(card, inqId, entryId).canIds.length > 0
            }
            onAdopt={(inqId, entryId) => {
              const res = routeOutputEntryToApplyCan(card, inqId, entryId);
              if (res.ok && res.patch) ed?.patch(res.patch as Partial<CardData>);
            }}
            theme={theme}
          />
        )}

        {cans.length === 0 ? (
          <p className="rounded border border-dashed p-3 text-center text-[11px] italic" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
            尚未填寫 CAN 解鎖能力。
          </p>
        ) : (
          <div className="space-y-2">
            {cans.map((item, ci) => (
              <div
                key={item.id || ci}
                className="rounded-sm border p-2.5 space-y-1 text-xs"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 flex flex-wrap items-center gap-1 font-bold" style={{ color: theme.headingColor }}>
                    <span>看到：</span>
                    <EditableText
                      value={item.trigger || ""}
                      onChange={(v) => {
                        const list = [...cans];
                        list[ci] = { ...list[ci], trigger: v };
                        patchHow({ can: list });
                      }}
                      placeholder="下游情境／觸發條件"
                      font={font}
                    />
                  </div>
                  {editable && (
                    <button
                      type="button"
                      onClick={() => patchHow({ can: cans.filter((_, x) => x !== ci) })}
                      className="p-0.5 text-slate-400 hover:text-rose-600 print:hidden"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1" style={{ color: theme.textColor }}>
                  <span className="font-bold" style={{ color: theme.accentColor }}>→ 就能做：</span>
                  <EditableText
                    value={item.capability || ""}
                    onChange={(v) => {
                      const list = [...cans];
                      list[ci] = { ...list[ci], capability: v };
                      patchHow({ can: list });
                    }}
                    placeholder="原本做不到的具體問題／能力"
                    font={font}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t text-[9px]" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>
                  <ProvenanceChip
                    card={card}
                    papers={papers}
                    sourceRef={item.sourceRef}
                    suffix="方法型探究"
                    theme={theme}
                    onNavigatePaper={onNavigatePaper}
                  />
                  {(editable || item.source) && (
                    <span className="font-mono">
                      來源：
                      <EditableText
                        value={item.source || ""}
                        onChange={(v) => {
                          const list = [...cans];
                          list[ci] = { ...list[ci], source: v };
                          patchHow({ can: list });
                        }}
                        placeholder="[源:方法型探究]"
                        className="font-mono text-[9px]"
                      />
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {(editable || howData.boundaryNotes) && (
        <div
          className="rounded-sm border p-3 space-y-1 text-xs"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
        >
          <div className="text-[10px] font-bold" style={{ color: theme.mutedTextColor, fontFamily: UI_FONT }}>
            邊界約束（選填）
          </div>
          <EditableText
            multiline
            rows={2}
            value={howData.boundaryNotes || ""}
            onChange={(v) => patchHow({ boundaryNotes: v })}
            placeholder="超出程序適用邊界時如何處理…"
            className="block w-full whitespace-pre-wrap"
            font={font}
            style={{ color: theme.textColor }}
          />
        </div>
      )}

      <CrossSystemRefsPanel
        card={card}
        sourceField="apply"
        subSlotSuggestions={["CHECK", "分支", "CAN"]}
        allCards={allCards}
        theme={theme}
        onOpenSystem={onOpenSystem}
      />

      <V6PageFooter note="APPLY · CHECK｜分支｜CAN" theme={theme} />
    </div>
  );
}
