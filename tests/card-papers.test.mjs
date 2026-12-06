import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Module } from "node:module";
import ts from "typescript";

const here = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.resolve(here, "../src/lib/cardPapers.ts");
const source = readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const loaded = new Module(sourcePath);
loaded.filename = sourcePath;
loaded.paths = Module._nodeModulePaths(path.dirname(sourcePath));
loaded._compile(compiled, sourcePath);

const {
  attachLegacyProcessLogsToCard,
  canRouteEntryFailureModeToCheck,
  canRouteEntryToApply,
  canRouteEntryToKnowledgePoint,
  canRouteEntryToPerspective,
  canRouteEntryToReading,
  createEmptyInquiry,
  createEmptyOutputEntry,
  createLinkedCrossSystemRef,
  createUnbuiltCrossSystemRef,
  ensureCardPaperModel,
  findBranchesReferencingReading,
  findOutputEntryRoutes,
  getIncomingCrossSystemRefs,
  getUnbuiltAndDanglingRefs,
  listCitableTargetsForSystem,
  migrateCardToV10,
  migrateCardToV9,
  resolveCrossSystemRef,
  routeOutputEntryFailureModeToCheck,
  routeOutputEntryToApplyBranch,
  routeOutputEntryToApplyCan,
  routeOutputEntryToKnowledgePoint,
  routeOutputEntryToPerspective,
  routeOutputEntryToReading,
  toggleBranchReadingRef,
  unrouteOutputEntryFailureModeFromCheck,
  unrouteOutputEntryFromApplyBranch,
  unrouteOutputEntryFromApplyCan,
  unrouteOutputEntryFromKnowledgePoint,
  unrouteOutputEntryFromPerspective,
  unrouteOutputEntryFromReading,
  validateKnowledgeSystemRoutes,
} = loaded.exports;

test("v8 narrative migrates into v10 knowledge system without discarding legacy fields", () => {
  const legacy = {
    id: "legacy-card",
    title: "舊卡",
    backgroundDescription: "背景脈絡",
    backgroundData: { situation: "情境", preciseObject: "對象", preciseQuestion: "問題" },
    constructionThinking: "構造思路",
    plan: { steps: [{ label: "先看邊界", rationale: "排除退化情況" }], ranges: "範圍註記" },
    candidate: { requirement: "需求", candidateForm: "候選", motivation: "動機" },
    whyData: { confidenceBefore: 2, closedBookDraft: "閉卷草稿", fullReasoning: "完整推導", confidenceAfter: 4 },
    whatData: {
      summary: "核心本質摘要",
      perspectives: [{ code: "A", label: "幾何視角", content: "用面積看" }],
      readings: [{ id: "r1", name: "守恆讀法", description: "總量不變" }],
    },
  };
  const migrated = migrateCardToV10(legacy);
  const viaAlias = migrateCardToV9(legacy);
  const inquiry = migrated.inquiries[0];

  assert.equal(viaAlias.paperModelVersion, 10);
  assert.equal(migrated.paperModelVersion, 10);
  assert.match(migrated.systemSituation, /情境/);
  assert.match(migrated.systemSituation, /精確對象/);
  assert.equal(inquiry.contextRef.kind, "system-situation");
  assert.match(inquiry.steps[0].content, /構造思路/);
  assert.match(inquiry.steps[0].content, /舊版計畫/);
  assert.match(inquiry.steps[0].content, /候選形式/);
  assert.match(inquiry.steps[1].content, /完整推導/);
  assert.equal(inquiry.steps[0].kind, "thinking");
  assert.equal(inquiry.steps[1].kind, "derivation");
  assert.ok(inquiry.steps[1].connectionToPrevious);
  assert.equal(migrated.whatData.knowledgePoints.length, 1);
  assert.equal(migrated.whatData.knowledgePoints[0].content, "核心本質摘要");
  assert.ok(typeof migrated.whatData.perspectives[0].id === "string" && migrated.whatData.perspectives[0].id.length > 0);
  assert.equal(migrated.backgroundDescription, legacy.backgroundDescription);
  assert.deepEqual(migrated.whyData, legacy.whyData);
});

