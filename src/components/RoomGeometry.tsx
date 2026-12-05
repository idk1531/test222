"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import type { StudySceneApi } from "./StudyScene";
import type { CanvasObjectData } from "./InfiniteCanvas";
import type { CardData } from "./KnowledgeCardNode";
import {
  BLINDS,
  CABINET,
  CABINET_FOOTPRINT,
  canvasSizeForPlane,
  DESK,
  DESK_FOOTPRINT,
  DESK_PREVIEW_PLANE,
  FIDELITY,
  LOOK,
  makeColliderBox,
  MARBLE_ROUGH,
  NESTED_CITY,
  PALETTE,
  ROOM,
  TEXTURES,
  WINDOW,
  type TextureKey,
} from "@/lib/room3d";
import { attachPhotoMap, type AttachOptions } from "@/lib/roomTextures";
import { canvasCJKFont, ensureCanvasCJKFont } from "@/lib/fonts";

// ================= 程式化貼圖（canvas → CanvasTexture） =================

function canvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: { srgb?: boolean; anisotropy?: number } = {}
): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (ctx) draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = opts.anisotropy ?? 4;
  return tex;
}

/** 為照片 albedo 補上低對比的線性凹凸／粗糙度資料，讓大面材質能接住側光。 */
function drawSurfaceDetail(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: "plaster" | "oak" | "marble",
  roughness: boolean
) {
  const base = roughness ? 247 : 128;
  ctx.fillStyle = `rgb(${base},${base},${base})`;
  ctx.fillRect(0, 0, w, h);
  let seed = (kind === "plaster" ? 0x13579b : kind === "oak" ? 0x2468ac : 0x3579bd) + (roughness ? 7919 : 0);
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  const ink = roughness ? 0.045 : 0.2;

  if (kind === "oak") {
    const rows = 6;
    const rowHeight = h / rows;
    for (let row = 0; row < rows; row++) {
      const seam = roughness ? 0.04 : 0.28;
      ctx.fillStyle = `rgba(18,14,10,${seam})`;
      ctx.fillRect(0, row * rowHeight, w, Math.max(1, h / 320));
      ctx.fillRect(((row * 173) % w), row * rowHeight, Math.max(1, w / 320), rowHeight);
      for (let line = 0; line < Math.max(12, Math.round(w / 18)); line++) {
        const y = row * rowHeight + random() * rowHeight;
        ctx.strokeStyle = `rgba(${random() > 0.5 ? "255,255,255" : "22,16,10"},${ink * (0.35 + random() * 0.65)})`;
        ctx.lineWidth = roughness ? 0.6 : 0.7 + random() * 0.8;
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 32; x <= w; x += 32) {
          ctx.lineTo(x, y + Math.sin(x * 0.018 + line) * (roughness ? 0.5 : 1.8));
        }
        ctx.stroke();
      }
    }
    return;
  }

  const speckles = Math.max(800, Math.round((w * h) / (kind === "plaster" ? 14 : 24)));
  for (let i = 0; i < speckles; i++) {
    const light = random() > 0.5;
    const alpha = (roughness ? 0.035 : kind === "plaster" ? 0.16 : 0.07) * (0.35 + random() * 0.65);
    ctx.fillStyle = `rgba(${light ? "255,255,255" : "20,18,16"},${alpha})`;
    const size = kind === "plaster" ? 0.45 + random() * 1.3 : 0.5 + random() * 1.8;
    ctx.fillRect(random() * w, random() * h, size, size);
  }
  if (kind === "plaster") {
    const dabs = Math.max(60, Math.round((w * h) / 1100));
    for (let i = 0; i < dabs; i++) {
      ctx.fillStyle = `rgba(${random() > 0.5 ? "255,255,255" : "36,30,24"},${roughness ? 0.018 : 0.075})`;
      ctx.beginPath();
      ctx.ellipse(random() * w, random() * h, 1 + random() * 3, 0.6 + random() * 2, random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function makeSurfaceDetailMaps(
  kind: "plaster" | "oak" | "marble",
  size: number,
  repeat: readonly [number, number],
  anisotropy: number
): { bump: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const make = (roughness: boolean) => {
    const texture = canvasTexture(
      size,
      size,
      (ctx, w, h) => drawSurfaceDetail(ctx, w, h, kind, roughness),
      { srgb: false, anisotropy }
    );
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
    return texture;
  };
  return { bump: make(false), roughness: make(true) };
}

/** 細顆粒牆面（米白＋低對比斑點） */
function drawPlaster(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 5200; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? "rgba(120,96,64,0.05)" : "rgba(255,255,255,0.06)";
    ctx.fillRect(Math.random() * w, Math.random() * h, 1.4, 1.4);
  }
}

/** 地板：淺橡木拼板（板條沿 X，板縫＋木紋） */
function drawFloorPlanks(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const rows = 6;
  const rh = h / rows;
  for (let r = 0; r < rows; r++) {
    const tone = 0.92 + ((r * 37) % 10) * 0.012;
    ctx.fillStyle = `rgb(${Math.round(217 * tone)},${Math.round(185 * tone)},${Math.round(138 * tone)})`;
    ctx.fillRect(0, r * rh, w, rh);
    // 木紋
    for (let i = 0; i < 26; i++) {
      const y = r * rh + Math.random() * rh;
      ctx.strokeStyle = "rgba(138,100,64,0.16)";
      ctx.lineWidth = 0.6 + Math.random();
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 40) {
        ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * 1.8);
      }
      ctx.stroke();
    }
    // 板縫
    ctx.fillStyle = "rgba(110,77,49,0.55)";
    ctx.fillRect(0, r * rh, w, 1.6);
    // 板接合（錯開）
    const joint = ((r * 173) % w);
    ctx.fillRect(joint, r * rh, 1.6, rh);
  }
}

