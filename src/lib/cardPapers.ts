/**
 * v10 knowledge system & paper data model.
 *
 * 知識系統（＝一個主題，指一項知識）
 * ├─ 卡頭（目錄：紙號｜欄位｜備註、省略說明、〔未建〕引用）
 * ├─ 情境（系統情境）
 * ├─ 探究（可有多個，平等）
 * │    ├─ 引用情境 ─────→ 系統情境 ｜ 某個知識點
 * │    ├─ 推演與思路
 * │    ├─ 整理（選填）
 * │    ├─ 輸出（開頭一段〔回到情境，不被引用〕＋ 條目〔可多條；地位標籤、失效模式〕）
 * │    └─ 過程日誌
 * ├─ WHAT（知識點、讀法、視角）
 * ├─ APPLY（CHECK、分支、CAN）
 * └─ 診斷標籤（Bloom、SOLO）
 *
 * Legacy v7/v8/v9 fields on the underlying card object are retained on migration
 * so older readers, exports, and audit tooling stay compatible.
 */

export type CardPaperField =
  | "card-head"
  | "system-situation"
  | "inquiry-context-ref"
  | "inquiry-reasoning"
  | "inquiry-organization"
  | "inquiry-output"
  | "inquiry-process-log"
  | "what"
  | "apply"
  | "diagnostic";

export const ALL_CARD_PAPER_FIELDS: readonly CardPaperField[] = [
  "card-head",
  "system-situation",
  "inquiry-context-ref",
  "inquiry-reasoning",
  "inquiry-organization",
  "inquiry-output",
  "inquiry-process-log",
  "what",
  "apply",
  "diagnostic",
] as const;

export const CARD_PAPER_FIELD_LABELS: Record<CardPaperField, string> = {
  "card-head": "卡頭",
  "system-situation": "情境（系統情境）",
  "inquiry-context-ref": "引用情境",
  "inquiry-reasoning": "推演與思路",
  "inquiry-organization": "整理（選填）",
  "inquiry-output": "輸出",
  "inquiry-process-log": "過程日誌",
  what: "WHAT",
  apply: "APPLY",
  diagnostic: "診斷標籤",
};

export const STATUS_TAG_OPTIONS = [
  "[地位:證明]",
  "[地位:歸納]",
  "[地位:近似]",
  "[地位:約定]",
  "[地位:公設]",
  "[地位:待標註]",
] as const;

export const DEFAULT_STATUS_TAG = "[地位:待標註]";

export const INQUIRY_LOG_TYPES = [
  "[增量]",
  "[框架衝突]",
  "[同session矛盾]",
  "[未編譯]",
] as const;

export const OMITTABLE_FIELD_OPTIONS = [
  "情境（系統情境）",
  "探究 · 整理（選填）",
  "探究 · 過程日誌",
  "WHAT.知識點",
  "WHAT.讀法",
  "WHAT.視角",
  "APPLY.CHECK",
  "APPLY.分支",
  "APPLY.CAN",
  "診斷標籤",
] as const;

/** Reference back to a specific citable output entry (never the opening paragraph). */
export interface OutputEntryRef {
  inquiryId: string;
  entryId: string;
}

/** 探究.引用情境 ─────→ 系統情境 ｜ 某個知識點 */
export interface InquiryContextRef {
  kind: "system-situation" | "knowledge-point";
  /** Required when kind === "knowledge-point": points to WHAT.知識點 id. */
  knowledgePointId?: string;
  /** Optional framing note / angle when referencing the situation or knowledge point. */
  note?: string;
}

export interface InquiryStep {
  id: string;
  kind: "thinking" | "derivation";
  content: string;
  /** How this step follows the preceding thought/derivation; absent on the first step. */
  connectionToPrevious?: string;
}

/** Single citable item inside 探究.輸出.條目. */
export interface InquiryOutputEntry {
  id: string;
  title?: string;
  content: string;
  /** 地位標籤（例如 [地位:證明]、[地位:歸納]、[地位:近似]、[地位:約定]、[地位:公設]） */
  statusTag: string;
  /** Optional framework qualification for 近似 / 公設 status tags. */
  statusNote?: string;
  /** 失效模式（可收入 APPLY.CHECK） */
  failureMode: string;
}

/** 探究.輸出 = 開頭一段（回到情境，不被引用）＋ 條目（可多條） */
export interface InquiryOutput {
  /** 開頭一段（回到情境，不被引用） */
  opening: string;
  /** 條目（可多條；每條附地位標籤與失效模式） */
  entries: InquiryOutputEntry[];
}

/** 探究.過程日誌條目（只增不改，附時間戳） */
export interface InquiryProcessLogEntry {
  id: string;
  logType: string;
  title: string;
  oldContent?: string;
  newContent?: string;
  explanation?: string;
  createdAt: string;
}

/** 探究（可有多個，平等） */
export interface InquiryGroup {
  id: string;
  title: string;
  /** 引用情境 ─────→ 系統情境 ｜ 某個知識點 */
  contextRef: InquiryContextRef;
  /** 方法型探究：勾選後，本探究的輸出條目可收入 APPLY */
  isMethodInquiry: boolean;
  /** Alternating 思路 → 推演 → 思路 → 推演… sequence. */
  steps: InquiryStep[];
  /** 整理（選填） */
  organization: string;
  /** 輸出（開頭一段不被引用 ＋ 可引用條目） */
  output: InquiryOutput;
  /** 本探究的過程日誌 */
  processLogs: InquiryProcessLogEntry[];
  /** Preserved v9「回收」text if present during migration (never silently dropped). */
  legacyRecovery?: string;
}

/** WHAT.知識點條目（← 探究.輸出條目，探究引用系統情境且作者選擇收） */
export interface KnowledgePointItem {
  id: string;
  title: string;
  content: string;
  statusTag?: string;
  statusNote?: string;
  sourceRef?: OutputEntryRef;
}

/** 跨系統引用目標類型：嚴格限定別的系統的 讀法 ｜ 視角 ｜ 輸出條目 */
export type CrossSystemRefTargetKind = "reading" | "perspective" | "output-entry";

export const CROSS_SYSTEM_TARGET_KIND_LABELS: Record<CrossSystemRefTargetKind, string> = {
  reading: "讀法",
  perspective: "視角",
  "output-entry": "輸出條目",
};

export interface CrossSystemRef {
  id: string;
  /** Source field inside THIS knowledge system（任何欄位） */
  sourceField: CardPaperField;
  /** Required when sourceField is an inquiry-* field */
  sourceInquiryId?: string;
  /** Optional finer sub-slot inside the source field (e.g. 知識點 / 讀法 / 分支 / 條目 1) */
  sourceSubSlot?: string;
  /** Strictly 讀法 | 視角 | 輸出條目 */
  targetKind: CrossSystemRefTargetKind;
  /** "linked" points to an existing system item; "unbuilt" is a 〔未建〕引用 listed on 卡頭 */
  state: "linked" | "unbuilt";
  /** Target knowledge system ID (must differ from current card ID when linked) */
  targetSystemId?: string;
  /** Target system title (required for 〔未建〕, cached label when linked) */
  targetSystemTitle: string;
  /** Target inquiry ID when targetKind === "output-entry" */
  targetInquiryId?: string;
  /** Target reading.id | perspective.id | outputEntry.id */
  targetItemId?: string;
  /** Target item display label */
  targetItemLabel: string;
  /** Optional citation rationale / note */
  note?: string;
}

export interface CardPaperRecord {
  id: string;
  /** Re-numbered in display order; stable identity is `id`, not this sequence number. */
  number: number;
  field: CardPaperField;
  inquiryId?: string;
  /** Logical pointer to the field content stored on this knowledge system. */
  contentRef: string;
  /** Optional card-head directory note for this field instance. */
  note?: string;
}

export interface RouteActionResult<T = Record<string, any>> {
  ok: boolean;
  reason?: string;
  patch?: T;
  createdId?: string;
  alreadyRouted?: boolean;
}

export interface OutputEntryRoutesSummary {
  knowledgePointIds: string[];
  readingIds: string[];
  perspectiveIds: string[];
  branchIds: string[];
  canIds: string[];
  checkIds: string[];
}

export interface SystemRouteWarning {
  code:
    | "missing-context-kp"
    | "kp-requires-system-situation"
    | "reading-requires-kp-context"
    | "perspective-requires-kp-context"
    | "apply-requires-method-inquiry"
    | "check-requires-failure-mode"
    | "dangling-source-entry"
    | "dangling-branch-reading"
    | "self-cross-system-ref";
  message: string;
  inquiryId?: string;
  entryId?: string;
  itemId?: string;
}

export interface CitableTargetOption {
  kind: CrossSystemRefTargetKind;
  systemId: string;
  systemTitle: string;
  itemId: string;
  inquiryId?: string;
  inquiryTitle?: string;
  label: string;
  preview: string;
  statusTag?: string;
  failureMode?: string;
}

export interface ResolvedCrossSystemRef {
  ref: CrossSystemRef;
  status: "resolved" | "unbuilt" | "missing-system" | "missing-item" | "invalid-self";
  systemTitle: string;
  itemLabel: string;
  inquiryTitle?: string;
  previewText?: string;
  statusTag?: string;
  statusNote?: string;
  failureMode?: string;
}

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function formatPaperNumber(number: number): string {
  return `P${String(number).padStart(2, "0")}`;
}

export function formatStatusTag(statusTag?: string, statusNote?: string): string {
  const tag = (statusTag || DEFAULT_STATUS_TAG).trim() || DEFAULT_STATUS_TAG;
  const note = (statusNote || "").trim();
  if (!note) return tag;
  if (tag === "[地位:近似]") return `[地位:近似於${note}]`;
  if (tag === "[地位:公設]") return `[地位:公設(${note})]`;
  if (tag.startsWith("[") && tag.endsWith("]")) return `${tag.slice(0, -1)}（${note}）]`;
  return `${tag}（${note}）`;
}