test("v9 card migrates cleanly to v10 preserving notes, recovery, string output, and legacy logs without resurrecting deleted logs", () => {
  const v9Card = {
    id: "v9-card",
    title: "v9 卡片",
    paperModelVersion: 9,
    inquiries: [
      {
        id: "inq-1",
        title: "探究 1",
        situation: "系統主情境",
        steps: [{ id: "s1", kind: "thinking", content: "思路一" }],
        organization: "整理內容",
        recovery: "v9 回收內容",
        output: "v9 字串輸出",
      },
      {
        id: "inq-2",
        title: "探究 2",
        situation: "第二個不同情境切角",
        steps: [{ id: "s2", kind: "thinking", content: "思路二" }],
        output: "",
      },
    ],
    papers: [
      { id: "v9-card:inquiry-situation:inq-1", number: 2, field: "inquiry-situation", inquiryId: "inq-1", contentRef: "inquiries/inq-1/situation", note: "情境紙備註" },
      { id: "v9-card:process-log", number: 10, field: "process-log", contentRef: "processLogs", note: "舊日誌紙備註" },
    ],
  };

  const migrated = migrateCardToV10(v9Card);
  assert.equal(migrated.paperModelVersion, 10);
  assert.equal(migrated.systemSituation, "系統主情境");
  assert.equal(migrated.inquiries[0].legacyRecovery, "v9 回收內容");
  assert.equal(migrated.inquiries[0].output.opening, "");
  assert.equal(migrated.inquiries[0].output.entries.length, 1);
  assert.equal(migrated.inquiries[0].output.entries[0].content, "v9 字串輸出");
  assert.equal(migrated.inquiries[0].output.entries[0].statusTag, "[地位:待標註]");
  assert.equal(migrated.inquiries[0].output.entries[0].failureMode, "");
  assert.match(migrated.inquiries[1].contextRef.note, /第二個不同情境切角/);

  const remappedCtxPaper = migrated.papers.find((p) => p.field === "inquiry-context-ref" && p.inquiryId === "inq-1");
  const remappedLogPaper = migrated.papers.find((p) => p.field === "inquiry-process-log" && p.inquiryId === "inq-1");
  assert.equal(remappedCtxPaper?.note, "情境紙備註");
  assert.equal(remappedLogPaper?.note, "舊日誌紙備註");

  const workspaceLogs = [
    { id: "log-1", cardId: "v9-card", logType: "[增量]", title: "初次補充", createdAt: "2026-01-01T00:00:00.000Z" },
    { id: "log-other", cardId: "other-card", logType: "[增量]", title: "別卡", createdAt: "2026-01-01T00:00:00.000Z" },
  ];
  const withLogs = attachLegacyProcessLogsToCard(v9Card, migrated, workspaceLogs);
  assert.equal(withLogs.inquiries[0].processLogs.length, 1);
  assert.equal(withLogs.inquiries[0].processLogs[0].id, "log-1");

  // Once on v10, deleting the log stays deleted (must not resurrect from legacy workspace processLogs)
  const deletedByUser = {
    ...withLogs,
    inquiries: withLogs.inquiries.map((inq, idx) => (idx === 0 ? { ...inq, processLogs: [] } : inq)),
  };
  const afterReload = attachLegacyProcessLogsToCard(deletedByUser, ensureCardPaperModel(deletedByUser), workspaceLogs);
  assert.equal(afterReload.inquiries[0].processLogs.length, 0);
});

test("v10 paper index contains exact 10 base fields, is referentially idempotent, and re-numbers on added inquiry", () => {
  const one = ensureCardPaperModel({ id: "card-one", title: "一張卡" });
  assert.equal(one.papers.length, 10);
  assert.equal(ensureCardPaperModel(one), one, "normalized model is referentially idempotent");
  assert.deepEqual(
    one.papers.map((paper) => paper.field),
    [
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
    ],
  );
  assert.equal(one.papers[1].contentRef, "systemSituation");
  assert.match(one.papers[2].contentRef, /\/contextRef$/);
  assert.match(one.papers[6].contentRef, /\/processLogs$/);
  assert.equal(one.papers[7].contentRef, "whatData");
  assert.equal(one.papers[8].contentRef, "howData");

  const noteId = one.papers[2].id;
  const noted = ensureCardPaperModel({
    ...one,
    papers: one.papers.map((paper) => (paper.id === noteId ? { ...paper, note: "從例子開始" } : paper)),
  });
  assert.equal(noted.papers[2].id, noteId);
  assert.equal(noted.papers[2].note, "從例子開始");

  const two = ensureCardPaperModel({
    ...noted,
    inquiries: [...noted.inquiries, createEmptyInquiry(2, "inquiry-second")],
  });
  assert.equal(two.papers.length, 15);
  assert.equal(two.papers[2].note, "從例子開始");
  assert.equal(two.papers[12].field, "what");
  assert.deepEqual(
    two.papers.map((paper) => paper.number),
    Array.from({ length: 15 }, (_, index) => index + 1),
  );
});