/** 大理石板：淺灰底＋柔和灰紋＋1.2×1.2 m 大板縫（程序化退回底） */
function drawMarble(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = "#e7e6e2";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = `rgba(150,150,146,${0.05 + Math.random() * 0.1})`;
    ctx.lineWidth = 0.6 + Math.random() * 2.2;
    ctx.beginPath();
    let x = Math.random() * w;
    let y = -10;
    ctx.moveTo(x, y);
    while (y < h + 10) {
      x += (Math.random() - 0.5) * 26;
      y += 8 + Math.random() * 16;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? "rgba(120,120,116,0.05)" : "rgba(255,255,255,0.08)";
    ctx.fillRect(Math.random() * w, Math.random() * h, 1.6, 1.6);
  }
  // 大板縫（假設貼圖對應 2.4×2.4 m → 一條中線＝1.2 m 板）
  ctx.fillStyle = "rgba(120,118,112,0.45)";
  ctx.fillRect(0, 0, w, 1.4);
  ctx.fillRect(w / 2, 0, 1.4, h);
}

const DESK_PREVIEW_WIDTH = DESK_PREVIEW_PLANE.width;
const DESK_PREVIEW_HEIGHT = DESK_PREVIEW_PLANE.height;
const DESK_PREVIEW_CANVAS = canvasSizeForPlane(
  DESK_PREVIEW_WIDTH,
  DESK_PREVIEW_HEIGHT,
  Math.round(640 * DESK_PREVIEW_HEIGHT / DESK_PREVIEW_WIDTH)
);

function fitCanvasFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  family: string,
  weight: number,
  preferredSize: number,
  maxWidth: number,
  minSize = 8
): number {
  for (let size = Math.max(minSize, Math.floor(preferredSize)); size >= minSize; size--) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  ctx.font = `${weight} ${minSize}px ${family}`;
  return minSize;
}

/**
 * 桌面「畫布預覽」貼圖（房間模式用，非互動）：
 * 把畫布物件的配置／標題畫成紙面縮圖。點擊進入工作視角後即為真實畫布。
 */