export function createEmptyOutputEntry(
  id = makeUid("out"),
  overrides: Partial<InquiryOutputEntry> = {},
): InquiryOutputEntry {
  return {
    id,
    title: "",
    content: "",
    statusTag: DEFAULT_STATUS_TAG,
    failureMode: "",
    ...overrides,
  };
}

export function createEmptyInquiry(
  index: number,
  id = makeUid("inquiry"),
  options: {
    contextRef?: Partial<InquiryContextRef>;
    isMethodInquiry?: boolean;
    title?: string;
  } = {},
): InquiryGroup {
  const kind = options.contextRef?.kind === "knowledge-point" ? "knowledge-point" : "system-situation";
  return {
    id,
    title: options.title?.trim() || `探究 ${index}`,
    contextRef: {
      kind,
      ...(kind === "knowledge-point" && options.contextRef?.knowledgePointId
        ? { knowledgePointId: options.contextRef.knowledgePointId }
        : {}),
      note: typeof options.contextRef?.note === "string" ? options.contextRef.note : "",
    },
    isMethodInquiry: Boolean(options.isMethodInquiry),
    steps: [{ id: `${id}-step-1`, kind: "thinking", content: "" }],
    organization: "",
    output: { opening: "", entries: [] },
    processLogs: [],
  };
}

export function createInquiryProcessLog(
  data: Partial<InquiryProcessLogEntry> & { title: string },
): InquiryProcessLogEntry {
  return {
    id: data.id || makeUid("ilog"),
    logType: normalizeInquiryLogType(data.logType || "[增量]"),
    title: data.title,
    ...(data.oldContent ? { oldContent: data.oldContent } : {}),
    ...(data.newContent ? { newContent: data.newContent } : {}),
    ...(data.explanation ? { explanation: data.explanation } : {}),
    createdAt: data.createdAt || new Date().toISOString(),
  };
}

function normalizeInquiryLogType(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  switch (text) {
    case "⟲":
    case "增量":
    case "[增量]":
      return "[增量]";
    case "⚡":
    case "框架衝突":
    case "[框架衝突]":
      return "[框架衝突]";
    case "⇹":
    case "同session矛盾":
    case "[同session矛盾]":
      return "[同session矛盾]";
    case "⋯":
    case "未編譯":
    case "[未編譯]":
      return "[未編譯]";
    default:
      return text || "[增量]";
  }
}

function formatPlan(plan: any): string {
  if (!plan) return "";
  const parts: string[] = [];
  const steps = Array.isArray(plan.steps) ? plan.steps : [];
  if (steps.length) {
    parts.push(
      `舊版計畫（v8）：\n${steps
        .map(
          (step: any, i: number) =>
            `${i + 1}. ${step?.label || "步驟"}${step?.rationale ? `：${step.rationale}` : ""}`,
        )
        .join("\n")}`,
    );
  }
  if (plan.ranges) parts.push(`舊版範圍註記：\n${plan.ranges}`);
  return parts.join("\n\n");
}

function formatCandidate(candidate: any): string {
  if (!candidate) return "";
  const labels: Array<[string, unknown]> = [
    ["要求", candidate.requirement],
    ["候選形式", candidate.candidateForm],
    ["選擇動機", candidate.motivation],
    ["擴展方案", candidate.expansion],
    ["超出範圍", candidate.expansionOutOfScope],
  ];
  const parts = labels
    .filter(([, value]) => typeof value === "string" && value.trim())
    .map(([label, value]) => `${label}：\n${String(value)}`);
  return parts.length ? `舊版候選與構造記錄（v8）：\n${parts.join("\n\n")}` : "";
}

/** Extract system-level 情境 text from a legacy v7/v8 card without deleting old fields. */
export function extractLegacySystemSituation(card: Record<string, any>): string {
  const background = card.backgroundData || {};
  const parts = [
    card.backgroundDescription ? `背景脈絡（v8）：\n${card.backgroundDescription}` : "",
    background.situation ? `情境：\n${background.situation}` : "",
    background.preciseObject ? `精確對象：\n${background.preciseObject}` : "",
    background.preciseQuestion ? `精確問題：\n${background.preciseQuestion}` : "",
  ].filter(Boolean);
  return parts.join("\n\n");
}

/**
 * Preserve all v8 narrative text while moving its reasoning chain into the first inquiry.
 * The system-level situation lives on `card.systemSituation` (via `extractLegacySystemSituation`),
 * and the old v8 fields are deliberately retained on the card object for compatibility.
 */
export function inquiryFromLegacyCard(card: Record<string, any>, index = 1): InquiryGroup {
  const inquiryId = `legacy-${encodeURIComponent(typeof card.id === "string" ? card.id : "card")}-inquiry-${index}`;
  const thinkingParts = [
    card.constructionThinking ? `構造思路（v8）：\n${card.constructionThinking}` : "",
    formatPlan(card.plan),
    formatCandidate(card.candidate),
  ].filter(Boolean);
  const why = card.whyData || {};
  const derivationParts = [
    why.closedBookDraft ? `閉卷草稿（v8）：\n${why.closedBookDraft}` : "",
    why.fullReasoning ? `原 WHY 推導（v8）：\n${why.fullReasoning}` : "",
  ].filter(Boolean);

  const steps: InquiryStep[] = [];
  if (thinkingParts.length || derivationParts.length) {
    steps.push({
      id: `${inquiryId}-step-1`,
      kind: "thinking",
      content: thinkingParts.join("\n\n"),
    });
    if (derivationParts.length) {
      steps.push({
        id: `${inquiryId}-step-2`,
        kind: "derivation",
        content: derivationParts.join("\n\n"),
        connectionToPrevious: "承接原 v8 構造思路，原文保留；請依新的探究脈絡校訂。",
      });
    }
  } else {
    steps.push({ id: `${inquiryId}-step-1`, kind: "thinking", content: "" });
  }

  return {
    id: inquiryId,
    title: `探究 ${index}`,
    contextRef: { kind: "system-situation", note: "" },
    isMethodInquiry: false,
    steps,
    organization: "",
    output: { opening: "", entries: [] },
    processLogs: [],
  };
}

/** Ensure the stored inquiry sequence alternates and every step has a stable ID. */
export function normalizeInquirySteps(rawSteps: unknown, inquiryId: string): InquiryStep[] {
  const source = Array.isArray(rawSteps) ? rawSteps : [];
  const alreadyNormalized =
    source.length > 0 &&
    source.every((raw, index) => {
      if (!raw || typeof raw !== "object") return false;
      const step = raw as Record<string, any>;
      return (
        typeof step.id === "string" &&
        !!step.id &&
        step.kind === (index % 2 === 0 ? "thinking" : "derivation") &&
        typeof step.content === "string" &&
        (index === 0
          ? !Object.prototype.hasOwnProperty.call(step, "connectionToPrevious")
          : typeof step.connectionToPrevious === "string")
      );
    });
  if (alreadyNormalized) return source as InquiryStep[];

  const steps: InquiryStep[] = source.map((raw, index) => {
    const step = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
    const kind = index % 2 === 0 ? "thinking" : "derivation";
    return {
      id: typeof step.id === "string" && step.id ? step.id : `${inquiryId}-step-${index + 1}`,
      kind,
      content:
        typeof step.content === "string"
          ? step.content
          : typeof step.text === "string"
            ? step.text
            : "",
      ...(index > 0
        ? {
            connectionToPrevious:
              typeof step.connectionToPrevious === "string" ? step.connectionToPrevious : "",
          }
        : {}),
    };
  });
  if (!steps.length) steps.push({ id: `${inquiryId}-step-1`, kind: "thinking", content: "" });
  return steps;
}

function normalizeOutputEntry(raw: unknown, inquiryId: string, index: number): InquiryOutputEntry {
  const entry = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  const id = typeof entry.id === "string" && entry.id ? entry.id : `${inquiryId}-out-${index + 1}`;
  const title = typeof entry.title === "string" ? entry.title : "";
  const content = typeof entry.content === "string" ? entry.content : "";
  const statusTag =
    typeof entry.statusTag === "string" && entry.statusTag.trim()
      ? entry.statusTag
      : DEFAULT_STATUS_TAG;
  const statusNote = typeof entry.statusNote === "string" && entry.statusNote ? entry.statusNote : undefined;
  const failureMode = typeof entry.failureMode === "string" ? entry.failureMode : "";
  if (
    raw &&
    typeof raw === "object" &&
    entry.id === id &&
    entry.title === title &&
    entry.content === content &&
    entry.statusTag === statusTag &&
    entry.statusNote === statusNote &&
    entry.failureMode === failureMode
  ) {
    return raw as InquiryOutputEntry;
  }
  return {
    id,
    title,
    content,
    statusTag,
    ...(statusNote !== undefined ? { statusNote } : {}),
    failureMode,
  };
}

function normalizeInquiryOutput(rawOutput: unknown, inquiryId: string): InquiryOutput {
  // v9 migration: output was previously a plain string.
  if (typeof rawOutput === "string") {
    const trimmed = rawOutput.trim();
    if (!trimmed) return { opening: "", entries: [] };
    return {
      opening: "",
      entries: [
        {
          id: `${inquiryId}-out-1`,
          title: "v9 遷移輸出",
          content: rawOutput,
          statusTag: DEFAULT_STATUS_TAG,
          failureMode: "",
        },
      ],
    };
  }
  const obj = rawOutput && typeof rawOutput === "object" ? (rawOutput as Record<string, any>) : {};
  const opening = typeof obj.opening === "string" ? obj.opening : "";
  const rawEntries = Array.isArray(obj.entries) ? obj.entries : [];
  const entries = rawEntries.map((item, idx) => normalizeOutputEntry(item, inquiryId, idx));
  const entriesUnchanged =
    Array.isArray(obj.entries) &&
    entries.length === obj.entries.length &&
    entries.every((item, idx) => item === obj.entries[idx]);
  if (rawOutput && typeof rawOutput === "object" && obj.opening === opening && entriesUnchanged) {
    return rawOutput as InquiryOutput;
  }
  return { opening, entries };
}

