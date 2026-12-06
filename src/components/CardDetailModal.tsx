"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { CardData } from "./KnowledgeCardNode";
import { MathText } from "./MathText";
import { FONT_OPTIONS, resolveFont } from "@/lib/fonts";
import { SoloAssessmentPanel } from "./SoloAssessmentPanel";
import { ShapeClassifier } from "./ShapeClassifier";
import { runFourPointCheck, collectHowChecks } from "@/lib/inspect";
import { useWorkspaceState } from "@/lib/store";
import {
  CardThemeCustomizer,
  CardPaperTheme,
  DEFAULT_PAPER_THEME,
  THEME_PRESETS,
  getGridPaperStyle,
  FourPointCheckPanel,
} from "./CardPaperSections";
import { CardPaperV9Page, cardPaperTitle } from "./CardPaperV9";
import { createEmptyInquiry, ensureCardPaperModel, formatPaperNumber } from "@/lib/cardPapers";
import type { CardPaperRecord, InquiryContextRef } from "@/lib/cardPapers";
import { UnbuiltRefsManager } from "./CrossSystemRefsPanel";
import { CardEditContext } from "./CardPaperEditor";
import { useCollaboration } from "@/components/CollaborationProvider";
import {
  collectCollaborativeTextChanges,
  findCollaborativeTextPathByValue,
  hasCollaborativeTextPathStructure,
  humanizeCollaborativeTextPath,
  setCollaborativeTextAtPath,
  stripCollaborativeTextFields,
  toCodePointOffset,
  type RemoteEditingPresence,
} from "@/lib/collaborationEditing";
import {
  X, Sparkles, Save, Trash2, Lock, Eye, Edit3, FileText, Files, Type, Plus,
  ChevronLeft, ChevronRight, Sigma, AlertCircle, CheckCircle, AlertTriangle, ShieldCheck, KeyRound,
  Palette, Printer, Sliders, RotateCcw,
} from "lucide-react";

interface CardDetailModalProps {
  card: CardData;
  onClose: () => void;
  onSave: (updatedCard: CardData) => void;
  onRunAudit: (card: CardData) => void;
  onExpansionTest: (card: CardData) => void;
  onOpenSystem?: (cardId: string) => void;
  fontFamily?: string;
  initialMode?: "preview" | "edit" | "paper-edit" | "paper-preview" | "form";
}

const UI = "'Varela Round', sans-serif";

function applyCollaborativeTextSnapshot(card: CardData, snapshot: Array<{ path: string; value: string }>): CardData {
  return snapshot.reduce((current, entry) => setCollaborativeTextAtPath(current, entry.path, entry.value), card);
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

function mergeCardDraftValue(base: unknown, local: unknown, remote: unknown): unknown {
  if (sameJsonValue(local, remote)) return local;
  if (sameJsonValue(local, base)) return remote;
  if (sameJsonValue(remote, base)) return local;

  if (Array.isArray(local) && Array.isArray(remote)) {
    const stableIds = local.every((item) => item && typeof item === "object" && !Array.isArray(item) && typeof item.id === "string")
      && remote.every((item) => item && typeof item === "object" && !Array.isArray(item) && typeof item.id === "string");
    if (stableIds) {
      const baseItems = new Map<string, unknown>();
      const localItems = new Map<string, unknown>();
      const remoteItems = new Map<string, unknown>();
      if (Array.isArray(base)) {
        for (const item of base) if (item && typeof item === "object" && typeof item.id === "string") baseItems.set(item.id, item);
      }
      for (const item of local as Array<Record<string, unknown>>) localItems.set(item.id as string, item);
      for (const item of remote as Array<Record<string, unknown>>) remoteItems.set(item.id as string, item);
      const order = [...remoteItems.keys(), ...[...localItems.keys()].filter((id) => !remoteItems.has(id))];
      const merged: unknown[] = [];
      for (const id of order) {
        const value = mergeCardDraftValue(baseItems.get(id), localItems.get(id), remoteItems.get(id));
        if (value !== undefined) merged.push(value);
      }
      return merged;
    }
    return local;
  }

  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  if (isRecord(local) && isRecord(remote)) {
    const baseRecord = isRecord(base) ? base : {};
    const result: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(baseRecord), ...Object.keys(local), ...Object.keys(remote)])) {
      const merged = mergeCardDraftValue(baseRecord[key], local[key], remote[key]);
      if (merged !== undefined) result[key] = merged;
    }
    return result;
  }
  return local;
}