test("inquiry step normalization enforces alternating thinking and derivation", () => {
  const normalized = ensureCardPaperModel({
    id: "card-steps",
    inquiries: [
      {
        id: "inquiry-a",
        title: "探究 A",
        steps: [
          { id: "a", kind: "derivation", content: "一" },
          { id: "b", kind: "thinking", content: "二" },
          { id: "c", kind: "thinking", content: "三" },
        ],
      },
    ],
  });
  assert.deepEqual(
    normalized.inquiries[0].steps.map((step) => step.kind),
    ["thinking", "derivation", "thinking"],
  );
  assert.deepEqual(
    normalized.inquiries[0].steps.map((step) => step.content),
    ["一", "二", "三"],
  );
  assert.equal(normalized.inquiries[0].steps[0].connectionToPrevious, undefined);
  assert.equal(typeof normalized.inquiries[0].steps[1].connectionToPrevious, "string");
});

test("output routing strictly enforces v10 source rules, branch→reading refs, and warns on drifted contextRef", () => {
  const eSys = createEmptyOutputEntry("e-sys", {
    title: "核心守恆律",
    content: "孤立系統總動量守恆",
    statusTag: "[地位:證明]",
    failureMode: "若有淨外力作用則失效",
  });
  const inqSys = {
    ...createEmptyInquiry(1, "inq-sys", { contextRef: { kind: "system-situation" } }),
    output: { opening: "回到雙球碰撞，速度交換不變", entries: [eSys] },
  };
  let card = ensureCardPaperModel({
    id: "sys-momentum",
    title: "動量守恆",
    systemSituation: "無外力雙球碰撞",
    inquiries: [inqSys],
  });

  // System-situation inquiry can route to WHAT.知識點, NOT WHAT.讀法 / WHAT.視角 / APPLY
  assert.equal(canRouteEntryToKnowledgePoint(card.inquiries[0]), true);
  assert.equal(canRouteEntryToReading(card.inquiries[0]), false);
  assert.equal(canRouteEntryToPerspective(card.inquiries[0]), false);
  assert.equal(canRouteEntryToApply(card.inquiries[0]), false);
  assert.equal(canRouteEntryFailureModeToCheck(eSys), true);

  assert.equal(routeOutputEntryToReading(card, "inq-sys", "e-sys").ok, false);
  assert.equal(routeOutputEntryToPerspective(card, "inq-sys", "e-sys").ok, false);
  assert.equal(routeOutputEntryToApplyBranch(card, "inq-sys", "e-sys").ok, false);
  assert.equal(routeOutputEntryToApplyCan(card, "inq-sys", "e-sys").ok, false);

  // Route e-sys to WHAT.知識點 (author chooses to collect) — idempotent
  const rKp = routeOutputEntryToKnowledgePoint(card, "inq-sys", "e-sys");
  assert.equal(rKp.ok, true);
  card = ensureCardPaperModel({ ...card, ...rKp.patch });
  const kpId = card.whatData.knowledgePoints[0].id;
  assert.equal(card.whatData.knowledgePoints.length, 1);
  assert.equal(routeOutputEntryToKnowledgePoint(card, "inq-sys", "e-sys").alreadyRouted, true);

  // Route failureMode of e-sys to APPLY.CHECK
  const rCheck = routeOutputEntryFailureModeToCheck(card, "inq-sys", "e-sys");
  assert.equal(rCheck.ok, true);
  card = ensureCardPaperModel({ ...card, ...rCheck.patch });
  assert.equal(card.howData.checks.length, 1);
  assert.match(card.howData.checks[0].check, /淨外力/);

  // Add second inquiry referencing that knowledge point, plus a method inquiry
  const eKp = createEmptyOutputEntry("e-kp", {
    title: "質心系讀法",
    content: "總動量為零代表質心等速運動",
    statusTag: "[地位:證明]",
    failureMode: "",
  });
  const eMethod = createEmptyOutputEntry("e-method", {
    title: "碰撞列式步驟",
    content: "先選系統再檢查外力衝量",
    statusTag: "[地位:約定]",
    failureMode: "忽略地面摩擦力",
  });
  card = ensureCardPaperModel({
    ...card,
    inquiries: [
      ...card.inquiries,
      {
        ...createEmptyInquiry(2, "inq-kp", {
          contextRef: { kind: "knowledge-point", knowledgePointId: kpId },
        }),
        output: { opening: "回到此知識點", entries: [eKp] },
      },
      {
        ...createEmptyInquiry(3, "inq-method", {
          contextRef: { kind: "system-situation" },
          isMethodInquiry: true,
        }),
        output: { opening: "解題收束", entries: [eMethod] },
      },
    ],
  });

  // Knowledge-point inquiry can route to WHAT.讀法 & WHAT.視角, NOT WHAT.知識點
  assert.equal(routeOutputEntryToKnowledgePoint(card, "inq-kp", "e-kp").ok, false);
  const rRead = routeOutputEntryToReading(card, "inq-kp", "e-kp");
  assert.equal(rRead.ok, true);
  card = ensureCardPaperModel({ ...card, ...rRead.patch });
  const rPersp = routeOutputEntryToPerspective(card, "inq-kp", "e-kp");
  assert.equal(rPersp.ok, true);
  card = ensureCardPaperModel({ ...card, ...rPersp.patch });
  const readingId = card.whatData.readings[0].id;
  assert.equal(card.whatData.readings.length, 1);
  assert.equal(card.whatData.perspectives.length, 1);
  assert.equal(card.whatData.readings[0].targetKnowledgePointId, kpId);
  assert.equal(card.whatData.perspectives[0].targetKnowledgePointId, kpId);

  // Empty failureMode cannot be routed to CHECK
  assert.equal(routeOutputEntryFailureModeToCheck(card, "inq-kp", "e-kp").ok, false);

  // Method inquiry can route to APPLY.分支 and APPLY.CAN
  const rBranch = routeOutputEntryToApplyBranch(card, "inq-method", "e-method");
  assert.equal(rBranch.ok, true);
  card = ensureCardPaperModel({ ...card, ...rBranch.patch });
  const rCan = routeOutputEntryToApplyCan(card, "inq-method", "e-method");
  assert.equal(rCan.ok, true);
  card = ensureCardPaperModel({ ...card, ...rCan.patch });
  assert.equal(card.howData.branches.length, 1);
  assert.equal(card.howData.can.length, 1);
  const branchId = card.howData.branches[0].id;

  // 分支 ──→ 引用 WHAT.讀法 + reverse lookup
  card = ensureCardPaperModel({
    ...card,
    howData: {
      ...card.howData,
      branches: toggleBranchReadingRef(card.howData.branches, branchId, readingId),
    },
  });
  assert.deepEqual(card.howData.branches[0].readingRefIds, [readingId]);
  assert.equal(findBranchesReferencingReading(card, readingId).length, 1);
  assert.equal(validateKnowledgeSystemRoutes(card).length, 0);

  // Changing inquiry isMethodInquiry produces non-destructive validation warning
  const drifted = {
    ...card,
    inquiries: card.inquiries.map((inq) =>
      inq.id === "inq-method" ? { ...inq, isMethodInquiry: false } : inq,
    ),
  };
  const warnings = validateKnowledgeSystemRoutes(drifted);
  assert.ok(warnings.some((w) => w.code === "apply-requires-method-inquiry" && w.inquiryId === "inq-method"));

  // Check reverse route map & unroute cleanup
  assert.equal(findOutputEntryRoutes(card, "inq-sys", "e-sys").knowledgePointIds.length, 1);
  card = ensureCardPaperModel({ ...card, ...unrouteOutputEntryFromKnowledgePoint(card, "inq-sys", "e-sys") });
  card = ensureCardPaperModel({ ...card, ...unrouteOutputEntryFromReading(card, "inq-kp", "e-kp") });
  card = ensureCardPaperModel({ ...card, ...unrouteOutputEntryFromPerspective(card, "inq-kp", "e-kp") });
  card = ensureCardPaperModel({ ...card, ...unrouteOutputEntryFromApplyBranch(card, "inq-method", "e-method") });
  card = ensureCardPaperModel({ ...card, ...unrouteOutputEntryFromApplyCan(card, "inq-method", "e-method") });
  card = ensureCardPaperModel({ ...card, ...unrouteOutputEntryFailureModeFromCheck(card, "inq-sys", "e-sys") });
  assert.equal(card.whatData.knowledgePoints.length, 0);
  assert.equal(card.whatData.readings.length, 0);
  assert.equal(card.whatData.perspectives.length, 0);
  assert.equal(card.howData.branches.length, 0);
  assert.equal(card.howData.can.length, 0);
  assert.equal(card.howData.checks.length, 0);
});