function normalizeInquiryProcessLog(
  raw: unknown,
  inquiryId: string,
  index: number,
): InquiryProcessLogEntry {
  const item = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  const id = typeof item.id === "string" && item.id ? item.id : `${inquiryId}-log-${index + 1}`;
  const logType = normalizeInquiryLogType(item.logType);
  const title = typeof item.title === "string" ? item.title : "";
  const oldContent = typeof item.oldContent === "string" && item.oldContent ? item.oldContent : undefined;
  const newContent = typeof item.newContent === "string" && item.newContent ? item.newContent : undefined;
  const explanation = typeof item.explanation === "string" && item.explanation ? item.explanation : undefined;
  const createdAt = typeof item.createdAt === "string" && item.createdAt ? item.createdAt : "";
  if (
    raw &&
    typeof raw === "object" &&
    item.id === id &&
    item.logType === logType &&
    item.title === title &&
    item.oldContent === oldContent &&
    item.newContent === newContent &&
    item.explanation === explanation &&
    item.createdAt === createdAt
  ) {
    return raw as InquiryProcessLogEntry;
  }
  return {
    id,
    logType,
    title,
    ...(oldContent !== undefined ? { oldContent } : {}),
    ...(newContent !== undefined ? { newContent } : {}),
    ...(explanation !== undefined ? { explanation } : {}),
    createdAt,
  };
}

function normalizeContextRef(raw: unknown, legacySituation?: string, systemSituation?: string): InquiryContextRef {
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, any>;
    const kind = obj.kind === "knowledge-point" ? "knowledge-point" : "system-situation";
    const knowledgePointId =
      kind === "knowledge-point" && typeof obj.knowledgePointId === "string" && obj.knowledgePointId
        ? obj.knowledgePointId
        : undefined;
    const note = typeof obj.note === "string" ? obj.note : "";
    if (
      obj.kind === kind &&
      obj.knowledgePointId === knowledgePointId &&
      obj.note === note &&
      (kind === "knowledge-point" || !Object.prototype.hasOwnProperty.call(obj, "knowledgePointId"))
    ) {
      return raw as InquiryContextRef;
    }
    return {
      kind,
      ...(knowledgePointId ? { knowledgePointId } : {}),
      note,
    };
  }
  // v9 migration: if this inquiry had its own situation distinct from systemSituation, preserve it in note.
  const distinctNote =
    typeof legacySituation === "string" &&
    legacySituation.trim() &&
    legacySituation.trim() !== (systemSituation || "").trim()
      ? `原 v9 探究情境：\n${legacySituation}`
      : "";
  return {
    kind: "system-situation",
    note: distinctNote,
  };
}

function normalizeInquiry(raw: unknown, index: number, systemSituation: string): InquiryGroup {
  const inquiry = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  const id = typeof inquiry.id === "string" && inquiry.id ? inquiry.id : `inquiry-${index + 1}`;
  const title =
    typeof inquiry.title === "string" && inquiry.title.trim() ? inquiry.title : `探究 ${index + 1}`;
  const contextRef = normalizeContextRef(inquiry.contextRef, inquiry.situation, systemSituation);
  const isMethodInquiry = Boolean(inquiry.isMethodInquiry);
  const steps = normalizeInquirySteps(inquiry.steps, id);
  const organization = typeof inquiry.organization === "string" ? inquiry.organization : "";
  const output = normalizeInquiryOutput(inquiry.output, id);
  const rawLogs = Array.isArray(inquiry.processLogs) ? inquiry.processLogs : [];
  const processLogs = rawLogs.map((entry, idx) => normalizeInquiryProcessLog(entry, id, idx));
  const logsUnchanged =
    Array.isArray(inquiry.processLogs) &&
    processLogs.length === inquiry.processLogs.length &&
    processLogs.every((entry, idx) => entry === inquiry.processLogs[idx]);

  // Preserve v9 recovery content without keeping it as an active paper.
  const legacyRecovery =
    typeof inquiry.legacyRecovery === "string" && inquiry.legacyRecovery.trim()
      ? inquiry.legacyRecovery
      : typeof inquiry.recovery === "string" && inquiry.recovery.trim()
        ? inquiry.recovery
        : undefined;

  if (
    raw &&
    typeof raw === "object" &&
    inquiry.id === id &&
    inquiry.title === title &&
    inquiry.contextRef === contextRef &&
    inquiry.isMethodInquiry === isMethodInquiry &&
    inquiry.steps === steps &&
    inquiry.organization === organization &&
    inquiry.output === output &&
    logsUnchanged &&
    inquiry.legacyRecovery === legacyRecovery &&
    !Object.prototype.hasOwnProperty.call(inquiry, "situation") &&
    !Object.prototype.hasOwnProperty.call(inquiry, "recovery")
  ) {
    return raw as InquiryGroup;
  }

  return {
    id,
    title,
    contextRef,
    isMethodInquiry,
    steps,
    organization,
    output,
    processLogs,
    ...(legacyRecovery !== undefined ? { legacyRecovery } : {}),
  };
}

function isValidPaperField(value: unknown): value is CardPaperField {
  return typeof value === "string" && (ALL_CARD_PAPER_FIELDS as readonly string[]).includes(value);
}

function isValidTargetKind(value: unknown): value is CrossSystemRefTargetKind {
  return value === "reading" || value === "perspective" || value === "output-entry";
}

function normalizeCrossSystemRefs(raw: unknown, cardId: string): CrossSystemRef[] {
  if (!Array.isArray(raw)) return [];
  let changed = false;
  const out: CrossSystemRef[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== "object") {
      changed = true;
      return;
    }
    const r = item as Record<string, any>;
    const id = typeof r.id === "string" && r.id ? r.id : `xref-${encodeURIComponent(cardId)}-${idx + 1}`;
    const sourceField: CardPaperField = isValidPaperField(r.sourceField) ? r.sourceField : "card-head";
    const sourceInquiryId =
      sourceField.startsWith("inquiry-") && typeof r.sourceInquiryId === "string" && r.sourceInquiryId
        ? r.sourceInquiryId
        : undefined;
    const sourceSubSlot =
      typeof r.sourceSubSlot === "string" && r.sourceSubSlot ? r.sourceSubSlot : undefined;
    const targetKind: CrossSystemRefTargetKind = isValidTargetKind(r.targetKind)
      ? r.targetKind
      : "output-entry";
    const state: "linked" | "unbuilt" = r.state === "linked" ? "linked" : "unbuilt";
    const targetSystemId =
      state === "linked" && typeof r.targetSystemId === "string" && r.targetSystemId
        ? r.targetSystemId
        : undefined;
    const targetSystemTitle = typeof r.targetSystemTitle === "string" ? r.targetSystemTitle : "";
    const targetInquiryId =
      targetKind === "output-entry" && typeof r.targetInquiryId === "string" && r.targetInquiryId
        ? r.targetInquiryId
        : undefined;
    const targetItemId =
      state === "linked" && typeof r.targetItemId === "string" && r.targetItemId
        ? r.targetItemId
        : undefined;
    const targetItemLabel = typeof r.targetItemLabel === "string" ? r.targetItemLabel : "";
    const note = typeof r.note === "string" && r.note ? r.note : undefined;

    const normalized: CrossSystemRef = {
      id,
      sourceField,
      ...(sourceInquiryId ? { sourceInquiryId } : {}),
      ...(sourceSubSlot ? { sourceSubSlot } : {}),
      targetKind,
      state,
      ...(targetSystemId ? { targetSystemId } : {}),
      targetSystemTitle,
      ...(targetInquiryId ? { targetInquiryId } : {}),
      ...(targetItemId ? { targetItemId } : {}),
      targetItemLabel,
      ...(note ? { note } : {}),
    };
    if (
      r.id === normalized.id &&
      r.sourceField === normalized.sourceField &&
      r.sourceInquiryId === normalized.sourceInquiryId &&
      r.sourceSubSlot === normalized.sourceSubSlot &&
      r.targetKind === normalized.targetKind &&
      r.state === normalized.state &&
      r.targetSystemId === normalized.targetSystemId &&
      r.targetSystemTitle === normalized.targetSystemTitle &&
      r.targetInquiryId === normalized.targetInquiryId &&
      r.targetItemId === normalized.targetItemId &&
      r.targetItemLabel === normalized.targetItemLabel &&
      r.note === normalized.note
    ) {
      out.push(item as CrossSystemRef);
    } else {
      changed = true;
      out.push(normalized);
    }
  });
  return changed ? out : (raw as CrossSystemRef[]);
}

