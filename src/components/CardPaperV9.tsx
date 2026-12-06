"use client";

import React, { useMemo, useState } from "react";
import type { CardData } from "./KnowledgeCardNode";
import {
  CARD_PAPER_FIELD_LABELS,
  INQUIRY_LOG_TYPES,
  OMITTABLE_FIELD_OPTIONS,
  STATUS_TAG_OPTIONS,
  canRouteEntryFailureModeToCheck,
  canRouteEntryToApply,
  canRouteEntryToKnowledgePoint,
  canRouteEntryToPerspective,
  canRouteEntryToReading,
  createEmptyOutputEntry,
  createInquiryProcessLog,
  findOutputEntryRoutes,
  formatPaperNumber,
  formatStatusTag,
  getIncomingCrossSystemRefs,
  routeOutputEntryFailureModeToCheck,
  routeOutputEntryToApplyBranch,
  routeOutputEntryToApplyCan,
  routeOutputEntryToKnowledgePoint,
  routeOutputEntryToPerspective,
  routeOutputEntryToReading,
  unrouteOutputEntryFailureModeFromCheck,
  unrouteOutputEntryFromApplyBranch,
  unrouteOutputEntryFromApplyCan,
  unrouteOutputEntryFromKnowledgePoint,
  unrouteOutputEntryFromPerspective,
  unrouteOutputEntryFromReading,
  validateKnowledgeSystemRoutes,
  type CardPaperField,
  type CardPaperRecord,
  type InquiryContextRef,
  type InquiryGroup,
  type InquiryOutputEntry,
  type InquiryStep,
} from "@/lib/cardPapers";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  History,
  Lock,
  Plus,
  Trash2,
} from "lucide-react";
import { SoloAssessmentPanel } from "./SoloAssessmentPanel";
import { EditableText, useCardEdit } from "./CardPaperEditor";
import { MathText } from "./MathText";
import {
  CardPaperTheme,
  V6PageFooter,
  V6PageHeaderBox,
} from "./CardPaperSections";
import {
  CrossSystemRefsPanel,
  RouteWarningsBanner,
  UnbuiltRefsManager,
} from "./CrossSystemRefsPanel";
import { ApplyPaper, WhatPaper } from "./KnowledgeSystemWhatApply";

const UI_FONT = "'Varela Round', sans-serif";
const BLOOM_LEVELS = ["記憶", "理解", "應用", "分析", "評鑑", "創造"];

export function cardPaperTitle(paper: CardPaperRecord, inquiries: InquiryGroup[] = []): string {
  const fieldLabel = CARD_PAPER_FIELD_LABELS[paper.field];
  if (!paper.inquiryId) return fieldLabel;
  const index = inquiries.findIndex((inquiry) => inquiry.id === paper.inquiryId);
  const inquiry = index >= 0 ? inquiries[index] : undefined;
  const title = inquiry?.title?.trim() || `探究 ${index >= 0 ? index + 1 : ""}`.trim();
  return `${title} · ${fieldLabel}`;
}

function findPaperId(
  papers: CardPaperRecord[],
  field: CardPaperField,
  inquiryId?: string,
): string | undefined {
  return papers.find((p) => p.field === field && (!inquiryId || p.inquiryId === inquiryId))?.id;
}

function patchInquiry(
  card: CardData,
  inquiryId: string,
  update: (inquiry: InquiryGroup) => InquiryGroup,
): Partial<CardData> {
  return {
    inquiries: (card.inquiries || []).map((inquiry) =>
      inquiry.id === inquiryId ? update(inquiry) : inquiry,
    ),
  };
}

function updatePaperNote(card: CardData, paperId: string, note: string): Partial<CardData> {
  return {
    papers: (card.papers || []).map((paper) => (paper.id === paperId ? { ...paper, note } : paper)),
  };
}

function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const next = index + delta;
  if (next < 0 || next >= list.length) return list;
  const copy = [...list];
  [copy[index], copy[next]] = [copy[next], copy[index]];
  return copy;
}

function PaperNoteField({
  paper,
  card,
  theme,
}: {
  paper: CardPaperRecord;
  card: CardData;
  theme: CardPaperTheme;
}) {
  const ed = useCardEdit();
  if (!ed?.editable && !paper.note) return null;
  return (
    <div
      className="flex items-start gap-2 rounded-sm border px-2.5 py-2 text-[11px]"
      style={{
        borderColor: theme.borderColor,
        backgroundColor: theme.boxBg,
        color: theme.mutedTextColor,
      }}
    >
      <span
        className="font-bold flex-shrink-0"
        style={{ color: theme.headingColor, fontFamily: UI_FONT }}
      >
        紙面備註
      </span>
      <EditableText
        multiline
        rows={1}
        value={paper.note || ""}
        onChange={(value) => ed?.patch(updatePaperNote(card, paper.id, value))}
        placeholder="（可留空；可在卡頭目錄編輯）"
        className="block min-w-0 flex-1 whitespace-pre-wrap"
        style={{ color: theme.textColor }}
      />
    </div>
  );
}

function FieldText({
  label,
  hint,
  value,
  onChange,
  placeholder,
  theme,
  font,
  rows = 5,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  theme: CardPaperTheme;
  font: string;
  rows?: number;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span
          className="text-xs font-bold"
          style={{ color: theme.headingColor, fontFamily: UI_FONT }}
        >
          {label}
        </span>
        {hint && (
          <span className="text-[10px]" style={{ color: theme.mutedTextColor }}>
            {hint}
          </span>
        )}
      </div>
      <EditableText
        multiline
        rows={rows}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="block w-full min-h-16 rounded-sm border px-3 py-2 whitespace-pre-wrap text-sm leading-relaxed"
        font={font}
        style={{
          color: theme.textColor,
          borderColor: theme.borderColor,
          backgroundColor: theme.paperBg,
        }}
      />
    </div>
  );
}

// =========================================================================
//  1. 卡頭：目錄（紙號｜欄位｜備註）、省略說明、〔未建〕引用
// =========================================================================