export const CardDetailModal: React.FC<CardDetailModalProps> = ({
  card,
  onClose,
  onSave,
  onRunAudit,
  onExpansionTest,
  onOpenSystem,
  fontFamily = "quicksand",
  initialMode = "paper-edit",
}) => {
  const collaboration = useCollaboration();
  const cardRef = useRef(card);
  const previousCardPropRef = useRef(card);
  const {
    getCollaborativeTextSnapshot,
    getRemoteEditingPresence,
    subscribeCollaborativeText,
    subscribeRemoteEditing,
    publishEditingPresence,
  } = collaboration;
  const [formData, setFormData] = useState<CardData>(() => ensureCardPaperModel(applyCollaborativeTextSnapshot(
    JSON.parse(JSON.stringify(card)) as CardData,
    getCollaborativeTextSnapshot(card.id)
  ) as any) as CardData);
  const formDataRef = useRef(formData);
  const activeTextTargetRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const activeTextPathRef = useRef<string | null>(null);
  const presenceIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [remoteEditingPresence, setRemoteEditingPresence] = useState<RemoteEditingPresence[]>(() =>
    getRemoteEditingPresence().filter((presence) => presence.cardId === card.id && presence.active)
  );
  const [mode, setMode] = useState<"paper-edit" | "paper-preview" | "form">(() => {
    if (initialMode === "form") return "form";
    if (initialMode === "preview" || initialMode === "paper-preview") return "paper-preview";
    return "paper-edit";
  });
  const [pageMode, setPageMode] = useState<"single" | "paged">(card.pageMode || "single");
  const [activePage, setActivePage] = useState(0);
  const [showFontMenu, setShowFontMenu] = useState(false);
  const [activeTab, setActiveTab] = useState<
    "situation" | "inquiries" | "what" | "how" | "xrefs" | "diagnostics" | "basic" | "why" | "origin" | "epistemology"
  >("inquiries");

  const isDirty = JSON.stringify(formData) !== JSON.stringify(card);

  // v6 主題配色與自由自訂（紙張背景色、字體顏色、格線樣式等）
  const [cardTheme, setCardTheme] = useState<CardPaperTheme>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = window.localStorage.getItem("scinotes-card-preview-theme");
        if (saved) return JSON.parse(saved);
      } catch (e) {}
    }
    return DEFAULT_PAPER_THEME;
  });
  const [showThemeMenu, setShowThemeMenu] = useState(false);

  const handleUpdateTheme = (nextTheme: CardPaperTheme) => {
    setCardTheme(nextTheme);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem("scinotes-card-preview-theme", JSON.stringify(nextTheme));
      } catch (e) {}
    }
  };

  const cardFont = formData.cardFont || fontFamily;
  const ff = resolveFont(cardFont);

  // v4 思維動作庫：同一標籤在「不同知識點」出現 ≥3 次才够格（同卡多處只算 1 次）
  const wsState = useWorkspaceState();
  const allCards = wsState.cards as any[];
  const patternLib = (() => {
    const map = new Map<string, { count: number; cards: string[]; questions: string[] }>();
    const bump = (key: string, title: string, question?: string) => {
      const k = (key || "").trim();
      if (!k) return;
      const cur = map.get(k) || { count: 0, cards: [], questions: [] };
      cur.count += 1;
      if (!cur.cards.includes(title)) cur.cards.push(title);
      if (question) cur.questions.push(question);
      map.set(k, cur);
    };
    for (const c of allCards) {
      // 構造思路路徑與 WHY 正文的追問點：同一套標籤庫，累積次數一起算
      for (const tp of c.thoughtPoints || []) bump(tp.modeName, c.title, tp.question);
      // 直覺陷阱：標籤統一為「直覺陷阱」，不另開計數
      for (const it of c.intuitionTraps || []) bump("直覺陷阱", c.title, it.description);
    }
    return Array.from(map.entries()).map(([modeName, v]) => ({ modeName, ...v, cardCount: v.cards.length, eligible: v.cards.length >= 3 }));
  })();

  const setCurrentFormData = useCallback((next: CardData) => {
    const normalized = ensureCardPaperModel(next as any) as CardData;
    formDataRef.current = normalized;
    setFormData(normalized);
  }, []);

  const publishTargetPresence = useCallback((target: HTMLInputElement | HTMLTextAreaElement, typing: boolean, active = true) => {
    const currentCard = cardRef.current;
    if (currentCard.id.startsWith("blank-draft:")) return;
    const path = target.dataset.collaborativeTextPath
      || (activeTextTargetRef.current === target ? activeTextPathRef.current : null);
    if (!path || !hasCollaborativeTextPathStructure(currentCard, path)) return;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? start;
    publishEditingPresence({
      cardId: currentCard.id,
      path,
      position: toCodePointOffset(target.value, start),
      selectionEnd: toCodePointOffset(target.value, end),
      typing,
      active,
    });
  }, [publishEditingPresence]);

  const scheduleTargetPresence = (target: HTMLInputElement | HTMLTextAreaElement, typing: boolean) => {
    window.setTimeout(() => {
      if (target.isConnected) publishTargetPresence(target, typing);
    }, 0);
  };

  const handleModalFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    if (target instanceof HTMLInputElement && !["text", "search", "url", "tel", "email", "number"].includes(target.type)) return;
    const previousTarget = activeTextTargetRef.current;
    if (previousTarget && previousTarget !== target) publishTargetPresence(previousTarget, false, false);
    activeTextTargetRef.current = target;
    activeTextPathRef.current = target.dataset.collaborativeTextPath || null;
    if (activeTextPathRef.current) scheduleTargetPresence(target, false);
  };

  const handleModalInput = (event: React.FormEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    if (target instanceof HTMLInputElement && !["text", "search", "url", "tel", "email", "number"].includes(target.type)) return;
    activeTextTargetRef.current = target;
    scheduleTargetPresence(target, true);
    if (presenceIdleTimerRef.current) clearTimeout(presenceIdleTimerRef.current);
    presenceIdleTimerRef.current = setTimeout(() => {
      presenceIdleTimerRef.current = null;
      if (activeTextTargetRef.current === target && target.isConnected) publishTargetPresence(target, false);
    }, 1_400);
  };

  const handleModalSelection = (event: React.SyntheticEvent<HTMLDivElement>) => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) scheduleTargetPresence(target, false);
  };

  const handleModalBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    const target = event.target;
    if (target !== activeTextTargetRef.current) return;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) publishTargetPresence(target, false, false);
    activeTextTargetRef.current = null;
    activeTextPathRef.current = null;
    if (presenceIdleTimerRef.current) clearTimeout(presenceIdleTimerRef.current);
    presenceIdleTimerRef.current = null;
  };

  const patch = (p: Partial<CardData>) => {
    const previous = formDataRef.current;
    let next = { ...previous, ...p } as CardData;
    const changes = collectCollaborativeTextChanges(previous, next);
    const activeTarget = activeTextTargetRef.current;
    if (activeTarget?.isConnected && document.activeElement === activeTarget && changes.length) {
      const matching = changes.filter((change) => change.value === activeTarget.value);
      const resolved = matching.length === 1 ? matching[0] : changes.length === 1 ? changes[0] : null;
      if (resolved && hasCollaborativeTextPathStructure(card, resolved.path)) {
        activeTarget.dataset.collaborativeTextPath = resolved.path;
        activeTextPathRef.current = resolved.path;
      }
    }
    if (collaboration.canCollaborateOnText && !card.id.startsWith("blank-draft:")) {
      for (const change of changes) {
        if (!hasCollaborativeTextPathStructure(card, change.path)) continue;
        const merged = collaboration.applyCollaborativeTextChange(card.id, change.path, change.previousValue, change.value);
        if (merged !== change.value) next = setCollaborativeTextAtPath(next, change.path, merged);
      }
    }
    setCurrentFormData(next);
  };

  const resolveTextFieldPath = (value: string) => findCollaborativeTextPathByValue(formData, value);
  const handleSave = () => { onSave(ensureCardPaperModel(formDataRef.current as any) as CardData); onClose(); };
  const handleSaveAndClose = () => {
    const saved = ensureCardPaperModel(formDataRef.current as any) as CardData;
    onSave(saved);
    onClose();
    onExpansionTest(saved);
  };

  useEffect(() => {
    const previous = previousCardPropRef.current;
    previousCardPropRef.current = card;
    cardRef.current = card;
    if (previous.id !== card.id || previous === card) return;
    if (JSON.stringify(stripCollaborativeTextFields(previous)) === JSON.stringify(stripCollaborativeTextFields(card))) return;
    queueMicrotask(() => {
      if (cardRef.current !== card) return;
      const latestDraft = formDataRef.current;
      const merged = mergeCardDraftValue(previous, latestDraft, card) as CardData;
      if (!sameJsonValue(latestDraft, merged)) setCurrentFormData(merged);
    });
  }, [card, setCurrentFormData]);

  useEffect(() => {
    if (card.id.startsWith("blank-draft:")) return;
    return subscribeCollaborativeText((update) => {
      if (update.cardId !== card.id) return;
      const next = setCollaborativeTextAtPath(formDataRef.current, update.path, update.value);
      setCurrentFormData(next);
    });
  }, [card.id, setCurrentFormData, subscribeCollaborativeText]);

  useEffect(() => {
    const unsubscribe = subscribeRemoteEditing(() => {
      setRemoteEditingPresence(getRemoteEditingPresence()
        .filter((presence) => presence.cardId === card.id && presence.active));
    });
    return unsubscribe;
  }, [card.id, getRemoteEditingPresence, subscribeRemoteEditing]);

  useEffect(() => () => {
    if (presenceIdleTimerRef.current) clearTimeout(presenceIdleTimerRef.current);
    const target = activeTextTargetRef.current;
    if (target && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
      publishTargetPresence(target, false, false);
    }
  }, [publishTargetPresence]);

  // ============ v5：HOW 分支樹編輯輔助（不可變更新，支援巢狀） ============
  type HowBranchForm = NonNullable<NonNullable<CardData["howData"]>["branches"]>[number];
  const patchHow = (howPatch: Partial<NonNullable<CardData["howData"]>>) =>
    patch({ howData: { status: "uncompiled", ...formData.howData, ...howPatch } as CardData["howData"] });

  const updateBranchDeep = (
    list: HowBranchForm[] | undefined,
    id: string,
    fn: (b: HowBranchForm) => HowBranchForm
  ): HowBranchForm[] =>
    (list || []).map((b) =>
      b.id === id ? fn(b) : { ...b, ...(b.branches ? { branches: updateBranchDeep(b.branches, id, fn) } : {}) }
    );

  const removeBranchDeep = (list: HowBranchForm[] | undefined, id: string): HowBranchForm[] =>
    (list || []).filter((b) => b.id !== id).map((b) => (b.branches ? { ...b, branches: removeBranchDeep(b.branches, id) } : b));

  const addBranchDeep = (list: HowBranchForm[] | undefined, node: HowBranchForm, parentId?: string): HowBranchForm[] => {
    if (!parentId) return [...(list || []), node];
    return (list || []).map((b) =>
      b.id === parentId
        ? { ...b, branches: [...(b.branches || []), node] }
        : { ...b, ...(b.branches ? { branches: addBranchDeep(b.branches, node, parentId) } : {}) }
    );
  };

  /**
   * 分支編輯器（遞迴渲染）。刻意用「函式呼叫」而非子元件：每次輸入都會重建 formData，
   * 若做成子元件會因型別識別變動而卸載重掛、失去輸入焦點。
   */
  const renderBranchEditor = (b: HowBranchForm, path: string, depth: number): React.ReactNode => (
    <div
      key={b.id}
      className={
        depth === 0
          ? "p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5"
          : "p-2.5 bg-white rounded-lg border border-amber-200 space-y-1.5"
      }
    >
      <div className="flex gap-2 items-center">
        <span className="font-bold text-amber-700 text-[10px] w-10 flex-shrink-0" style={{ fontFamily: UI }}>分支 {path}</span>
        <input
          value={b.title}
          placeholder={`分支 ${path} 標題（例：加壓至 $f$ 倍）`}
          onChange={(e) => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, title: e.target.value })) })}
          className="flex-1 p-1.5 rounded border border-slate-300 text-xs font-semibold bg-white"
        />
        <label className="flex items-center gap-1 text-xs cursor-pointer" title="能否不經重新推導直接執行">
          <input
            type="checkbox"
            checked={b.isCompiled}
            onChange={(e) => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, isCompiled: e.target.checked })) })}
          />
          <span className={b.isCompiled ? "text-emerald-700 font-bold" : "text-amber-700"}>{b.isCompiled ? "✓展" : "⋯"}</span>
        </label>
        <button
          onClick={() => patchHow({ branches: removeBranchDeep(formData.howData?.branches, b.id) })}
          className="text-slate-400 hover:text-rose-600"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
      <textarea
        rows={2}
        value={b.action}
        placeholder="可執行動作（支援 LaTeX）"
        onChange={(e) => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, action: e.target.value })) })}
        className="w-full p-2 rounded border border-slate-300 text-xs bg-white"
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        <input
          value={b.constructionAction || ""}
          placeholder="兩段式構造／識別動作（選填：遇到看似不相關題 → 想到把___設成___）"
          onChange={(e) => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, constructionAction: e.target.value })) })}
          className="p-1.5 rounded border border-amber-300 text-[11px] bg-amber-50/40"
        />
        <input
          value={b.source || ""}
          placeholder="來源標籤（必填，例：[源:WHAT-讀法2] 或 [源:WHY-推導①]）"
          onChange={(e) => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, source: e.target.value })) })}
          className="p-1.5 rounded border border-indigo-300 text-[11px] font-mono bg-indigo-50/30"
        />
      </div>
      {/* 區域性 CHECK：只在這個分支內要過的「看到___→檢查___」 */}
      {(b.checks || []).length > 0 && (
        <div className="pl-2 border-l-2 border-indigo-300 space-y-1.5">
          <p className="text-[9px] font-bold text-indigo-700" style={{ fontFamily: UI }}>
            區域性 CHECK（只在分支 {path} 內要過的「看到___→檢查___」）
          </p>
          {(b.checks || []).map((c, ci) => (
            <div key={c.id || ci} className="p-2 bg-indigo-50/50 rounded border border-indigo-200 space-y-1">
              <div className="flex gap-2 items-center">
                <span className="font-bold text-blue-700 w-10 text-[10px] flex-shrink-0" style={{ fontFamily: UI }}>看到</span>
                <input
                  value={c.cue || ""}
                  onChange={(e) => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, checks: (x.checks || []).map((cc, j) => (j === ci ? { ...cc, cue: e.target.value } : cc)) })) })}
                  className="flex-1 p-1 rounded border border-slate-300 text-[11px] bg-white"
                  placeholder="例：加壓場合看到「充入惰性氣體」"
                />
                <button
                  onClick={() => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, checks: (x.checks || []).filter((_, j) => j !== ci) })) })}
                  className="text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex gap-2 items-center">
                <span className="font-bold text-amber-700 w-10 text-[10px] flex-shrink-0" style={{ fontFamily: UI }}>→變換</span>
                <input
                  value={c.twoStageTransform || ""}
                  onChange={(e) => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, checks: (x.checks || []).map((cc, j) => (j === ci ? { ...cc, twoStageTransform: e.target.value } : cc)) })) })}
                  className="flex-1 p-1 rounded border border-amber-300 text-[11px] bg-white"
                  placeholder="兩段式變換／識別動作（選填）"
                />
              </div>
              <div className="flex gap-2 items-center">
                <span className="font-bold text-emerald-700 w-10 text-[10px] flex-shrink-0" style={{ fontFamily: UI }}>→檢查</span>
                <input
                  value={c.check || ""}
                  onChange={(e) => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, checks: (x.checks || []).map((cc, j) => (j === ci ? { ...cc, check: e.target.value } : cc)) })) })}
                  className="flex-1 p-1 rounded border border-slate-300 text-[11px] bg-white"
                  placeholder="例：先分恆容還是恆壓"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <div className="flex gap-2 items-center">
                  <span className="font-bold text-slate-500 w-10 text-[10px] flex-shrink-0" style={{ fontFamily: UI }}>關鍵詞</span>
                  <input
                    value={(c.keywords || []).join(", ")}
                    onChange={(e) => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, checks: (x.checks || []).map((cc, j) => (j === ci ? { ...cc, keywords: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } : cc)) })) })}
                    className="flex-1 p-1 rounded border border-slate-300 text-[11px] bg-white"
                    placeholder="逗號分隔"
                  />
                </div>
                <div className="flex gap-2 items-center">
                  <span className="font-bold text-indigo-700 w-10 text-[10px] flex-shrink-0" style={{ fontFamily: UI }}>來源</span>
                  <input
                    value={c.source || ""}
                    onChange={(e) => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, checks: (x.checks || []).map((cc, j) => (j === ci ? { ...cc, source: e.target.value } : cc)) })) })}
                    className="flex-1 p-1 rounded border border-indigo-300 text-[11px] font-mono bg-white"
                    placeholder="[源:WHY-推導②]"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => patchHow({ branches: updateBranchDeep(formData.howData?.branches, b.id, (x) => ({ ...x, checks: [...(x.checks || []), { id: `bc-${Date.now()}`, cue: "", check: "", keywords: [] }] })) })}
          className="text-[10px] px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold"
        >
          + 區域性 CHECK
        </button>
        <button
          onClick={() => patchHow({ branches: addBranchDeep(formData.howData?.branches, { id: `b-${Date.now()}`, title: "", action: "", isCompiled: false }, b.id) })}
          className="text-[10px] px-2 py-0.5 rounded bg-amber-50 text-amber-700 hover:bg-amber-100 font-semibold"
        >
          + 子分支（可巢狀）
        </button>
      </div>
      {(b.branches || []).length > 0 && (
        <div className="space-y-1.5 border-l-2 border-amber-300 pl-2">
          {(b.branches || []).map((sb, si) => renderBranchEditor(sb, `${path}${String.fromCharCode(97 + si)}`, depth + 1))}
        </div>
      )}
    </div>
  );

  /** v10：知識系統欄位紙動態索引（卡頭＋系統情境＋N×探究5紙＋WHAT＋APPLY＋診斷標籤）。 */
  const paperRecords = formData.papers || [];
  const inquiries = formData.inquiries || [];

  const handleNavigatePaper = (paperId: string, sectionId?: string) => {
    const targetIndex = paperRecords.findIndex((paper) => paper.id === paperId);
    if (targetIndex < 0) return;
    if (mode === "form") {
      setMode("paper-edit");
    }
    const scrollToTarget = () => {
      if (sectionId) {
        const el = document.getElementById(sectionId);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
      }
      const paperEl = document.getElementById(`paper-${paperId}`);
      if (paperEl) {
        paperEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
    if (pageMode === "single" && mode !== "form") {
      scrollToTarget();
      return;
    }
    setPageMode("paged");
    setActivePage(targetIndex);
    if (sectionId) {
      window.setTimeout(scrollToTarget, 60);
    }
  };

  const handleAddInquiry = (options?: {
    contextRef?: Partial<InquiryContextRef>;
    isMethodInquiry?: boolean;
  }) => {
    const nextIndex = inquiries.length + 1;
    const nextInquiry = createEmptyInquiry(nextIndex, undefined, options);
    const nextCard = ensureCardPaperModel({
      ...formDataRef.current,
      inquiries: [...inquiries, nextInquiry],
    } as any) as CardData;
    patch({ inquiries: [...inquiries, nextInquiry] });
    const targetIdx = (nextCard.papers || []).findIndex(
      (p) => p.field === "inquiry-context-ref" && p.inquiryId === nextInquiry.id,
    );
    setActivePage(targetIdx >= 0 ? targetIdx : 2 + inquiries.length * 5);
    setPageMode("paged");
    if (mode === "form") setActiveTab("inquiries");
  };

  const handleRemoveInquiry = (inquiryId: string) => {
    if (
      inquiries.length <= 1 ||
      !window.confirm(
        "確定刪除此探究？其五張欄位紙（引用情境／推演與思路／整理／輸出／過程日誌）與發出的跨系統引用會一併移除。",
      )
    ) {
      return;
    }
    patch({
      inquiries: inquiries.filter((inquiry) => inquiry.id !== inquiryId),
      crossSystemRefs: (formData.crossSystemRefs || []).filter(
        (ref) => ref.sourceInquiryId !== inquiryId,
      ),
    });
    setActivePage(0);
  };

  const handleOpenOtherSystem = onOpenSystem
    ? (targetCardId: string) => {
        if (targetCardId === formData.id) return;
        if (isDirty) {
          if (window.confirm("目前知識系統有尚未儲存的變更；要先儲存再跳轉嗎？\n（按「取消」將直接跳轉並放棄未儲存變更）")) {
            onSave(formData);
          }
        }
        onOpenSystem(targetCardId);
      }
    : undefined;

  const PAGES: Array<{
    key: string;
    title: string;
    paper: CardPaperRecord;
    render: () => React.ReactNode;
  }> = paperRecords.map((paper, index) => ({
    key: paper.id,
    title: `${formatPaperNumber(paper.number)} · ${cardPaperTitle(paper, inquiries)}`,
    paper,
    render: () => (
      <CardPaperV9Page
        card={formData}
        paper={paper}
        pageNumber={`${index + 1}/${paperRecords.length}`}
        papers={paperRecords}
        allCards={allCards}
        theme={cardTheme}
        font={ff}
        onNavigatePaper={handleNavigatePaper}
        onAddInquiry={handleAddInquiry}
        onRemoveInquiry={handleRemoveInquiry}
        onOpenSystem={handleOpenOtherSystem}
      />
    ),
  }));

  // ============ 共用頂欄 ============
  const Toolbar = (
    <div className="px-3 sm:px-4 py-2 sm:py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 flex-shrink-0 flex-wrap">
      <div className="min-w-0 flex items-center gap-2 order-1">
        <span className="text-sm font-bold text-slate-900 truncate max-w-[45vw] sm:max-w-none" style={{ fontFamily: ff }}>
          {formData.title}
        </span>
        <span className="hidden sm:inline text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 flex-shrink-0" style={{ fontFamily: UI }}>
          {formData.granularity}
        </span>
        {isDirty && (
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300 font-bold" style={{ fontFamily: UI }}>
            已修改
          </span>
        )}
        {remoteEditingPresence.map((presence) => (
          <span
            key={presence.participantId}
            className="inline-flex max-w-[46vw] items-center gap-1 truncate rounded-full border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-800"
            title={`${presence.name}${presence.typing ? " 正在輸入" : " 正在編輯"}「${humanizeCollaborativeTextPath(presence.path)}」· 游標位置 ${presence.position + 1}`}
            aria-label={`${presence.name}${presence.typing ? "正在輸入" : "正在編輯"} ${humanizeCollaborativeTextPath(presence.path)}，游標位置 ${presence.position + 1}`}
          >
            <span className={`h-2 w-2 flex-shrink-0 rounded-full ${presence.typing ? "animate-pulse bg-indigo-600" : "bg-indigo-300"}`} />
            <span className="truncate">{presence.name} · {humanizeCollaborativeTextPath(presence.path)}</span>
            <span className="flex-shrink-0 border-l border-indigo-300 pl-1">游標 {presence.position + 1}</span>
          </span>
        ))}
      </div>

      <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0 order-2 flex-wrap justify-end">
        {/* 紙上編輯 / 紙上預覽 / 進階表單 三態切換 */}
        <div className="flex items-center bg-slate-100 rounded-lg p-0.5 border border-slate-200" style={{ fontFamily: UI }}>
          <button
            onClick={() => setMode("paper-edit")}
            className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded text-xs font-semibold transition-all ${
              mode === "paper-edit" ? "bg-white text-blue-700 shadow-xs ring-1 ring-blue-500/20" : "text-slate-600 hover:text-slate-900"
            }`}
            title="紙上編輯：點擊文字或公式直接在方格紙上修改 (WYSIWYG)"
          >
            <Edit3 className="w-3.5 h-3.5" /> <span className="hidden sm:inline">紙上編輯</span>
          </button>
          <button
            onClick={() => setMode("paper-preview")}
            className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded text-xs font-semibold transition-all ${
              mode === "paper-preview" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
            title="紙上預覽：純閱讀視圖"
          >
            <Eye className="w-3.5 h-3.5" /> <span className="hidden sm:inline">紙上預覽</span>
          </button>
          <button
            onClick={() => setMode("form")}
            className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded text-xs font-semibold transition-all ${
              mode === "form" ? "bg-white text-indigo-700 shadow-xs ring-1 ring-indigo-500/20" : "text-slate-600 hover:text-slate-900"
            }`}
            title="進階表單：分頁欄位工程表"
          >
            <Sliders className="w-3.5 h-3.5" /> <span className="hidden sm:inline">進階表單</span>
          </button>
        </div>

        {/* 一頁式 / 分頁 A4（紙上模式可用） */}
        {mode !== "form" && (
          <div className="flex items-center bg-slate-100 rounded-lg p-0.5" style={{ fontFamily: UI }}>
            <button
              onClick={() => setPageMode("single")}
              className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded text-xs font-medium transition-all ${pageMode === "single" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
              title="一頁式：全部內容連續一張長紙"
            >
              <FileText className="w-3.5 h-3.5" /> <span className="hidden sm:inline">一頁式</span>
            </button>
            <button
              onClick={() => { setPageMode("paged"); setActivePage(0); }}
              className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded text-xs font-medium transition-all ${pageMode === "paged" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
              title="分頁：依卡頭目錄逐張呈現欄位紙"
            >
              <Files className="w-3.5 h-3.5" /> <span className="hidden sm:inline">分頁 B5/A4</span>
            </button>
          </div>
        )}

        {/* 一鍵套用黑金紙面；旁邊仍保留完整主題選單 */}
        {mode !== "form" && (
          <>
            <button
              type="button"
              onClick={() => handleUpdateTheme(THEME_PRESETS.black_gold)}
              className="flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-bold transition-opacity hover:opacity-80"
              style={{ backgroundColor: "#080808", color: "#F2D98B", borderColor: "#8E722B", fontFamily: UI }}
              title="立即套用黑底金字欄位紙主題"
              aria-label="立即套用黑底金字欄位紙主題"
            >
              <span className="h-3 w-3 rounded-sm border" style={{ backgroundColor: "#080808", borderColor: "#8E722B" }} />
              <span>黑金紙面</span>
            </button>
            <div className="relative">
              <button
                onClick={() => setShowThemeMenu(!showThemeMenu)}
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-xs transition-colors"
                title="卡片預覽主題與配色自由自訂"
                style={{ fontFamily: UI }}
              >
                <Palette className="w-3.5 h-3.5 text-amber-600" />
                <span className="hidden sm:inline">其他配色</span>
              </button>
              {showThemeMenu && (
                <div className="absolute top-full right-0 mt-1 z-50">
                  <CardThemeCustomizer
                    currentTheme={cardTheme}
                    onUpdateTheme={handleUpdateTheme}
                    onClose={() => setShowThemeMenu(false)}
                  />
                </div>
              )}
            </div>
          </>
        )}

        {/* 復原初始按鈕 */}
        <button
          onClick={() => {
            if (window.confirm("確定要復原至本次開啟時的初始狀態嗎？未儲存的修改將會遺失。")) {
              setCurrentFormData(JSON.parse(JSON.stringify(card)) as CardData);
            }
          }}
          disabled={!isDirty}
          className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs transition-colors ${
            isDirty
              ? "text-amber-700 hover:text-amber-900 hover:bg-amber-50"
              : "text-slate-300 cursor-not-allowed"
          }`}
          title={isDirty ? "復原至初始狀態" : "尚未有未儲存的修改"}
          style={{ fontFamily: UI }}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">復原初始</span>
        </button>

        {/* 一鍵列印 / 匯出 PDF */}
        {mode !== "form" && (
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-xs transition-colors"
            title="列印或另存為 PDF"
            style={{ fontFamily: UI }}
          >
            <Printer className="w-3.5 h-3.5 text-blue-600" />
            <span className="hidden sm:inline">列印/PDF</span>
          </button>
        )}

        {/* 每張卡片獨立字體 */}
        <div className="relative">
          <button
            onClick={() => setShowFontMenu(!showFontMenu)}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 text-xs"
            title="此卡片字體"
          >
            <Type className="w-3.5 h-3.5" />
            <span style={{ fontFamily: ff }} className="hidden sm:inline max-w-[68px] truncate">
              {FONT_OPTIONS.find((f) => f.key === cardFont)?.label.split(" ")[0] || "字體"}
            </span>
          </button>
          {showFontMenu && (
            <div className="absolute top-full right-0 mt-1 z-50 bg-white rounded-lg shadow-xl border border-slate-200 w-60 max-h-80 overflow-y-auto">
              <div className="px-3 py-1.5 text-[10px] font-bold text-slate-500 bg-slate-50 border-b border-slate-200" style={{ fontFamily: UI }}>
                手寫體
              </div>
              {FONT_OPTIONS.filter((f) => f.handwriting).map((f) => (
                <button
                  key={f.key}
                  onClick={() => { patch({ cardFont: f.key }); setShowFontMenu(false); }}
                  className={`w-full text-left px-3 py-2 hover:bg-slate-50 text-base ${cardFont === f.key ? "bg-blue-50" : ""}`}
                  style={{ fontFamily: f.css }}
                >
                  {f.label}
                </button>
              ))}
              <div className="px-3 py-1.5 text-[10px] font-bold text-slate-500 bg-slate-50 border-y border-slate-200" style={{ fontFamily: UI }}>
                易讀體（長推導建議）
              </div>
              {FONT_OPTIONS.filter((f) => !f.handwriting).map((f) => (
                <button
                  key={f.key}
                  onClick={() => { patch({ cardFont: f.key }); setShowFontMenu(false); }}
                  className={`w-full text-left px-3 py-2 hover:bg-slate-50 text-base ${cardFont === f.key ? "bg-blue-50" : ""}`}
                  style={{ fontFamily: f.css }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={() => onRunAudit(formData)}
          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50"
          title="AI 假懂審查"
        >
          <Sparkles className="w-4 h-4" />
        </button>
        <button
          onClick={handleSave}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium"
          style={{ fontFamily: UI }}
        >
          <Save className="w-3.5 h-3.5" /> <span className="hidden sm:inline">儲存</span>
        </button>
        <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  // ============ 紙上模式（WYSIWYG 編輯或預覽，單一元件樹） ============
  if (mode === "paper-edit" || mode === "paper-preview") {
    const gridStyle = getGridPaperStyle(cardTheme);
    const activePageIndex = Math.min(Math.max(activePage, 0), Math.max(0, PAGES.length - 1));
    const activePaper = PAGES[activePageIndex];
    const isEditable = mode === "paper-edit";

    return (
      <CardEditContext.Provider value={{
        editable: isEditable,
        patch,
        card: formData,
        resolveTextFieldPath,
        remoteTextPresence: remoteEditingPresence,
      }}>
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-0 sm:p-4"
          onFocusCapture={handleModalFocus}
          onInputCapture={handleModalInput}
          onSelectCapture={handleModalSelection}
          onKeyUpCapture={handleModalSelection}
          onClickCapture={handleModalSelection}
          onBlurCapture={handleModalBlur}
        >
          <div className="modal-frame bg-slate-100 sm:rounded-xl shadow-2xl w-full h-full sm:h-auto sm:max-w-5xl sm:max-h-[96vh] flex flex-col overflow-hidden safe-top safe-bottom">
            {Toolbar}

            {/* 編輯態貼心提示小橫條 */}
            {isEditable && (
              <div className="px-3 py-1 bg-blue-50 border-b border-blue-200 text-blue-900 text-[11px] flex items-center justify-between font-medium" style={{ fontFamily: UI }}>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
                  <span>
                    <b>紙上 WYSIWYG 編輯模式：</b>直接在方格紙上點擊文字、公式、評分、清單以進行編輯／新增／排序／刪除。
                  </span>
                </div>
                <button
                  onClick={() => setMode("paper-preview")}
                  className="text-[10px] text-blue-700 hover:underline hover:text-blue-900"
                >
                  切換至純預覽 →
                </button>
              </div>
            )}

            {/* 分頁導覽列（手機可橫向捲動） */}
            {pageMode === "paged" && (
              <div className="px-2 sm:px-4 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 overflow-x-auto no-scrollbar" style={{ fontFamily: UI }}>
                <button
                  onClick={() => setActivePage(Math.max(0, activePageIndex - 1))}
                  disabled={activePageIndex === 0}
                  className="p-1 rounded hover:bg-slate-200 text-slate-500 disabled:opacity-30 flex-shrink-0"
                  aria-label="上一張紙"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-1.5 mx-auto">
                  {PAGES.map((page, index) => (
                    <button
                      key={page.key}
                      onClick={() => setActivePage(index)}
                      title={page.title}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium transition-all whitespace-nowrap ${
                        activePageIndex === index
                          ? "bg-slate-900 text-white shadow-xs"
                          : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      <span className="hidden sm:inline">P{index + 1} · {page.title.split(" · ").slice(1).join(" · ")}</span>
                      <span className="sm:hidden">P{index + 1}</span>
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setActivePage(Math.min(PAGES.length - 1, activePageIndex + 1))}
                  disabled={activePageIndex >= PAGES.length - 1}
                  className="p-1 rounded hover:bg-slate-200 text-slate-500 disabled:opacity-30 flex-shrink-0"
                  aria-label="下一張紙"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* 紙張渲染區 */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-2 sm:p-6 bg-slate-200/60">
              {pageMode === "single" ? (
                // —— 一頁式：依 v10 卡頭目錄連續呈現所有欄位紙 ——
                <div className="flex justify-center items-start max-w-[880px] mx-auto">
                  <div
                    className={`flex-1 w-full max-w-[794px] shadow-xl rounded-sm px-4 py-6 sm:px-12 sm:py-10 transition-all border ${cardTheme.paperBg.toLowerCase() === "#080808" ? "paper-theme-black-gold" : ""}`}
                    style={{ ...gridStyle, fontFamily: ff, borderColor: cardTheme.borderColor }}
                  >
                    <div className="space-y-12">
                      {PAGES.map((page, index) => (
                        <section
                          key={page.key}
                          id={`paper-${page.paper.id}`}
                          className="scroll-mt-6 pt-6 first:pt-0 border-t-2 first:border-t-0 border-dashed"
                          style={{ borderColor: cardTheme.borderColor }}
                        >
                          <div className="mb-2 text-[9px] font-mono font-bold" style={{ color: cardTheme.mutedTextColor }}>
                            {formatPaperNumber(index + 1)} · {page.title.split(" · ").slice(1).join(" · ")}
                          </div>
                          {page.render()}
                        </section>
                      ))}
                    </div>
                    <div className="text-center text-[10px] pt-4 mt-8 border-t" style={{ borderColor: cardTheme.borderColor, color: cardTheme.mutedTextColor, fontFamily: UI }}>
                      一頁式 · 全部欄位紙連續呈現
                    </div>
                  </div>
                </div>
              ) : (
                // —— 分頁：每張欄位紙各自呈現，可由卡頭目錄跳轉 ——
                <div className="flex justify-center items-start max-w-[880px] mx-auto">
                  <div
                    id={activePaper ? `paper-${activePaper.paper.id}` : undefined}
                    className={`w-full max-w-[794px] min-h-[820px] sm:min-h-[960px] shadow-xl rounded-sm px-4 py-5 sm:px-12 sm:py-8 flex flex-col justify-between transition-all border ${cardTheme.paperBg.toLowerCase() === "#080808" ? "paper-theme-black-gold" : ""}`}
                    style={{ ...gridStyle, fontFamily: ff, borderColor: cardTheme.borderColor }}
                  >
                    <div className="flex-1">
                      {activePaper?.render()}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </CardEditContext.Provider>
    );
  }

  // ============ 進階表單模式 ============
  const TABS = [
    { key: "situation", label: "情境（系統情境）" },
    { key: "inquiries", label: `探究（${inquiries.length}）` },
    { key: "what", label: "WHAT（知識點／讀法／視角）" },
    { key: "how", label: "APPLY（CHECK／分支／CAN）" },
    { key: "xrefs", label: `跨系統引用（${(formData.crossSystemRefs || []).length}）` },
    { key: "diagnostics", label: "診斷 Bloom×SOLO" },
    { key: "basic", label: "基本 · 舊欄位備援" },
    { key: "why", label: "WHY · 舊備援" },
    { key: "origin", label: "ORIGIN · 舊" },
    { key: "epistemology", label: "認識論 ⊢ · 舊" },
  ] as const;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4"
      onFocusCapture={handleModalFocus}
      onInputCapture={handleModalInput}
      onSelectCapture={handleModalSelection}
      onKeyUpCapture={handleModalSelection}
      onClickCapture={handleModalSelection}
      onBlurCapture={handleModalBlur}
    >
      <div className="modal-frame bg-white sm:rounded-xl shadow-2xl w-full h-full sm:h-auto sm:max-w-4xl sm:max-h-[94vh] flex flex-col overflow-hidden safe-top safe-bottom">
        {Toolbar}

        <div className="mx-3 mt-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[10px] leading-relaxed text-slate-700">
          v10 知識系統正式欄位（卡頭／情境／探究／WHAT／APPLY／診斷標籤／跨系統引用）皆可在「紙上編輯」或下方分頁直接維護；標註「舊」的分頁僅保留舊版遷移資料。
        </div>

        <div className="flex border-b border-slate-200 bg-slate-50 text-xs px-3 overflow-x-auto no-scrollbar" style={{ fontFamily: UI }}>
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={`py-2 px-3 whitespace-nowrap transition-colors ${
                activeTab === t.key
                  ? "text-slate-900 font-bold border-b-2 border-slate-900"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-xs text-slate-800" style={{ fontFamily: UI }}>
          {activeTab === "situation" && (
            <CardEditContext.Provider value={{
              editable: true,
              patch,
              card: formData,
              resolveTextFieldPath,
              remoteTextPresence: remoteEditingPresence,
            }}>
              <div className="space-y-4">
                {PAGES.filter((page) => page.paper.field === "system-situation").map((page) => (
                  <section key={page.key} className="rounded-lg border border-slate-200 bg-slate-50 p-3 sm:p-4">
                    {page.render()}
                  </section>
                ))}
              </div>
            </CardEditContext.Provider>
          )}

          {activeTab === "xrefs" && (
            <CardEditContext.Provider value={{
              editable: true,
              patch,
              card: formData,
              resolveTextFieldPath,
              remoteTextPresence: remoteEditingPresence,
            }}>
              <div className="space-y-4">
                <UnbuiltRefsManager
                  card={formData}
                  papers={paperRecords}
                  allCards={allCards}
                  theme={cardTheme}
                  onNavigatePaper={(pid) => handleNavigatePaper(pid)}
                />
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                  <div className="font-bold text-slate-900">
                    本系統全部跨系統引用（{(formData.crossSystemRefs || []).length}）
                  </div>
                  {(formData.crossSystemRefs || []).length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic">
                      尚無跨系統引用；可在任一張欄位紙底部的「跨系統引用」面板新增（指向別的系統的讀法｜視角｜輸出條目，或建立〔未建〕占位）。
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {(formData.crossSystemRefs || []).map((ref) => (
                        <div
                          key={ref.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="space-y-0.5">
                            <div className="font-semibold text-slate-800">
                              {ref.state === "unbuilt" ? (
                                <span className="text-amber-800">
                                  〔未建〕{ref.targetSystemTitle} · {ref.targetItemLabel}
                                </span>
                              ) : (
                                <span>
                                  {allCards.find((c) => c.id === ref.targetSystemId)?.title || ref.targetSystemId}
                                  {" · "}
                                  {ref.targetKind === "reading"
                                    ? "讀法"
                                    : ref.targetKind === "perspective"
                                      ? "視角"
                                      : "輸出條目"}
                                </span>
                              )}
                            </div>
                            {ref.note && <div className="text-[10px] text-slate-500">{ref.note}</div>}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {ref.state === "linked" && ref.targetSystemId && handleOpenOtherSystem && (
                              <button
                                type="button"
                                onClick={() => handleOpenOtherSystem(ref.targetSystemId!)}
                                className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold hover:bg-slate-100"
                              >
                                開啟系統 →
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                patch({
                                  crossSystemRefs: (formData.crossSystemRefs || []).filter(
                                    (r) => r.id !== ref.id,
                                  ),
                                })
                              }
                              className="p-0.5 text-slate-400 hover:text-rose-600"
                              title="移除引用"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </CardEditContext.Provider>
          )}

          {activeTab === "inquiries" && (
            <CardEditContext.Provider value={{
              editable: true,
              patch,
              card: formData,
              resolveTextFieldPath,
              remoteTextPresence: remoteEditingPresence,
            }}>
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">探究（可有多個，彼此平等）</div>
                    <p className="mt-0.5 text-slate-600">
                      每個探究包含：引用情境（系統情境｜某個知識點）、推演與思路、整理（選填）、輸出（開頭一段〔不被引用〕＋條目〔地位標籤、失效模式〕）、過程日誌。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddInquiry()}
                    className="inline-flex items-center gap-1 rounded border border-slate-400 bg-white px-2.5 py-1 font-semibold text-slate-900 hover:bg-slate-100"
                  >
                    <Plus className="h-3 w-3" /> 新增探究
                  </button>
                </div>
                <div className="space-y-8">
                  {PAGES.filter((page) => page.paper.field.startsWith("inquiry-")).map((page) => (
                    <section key={page.key} className="rounded-lg border border-slate-200 bg-slate-50 p-3 sm:p-4">
                      {page.render()}
                    </section>
                  ))}
                </div>
              </div>
            </CardEditContext.Provider>
          )}

          {/* ===== 基本 / 背景 / 判型（v8 相容欄位備援） ===== */}
          {activeTab === "basic" && (
            <div className="space-y-4">
              {/* v5：四格省略聲明——省略本身是需要交代的判斷，不能悄悄跳過（WHEN 已併入 HOW，不再是獨立格） */}
              <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-slate-700">四格省略聲明</span>
                  <select
                    value=""
                    onChange={(e) => {
                      const slot = e.target.value;
                      if (!slot) return;
                      patch({
                        omittedSlots: [...(formData.omittedSlots || []), { slot, reason: "" }],
                      });
                    }}
                    className="text-[11px] px-1.5 py-0.5 rounded border border-slate-300 bg-white"
                  >
                    <option value="">+ 宣告省略某格…</option>
                    {["WHAT", "WHY", "HOW", "ORIGIN"].map((sl) => (
                      <option key={sl} value={sl}>省略 {sl}</option>
                    ))}
                  </select>
                </div>
                <p className="text-[10px] text-slate-500 mb-1.5" style={{ fontFamily: UI }}>
                  規則：不是「覺得麻煩」就能省——必須先把該格寫出來，內容若逐字/逐意與其他格重複、無額外資訊量，才允許省；且必須在此註明理由。
                </p>
                {(formData.omittedSlots || []).length === 0 ? (
                  <p className="text-[10px] text-slate-400">未省略任何格（預設）</p>
                ) : (
                  <div className="space-y-1">
                    {formData.omittedSlots!.map((o, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 flex-shrink-0">
                          省略 {o.slot}
                        </span>
                        <input
                          value={o.reason}
                          placeholder="理由：寫出來後發現與哪一格重複？額外資訊量是什麼（应为无）？"
                          onChange={(e) => {
                            const list = [...formData.omittedSlots!];
                            list[i] = { ...list[i], reason: e.target.value };
                            patch({ omittedSlots: list });
                          }}
                          className="flex-1 p-1 rounded border border-slate-300 text-[11px] bg-white"
                        />
                        <button
                          onClick={() => patch({ omittedSlots: formData.omittedSlots!.filter((_, x) => x !== i) })}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>


              {/* v4：獨立主幹【背景】——三段式（情境 → 精確對象＋情境語言 → 精確對應的問題） */}
              <div className="p-3 rounded-lg border border-sky-200 bg-sky-50/40">
                <div className="font-bold text-slate-800 mb-0.5">【背景】——為什麼需要這個知識點、在什麼情境下面臨什麼問題才被逼出來</div>
                <p className="text-[10px] text-slate-500 mb-2 leading-relaxed">
                  三段式：①情境（1~2 個同領域具體情境，第二個最好只換一個變數做對照）②精確對象＋情境語言（寫成式子，但仍貼著情境講，不能半路丟掉情境）③精確對應的問題（必須對應回第一段的具體對象，不能寫成泛問句）。
                </p>
                <div className="space-y-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-700 block mb-1">第一段 · 情境（同領域對象）</label>
                    <textarea rows={3} value={formData.backgroundData?.situation || ""}
                      onChange={(e) => patch({ backgroundData: { ...formData.backgroundData, situation: e.target.value } })}
                      placeholder="例：把「錄音訊號」做 2 倍放大、延遲 0.5 秒——一個換放大、一個換延遲做對照。別選需要另一領域背景知識的情境（如 RC 電路）。"
                      className="w-full p-1.5 rounded border border-sky-300 text-xs bg-white" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-700 block mb-1">第二段 · 精確對象＋情境語言（先給形式、再給動機；一般化後仍貼著情境講）</label>
                    <textarea rows={3} value={formData.backgroundData?.preciseObject || ""}
                      onChange={(e) => patch({ backgroundData: { ...formData.backgroundData, preciseObject: e.target.value } })}
                      placeholder="例：L[x(t)] = 2x(t-0.5)。推廣成 L[ax+by]=aL(x)+bL(y) 之後，仍要繼續用「人聲」「背景音樂」這類情境語言，不能只剩抽象 x(t)、y(t)。"
                      className="w-full p-1.5 rounded border border-sky-300 text-xs bg-white" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-700 block mb-1">第三段 · 精確對應的問題（對應回第一段對象）</label>
                    <textarea rows={2} value={formData.backgroundData?.preciseQuestion || ""}
                      onChange={(e) => patch({ backgroundData: { ...formData.backgroundData, preciseQuestion: e.target.value } })}
                      placeholder="例：對「這段錄音 x(t)」，有沒有什麼簡單的組成單位可以拆解它？（而非「任意訊號能不能被拆成這種形式疊加」這種脫離情境的泛問句）"
                      className="w-full p-1.5 rounded border border-sky-300 text-xs bg-white" />
                  </div>
                </div>
              </div>

              {/* v4：理解問題信心校準（Polya「理解問題」階段；與 WHY 的 IOED 平行但獨立，不能合併） */}
              {(() => {
                const cal = formData.constructionCalibration;
                const before = cal?.confidenceBefore ?? 0;
                const after = cal?.confidenceAfter ?? 0;
                const both = before > 0 && after > 0;
                const delta = after - before;
                const dropped = both && delta < 0;
                const setCal = (patchCal: Partial<NonNullable<CardData["constructionCalibration"]>>) =>
                  patch({
                    constructionCalibration: {
                      confidenceBefore: before,
                      confidenceAfter: after,
                      blindSpotNote: cal?.blindSpotNote,
                      ...patchCal,
                    },
                  });
                return (
                  <div className={`p-3 rounded-lg border ${dropped ? "bg-rose-50 border-rose-300" : "bg-teal-50/60 border-teal-200"}`}>
                    <div className="flex items-center justify-between flex-wrap gap-2 mb-1.5">
                      <span className="font-bold text-slate-800">理解問題信心校準（動筆寫【背景】前先做）</span>
                      {both && (
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${dropped ? "bg-rose-600 text-white" : "bg-teal-600 text-white"}`}>
                          {before}★ → {after}★（{delta >= 0 ? "+" : ""}{delta}）{dropped ? " 理解問題階段盲區" : " 可進 WHY"}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-600 mb-2 leading-relaxed">
                      這輪測的是「我有多確定自己真的抓到這題在問什麼」，<b>不是</b>「我會不會解」；WHY 的 IOED 才測「為什麼結論成立」。
                      兩者分開做，才分得出卡在理解問題還是卡在推理機制。
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] font-bold text-slate-700 block mb-1">第一步：只看名稱／原始問題，不查資料、不回想解法</label>
                        <div className="flex gap-1.5">
                          {[1, 2, 3, 4, 5].map((v) => (
                            <button key={v} onClick={() => setCal({ confidenceBefore: v })}
                              className={`px-2.5 py-1 rounded font-bold ${before === v ? "bg-teal-600 text-white" : "bg-white text-slate-700 border border-slate-300"}`}>
                              {v}★
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-700 block mb-1">第三步：寫完【背景】三段式後，重新打同一個分</label>
                        <div className="flex gap-1.5">
                          {[1, 2, 3, 4, 5].map((v) => (
                            <button key={v} onClick={() => setCal({ confidenceAfter: v })}
                              className={`px-2.5 py-1 rounded font-bold ${after === v ? (dropped ? "bg-rose-600 text-white" : "bg-teal-700 text-white") : "bg-white text-slate-700 border border-slate-300"}`}>
                              {v}★
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    {dropped && (
                      <div className="mt-2 space-y-1">
                        <p className="text-[11px] font-bold text-rose-800">
                          分數下降 → 先不進構造思路／WHY。帶著沒釐清的問題理解硬寫，推理再嚴謹也是在回答錯的問題。回頭把【背景】補完整，並把這次盲區記入過程日誌。
                        </p>
                        <input
                          value={cal?.blindSpotNote || ""}
                          onChange={(e) => setCal({ blindSpotNote: e.target.value })}
                          placeholder="理解問題階段盲區：我原本以為題目在問…，寫完①②才發現其實在問…"
                          className="w-full p-1.5 rounded border border-rose-300 bg-white text-xs"
                        />
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* v4 新增：構造思路（邏輯觸發，與 ORIGIN 歷史觸發分開） */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  構造思路（選填——邏輯觸發，與 ORIGIN 歷史觸發分開：①契機：卡在哪個困難 ②路徑：怎麼一步步摸到答案）
                </label>
                <textarea
                  rows={4}
                  value={formData.constructionThinking || ""}
                  onChange={(e) => patch({ constructionThinking: e.target.value })}
                  placeholder="例：蒸汽機效率上限不明，工程界爭論不休。切入點不是直接算效率，而是問：『如果存在一台效率超過可逆極限的機器，能不能用它造出違反熱二律的複合裝置？』——這個反證法的切入角度，把「求極值」問題轉化為「檢驗一致性」問題，才是整套推導真正的契機。"
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-xs leading-relaxed bg-teal-50/40 border-teal-200"
                />
                <div className="mt-1.5 p-2 bg-slate-50 rounded border border-slate-200 text-slate-600">
                  <MathText text={formData.constructionThinking || ""} />
                </div>

                {/* v4：候選登場（決策敘事，不做驗證）+ 計畫（構造思路收尾） */}
                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <div className="grid grid-cols-1 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-teal-800 block mb-1">候選登場 · 要求（往回追溯構造思路已確立的那個「要求」）</label>
                      <textarea rows={2} value={formData.candidate?.requirement || ""}
                        onChange={(e) => patch({ candidate: { ...formData.candidate, requirement: e.target.value } })}
                        placeholder="例：要求是「通過運算後形式不變」——不是「形式簡單、別處常用」這種泛泛優點"
                        className="w-full p-1.5 rounded border border-teal-300 text-xs bg-white" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-teal-800 block mb-1">候選工具 / building block（扣住 requirement 的具體形式）</label>
                      <textarea rows={2} value={formData.candidate?.candidateForm || ""}
                        onChange={(e) => patch({ candidate: { ...formData.candidate, candidateForm: e.target.value } })}
                        placeholder="例：e^(iωt)——從「對微分而言微分完還是自己乘個係數 → 指數型函數」這個摸索把它挑出來"
                        className="w-full p-1.5 rounded border border-teal-300 text-xs bg-white" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-teal-800 block mb-1">為什麼偏偏是這個形式（摸索過程，非泛泛優點羅列）</label>
                      <textarea rows={2} value={formData.candidate?.motivation || ""}
                        onChange={(e) => patch({ candidate: { ...formData.candidate, motivation: e.target.value } })}
                        placeholder="判斷：把候選人換成任何別的東西，這段動機還成立嗎？能＝泛泛優點，要補摸索"
                        className="w-full p-1.5 rounded border border-teal-300 text-xs bg-white" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-teal-800 block mb-1">擴展方案（單一候選不足時的下一步；仍是決策層級）</label>
                      <textarea rows={2} value={formData.candidate?.expansion || ""}
                        onChange={(e) => patch({ candidate: { ...formData.candidate, expansion: e.target.value } })}
                        placeholder="例：多個候選人＋權重係數"
                        className="w-full p-1.5 rounded border border-teal-300 text-xs bg-white" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-teal-800 block mb-1">擴展牽涉的更深問題（若有：老實標「超出本卡範圍，需另開卡」）</label>
                      <textarea rows={2} value={formData.candidate?.expansionOutOfScope || ""}
                        onChange={(e) => patch({ candidate: { ...formData.candidate, expansionOutOfScope: e.target.value } })}
                        placeholder="例：這樣組合真能還原任意目標嗎、係數唯一嗎——超出本卡範圍，需另開卡（對應 WHY 的 [地位:公設] 誠實標註）。禁「這樣才有足夠自由度」式空話。"
                        className="w-full p-1.5 rounded border border-amber-300 bg-amber-50/40 text-xs" />
                    </div>
                  </div>

                  <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] font-bold text-slate-700">計畫（構造思路收尾：打算證什麼、用什麼方法、範圍劃在哪）＋ 順序依賴</span>
                      <button onClick={() => patch({ plan: { ...formData.plan, steps: [...(formData.plan?.steps || []), { id: `p-${Date.now()}`, label: "", rationale: "" }] } })}
                        className="text-[10px] px-2 py-0.5 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold">+ 新增步驟</button>
                    </div>
                    <p className="text-[10px] text-slate-500 mb-1.5">不只列「要做哪幾件事」，要說明為什麼是這個順序、後一步如何依賴前一步的結論（打亂順序還成立＝只是清單不是計畫）。</p>
                    {(formData.plan?.steps || []).length === 0
                      ? <p className="text-[11px] text-slate-400 italic">尚未寫計畫（構造思路沒收尾，會觸發審查提示）</p>
                      : (formData.plan!.steps || []).map((st, i) => (
                          <div key={st.id || i} className="flex items-start gap-2 mb-1.5">
                            <span className="text-[10px] font-bold text-slate-500 mt-1 w-4">{i + 1}.</span>
                            <div className="flex-1 space-y-1">
                              <input value={st.label} placeholder="要做的事（例：先證特徵函數性質）"
                                onChange={(e) => { const l = [...(formData.plan!.steps || [])]; l[i] = { ...l[i], label: e.target.value }; patch({ plan: { ...formData.plan!, steps: l } }); }}
                                className="w-full p-1 rounded border border-slate-300 text-xs bg-white font-semibold" />
                              <input value={st.rationale} placeholder="為什麼必須是這個順序／為什麼這步缺一不可（例：這是候選人能不能用的先決條件）"
                                onChange={(e) => { const l = [...(formData.plan!.steps || [])]; l[i] = { ...l[i], rationale: e.target.value }; patch({ plan: { ...formData.plan!, steps: l } }); }}
                                className="w-full p-1 rounded border border-slate-300 text-xs bg-white" />
                            </div>
                            <button onClick={() => patch({ plan: { ...formData.plan!, steps: (formData.plan!.steps || []).filter((_, x) => x !== i) } })}
                              className="text-slate-400 hover:text-rose-600 mt-1"><Trash2 className="w-3.5 h-3.5" /></button>
                          </div>
                        ))}
                    <input value={formData.plan?.ranges || ""} placeholder="範圍誠實標註（超出本卡範圍的部分，例：『組合能否唯一還原任意目標，超出本卡範圍，需另開卡』）"
                      onChange={(e) => patch({ plan: { ...formData.plan, ranges: e.target.value } })}
                      className="w-full p-1 rounded border border-amber-300 bg-amber-50/40 text-xs" />
                  </div>
                </div>

                {/* v4：八點自我檢查＋符號綁定（與 WHY 正文同一套規則） */}
                <div className="mt-2">
                  <FourPointCheckPanel
                    report={runFourPointCheck(formData.constructionThinking, "constructionThinking")}
                    variant="compact"
                  />
                </div>
              </div>

              {/* v4 新增：追問點（嵌入在用戶判斷的 WHY/HOW 關鍵轉折處） */}
              <div className="pt-3 border-t border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-700">
                    追問點——【追問·思維模式名】問題 →（答案）。放在「構造思路的路徑」（Polya 啟發式自問）或「WHY 正文關鍵轉折」，同一套規則、同一套標籤庫
                  </span>
                  <button
                    onClick={() =>
                      patch({
                        thoughtPoints: [
                          ...(formData.thoughtPoints || []),
                          {
                            id: `tp-${Date.now()}`,
                            modeName: "",
                            question: "",
                            answer: "",
                            passed: false,
                          },
                        ],
                      })
                    }
                    className="text-[11px] px-2 py-1 rounded bg-orange-50 text-orange-700 hover:bg-orange-100 font-semibold"
                  >
                    + 新增追問點
                  </button>
                </div>
                <div className="space-y-2">
                  {formData.thoughtPoints?.map((tp, i) => (
                    <div key={tp.id} className="bg-orange-50/50 border border-orange-200 rounded-lg p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold text-orange-900">
                            【追問 · 思維模式名】
                          </span>
                          {tp.passed ? (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                              ✓已推出
                            </span>
                          ) : (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">
                              ⋯ 未通過
                            </span>
                          )}
                        </div>
                        <button
                          onClick={() =>
                            patch({
                              thoughtPoints: formData.thoughtPoints!.filter((_, x) => x !== i),
                            })
                          }
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="text-[10px] text-slate-600">位置</label>
                        <select
                          value={tp.placement || "why"}
                          onChange={(e) => {
                            const list = [...formData.thoughtPoints!];
                            list[i] = { ...list[i], placement: e.target.value as "construction" | "why" };
                            patch({ thoughtPoints: list });
                          }}
                          className="text-[11px] px-1.5 py-0.5 rounded border border-orange-300 bg-white"
                        >
                          <option value="construction">構造思路 · 路徑（摸索時真的問過自己的問題）</option>
                          <option value="why">WHY 正文 · 關鍵轉折（懂了這步就懂整個論證）</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-600 block mb-1">思維模式名（具體招式；同一標籤跨卡 ≥3 次即入思維動作庫）</label>
                        <input
                          value={tp.modeName}
                          onChange={(e) => {
                            const list = [...formData.thoughtPoints!];
                            list[i] = { ...list[i], modeName: e.target.value };
                            patch({ thoughtPoints: list });
                          }}
                          placeholder="例：反證法起手式、退化情形排除、離散-連續極限對照"
                          className="w-full p-1.5 rounded border border-orange-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-600 block mb-1">追問問題</label>
                        <textarea
                          rows={2}
                          value={tp.question}
                          onChange={(e) => {
                            const list = [...formData.thoughtPoints!];
                            list[i] = { ...list[i], question: e.target.value };
                            patch({ thoughtPoints: list });
                          }}
                          placeholder="把關鍵轉折處變成一個具體問題"
                          className="w-full p-1.5 rounded border border-orange-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-600 block mb-1">答案（完整解釋）</label>
                        <textarea
                          rows={3}
                          value={tp.answer}
                          onChange={(e) => {
                            const list = [...formData.thoughtPoints!];
                            list[i] = { ...list[i], answer: e.target.value };
                            patch({ thoughtPoints: list });
                          }}
                          placeholder="完整推理、不省略關鍵步驟"
                          className="w-full p-1.5 rounded border border-orange-300 text-xs bg-white"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <label className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={tp.passed}
                            onChange={(e) => {
                              const list = [...formData.thoughtPoints!];
                              list[i] = { ...list[i], passed: e.target.checked };
                              patch({ thoughtPoints: list });
                            }}
                          />
                          <span className={tp.passed ? "text-emerald-700 font-bold" : "text-amber-700"}>
                            {tp.passed ? "✓能不看答案自行推出" : "⋯ 仍需看答案才能推出"}
                          </span>
                        </label>
                        <button
                          onClick={() => {
                            onSave(formData);
                            onExpansionTest(formData);
                          }}
                          className="text-[11px] px-2 py-1 rounded bg-blue-600 text-white hover:bg-blue-700 border-none"
                        >
                          進入追問測試（逐個閉卷作答）
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* v4：思維動作庫（跨卡片統計，出現 ≥3 次才够格整理成條目） */}
              {patternLib.length > 0 && (
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <p className="text-[11px] font-bold text-slate-700 mb-1.5" style={{ fontFamily: UI }}>
                    思維動作庫 · 各招式在本工作區被想起的次數
                  </p>
                  <div className="space-y-1">
                    {patternLib.map((p) => (
                      <div
                        key={p.modeName}
                        className={`flex items-start gap-2 text-[11px] rounded px-2 py-1 border ${
                          p.eligible ? "bg-emerald-50 border-emerald-200" : "bg-white border-slate-200"
                        }`}
                      >
                        <span className="font-bold text-slate-800 flex-shrink-0">{p.modeName}</span>
                        <span className={`px-1 rounded text-[9px] font-mono flex-shrink-0 ${p.eligible ? "bg-emerald-200 text-emerald-900" : "bg-slate-200 text-slate-600"}`} title={`共出現 ${p.count} 次，橫跨 ${(p as any).cardCount ?? p.cards.length} 張卡`}>
                          {(p as any).cardCount ?? p.cards.length} 卡{p.count !== ((p as any).cardCount ?? p.cards.length) ? `／${p.count} 次` : ""}
                        </span>
                        <span className="text-slate-500 flex-1 truncate">{p.cards.join("、")}</span>
                        {p.eligible && (
                          <span className="text-[9px] text-emerald-700 font-bold flex-shrink-0" style={{ fontFamily: UI }}>
                            够格入庫
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1.5" style={{ fontFamily: UI }}>
                    記錄的重點是「這一招通常在什麼情境下該被想起」，不是招式定義本身。
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">知識點名稱</label>
                  <input
                    value={formData.title}
                    onChange={(e) => patch({ title: e.target.value })}
                    className="w-full p-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">領域</label>
                  <input
                    value={formData.domain}
                    onChange={(e) => patch({ domain: e.target.value })}
                    className="w-full p-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">顆粒度等級</label>
                  <select
                    value={formData.granularity}
                    onChange={(e) => patch({ granularity: e.target.value })}
                    className="w-full p-2 rounded-lg border border-slate-300 text-xs bg-white"
                  >
                    <option value="L1 核心原理">L1 核心原理</option>
                    <option value="L2 定理/機制">L2 定理/機制</option>
                    <option value="L3 技法/程序">L3 技法/程序</option>
                    <option value="L4 事實/常數">L4 事實/常數</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">預設版面（預覽時）</label>
                  <select
                    value={formData.pageMode || "single"}
                    onChange={(e) => { patch({ pageMode: e.target.value as any }); setPageMode(e.target.value as any); }}
                    className="w-full p-2 rounded-lg border border-slate-300 text-xs bg-white"
                  >
                    <option value="single">一頁式（連續長紙）</option>
                    <option value="paged">分頁 A4（多張紙）</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  背景描述（卡片未點開時顯示的重點：框架、前置背景、向下支撐什麼）
                </label>
                <textarea
                  rows={4}
                  value={formData.backgroundDescription || ""}
                  onChange={(e) => patch({ backgroundDescription: e.target.value })}
                  placeholder="例：位於「非相對論量子力學」框架。前置背景為德布羅意物質波；本卡是波動力學的出發公設，向下支撐能階量子化與化學鍵理論。支援 LaTeX：$v \ll c$"
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-xs leading-relaxed"
                />
                <div className="mt-1.5 p-2 bg-slate-50 rounded border border-slate-200 text-slate-600">
                  <span className="text-[10px] font-bold text-slate-500 flex items-center gap-1 mb-0.5">
                    <Sigma className="w-3 h-3" /> LaTeX 即時預覽
                  </span>
                  <MathText text={formData.backgroundDescription || ""} />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200">
                <label className="font-bold text-slate-700 block mb-2">知識點分類 · 內部推理形狀（含複合型）</label>
                <ShapeClassifier
                  reasoningShape={formData.reasoningShape}
                  compositeShapes={formData.compositeShapes}
                  compositeNote={formData.compositeNote}
                  shapeRationale={formData.shapeRationale}
                  shapeConfidence={formData.shapeConfidence}
                  shapeAccepted={formData.shapeAccepted}
                  onChange={(p) => patch(p as Partial<CardData>)}
                />
              </div>
            </div>
          )}

          {/* ===== WHAT ===== */}
          {activeTab === "what" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-700">
                <span>
                  v10 <b>WHAT</b> 包含「知識點（{formData.whatData?.knowledgePoints?.length || 0}）」、「讀法（{formData.whatData?.readings?.length || 0}）」、「視角（{formData.whatData?.perspectives?.length || 0}）」，皆支援從探究輸出條目直接收入。
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const pid = paperRecords.find((p) => p.field === "what")?.id;
                    if (pid) handleNavigatePaper(pid);
                  }}
                  className="rounded border border-slate-400 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-900 hover:bg-slate-100"
                >
                  前往 WHAT 欄位紙（含知識點與收入托盤）→
                </button>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">WHAT 概念本質（支援 LaTeX）</label>
                <textarea
                  rows={3}
                  value={formData.whatData?.summary || ""}
                  onChange={(e) => patch({ whatData: { ...formData.whatData!, summary: e.target.value } })}
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-xs leading-relaxed"
                />
                <div className="mt-1.5 p-2 bg-slate-50 rounded border border-slate-200">
                  <MathText text={formData.whatData?.summary || ""} />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">與 APPLY（原 HOW）的嚴格區分</label>
                <input
                  value={formData.whatData?.distinctionFromHow || ""}
                  onChange={(e) => patch({ whatData: { ...formData.whatData!, distinctionFromHow: e.target.value } })}
                  className="w-full p-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>

              {/* ===== v7 新增：WHAT 第一子節點「讀法」（問題×讀法表 ＋ 讀法之間的橋 ＋ 機械檢查） ===== */}
              <div className="p-3 rounded-lg border border-sky-200 bg-sky-50/40 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <span className="font-bold text-sky-950 block">
                      WHAT 第一子節點 · 讀法（v7 新增：取用知識的方式）
                    </span>
                    <span className="text-[10px] text-slate-600">
                      什麼算不同讀法：存在某個問題，在其中一種表述下明顯比另一種容易（若沒有問題因此變容易，如 3×4=12 與 12=3×4，只是換寫法）。
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      const cur = formData.whatData?.readings || [];
                      const n = cur.length + 1;
                      patch({
                        whatData: {
                          ...formData.whatData!,
                          readings: [
                            ...cur,
                            {
                              id: `r-${Date.now()}`,
                              name: `讀法${n}：`,
                              description: "",
                              linkedPerspective: "",
                              onlyForUnderstanding: false,
                            },
                          ],
                        },
                      });
                    }}
                    className="text-[11px] px-2.5 py-1 rounded bg-sky-600 text-white hover:bg-sky-700 font-semibold"
                  >
                    + 新增讀法
                  </button>
                </div>

                {/* 只有 1 個讀法時的機械檢查標記 */}
                {(formData.whatData?.readings || []).length === 1 && (
                  <label className="flex items-center gap-2 p-2 rounded bg-amber-50 border border-amber-300 text-[11px] text-amber-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!formData.whatData?.singleReadingBlindSpotNote}
                      onChange={(e) =>
                        patch({
                          whatData: {
                            ...formData.whatData!,
                            singleReadingBlindSpotNote: e.target.checked,
                          },
                        })
                      }
                    />
                    <span>
                      <b>機械檢查（單一讀法）：</b>標註「<b>單一讀法，盲區未驗</b>」（缺少其他讀法對照時，當事人未必察覺盲區）
                    </span>
                  </label>
                )}

                {/* 讀法列表編輯 */}
                <div className="space-y-2">
                  {(formData.whatData?.readings || []).map((r, ri) => (
                    <div key={r.id || ri} className="p-2.5 bg-white rounded-lg border border-sky-200 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={r.name}
                          onChange={(e) => {
                            const list = [...(formData.whatData?.readings || [])];
                            list[ri] = { ...list[ri], name: e.target.value };
                            patch({ whatData: { ...formData.whatData!, readings: list } });
                          }}
                          placeholder={`讀法${ri + 1}：名稱（例：讀法2：各數偏差正負相消的平衡點）`}
                          className="flex-1 min-w-[200px] p-1.5 rounded border border-slate-300 text-xs font-bold bg-white"
                        />
                        <input
                          value={r.linkedPerspective || ""}
                          onChange={(e) => {
                            const list = [...(formData.whatData?.readings || [])];
                            list[ri] = { ...list[ri], linkedPerspective: e.target.value };
                            patch({ whatData: { ...formData.whatData!, readings: list } });
                          }}
                          placeholder="配對視角（選填，例：可配視角：天平支點）"
                          className="w-48 p-1.5 rounded border border-slate-300 text-[11px] bg-white"
                        />
                        <label className="flex items-center gap-1 text-[10px] text-slate-600 cursor-pointer" title="沒被任何 APPLY 分支用到時，須標「僅理解用」">
                          <input
                            type="checkbox"
                            checked={!!r.onlyForUnderstanding}
                            onChange={(e) => {
                              const list = [...(formData.whatData?.readings || [])];
                              list[ri] = { ...list[ri], onlyForUnderstanding: e.target.checked };
                              patch({ whatData: { ...formData.whatData!, readings: list } });
                            }}
                          />
                          <span>僅理解用</span>
                        </label>
                        <button
                          onClick={() =>
                            patch({
                              whatData: {
                                ...formData.whatData!,
                                readings: (formData.whatData?.readings || []).filter((_, x) => x !== ri),
                              },
                            })
                          }
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={r.description}
                        onChange={(e) => {
                          const list = [...(formData.whatData?.readings || [])];
                          list[ri] = { ...list[ri], description: e.target.value };
                          patch({ whatData: { ...formData.whatData!, readings: list } });
                        }}
                        placeholder="讀法具體表述（支援 LaTeX，例：$\sum(x_i - \bar{x}) = 0$）"
                        className="w-full p-1.5 rounded border border-slate-300 text-xs bg-white"
                      />
                    </div>
                  ))}
                </div>

                {/* 問題 × 讀法表編輯 */}
                {(formData.whatData?.readings || []).length > 0 && (
                  <div className="pt-2 border-t border-sky-200 space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <span className="font-bold text-sky-950 text-[11px] block">
                          問題 × 讀法表（列＝問題，欄＝讀法，格＝幾步／多走哪一步／看不見）
                        </span>
                        <span className="text-[10px] text-slate-500">
                          規則：①每個讀法至少有一題它最便宜（勾選 ★最便宜） ②某問題在所有欄都貴或看不見＝缺讀法的徵兆 ③看不見欄須指向另一個看得見的讀法
                        </span>
                      </div>
                      <button
                        onClick={() => {
                          const qs = formData.whatData?.readingQuestions || [];
                          patch({
                            whatData: {
                              ...formData.whatData!,
                              readingQuestions: [
                                ...qs,
                                { id: `rq-${Date.now()}`, question: "", cells: {} },
                              ],
                            },
                          });
                        }}
                        className="text-[11px] px-2 py-1 rounded bg-white border border-sky-300 text-sky-800 hover:bg-sky-100 font-semibold"
                      >
                        + 新增問題列
                      </button>
                    </div>

                    <div className="space-y-2">
                      {(formData.whatData?.readingQuestions || []).map((rq, qi) => (
                        <div key={rq.id || qi} className="p-2.5 bg-white rounded-lg border border-sky-200 space-y-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold text-sky-800 flex-shrink-0">問題 {qi + 1}</span>
                            <input
                              value={rq.question}
                              onChange={(e) => {
                                const qs = [...(formData.whatData?.readingQuestions || [])];
                                qs[qi] = { ...qs[qi], question: e.target.value };
                                patch({ whatData: { ...formData.whatData!, readingQuestions: qs } });
                              }}
                              placeholder="例：4個人平均70，前3人65、72、68，第4人？"
                              className="flex-1 p-1.5 rounded border border-slate-300 text-xs font-semibold bg-white"
                            />
                            <button
                              onClick={() =>
                                patch({
                                  whatData: {
                                    ...formData.whatData!,
                                    readingQuestions: (formData.whatData?.readingQuestions || []).filter((_, x) => x !== qi),
                                  },
                                })
                              }
                              className="text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {(formData.whatData?.readings || []).map((r) => {
                              const cell = rq.cells?.[r.id] || { text: "" };
                              const updateCell = (cellPatch: Partial<typeof cell>) => {
                                const qs = [...(formData.whatData?.readingQuestions || [])];
                                qs[qi] = {
                                  ...qs[qi],
                                  cells: {
                                    ...(qs[qi].cells || {}),
                                    [r.id]: { ...cell, ...cellPatch },
                                  },
                                };
                                patch({ whatData: { ...formData.whatData!, readingQuestions: qs } });
                              };
                              return (
                                <div key={r.id} className="p-2 rounded bg-slate-50 border border-slate-200 space-y-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-[10px] font-bold text-slate-700 truncate">{r.name}</span>
                                    <div className="flex items-center gap-1.5 flex-shrink-0">
                                      <label className="flex items-center gap-0.5 text-[9px] text-emerald-700 font-bold cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={!!cell.isCheapest}
                                          onChange={(e) => updateCell({ isCheapest: e.target.checked })}
                                        />
                                        ★最便宜
                                      </label>
                                      <label className="flex items-center gap-0.5 text-[9px] text-rose-700 font-bold cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={!!cell.isInvisible}
                                          onChange={(e) => updateCell({ isInvisible: e.target.checked })}
                                        />
                                        看不見
                                      </label>
                                    </div>
                                  </div>
                                  <input
                                    value={cell.text || ""}
                                    onChange={(e) => updateCell({ text: e.target.value })}
                                    placeholder="例：一步：偏差 −5,+2,−2，差 +5 所以 75"
                                    className="w-full p-1 rounded border border-slate-300 text-[11px] bg-white"
                                  />
                                  {cell.isInvisible && (
                                    <select
                                      value={cell.pointsToReadingId || ""}
                                      onChange={(e) => updateCell({ pointsToReadingId: e.target.value })}
                                      className="w-full p-1 rounded border border-rose-300 bg-rose-50 text-[10px] text-rose-900"
                                    >
                                      <option value="">指向哪個看得見此題的讀法？</option>
                                      {(formData.whatData?.readings || [])
                                        .filter((other) => other.id !== r.id)
                                        .map((other) => (
                                          <option key={other.id} value={other.id}>
                                            指向：{other.name}
                                          </option>
                                        ))}
                                    </select>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 橋（讀法之間的關係，4 種）編輯 */}
                {(formData.whatData?.readings || []).length >= 2 && (
                  <div className="pt-2 border-t border-sky-200 space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <span className="font-bold text-sky-950 text-[11px] block">
                          橋 · 讀法之間的關係（每一對讀法都必須有橋或標 [未查]）
                        </span>
                        <span className="text-[10px] text-slate-500">
                          四種關係：互通（雙向推導）／單向（推導＋反方向反例）／限定範圍（推導＋範圍條件＋範圍外反例）／走不通（理由＋[已證無橋]或[未找到橋]）
                        </span>
                      </div>
                      <button
                        onClick={() => {
                          const rList = formData.whatData?.readings || [];
                          const bList = formData.whatData?.readingBridges || [];
                          patch({
                            whatData: {
                              ...formData.whatData!,
                              readingBridges: [
                                ...bList,
                                {
                                  id: `br-${Date.now()}`,
                                  fromReadingId: rList[0]?.id || "",
                                  toReadingId: rList[1]?.id || "",
                                  type: "互通",
                                  forwardProof: "",
                                  backwardProof: "",
                                },
                              ],
                            },
                          });
                        }}
                        className="text-[11px] px-2 py-1 rounded bg-white border border-sky-300 text-sky-800 hover:bg-sky-100 font-semibold"
                      >
                        + 新增讀法之橋
                      </button>
                    </div>

                    <div className="space-y-2">
                      {(formData.whatData?.readingBridges || []).map((br, bi) => {
                        const updateBridge = (brPatch: Partial<typeof br>) => {
                          const bList = [...(formData.whatData?.readingBridges || [])];
                          bList[bi] = { ...bList[bi], ...brPatch };
                          patch({ whatData: { ...formData.whatData!, readingBridges: bList } });
                        };
                        return (
                          <div key={br.id || bi} className="p-2.5 bg-white rounded-lg border border-sky-200 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={br.fromReadingId}
                                onChange={(e) => updateBridge({ fromReadingId: e.target.value })}
                                className="p-1 rounded border border-slate-300 text-xs bg-white font-semibold"
                              >
                                {(formData.whatData?.readings || []).map((r) => (
                                  <option key={r.id} value={r.id}>{r.name}</option>
                                ))}
                              </select>
                              <span className="text-xs font-bold text-slate-500">↔</span>
                              <select
                                value={br.toReadingId}
                                onChange={(e) => updateBridge({ toReadingId: e.target.value })}
                                className="p-1 rounded border border-slate-300 text-xs bg-white font-semibold"
                              >
                                {(formData.whatData?.readings || []).map((r) => (
                                  <option key={r.id} value={r.id}>{r.name}</option>
                                ))}
                              </select>
                              <select
                                value={br.type}
                                onChange={(e) => updateBridge({ type: e.target.value as any })}
                                className="p-1 rounded border border-sky-300 text-xs bg-sky-50 font-bold text-sky-900"
                              >
                                <option value="互通">互通（雙向推導）</option>
                                <option value="單向">單向（推導＋反向反例）</option>
                                <option value="限定範圍">限定範圍（推導＋範圍條件＋範圍外反例）</option>
                                <option value="走不通">走不通（理由＋無橋標記）</option>
                                <option value="[未查]">[未查]</option>
                              </select>
                              {br.type === "走不通" && (
                                <select
                                  value={br.blockedMark || "[已證無橋]"}
                                  onChange={(e) => updateBridge({ blockedMark: e.target.value as any })}
                                  className="p-1 rounded border border-rose-300 text-xs bg-rose-50 font-bold text-rose-900"
                                >
                                  <option value="[已證無橋]">[已證無橋]</option>
                                  <option value="[未找到橋]">[未找到橋]</option>
                                </select>
                              )}
                              <button
                                onClick={() =>
                                  patch({
                                    whatData: {
                                      ...formData.whatData!,
                                      readingBridges: (formData.whatData?.readingBridges || []).filter((_, x) => x !== bi),
                                    },
                                  })
                                }
                                className="text-slate-400 hover:text-rose-600 ml-auto"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>

                            {(br.type === "互通" || br.type === "單向" || br.type === "限定範圍") && (
                              <input
                                value={br.forwardProof || ""}
                                onChange={(e) => updateBridge({ forwardProof: e.target.value })}
                                placeholder={br.type === "互通" ? "正向推導（讀法A → 讀法B）：…" : "推導：…"}
                                className="w-full p-1.5 rounded border border-slate-300 text-[11px] bg-white"
                              />
                            )}
                            {br.type === "互通" && (
                              <input
                                value={br.backwardProof || ""}
                                onChange={(e) => updateBridge({ backwardProof: e.target.value })}
                                placeholder="反向推導（讀法B → 讀法A）：…"
                                className="w-full p-1.5 rounded border border-slate-300 text-[11px] bg-white"
                              />
                            )}
                            {br.type === "限定範圍" && (
                              <input
                                value={br.scopeCondition || ""}
                                onChange={(e) => updateBridge({ scopeCondition: e.target.value })}
                                placeholder="範圍條件（例：在整數環 ℤ 上成立）：…"
                                className="w-full p-1.5 rounded border border-amber-300 text-[11px] bg-amber-50/40"
                              />
                            )}
                            {(br.type === "單向" || br.type === "限定範圍") && (
                              <input
                                value={br.counterExample || ""}
                                onChange={(e) => updateBridge({ counterExample: e.target.value })}
                                placeholder={br.type === "單向" ? "反方向的反例（例：sin(1/x) 有中間值性質但不連續）：…" : "範圍外的反例（例：在 ℤ[√-5] 中 2 拆不下去但不滿足歐幾里得引理）：…"}
                                className="w-full p-1.5 rounded border border-rose-300 text-[11px] bg-rose-50/40"
                              />
                            )}
                            {br.type === "走不通" && (
                              <input
                                value={br.blockedReason || ""}
                                onChange={(e) => updateBridge({ blockedReason: e.target.value })}
                                placeholder="走不通的理由：…"
                                className="w-full p-1.5 rounded border border-rose-300 text-[11px] bg-rose-50/40"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <datalist id="perspective-code-suggestions">
                {["幾何視角", "代數視角", "直覺視角", "計算視角", "算符視角", "應用視角", "物理視角", "經濟學視角", "信息論視角", "操作視角", "統計視角", "拓撲視角", "歷史演化視角", "[借鏡視角:待命名]"].map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>

              {/* ===== v6/v7：多視角理解 ＋ 借鏡視角 ＋ 視角×讀法獨立軸 ===== */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-slate-700 flex items-center gap-2 flex-wrap">
                    <span>多視角理解 & 借鏡視角（下限 3 個；視角與讀法是兩條獨立的軸）</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${(formData.whatData?.perspectives?.length || 0) >= 3 ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                      {formData.whatData?.perspectives?.length || 0} / 3
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => patch({
                        whatData: {
                          ...formData.whatData!,
                          perspectives: [...(formData.whatData?.perspectives || []), { code: "", label: "", content: "", kind: "perspective", mappingTable: "", derivedFact: "" }],
                        },
                      })}
                      className="text-[11px] px-2 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold"
                    >
                      + 新增視角
                    </button>
                    <button
                      onClick={() => patch({
                        whatData: {
                          ...formData.whatData!,
                          perspectives: [...(formData.whatData?.perspectives || []), { code: "[借鏡視角:標題]", label: "借鏡視角", content: "", kind: "mirror", mappingTable: "", derivedFact: "" }],
                        },
                      })}
                      className="text-[11px] px-2 py-1 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold"
                    >
                      + 新增借鏡視角
                    </button>
                  </div>
                </div>

                {/* 常見視角來源提示清單（8 項） */}
                <details className="p-2 bg-slate-50 rounded border border-slate-200 text-[10px] text-slate-600">
                  <summary className="font-bold text-slate-700 cursor-pointer">
                    💡 常見視角來源提示清單（8 個可考慮的方向，非必填）
                  </summary>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 mt-1.5 pl-2">
                    <div>1. <b>幾何／空間圖像</b>（向量、投影、距離、面積、曲率）</div>
                    <div>2. <b>代數／符號結構</b>（群、線性算子、不變量、對偶）</div>
                    <div>3. <b>物理／力學機制</b>（力矩平衡、位能極小、流體守恆、電路）</div>
                    <div>4. <b>信息論／編碼</b>（熵、壓縮率、通道容量、冗餘消除）</div>
                    <div>5. <b>經濟學／博弈與資源配置</b>（邊際代價、套利均衡、預算約束）</div>
                    <div>6. <b>演算法／計算複雜度與狀態機</b>（輸入輸出、迭代收斂、時間換空間）</div>
                    <div>7. <b>控制論／系統回饋</b>（設定值、誤差訊號、正負回授、穩定性）</div>
                    <div>8. <b>統計／隨機過程與系綜</b>（期望值、隨機漫步、大數極限、馬可夫鏈）</div>
                  </div>
                </details>

                <div className="space-y-2">
                  {formData.whatData?.perspectives?.map((p, i) => (
                    <div key={i} className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={p.kind || (/借鏡視角|借镜视角/.test(p.code || "") ? "mirror" : "perspective")}
                          onChange={(e) => {
                            const list = [...formData.whatData!.perspectives];
                            list[i] = { ...list[i], kind: e.target.value as "perspective" | "mirror" };
                            patch({ whatData: { ...formData.whatData!, perspectives: list } });
                          }}
                          className="text-[11px] p-1 rounded border border-slate-300 bg-white font-bold"
                        >
                          <option value="perspective">視角</option>
                          <option value="mirror">[借鏡視角]</option>
                        </select>
                        <input
                          list="perspective-code-suggestions"
                          value={p.code}
                          onChange={(e) => {
                            const list = [...formData.whatData!.perspectives];
                            list[i] = { ...list[i], code: e.target.value };
                            patch({ whatData: { ...formData.whatData!, perspectives: list } });
                          }}
                          placeholder="視角名（例：天平支點視角 或 [借鏡視角:並聯電容]）"
                          className="w-44 font-bold text-xs p-1 rounded border border-slate-300 bg-white"
                        />
                        <input
                          value={p.label}
                          onChange={(e) => {
                            const list = [...formData.whatData!.perspectives];
                            list[i] = { ...list[i], label: e.target.value };
                            patch({ whatData: { ...formData.whatData!, perspectives: list } });
                          }}
                          placeholder="簡短副標"
                          className="w-36 p-1 rounded border border-slate-300 text-xs bg-white"
                        />
                        <label className="flex items-center gap-1 text-[10px] text-sky-800 font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!p.isAlsoReading}
                            onChange={(e) => {
                              const list = [...formData.whatData!.perspectives];
                              list[i] = { ...list[i], isAlsoReading: e.target.checked };
                              patch({ whatData: { ...formData.whatData!, perspectives: list } });
                            }}
                          />
                          <span>同時為讀法（有題因此變容易）</span>
                        </label>
                        <button
                          onClick={() => patch({
                            whatData: {
                              ...formData.whatData!,
                              perspectives: formData.whatData!.perspectives.filter((_, x) => x !== i),
                            },
                          })}
                          className="text-slate-400 hover:text-rose-600 ml-auto"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={p.content}
                        onChange={(e) => {
                          const list = [...formData.whatData!.perspectives];
                          list[i] = { ...list[i], content: e.target.value };
                          patch({ whatData: { ...formData.whatData!, perspectives: list } });
                        }}
                        placeholder="視角闡述內容（支援 LaTeX）"
                        className="w-full p-1.5 rounded border border-slate-300 text-xs bg-white"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        <input
                          value={p.mappingTable || ""}
                          onChange={(e) => {
                            const list = [...formData.whatData!.perspectives];
                            list[i] = { ...list[i], mappingTable: e.target.value };
                            patch({ whatData: { ...formData.whatData!, perspectives: list } });
                          }}
                          placeholder="(1) 顯式對應表（外部角色 ↔ 本知識點角色）"
                          className="p-1.5 rounded border border-slate-300 text-[11px] bg-white font-mono"
                        />
                        <input
                          value={p.derivedFact || ""}
                          onChange={(e) => {
                            const list = [...formData.whatData!.perspectives];
                            list[i] = { ...list[i], derivedFact: e.target.value };
                            patch({ whatData: { ...formData.whatData!, perspectives: list } });
                          }}
                          placeholder="(2) 用對應表導出一個讀者能獨立核對的具體事實"
                          className="p-1.5 rounded border border-emerald-300 text-[11px] bg-emerald-50/40"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-1">
                    若未建立借鏡視角，須老實註明（例：「已嘗試尋找借鏡視角，未找到」）
                  </label>
                  <input
                    value={formData.whatData?.mirrorPerspectiveTriedNote || ""}
                    onChange={(e) =>
                      patch({
                        whatData: {
                          ...formData.whatData!,
                          mirrorPerspectiveTriedNote: e.target.value,
                        },
                      })
                    }
                    placeholder="已嘗試尋找借鏡視角，未找到"
                    className="w-full p-1.5 rounded border border-slate-300 text-xs bg-white"
                  />
                </div>
              </div>

              {/* ===== v7：六個方向延伸（推深／推淺／推廣／推窄／翻譯／造）＋ 功能判準洞見檢查題 ===== */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <span className="font-bold text-slate-700 block">
                  六個方向延伸（v7 新增第 6 方向「造」）——每個方向附一道「拿掉這句就會答錯或做不出來」的功能判準題
                </span>
                <p className="text-[10px] text-slate-500">
                  「視角」是拿第二個具體對象完整貼合本概念；「翻譯」是結構不完全貼合，或把外部現象收進本知識點語言講；「造」是用本概念當零件，經一個邏輯沒有強迫的選擇，造出新的量／對象／操作（且若造出獨立卡，兩卡之間畫 <code className="font-mono">[衍生]</code> 與反向 <code className="font-mono">[前提]</code> 邊）。
                </p>
                <p className="text-[10px] text-slate-700 bg-indigo-50 border border-indigo-200 rounded px-2 py-1">
                  <b>v7 洞見檢查（功能判準，取代 v4 感覺判準）：</b>每一句延伸必須附一道「拿掉這句就會答錯或做不出來」的題；寫不出，就刪掉這句。
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    { key: "deeper", label: "1. 推深", hint: "奠基在什麼更底層知識？（開放方向，非重寫 WHY）" },
                    { key: "shallower", label: "2. 推淺", hint: "能推出什麼純邏輯後果？（不要求派上用場）" },
                    { key: "generalize", label: "3. 推廣", hint: "放寬條件／範疇會變成什麼？" },
                    { key: "specialize", label: "4. 推窄", hint: "收緊條件會成什麼特例？（挖不到可寫「從缺」）" },
                    { key: "translate", label: "5. 翻譯", hint: "把別的知識／現象，用本概念語言重講一次" },
                    { key: "construct", label: "6. 造（v7新增）", hint: "用此概念當零件，經邏輯未逼迫的選擇造出新量/對象/操作" },
                  ].map((d) => {
                    const extObj = formData.whatData?.extensions || {};
                    const qObj = extObj.questions || {};
                    const cd = extObj.constructDetails || {};
                    return (
                      <div
                        key={d.key}
                        className={`p-2.5 rounded-lg border space-y-1.5 ${
                          d.key === "construct" ? "bg-teal-50/50 border-teal-300 sm:col-span-2" : "bg-slate-50 border-slate-200"
                        }`}
                      >
                        <label className="text-[10px] font-bold text-slate-800 block">
                          {d.label} <span className="font-normal text-slate-500">· {d.hint}</span>
                        </label>
                        <textarea
                          rows={2}
                          value={(extObj as Record<string, any>)[d.key] || ""}
                          onChange={(e) =>
                            patch({
                              whatData: {
                                ...formData.whatData!,
                                extensions: { ...extObj, [d.key]: e.target.value },
                              },
                            })
                          }
                          placeholder={`${d.label}延伸內容…`}
                          className="w-full p-1.5 rounded border border-slate-300 text-xs bg-white"
                        />

                        {/* 若為「造」，顯示必寫的三件事 */}
                        {d.key === "construct" && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                            <input
                              value={cd.name || ""}
                              onChange={(e) =>
                                patch({
                                  whatData: {
                                    ...formData.whatData!,
                                    extensions: {
                                      ...extObj,
                                      constructDetails: { ...cd, name: e.target.value },
                                    },
                                  },
                                })
                              }
                              placeholder="造出的新量/對象名稱（例：方差 σ²）"
                              className="p-1.5 rounded border border-teal-300 text-[11px] bg-white font-semibold"
                            />
                            <input
                              value={cd.choice || ""}
                              onChange={(e) =>
                                patch({
                                  whatData: {
                                    ...formData.whatData!,
                                    extensions: {
                                      ...extObj,
                                      constructDetails: { ...cd, choice: e.target.value },
                                    },
                                  },
                                })
                              }
                              placeholder="① 選了什麼（邏輯沒逼你做的決定，例：選了「平方」）"
                              className="p-1.5 rounded border border-teal-300 text-[11px] bg-white"
                            />
                            <input
                              value={cd.alternative || ""}
                              onChange={(e) =>
                                patch({
                                  whatData: {
                                    ...formData.whatData!,
                                    extensions: {
                                      ...extObj,
                                      constructDetails: { ...cd, alternative: e.target.value },
                                    },
                                  },
                                })
                              }
                              placeholder="② 換一個選擇會怎樣（例：選「絕對值」不可微、中心變中位數）"
                              className="p-1.5 rounded border border-teal-300 text-[11px] bg-white"
                            />
                            <input
                              value={cd.linkBack || ""}
                              onChange={(e) =>
                                patch({
                                  whatData: {
                                    ...formData.whatData!,
                                    extensions: {
                                      ...extObj,
                                      constructDetails: { ...cd, linkBack: e.target.value },
                                    },
                                  },
                                })
                              }
                              placeholder="③ 連回對象（用可核對式子/推導說明與本對象關係，寫不出不收）"
                              className="p-1.5 rounded border border-teal-300 text-[11px] bg-white"
                            />
                          </div>
                        )}

                        {/* 功能判準題目 */}
                        <input
                          value={(qObj as Record<string, string | undefined>)[d.key] || ""}
                          onChange={(e) =>
                            patch({
                              whatData: {
                                ...formData.whatData!,
                                extensions: {
                                  ...extObj,
                                  questions: { ...qObj, [d.key]: e.target.value },
                                },
                              },
                            })
                          }
                          placeholder={`[功能判準題] 拿掉「${d.label}」這句就會答錯或做不出來的題：…`}
                          className="w-full p-1.5 rounded border border-indigo-300 bg-indigo-50/40 text-[11px]"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ===== WHY ===== */}
          {activeTab === "why" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-3 rounded-lg border border-slate-200">
                {(["confidenceBefore", "confidenceAfter"] as const).map((key) => (
                  <div key={key}>
                    <label className="font-bold text-slate-700 block mb-1">
                      {key === "confidenceBefore" ? "1. 撰寫前信心" : "4. 推導後信心"}
                    </label>
                    <div className="flex gap-1.5">
                      {[1, 2, 3, 4, 5].map((v) => (
                        <button
                          key={v}
                          onClick={() => patch({ whyData: { ...formData.whyData!, [key]: v } as any })}
                          className={`px-2.5 py-1 rounded font-bold ${
                            formData.whyData?.[key] === v
                              ? key === "confidenceBefore" ? "bg-blue-600 text-white" : "bg-emerald-600 text-white"
                              : "bg-white text-slate-700 border border-slate-300"
                          }`}
                        >
                          {v}★
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">2. 閉卷直覺草稿（不查資料）</label>
                <textarea
                  rows={3}
                  value={formData.whyData?.closedBookDraft || ""}
                  onChange={(e) => patch({ whyData: { ...formData.whyData!, closedBookDraft: e.target.value } })}
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">3. 完整嚴密推理（支援 LaTeX）</label>
                <textarea
                  rows={6}
                  value={formData.whyData?.fullReasoning || ""}
                  onChange={(e) => patch({ whyData: { ...formData.whyData!, fullReasoning: e.target.value } })}
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-xs leading-relaxed"
                />
                <div className="mt-1.5 p-2 bg-slate-50 rounded border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 flex items-center gap-1 mb-0.5">
                    <Sigma className="w-3 h-3" /> LaTeX 即時預覽
                  </span>
                  <MathText text={formData.whyData?.fullReasoning || ""} />
                </div>
                {/* v4：八點自我檢查＋符號綁定（WHY 正文與構造思路同一套規則） */}
                <div className="mt-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                  <FourPointCheckPanel
                    report={runFourPointCheck(formData.whyData?.fullReasoning, "whyFullReasoning")}
                  />
                </div>

                {/* v4：場／分布類物件的「形狀」三選一（存入卡片；避免在三個意義間無聲切換） */}
                <div className="p-2.5 bg-indigo-50/50 rounded-lg border border-indigo-200">
                  <p className="text-[11px] font-bold text-indigo-900 mb-1" style={{ fontFamily: UI }}>
                    若對象是場／分布類（充滿空間、每點有取值）：「形狀」一詞三選一，講清楚是哪個
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      ["not-applicable", "不適用", "本卡對象不是場／分布類"],
                      ["①", "① 分布範圍", "佔了多大一塊"],
                      ["②", "② 取值朝向", "某點矢量指向哪裡"],
                      ["③", "③ 幾個對象", "自由度計數"],
                    ].map(([v, label, hint]) => {
                      const cur = (formData.whyData as any)?.fieldShape || "not-applicable";
                      const on = cur === v;
                      return (
                        <button
                          key={v}
                          onClick={() => patch({ whyData: { ...formData.whyData!, fieldShape: v } as any })}
                          title={hint}
                          className={`text-[10px] px-2 py-1 rounded border font-semibold ${on ? "bg-indigo-600 text-white border-indigo-700" : "bg-white border-indigo-200 text-slate-700 hover:bg-indigo-50"}`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 雙視角 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                {(["perspective1", "perspective2"] as const).map((pk, idx) => (
                  <div key={pk} className="space-y-1.5">
                    <label className="font-bold text-slate-700 block">視角 {idx + 1}（失效模式需不同）</label>
                    <input
                      placeholder="視角名稱"
                      value={formData.whyData?.[pk]?.name || ""}
                      onChange={(e) => patch({
                        whyData: { ...formData.whyData!, [pk]: { ...(formData.whyData?.[pk] || { name: "", failureMode: "", content: "" }), name: e.target.value } } as any,
                      })}
                      className="w-full p-1.5 rounded border border-slate-300 text-xs"
                    />
                    <textarea
                      rows={2}
                      placeholder="內容"
                      value={formData.whyData?.[pk]?.content || ""}
                      onChange={(e) => patch({
                        whyData: { ...formData.whyData!, [pk]: { ...(formData.whyData?.[pk] || { name: "", failureMode: "", content: "" }), content: e.target.value } } as any,
                      })}
                      className="w-full p-1.5 rounded border border-slate-300 text-xs"
                    />
                    <input
                      placeholder="失效模式：什麼情況下這個視角會失靈？"
                      value={formData.whyData?.[pk]?.failureMode || ""}
                      onChange={(e) => patch({
                        whyData: { ...formData.whyData!, [pk]: { ...(formData.whyData?.[pk] || { name: "", failureMode: "", content: "" }), failureMode: e.target.value } } as any,
                      })}
                      className="w-full p-1.5 rounded border border-amber-300 bg-amber-50/40 text-xs"
                    />
                  </div>
                ))}
              </div>

              {/* 子目標 */}
              <div className="pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-700">子目標聲明</span>
                  <button
                    onClick={() => patch({
                      whyData: {
                        ...formData.whyData!,
                        subGoals: [...(formData.whyData?.subGoals || []), { id: `sg-${Date.now()}`, goal: "", requiredParts: [], whyNecessary: "", whySufficient: "" }],
                      },
                    })}
                    className="text-[11px] px-2 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold"
                  >
                    + 新增子目標
                  </button>
                </div>
                <div className="space-y-2">
                  {formData.whyData?.subGoals?.map((sg, i) => (
                    <div key={i} className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
                      <div className="flex gap-2">
                        <input
                          placeholder="要證什麼？"
                          value={sg.goal}
                          onChange={(e) => {
                            const list = [...formData.whyData!.subGoals!];
                            list[i] = { ...list[i], goal: e.target.value };
                            patch({ whyData: { ...formData.whyData!, subGoals: list } });
                          }}
                          className="flex-1 p-1.5 rounded border border-slate-300 text-xs font-semibold bg-white"
                        />
                        <button
                          onClick={() => patch({ whyData: { ...formData.whyData!, subGoals: formData.whyData!.subGoals!.filter((_, x) => x !== i) } })}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          placeholder="為什麼必要？"
                          value={sg.whyNecessary}
                          onChange={(e) => {
                            const list = [...formData.whyData!.subGoals!];
                            list[i] = { ...list[i], whyNecessary: e.target.value };
                            patch({ whyData: { ...formData.whyData!, subGoals: list } });
                          }}
                          className="p-1.5 rounded border border-emerald-300 bg-white text-xs"
                        />
                        <input
                          placeholder="為什麼合起來足夠？"
                          value={sg.whySufficient}
                          onChange={(e) => {
                            const list = [...formData.whyData!.subGoals!];
                            list[i] = { ...list[i], whySufficient: e.target.value };
                            patch({ whyData: { ...formData.whyData!, subGoals: list } });
                          }}
                          className="p-1.5 rounded border border-blue-300 bg-white text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 假設鎖定 */}
              <div className="pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-700 flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5 text-amber-600" /> 假設鎖定清單
                  </span>
                  <button
                    onClick={() => patch({
                      assumptions: [...(formData.assumptions || []), { id: `a-${Date.now()}`, name: "", status: "locked", description: "", kind: "situation" } as any],
                    })}
                    className="text-[11px] px-2 py-1 rounded bg-amber-50 text-amber-800 hover:bg-amber-100 font-semibold"
                  >
                    + 新增假設
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 mb-1.5">
                  只收「這個具體情境／思想實驗設定了什麼條件」（一次性設定）。「這個技巧通常在什麼範圍成立」（如訊號需絕對可積）屬於適用範圍，請標為「適用範圍」並移到 HOW 的 CHECK／WHY 前提說明。
                </p>
                <div className="space-y-1.5">
                  {formData.assumptions?.map((a, i) => (
                    <div key={i} className="p-2 bg-amber-50/40 rounded-lg border border-amber-200 space-y-1.5">
                      <div className="flex gap-2">
                        <select
                          value={(a as any).kind || "situation"}
                          onChange={(e) => {
                            const list = [...formData.assumptions!];
                            list[i] = { ...list[i], kind: e.target.value } as any;
                            patch({ assumptions: list });
                          }}
                          className="text-[10px] p-1 rounded border border-amber-300 bg-white font-semibold flex-shrink-0"
                          title="一次性情境設定 vs 適用範圍前提"
                        >
                          <option value="situation">一次性設定</option>
                          <option value="scope">適用範圍（應移出）</option>
                        </select>
                        <input
                          placeholder="假設名稱"
                          value={a.name}
                          onChange={(e) => {
                            const list = [...formData.assumptions!];
                            list[i] = { ...list[i], name: e.target.value };
                            patch({ assumptions: list });
                          }}
                          className="w-44 p-1 rounded border border-amber-300 font-semibold text-xs bg-white"
                        />
                        <input
                          placeholder="邊界說明"
                          value={a.description}
                          onChange={(e) => {
                            const list = [...formData.assumptions!];
                            list[i] = { ...list[i], description: e.target.value };
                            patch({ assumptions: list });
                          }}
                          className="flex-1 p-1 rounded border border-amber-300 text-xs bg-white"
                        />
                        <button
                          onClick={() => patch({ assumptions: formData.assumptions!.filter((_, x) => x !== i) })}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      {(a as any).kind === "scope" && (
                        <p className="text-[10px] text-amber-800 bg-amber-100/60 rounded px-2 py-1">
                          此條屬於適用範圍前提：請搬到 HOW 的 CHECK（看到___→檢查___）或 WHY 的前提說明，不要留在假設鎖定清單。
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* v5：直覺陷阱——以【追問·直覺陷阱】格式呈現；讀者先預測「我大概會怎麼誤會」再看正確理解。
                  不是 HOW·CHECK（何時失效／可用）、不是 [警示]、不是堵塞感協議（標註遺漏）。標籤共用 ≥3 次門檻。 */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700 flex items-center gap-1">
                    【追問·直覺陷阱】推導正確、但直覺容易誤判成別的東西
                  </span>
                  <button
                    onClick={() => patch({
                      intuitionTraps: [
                        ...(formData.intuitionTraps || []),
                        { id: `it-${Date.now()}`, description: "", whyMisleading: "", correctUnderstanding: "", passed: false },
                      ],
                    })}
                    className="text-[11px] px-2 py-1 rounded bg-purple-50 text-purple-700 hover:bg-purple-100 font-semibold"
                  >
                    + 新增直覺陷阱
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">
                  跟 HOW·CHECK 不同：CHECK 問「這技巧什麼時候失效／能用」；直覺陷阱問「這技巧本身哪裡違反直覺、容易被腦補成錯的東西」。例：負頻率 −ω 不是數學假象，是複平面反向旋轉的向量。
                </p>
                {formData.intuitionTraps?.map((it, i) => (
                  <div key={it.id || i} className="p-2.5 bg-purple-50/50 rounded-lg border border-purple-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold text-purple-900">問題固定：「常見的直覺誤判是什麼？」→ 讀者先想 →（答案）</span>
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1 text-[10px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!it.passed}
                            onChange={(e) => {
                              const list = [...formData.intuitionTraps!];
                              list[i] = { ...list[i], passed: e.target.checked };
                              patch({ intuitionTraps: list });
                            }}
                          />
                          <span className={it.passed ? "text-emerald-700 font-bold" : "text-amber-700"}>{it.passed ? "[已推出]" : "尚未推出"}</span>
                        </label>
                        <button
                          onClick={() => patch({ intuitionTraps: formData.intuitionTraps!.filter((_, x) => x !== i) })}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <input
                      value={it.description}
                      onChange={(e) => { const list = [...formData.intuitionTraps!]; list[i] = { ...list[i], description: e.target.value }; patch({ intuitionTraps: list }); }}
                      placeholder="常見誤判：大家通常會把它誤會成…"
                      className="w-full p-1.5 rounded border border-purple-300 text-xs bg-white"
                    />
                    <input
                      value={it.whyMisleading}
                      onChange={(e) => { const list = [...formData.intuitionTraps!]; list[i] = { ...list[i], whyMisleading: e.target.value }; patch({ intuitionTraps: list }); }}
                      placeholder="錯在哪裡：為什麼直覺會這樣走偏"
                      className="w-full p-1.5 rounded border border-purple-300 text-xs bg-white"
                    />
                    <textarea
                      rows={2}
                      value={it.correctUnderstanding}
                      onChange={(e) => { const list = [...formData.intuitionTraps!]; list[i] = { ...list[i], correctUnderstanding: e.target.value }; patch({ intuitionTraps: list }); }}
                      placeholder="正確理解（支援 LaTeX）"
                      className="w-full p-1.5 rounded border border-purple-300 text-xs bg-white"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ===== APPLY / HOW（CHECK 橫跨性前置關卡＋分支（可巢狀、引用 WHAT.讀法）＋CAN 下游解鎖） ===== */}
          {activeTab === "how" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-700">
                <span>
                  v10 <b>APPLY</b> 包含「CHECK（← 失效模式）」、「分支（──→ 引用 WHAT.讀法）」與「CAN（← 方法型探究輸出條目）」。
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const pid = paperRecords.find((p) => p.field === "apply")?.id;
                    if (pid) handleNavigatePaper(pid);
                  }}
                  className="rounded border border-slate-400 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-900 hover:bg-slate-100"
                >
                  前往 APPLY 欄位紙（含失效模式托盤與讀法引用）→
                </button>
              </div>
              <div className="flex items-center justify-between bg-slate-50 p-3 rounded-lg border border-slate-200">
                <span className="font-bold text-slate-700">
                  編譯狀態：
                  <span className={`ml-2 px-2 py-0.5 rounded font-mono ${formData.howData?.status === "compiled" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                    {formData.howData?.status === "compiled" ? "✓展" : "⋯ 未編譯"}
                  </span>
                </span>
                <div className="flex gap-2">
                  <button onClick={() => onExpansionTest(formData)} className="px-3 py-1 rounded bg-blue-600 text-white text-xs font-medium">
                    HOW 閉卷重推／追問測試
                  </button>
                  <button
                    onClick={() => patchHow({ status: formData.howData?.status === "compiled" ? "uncompiled" : "compiled" })}
                    className="px-2.5 py-1 rounded border border-slate-300 bg-white text-xs"
                  >
                    切換
                  </button>
                </div>
              </div>

              {/* v5: WHY 視角失效模式 → HOW CHECK 映射（原 WHEN 檢查映射） */}
              {(formData.whyData?.perspective1 || formData.whyData?.perspective2) && (
                <div className="p-3 bg-indigo-50 rounded-lg border border-indigo-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-indigo-900 flex items-center gap-1">
                      <AlertCircle className="w-4 h-4" /> WHY 視角失效模式映射
                    </span>
                    <span className="text-[10px] text-indigo-700">每個失效模式必須有對應的 HOW CHECK（橫跨性或區域性）</span>
                  </div>
                  {[formData.whyData?.perspective1, formData.whyData?.perspective2].map((p, i) => {
                    if (!p?.failureMode) return null;
                    const mappedCheck = collectHowChecks(formData).find(t =>
                      (t.cue || "").includes(p.name) || (t.check || "").includes(p.name) || (t.check || "").includes("失效")
                    );
                    return (
                      <div key={i} className={`p-2 rounded border ${mappedCheck ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300'}`}>
                        <div className="flex items-start gap-2">
                          <span className={`text-xs font-bold ${mappedCheck ? 'text-emerald-700' : 'text-amber-700'}`}>
                            視角 {i+1}: {p.name}
                          </span>
                          {mappedCheck ? (
                            <CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-1">
                          <span className="font-semibold">失效模式：</span>{p.failureMode}
                        </div>
                        {mappedCheck ? (
                          <div className="text-[10px] text-emerald-700 mt-1">
                            ✓ 已有 HOW CHECK：「{mappedCheck.cue}」→「{mappedCheck.check}」
                          </div>
                        ) : (
                          <button
                            onClick={() => patchHow({
                              checks: [...(formData.howData?.checks || []), {
                                id: `chk-${Date.now()}`,
                                cue: `在 ${p.name} 視角下`,
                                check: `檢查是否遇到：${p.failureMode}`,
                                keywords: [p.name, "失效模式"]
                              }]
                            })}
                            className="mt-1 text-[10px] px-2 py-0.5 rounded bg-amber-600 text-white hover:bg-amber-700"
                          >
                            + 建立 CHECK 檢查項
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* v5：CHECK · 橫跨性前置關卡 */}
              <div className="p-3 bg-indigo-50/40 rounded-lg border border-indigo-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-900 flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4" /> CHECK · 橫跨性前置關卡（看到 ___ → 檢查 ___）
                  </span>
                  <button
                    onClick={() => patchHow({
                      checks: [...(formData.howData?.checks || []), { id: `chk-${Date.now()}`, cue: "", check: "", keywords: [] }],
                    })}
                    className="text-[11px] px-2 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold"
                  >
                    + 新增檢查項
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">
                  橫跨整個程序、不限單一分支的把關寫這層（v5 起 WHEN·警示併入這裡）；只在某個分支內要查的，寫進該分支的「區域性 CHECK」。不要抽象套話（如『在高維時注意』）。
                </p>
                {(formData.howData?.checks || []).length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic">無橫跨性檢查項</p>
                ) : (formData.howData!.checks || []).map((t, i) => (
                  <div key={t.id || i} className="p-2.5 bg-white rounded-lg border border-indigo-200 space-y-2">
                    <div className="flex gap-2 items-center">
                      <span className="font-bold text-blue-700 w-12 text-[11px]">看到</span>
                      <input
                        value={t.cue}
                        onChange={(e) => {
                          const list = [...(formData.howData!.checks || [])];
                          list[i] = { ...list[i], cue: e.target.value };
                          patchHow({ checks: list });
                        }}
                        className="flex-1 p-1.5 rounded border border-slate-300 text-xs bg-white"
                        placeholder="具體關鍵詞，例：「催化劑」"
                      />
                      <button
                        onClick={() => patchHow({ checks: (formData.howData!.checks || []).filter((_, x) => x !== i) })}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex gap-2 items-center">
                      <span className="font-bold text-amber-700 w-12 text-[11px]">→變換</span>
                      <input
                        value={t.twoStageTransform || ""}
                        onChange={(e) => {
                          const list = [...(formData.howData!.checks || [])];
                          list[i] = { ...list[i], twoStageTransform: e.target.value };
                          patchHow({ checks: list });
                        }}
                        className="flex-1 p-1.5 rounded border border-amber-300 text-xs bg-amber-50/30"
                        placeholder="兩段式變換／識別動作（選填：看到原始情境X → 先做變換變成能判斷的Y）"
                      />
                    </div>
                    <div className="flex gap-2 items-center">
                      <span className="font-bold text-emerald-700 w-12 text-[11px]">→檢查</span>
                      <input
                        value={t.check}
                        onChange={(e) => {
                          const list = [...(formData.howData!.checks || [])];
                          list[i] = { ...list[i], check: e.target.value };
                          patchHow({ checks: list });
                        }}
                        className="flex-1 p-1.5 rounded border border-slate-300 text-xs bg-white"
                        placeholder="例：$K$ 是否改變（絕對不變）"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="flex gap-2 items-center">
                        <span className="font-bold text-slate-500 w-12 text-[11px]">關鍵詞</span>
                        <input
                          value={(t.keywords || []).join(", ")}
                          onChange={(e) => {
                            const list = [...(formData.howData!.checks || [])];
                            list[i] = { ...list[i], keywords: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) };
                            patchHow({ checks: list });
                          }}
                          className="flex-1 p-1.5 rounded border border-slate-300 text-xs bg-white"
                          placeholder="逗號分隔"
                        />
                      </div>
                      <div className="flex gap-2 items-center">
                        <span className="font-bold text-indigo-700 w-12 text-[11px]">來源</span>
                        <input
                          value={t.source || ""}
                          onChange={(e) => {
                            const list = [...(formData.howData!.checks || [])];
                            list[i] = { ...list[i], source: e.target.value };
                            patchHow({ checks: list });
                          }}
                          className="flex-1 p-1.5 rounded border border-indigo-300 text-xs font-mono bg-indigo-50/30"
                          placeholder="例：[源:定義] 或 [源:WHY-視角1]"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* v5：分支（可巢狀，含區域性 CHECK） */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">分支（可巢狀，含區域性 CHECK）</span>
                  <button
                    onClick={() => patchHow({ branches: addBranchDeep(formData.howData?.branches, { id: `b-${Date.now()}`, title: "", action: "", isCompiled: false }) })}
                    className="text-[11px] px-2 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold"
                  >
                    + 新增分支
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">
                  先過上面的 CHECK 關卡再進分支執行。分支可再開子分支（例：「算擾動瞬間的 $Q$」之下，加濃度／加壓／升溫各走一支）；只在某一支內要查的事，寫該分支的區域性 CHECK。
                </p>
                {(formData.howData?.branches || []).length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic">尚未填寫分支</p>
                ) : (
                  <div className="space-y-2">
                    {(formData.howData?.branches || []).map((b, i) => renderBranchEditor(b, `${i + 1}`, 0))}
                  </div>
                )}
              </div>

              {/* v5：CAN · 下游解鎖（原 WHEN·可用併入） */}
              <div className="pt-3 border-t border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-700 flex items-center gap-1">
                    <KeyRound className="w-4 h-4 text-emerald-600" />
                    CAN · 下游解鎖（看到 ___ → 就能做 ___）
                  </span>
                  <button
                    onClick={() =>
                      patchHow({
                        can: [
                          ...(formData.howData?.can || []),
                          { id: `can-${Date.now()}`, trigger: "", capability: "" },
                        ],
                      })
                    }
                    className="text-[11px] px-2 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-semibold"
                  >
                    + 新增解鎖
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 italic mb-2">
                  僅通用技巧型才寫（一次性證明型通常為空，不強制填）；HOW 編譯（✓展）後這些能力才真正解鎖。
                </p>
                {(formData.howData?.can || []).map((en, i) => (
                  <div key={en.id || i} className="p-2.5 bg-emerald-50/60 rounded-lg border border-emerald-200 space-y-2 mb-2">
                    <div className="flex gap-2 items-center">
                      <span className="font-bold text-indigo-700 w-12 text-[11px]">看到</span>
                      <input
                        value={en.trigger}
                        onChange={(e) => {
                          const list = [...(formData.howData!.can || [])];
                          list[i] = { ...list[i], trigger: e.target.value };
                          patchHow({ can: list });
                        }}
                        className="flex-1 p-1.5 rounded border border-slate-300 text-xs bg-white"
                        placeholder="例：看到線性時不變系統的微分方程"
                      />
                      <button
                        onClick={() =>
                          patchHow({
                            can: (formData.howData!.can || []).filter((_, x) => x !== i),
                          })
                        }
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex gap-2 items-center">
                      <span className="font-bold text-emerald-700 w-12 text-[11px]">→就能做</span>
                      <input
                        value={en.capability}
                        onChange={(e) => {
                          const list = [...(formData.howData!.can || [])];
                          list[i] = { ...list[i], capability: e.target.value };
                          patchHow({ can: list });
                        }}
                        className="flex-1 p-1.5 rounded border border-slate-300 text-xs bg-white"
                        placeholder="例：就能把微分運算轉換為頻域代數相乘"
                      />
                    </div>
                    <div className="flex gap-2 items-center">
                      <span className="font-bold text-indigo-700 w-12 text-[11px]">來源</span>
                      <input
                        value={en.source || ""}
                        onChange={(e) => {
                          const list = [...(formData.howData!.can || [])];
                          list[i] = { ...list[i], source: e.target.value };
                          patchHow({ can: list });
                        }}
                        className="flex-1 p-1.5 rounded border border-indigo-300 text-xs font-mono bg-white"
                        placeholder="例：[源:WHY-推導②] 或 [源:WHAT-延伸-造]"
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* v5：邊界約束（原 WHEN·boundaryNotes 併入） */}
              <div className="pt-2 border-t border-slate-200">
                <label className="font-bold text-slate-700 block mb-1">邊界約束（程序邊界外的情形怎麼處理）</label>
                <input
                  value={formData.howData?.boundaryNotes || ""}
                  onChange={(e) => patchHow({ boundaryNotes: e.target.value })}
                  className="w-full p-2 rounded-lg border border-slate-300 text-xs"
                  placeholder="例：當熱庫熱容有限時，熱源溫度會隨排熱變化，需改用微分積分平均溫度。"
                />
              </div>
            </div>
          )}

          {/* ===== ORIGIN ===== */}
          {activeTab === "origin" && (
            <div className="space-y-3">
              <div className="bg-amber-50/60 p-3 rounded-lg border border-amber-200">
                <label className="font-bold text-amber-900 block mb-1.5">
                  ↯ 當初是哪個問題／矛盾逼出了這個概念？
                </label>
                <textarea
                  rows={5}
                  value={formData.originData?.conflict || ""}
                  onChange={(e) => patch({ originData: { ...formData.originData!, conflict: e.target.value } })}
                  className="w-full p-2.5 rounded-lg border border-amber-300 text-xs leading-relaxed bg-white"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">歷史脈絡</label>
                <input
                  value={formData.originData?.historicalContext || ""}
                  onChange={(e) => patch({ originData: { ...formData.originData!, historicalContext: e.target.value } })}
                  className="w-full p-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>
            </div>
          )}

          {/* ===== 認識論 ===== */}
          {activeTab === "epistemology" && (
            <div className="space-y-3">
              <div className="bg-blue-50 p-3 rounded-lg border border-blue-200 text-blue-900 text-[11px] leading-relaxed">
                <b>⊢證</b> 邏輯必然演繹 · <b>⊢歸</b> 經驗歸納 · <b>⊢近</b> 框架近似（嚴禁當成 ⊢證）· <b>⊢約</b> 定義約定 · <b>⊢公設</b> 不可內部證明的基石
              </div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700">核心聲明</span>
                <button
                  onClick={() => patch({ claims: [...(formData.claims || []), { id: `c-${Date.now()}`, text: "", epistemicMark: "⊢證" }] })}
                  className="text-[11px] px-2 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold"
                >
                  + 新增聲明
                </button>
              </div>
              {formData.claims?.map((c, i) => (
                <div key={i} className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 flex gap-2">
                  <select
                    value={c.epistemicMark}
                    onChange={(e) => {
                      const list = [...formData.claims!];
                      list[i] = { ...list[i], epistemicMark: e.target.value as any };
                      patch({ claims: list });
                    }}
                    className="font-mono font-bold text-xs p-1.5 rounded border border-slate-300 bg-white h-fit"
                  >
                    {["⊢證", "⊢歸", "⊢近", "⊢約", "⊢公設"].map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                  <textarea
                    rows={2}
                    value={c.text}
                    onChange={(e) => {
                      const list = [...formData.claims!];
                      list[i] = { ...list[i], text: e.target.value };
                      patch({ claims: list });
                    }}
                    className="flex-1 p-1.5 rounded border border-slate-300 text-xs bg-white"
                    placeholder="聲明內容（支援 LaTeX）"
                  />
                  <input
                    value={c.frameworkNote || ""}
                    onChange={(e) => {
                      const list = [...formData.claims!];
                      list[i] = { ...list[i], frameworkNote: e.target.value };
                      patch({ claims: list });
                    }}
                    className="w-36 p-1.5 rounded border border-slate-300 text-xs bg-white h-fit"
                    placeholder="框架備註"
                  />
                  <button
                    onClick={() => patch({ claims: formData.claims!.filter((_, x) => x !== i) })}
                    className="text-slate-400 hover:text-rose-600 h-fit"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* ===== 診斷 Bloom × SOLO ===== */}
          {activeTab === "diagnostics" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <h4 className="font-bold text-slate-800 mb-1">Bloom · 單點認知深度</h4>
                <p className="text-[10px] text-slate-500 mb-2">你對這一個概念鑽多深</p>
                <div className="space-y-1">
                  {["記憶", "理解", "應用", "分析", "評鑑", "創造"].map((lv) => (
                    <button
                      key={lv}
                      onClick={() => patch({ bloomLevel: lv })}
                      className={`w-full text-left px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                        formData.bloomLevel === lv
                          ? "bg-emerald-600 text-white border-emerald-700"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {lv}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="font-bold text-slate-800 mb-2">SOLO · 知識網整合度</h4>
                <SoloAssessmentPanel
                  cardId={formData.id}
                  soloLevel={formData.soloLevel}
                  soloData={formData.soloData}
                  bloomLevel={formData.bloomLevel}
                  editable
                  onChange={(level, data) => patch({ soloLevel: level, soloData: data })}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