function normalizeWhatData(card: Record<string, any>, cardId: string): Record<string, any> | undefined {
  const rawWhat = card.whatData;
  if (!rawWhat || typeof rawWhat !== "object") return rawWhat;

  let changed = false;
  let knowledgePoints: KnowledgePointItem[];

  if (Array.isArray(rawWhat.knowledgePoints)) {
    let kpChanged = false;
    knowledgePoints = rawWhat.knowledgePoints.map((rawKp: any, idx: number) => {
      const kp = rawKp && typeof rawKp === "object" ? rawKp : {};
      const id =
        typeof kp.id === "string" && kp.id
          ? kp.id
          : `kp-${encodeURIComponent(cardId)}-${idx + 1}`;
      const title = typeof kp.title === "string" ? kp.title : "";
      const content = typeof kp.content === "string" ? kp.content : "";
      const statusTag = typeof kp.statusTag === "string" && kp.statusTag ? kp.statusTag : undefined;
      const statusNote = typeof kp.statusNote === "string" && kp.statusNote ? kp.statusNote : undefined;
      const sourceRef =
        kp.sourceRef &&
        typeof kp.sourceRef === "object" &&
        typeof kp.sourceRef.inquiryId === "string" &&
        typeof kp.sourceRef.entryId === "string"
          ? { inquiryId: kp.sourceRef.inquiryId, entryId: kp.sourceRef.entryId }
          : undefined;
      if (
        rawKp &&
        typeof rawKp === "object" &&
        kp.id === id &&
        kp.title === title &&
        kp.content === content &&
        kp.statusTag === statusTag &&
        kp.statusNote === statusNote &&
        JSON.stringify(kp.sourceRef) === JSON.stringify(sourceRef)
      ) {
        return rawKp as KnowledgePointItem;
      }
      kpChanged = true;
      return {
        id,
        title,
        content,
        ...(statusTag ? { statusTag } : {}),
        ...(statusNote ? { statusNote } : {}),
        ...(sourceRef ? { sourceRef } : {}),
      };
    });
    if (kpChanged) changed = true;
    else knowledgePoints = rawWhat.knowledgePoints;
  } else {
    changed = true;
    const summaryText = typeof rawWhat.summary === "string" ? rawWhat.summary.trim() : "";
    knowledgePoints = summaryText
      ? [
          {
            id: `kp-legacy-${encodeURIComponent(cardId)}-1`,
            title:
              typeof card.title === "string" && card.title.trim()
                ? `${card.title.trim()}（核心知識點）`
                : "核心知識點",
            content: rawWhat.summary,
          },
        ]
      : [];
  }

  // Ensure every perspective has a stable id so cross-system citations can reference it reliably.
  let perspectives = rawWhat.perspectives;
  if (Array.isArray(rawWhat.perspectives)) {
    let pChanged = false;
    const nextPerspectives = rawWhat.perspectives.map((rawP: any, idx: number) => {
      if (rawP && typeof rawP === "object" && typeof rawP.id === "string" && rawP.id) {
        return rawP;
      }
      pChanged = true;
      return {
        ...(rawP && typeof rawP === "object" ? rawP : { code: "", label: "", content: "" }),
        id: `persp-${encodeURIComponent(cardId)}-${idx + 1}`,
      };
    });
    if (pChanged) {
      changed = true;
      perspectives = nextPerspectives;
    }
  }

  if (!changed) return rawWhat;
  return {
    ...rawWhat,
    knowledgePoints,
    ...(perspectives !== undefined ? { perspectives } : {}),
  };
}

function paperIdentity(cardId: string, field: CardPaperField, inquiryId?: string): string {
  return `paper:${encodeURIComponent(cardId)}:${encodeURIComponent(inquiryId || "card")}:${field}`;
}

function paperContentReference(field: CardPaperField, inquiryId?: string): string {
  const inquiryFields: Partial<Record<CardPaperField, string>> = {
    "inquiry-context-ref": "contextRef",
    "inquiry-reasoning": "steps",
    "inquiry-organization": "organization",
    "inquiry-output": "output",
    "inquiry-process-log": "processLogs",
  };
  if (field.startsWith("inquiry-") && inquiryId) {
    return `inquiries/${encodeURIComponent(inquiryId)}/${inquiryFields[field] || ""}`;
  }
  const topFields: Record<"card-head" | "system-situation" | "what" | "apply" | "diagnostic", string> = {
    "card-head": "card",
    "system-situation": "systemSituation",
    what: "whatData",
    apply: "howData",
    diagnostic: "diagnostics",
  };
  return topFields[field as keyof typeof topFields] || "card";
}

/** Rebuild ordered paper records while retaining stable IDs and user-authored notes (including v9 notes). */
export function buildCardPaperIndex(card: Record<string, any>): CardPaperRecord[] {
  const cardId = typeof card.id === "string" && card.id ? card.id : "card";
  const inquiries = Array.isArray(card.inquiries) ? (card.inquiries as InquiryGroup[]) : [];
  const oldRecords = Array.isArray(card.papers) ? (card.papers as Array<Record<string, any>>) : [];
  const oldByKey = new Map<string, Record<string, any>>();
  for (const record of oldRecords) {
    if (!record || typeof record.field !== "string") continue;
    const key = `${record.field}\u0000${record.inquiryId || ""}`;
    if (!oldByKey.has(key)) oldByKey.set(key, record);
  }
  const firstInquiryId = inquiries[0]?.id;

  const specs: Array<{ field: CardPaperField; inquiryId?: string }> = [
    { field: "card-head" },
    { field: "system-situation" },
    ...inquiries.flatMap((inquiry) => [
      { field: "inquiry-context-ref" as const, inquiryId: inquiry.id },
      { field: "inquiry-reasoning" as const, inquiryId: inquiry.id },
      { field: "inquiry-organization" as const, inquiryId: inquiry.id },
      { field: "inquiry-output" as const, inquiryId: inquiry.id },
      { field: "inquiry-process-log" as const, inquiryId: inquiry.id },
    ]),
    { field: "what" },
    { field: "apply" },
    { field: "diagnostic" },
  ];

  const records = specs.map((spec, index) => {
    const key = `${spec.field}\u0000${spec.inquiryId || ""}`;
    let existing = oldByKey.get(key);
    // Preserve notes written on renamed v9 papers.
    if (!existing && spec.field === "inquiry-context-ref" && spec.inquiryId) {
      const legacySit = oldByKey.get(`inquiry-situation\u0000${spec.inquiryId}`);
      if (legacySit) {
        existing = { note: legacySit.note };
      }
    }
    if (!existing && spec.field === "inquiry-process-log" && spec.inquiryId === firstInquiryId) {
      const legacyLog = oldByKey.get(`process-log\u0000`);
      if (legacyLog) {
        existing = { note: legacyLog.note };
      }
    }
    return {
      id:
        typeof existing?.id === "string" && existing.id
          ? existing.id
          : paperIdentity(cardId, spec.field, spec.inquiryId),
      number: index + 1,
      field: spec.field,
      ...(spec.inquiryId ? { inquiryId: spec.inquiryId } : {}),
      contentRef: paperContentReference(spec.field, spec.inquiryId),
      ...(typeof existing?.note === "string" && existing.note ? { note: existing.note } : {}),
    };
  });
  return JSON.stringify(oldRecords) === JSON.stringify(records)
    ? (oldRecords as CardPaperRecord[])
    : records;
}

/** Determine system-level 情境 during v10 normalization/migration without losing v8/v9 text. */
function resolveSystemSituation(card: Record<string, any>, rawInquiries: unknown[]): string {
  if (typeof card.systemSituation === "string") return card.systemSituation;
  for (const item of rawInquiries) {
    if (item && typeof item === "object" && typeof (item as any).situation === "string" && (item as any).situation.trim()) {
      return (item as any).situation;
    }
  }
  return extractLegacySystemSituation(card);
}

/** Idempotent v10 normalization for seed data, local storage, imports, and live edits. */
export function ensureCardPaperModel<T extends Record<string, any>>(
  card: T,
): T & {
  paperModelVersion: 10;
  systemSituation: string;
  inquiries: InquiryGroup[];
  crossSystemRefs: CrossSystemRef[];
  papers: CardPaperRecord[];
} {
  const cardId = typeof card.id === "string" && card.id ? card.id : "card";
  const hasRawInquiries = Array.isArray(card.inquiries) && card.inquiries.length > 0;
  const rawInquiries = hasRawInquiries ? card.inquiries : [inquiryFromLegacyCard(card, 1)];
  const systemSituation = resolveSystemSituation(card, rawInquiries);
  const inquiries = rawInquiries.map((inquiry: any, index: number) =>
    normalizeInquiry(inquiry, index, systemSituation),
  );
  const inquiriesUnchanged =
    hasRawInquiries &&
    inquiries.length === card.inquiries.length &&
    inquiries.every((inq: InquiryGroup, idx: number) => inq === card.inquiries[idx]);

  const crossSystemRefs = normalizeCrossSystemRefs(card.crossSystemRefs, cardId);
  const crossRefsUnchanged =
    Array.isArray(card.crossSystemRefs) && crossSystemRefs === card.crossSystemRefs;

  const whatData = normalizeWhatData(card, cardId);
  const whatUnchanged = whatData === card.whatData;

  const normalized = {
    ...card,
    paperModelVersion: 10 as const,
    systemSituation,
    inquiries: inquiriesUnchanged ? card.inquiries : inquiries,
    crossSystemRefs: crossRefsUnchanged ? card.crossSystemRefs : crossSystemRefs,
    ...(whatData !== undefined ? { whatData } : {}),
  };
  const papers = buildCardPaperIndex(normalized);
  if (
    card.paperModelVersion === 10 &&
    card.systemSituation === systemSituation &&
    inquiriesUnchanged &&
    crossRefsUnchanged &&
    whatUnchanged &&
    papers === card.papers
  ) {
    return card as T & {
      paperModelVersion: 10;
      systemSituation: string;
      inquiries: InquiryGroup[];
      crossSystemRefs: CrossSystemRef[];
      papers: CardPaperRecord[];
    };
  }
  return { ...normalized, papers };
}

/** Migrate legacy v7/v8/v9 card record into the v10 knowledge system model. */
export function migrateCardToV10(card: any): any {
  if (!card || typeof card !== "object" || Array.isArray(card)) return card;
  return ensureCardPaperModel(card);
}

/** Backward-compatible alias pointing to `migrateCardToV10`. */
export function migrateCardToV9(card: any): any {
  return migrateCardToV10(card);
}

/**
 * When migrating a pre-v10 card from a workspace snapshot, copy matching card-scoped
 * workspace process logs into the first inquiry's `processLogs` without duplicates.
 * Cards already on `paperModelVersion === 10` are returned unchanged so deleted logs stay deleted.
 */