function drawDeskPreview(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  objects: CanvasObjectData[],
  cards: CardData[]
) {
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(0, 0, w, h);
  const objs = objects.filter((o) => !o.isHidden);
  if (objs.length === 0) {
    ctx.fillStyle = "#8a7a66";
    ctx.font = `600 22px ${canvasCJKFont()}`;
    ctx.textAlign = "center";
    ctx.fillText("畫布是空的", w / 2, h / 2 - 26);
    ctx.font = `500 16px ${canvasCJKFont()}`;
    ctx.fillText("點擊桌面進入工作視角，使用上方「＋」新增卡片", w / 2, h / 2 + 4);
    return;
  }
  // 邊界 → 貼齊紙面（留白 30px）
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const o of objs) {
    minX = Math.min(minX, o.x);
    minY = Math.min(minY, o.y);
    maxX = Math.max(maxX, o.x + (o.width || 200));
    maxY = Math.max(maxY, o.y + (o.height || 160));
  }
  const pad = 40;
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const scale = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh, 1.4);
  const ox = (w - bw * scale) / 2 - minX * scale;
  const oy = (h - bh * scale) / 2 - minY * scale;
  const titleOf = (o: CanvasObjectData) =>
    String(cards.find((c) => c.id === o.cardId)?.title || o.content?.title || "");
  for (const o of objs) {
    const x = o.x * scale + ox;
    const y = o.y * scale + oy;
    const ow = Math.max(26, (o.width || 200) * scale);
    const oh = Math.max(20, (o.height || 160) * scale);
    const accent = String(o.style?.accentColor || "#3b82f6");
    // 卡片紙
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1, 2 * scale);
    roundRect(ctx, x, y, ow, oh, 6 * scale);
    ctx.fill();
    ctx.stroke();
    // 標題自動縮字級以符合紙面寬度，不使用 fillText(maxWidth) 非等比壓縮字形。
    ctx.fillStyle = "#44403c";
    ctx.textAlign = "left";
    const title = titleOf(o) || "（未命名）";
    const titleFontSize = fitCanvasFontSize(
      ctx,
      title,
      canvasCJKFont(),
      600,
      Math.max(9, 11 * scale),
      Math.max(12, ow - 12 * scale)
    );
    ctx.font = `600 ${titleFontSize}px ${canvasCJKFont()}`;
    ctx.fillText(title, x + 6 * scale, y + 14 * scale);
    // 頂端色條（節點主色）
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, ow, Math.max(2, 3 * scale));
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ================= 場景建立 =================

type Disposer = () => void;

function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: { cast?: boolean; receive?: boolean; collidable?: boolean } = {}
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = opts.cast !== false;
  m.receiveShadow = opts.receive !== false;
  if (opts.collidable !== false) {
    m.userData.collisionBoxes = [makeColliderBox({ x, z }, w, d, y - h / 2, y + h / 2)];
  }
  return m;
}

/**
 * 書房環境與家具幾何：北側高窗玻璃幕牆、桌面／櫃體，以及畫布預覽。
 * 開放梯形地面與書房家具由此元件建立；梯形外牆與等寬走廊由 NestedCityGeometry 管理。
 * 保留既有物件／卡片資料通路，卸載時完整 dispose。
 */