function CardHeadPaper({
  card,
  paper,
  pageNumber,
  theme,
  font,
  papers,
  allCards,
  onNavigatePaper,
  onAddInquiry,
  onOpenSystem,
}: {
  card: CardData;
  paper: CardPaperRecord;
  pageNumber: string;
  theme: CardPaperTheme;
  font: string;
  papers: CardPaperRecord[];
  allCards: Array<Record<string, any>>;
  onNavigatePaper: (paperId: string, sectionId?: string) => void;
  onAddInquiry: (options?: {
    contextRef?: Partial<InquiryContextRef>;
    isMethodInquiry?: boolean;
  }) => void;
  onOpenSystem?: (cardId: string) => void;
}) {
  const ed = useCardEdit();
  const editable = !!ed?.editable;
  const inquiries = card.inquiries || [];
  const omittedSlots = card.omittedSlots || [];
  const knowledgePoints = card.whatData?.knowledgePoints || [];
  const readings = card.whatData?.readings || [];
  const perspectives = card.whatData?.perspectives || [];
  const checks = card.howData?.checks || [];
  const branches = card.howData?.branches || [];
  const cans = card.howData?.can || [];
  const kpTitleById = Object.fromEntries(
    knowledgePoints.map((kp) => [kp.id, kp.title || "（未命名知識點）"]),
  );

  const [customOmitSlot, setCustomOmitSlot] = useState("");
  const systemWarnings = useMemo(
    () => validateKnowledgeSystemRoutes(card).map((w) => w.message),
    [card],
  );

  const renderFieldMeta = (item: CardPaperRecord): React.ReactNode => {
    if (item.field === "card-head") {
      return (
        <span className="ml-1.5 text-[9px] font-normal" style={{ color: theme.mutedTextColor }}>
          目錄 · 省略說明 · 〔未建〕引用
        </span>
      );
    }
    if (item.field === "inquiry-context-ref" && item.inquiryId) {
      const inq = inquiries.find((i) => i.id === item.inquiryId);
      if (!inq) return null;
      const targetText =
        inq.contextRef?.kind === "knowledge-point"
          ? `→ 知識點：${(inq.contextRef.knowledgePointId && kpTitleById[inq.contextRef.knowledgePointId]) || "未指定"}`
          : "→ 系統情境";
      return (
        <span className="ml-1.5 inline-flex flex-wrap items-center gap-1 text-[9px] font-normal">
          <span style={{ color: theme.mutedTextColor }}>{targetText}</span>
          {inq.isMethodInquiry && (
            <span
              className="rounded border px-1 py-0.2 font-bold"
              style={{ borderColor: theme.accentColor, color: theme.accentColor }}
            >
              方法型
            </span>
          )}
        </span>
      );
    }
    if (item.field === "inquiry-reasoning" && item.inquiryId) {
      const inq = inquiries.find((i) => i.id === item.inquiryId);
      return inq ? (
        <span className="ml-1.5 text-[9px] font-normal" style={{ color: theme.mutedTextColor }}>
          {inq.steps.length} 段
        </span>
      ) : null;
    }
    if (item.field === "inquiry-output" && item.inquiryId) {
      const inq = inquiries.find((i) => i.id === item.inquiryId);
      return inq ? (
        <span className="ml-1.5 text-[9px] font-normal" style={{ color: theme.mutedTextColor }}>
          開頭一段 ＋ {inq.output?.entries?.length || 0} 條目
        </span>
      ) : null;
    }
    if (item.field === "inquiry-process-log" && item.inquiryId) {
      const inq = inquiries.find((i) => i.id === item.inquiryId);
      return inq ? (
        <span className="ml-1.5 text-[9px] font-normal" style={{ color: theme.mutedTextColor }}>
          {inq.processLogs?.length || 0} 筆
        </span>
      ) : null;
    }
    if (item.field === "what") {
      return (
        <span className="ml-1.5 text-[9px] font-normal" style={{ color: theme.mutedTextColor }}>
          知識點 {knowledgePoints.length} · 讀法 {readings.length} · 視角 {perspectives.length}
        </span>
      );
    }
    if (item.field === "apply") {
      return (
        <span className="ml-1.5 text-[9px] font-normal" style={{ color: theme.mutedTextColor }}>
          CHECK {checks.length} · 分支 {branches.length} · CAN {cans.length}
        </span>
      );
    }
    if (item.field === "diagnostic") {
      return (
        <span className="ml-1.5 text-[9px] font-normal" style={{ color: theme.mutedTextColor }}>
          Bloom {card.bloomLevel || "—"} · SOLO {card.soloData?.declaredLevel || card.soloLevel || "—"}
        </span>
      );
    }
    return null;
  };

  return (
    <div className="flex flex-col h-full space-y-4">
      <V6PageHeaderBox
        title="卡頭"
        subtitle="知識系統（＝一個主題，指一項知識）· 目錄、省略說明與〔未建〕引用"
        pageNumber={pageNumber}
        theme={theme}
      />

      {/* System identity */}
      <div
        className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-sm border"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div>
          <div
            className="text-[10px] font-bold mb-1"
            style={{ color: theme.mutedTextColor, fontFamily: UI_FONT }}
          >
            主題名稱（知識系統）
          </div>
          <EditableText
            value={card.title || ""}
            onChange={(value) => ed?.patch({ title: value })}
            placeholder="（輸入主題／知識名稱）"
            className="block text-xl font-bold"
            font={font}
            style={{ color: theme.headingColor }}
          />
        </div>
        <div>
          <div
            className="text-[10px] font-bold mb-1"
            style={{ color: theme.mutedTextColor, fontFamily: UI_FONT }}
          >
            領域
          </div>
          <EditableText
            value={card.domain || ""}
            onChange={(value) => ed?.patch({ domain: value })}
            placeholder="未指定領域"
            className="block text-base font-semibold"
            font={font}
            style={{ color: theme.textColor }}
          />
        </div>
        <div
          className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2"
          style={{ borderColor: theme.borderColor }}
        >
          <div className="flex items-center gap-2">
            <span
              className="text-[10px] font-bold"
              style={{ color: theme.mutedTextColor, fontFamily: UI_FONT }}
            >
              顆粒度
            </span>
            <EditableText
              value={card.granularity || ""}
              onChange={(value) => ed?.patch({ granularity: value })}
              placeholder="設定顆粒度"
              className="text-xs font-semibold"
              style={{ color: theme.textColor }}
            />
          </div>
          <span className="text-[10px]" style={{ color: theme.mutedTextColor }}>
            {inquiries.length} 組平等探究 · {papers.length} 張欄位紙
          </span>
        </div>
      </div>

      <RouteWarningsBanner messages={systemWarnings} theme={theme} />

      {/* ① 目錄（紙號｜欄位｜備註） */}
      <div
        className="rounded-sm border overflow-hidden"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b"
          style={{ borderColor: theme.borderColor }}
        >
          <div>
            <h3
              className="text-xs font-bold"
              style={{ color: theme.headingColor, fontFamily: UI_FONT }}
            >
              目錄（紙號｜欄位｜備註）
            </h3>
            <p className="text-[10px] mt-0.5" style={{ color: theme.mutedTextColor }}>
              探究可有多個且彼此平等；紙號僅依目錄排列自動編排，不代表主從。
            </p>
          </div>
          {editable && (
            <button
              type="button"
              onClick={() => onAddInquiry()}
              className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-semibold print:hidden"
              style={{ borderColor: theme.accentColor, color: theme.accentColor }}
            >
              <Plus className="h-3 w-3" /> 新增探究
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-left text-[11px]">
            <thead>
              <tr
                className="border-b"
                style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
              >
                <th className="px-3 py-1.5 font-semibold w-16">紙號</th>
                <th className="px-3 py-1.5 font-semibold">欄位</th>
                <th className="px-3 py-1.5 font-semibold w-[38%]">備註</th>
              </tr>
            </thead>
            <tbody>
              {papers.map((item) => (
                <tr
                  key={item.id}
                  className="border-b last:border-b-0 align-top"
                  style={{ borderColor: theme.borderColor }}
                >
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onNavigatePaper(item.id)}
                      className="font-mono font-bold hover:underline"
                      style={{ color: theme.accentColor }}
                      title={`前往 ${cardPaperTitle(item, inquiries)}`}
                    >
                      {formatPaperNumber(item.number)}
                    </button>
                  </td>
                  <td
                    className={`px-3 py-1.5 font-semibold ${item.inquiryId ? "pl-6" : ""}`}
                    style={{ color: theme.textColor }}
                  >
                    <button
                      type="button"
                      onClick={() => onNavigatePaper(item.id)}
                      className="hover:underline text-left"
                    >
                      {cardPaperTitle(item, inquiries)}
                    </button>
                    {renderFieldMeta(item)}
                  </td>
                  <td className="px-3 py-1">
                    <EditableText
                      multiline
                      rows={1}
                      value={item.note || ""}
                      onChange={(value) => ed?.patch(updatePaperNote(card, item.id, value))}
                      placeholder="（可留空）"
                      className="block w-full min-h-5 whitespace-pre-wrap"
                      font={font}
                      style={{ color: theme.mutedTextColor }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ② 省略說明 */}
      <div
        className="rounded-sm border overflow-hidden"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b"
          style={{ borderColor: theme.borderColor }}
        >
          <div>
            <h3
              className="text-xs font-bold"
              style={{ color: theme.headingColor, fontFamily: UI_FONT }}
            >
              省略說明（{omittedSlots.length}）
            </h3>
            <p className="text-[10px] mt-0.5" style={{ color: theme.mutedTextColor }}>
              凡本主題刻意省略之欄位，須在此交代理由，不可悄悄跳過。
            </p>
          </div>
          {editable && (
            <div className="flex flex-wrap items-center gap-1.5 print:hidden">
              <select
                value=""
                onChange={(e) => {
                  const slot = e.target.value;
                  if (!slot) return;
                  ed?.patch({ omittedSlots: [...omittedSlots, { slot, reason: "" }] });
                }}
                className="rounded border px-2 py-0.5 text-[10px]"
                style={{
                  borderColor: theme.borderColor,
                  backgroundColor: theme.paperBg,
                  color: theme.textColor,
                }}
              >
                <option value="">+ 宣告省略欄位…</option>
                {OMITTABLE_FIELD_OPTIONS.map((slot) => (
                  <option key={slot} value={slot}>
                    省略 {slot}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="p-3 space-y-2 text-[11px]">
          {omittedSlots.length === 0 ? (
            <p className="text-[10px] italic" style={{ color: theme.mutedTextColor }}>
              未宣告省略任何欄位。
            </p>
          ) : (
            <div className="space-y-1.5">
              {omittedSlots.map((entry, idx) => (
                <div
                  key={`${entry.slot}-${idx}`}
                  className="flex flex-wrap sm:flex-nowrap items-start gap-2 rounded border px-2.5 py-1.5"
                  style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
                >
                  <span
                    className="rounded border px-1.5 py-0.5 text-[10px] font-bold flex-shrink-0"
                    style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                  >
                    省略 {entry.slot}
                  </span>
                  <EditableText
                    multiline
                    rows={1}
                    value={entry.reason || ""}
                    onChange={(value) => {
                      const list = [...omittedSlots];
                      list[idx] = { ...list[idx], reason: value };
                      ed?.patch({ omittedSlots: list });
                    }}
                    placeholder="說明省略理由（例：與哪個欄位重複、無額外資訊量…）"
                    className="block flex-1 min-w-0 whitespace-pre-wrap"
                    font={font}
                    style={{ color: theme.textColor }}
                  />
                  {editable && (
                    <button
                      type="button"
                      onClick={() =>
                        ed?.patch({ omittedSlots: omittedSlots.filter((_, x) => x !== idx) })
                      }
                      className="p-0.5 text-slate-400 hover:text-rose-600 flex-shrink-0 print:hidden"
                      title="移除此省略說明"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {editable && (
            <div className="flex items-center gap-1.5 pt-1 print:hidden">
              <input
                value={customOmitSlot}
                onChange={(e) => setCustomOmitSlot(e.target.value)}
                placeholder="或輸入自訂省略欄位名…"
                className="flex-1 rounded border px-2 py-1 text-[10px]"
                style={{
                  borderColor: theme.borderColor,
                  backgroundColor: theme.paperBg,
                  color: theme.textColor,
                }}
              />
              <button
                type="button"
                disabled={!customOmitSlot.trim()}
                onClick={() => {
                  const slot = customOmitSlot.trim();
                  if (!slot) return;
                  ed?.patch({ omittedSlots: [...omittedSlots, { slot, reason: "" }] });
                  setCustomOmitSlot("");
                }}
                className="rounded border px-2 py-1 text-[10px] font-semibold disabled:opacity-40"
                style={{ borderColor: theme.borderColor, color: theme.headingColor }}
              >
                + 新增
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ③ 〔未建〕引用 */}
      <UnbuiltRefsManager
        card={card}
        papers={papers}
        allCards={allCards}
        theme={theme}
        onNavigatePaper={(paperId) => onNavigatePaper(paperId)}
      />

      {/* Compact routing rules cheat sheet */}
      <details
        className="rounded-sm border px-3 py-2 text-[10px]"
        style={{
          borderColor: theme.borderColor,
          backgroundColor: theme.boxBg,
          color: theme.mutedTextColor,
        }}
      >
        <summary className="cursor-pointer font-bold" style={{ fontFamily: UI_FONT }}>
          結構與輸出去向規則速查
        </summary>
        <pre className="mt-2 whitespace-pre-wrap font-mono text-[10px] leading-relaxed" style={{ color: theme.textColor }}>
{`輸出的去向（箭頭＝由哪裡進來）
  WHAT.知識點 ←── 探究.輸出條目（探究引用系統情境，且作者選擇收）
  WHAT.讀法   ←── 探究.輸出條目（探究引用某個知識點）
  WHAT.視角   ←── 探究.輸出條目（探究引用某個知識點）
  APPLY       ←── 探究.輸出條目（方法型探究）
  CHECK       ←── 探究.輸出條目的失效模式
  分支        ──→ 引用 WHAT.讀法

跨系統引用
  任何欄位 ──→ 別的系統的 讀法 ｜ 視角 ｜ 輸出條目（輸出開頭一段不被引用）`}
        </pre>
      </details>

      <CrossSystemRefsPanel
        card={card}
        sourceField="card-head"
        subSlotSuggestions={["卡頭"]}
        allCards={allCards}
        theme={theme}
        onOpenSystem={onOpenSystem}
      />

      <V6PageFooter note="卡頭 · 目錄｜省略說明｜〔未建〕引用" theme={theme} />
      <span className="sr-only">{paper.id}</span>
    </div>
  );
}

// =========================================================================
//  2. 情境（系統情境）
// =========================================================================

function SystemSituationPaper({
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
  onAddInquiry: (options?: {
    contextRef?: Partial<InquiryContextRef>;
    isMethodInquiry?: boolean;
  }) => void;
  onOpenSystem?: (cardId: string) => void;
}) {
  const ed = useCardEdit();
  const editable = !!ed?.editable;
  const inquiries = card.inquiries || [];
  const citingInquiries = inquiries.filter(
    (inq) => inq.contextRef?.kind === "system-situation",
  );

  return (
    <div className="flex flex-col h-full space-y-4">
      <V6PageHeaderBox
        title="情境（系統情境）"
        subtitle="整個知識系統共用的起點情境；探究可引用此系統情境，其輸出條目可由作者選擇收入 WHAT.知識點"
        pageNumber={pageNumber}
        theme={theme}
      />

      <div
        className="flex-1 rounded-sm border p-3 sm:p-4 space-y-4"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <FieldText
          label="系統情境"
          hint="描述引發本主題／這項知識的具體情境、精確對象與問題"
          value={card.systemSituation || ""}
          onChange={(value) => ed?.patch({ systemSituation: value })}
          placeholder="記錄本知識系統的共同起點情境（支援 LaTeX）…"
          theme={theme}
          font={font}
          rows={10}
        />

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11px]"
          style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
              引用此系統情境的探究（{citingInquiries.length}）：
            </span>
            {citingInquiries.length === 0 ? (
              <span className="italic">尚無</span>
            ) : (
              citingInquiries.map((inq) => {
                const pid = findPaperId(papers, "inquiry-context-ref", inq.id);
                return (
                  <button
                    key={inq.id}
                    type="button"
                    onClick={() => pid && onNavigatePaper(pid)}
                    className="rounded border px-2 py-0.5 text-[10px] font-semibold hover:underline"
                    style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                  >
                    {inq.title}
                  </button>
                );
              })
            )}
          </div>
          {editable && (
            <button
              type="button"
              onClick={() => onAddInquiry({ contextRef: { kind: "system-situation" } })}
              className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-semibold print:hidden"
              style={{ borderColor: theme.accentColor, color: theme.accentColor }}
            >
              <Plus className="h-3 w-3" /> 引用此情境開新探究
            </button>
          )}
        </div>
      </div>

      <CrossSystemRefsPanel
        card={card}
        sourceField="system-situation"
        subSlotSuggestions={["系統情境"]}
        allCards={allCards}
        theme={theme}
        onOpenSystem={onOpenSystem}
      />

      <V6PageFooter note="情境（系統情境）" theme={theme} />
    </div>
  );
}

// =========================================================================
//  3. 探究（可有多個，平等）：引用情境｜推演與思路｜整理｜輸出｜過程日誌
// =========================================================================

function InquiryStepEditor({
  step,
  index,
  theme,
  font,
  editable,
  onChange,
  onRemove,
  canRemove,
}: {
  step: InquiryStep;
  index: number;
  theme: CardPaperTheme;
  font: string;
  editable: boolean;
  onChange: (step: InquiryStep) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const label = step.kind === "thinking" ? "思路" : "推演";
  return (
    <div
      className="relative rounded-sm border p-3 space-y-2"
      style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-xs font-bold"
          style={{ color: theme.accentColor, fontFamily: UI_FONT }}
        >
          {index + 1}. {label}
        </span>
        {editable && (
          <button
            type="button"
            disabled={!canRemove}
            onClick={onRemove}
            className="rounded p-1 text-slate-400 hover:text-rose-600 disabled:opacity-25 print:hidden"
            title={canRemove ? "刪除此段；後續思路／推演會重新交替" : "至少保留一段思路"}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {index > 0 && (
        <FieldText
          label="承接上一段的連結"
          value={step.connectionToPrevious || ""}
          onChange={(value) => onChange({ ...step, connectionToPrevious: value })}
          placeholder="說明這一段如何從上一段思路／推演接續。"
          theme={theme}
          font={font}
          rows={2}
        />
      )}
      <FieldText
        label={label}
        value={step.content || ""}
        onChange={(value) => onChange({ ...step, content: value })}
        placeholder={label === "思路" ? "記錄這一步的思路。" : "記錄這一步的推演。"}
        theme={theme}
        font={font}
        rows={5}
      />
    </div>
  );
}

function InquiryProcessLogSection({
  inquiry,
  editable,
  theme,
  font,
  onAppendLog,
  onDeleteLog,
}: {
  inquiry: InquiryGroup;
  editable: boolean;
  theme: CardPaperTheme;
  font: string;
  onAppendLog: (entry: ReturnType<typeof createInquiryProcessLog>) => void;
  onDeleteLog: (logId: string) => void;
}) {
  const logs = inquiry.processLogs || [];
  const [logType, setLogType] = useState<string>("[增量]");
  const [title, setTitle] = useState("");
  const [oldContent, setOldContent] = useState("");
  const [newContent, setNewContent] = useState("");
  const [explanation, setExplanation] = useState("");

  const handleSubmit = () => {
    if (!editable || !title.trim()) return;
    onAppendLog(
      createInquiryProcessLog({
        logType,
        title: title.trim(),
        oldContent: oldContent.trim() || undefined,
        newContent: newContent.trim() || undefined,
        explanation: explanation.trim() || undefined,
      }),
    );
    setTitle("");
    setOldContent("");
    setNewContent("");
    setExplanation("");
  };

  return (
    <div className="space-y-4">
      {/* Legend */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]" style={{ fontFamily: UI_FONT }}>
        <div
          className="rounded border p-2 space-y-0.5"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
        >
          <div className="font-bold flex items-center gap-1.5" style={{ color: theme.headingColor }}>
            <span className="inline-block w-3 h-3 rounded-xs" style={{ backgroundColor: theme.accentColor }} />
            [增量] 塗滿一格
          </div>
          <p style={{ color: theme.mutedTextColor }}>新內容補充舊內容，舊的大體沒錯</p>
        </div>
        <div
          className="rounded border p-2 space-y-0.5"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
        >
          <div className="font-bold text-rose-700 flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center w-3 h-3 border border-rose-600 rounded-xs text-[9px]">
              ✕
            </span>
            [框架衝突] 打叉
          </div>
          <p style={{ color: theme.mutedTextColor }}>跨時間新舊矛盾，並排寫清舊主張錯在哪</p>
        </div>
        <div
          className="rounded border p-2 space-y-0.5"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
        >
          <div className="font-bold text-amber-700 flex items-center gap-1.5">
            <span className="inline-flex gap-0.5">
              <span className="w-2 h-3 bg-amber-600 rounded-xs inline-block" />
              <span className="w-2 h-3 bg-amber-600 rounded-xs inline-block" />
            </span>
            [同session矛盾] 相鄰兩格
          </div>
          <p style={{ color: theme.mutedTextColor }}>同一次推演內前後打架</p>
        </div>
      </div>

      {/* Grid progress strip */}
      <div
        className="rounded border p-2.5 space-y-1.5"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
      >
        <div className="text-[10px] font-bold" style={{ color: theme.mutedTextColor, fontFamily: UI_FONT }}>
          本探究方格日誌進度（{logs.length} 筆，只增不改）
        </div>
        <div className="flex flex-wrap gap-1">
          {Array.from({ length: Math.max(10, logs.length + 2) }).map((_, i) => {
            const log = logs[i];
            const isConflict = log?.logType?.includes("衝突");
            const isSession = log?.logType?.includes("session");
            return (
              <div
                key={i}
                className="w-6 h-6 border rounded-xs flex items-center justify-center text-[10px] font-mono font-bold"
                style={{
                  borderColor: theme.borderColor,
                  backgroundColor: log
                    ? isConflict
                      ? "#fee2e2"
                      : isSession
                        ? "#fef3c7"
                        : theme.accentColor
                    : "transparent",
                  color: log
                    ? isConflict
                      ? "#b91c1c"
                      : isSession
                        ? "#92400e"
                        : "#ffffff"
                    : "transparent",
                }}
                title={log ? `${log.createdAt?.slice(0, 10) || ""} ${log.logType} ${log.title}` : `格 ${i + 1}`}
              >
                {log ? (isConflict ? "✕" : isSession ? "‖" : "■") : ""}
              </div>
            );
          })}
        </div>
      </div>

      {/* Append form */}
      {editable && (
        <div
          className="rounded border p-3 space-y-2 text-[11px] print:hidden"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
        >
          <div className="font-bold flex items-center gap-1" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
            <History className="h-3.5 w-3.5" style={{ color: theme.accentColor }} />
            追加日誌（附時間戳）
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
            <select
              value={logType}
              onChange={(e) => setLogType(e.target.value)}
              className="rounded border px-2 py-1 text-[11px] font-bold"
              style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
            >
              {INQUIRY_LOG_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="日誌標題（例：卡關→轉折／修正假設…）"
              className="sm:col-span-2 rounded border px-2 py-1 text-[11px]"
              style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <textarea
              rows={2}
              value={oldContent}
              onChange={(e) => setOldContent(e.target.value)}
              placeholder="舊理解／舊主張（選填，衝突類建議並排寫）"
              className="rounded border px-2 py-1 text-[11px]"
              style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
            />
            <textarea
              rows={2}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="新理解／修正後主張（選填）"
              className="rounded border px-2 py-1 text-[11px]"
              style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
            />
          </div>
          <textarea
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="說明／脈絡剖析（選填）"
            className="w-full rounded border px-2 py-1 text-[11px]"
            style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor }}
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!title.trim()}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10px] font-bold disabled:opacity-40"
              style={{ borderColor: theme.accentColor, backgroundColor: theme.accentColor, color: "#fff" }}
            >
              <Plus className="h-3 w-3" /> 新增日誌
            </button>
          </div>
        </div>
      )}

      {/* Entries */}
      {logs.length === 0 ? (
        <p
          className="rounded border border-dashed p-4 text-center text-xs italic"
          style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
        >
          本探究尚無過程日誌記錄。
        </p>
      ) : (
        <div className="space-y-2">
          {logs.map((log) => (
            <div
              key={log.id}
              className="rounded border p-2.5 space-y-1.5 text-xs"
              style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg, fontFamily: font }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2" style={{ fontFamily: UI_FONT }}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="rounded border px-1.5 py-0.2 text-[9px] font-bold"
                    style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                  >
                    {log.logType}
                  </span>
                  <span className="font-bold" style={{ color: theme.headingColor }}>
                    {log.title}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {log.createdAt && (
                    <span className="text-[10px] font-mono" style={{ color: theme.mutedTextColor }}>
                      {log.createdAt.slice(0, 10)}
                    </span>
                  )}
                  {editable && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm("過程日誌原則上只增不改；確定要刪除此筆誤記嗎？")) {
                          onDeleteLog(log.id);
                        }
                      }}
                      className="p-0.5 text-slate-400 hover:text-rose-600 print:hidden"
                      title="刪除誤記"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              {(log.oldContent || log.newContent) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div
                    className="rounded border p-2"
                    style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
                  >
                    <div className="text-[9px] font-bold text-rose-700 mb-0.5" style={{ fontFamily: UI_FONT }}>
                      舊理解
                    </div>
                    <MathText text={log.oldContent || "—"} />
                  </div>
                  <div
                    className="rounded border p-2"
                    style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
                  >
                    <div className="text-[9px] font-bold text-emerald-700 mb-0.5" style={{ fontFamily: UI_FONT }}>
                      新理解
                    </div>
                    <MathText text={log.newContent || "—"} />
                  </div>
                </div>
              )}
              {log.explanation && (
                <div className="text-[11px] leading-relaxed" style={{ color: theme.mutedTextColor }}>
                  <MathText text={log.explanation} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function InquiryFieldPaper({
  card,
  paper,
  pageNumber,
  papers,
  allCards,
  theme,
  font,
  inquiry,
  inquiryIndex,
  onNavigatePaper,
  onRemoveInquiry,
  onOpenSystem,
}: {
  card: CardData;
  paper: CardPaperRecord;
  pageNumber: string;
  papers: CardPaperRecord[];
  allCards: Array<Record<string, any>>;
  theme: CardPaperTheme;
  font: string;
  inquiry: InquiryGroup;
  inquiryIndex: number;
  onNavigatePaper: (paperId: string, sectionId?: string) => void;
  onRemoveInquiry: (inquiryId: string) => void;
  onOpenSystem?: (cardId: string) => void;
}) {
  const ed = useCardEdit();
  const editable = !!ed?.editable;
  const field = paper.field;
  const inquiries = card.inquiries || [];
  const knowledgePoints = card.whatData?.knowledgePoints || [];
  const groupTitle = inquiry.title?.trim() || `探究 ${inquiryIndex + 1}`;
  const sysSitPaperId = findPaperId(papers, "system-situation");
  const contextPaperId = findPaperId(papers, "inquiry-context-ref", inquiry.id);
  const whatPaperId = findPaperId(papers, "what");
  const applyPaperId = findPaperId(papers, "apply");

  const update = (fn: (current: InquiryGroup) => InquiryGroup) => {
    if (editable) ed?.patch(patchInquiry(card, inquiry.id, fn));
  };

  const pageTitle = cardPaperTitle(paper, inquiries);
  const subtitleByField: Partial<Record<CardPaperField, string>> = {
    "inquiry-context-ref": "引用情境 ─────→ 系統情境 ｜ 某個知識點（決定輸出條目的去向）",
    "inquiry-reasoning": "思路與推演依序交替；各段以承接文字連在同一條推理路徑上",
    "inquiry-organization": "選填整理紙；整理本探究的中間結構或要點",
    "inquiry-output": "開頭一段（回到情境，不被引用）＋ 條目（可多條；每條附地位標籤與失效模式）",
    "inquiry-process-log": "本探究的過程日誌（只增不改，附時間戳）",
  };

  const referencedKp =
    inquiry.contextRef?.kind === "knowledge-point"
      ? knowledgePoints.find((kp) => kp.id === inquiry.contextRef.knowledgePointId)
      : undefined;

  const inquiryWarnings = useMemo(
    () =>
      validateKnowledgeSystemRoutes(card)
        .filter((w) => w.inquiryId === inquiry.id)
        .map((w) => w.message),
    [card, inquiry.id],
  );

  const subSlotSuggestions =
    field === "inquiry-output"
      ? (inquiry.output?.entries || []).map((e, i) =>
          e.title?.trim() ? `條目 ${i + 1}：${e.title.trim()}` : `條目 ${i + 1}`,
        )
      : [CARD_PAPER_FIELD_LABELS[field]];

  const toggleRoute = (
    already: boolean,
    addFn: () => { ok: boolean; patch?: Record<string, any> },
    removeFn: () => Record<string, any>,
  ) => {
    if (!editable) return;
    if (already) {
      ed?.patch(removeFn() as Partial<CardData>);
    } else {
      const res = addFn();
      if (res.ok && res.patch) ed?.patch(res.patch as Partial<CardData>);
    }
  };

  const updateOutputEntry = (entryId: string, fn: (e: InquiryOutputEntry) => InquiryOutputEntry) => {
    update((current) => ({
      ...current,
      output: {
        ...current.output,
        entries: (current.output?.entries || []).map((item) =>
          item.id === entryId ? fn(item) : item,
        ),
      },
    }));
  };

  return (
    <div className="flex flex-col h-full space-y-4">
      <V6PageHeaderBox
        title={pageTitle}
        subtitle={subtitleByField[field]}
        pageNumber={pageNumber}
        theme={theme}
      />

      {/* Slim context ribbon on sibling papers inside this inquiry */}
      {field !== "inquiry-context-ref" && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-sm border px-3 py-1.5 text-[10px]"
          style={{
            borderColor: theme.borderColor,
            backgroundColor: theme.boxBg,
            color: theme.mutedTextColor,
            fontFamily: UI_FONT,
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span>引用情境：</span>
            <button
              type="button"
              onClick={() => contextPaperId && onNavigatePaper(contextPaperId)}
              className="font-bold hover:underline"
              style={{ color: theme.accentColor }}
            >
              {inquiry.contextRef?.kind === "knowledge-point"
                ? `知識點《${referencedKp?.title || "未指定"}》`
                : "系統情境"}
            </button>
            {inquiry.isMethodInquiry && (
              <span
                className="rounded border px-1.5 py-0.2 text-[9px] font-bold"
                style={{ borderColor: theme.accentColor, color: theme.accentColor }}
              >
                方法型探究
              </span>
            )}
          </div>
          {field === "inquiry-output" && editable && (
            <label className="inline-flex items-center gap-1 cursor-pointer print:hidden">
              <input
                type="checkbox"
                checked={!!inquiry.isMethodInquiry}
                onChange={(e) =>
                  update((current) => ({ ...current, isMethodInquiry: e.target.checked }))
                }
              />
              <span className="font-semibold" style={{ color: theme.headingColor }}>
                方法型探究（可收入 APPLY）
              </span>
            </label>
          )}
        </div>
      )}

      {(field === "inquiry-context-ref" || field === "inquiry-output") && (
        <RouteWarningsBanner messages={inquiryWarnings} theme={theme} />
      )}

      <div
        className="flex-1 rounded-sm border p-3 sm:p-4 space-y-4"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        {/* ---- 引用情境 ---- */}
        {field === "inquiry-context-ref" && (
          <>
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-b pb-3"
              style={{ borderColor: theme.borderColor }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="text-[10px] font-bold flex-shrink-0"
                  style={{ color: theme.mutedTextColor, fontFamily: UI_FONT }}
                >
                  探究名稱
                </span>
                <EditableText
                  value={inquiry.title || ""}
                  onChange={(value) => update((current) => ({ ...current, title: value }))}
                  placeholder={`探究 ${inquiryIndex + 1}`}
                  className="text-sm font-bold"
                  font={font}
                  style={{ color: theme.headingColor }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <label className="inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[10px] font-semibold cursor-pointer" style={{ borderColor: inquiry.isMethodInquiry ? theme.accentColor : theme.borderColor, color: inquiry.isMethodInquiry ? theme.accentColor : theme.textColor }}>
                  <input
                    type="checkbox"
                    disabled={!editable}
                    checked={!!inquiry.isMethodInquiry}
                    onChange={(e) =>
                      update((current) => ({ ...current, isMethodInquiry: e.target.checked }))
                    }
                  />
                  方法型探究（輸出可收入 APPLY）
                </label>
                {editable && (
                  <button
                    type="button"
                    disabled={inquiries.length <= 1}
                    onClick={() => onRemoveInquiry(inquiry.id)}
                    className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] text-rose-700 border-rose-300 disabled:opacity-35"
                    title={inquiries.length <= 1 ? "至少保留一組探究" : "刪除此探究及其五張欄位紙"}
                  >
                    <Trash2 className="h-3 w-3" /> 刪除探究
                  </button>
                )}
              </div>
            </div>

            {/* Two-way reference selector */}
            <div className="space-y-2.5">
              <div
                className="text-xs font-bold"
                style={{ color: theme.headingColor, fontFamily: UI_FONT }}
              >
                引用對象（二擇一）：系統情境 ｜ 某個知識點
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!editable}
                  onClick={() =>
                    update((current) => ({
                      ...current,
                      contextRef: { kind: "system-situation", note: current.contextRef?.note || "" },
                    }))
                  }
                  className="rounded-sm border p-3 text-left space-y-1 transition-all disabled:cursor-default"
                  style={{
                    borderColor:
                      inquiry.contextRef?.kind === "system-situation"
                        ? theme.accentColor
                        : theme.borderColor,
                    backgroundColor:
                      inquiry.contextRef?.kind === "system-situation"
                        ? `${theme.accentColor}16`
                        : theme.paperBg,
                  }}
                >
                  <div className="text-xs font-bold" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
                    {inquiry.contextRef?.kind === "system-situation" ? "● " : "○ "}
                    引用：系統情境
                  </div>
                  <p className="text-[10px]" style={{ color: theme.mutedTextColor }}>
                    輸出條目可由作者選擇收入 <b>WHAT.知識點</b>
                  </p>
                </button>

                <button
                  type="button"
                  disabled={!editable}
                  onClick={() =>
                    update((current) => ({
                      ...current,
                      contextRef: {
                        kind: "knowledge-point",
                        knowledgePointId:
                          current.contextRef?.knowledgePointId || knowledgePoints[0]?.id,
                        note: current.contextRef?.note || "",
                      },
                    }))
                  }
                  className="rounded-sm border p-3 text-left space-y-1 transition-all disabled:cursor-default"
                  style={{
                    borderColor:
                      inquiry.contextRef?.kind === "knowledge-point"
                        ? theme.accentColor
                        : theme.borderColor,
                    backgroundColor:
                      inquiry.contextRef?.kind === "knowledge-point"
                        ? `${theme.accentColor}16`
                        : theme.paperBg,
                  }}
                >
                  <div className="text-xs font-bold" style={{ color: theme.headingColor, fontFamily: UI_FONT }}>
                    {inquiry.contextRef?.kind === "knowledge-point" ? "● " : "○ "}
                    引用：某個知識點
                  </div>
                  <p className="text-[10px]" style={{ color: theme.mutedTextColor }}>
                    輸出條目可收入 <b>WHAT.讀法</b> 或 <b>WHAT.視角</b>
                  </p>
                </button>
              </div>
            </div>

            {/* Live target preview */}
            {inquiry.contextRef?.kind === "system-situation" ? (
              <div
                className="rounded-sm border p-3 space-y-2"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
              >
                <div className="flex items-center justify-between gap-2 text-[10px]" style={{ fontFamily: UI_FONT }}>
                  <span className="font-bold" style={{ color: theme.headingColor }}>
                    引用的系統情境內容（唯讀預覽）
                  </span>
                  {sysSitPaperId && (
                    <button
                      type="button"
                      onClick={() => onNavigatePaper(sysSitPaperId)}
                      className="font-semibold hover:underline"
                      style={{ color: theme.accentColor }}
                    >
                      前往編輯系統情境 →
                    </button>
                  )}
                </div>
                <div className="text-xs leading-relaxed whitespace-pre-wrap" style={{ color: theme.textColor, fontFamily: font }}>
                  {card.systemSituation?.trim() ? (
                    <MathText text={card.systemSituation} />
                  ) : (
                    <span className="italic opacity-60">（系統情境尚未填寫；請點右上角前往填寫）</span>
                  )}
                </div>
              </div>
            ) : (
              <div
                className="rounded-sm border p-3 space-y-2.5"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]" style={{ fontFamily: UI_FONT }}>
                  <span className="font-bold" style={{ color: theme.headingColor }}>
                    指定引用的 WHAT.知識點
                  </span>
                  {whatPaperId && (
                    <button
                      type="button"
                      onClick={() => onNavigatePaper(whatPaperId, `section-what-kp-${card.id}`)}
                      className="font-semibold hover:underline"
                      style={{ color: theme.accentColor }}
                    >
                      前往 WHAT.知識點 →
                    </button>
                  )}
                </div>
                {knowledgePoints.length > 0 ? (
                  <>
                    <select
                      disabled={!editable}
                      value={inquiry.contextRef?.knowledgePointId || ""}
                      onChange={(e) =>
                        update((current) => ({
                          ...current,
                          contextRef: {
                            kind: "knowledge-point",
                            knowledgePointId: e.target.value || undefined,
                            note: current.contextRef?.note || "",
                          },
                        }))
                      }
                      className="w-full rounded border px-2.5 py-1.5 text-xs font-semibold"
                      style={{
                        borderColor: theme.borderColor,
                        backgroundColor: theme.boxBg,
                        color: theme.textColor,
                      }}
                    >
                      <option value="">（請選擇一個知識點）</option>
                      {knowledgePoints.map((kp, idx) => (
                        <option key={kp.id} value={kp.id}>
                          KP{idx + 1} · {kp.title || "（未命名知識點）"}
                        </option>
                      ))}
                    </select>
                    {referencedKp ? (
                      <div
                        className="rounded border p-2.5 text-xs leading-relaxed whitespace-pre-wrap"
                        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg, color: theme.textColor, fontFamily: font }}
                      >
                        <MathText text={referencedKp.content || "（此知識點尚無內文）"} />
                      </div>
                    ) : (
                      <p className="text-[10px] text-amber-700 flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3" /> 尚未選定有效的知識點。
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-[11px] italic" style={{ color: theme.mutedTextColor }}>
                    WHAT.知識點目前為空；請先由引用「系統情境」的探究收入一個知識點（或於 WHAT 手動建立）。
                  </p>
                )}
              </div>
            )}

            <FieldText
              label="切入角度／引用備註（選填）"
              hint="記錄本探究針對上述情境或知識點想追問的具體切角"
              value={inquiry.contextRef?.note || ""}
              onChange={(value) =>
                update((current) => ({
                  ...current,
                  contextRef: { ...current.contextRef, note: value },
                }))
              }
              placeholder="（可留空）"
              theme={theme}
              font={font}
              rows={4}
            />
          </>
        )}

        {/* ---- 推演與思路 ---- */}
        {field === "inquiry-reasoning" && (
          <div className="space-y-3">
            {inquiry.steps.map((step, index) => (
              <InquiryStepEditor
                key={step.id}
                step={step}
                index={index}
                theme={theme}
                font={font}
                editable={editable}
                onChange={(nextStep) =>
                  update((current) => ({
                    ...current,
                    steps: current.steps.map((item) => (item.id === step.id ? nextStep : item)),
                  }))
                }
                onRemove={() =>
                  update((current) => ({
                    ...current,
                    steps: current.steps
                      .filter((item) => item.id !== step.id)
                      .map((item, position) => ({
                        ...item,
                        kind: position % 2 === 0 ? "thinking" : "derivation",
                        ...(position === 0 ? { connectionToPrevious: undefined } : {}),
                      })),
                  }))
                }
                canRemove={inquiry.steps.length > 1}
              />
            ))}
            {editable && (
              <button
                type="button"
                onClick={() => {
                  const index = inquiry.steps.length;
                  const nextStep: InquiryStep = {
                    id: `${inquiry.id}-step-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    kind: index % 2 === 0 ? "thinking" : "derivation",
                    content: "",
                    ...(index > 0 ? { connectionToPrevious: "" } : {}),
                  };
                  update((current) => ({ ...current, steps: [...current.steps, nextStep] }));
                }}
                className="inline-flex items-center gap-1 rounded border px-2.5 py-1.5 text-[11px] font-semibold print:hidden"
                style={{ borderColor: theme.accentColor, color: theme.accentColor }}
              >
                <Plus className="h-3.5 w-3.5" /> 追加下一段「
                {inquiry.steps.length % 2 === 0 ? "思路" : "推演"}」
              </button>
            )}
          </div>
        )}

        {/* ---- 整理（選填） ---- */}
        {field === "inquiry-organization" && (
          <>
            <FieldText
              label="整理（選填）"
              hint="可留空；若推演較長，可在此整理脈絡後再寫輸出"
              value={inquiry.organization || ""}
              onChange={(value) => update((current) => ({ ...current, organization: value }))}
              placeholder="可留空；若要整理，請在此欄位紙記錄。"
              theme={theme}
              font={font}
              rows={8}
            />
            {inquiry.legacyRecovery && (
              <details
                className="rounded border p-2.5 text-[11px]"
                style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg, color: theme.mutedTextColor }}
              >
                <summary className="cursor-pointer font-bold" style={{ fontFamily: UI_FONT }}>
                  v9 舊欄位保留：原「回收」內容（已保留不刪）
                </summary>
                <div className="mt-2 whitespace-pre-wrap text-xs" style={{ color: theme.textColor, fontFamily: font }}>
                  <MathText text={inquiry.legacyRecovery} />
                </div>
                {editable && (
                  <button
                    type="button"
                    onClick={() =>
                      update((current) => ({
                        ...current,
                        organization: current.organization?.trim()
                          ? `${current.organization}\n\n${current.legacyRecovery}`
                          : current.legacyRecovery || "",
                      }))
                    }
                    className="mt-2 rounded border px-2 py-0.5 text-[10px] font-semibold"
                    style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                  >
                    複製到「整理」
                  </button>
                )}
              </details>
            )}
          </>
        )}

        {/* ---- 輸出：開頭一段（回到情境，不被引用）＋ 條目（地位標籤＋失效模式） ---- */}
        {field === "inquiry-output" && (
          <div className="space-y-5">
            {/* 開頭一段（不被引用） */}
            <div
              className="rounded-sm border p-3 space-y-2"
              style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className="text-xs font-bold"
                    style={{ color: theme.headingColor, fontFamily: UI_FONT }}
                  >
                    開頭一段（回到情境）
                  </span>
                  <span
                    className="inline-flex items-center gap-1 rounded border px-1.5 py-0.2 text-[9px] font-bold"
                    style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
                    title="開頭一段只用於回到情境作答／收束，不會出現在任何引用或去向選單中"
                  >
                    <Lock className="h-2.5 w-2.5" /> 不被引用
                  </span>
                </div>
                <span className="text-[10px]" style={{ color: theme.mutedTextColor }}>
                  僅回到情境收束，不被 WHAT／APPLY 或別的系統引用
                </span>
              </div>
              <EditableText
                multiline
                rows={4}
                value={inquiry.output?.opening || ""}
                onChange={(value) =>
                  update((current) => ({
                    ...current,
                    output: { ...current.output, opening: value },
                  }))
                }
                placeholder="用情境語言回應本探究引用的情境／知識點（此段不會被引用）…"
                className="block w-full min-h-16 rounded border px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap"
                font={font}
                style={{
                  borderColor: theme.borderColor,
                  backgroundColor: theme.boxBg,
                  color: theme.textColor,
                }}
              />
            </div>

            {/* 條目（可多條；每條附地位標籤與失效模式） */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3
                    className="text-xs font-bold"
                    style={{ color: theme.headingColor, fontFamily: UI_FONT }}
                  >
                    輸出條目（{inquiry.output?.entries?.length || 0}）
                  </h3>
                  <p className="text-[10px]" style={{ color: theme.mutedTextColor }}>
                    每條皆可被引用，並附「地位標籤」與「失效模式」（失效模式可收入 APPLY.CHECK）
                  </p>
                </div>
                {editable && (
                  <button
                    type="button"
                    onClick={() =>
                      update((current) => ({
                        ...current,
                        output: {
                          ...current.output,
                          entries: [
                            ...(current.output?.entries || []),
                            createEmptyOutputEntry(),
                          ],
                        },
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10px] font-bold print:hidden"
                    style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                  >
                    <Plus className="h-3.5 w-3.5" /> 新增輸出條目
                  </button>
                )}
              </div>

              {(inquiry.output?.entries || []).length === 0 ? (
                <p
                  className="rounded border border-dashed p-4 text-center text-xs italic"
                  style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}
                >
                  尚無輸出條目；新增後可依引用情境選擇收入 WHAT 或 APPLY。
                </p>
              ) : (
                <div className="space-y-3">
                  {(inquiry.output?.entries || []).map((entry, ei) => {
                    const routes = findOutputEntryRoutes(card, inquiry.id, entry.id);
                    const allowKp = canRouteEntryToKnowledgePoint(inquiry);
                    const allowReading = canRouteEntryToReading(inquiry);
                    const allowPersp = canRouteEntryToPerspective(inquiry);
                    const allowApply = canRouteEntryToApply(inquiry);
                    const allowCheck = canRouteEntryFailureModeToCheck(entry);
                    const incoming = getIncomingCrossSystemRefs(
                      card.id,
                      "output-entry",
                      entry.id,
                      allCards,
                    );
                    const isCustomTag = !(STATUS_TAG_OPTIONS as readonly string[]).includes(
                      entry.statusTag,
                    );

                    return (
                      <div
                        key={entry.id}
                        className="rounded-sm border p-3 space-y-2.5"
                        style={{ borderColor: theme.borderColor, backgroundColor: theme.paperBg }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                            <span
                              className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded border"
                              style={{ borderColor: theme.accentColor, color: theme.accentColor }}
                            >
                              條目 {ei + 1}
                            </span>
                            <EditableText
                              value={entry.title || ""}
                              onChange={(value) =>
                                updateOutputEntry(entry.id, (cur) => ({ ...cur, title: value }))
                              }
                              placeholder={`條目 ${ei + 1} 簡短標題（選填）`}
                              className="text-xs font-bold"
                              font={font}
                              style={{ color: theme.headingColor }}
                            />
                          </div>
                          {editable && (
                            <div className="flex items-center gap-1 print:hidden">
                              <button
                                type="button"
                                disabled={ei === 0}
                                onClick={() =>
                                  update((current) => ({
                                    ...current,
                                    output: {
                                      ...current.output,
                                      entries: moveItem(current.output.entries, ei, -1),
                                    },
                                  }))
                                }
                                className="p-0.5 disabled:opacity-25"
                                title="上移"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={ei === inquiry.output.entries.length - 1}
                                onClick={() =>
                                  update((current) => ({
                                    ...current,
                                    output: {
                                      ...current.output,
                                      entries: moveItem(current.output.entries, ei, 1),
                                    },
                                  }))
                                }
                                className="p-0.5 disabled:opacity-25"
                                title="下移"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  update((current) => ({
                                    ...current,
                                    output: {
                                      ...current.output,
                                      entries: current.output.entries.filter(
                                        (item) => item.id !== entry.id,
                                      ),
                                    },
                                  }))
                                }
                                className="p-0.5 text-slate-400 hover:text-rose-600"
                                title="刪除此輸出條目"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Entry content */}
                        <EditableText
                          multiline
                          rows={3}
                          value={entry.content}
                          onChange={(value) =>
                            updateOutputEntry(entry.id, (cur) => ({ ...cur, content: value }))
                          }
                          placeholder="輸出條目內容（支援 LaTeX）…"
                          className="block w-full rounded border px-2.5 py-1.5 text-xs leading-relaxed whitespace-pre-wrap"
                          font={font}
                          style={{
                            borderColor: theme.borderColor,
                            backgroundColor: theme.boxBg,
                            color: theme.textColor,
                          }}
                        />

                        {/* 地位標籤 + 失效模式 */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                          <div
                            className="rounded border p-2 space-y-1"
                            style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
                          >
                            <div
                              className="text-[9px] font-bold"
                              style={{ color: theme.mutedTextColor, fontFamily: UI_FONT }}
                            >
                              地位標籤
                            </div>
                            {editable ? (
                              <div className="flex flex-wrap gap-1">
                                <select
                                  value={isCustomTag ? "__custom__" : entry.statusTag}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === "__custom__") return;
                                    updateOutputEntry(entry.id, (cur) => ({
                                      ...cur,
                                      statusTag: val,
                                    }));
                                  }}
                                  className="rounded border px-1.5 py-0.5 text-[10px] font-mono font-bold"
                                  style={{
                                    borderColor: theme.borderColor,
                                    backgroundColor: theme.paperBg,
                                    color: theme.accentColor,
                                  }}
                                >
                                  {STATUS_TAG_OPTIONS.map((tag) => (
                                    <option key={tag} value={tag}>
                                      {tag}
                                    </option>
                                  ))}
                                  {isCustomTag && (
                                    <option value="__custom__">{entry.statusTag}</option>
                                  )}
                                </select>
                                <input
                                  value={entry.statusNote || ""}
                                  onChange={(e) =>
                                    updateOutputEntry(entry.id, (cur) => ({
                                      ...cur,
                                      statusNote: e.target.value || undefined,
                                    }))
                                  }
                                  placeholder="框架／條件補充（選填）"
                                  className="flex-1 min-w-[110px] rounded border px-1.5 py-0.5 text-[10px]"
                                  style={{
                                    borderColor: theme.borderColor,
                                    backgroundColor: theme.paperBg,
                                    color: theme.textColor,
                                  }}
                                />
                              </div>
                            ) : (
                              <span
                                className="inline-block font-mono text-[10px] font-bold"
                                style={{ color: theme.accentColor }}
                              >
                                {formatStatusTag(entry.statusTag, entry.statusNote)}
                              </span>
                            )}
                          </div>

                          <div
                            className="rounded border p-2 space-y-1"
                            style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
                          >
                            <div
                              className="text-[9px] font-bold"
                              style={{ color: theme.mutedTextColor, fontFamily: UI_FONT }}
                            >
                              失效模式（可收入 APPLY.CHECK）
                            </div>
                            <EditableText
                              multiline
                              rows={1}
                              value={entry.failureMode}
                              onChange={(value) =>
                                updateOutputEntry(entry.id, (cur) => ({
                                  ...cur,
                                  failureMode: value,
                                }))
                              }
                              placeholder="何種條件下此條目會失效？"
                              className="block w-full text-[11px] whitespace-pre-wrap"
                              font={font}
                              style={{ color: theme.textColor }}
                            />
                          </div>
                        </div>

                        {/* Output routing controls */}
                        <div
                          className="flex flex-wrap items-center gap-1.5 pt-2 border-t text-[9px]"
                          style={{ borderColor: theme.borderColor, fontFamily: UI_FONT }}
                        >
                          <span className="font-bold" style={{ color: theme.mutedTextColor }}>
                            輸出去向：
                          </span>

                          {/* WHAT.知識點 (system-situation inquiries only) */}
                          <button
                            type="button"
                            disabled={!editable || (!allowKp && routes.knowledgePointIds.length === 0)}
                            onClick={() =>
                              toggleRoute(
                                routes.knowledgePointIds.length > 0,
                                () => routeOutputEntryToKnowledgePoint(card, inquiry.id, entry.id),
                                () => unrouteOutputEntryFromKnowledgePoint(card, inquiry.id, entry.id),
                              )
                            }
                            title={
                              allowKp
                                ? "作者選擇是否收入 WHAT.知識點"
                                : "僅「引用系統情境」的探究可收入 WHAT.知識點"
                            }
                            className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-semibold disabled:opacity-35"
                            style={{
                              borderColor:
                                routes.knowledgePointIds.length > 0
                                  ? "#059669"
                                  : theme.borderColor,
                              backgroundColor:
                                routes.knowledgePointIds.length > 0 ? "#05966920" : "transparent",
                              color:
                                routes.knowledgePointIds.length > 0
                                  ? "#059669"
                                  : theme.textColor,
                            }}
                          >
                            {routes.knowledgePointIds.length > 0 && <Check className="h-2.5 w-2.5" />}
                            WHAT.知識點
                          </button>

                          {/* WHAT.讀法 (knowledge-point inquiries only) */}
                          <button
                            type="button"
                            disabled={!editable || (!allowReading && routes.readingIds.length === 0)}
                            onClick={() =>
                              toggleRoute(
                                routes.readingIds.length > 0,
                                () => routeOutputEntryToReading(card, inquiry.id, entry.id),
                                () => unrouteOutputEntryFromReading(card, inquiry.id, entry.id),
                              )
                            }
                            title={
                              allowReading
                                ? "收入 WHAT.讀法"
                                : "僅「引用某個知識點」的探究可收入 WHAT.讀法"
                            }
                            className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-semibold disabled:opacity-35"
                            style={{
                              borderColor:
                                routes.readingIds.length > 0 ? "#059669" : theme.borderColor,
                              backgroundColor:
                                routes.readingIds.length > 0 ? "#05966920" : "transparent",
                              color:
                                routes.readingIds.length > 0 ? "#059669" : theme.textColor,
                            }}
                          >
                            {routes.readingIds.length > 0 && <Check className="h-2.5 w-2.5" />}
                            WHAT.讀法
                          </button>

                          {/* WHAT.視角 (knowledge-point inquiries only) */}
                          <button
                            type="button"
                            disabled={!editable || (!allowPersp && routes.perspectiveIds.length === 0)}
                            onClick={() =>
                              toggleRoute(
                                routes.perspectiveIds.length > 0,
                                () => routeOutputEntryToPerspective(card, inquiry.id, entry.id),
                                () => unrouteOutputEntryFromPerspective(card, inquiry.id, entry.id),
                              )
                            }
                            title={
                              allowPersp
                                ? "收入 WHAT.視角"
                                : "僅「引用某個知識點」的探究可收入 WHAT.視角"
                            }
                            className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-semibold disabled:opacity-35"
                            style={{
                              borderColor:
                                routes.perspectiveIds.length > 0 ? "#059669" : theme.borderColor,
                              backgroundColor:
                                routes.perspectiveIds.length > 0 ? "#05966920" : "transparent",
                              color:
                                routes.perspectiveIds.length > 0 ? "#059669" : theme.textColor,
                            }}
                          >
                            {routes.perspectiveIds.length > 0 && <Check className="h-2.5 w-2.5" />}
                            WHAT.視角
                          </button>

                          {/* APPLY.分支 & APPLY.CAN (method inquiry only) */}
                          <button
                            type="button"
                            disabled={!editable || (!allowApply && routes.branchIds.length === 0)}
                            onClick={() =>
                              toggleRoute(
                                routes.branchIds.length > 0,
                                () => routeOutputEntryToApplyBranch(card, inquiry.id, entry.id),
                                () => unrouteOutputEntryFromApplyBranch(card, inquiry.id, entry.id),
                              )
                            }
                            title={
                              allowApply
                                ? "收入 APPLY.分支"
                                : "請先勾選「方法型探究」再收入 APPLY"
                            }
                            className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-semibold disabled:opacity-35"
                            style={{
                              borderColor:
                                routes.branchIds.length > 0 ? "#059669" : theme.borderColor,
                              backgroundColor:
                                routes.branchIds.length > 0 ? "#05966920" : "transparent",
                              color:
                                routes.branchIds.length > 0 ? "#059669" : theme.textColor,
                            }}
                          >
                            {routes.branchIds.length > 0 && <Check className="h-2.5 w-2.5" />}
                            APPLY.分支
                          </button>

                          <button
                            type="button"
                            disabled={!editable || (!allowApply && routes.canIds.length === 0)}
                            onClick={() =>
                              toggleRoute(
                                routes.canIds.length > 0,
                                () => routeOutputEntryToApplyCan(card, inquiry.id, entry.id),
                                () => unrouteOutputEntryFromApplyCan(card, inquiry.id, entry.id),
                              )
                            }
                            title={
                              allowApply
                                ? "收入 APPLY.CAN"
                                : "請先勾選「方法型探究」再收入 APPLY"
                            }
                            className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-semibold disabled:opacity-35"
                            style={{
                              borderColor:
                                routes.canIds.length > 0 ? "#059669" : theme.borderColor,
                              backgroundColor:
                                routes.canIds.length > 0 ? "#05966920" : "transparent",
                              color: routes.canIds.length > 0 ? "#059669" : theme.textColor,
                            }}
                          >
                            {routes.canIds.length > 0 && <Check className="h-2.5 w-2.5" />}
                            APPLY.CAN
                          </button>

                          {/* CHECK ← 失效模式 */}
                          <button
                            type="button"
                            disabled={!editable || (!allowCheck && routes.checkIds.length === 0)}
                            onClick={() =>
                              toggleRoute(
                                routes.checkIds.length > 0,
                                () =>
                                  routeOutputEntryFailureModeToCheck(card, inquiry.id, entry.id),
                                () =>
                                  unrouteOutputEntryFailureModeFromCheck(card, inquiry.id, entry.id),
                              )
                            }
                            title={
                              allowCheck
                                ? "將此條目的失效模式收入 APPLY.CHECK"
                                : "請先填寫「失效模式」再收入 CHECK"
                            }
                            className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-semibold disabled:opacity-35"
                            style={{
                              borderColor:
                                routes.checkIds.length > 0 ? "#059669" : theme.borderColor,
                              backgroundColor:
                                routes.checkIds.length > 0 ? "#05966920" : "transparent",
                              color: routes.checkIds.length > 0 ? "#059669" : theme.textColor,
                            }}
                          >
                            {routes.checkIds.length > 0 && <Check className="h-2.5 w-2.5" />}
                            失效模式 → CHECK
                          </button>

                          {/* Quick jump links */}
                          {(routes.knowledgePointIds.length > 0 ||
                            routes.readingIds.length > 0 ||
                            routes.perspectiveIds.length > 0) &&
                            whatPaperId && (
                              <button
                                type="button"
                                onClick={() => onNavigatePaper(whatPaperId)}
                                className="ml-auto underline print:hidden"
                                style={{ color: theme.accentColor }}
                              >
                                查看 WHAT →
                              </button>
                            )}
                          {(routes.branchIds.length > 0 ||
                            routes.canIds.length > 0 ||
                            routes.checkIds.length > 0) &&
                            applyPaperId && (
                              <button
                                type="button"
                                onClick={() => onNavigatePaper(applyPaperId)}
                                className="underline print:hidden"
                                style={{ color: theme.accentColor }}
                              >
                                查看 APPLY →
                              </button>
                            )}
                        </div>

                        {incoming.length > 0 && (
                          <div
                            className="text-[9px] flex flex-wrap items-center gap-1"
                            style={{ color: theme.mutedTextColor }}
                          >
                            <span>被別的系統引用：</span>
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
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ---- 過程日誌（屬於本探究） ---- */}
        {field === "inquiry-process-log" && (
          <InquiryProcessLogSection
            inquiry={inquiry}
            editable={editable}
            theme={theme}
            font={font}
            onAppendLog={(entry) =>
              update((current) => ({
                ...current,
                processLogs: [entry, ...(current.processLogs || [])],
              }))
            }
            onDeleteLog={(logId) =>
              update((current) => ({
                ...current,
                processLogs: (current.processLogs || []).filter((l) => l.id !== logId),
              }))
            }
          />
        )}
      </div>

      <CrossSystemRefsPanel
        card={card}
        sourceField={field}
        sourceInquiryId={inquiry.id}
        subSlotSuggestions={subSlotSuggestions}
        allCards={allCards}
        theme={theme}
        onOpenSystem={onOpenSystem}
      />

      <V6PageFooter note={`${groupTitle} · ${CARD_PAPER_FIELD_LABELS[field]}`} theme={theme} />
    </div>
  );
}

// =========================================================================
//  6. 診斷標籤（Bloom、SOLO）
// =========================================================================

function DiagnosticPaper({
  card,
  pageNumber,
  allCards,
  theme,
  onOpenSystem,
}: {
  card: CardData;
  pageNumber: string;
  allCards: Array<Record<string, any>>;
  theme: CardPaperTheme;
  onOpenSystem?: (cardId: string) => void;
}) {
  const ed = useCardEdit();
  const activeBloom = card.bloomLevel || "理解";
  return (
    <div className="flex flex-col h-full space-y-4">
      <V6PageHeaderBox
        title="診斷標籤"
        subtitle="Bloom（單點認知深度）與 SOLO（知識網整合度）維持為兩條獨立維度"
        pageNumber={pageNumber}
        theme={theme}
      />
      <div
        className="rounded-sm border p-3 sm:p-4 space-y-3"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div
          className="text-xs font-bold"
          style={{ color: theme.headingColor, fontFamily: UI_FONT }}
        >
          Bloom · 認知深度
        </div>
        <div className="flex flex-wrap gap-1.5">
          {BLOOM_LEVELS.map((level) => {
            const selected = activeBloom === level;
            return (
              <button
                key={level}
                type="button"
                disabled={!ed?.editable}
                onClick={() => ed?.patch({ bloomLevel: level })}
                className="rounded border px-2 py-1 text-[11px] font-semibold disabled:cursor-default"
                style={{
                  borderColor: selected ? theme.accentColor : theme.borderColor,
                  color: selected ? theme.accentColor : theme.mutedTextColor,
                  backgroundColor: selected ? `${theme.accentColor}22` : "transparent",
                }}
              >
                {level}
              </button>
            );
          })}
        </div>
        <p className="text-[10px]" style={{ color: theme.mutedTextColor }}>
          目前 Bloom：<b style={{ color: theme.headingColor }}>{activeBloom}</b>
        </p>
      </div>
      <div
        className="rounded-sm border p-3 sm:p-4 space-y-2"
        style={{ borderColor: theme.borderColor, backgroundColor: theme.boxBg }}
      >
        <div className="flex items-center gap-2 text-xs" style={{ color: theme.textColor }}>
          <span className="font-bold" style={{ color: theme.headingColor }}>
            SOLO 整合度
          </span>
          <span
            className="rounded border px-2 py-0.5 text-[10px] font-bold"
            style={{ borderColor: theme.borderColor, color: theme.accentColor }}
          >
            {card.soloData?.declaredLevel || card.soloLevel || "未設定"}
          </span>
        </div>
        <p className="text-[10px] leading-relaxed" style={{ color: theme.mutedTextColor }}>
          Bloom 觀察單一主題的認知深度；SOLO 觀察跨知識系統的整合度，兩者不可合併。
        </p>
        {ed?.editable && (
          <div className="border-t pt-3" style={{ borderColor: theme.borderColor }}>
            <SoloAssessmentPanel
              cardId={card.id}
              soloData={card.soloData}
              soloLevel={card.soloLevel || "多點結構"}
              bloomLevel={activeBloom}
              editable
              onChange={(nextLevel, nextData) =>
                ed.patch({
                  soloData: nextData,
                  soloLevel: nextLevel || nextData.declaredLevel,
                })
              }
            />
          </div>
        )}
      </div>

      <CrossSystemRefsPanel
        card={card}
        sourceField="diagnostic"
        subSlotSuggestions={["Bloom", "SOLO"]}
        allCards={allCards}
        theme={theme}
        onOpenSystem={onOpenSystem}
      />

      <V6PageFooter note="診斷標籤 · Bloom × SOLO" theme={theme} />
    </div>
  );
}

// =========================================================================
//  Dispatcher
// =========================================================================

export interface CardPaperV9PageProps {
  card: CardData;
  paper: CardPaperRecord;
  pageNumber: string;
  papers: CardPaperRecord[];
  allCards: Array<Record<string, any>>;
  theme: CardPaperTheme;
  font: string;
  onNavigatePaper: (paperId: string, sectionId?: string) => void;
  onAddInquiry: (options?: {
    contextRef?: Partial<InquiryContextRef>;
    isMethodInquiry?: boolean;
  }) => void;
  onRemoveInquiry: (inquiryId: string) => void;
  onOpenSystem?: (cardId: string) => void;
}

export function CardPaperV9Page({
  card,
  paper,
  pageNumber,
  papers,
  allCards,
  theme,
  font,
  onNavigatePaper,
  onAddInquiry,
  onRemoveInquiry,
  onOpenSystem,
}: CardPaperV9PageProps) {
  let content: React.ReactNode;
  const inquiries = card.inquiries || [];

  if (paper.field === "card-head") {
    content = (
      <CardHeadPaper
        card={card}
        paper={paper}
        pageNumber={pageNumber}
        theme={theme}
        font={font}
        papers={papers}
        allCards={allCards}
        onNavigatePaper={onNavigatePaper}
        onAddInquiry={onAddInquiry}
        onOpenSystem={onOpenSystem}
      />
    );
  } else if (paper.field === "system-situation") {
    content = (
      <SystemSituationPaper
        card={card}
        pageNumber={pageNumber}
        papers={papers}
        allCards={allCards}
        theme={theme}
        font={font}
        onNavigatePaper={onNavigatePaper}
        onAddInquiry={onAddInquiry}
        onOpenSystem={onOpenSystem}
      />
    );
  } else if (paper.field.startsWith("inquiry-")) {
    const inquiryIndex = inquiries.findIndex((inquiry) => inquiry.id === paper.inquiryId);
    const inquiry = inquiryIndex >= 0 ? inquiries[inquiryIndex] : undefined;
    content = inquiry ? (
      <InquiryFieldPaper
        card={card}
        paper={paper}
        pageNumber={pageNumber}
        papers={papers}
        allCards={allCards}
        theme={theme}
        font={font}
        inquiry={inquiry}
        inquiryIndex={inquiryIndex}
        onNavigatePaper={onNavigatePaper}
        onRemoveInquiry={onRemoveInquiry}
        onOpenSystem={onOpenSystem}
      />
    ) : (
      <V6PageHeaderBox title="探究紙不存在" pageNumber={pageNumber} theme={theme} />
    );
  } else if (paper.field === "what") {
    content = (
      <WhatPaper
        card={card}
        pageNumber={pageNumber}
        papers={papers}
        allCards={allCards}
        theme={theme}
        font={font}
        onNavigatePaper={onNavigatePaper}
        onAddInquiry={onAddInquiry}
        onOpenSystem={onOpenSystem}
      />
    );
  } else if (paper.field === "apply") {
    content = (
      <ApplyPaper
        card={card}
        pageNumber={pageNumber}
        papers={papers}
        allCards={allCards}
        theme={theme}
        font={font}
        onNavigatePaper={onNavigatePaper}
        onOpenSystem={onOpenSystem}
      />
    );
  } else {
    content = (
      <DiagnosticPaper
        card={card}
        pageNumber={pageNumber}
        allCards={allCards}
        theme={theme}
        onOpenSystem={onOpenSystem}
      />
    );
  }

  return (
    <div className="space-y-3">
      {paper.field !== "card-head" && <PaperNoteField paper={paper} card={card} theme={theme} />}
      {content}
    </div>
  );
}