export function attachLegacyProcessLogsToCard(
  rawCard: any,
  migratedCard: any,
  workspaceLogs: Array<Record<string, any>> = [],
): any {
  if (!migratedCard || typeof migratedCard !== "object") return migratedCard;
  if (rawCard?.paperModelVersion === 10) return migratedCard;
  const matching = workspaceLogs.filter(
    (log) => log && typeof log === "object" && log.cardId === migratedCard.id,
  );
  if (!matching.length || !Array.isArray(migratedCard.inquiries) || !migratedCard.inquiries.length) {
    return migratedCard;
  }
  const first = migratedCard.inquiries[0] as InquiryGroup;
  const existingIds = new Set(
    migratedCard.inquiries.flatMap((inq: InquiryGroup) => (inq.processLogs || []).map((l) => l.id)),
  );
  const additions: InquiryProcessLogEntry[] = matching
    .filter((log) => typeof log.id === "string" && !existingIds.has(log.id))
    .map((log, idx) =>
      normalizeInquiryProcessLog(
        {
          id: log.id,
          logType: log.logType,
          title: log.title,
          oldContent: log.oldContent,
          newContent: log.newContent,
          explanation: log.explanation,
          createdAt: log.createdAt || "",
        },
        first.id,
        idx,
      ),
    );
  if (!additions.length) return migratedCard;
  const nextInquiries = migratedCard.inquiries.map((inq: InquiryGroup, idx: number) =>
    idx === 0 ? { ...inq, processLogs: [...inq.processLogs, ...additions] } : inq,
  );
  return ensureCardPaperModel({ ...migratedCard, inquiries: nextInquiries });
}

// =========================================================================
//  Output Routing Rules (輸出的去向)
// =========================================================================

/** WHAT.知識點 ←── 探究.輸出條目（探究引用系統情境，且作者選擇收） */
export function canRouteEntryToKnowledgePoint(inquiry: InquiryGroup | undefined): boolean {
  return inquiry?.contextRef?.kind === "system-situation";
}

/** WHAT.讀法 ←── 探究.輸出條目（探究引用某個知識點） */
export function canRouteEntryToReading(inquiry: InquiryGroup | undefined): boolean {
  return inquiry?.contextRef?.kind === "knowledge-point";
}

/** WHAT.視角 ←── 探究.輸出條目（探究引用某個知識點） */
export function canRouteEntryToPerspective(inquiry: InquiryGroup | undefined): boolean {
  return inquiry?.contextRef?.kind === "knowledge-point";
}

/** APPLY ←── 探究.輸出條目（方法型探究） */
export function canRouteEntryToApply(inquiry: InquiryGroup | undefined): boolean {
  return Boolean(inquiry?.isMethodInquiry);
}

/** CHECK ←── 探究.輸出條目的失效模式 */
export function canRouteEntryFailureModeToCheck(entry: InquiryOutputEntry | undefined): boolean {
  return typeof entry?.failureMode === "string" && entry.failureMode.trim().length > 0;
}

function sameEntryRef(ref: OutputEntryRef | undefined, inquiryId: string, entryId: string): boolean {
  return !!ref && ref.inquiryId === inquiryId && ref.entryId === entryId;
}

function findInquiryAndEntry(card: Record<string, any>, inquiryId: string, entryId: string): {
  inquiry?: InquiryGroup;
  inquiryIndex: number;
  entry?: InquiryOutputEntry;
  entryIndex: number;
} {
  const inquiries: InquiryGroup[] = Array.isArray(card.inquiries) ? card.inquiries : [];
  const inquiryIndex = inquiries.findIndex((i) => i.id === inquiryId);
  if (inquiryIndex < 0) return { inquiryIndex: -1, entryIndex: -1 };
  const inquiry = inquiries[inquiryIndex];
  const entries = inquiry.output?.entries || [];
  const entryIndex = entries.findIndex((e) => e.id === entryId);
  return {
    inquiry,
    inquiryIndex,
    entry: entryIndex >= 0 ? entries[entryIndex] : undefined,
    entryIndex,
  };
}

function collectBranchesFlat(branches: any[] | undefined, prefix = ""): Array<{ branch: any; path: string }> {
  const result: Array<{ branch: any; path: string }> = [];
  (branches || []).forEach((branch, index) => {
    const path = prefix ? `${prefix}${String.fromCharCode(97 + index)}` : `${index + 1}`;
    result.push({ branch, path });
    if (Array.isArray(branch?.branches) && branch.branches.length) {
      result.push(...collectBranchesFlat(branch.branches, path));
    }
  });
  return result;
}

function entryDisplayTitle(entry: InquiryOutputEntry, entryIndex: number): string {
  const t = (entry.title || "").trim();
  if (t) return t;
  const firstLine = (entry.content || "").trim().split(/\r?\n/)[0] || "";
  if (firstLine) return firstLine.length > 28 ? `${firstLine.slice(0, 28)}…` : firstLine;
  return `條目 ${entryIndex + 1}`;
}

export function formatEntryRefLabel(card: Record<string, any>, ref: OutputEntryRef | undefined): string {
  if (!ref) return "";
  const { inquiry, inquiryIndex, entry, entryIndex } = findInquiryAndEntry(card, ref.inquiryId, ref.entryId);
  if (!inquiry) return "（來源探究已移除）";
  const inqLabel = inquiry.title?.trim() || `探究 ${inquiryIndex + 1}`;
  if (!entry) return `${inqLabel} · （條目已移除）`;
  return `${inqLabel} · 條目 ${entryIndex + 1}${entry.title?.trim() ? `（${entry.title.trim()}）` : ""}`;
}

export function findOutputEntryRoutes(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): OutputEntryRoutesSummary {
  const what = card.whatData || {};
  const how = card.howData || {};
  const knowledgePointIds = (what.knowledgePoints || [])
    .filter((kp: any) => sameEntryRef(kp?.sourceRef, inquiryId, entryId))
    .map((kp: any) => kp.id);
  const readingIds = (what.readings || [])
    .filter((r: any) => sameEntryRef(r?.sourceRef, inquiryId, entryId))
    .map((r: any) => r.id);
  const perspectiveIds = (what.perspectives || [])
    .filter((p: any) => sameEntryRef(p?.sourceRef, inquiryId, entryId))
    .map((p: any) => p.id);

  const flatBranches = collectBranchesFlat(how.branches);
  const branchIds = flatBranches
    .filter(({ branch }) => sameEntryRef(branch?.sourceRef, inquiryId, entryId))
    .map(({ branch }) => branch.id);
  const canIds = (how.can || [])
    .filter((c: any) => sameEntryRef(c?.sourceRef, inquiryId, entryId))
    .map((c: any) => c.id);

  const topChecks = (how.checks || []).filter((c: any) =>
    sameEntryRef(c?.failureModeSourceRef, inquiryId, entryId),
  );
  const localChecks = flatBranches.flatMap(({ branch }) =>
    (branch?.checks || []).filter((c: any) =>
      sameEntryRef(c?.failureModeSourceRef, inquiryId, entryId),
    ),
  );
  const checkIds = [...topChecks, ...localChecks].map((c: any) => c.id);

  return { knowledgePointIds, readingIds, perspectiveIds, branchIds, canIds, checkIds };
}

export function routeOutputEntryToKnowledgePoint(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): RouteActionResult {
  const { inquiry, entry, entryIndex } = findInquiryAndEntry(card, inquiryId, entryId);
  if (!inquiry || !entry) return { ok: false, reason: "找不到對應的探究或輸出條目。" };
  if (!canRouteEntryToKnowledgePoint(inquiry)) {
    return {
      ok: false,
      reason: "WHAT.知識點 只能收入「引用系統情境」的探究輸出條目。",
    };
  }
  const what = card.whatData || { summary: "", perspectives: [], distinctionFromHow: "" };
  const list: KnowledgePointItem[] = Array.isArray(what.knowledgePoints) ? what.knowledgePoints : [];
  const existing = list.find((item) => sameEntryRef(item.sourceRef, inquiryId, entryId));
  if (existing) return { ok: true, alreadyRouted: true, createdId: existing.id };
  const id = makeUid("kp");
  const nextItem: KnowledgePointItem = {
    id,
    title: entryDisplayTitle(entry, entryIndex),
    content: entry.content,
    statusTag: entry.statusTag,
    ...(entry.statusNote ? { statusNote: entry.statusNote } : {}),
    sourceRef: { inquiryId, entryId },
  };
  return {
    ok: true,
    createdId: id,
    patch: {
      whatData: {
        ...what,
        knowledgePoints: [...list, nextItem],
      },
    },
  };
}

export function unrouteOutputEntryFromKnowledgePoint(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): Record<string, any> {
  const what = card.whatData || { summary: "", perspectives: [], distinctionFromHow: "" };
  const list: KnowledgePointItem[] = Array.isArray(what.knowledgePoints) ? what.knowledgePoints : [];
  return {
    whatData: {
      ...what,
      knowledgePoints: list.filter((item) => !sameEntryRef(item.sourceRef, inquiryId, entryId)),
    },
  };
}

export function routeOutputEntryToReading(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): RouteActionResult {
  const { inquiry, entry, entryIndex } = findInquiryAndEntry(card, inquiryId, entryId);
  if (!inquiry || !entry) return { ok: false, reason: "找不到對應的探究或輸出條目。" };
  if (!canRouteEntryToReading(inquiry)) {
    return {
      ok: false,
      reason: "WHAT.讀法 只能收入「引用某個知識點」的探究輸出條目。",
    };
  }
  const what = card.whatData || { summary: "", perspectives: [], distinctionFromHow: "" };
  const readings: any[] = Array.isArray(what.readings) ? what.readings : [];
  const existing = readings.find((r) => sameEntryRef(r?.sourceRef, inquiryId, entryId));
  if (existing) return { ok: true, alreadyRouted: true, createdId: existing.id };
  const id = makeUid("rd");
  const nextReading = {
    id,
    name: `讀法${readings.length + 1}：${entryDisplayTitle(entry, entryIndex)}`,
    description: entry.content,
    linkedPerspective: "",
    onlyForUnderstanding: false,
    sourceRef: { inquiryId, entryId },
    ...(inquiry.contextRef.knowledgePointId
      ? { targetKnowledgePointId: inquiry.contextRef.knowledgePointId }
      : {}),
  };
  return {
    ok: true,
    createdId: id,
    patch: {
      whatData: {
        ...what,
        readings: [...readings, nextReading],
      },
    },
  };
}