export const RoomGeometry: React.FC<{
  api: StudySceneApi;
  objects: CanvasObjectData[];
  cards: CardData[];
}> = ({ api, objects, cards }) => {
  const paperRef = useRef<THREE.Mesh | null>(null);
  const paperTextureRef = useRef<THREE.Texture | null>(null);

  // ---- 靜態幾何 ----
  useEffect(() => {
    const group = new THREE.Group();
    api.scene.add(group);
    const disposers: Disposer[] = [];

    const D = ROOM.depth;
    const H = ROOM.height;
    const T = ROOM.wall;
    const wallZ = -D / 2; // 北牆外側

    // ---- 貼圖（程序化為退回底，照片 albedo 非阻塞覆蓋） ----
    const aniso = Math.min(api.quality.textureAnisotropy, api.renderer.capabilities.getMaxAnisotropy());
    const detailSize = api.quality.detailMapSize;
    const wallTex = canvasTexture(detailSize, detailSize, drawPlaster, { anisotropy: aniso });
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
    wallTex.repeat.set(TEXTURES.repeat.wall[0], TEXTURES.repeat.wall[1]);
    disposers.push(() => wallTex.dispose());

    const floorIsMarble = TEXTURES.floor === "marble";
    const floorRepeat = floorIsMarble
      ? TEXTURES.repeat.floorMarble
      : TEXTURES.repeat.floorOak;
    const floorTex = canvasTexture(
      detailSize,
      detailSize,
      (c, w, h) => floorIsMarble ? drawMarble(c, w, h) : drawFloorPlanks(c, w, h),
      { anisotropy: aniso }
    );
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(floorRepeat[0], floorRepeat[1]);
    disposers.push(() => floorTex.dispose());

    const marbleTex = canvasTexture(detailSize, detailSize, drawMarble, { anisotropy: aniso });
    marbleTex.wrapS = marbleTex.wrapT = THREE.RepeatWrapping;
    marbleTex.repeat.set(TEXTURES.repeat.desk[0], TEXTURES.repeat.desk[1]);
    disposers.push(() => marbleTex.dispose());

    const wallDetail = makeSurfaceDetailMaps("plaster", detailSize, TEXTURES.repeat.wall, aniso);
    const floorDetail = makeSurfaceDetailMaps(floorIsMarble ? "marble" : "oak", detailSize, floorRepeat, aniso);
    const deskDetail = makeSurfaceDetailMaps("marble", detailSize, TEXTURES.repeat.desk, aniso);
    disposers.push(
      () => wallDetail.bump.dispose(),
      () => wallDetail.roughness.dispose(),
      () => floorDetail.bump.dispose(),
      () => floorDetail.roughness.dispose(),
      () => deskDetail.bump.dispose(),
      () => deskDetail.roughness.dispose()
    );

    // ---- 材質 ----
    const wallMat = new THREE.MeshStandardMaterial({
      color: LOOK.wall,
      map: wallTex,
      bumpMap: wallDetail.bump,
      bumpScale: 0.024,
      roughnessMap: wallDetail.roughness,
      roughness: 0.95,
      metalness: 0,
      envMapIntensity: 0.04, // 環境反射只留一點，避免牆面染上窗外綠色
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: floorIsMarble ? LOOK.floorTint : "#e8d7b8",
      map: floorTex,
      bumpMap: floorDetail.bump,
      bumpScale: floorIsMarble ? 0.006 : 0.028,
      roughnessMap: floorDetail.roughness,
      roughness: floorIsMarble ? MARBLE_ROUGH.floor : 0.72,
      metalness: floorIsMarble ? MARBLE_ROUGH.metalness : 0.02,
    });
    if (floorIsMarble) {
      floorMat.envMapIntensity = MARBLE_ROUGH.envIntensityFloor;
      floorMat.metalness = 0;
    }
    // 桌板／窗台／西牆回折段：同一塊大理石（圖一的 L 形連續檯面）
    const deskMat = new THREE.MeshStandardMaterial({
      color: LOOK.deskTint,
      map: marbleTex,
      bumpMap: deskDetail.bump,
      bumpScale: 0.006,
      roughnessMap: deskDetail.roughness,
      roughness: MARBLE_ROUGH.desk,
      metalness: MARBLE_ROUGH.metalness,
      envMapIntensity: MARBLE_ROUGH.envIntensityDesk,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: "#ded8cc",
      roughness: 0.44,
      metalness: 0.05,
      envMapIntensity: 0.18,
    });
    const charcoalMat = new THREE.MeshStandardMaterial({
      color: LOOK.cabinet,
      roughness: 0.66,
      envMapIntensity: 0.22,
    });
    const doorMat = new THREE.MeshStandardMaterial({ color: LOOK.cabinetDoor, roughness: 0.6, envMapIntensity: 0.2 });
    const darkBarMat = new THREE.MeshStandardMaterial({ color: "#2b2b2b", roughness: 0.6 });
    const initialPaperTexture = canvasTexture(DESK_PREVIEW_CANVAS.width, DESK_PREVIEW_CANVAS.height, (c, w, h) =>
      drawDeskPreview(c, w, h, objects, cards)
    );
    paperTextureRef.current = initialPaperTexture;
    const paperMat = new THREE.MeshStandardMaterial({
      color: "#efe6d6",
      map: initialPaperTexture,
      roughness: 0.95,
    });
    disposers.push(() => {
      wallMat.dispose();
      floorMat.dispose();
      deskMat.dispose();
      frameMat.dispose();
      charcoalMat.dispose();
      doorMat.dispose();
      darkBarMat.dispose();
      paperMat.dispose();
      paperTextureRef.current?.dispose();
      paperTextureRef.current = null;
      paperRef.current = null;
    });

    // ---- 照片級 albedo（失敗靜默留程序化版本） ----
    const photo = (
      mat: THREE.MeshStandardMaterial,
      key: TextureKey,
      opts: Omit<AttachOptions, "anisotropy"> = {}
    ) => {
      disposers.push(attachPhotoMap(mat, key, { anisotropy: aniso, ...opts }));
    };
    photo(wallMat, "plaster", { repeat: TEXTURES.repeat.wall, tint: LOOK.wallTint });
    photo(
      floorMat,
      floorIsMarble ? "marble" : "oak",
      floorIsMarble
        ? { repeat: TEXTURES.repeat.floorMarble, tint: LOOK.floorTint }
        : { repeat: TEXTURES.repeat.floorOak }
    );
    photo(deskMat, "marble", { repeat: TEXTURES.repeat.desk, tint: LOOK.deskTint });

    // Ground slab follows the actual ABCD exterior footprint; no square floor is drawn outside the building.
    const { A, B, C, D: southWest } = NESTED_CITY.trapezoid.points;
    const floorShape = new THREE.Shape();
    floorShape.moveTo(A.x, -A.z);
    for (const point of [B, C, southWest]) floorShape.lineTo(point.x, -point.z);
    floorShape.closePath();
    const floorGeometry = new THREE.ExtrudeGeometry(floorShape, { depth: 0.1, bevelEnabled: false });
    floorGeometry.rotateX(-Math.PI / 2);
    floorGeometry.computeVertexNormals();
    const floor = new THREE.Mesh(floorGeometry, floorMat);
    floor.name = "trapezoid-ground-floor-ABCD";
    floor.position.y = -0.1;
    floor.castShadow = false;
    floor.receiveShadow = true;
    group.add(floor);
    disposers.push(() => floorGeometry.dispose());

    // 三面保持開放；北側保留落地玻璃幕牆。

    // ---- 北牆（開窗洞：四段） ----
    const winL = WINDOW.cx - WINDOW.width / 2;
    const winR = WINDOW.cx + WINDOW.width / 2;
    const winH = WINDOW.top - WINDOW.sill;
    const northWallInnerFaceZ = wallZ + T / 2;
    const leftPierWidth = winL - A.x;
    const rightPierWidth = B.x - winR;
    if (leftPierWidth > 0) {
      group.add(box(leftPierWidth, H, T, wallMat, (A.x + winL) / 2, H / 2, northWallInnerFaceZ));
    }
    if (rightPierWidth > 0) {
      group.add(box(rightPierWidth, H, T, wallMat, (winR + B.x) / 2, H / 2, northWallInnerFaceZ));
    }
    group.add(box(WINDOW.width, WINDOW.sill, T, wallMat, WINDOW.cx, WINDOW.sill / 2, northWallInnerFaceZ));
    group.add(box(WINDOW.width, H - WINDOW.top, T, wallMat, WINDOW.cx, (H + WINDOW.top) / 2, northWallInnerFaceZ));

    // ---- 窗框／單中挺／大理石窗台／玻璃 ----
    const f = WINDOW.frame;
    const winY0 = WINDOW.sill;
    const winY1 = WINDOW.top;
    const winMidY = (winY0 + winY1) / 2;
    const winZ = northWallInnerFaceZ;
    group.add(box(f, winH, WINDOW.depth, frameMat, winL + f / 2, winY0 + winH / 2, winZ));
    group.add(box(f, winH, WINDOW.depth, frameMat, winR - f / 2, winY0 + winH / 2, winZ));
    group.add(box(WINDOW.width, f, WINDOW.depth, frameMat, WINDOW.cx, winY1 - f / 2, winZ));
    group.add(box(WINDOW.width, f, WINDOW.depth, frameMat, WINDOW.cx, winY0 + f / 2, winZ));
    for (let i = 1; i <= WINDOW.mullions; i++) {
      const x = winL + (WINDOW.width / (WINDOW.mullions + 1)) * i;
      group.add(box(f * 0.72, winH - 2 * f, WINDOW.depth * 0.7, frameMat, x, winMidY, winZ));
    }
    for (let i = 1; i <= WINDOW.bars; i++) {
      const y = winY0 + (winH / (WINDOW.bars + 1)) * i;
      group.add(box(WINDOW.width - 2 * f, f * 0.72, WINDOW.depth * 0.7, frameMat, WINDOW.cx, y, winZ));
    }
    // 窗台＝大理石（與桌板同材質；自桌面 0.78 墊到窗台頂 0.90）
    const sillOut = WINDOW.sillThickness;
    group.add(
      box(
        WINDOW.width + 0.02,
        sillOut,
        WINDOW.sillDepth,
        deskMat,
        WINDOW.cx,
        winY0 - sillOut / 2,
        wallZ + WINDOW.sillDepth / 2
      )
    );
    // 玻璃（近透明；窗景 skyMat 近過曝拉開對比）
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(WINDOW.width - 2 * f, winH - 2 * f),
      new THREE.MeshStandardMaterial({
        color: "#dceef5",
        transparent: true,
        opacity: 0.04,
        roughness: 0.08,
        metalness: 0,
        depthWrite: false,
      })
    );
    glass.position.set(WINDOW.cx, winMidY, winZ);
    glass.castShadow = false;
    glass.receiveShadow = false;
    group.add(glass);
    disposers.push(() => glass.material.dispose());

    // ---- 橫向百葉（附圖：上段遮光、下段透空；每片都是實體薄板，會投出條狀柔影） ----
    const blindH = winH * BLINDS.cover;
    const blindW = WINDOW.width - 2 * f - 0.02;
    const blindTop = winY1 - f;
    const blindBottom = blindTop - blindH;
    const slatMat = new THREE.MeshStandardMaterial({
      color: BLINDS.color,
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      opacity: 0.94, // 半透光：窗外綠意會從簾片間透出來（附圖的柔亮百葉）
      emissive: new THREE.Color("#fff3dd"),
      emissiveIntensity: 0.04,
      side: THREE.DoubleSide,
    });
    const bladeMat = new THREE.MeshStandardMaterial({
      color: "#efe9dc",
      roughness: 0.85,
      emissive: new THREE.Color("#fff6e6"),
      emissiveIntensity: 0.16,
    });
    disposers.push(() => {
      slatMat.dispose();
      bladeMat.dispose();
    });
    // 簾片：一片一片的薄板（桌機 22 片、手機 14 片），比 alphaMap 更接近附圖的立體感。
    const blindGroup = new THREE.Group();
    blindGroup.name = "window-blinds";
    const slatCount = Math.max(10, Math.floor(blindH / BLINDS.slatPitch));
    const slatStep = blindH / slatCount;
    const slatGeometry = new THREE.BoxGeometry(blindW, BLINDS.slatThickness, BLINDS.slatDepth);
    const slatTilt = THREE.MathUtils.degToRad(BLINDS.tiltDeg);
    for (let i = 0; i < slatCount; i++) {
      const slat = new THREE.Mesh(slatGeometry, slatMat);
      slat.position.set(WINDOW.cx, blindBottom + slatStep * (i + 0.5), winZ + 0.12);
      slat.rotation.x = slatTilt;
      slat.castShadow = true;
      slat.receiveShadow = false;
      blindGroup.add(slat);
    }
    // 每 6 片加深一條細橫線：遠看就是附圖百葉的節奏（不額外增加 draw call）
    const lineMat = new THREE.MeshStandardMaterial({ color: BLINDS.cordColor, roughness: 0.9 });
    disposers.push(() => lineMat.dispose());
    const lineGeometry = new THREE.BoxGeometry(blindW, 0.004, 0.002);
    for (let i = BLINDS.cordEvery; i < slatCount; i += BLINDS.cordEvery) {
      const line = new THREE.Mesh(lineGeometry, lineMat);
      line.position.set(WINDOW.cx, blindBottom + slatStep * i, winZ + 0.152);
      blindGroup.add(line);
    }
    disposers.push(() => lineGeometry.dispose());
    // 三條垂直拉繩（穿過簾片）
    const cordGeometry = new THREE.BoxGeometry(0.004, blindH, 0.004);
    disposers.push(() => cordGeometry.dispose());
    for (const k of [-0.32, 0, 0.32]) {
      const cord = new THREE.Mesh(cordGeometry, lineMat);
      cord.position.set(WINDOW.cx + k * blindW, blindBottom + blindH / 2, winZ + 0.15);
      blindGroup.add(cord);
    }
    // 兩側垂直導軌＋簾片支撐線
    for (const side of [-1, 1]) {
      const guide = box(0.012, blindH, 0.03, bladeMat, WINDOW.cx + side * (blindW / 2 - 0.006), blindBottom + blindH / 2, winZ + 0.135, { cast: false, receive: false });
      blindGroup.add(guide);
    }
    // 簾底深色底桿（附圖最明顯的水平深色線）
    const railMat = new THREE.MeshStandardMaterial({ color: LOOK.valance, roughness: 0.5, metalness: 0.15 });
    disposers.push(() => railMat.dispose());
    blindGroup.add(
      box(blindW + 0.03, BLINDS.railHeight, 0.06, railMat, WINDOW.cx, blindBottom - BLINDS.railHeight / 2, winZ + 0.13, {
        cast: true,
        receive: false,
      })
    );
    // 簾盒（附圖窗頂深色細橫帶）＋ 天花側收邊
    blindGroup.add(
      box(WINDOW.width + 0.06, BLINDS.valanceHeight, 0.19, railMat, WINDOW.cx, winY1 + BLINDS.valanceHeight / 2 - 0.005, winZ + 0.14, {
        cast: true,
        receive: false,
      })
    );
    group.add(blindGroup);
    disposers.push(() => slatGeometry.dispose());
    if (FIDELITY.blind === "cloth") {
      // 退回 v8.2 的不透明布簾（同一位置整片蓋住）
      const cloth = new THREE.MeshStandardMaterial({ color: "#efe9dd", roughness: 1 });
      disposers.push(() => cloth.dispose());
      blindGroup.visible = false;
      group.add(
        box(blindW, blindH, 0.014, cloth, WINDOW.cx, blindBottom + blindH / 2, winZ + 0.12, {
          cast: false,
          receive: false,
        })
      );
    }

    // ---- L 形大理石檯面（沿窗 3.4 m ＋ 東側延伸 0.8 m ＋ 沿西牆回折 1.7 m） ----
    const [mainDeskFootprint, sideDeskFootprint] = DESK_FOOTPRINT;
    const deskZ = (mainDeskFootprint.minZ + mainDeskFootprint.maxZ) / 2;
    const deskX0 = mainDeskFootprint.minX;
    const deskX1 = mainDeskFootprint.maxX;
    const mainDeskTop = box(deskX1 - deskX0, DESK.thickness, mainDeskFootprint.maxZ - mainDeskFootprint.minZ, deskMat, (deskX0 + deskX1) / 2, DESK.top - DESK.thickness / 2, deskZ);
    mainDeskTop.userData.kind = "deskSurface";
    group.add(mainDeskTop);
    // 沿西牆回折段：與沿窗段在桌面「對接」而非重疊（避免共面 z-fighting），
    // 兩段合計沿西牆 1.70 m（DESK.depth + 1.02）
    const sideZ0 = sideDeskFootprint.minZ;
    const sideZ1 = sideDeskFootprint.maxZ;
    const sideDeskTop = box(
      sideDeskFootprint.maxX - sideDeskFootprint.minX,
      DESK.thickness,
      sideZ1 - sideZ0,
      deskMat,
      (sideDeskFootprint.minX + sideDeskFootprint.maxX) / 2,
      DESK.top - DESK.thickness / 2,
      (sideZ0 + sideZ1) / 2
    );
    sideDeskTop.userData.kind = "deskSurface";
    group.add(sideDeskTop);
    // 附圖的檯面是厚石板的視覺：前緣加一條 7 cm 垂直封邊（同大理石），避免看起來像薄片。
    group.add(
      box(
        deskX1 - deskX0,
        0.1,
        0.03,
        deskMat,
        (deskX0 + deskX1) / 2,
        DESK.top - DESK.thickness - 0.05,
        mainDeskFootprint.maxZ - 0.015,
        { cast: true }
      )
    );
    group.add(
      box(
        0.03,
        0.1,
        sideZ1 - sideZ0,
        deskMat,
        sideDeskFootprint.maxX - 0.015,
        DESK.top - DESK.thickness - 0.05,
        (sideZ0 + sideZ1) / 2,
        { cast: true }
      )
    );

    // ---- 桌下落地深炭櫃（北側 4 門＋西側 2 門） ----
    const cabH = CABINET.height;
    const [mainCabinetFootprint, sideCabinetFootprint] = CABINET_FOOTPRINT;
    const cabZ0 = mainCabinetFootprint.minZ;
    const cabZ1 = mainCabinetFootprint.maxZ;
    // 北向櫃自「西側回折櫃的東面」起，兩組櫃在轉角對接不互相穿插。
    // Footprint 來自 room3d.ts，幾何與玩家碰撞共用此真相。
    const sideCabX0 = sideCabinetFootprint.minX;
    const sideCabX1 = sideCabinetFootprint.maxX;
    const cabX0 = mainCabinetFootprint.minX;
    const cabX1 = mainCabinetFootprint.maxX;
    group.add(
      box(cabX1 - cabX0, cabH, CABINET.depth, charcoalMat, (cabX0 + cabX1) / 2, cabH / 2, (cabZ0 + cabZ1) / 2)
    );
    const doorW = (cabX1 - cabX0 - CABINET.gap * (CABINET.doors + 1)) / CABINET.doors;
    // 櫃門縫：每片門以細縫分離，並在門板下緣留一道反光線（附圖的深色櫃體細節）
    const gapMat = new THREE.MeshStandardMaterial({ color: "#191a19", roughness: 0.9 });
    const kickMat = new THREE.MeshStandardMaterial({ color: "#26251f", roughness: 0.8 });
    disposers.push(() => {
      gapMat.dispose();
      kickMat.dispose();
    });
    for (let i = 0; i < CABINET.doors; i++) {
      const dx = cabX0 + CABINET.gap + doorW / 2 + i * (doorW + CABINET.gap);
      group.add(box(doorW, cabH - 0.02, 0.018, doorMat, dx, cabH / 2, cabZ1 + 0.009));
      group.add(box(0.01, cabH - 0.03, 0.022, gapMat, dx + doorW / 2 + CABINET.gap / 2, cabH / 2, cabZ1 + 0.011, { cast: false }));
    }
    group.add(box(cabX1 - cabX0, 0.055, 0.03, kickMat, (cabX0 + cabX1) / 2, 0.028, cabZ1 + 0.012, { cast: false }));
    // 西側回折段下的櫃體（2 門；比桌板內縮 0.08，南端對齊北向櫃前緣）
    const sideCabZ0 = sideCabinetFootprint.minZ;
    const sideCabZ1 = sideCabinetFootprint.maxZ;
    group.add(
      box(sideCabX1 - sideCabX0, cabH, sideCabZ1 - sideCabZ0, charcoalMat, (sideCabX0 + sideCabX1) / 2, cabH / 2, (sideCabZ0 + sideCabZ1) / 2)
    );
    const sideDoors = 2;
    const sdW = (sideCabZ1 - sideCabZ0 - CABINET.gap * (sideDoors + 1)) / sideDoors;
    for (let i = 0; i < sideDoors; i++) {
      const dz = sideCabZ0 + CABINET.gap + sdW / 2 + i * (sdW + CABINET.gap);
      group.add(box(0.018, cabH - 0.02, sdW, doorMat, sideCabX1 + 0.009, cabH / 2, dz));
    }

    // ---- 桌面紙面（畫布載體；房間模式顯示預覽，可點擊進入工作視角） ----
    const paper = new THREE.Mesh(
      new THREE.PlaneGeometry(DESK_PREVIEW_WIDTH, DESK_PREVIEW_HEIGHT),
      paperMat
    );
    paper.rotation.x = -Math.PI / 2;
    // 紙面置於主桌左側約 20% 處，並留出筆電、托盤與盆栽的桌面空間。
    const paperX = deskX0 + (deskX1 - deskX0) * 0.2;
    paper.position.set(paperX, DESK.top + 0.001, deskZ + 0.03);
    paper.castShadow = false;
    paper.receiveShadow = true;
    paper.userData.kind = "deskCanvas";
    group.add(paper);
    paperRef.current = paper;

    // ---- 附圖的地毯：椅子與書桌前一塊淺米色地毯（不參與 raycast） ----
    {
      const rugW = 2.55;
      const rugD = 1.85;
      const rugTex = canvasTexture(256, 192, (c, w, h) => {
        c.fillStyle = "#b8ab97";
        c.fillRect(0, 0, w, h);
        for (let i = 0; i < 3600; i++) {
          c.fillStyle = Math.random() > 0.5 ? "rgba(255,250,240,0.05)" : "rgba(74,58,40,0.08)";
          c.fillRect(Math.random() * w, Math.random() * h, 2, 2);
        }
        c.strokeStyle = "rgba(92,76,56,0.35)";
        c.lineWidth = 3;
        c.strokeRect(8, 8, w - 16, h - 16);
      });
      const rugMat = new THREE.MeshStandardMaterial({
        map: rugTex,
        color: "#efe6d6",
        roughness: 0.99,
        metalness: 0,
      });
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(rugW, rugD), rugMat);
      rug.rotation.x = -Math.PI / 2;
      const rugX = (DESK_FOOTPRINT[0].minX + DESK_FOOTPRINT[0].maxX) / 2;
      const rugZ = DESK_FOOTPRINT[0].maxZ + 0.12 + rugD / 2;
      rug.position.set(rugX, 0.008, rugZ);
      rug.receiveShadow = true;
      rug.castShadow = false;
      group.add(rug);
      disposers.push(() => {
        rugTex.dispose();
        rugMat.dispose();
      });
    }



    return () => {
      disposers.forEach((d) => d());
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
      });
      api.scene.remove(group);
    };
    // objects/cards 變動不走此處（紙面貼圖由下方 effect 更新）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  // ---- 桌面紙面預覽貼圖：畫布物件變動時 debounce 重畫；等待離線自帶的 CJK 字型就緒 ----
  useEffect(() => {
    let cancelled = false;
    const t = window.setTimeout(() => {
      void ensureCanvasCJKFont().then(() => {
        if (cancelled) return;
        const mesh = paperRef.current;
        if (!mesh) return;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        const tex = canvasTexture(DESK_PREVIEW_CANVAS.width, DESK_PREVIEW_CANVAS.height, (c, w, h) =>
          drawDeskPreview(c, w, h, objects, cards)
        );
        const old = mat.map;
        mat.map = tex;
        paperTextureRef.current = tex;
        mat.needsUpdate = true;
        if (old) old.dispose();
      });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [objects, cards]);

  return null;
};