test("cross-system refs cite only reading | perspective | output-entry (never opening), block self-refs, and track 〔未建〕 & dangling refs", () => {
  const targetEntry = createEmptyOutputEntry("te-1", {
    title: "可引用條目",
    content: "能量守恆條目內文",
    statusTag: "[地位:證明]",
    failureMode: "非保守力作功",
  });
  const sysB = ensureCardPaperModel({
    id: "sys-b",
    title: "能量守恆",
    whatData: {
      summary: "摘要",
      readings: [{ id: "rb-1", name: "功與能讀法", description: "作功等於動能變化" }],
      perspectives: [{ id: "pb-1", code: "A", label: "時間平移對稱", content: "諾特定理" }],
    },
    inquiries: [
      {
        ...createEmptyInquiry(1, "inqb-1"),
        output: {
          opening: "SECRET_OPENING_MUST_NOT_BE_CITABLE",
          entries: [targetEntry],
        },
      },
    ],
  });

  const citable = listCitableTargetsForSystem(sysB);
  const allTargets = [...citable.readings, ...citable.perspectives, ...citable.outputEntries];
  assert.deepEqual(
    allTargets.map((t) => `${t.kind}:${t.itemId}`),
    ["reading:rb-1", "perspective:pb-1", "output-entry:te-1"],
  );
  assert.ok(allTargets.every((t) => !t.preview.includes("SECRET_OPENING_MUST_NOT_BE_CITABLE")));

  // Reject self-reference
  const selfRes = createLinkedCrossSystemRef("sys-b", {
    sourceField: "what",
    targetKind: "reading",
    targetSystemId: "sys-b",
    targetSystemTitle: "能量守恆",
    targetItemId: "rb-1",
    targetItemLabel: "功與能讀法",
  });
  assert.equal(selfRes.ok, false);

  const linkedRes = createLinkedCrossSystemRef("sys-a", {
    sourceField: "inquiry-reasoning",
    sourceInquiryId: "inqa-1",
    targetKind: "output-entry",
    targetSystemId: "sys-b",
    targetSystemTitle: "能量守恆",
    targetInquiryId: "inqb-1",
    targetItemId: "te-1",
    targetItemLabel: "可引用條目",
    note: "引用能量守恆的條目",
  });
  assert.equal(linkedRes.ok, true);

  const unbuiltRef = createUnbuiltCrossSystemRef({
    sourceField: "system-situation",
    targetKind: "perspective",
    targetSystemTitle: "諾特定理",
    targetItemLabel: "對稱性視角",
  });

  const danglingRes = createLinkedCrossSystemRef("sys-a", {
    sourceField: "apply",
    targetKind: "reading",
    targetSystemId: "sys-b",
    targetSystemTitle: "能量守恆",
    targetItemId: "missing-reading",
    targetItemLabel: "已刪除讀法",
  });
  assert.equal(danglingRes.ok, true);

  const sysA = ensureCardPaperModel({
    id: "sys-a",
    title: "動量守恆",
    crossSystemRefs: [linkedRes.ref, unbuiltRef, danglingRes.ref],
  });
  const all = [sysA, sysB];

  assert.equal(resolveCrossSystemRef(linkedRes.ref, all, "sys-a").status, "resolved");
  assert.equal(resolveCrossSystemRef(unbuiltRef, all, "sys-a").status, "unbuilt");
  assert.equal(resolveCrossSystemRef(danglingRes.ref, all, "sys-a").status, "missing-item");

  const unresolved = getUnbuiltAndDanglingRefs(sysA, all);
  assert.equal(unresolved.length, 2);
  assert.deepEqual(
    unresolved.map((u) => u.status).sort(),
    ["missing-item", "unbuilt"],
  );

  const incoming = getIncomingCrossSystemRefs("sys-b", "output-entry", "te-1", all);
  assert.equal(incoming.length, 1);
  assert.equal(incoming[0].sourceSystemId, "sys-a");
});