export function unrouteOutputEntryFromReading(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): Record<string, any> {
  const what = card.whatData || { summary: "", perspectives: [], distinctionFromHow: "" };
  const readings: any[] = Array.isArray(what.readings) ? what.readings : [];
  return {
    whatData: {
      ...what,
      readings: readings.filter((r) => !sameEntryRef(r?.sourceRef, inquiryId, entryId)),
    },
  };
}

export function routeOutputEntryToPerspective(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): RouteActionResult {
  const { inquiry, entry, entryIndex } = findInquiryAndEntry(card, inquiryId, entryId);
  if (!inquiry || !entry) return { ok: false, reason: "找不到對應的探究或輸出條目。" };
  if (!canRouteEntryToPerspective(inquiry)) {
    return {
      ok: false,
      reason: "WHAT.視角 只能收入「引用某個知識點」的探究輸出條目。",
    };
  }
  const what = card.whatData || { summary: "", perspectives: [], distinctionFromHow: "" };
  const perspectives: any[] = Array.isArray(what.perspectives) ? what.perspectives : [];
  const existing = perspectives.find((p) => sameEntryRef(p?.sourceRef, inquiryId, entryId));
  if (existing) return { ok: true, alreadyRouted: true, createdId: existing.id };
  const id = makeUid("persp");
  const nextPerspective = {
    id,
    code: entryDisplayTitle(entry, entryIndex),
    label: `${inquiry.title} 輸出`,
    content: entry.content,
    kind: "perspective" as const,
    mappingTable: "",
    derivedFact: "",
    sourceRef: { inquiryId, entryId },
    ...(inquiry.contextRef.knowledgePointId
      ? { targetKnowledgePointId: inquiry.contextRef.knowledgePointId }
      : {}),
  };
  return {
    ok: true,
    createdId: id,
    patch: {
      whatData: {
        ...what,
        perspectives: [...perspectives, nextPerspective],
      },
    },
  };
}

export function unrouteOutputEntryFromPerspective(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): Record<string, any> {
  const what = card.whatData || { summary: "", perspectives: [], distinctionFromHow: "" };
  const perspectives: any[] = Array.isArray(what.perspectives) ? what.perspectives : [];
  return {
    whatData: {
      ...what,
      perspectives: perspectives.filter((p) => !sameEntryRef(p?.sourceRef, inquiryId, entryId)),
    },
  };
}

export function routeOutputEntryToApplyBranch(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): RouteActionResult {
  const { inquiry, inquiryIndex, entry, entryIndex } = findInquiryAndEntry(card, inquiryId, entryId);
  if (!inquiry || !entry) return { ok: false, reason: "找不到對應的探究或輸出條目。" };
  if (!canRouteEntryToApply(inquiry)) {
    return {
      ok: false,
      reason: "APPLY 只能收入「方法型探究」的輸出條目。",
    };
  }
  const how = card.howData || { checks: [], branches: [], can: [], status: "uncompiled" };
  const branches: any[] = Array.isArray(how.branches) ? how.branches : [];
  const existing = collectBranchesFlat(branches).find(({ branch }) =>
    sameEntryRef(branch?.sourceRef, inquiryId, entryId),
  );
  if (existing) return { ok: true, alreadyRouted: true, createdId: existing.branch.id };
  const id = makeUid("brn");
  const inqTitle = inquiry.title?.trim() || `探究${inquiryIndex + 1}`;
  const nextBranch = {
    id,
    title: entryDisplayTitle(entry, entryIndex),
    action: entry.content,
    isCompiled: false,
    source: `[源:${inqTitle}-條目${entryIndex + 1}]`,
    sourceRef: { inquiryId, entryId },
    readingRefIds: [],
  };
  return {
    ok: true,
    createdId: id,
    patch: {
      howData: {
        ...how,
        branches: [...branches, nextBranch],
      },
    },
  };
}

function removeBranchesBySourceRef(branches: any[] | undefined, inquiryId: string, entryId: string): any[] {
  return (branches || [])
    .filter((b) => !sameEntryRef(b?.sourceRef, inquiryId, entryId))
    .map((b) =>
      Array.isArray(b?.branches)
        ? { ...b, branches: removeBranchesBySourceRef(b.branches, inquiryId, entryId) }
        : b,
    );
}

export function unrouteOutputEntryFromApplyBranch(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): Record<string, any> {
  const how = card.howData || { checks: [], branches: [], can: [], status: "uncompiled" };
  return {
    howData: {
      ...how,
      branches: removeBranchesBySourceRef(how.branches, inquiryId, entryId),
    },
  };
}

export function routeOutputEntryToApplyCan(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): RouteActionResult {
  const { inquiry, inquiryIndex, entry, entryIndex } = findInquiryAndEntry(card, inquiryId, entryId);
  if (!inquiry || !entry) return { ok: false, reason: "找不到對應的探究或輸出條目。" };
  if (!canRouteEntryToApply(inquiry)) {
    return {
      ok: false,
      reason: "APPLY 只能收入「方法型探究」的輸出條目。",
    };
  }
  const how = card.howData || { checks: [], branches: [], can: [], status: "uncompiled" };
  const cans: any[] = Array.isArray(how.can) ? how.can : [];
  const existing = cans.find((c) => sameEntryRef(c?.sourceRef, inquiryId, entryId));
  if (existing) return { ok: true, alreadyRouted: true, createdId: existing.id };
  const id = makeUid("can");
  const inqTitle = inquiry.title?.trim() || `探究${inquiryIndex + 1}`;
  const nextCan = {
    id,
    trigger: entryDisplayTitle(entry, entryIndex),
    capability: entry.content,
    source: `[源:${inqTitle}-條目${entryIndex + 1}]`,
    sourceRef: { inquiryId, entryId },
  };
  return {
    ok: true,
    createdId: id,
    patch: {
      howData: {
        ...how,
        can: [...cans, nextCan],
      },
    },
  };
}

export function unrouteOutputEntryFromApplyCan(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): Record<string, any> {
  const how = card.howData || { checks: [], branches: [], can: [], status: "uncompiled" };
  const cans: any[] = Array.isArray(how.can) ? how.can : [];
  return {
    howData: {
      ...how,
      can: cans.filter((c) => !sameEntryRef(c?.sourceRef, inquiryId, entryId)),
    },
  };
}

export function routeOutputEntryFailureModeToCheck(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): RouteActionResult {
  const { inquiry, inquiryIndex, entry, entryIndex } = findInquiryAndEntry(card, inquiryId, entryId);
  if (!inquiry || !entry) return { ok: false, reason: "找不到對應的探究或輸出條目。" };
  if (!canRouteEntryFailureModeToCheck(entry)) {
    return {
      ok: false,
      reason: "請先填寫此輸出條目的「失效模式」，再收入 CHECK。",
    };
  }
  const how = card.howData || { checks: [], branches: [], can: [], status: "uncompiled" };
  const checks: any[] = Array.isArray(how.checks) ? how.checks : [];
  const existing = checks.find((c) => sameEntryRef(c?.failureModeSourceRef, inquiryId, entryId));
  if (existing) return { ok: true, alreadyRouted: true, createdId: existing.id };
  const id = makeUid("chk");
  const inqTitle = inquiry.title?.trim() || `探究${inquiryIndex + 1}`;
  const title = entryDisplayTitle(entry, entryIndex);
  const nextCheck = {
    id,
    cue: `套用「${title}」前`,
    check: `檢查是否觸發失效模式：${entry.failureMode.trim()}`,
    keywords: [title, "失效模式"],
    source: `[源:${inqTitle}-條目${entryIndex + 1}-失效模式]`,
    failureModeSourceRef: { inquiryId, entryId },
  };
  return {
    ok: true,
    createdId: id,
    patch: {
      howData: {
        ...how,
        checks: [...checks, nextCheck],
      },
    },
  };
}

export function unrouteOutputEntryFailureModeFromCheck(
  card: Record<string, any>,
  inquiryId: string,
  entryId: string,
): Record<string, any> {
  const how = card.howData || { checks: [], branches: [], can: [], status: "uncompiled" };
  const checks: any[] = Array.isArray(how.checks) ? how.checks : [];
  const stripBranchChecks = (list: any[] | undefined): any[] =>
    (list || []).map((b) => ({
      ...b,
      ...(Array.isArray(b?.checks)
        ? {
            checks: b.checks.filter(
              (c: any) => !sameEntryRef(c?.failureModeSourceRef, inquiryId, entryId),
            ),
          }
        : {}),
      ...(Array.isArray(b?.branches) ? { branches: stripBranchChecks(b.branches) } : {}),
    }));
  return {
    howData: {
      ...how,
      checks: checks.filter((c) => !sameEntryRef(c?.failureModeSourceRef, inquiryId, entryId)),
      branches: stripBranchChecks(how.branches),
    },
  };
}

/** 分支 ──→ 引用 WHAT.讀法: toggle a readingId inside any nested branch node. */
export function toggleBranchReadingRef(
  branches: any[] | undefined,
  branchId: string,
  readingId: string,
): any[] {
  return (branches || []).map((branch) => {
    if (branch?.id === branchId) {
      const current: string[] = Array.isArray(branch.readingRefIds) ? branch.readingRefIds : [];
      const exists = current.includes(readingId);
      const next = exists ? current.filter((id) => id !== readingId) : [...current, readingId];
      return { ...branch, readingRefIds: next };
    }
    if (Array.isArray(branch?.branches)) {
      return { ...branch, branches: toggleBranchReadingRef(branch.branches, branchId, readingId) };
    }
    return branch;
  });
}

/** Reverse lookup: which APPLY branches (including nested) cite a given WHAT.讀法? */
export function findBranchesReferencingReading(
  card: Record<string, any>,
  readingId: string,
): Array<{ id: string; path: string; title: string }> {
  return collectBranchesFlat(card.howData?.branches)
    .filter(({ branch }) => Array.isArray(branch?.readingRefIds) && branch.readingRefIds.includes(readingId))
    .map(({ branch, path }) => ({
      id: branch.id,
      path,
      title: branch.title?.trim() || `分支 ${path}`,
    }));
}

/** Validate internal routing & cross-system constraints without mutating user data. */
export function validateKnowledgeSystemRoutes(card: Record<string, any>): SystemRouteWarning[] {
  const warnings: SystemRouteWarning[] = [];
  const inquiries: InquiryGroup[] = Array.isArray(card.inquiries) ? card.inquiries : [];
  const inquiryById = new Map(inquiries.map((inq) => [inq.id, inq]));
  const what = card.whatData || {};
  const how = card.howData || {};
  const kpIds = new Set<string>((what.knowledgePoints || []).map((kp: any) => kp.id));
  const readingIds = new Set<string>((what.readings || []).map((r: any) => r.id));

  for (const inq of inquiries) {
    if (inq.contextRef?.kind === "knowledge-point") {
      if (!inq.contextRef.knowledgePointId || !kpIds.has(inq.contextRef.knowledgePointId)) {
        warnings.push({
          code: "missing-context-kp",
          inquiryId: inq.id,
          message: `${inq.title} 引用「某個知識點」，但尚未指定或該知識點已被移除。`,
        });
      }
    }
  }

  for (const kp of what.knowledgePoints || []) {
    if (!kp?.sourceRef) continue;
    const { inquiry, entry } = findInquiryAndEntry(card, kp.sourceRef.inquiryId, kp.sourceRef.entryId);
    if (!inquiry || !entry) {
      warnings.push({
        code: "dangling-source-entry",
        itemId: kp.id,
        inquiryId: kp.sourceRef.inquiryId,
        entryId: kp.sourceRef.entryId,
        message: `WHAT.知識點「${kp.title || kp.id}」的來源輸出條目已不存在。`,
      });
    } else if (!canRouteEntryToKnowledgePoint(inquiry)) {
      warnings.push({
        code: "kp-requires-system-situation",
        itemId: kp.id,
        inquiryId: inquiry.id,
        entryId: entry.id,
        message: `WHAT.知識點「${kp.title || kp.id}」來自 ${inquiry.title}，但該探究目前改為引用知識點而非系統情境。`,
      });
    }
  }

  for (const r of what.readings || []) {
    if (!r?.sourceRef) continue;
    const { inquiry, entry } = findInquiryAndEntry(card, r.sourceRef.inquiryId, r.sourceRef.entryId);
    if (!inquiry || !entry) {
      warnings.push({
        code: "dangling-source-entry",
        itemId: r.id,
        inquiryId: r.sourceRef.inquiryId,
        entryId: r.sourceRef.entryId,
        message: `WHAT.讀法「${r.name || r.id}」的來源輸出條目已不存在。`,
      });
    } else if (!canRouteEntryToReading(inquiry)) {
      warnings.push({
        code: "reading-requires-kp-context",
        itemId: r.id,
        inquiryId: inquiry.id,
        entryId: entry.id,
        message: `WHAT.讀法「${r.name || r.id}」來自 ${inquiry.title}，但該探究目前引用系統情境而非某個知識點。`,
      });
    }
  }

  for (const p of what.perspectives || []) {
    if (!p?.sourceRef) continue;
    const { inquiry, entry } = findInquiryAndEntry(card, p.sourceRef.inquiryId, p.sourceRef.entryId);
    if (!inquiry || !entry) {
      warnings.push({
        code: "dangling-source-entry",
        itemId: p.id,
        inquiryId: p.sourceRef.inquiryId,
        entryId: p.sourceRef.entryId,
        message: `WHAT.視角「${p.code || p.id}」的來源輸出條目已不存在。`,
      });
    } else if (!canRouteEntryToPerspective(inquiry)) {
      warnings.push({
        code: "perspective-requires-kp-context",
        itemId: p.id,
        inquiryId: inquiry.id,
        entryId: entry.id,
        message: `WHAT.視角「${p.code || p.id}」來自 ${inquiry.title}，但該探究目前引用系統情境而非某個知識點。`,
      });
    }
  }

  for (const { branch, path } of collectBranchesFlat(how.branches)) {
    if (branch?.sourceRef) {
      const { inquiry, entry } = findInquiryAndEntry(card, branch.sourceRef.inquiryId, branch.sourceRef.entryId);
      if (!inquiry || !entry) {
        warnings.push({
          code: "dangling-source-entry",
          itemId: branch.id,
          inquiryId: branch.sourceRef.inquiryId,
          entryId: branch.sourceRef.entryId,
          message: `APPLY.分支 ${path} 的來源輸出條目已不存在。`,
        });
      } else if (!canRouteEntryToApply(inquiry)) {
        warnings.push({
          code: "apply-requires-method-inquiry",
          itemId: branch.id,
          inquiryId: inquiry.id,
          entryId: entry.id,
          message: `APPLY.分支 ${path} 來自 ${inquiry.title}，但該探究目前未標記為「方法型探究」。`,
        });
      }
    }
    for (const rid of branch?.readingRefIds || []) {
      if (!readingIds.has(rid)) {
        warnings.push({
          code: "dangling-branch-reading",
          itemId: branch.id,
          message: `APPLY.分支 ${path} 引用的 WHAT.讀法已不存在。`,
        });
      }
    }
    for (const chk of branch?.checks || []) {
      if (chk?.failureModeSourceRef) {
        const { inquiry, entry } = findInquiryAndEntry(
          card,
          chk.failureModeSourceRef.inquiryId,
          chk.failureModeSourceRef.entryId,
        );
        if (!inquiry || !entry) {
          warnings.push({
            code: "dangling-source-entry",
            itemId: chk.id,
            message: `分支 ${path} 的區域 CHECK 來源輸出條目已不存在。`,
          });
        } else if (!canRouteEntryFailureModeToCheck(entry)) {
          warnings.push({
            code: "check-requires-failure-mode",
            itemId: chk.id,
            inquiryId: inquiry.id,
            entryId: entry.id,
            message: `分支 ${path} 的區域 CHECK 對應條目目前沒有失效模式文字。`,
          });
        }
      }
    }
  }

  for (const c of how.can || []) {
    if (!c?.sourceRef) continue;
    const { inquiry, entry } = findInquiryAndEntry(card, c.sourceRef.inquiryId, c.sourceRef.entryId);
    if (!inquiry || !entry) {
      warnings.push({
        code: "dangling-source-entry",
        itemId: c.id,
        message: `APPLY.CAN「${c.trigger || c.id}」的來源輸出條目已不存在。`,
      });
    } else if (!canRouteEntryToApply(inquiry)) {
      warnings.push({
        code: "apply-requires-method-inquiry",
        itemId: c.id,
        inquiryId: inquiry.id,
        entryId: entry.id,
        message: `APPLY.CAN「${c.trigger || c.id}」來自 ${inquiry.title}，但該探究目前未標記為「方法型探究」。`,
      });
    }
  }

  for (const chk of how.checks || []) {
    if (!chk?.failureModeSourceRef) continue;
    const { inquiry, entry } = findInquiryAndEntry(
      card,
      chk.failureModeSourceRef.inquiryId,
      chk.failureModeSourceRef.entryId,
    );
    if (!inquiry || !entry) {
      warnings.push({
        code: "dangling-source-entry",
        itemId: chk.id,
        message: `APPLY.CHECK「${chk.cue || chk.id}」的來源輸出條目已不存在。`,
      });
    } else if (!canRouteEntryFailureModeToCheck(entry)) {
      warnings.push({
        code: "check-requires-failure-mode",
        itemId: chk.id,
        inquiryId: inquiry.id,
        entryId: entry.id,
        message: `APPLY.CHECK「${chk.cue || chk.id}」對應條目目前沒有失效模式文字。`,
      });
    }
  }

  for (const ref of card.crossSystemRefs || []) {
    if (ref?.state === "linked" && ref.targetSystemId === card.id) {
      warnings.push({
        code: "self-cross-system-ref",
        itemId: ref.id,
        message: "跨系統引用必須指向「別的系統」，不可指向本系統自身。",
      });
    }
    if (ref?.sourceInquiryId && !inquiryById.has(ref.sourceInquiryId)) {
      // Keep non-fatal; user can remove or reassign.
    }
  }

  return warnings;
}

// =========================================================================
//  Cross-System References (跨系統引用) & 〔未建〕引用
// =========================================================================

/**
 * List strictly the citable targets exposed by ANOTHER knowledge system:
 *   讀法 (reading) | 視角 (perspective) | 輸出條目 (output-entry).
 * NOTE: 輸出.開頭一段 is NEVER citable and is intentionally excluded here.
 */
export function listCitableTargetsForSystem(targetCard: Record<string, any>): {
  readings: CitableTargetOption[];
  perspectives: CitableTargetOption[];
  outputEntries: CitableTargetOption[];
} {
  const normalized = ensureCardPaperModel(targetCard);
  const systemId = String(normalized.id || "");
  const systemTitle = String(normalized.title || systemId || "（未命名知識系統）");
  const what = (normalized as any).whatData || {};

  const readings: CitableTargetOption[] = (Array.isArray(what.readings) ? what.readings : []).map(
    (r: any, idx: number) => ({
      kind: "reading",
      systemId,
      systemTitle,
      itemId: String(r.id || `reading-${idx + 1}`),
      label: r.name?.trim() || `讀法 ${idx + 1}`,
      preview: String(r.description || ""),
    }),
  );

  const perspectives: CitableTargetOption[] = (
    Array.isArray(what.perspectives) ? what.perspectives : []
  ).map((p: any, idx: number) => ({
    kind: "perspective",
    systemId,
    systemTitle,
    itemId: String(p.id || `persp-${encodeURIComponent(systemId)}-${idx + 1}`),
    label: [p.code, p.label].filter((s) => typeof s === "string" && s.trim()).join(" · ") || `視角 ${idx + 1}`,
    preview: String(p.content || ""),
  }));

  // Strictly `inquiry.output.entries` — NEVER `inquiry.output.opening`.
  const outputEntries: CitableTargetOption[] = normalized.inquiries.flatMap(
    (inquiry, inqIdx) => {
      const inquiryTitle = inquiry.title?.trim() || `探究 ${inqIdx + 1}`;
      return (inquiry.output?.entries || []).map((entry, entryIdx) => ({
        kind: "output-entry" as const,
        systemId,
        systemTitle,
        inquiryId: inquiry.id,
        inquiryTitle,
        itemId: entry.id,
        label: `${inquiryTitle} · 條目 ${entryIdx + 1}${entry.title?.trim() ? `：${entry.title.trim()}` : ""}`,
        preview: entry.content,
        statusTag: formatStatusTag(entry.statusTag, entry.statusNote),
        failureMode: entry.failureMode,
      }));
    },
  );

  return { readings, perspectives, outputEntries };
}

export function createLinkedCrossSystemRef(
  sourceSystemId: string,
  input: {
    sourceField: CardPaperField;
    sourceInquiryId?: string;
    sourceSubSlot?: string;
    targetKind: CrossSystemRefTargetKind;
    targetSystemId: string;
    targetSystemTitle: string;
    targetInquiryId?: string;
    targetItemId: string;
    targetItemLabel: string;
    note?: string;
  },
): { ok: true; ref: CrossSystemRef } | { ok: false; reason: string } {
  if (!isValidTargetKind(input.targetKind)) {
    return { ok: false, reason: "跨系統引用只能指向別的系統的「讀法」、「視角」或「輸出條目」。" };
  }
  if (!input.targetSystemId || input.targetSystemId === sourceSystemId) {
    return { ok: false, reason: "跨系統引用必須指向「別的知識系統」，不能引用本系統自身。" };
  }
  if (!input.targetItemId) {
    return { ok: false, reason: "請選擇目標項目，或改建立〔未建〕引用。" };
  }
  return {
    ok: true,
    ref: {
      id: makeUid("xref"),
      sourceField: input.sourceField,
      ...(input.sourceField.startsWith("inquiry-") && input.sourceInquiryId
        ? { sourceInquiryId: input.sourceInquiryId }
        : {}),
      ...(input.sourceSubSlot?.trim() ? { sourceSubSlot: input.sourceSubSlot.trim() } : {}),
      targetKind: input.targetKind,
      state: "linked",
      targetSystemId: input.targetSystemId,
      targetSystemTitle: input.targetSystemTitle.trim() || input.targetSystemId,
      ...(input.targetKind === "output-entry" && input.targetInquiryId
        ? { targetInquiryId: input.targetInquiryId }
        : {}),
      targetItemId: input.targetItemId,
      targetItemLabel: input.targetItemLabel.trim() || input.targetItemId,
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    },
  };
}

export function createUnbuiltCrossSystemRef(input: {
  sourceField: CardPaperField;
  sourceInquiryId?: string;
  sourceSubSlot?: string;
  targetKind: CrossSystemRefTargetKind;
  targetSystemTitle: string;
  targetItemLabel?: string;
  note?: string;
}): CrossSystemRef {
  return {
    id: makeUid("xref"),
    sourceField: input.sourceField,
    ...(input.sourceField.startsWith("inquiry-") && input.sourceInquiryId
      ? { sourceInquiryId: input.sourceInquiryId }
      : {}),
    ...(input.sourceSubSlot?.trim() ? { sourceSubSlot: input.sourceSubSlot.trim() } : {}),
    targetKind: isValidTargetKind(input.targetKind) ? input.targetKind : "output-entry",
    state: "unbuilt",
    targetSystemTitle: input.targetSystemTitle.trim() || "（待建知識系統）",
    targetItemLabel: (input.targetItemLabel || "").trim() || `待建${CROSS_SYSTEM_TARGET_KIND_LABELS[input.targetKind]}`,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
  };
}

export function resolveCrossSystemRef(
  ref: CrossSystemRef,
  allCards: Array<Record<string, any>>,
  sourceCardId?: string,
): ResolvedCrossSystemRef {
  if (ref.state === "unbuilt") {
    return {
      ref,
      status: "unbuilt",
      systemTitle: ref.targetSystemTitle || "（待建知識系統）",
      itemLabel: ref.targetItemLabel || `待建${CROSS_SYSTEM_TARGET_KIND_LABELS[ref.targetKind]}`,
    };
  }
  if (sourceCardId && ref.targetSystemId === sourceCardId) {
    return {
      ref,
      status: "invalid-self",
      systemTitle: ref.targetSystemTitle || sourceCardId,
      itemLabel: ref.targetItemLabel || "",
    };
  }
  const target = allCards.find((c) => c && c.id === ref.targetSystemId);
  if (!target) {
    return {
      ref,
      status: "missing-system",
      systemTitle: ref.targetSystemTitle || ref.targetSystemId || "（未建系統）",
      itemLabel: ref.targetItemLabel || "",
    };
  }
  const normalizedTarget = ensureCardPaperModel(target);
  const systemTitle = String(normalizedTarget.title || target.id);
  const what = (normalizedTarget as any).whatData || {};

  if (ref.targetKind === "reading") {
    const reading = (what.readings || []).find((r: any) => r?.id === ref.targetItemId);
    if (!reading) {
      return { ref, status: "missing-item", systemTitle, itemLabel: ref.targetItemLabel || "" };
    }
    return {
      ref,
      status: "resolved",
      systemTitle,
      itemLabel: reading.name || ref.targetItemLabel || "",
      previewText: reading.description || "",
    };
  }

  if (ref.targetKind === "perspective") {
    const persp = (what.perspectives || []).find((p: any) => p?.id === ref.targetItemId);
    if (!persp) {
      return { ref, status: "missing-item", systemTitle, itemLabel: ref.targetItemLabel || "" };
    }
    const label =
      [persp.code, persp.label].filter((s) => typeof s === "string" && s.trim()).join(" · ") ||
      ref.targetItemLabel ||
      "";
    return {
      ref,
      status: "resolved",
      systemTitle,
      itemLabel: label,
      previewText: persp.content || "",
    };
  }

  // output-entry (strictly entries[], never opening)
  const inquiry = ref.targetInquiryId
    ? normalizedTarget.inquiries.find((i) => i.id === ref.targetInquiryId)
    : normalizedTarget.inquiries.find((i) =>
        (i.output?.entries || []).some((e) => e.id === ref.targetItemId),
      );
  const entryIndex = inquiry
    ? (inquiry.output?.entries || []).findIndex((e) => e.id === ref.targetItemId)
    : -1;
  const entry = inquiry && entryIndex >= 0 ? inquiry.output.entries[entryIndex] : undefined;
  if (!inquiry || !entry) {
    return { ref, status: "missing-item", systemTitle, itemLabel: ref.targetItemLabel || "" };
  }
  return {
    ref,
    status: "resolved",
    systemTitle,
    inquiryTitle: inquiry.title,
    itemLabel: `${inquiry.title} · 條目 ${entryIndex + 1}${entry.title?.trim() ? `：${entry.title.trim()}` : ""}`,
    previewText: entry.content,
    statusTag: entry.statusTag,
    statusNote: entry.statusNote,
    failureMode: entry.failureMode,
  };
}

/** All 〔未建〕 and unresolved/dangling references to display inside 卡頭. */
export function getUnbuiltAndDanglingRefs(
  card: Record<string, any>,
  allCards: Array<Record<string, any>>,
): ResolvedCrossSystemRef[] {
  const refs: CrossSystemRef[] = Array.isArray(card.crossSystemRefs) ? card.crossSystemRefs : [];
  return refs
    .map((ref) => resolveCrossSystemRef(ref, allCards, card.id))
    .filter(
      (res) =>
        res.status === "unbuilt" ||
        res.status === "missing-system" ||
        res.status === "missing-item",
    );
}

/** Incoming citations from OTHER knowledge systems targeting a specific item on this card. */
export function getIncomingCrossSystemRefs(
  targetCardId: string,
  targetKind: CrossSystemRefTargetKind,
  targetItemId: string,
  allCards: Array<Record<string, any>>,
): Array<{ sourceSystemId: string; sourceSystemTitle: string; ref: CrossSystemRef }> {
  const incoming: Array<{ sourceSystemId: string; sourceSystemTitle: string; ref: CrossSystemRef }> = [];
  for (const other of allCards) {
    if (!other || other.id === targetCardId) continue;
    const refs: CrossSystemRef[] = Array.isArray(other.crossSystemRefs) ? other.crossSystemRefs : [];
    for (const ref of refs) {
      if (
        ref.state === "linked" &&
        ref.targetSystemId === targetCardId &&
        ref.targetKind === targetKind &&
        ref.targetItemId === targetItemId
      ) {
        incoming.push({
          sourceSystemId: other.id,
          sourceSystemTitle: other.title || other.id,
          ref,
        });
      }
    }
  }
  return incoming;
}

export function formatSourceFieldLabel(
  card: Record<string, any>,
  sourceField: CardPaperField,
  sourceInquiryId?: string,
  sourceSubSlot?: string,
): string {
  const base = CARD_PAPER_FIELD_LABELS[sourceField] || sourceField;
  let label = base;
  if (sourceField.startsWith("inquiry-") && sourceInquiryId) {
    const inquiries: InquiryGroup[] = Array.isArray(card.inquiries) ? card.inquiries : [];
    const idx = inquiries.findIndex((i) => i.id === sourceInquiryId);
    const inqTitle = idx >= 0 ? inquiries[idx].title?.trim() || `探究 ${idx + 1}` : "探究";
    label = `${inqTitle} · ${base}`;
  }
  return sourceSubSlot?.trim() ? `${label}（${sourceSubSlot.trim()}）` : label;
}
