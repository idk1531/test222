"use client";

import React, { useEffect, useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import {
  cityTrapezoidCornerFootprint,
  cityTrapezoidWallBandFootprint,
  makeColliderBox,
  nestedCityGuardrailSegments,
  LOOK,
  NESTED_CITY,
  NESTED_CITY_GARDEN,
  nestedCityGardenSurfaceAt,
  ROOM,
  SHELF,
  TEXTURES,
} from "@/lib/room3d";
import { blankBookCardId } from "@/lib/blankBooks";
import {
  WALL_SHELF_CAP_HEIGHT,
  WALL_SHELF_FRAME_DEPTH,
  WALL_SHELF_FRAME_HEIGHT,
  WALL_SHELF_FRAME_THICKNESS,
  WALL_SHELF_ROW_COUNT,
  WALL_SHELF_ROW_PITCH,
  WALL_SHELF_BAY_WIDTH,
  type WallShelfDecorBook,
} from "@/lib/wallShelfBooks";
import { attachPhotoMap } from "@/lib/roomTextures";
import type { Aabb, CityPlanPoint, CityTrapezoidWallSegment } from "@/lib/room3d";
import type { StudySceneApi } from "./StudyScene";

const SLAB_THICKNESS = 0.3;
const WALL_BAND_HEIGHT = 0.55;
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const LOCAL_FORWARD = new THREE.Vector3(0, 0, 1);

type BoxInstance = {
  width: number;
  height: number;
  depth: number;
  x: number;
  y: number;
  z: number;
  rotationY?: number;
};

type Segment3D = { from: CityPlanPoint; to: CityPlanPoint };

function registerCollider(group: THREE.Group, collider: Aabb) {
  const colliders = group.userData.collisionBoxes as Aabb[] | undefined;
  if (colliders) colliders.push(collider);
  else group.userData.collisionBoxes = [collider];
}

function addPlanPrism(
  group: THREE.Group,
  footprint: readonly CityPlanPoint[],
  bottomY: number,
  height: number,
  material: THREE.Material,
  name: string,
  collider?: Aabb,
) {
  if (footprint.length < 3 || height <= 0) return;

  const shape = new THREE.Shape();
  shape.moveTo(footprint[0].x, -footprint[0].z);
  for (const point of footprint.slice(1)) shape.lineTo(point.x, -point.z);
  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  geometry.computeVertexNormals();

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.y = bottomY;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.kind = "trapezoidLibraryFloor";
  group.add(mesh);
  if (collider) registerCollider(group, collider);
}

function addBox(
  group: THREE.Group,
  dimensions: { width: number; height: number; depth: number },
  position: { x: number; y: number; z: number },
  material: THREE.Material,
  name: string,
  rotationY = 0,
  collidable = true,
  colliderKind: Aabb["kind"] = "model",
) {
  const mesh = new THREE.Mesh(UNIT_BOX, material);
  mesh.name = name;
  mesh.position.set(position.x, position.y, position.z);
  mesh.rotation.y = rotationY;
  mesh.scale.set(dimensions.width, dimensions.height, dimensions.depth);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  if (collidable) {
    registerCollider(group, makeColliderBox(
      { x: position.x, z: position.z },
      dimensions.width,
      dimensions.depth,
      position.y - dimensions.height / 2,
      position.y + dimensions.height / 2,
      colliderKind,
      rotationY,
    ));
  }
  return mesh;
}

function addBoxBatch(
  group: THREE.Group,
  boxes: readonly BoxInstance[],
  material: THREE.Material,
  name: string,
  collidable = true,
) {
  if (boxes.length === 0) return;

  const instances = new THREE.InstancedMesh(UNIT_BOX, material, boxes.length);
  instances.name = name;
  instances.castShadow = true;
  instances.receiveShadow = true;
  const transform = new THREE.Object3D();
  boxes.forEach((box, index) => {
    transform.position.set(box.x, box.y, box.z);
    transform.rotation.set(0, box.rotationY ?? 0, 0);
    transform.scale.set(box.width, box.height, box.depth);
    transform.updateMatrix();
    instances.setMatrixAt(index, transform.matrix);
  });
  instances.instanceMatrix.needsUpdate = true;
  instances.computeBoundingSphere();
  group.add(instances);
  if (collidable) {
    for (const box of boxes) {
      registerCollider(group, makeColliderBox(
        { x: box.x, z: box.z },
        box.width,
        box.depth,
        box.y - box.height / 2,
        box.y + box.height / 2,
        "model",
        box.rotationY ?? 0,
      ));
    }
  }
}

function addBeamBetween(
  group: THREE.Group,
  from: THREE.Vector3,
  to: THREE.Vector3,
  width: number,
  height: number,
  material: THREE.Material,
  name: string,
) {
  const direction = new THREE.Vector3().subVectors(to, from);
  const length = direction.length();
  if (length < 1e-5) return;

  const beam = new THREE.Mesh(UNIT_BOX, material);
  beam.name = name;
  beam.position.copy(from).add(to).multiplyScalar(0.5);
  beam.quaternion.setFromUnitVectors(LOCAL_FORWARD, direction.normalize());
  beam.scale.set(width, height, length);
  beam.castShadow = true;
  beam.receiveShadow = true;
  group.add(beam);
  const horizontalLength = Math.hypot(to.x - from.x, to.z - from.z);
  const beamYaw = Math.atan2(to.x - from.x, to.z - from.z);
  const halfThickness = Math.max(width, height) / 2;
  registerCollider(group, makeColliderBox(
    { x: beam.position.x, z: beam.position.z },
    Math.max(width, height),
    Math.max(width, horizontalLength + width * 0.5),
    Math.min(from.y, to.y) - halfThickness,
    Math.max(from.y, to.y) + halfThickness,
    "model",
    beamYaw,
  ));
}

function planPointToVector(point: CityPlanPoint, y: number): THREE.Vector3 {
  return new THREE.Vector3(point.x, y, point.z);
}

function pointAlong(segment: Segment3D, t: number): CityPlanPoint {
  return {
    x: segment.from.x + (segment.to.x - segment.from.x) * t,
    z: segment.from.z + (segment.to.z - segment.from.z) * t,
  };
}

function segmentLength(segment: Segment3D): number {
  return Math.hypot(segment.to.x - segment.from.x, segment.to.z - segment.from.z);
}

function segmentYaw(segment: Segment3D): number {
  return Math.atan2(segment.to.x - segment.from.x, segment.to.z - segment.from.z);
}

function offsetPoint(point: CityPlanPoint, direction: CityPlanPoint, distance: number): CityPlanPoint {
  return { x: point.x + direction.x * distance, z: point.z + direction.z * distance };
}

function makeShelfSurfaceTexture(
  kind: "walnut" | "marble",
  size: number,
  anisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context && kind === "walnut") {
    context.fillStyle = "#6e5c4a";
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < 110; index++) {
      const y = (index * 73) % canvas.height;
      context.strokeStyle = `rgba(24,18,12,${0.035 + (index % 6) * 0.012})`;
      context.lineWidth = 0.5 + (index % 3) * 0.5;
      context.beginPath();
      context.moveTo(0, y);
      for (let x = 28; x <= canvas.width; x += 28) {
        context.lineTo(x, y + Math.sin(x * 0.018 + index * 1.7) * 2.6);
      }
      context.stroke();
    }
  } else if (context) {
    context.fillStyle = "#e7e6e2";
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < 18; index++) {
      context.strokeStyle = `rgba(150,150,146,${0.05 + (index % 5) * 0.018})`;
      context.lineWidth = 0.6 + (index % 4) * 0.45;
      context.beginPath();
      let x = (index * 47) % canvas.width;
      context.moveTo(x, 0);
      for (let y = 16; y <= canvas.height; y += 16) {
        x += ((index + y) % 3 - 1) * 5;
        context.lineTo(x, y);
      }
      context.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  const repeat = kind === "walnut" ? TEXTURES.repeat.shelf : [2.6, 1.2] as const;
  texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = anisotropy;
  return texture;
}

type GardenSurfaceKind = "stone" | "timber" | "lacquer" | "roofTile";
type GardenMapChannel = "albedo" | "bump" | "roughness";

interface GardenSurfaceMaps {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
}

/** Procedural albedo and linear detail maps keep garden stone, timber and glazed tiles from reading as flat plastic. */
function makeGardenSurfaceMap(
  kind: GardenSurfaceKind,
  channel: GardenMapChannel,
  size: number,
  anisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    const base = channel === "bump" ? 128 : channel === "roughness" ? 247 : 244;
    context.fillStyle = `rgb(${base},${base},${base})`;
    context.fillRect(0, 0, size, size);
    let seed = (kind.length * 0x12345 + size * 97) >>> 0;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x1_0000_0000;
    };
    const style = (light: boolean, strength: number) => {
      const rgb = channel === "albedo"
        ? light ? "255,252,244" : "48,37,29"
        : channel === "bump"
          ? light ? "255,255,255" : "8,8,8"
          : light ? "255,255,255" : "30,30,30";
      const alphaScale = channel === "albedo" ? 0.42 : channel === "bump" ? 0.9 : 0.2;
      return `rgba(${rgb},${strength * alphaScale})`;
    };

    if (kind === "stone") {
      const flecks = Math.max(220, Math.round((size * size) / 34));
      for (let index = 0; index < flecks; index++) {
        const light = random() > 0.52;
        const radiusX = 0.35 + random() * (size / 150);
        const radiusY = 0.3 + random() * (size / 190);
        context.fillStyle = style(light, 0.08 + random() * 0.18);
        context.beginPath();
        context.ellipse(random() * size, random() * size, radiusX, radiusY, random() * Math.PI, 0, Math.PI * 2);
        context.fill();
      }
    } else if (kind === "timber") {
      const grainLines = Math.max(18, Math.round(size / 6));
      context.lineCap = "round";
      for (let index = 0; index < grainLines; index++) {
        const y = random() * size;
        context.strokeStyle = style(random() > 0.56, 0.08 + random() * 0.18);
        context.lineWidth = 0.45 + random() * (size / 240);
        context.beginPath();
        context.moveTo(0, y);
        for (let x = 32; x <= size; x += 32) {
          context.lineTo(x, y + Math.sin(x * 0.019 + index * 1.7) * (0.5 + random() * 1.8));
        }
        context.stroke();
        if (index % 16 === 0) {
          const knotX = random() * size;
          context.strokeStyle = style(false, 0.11);
          context.beginPath();
          context.ellipse(knotX, y, 4 + size / 180, 1.3 + size / 380, 0, 0, Math.PI * 2);
          context.stroke();
        }
      }
    } else if (kind === "lacquer") {
      const grainLines = Math.max(12, Math.round(size / 16));
      context.lineCap = "round";
      for (let index = 0; index < grainLines; index++) {
        const x = random() * size;
        context.strokeStyle = style(random() > 0.58, 0.06 + random() * 0.16);
        context.lineWidth = 0.45 + random() * (size / 260);
        context.beginPath();
        context.moveTo(x, 0);
        for (let y = 28; y <= size; y += 28) {
          context.lineTo(x + Math.sin(y * 0.018 + index) * (0.35 + random()), y);
        }
        context.stroke();
      }
      // A few fine worn brush marks break up the smooth, uniformly lacquered finish.
      const wornMarks = Math.max(10, Math.round(size / 24));
      for (let index = 0; index < wornMarks; index++) {
        context.strokeStyle = style(index % 3 === 0, 0.08);
        context.lineWidth = 0.5 + random();
        context.beginPath();
        context.moveTo(random() * size, random() * size);
        context.lineTo(random() * size, random() * size);
        context.stroke();
      }
    } else {
      const rows = 9;
      const columns = 12;
      const tileWidth = size / columns;
      const tileHeight = size / rows;
      for (let row = 0; row < rows; row++) {
        const offset = row % 2 === 0 ? 0 : tileWidth / 2;
        for (let column = -1; column <= columns; column++) {
          const x = column * tileWidth + offset;
          const y = row * tileHeight;
          context.beginPath();
          context.moveTo(x, y + tileHeight);
          context.quadraticCurveTo(x + tileWidth * 0.05, y + tileHeight * 0.12, x + tileWidth * 0.5, y + tileHeight * 0.08);
          context.quadraticCurveTo(x + tileWidth * 0.95, y + tileHeight * 0.12, x + tileWidth, y + tileHeight);
          context.closePath();
          context.fillStyle = style(random() > 0.35, 0.08 + random() * 0.12);
          context.fill();
          context.strokeStyle = style(false, 0.16 + random() * 0.12);
          context.lineWidth = Math.max(0.7, size / 440);
          context.stroke();
          context.strokeStyle = style(true, 0.1);
          context.lineWidth = Math.max(0.6, size / 560);
          context.beginPath();
          context.moveTo(x + tileWidth * 0.16, y + tileHeight * 0.7);
          context.quadraticCurveTo(x + tileWidth * 0.5, y + tileHeight * 0.22, x + tileWidth * 0.84, y + tileHeight * 0.7);
          context.stroke();
        }
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = channel === "albedo" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

function makeGardenSurfaceMaps(
  kind: GardenSurfaceKind,
  size: number,
  anisotropy: number
): GardenSurfaceMaps {
  return {
    map: makeGardenSurfaceMap(kind, "albedo", size, anisotropy),
    bump: makeGardenSurfaceMap(kind, "bump", size, anisotropy),
    roughness: makeGardenSurfaceMap(kind, "roughness", size, anisotropy),
  };
}

function makeWarmShelfGlowTexture(whiteModel: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, whiteModel ? "rgba(255,255,255,0.85)" : "rgba(255,196,132,0.85)");
    gradient.addColorStop(0.35, whiteModel ? "rgba(255,255,255,0.38)" : "rgba(255,168,104,0.38)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function addTrapezoidShell(group: THREE.Group, material: THREE.Material) {
  const { A, B, C, D } = NESTED_CITY.trapezoid.points;
  const shell = new THREE.Group();
  shell.name = "trapezoid-exterior-ABCD-open-CD";
  shell.userData.exteriorBoundary = "ABCD";
  shell.userData.openEdge = "CD";
  group.add(shell);

  // Four corner piers and the three specified perimeter bands; CD intentionally remains open.
  for (const [id, point] of Object.entries({ A, B, C, D })) {
    addPlanPrism(
      shell,
      cityTrapezoidCornerFootprint(point, ROOM.wall),
      0,
      ROOM.height,
      material,
      `trapezoid-corner:${id}`,
      makeColliderBox(point, ROOM.wall, ROOM.wall, 0, ROOM.height),
    );
  }

  for (const wall of NESTED_CITY.trapezoid.wallEdges) {
    const footprint = cityTrapezoidWallBandFootprint(wall, ROOM.wall);
    const dx = wall.to.x - wall.from.x;
    const dz = wall.to.z - wall.from.z;
    const length = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const center = {
      x: (wall.from.x + wall.to.x) / 2 + wall.inward.x * ROOM.wall / 2,
      z: (wall.from.z + wall.to.z) / 2 + wall.inward.z * ROOM.wall / 2,
    };
    for (const level of NESTED_CITY.trapezoid.wallBandLevels) {
      const bottom = level === ROOM.height ? level - WALL_BAND_HEIGHT : level;
      addPlanPrism(
        shell,
        footprint,
        bottom,
        WALL_BAND_HEIGHT,
        material,
        `trapezoid-wall:${wall.id}:${level}`,
        makeColliderBox(center, ROOM.wall, length, bottom, bottom + WALL_BAND_HEIGHT, "model", yaw),
      );
    }
  }
}

function addGroundFloor(group: THREE.Group, material: THREE.Material) {
  const { A, B, C, D } = NESTED_CITY.trapezoid.points;
  addPlanPrism(group, [A, B, C, D], -0.16, 0.16, material, "library-ground-floor-ABCD");
}

function addGalleryFloors(
  group: THREE.Group,
  galleryMaterial: THREE.Material,
  corridorMaterial: THREE.Material,
  structureOnly: boolean,
) {
  for (const layout of NESTED_CITY.gallery.floorLayouts) {
    layout.galleryFootprints.forEach((footprint, index) => {
      const edgeId = layout.gallerySegments[index].id;
      addPlanPrism(
        group,
        footprint,
        layout.level + 0.003 - SLAB_THICKNESS,
        SLAB_THICKNESS,
        galleryMaterial,
        `library-gallery-floor:${layout.floorNumber}F:${edgeId}`,
      );
    });
  }

  for (const layout of NESTED_CITY.corridor.floorLayouts) {
    const top = layout.level === 0 && !structureOnly ? 0.014 : layout.level + 0.014;
    layout.corridorFootprints.forEach((footprint, index) => {
      const edgeId = layout.corridorSegments[index].id;
      addPlanPrism(
        group,
        footprint,
        top - 0.045,
        0.045,
        corridorMaterial,
        `connected-corridor:${layout.floorNumber}F:${edgeId}`,
      );
    });
  }
}

function addSideBookshelves(
  group: THREE.Group,
  walls: readonly CityTrapezoidWallSegment[],
  panelMaterial: THREE.Material,
  woodMaterial: THREE.Material,
  ledMaterial: THREE.Material,
  glowMaterial: THREE.Material,
  bookMaterial: THREE.Material,
  wallDecorBooks: readonly WallShelfDecorBook[],
  whiteModel: boolean,
): THREE.InstancedMesh | null {
  const sideWalls = walls.filter((wall) => wall.id === "BC" || wall.id === "AD");
  const panels: BoxInstance[] = [];
  const verticalPosts: BoxInstance[] = [];
  const shelves: BoxInstance[] = [];
  const ledStrips: BoxInstance[] = [];
  const topLedStrips: BoxInstance[] = [];
  const glowPlanes: BoxInstance[] = [];
  const backThickness = 0.014;
  const frameThickness = WALL_SHELF_FRAME_THICKNESS;
  const frameDepth = WALL_SHELF_FRAME_DEPTH;
  const frameHeight = WALL_SHELF_FRAME_HEIGHT;
  const capHeight = WALL_SHELF_CAP_HEIGHT;

  for (const wall of sideWalls) {
    const wallLine = { from: wall.from, to: wall.to };
    const length = segmentLength(wallLine);
    const yaw = segmentYaw(wallLine);
    const first = 0.55;
    const last = length - 0.55;
    const bayCount = Math.ceil((last - first) / WALL_SHELF_BAY_WIDTH);
    const bayLength = (last - first) / bayCount;
    const bays = Array.from({ length: bayCount }, (_, index) => ({
      start: first + index * bayLength,
      end: first + (index + 1) * bayLength,
    }));

    for (const floorY of NESTED_CITY.levels) {
      for (const bay of bays) {
        const centerDistance = (bay.start + bay.end) / 2;
        const centerOnWall = pointAlong(wallLine, centerDistance / length);
        const bayLength = bay.end - bay.start;
        const bookcaseCenter = offsetPoint(centerOnWall, wall.inward, ROOM.wall + frameDepth / 2);
        const backingCenter = offsetPoint(centerOnWall, wall.inward, ROOM.wall + backThickness / 2);
        const shelfCenter = offsetPoint(centerOnWall, wall.inward, ROOM.wall + SHELF.depth / 2);
        const lightCenter = offsetPoint(centerOnWall, wall.inward, ROOM.wall + SHELF.depth - 0.024);
        const glowCenter = offsetPoint(centerOnWall, wall.inward, ROOM.wall + 0.024);

        registerCollider(group, makeColliderBox(
          bookcaseCenter,
          frameDepth,
          bayLength,
          floorY,
          floorY + frameHeight,
          "model",
          yaw,
        ));
        panels.push({
          width: backThickness,
          height: frameHeight,
          depth: bayLength,
          x: backingCenter.x,
          y: floorY + frameHeight / 2,
          z: backingCenter.z,
          rotationY: yaw,
        });

        for (let row = 0; row < WALL_SHELF_ROW_COUNT; row++) {
          const boardTopY = floorY + frameHeight - capHeight - row * WALL_SHELF_ROW_PITCH;
          const boardLength = bayLength - frameThickness;
          shelves.push({
            width: SHELF.depth,
            height: SHELF.plank,
            depth: boardLength,
            x: shelfCenter.x,
            y: boardTopY - SHELF.plank / 2,
            z: shelfCenter.z,
            rotationY: yaw,
          });
          ledStrips.push({
            width: 0.012,
            height: 0.018,
            depth: boardLength - 0.08,
            x: lightCenter.x,
            y: boardTopY - SHELF.plank - 0.009,
            z: lightCenter.z,
            rotationY: yaw,
          });
          glowPlanes.push({
            width: boardLength - 0.06,
            height: 0.34,
            depth: 1,
            x: glowCenter.x,
            y: boardTopY - SHELF.plank - 0.17,
            z: glowCenter.z,
            rotationY: Math.atan2(wall.inward.x, wall.inward.z),
          });
        }

        // A slim dark-walnut header closes each built-in shelf section like the main wall unit.
        const capCenter = offsetPoint(centerOnWall, wall.inward, ROOM.wall + frameDepth / 2);
        verticalPosts.push({
          width: frameDepth,
          height: capHeight,
          depth: bayLength,
          x: capCenter.x,
          y: floorY + frameHeight - capHeight / 2,
          z: capCenter.z,
          rotationY: yaw,
        });
        const topLightCenter = offsetPoint(centerOnWall, wall.inward, ROOM.wall + frameDepth - 0.02);
        topLedStrips.push({
          width: 0.014,
          height: 0.02,
          depth: bayLength - 0.12,
          x: topLightCenter.x,
          y: floorY + frameHeight - 0.035,
          z: topLightCenter.z,
          rotationY: yaw,
        });
      }

      // Full-depth walnut end panels frame each run; adjoining bays share their divider.
      const boundaryDistances = [bays[0].start, ...bays.map(({ end }) => end)];
      for (const boundaryDistance of boundaryDistances) {
        const point = pointAlong(wallLine, boundaryDistance / length);
        const postCenter = offsetPoint(point, wall.inward, ROOM.wall + frameDepth / 2);
        verticalPosts.push({
          width: frameDepth,
          height: frameHeight,
          depth: frameThickness,
          x: postCenter.x,
          y: floorY + frameHeight / 2,
          z: postCenter.z,
          rotationY: yaw,
        });
      }
    }
  }

  addBoxBatch(group, panels, panelMaterial, "warm-stone-bookshelf-backing", false);
  addBoxBatch(group, shelves, woodMaterial, "dark-walnut-floating-shelf-boards", false);
  addBoxBatch(group, verticalPosts, woodMaterial, "dark-walnut-bookshelf-frames", false);
  addBoxBatch(group, ledStrips, ledMaterial, "warm-bookshelf-led-strips", false);
  addBoxBatch(group, topLedStrips, ledMaterial, "warm-bookshelf-header-light", false);

  let bookMesh: THREE.InstancedMesh | null = null;
  if (wallDecorBooks.length) {
    bookMesh = new THREE.InstancedMesh(UNIT_BOX, bookMaterial, wallDecorBooks.length);
    bookMesh.name = "instanced-wall-shelf-blank-books";
    bookMesh.userData.kind = "book";
    bookMesh.userData.place = "shelf";
    bookMesh.userData.instanceCardIds = wallDecorBooks.map((book) => blankBookCardId(book.id));
    bookMesh.userData.wallShelfBooks = true;
    bookMesh.castShadow = true;
    bookMesh.receiveShadow = true;
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    wallDecorBooks.forEach((book, index) => {
      transform.position.set(book.x, book.y, book.z);
      transform.rotation.set(0, book.ry, 0);
      transform.scale.set(book.sx, book.sy, book.sz);
      transform.updateMatrix();
      bookMesh!.setMatrixAt(index, transform.matrix);
      color.set(whiteModel ? "#f2f0ec" : book.color);
      bookMesh!.setColorAt(index, color);
    });
    if (bookMesh.instanceColor) bookMesh.instanceColor.needsUpdate = true;
    bookMesh.instanceMatrix.needsUpdate = true;
    bookMesh.computeBoundingSphere();
    group.add(bookMesh);
  }

  if (glowPlanes.length) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    const instances = new THREE.InstancedMesh(geometry, glowMaterial, glowPlanes.length);
    instances.name = "warm-bookshelf-light-wash";
    instances.castShadow = false;
    instances.receiveShadow = false;
    const transform = new THREE.Object3D();
    glowPlanes.forEach((plane, index) => {
      transform.position.set(plane.x, plane.y, plane.z);
      transform.rotation.set(0, plane.rotationY ?? 0, 0);
      transform.scale.set(plane.width, plane.height, 1);
      transform.updateMatrix();
      instances.setMatrixAt(index, transform.matrix);
    });
    instances.instanceMatrix.needsUpdate = true;
    instances.computeBoundingSphere();
    group.add(instances);
  }

  return bookMesh;
}

function applyHiddenWallBooks(
  mesh: THREE.InstancedMesh,
  books: readonly WallShelfDecorBook[],
  hiddenIds: ReadonlySet<string>,
) {
  const transform = new THREE.Object3D();
  books.forEach((book, index) => {
    transform.position.set(book.x, book.y, book.z);
    transform.rotation.set(0, book.ry, 0);
    if (hiddenIds.has(blankBookCardId(book.id))) transform.scale.set(0, 0, 0);
    else transform.scale.set(book.sx, book.sy, book.sz);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

function addGuardrail(
  group: THREE.Group,
  segment: Segment3D,
  floorY: number,
  material: THREE.Material,
  glassMaterial: THREE.Material,
  name: string,
) {
  const length = segmentLength(segment);
  if (length < 0.5) return;
  const yaw = segmentYaw(segment);
  const midpoint = pointAlong(segment, 0.5);
  const postCount = Math.ceil(length / 2.2);
  const posts: BoxInstance[] = [];
  for (let index = 0; index <= postCount; index++) {
    const point = pointAlong(segment, index / postCount);
    posts.push({
      width: 0.1,
      height: 1.04,
      depth: 0.1,
      x: point.x,
      y: floorY + 0.52,
      z: point.z,
      rotationY: yaw,
    });
  }
  addBoxBatch(group, posts, material, `${name}:posts`);

  addBox(
    group,
    { width: 0.07, height: 0.8, depth: length },
    { x: midpoint.x, y: floorY + 0.57, z: midpoint.z },
    glassMaterial,
    `${name}:clear-infill`,
    yaw,
  );
  const from = planPointToVector(segment.from, floorY + 0.1);
  const to = planPointToVector(segment.to, floorY + 0.1);
  addBeamBetween(group, from, to, 0.12, 0.1, material, `${name}:bottom-rail`);
  addBeamBetween(
    group,
    planPointToVector(segment.from, floorY + 1.02),
    planPointToVector(segment.to, floorY + 1.02),
    0.14,
    0.14,
    material,
    `${name}:top-rail`,
  );
}

function addGalleryGuardrails(
  group: THREE.Group,
  darkMaterial: THREE.Material,
  glassMaterial: THREE.Material,
) {
  for (const segment of nestedCityGuardrailSegments()) {
    addGuardrail(
      group,
      segment,
      segment.level,
      darkMaterial,
      glassMaterial,
      segment.colliderId,
    );
  }
}

function addGalleryStairs(
  group: THREE.Group,
  treadMaterial: THREE.Material,
  landingMaterial: THREE.Material,
  railMaterial: THREE.Material,
) {
  const treadBoxes: BoxInstance[] = [];
  for (const flight of NESTED_CITY.stairs.flights) {
    for (const tread of flight.treads) {
      treadBoxes.push({
        width: flight.width,
        height: flight.riserHeight,
        depth: flight.treadDepth + 0.02,
        x: tread.center.x,
        y: tread.topHeight - flight.riserHeight / 2,
        z: tread.center.z,
        rotationY: flight.yaw,
      });
    }

    const dx = flight.end.x - flight.start.x;
    const dz = flight.end.z - flight.start.z;
    const horizontalLength = Math.hypot(dx, dz);
    const direction = { x: dx / horizontalLength, z: dz / horizontalLength };
    const across = { x: -direction.z, z: direction.x };
    const railOffset = flight.width / 2 + 0.08;
    for (const side of [-1, 1]) {
      const offset = { x: across.x * railOffset * side, z: across.z * railOffset * side };
      const start = new THREE.Vector3(
        flight.start.x + offset.x,
        flight.lowerLevel + 0.92,
        flight.start.z + offset.z,
      );
      const end = new THREE.Vector3(
        flight.end.x + offset.x,
        flight.upperLevel + 0.92,
        flight.end.z + offset.z,
      );
      addBeamBetween(group, start, end, 0.075, 0.075, railMaterial,
        `gallery-stair:${flight.id}:handrail:${side}`);

      for (const t of [0, 0.5, 1]) {
        const point = {
          x: flight.start.x + dx * t + offset.x,
          z: flight.start.z + dz * t + offset.z,
        };
        const floorY = flight.lowerLevel + (flight.upperLevel - flight.lowerLevel) * t;
        addBox(group, { width: 0.075, height: 0.92, depth: 0.075 }, {
          x: point.x,
          y: floorY + 0.46,
          z: point.z,
        }, railMaterial, `gallery-stair:${flight.id}:newel:${side}:${t}`);
      }
    }
  }
  // Tread tops are standable surfaces handled by groundHeightAt; side-wall collisions would block climbing.
  addBoxBatch(group, treadBoxes, treadMaterial, "gallery-stair-treads-all-sides", false);

  const landingGroups = new Map<string, Array<(typeof NESTED_CITY.stairs.landings)[number]>>();
  for (const landing of NESTED_CITY.stairs.landings) {
    const key = `${landing.edge}:${landing.level}:${landing.connectionT.toFixed(6)}`;
    const group = landingGroups.get(key) ?? [];
    group.push(landing);
    landingGroups.set(key, group);
  }
  for (const landings of landingGroups.values()) {
    const landing = landings.reduce((longest, candidate) => {
      const candidateLength = Math.hypot(
        candidate.center.x - candidate.connectionPoint.x,
        candidate.center.z - candidate.connectionPoint.z,
      );
      const longestLength = Math.hypot(
        longest.center.x - longest.connectionPoint.x,
        longest.center.z - longest.connectionPoint.z,
      );
      return candidateLength > longestLength ? candidate : longest;
    });
    addPlanPrism(
      group,
      landing.footprint,
      landing.level - 0.12,
      0.14,
      landingMaterial,
      `gallery-stair-landing:${landing.edge}:${landing.level}m:${landing.id}`,
    );
  }
}

function addGallerySupportBeams(group: THREE.Group, material: THREE.Material) {
  for (const layout of NESTED_CITY.gallery.floorLayouts) {
    const floorY = layout.level;
    const outerSupportEdges = layout.galleryOuterEdges.filter(({ id }) => layout.sideClearance > 0 || id === "CD");
    for (const edge of [...layout.galleryInnerEdges, ...outerSupportEdges]) {
      addBeamBetween(
        group,
        planPointToVector(edge.from, floorY - 0.16),
        planPointToVector(edge.to, floorY - 0.16),
        0.2,
        0.26,
        material,
        `gallery-ring-girder:${edge.id}:${floorY}m`,
      );
    }
  }
}

function addGallerySupportColumns(group: THREE.Group, material: THREE.Material) {
  for (const layout of NESTED_CITY.gallery.floorLayouts) {
    const floorY = layout.level;
    const levelIndex = NESTED_CITY.levels.indexOf(floorY as (typeof NESTED_CITY.levels)[number]);
    const bottomY = NESTED_CITY.levels[levelIndex - 1] ?? 0;
    const height = floorY - bottomY;
    const outerSupportEdges = layout.galleryOuterEdges.filter(({ id }) => layout.sideClearance > 0 || id === "CD");
    const supportRuns = [
      ...layout.galleryInnerEdges.map((edge) => ({ edge, positions: [0.25, 0.75] as const, kind: "atrium" })),
      ...outerSupportEdges.map((edge) => ({ edge, positions: [0.33, 0.67] as const, kind: "perimeter" })),
    ];
    for (const { edge, positions, kind } of supportRuns) {
      for (const t of positions) {
        if (kind === "atrium" && NESTED_CITY.stairs.landings.some((landing) =>
          landing.edge === edge.id &&
          Math.abs(landing.connectionT - t) * segmentLength(edge) < landing.width / 2 + 0.4,
        )) continue;
        const point = pointAlong(edge, t);
        addBox(
          group,
          { width: 0.28, height, depth: 0.28 },
          { x: point.x, y: bottomY + height / 2, z: point.z },
          material,
          `gallery-support-column:${kind}:${edge.id}:${floorY}m:${t}`,
        );
      }
    }
  }
}

function rotateLocalPoint(center: CityPlanPoint, localX: number, localZ: number, yaw: number): CityPlanPoint {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return {
    x: center.x + localX * cos + localZ * sin,
    z: center.z - localX * sin + localZ * cos,
  };
}

function addReadingTable(
  group: THREE.Group,
  center: CityPlanPoint,
  floorY: number,
  yaw: number,
  woodMaterial: THREE.Material,
  metalMaterial: THREE.Material,
  index: number,
) {
  const tableWidth = 0.82;
  const tableDepth = 1.25;
  const tableTopY = floorY + 0.78;
  const tablePosition = { x: center.x, y: tableTopY, z: center.z };
  addBox(
    group,
    { width: tableWidth, height: 0.09, depth: tableDepth },
    tablePosition,
    woodMaterial,
    `gallery-reading-table:${index}:top`,
    yaw,
  );

  for (const localX of [-tableWidth / 2 + 0.07, tableWidth / 2 - 0.07]) {
    for (const localZ of [-tableDepth / 2 + 0.08, tableDepth / 2 - 0.08]) {
      const leg = rotateLocalPoint(center, localX, localZ, yaw);
      addBox(
        group,
        { width: 0.065, height: 0.74, depth: 0.065 },
        { x: leg.x, y: floorY + 0.37, z: leg.z },
        metalMaterial,
        `gallery-reading-table:${index}:leg`,
        yaw,
      );
    }
  }

  const seatCenter = rotateLocalPoint(center, 0, tableDepth / 2 + 0.3, yaw);
  const seat = addBox(
    group,
    { width: 0.56, height: 0.08, depth: 0.32 },
    { x: seatCenter.x, y: floorY + 0.46, z: seatCenter.z },
    woodMaterial,
    `gallery-reading-seat:${index}`,
    yaw,
    true,
    "chair",
  );
  seat.userData.kind = "chair";
  seat.userData.seatFloorY = floorY;
  seat.userData.seatYaw = yaw;
  seat.userData.seatFollowsPlayer = false;
}

function addPlanter(
  group: THREE.Group,
  center: CityPlanPoint,
  floorY: number,
  woodMaterial: THREE.Material,
  soilMaterial: THREE.Material,
  leafMaterial: THREE.Material,
  index: number,
) {
  addBox(
    group,
    { width: 0.72, height: 0.46, depth: 0.72 },
    { x: center.x, y: floorY + 0.23, z: center.z },
    woodMaterial,
    `library-planter:${index}:box`,
  );
  addBox(
    group,
    { width: 0.62, height: 0.04, depth: 0.62 },
    { x: center.x, y: floorY + 0.47, z: center.z },
    soilMaterial,
    `library-planter:${index}:soil`,
  );
  registerCollider(group, makeColliderBox(
    { x: center.x, z: center.z },
    0.72,
    0.72,
    floorY + 0.46,
    floorY + 1.32,
  ));

  const foliageGeometry = new THREE.IcosahedronGeometry(0.25, 1);
  for (const [dx, dy, dz, scale] of [
    [-0.16, 0.78, 0, 0.9], [0.13, 0.91, 0.08, 1.1], [0.02, 1.08, -0.13, 0.82],
  ] as const) {
    const foliage = new THREE.Mesh(foliageGeometry, leafMaterial);
    foliage.name = `library-planter:${index}:foliage`;
    foliage.position.set(center.x + dx, floorY + dy, center.z + dz);
    foliage.scale.set(scale, scale * 1.15, scale);
    foliage.castShadow = true;
    foliage.receiveShadow = true;
    group.add(foliage);
  }
}

function addGalleryFurniture(
  group: THREE.Group,
  walls: readonly CityTrapezoidWallSegment[],
  woodMaterial: THREE.Material,
  metalMaterial: THREE.Material,
  soilMaterial: THREE.Material,
  leafMaterial: THREE.Material,
) {
  let tableIndex = 0;
  let planterIndex = 0;
  for (const layout of NESTED_CITY.gallery.floorLayouts) {
    const wall = walls.find(({ id }) => id === layout.sideWall);
    if (!wall) continue;

    const side = { from: wall.from, to: wall.to };
    const yaw = segmentYaw(side);
    for (const t of [0.19, 0.39, 0.61, 0.81]) {
      const center = offsetPoint(pointAlong(side, t), wall.inward, ROOM.wall + layout.sideClearance + 2.82);
      addReadingTable(group, center, layout.level, yaw, woodMaterial, metalMaterial, tableIndex++);
    }

    for (const t of [0.08, 0.92]) {
      const center = offsetPoint(pointAlong(side, t), wall.inward, ROOM.wall + layout.sideClearance + 3.52);
      addPlanter(group, center, layout.level, woodMaterial, soilMaterial, leafMaterial, planterIndex++);
    }
  }
}

function addGardenCylinder(
  group: THREE.Group,
  center: CityPlanPoint,
  radiusTop: number,
  radiusBottom: number,
  height: number,
  bottomY: number,
  material: THREE.Material,
  name: string,
  collidable = false,
  radialSegments = 12,
) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegments),
    material,
  );
  mesh.name = name;
  mesh.position.set(center.x, bottomY + height / 2, center.z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  if (collidable) {
    const radius = Math.max(radiusTop, radiusBottom);
    registerCollider(group, makeColliderBox(
      center,
      radius * 2,
      radius * 2,
      bottomY,
      bottomY + height,
    ));
  }
  return mesh;
}

function addGardenCircle(
  group: THREE.Group,
  center: CityPlanPoint,
  radiusX: number,
  radiusZ: number,
  y: number,
  material: THREE.Material,
  name: string,
  geometry: THREE.BufferGeometry = new THREE.CircleGeometry(1, 64),
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(center.x, y, center.z);
  mesh.scale.set(radiusX, radiusZ, 1);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function makeChineseRoofGeometry(
  center: CityPlanPoint,
  width: number,
  depth: number,
  eaveY: number,
  ridgeY: number,
  cornerLift: number,
  verticalOffset = 0,
): THREE.BufferGeometry {
  const subdivisions = 24;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let xIndex = 0; xIndex <= subdivisions; xIndex++) {
    const u = (xIndex / subdivisions) * 2 - 1;
    for (let zIndex = 0; zIndex <= subdivisions; zIndex++) {
      const v = (zIndex / subdivisions) * 2 - 1;
      const absU = Math.abs(u);
      const absV = Math.abs(v);
      const falloff = Math.min(1, Math.max(absV, absU * 0.45));
      const upturnedEave = cornerLift * absU ** 4 * absV ** 4;
      const y = ridgeY - (ridgeY - eaveY) * falloff + upturnedEave + verticalOffset;
      positions.push(center.x + u * width / 2, y, center.z + v * depth / 2);
      uvs.push((u + 1) / 2, (v + 1) / 2);
    }
  }
  for (let xIndex = 0; xIndex < subdivisions; xIndex++) {
    for (let zIndex = 0; zIndex < subdivisions; zIndex++) {
      const a = xIndex * (subdivisions + 1) + zIndex;
      const b = (xIndex + 1) * (subdivisions + 1) + zIndex;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, d, b, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function addChineseGardenPond(
  group: THREE.Group,
  stoneMaterial: THREE.Material,
  darkStoneMaterial: THREE.Material,
  waterMaterial: THREE.Material,
  woodMaterial: THREE.Material,
  lotusMaterial: THREE.Material,
  flowerMaterial: THREE.Material,
) {
  const pond = NESTED_CITY_GARDEN.pond;
  addGardenCircle(
    group,
    pond.center,
    pond.waterRadiusX + 0.12,
    pond.waterRadiusZ + 0.12,
    0.018,
    darkStoneMaterial,
    "nested-city-garden:pond-bed",
  );
  const copingRing = new THREE.RingGeometry(0.88, 1, 64);
  addGardenCircle(
    group,
    pond.center,
    pond.outerRadiusX,
    pond.outerRadiusZ,
    0.045,
    stoneMaterial,
    "nested-city-garden:pond-coping-ring",
    copingRing,
  );
  addGardenCircle(
    group,
    pond.center,
    pond.waterRadiusX,
    pond.waterRadiusZ,
    pond.waterY,
    waterMaterial,
    "nested-city-garden:lotus-pond-water",
  );

  const copingBoxes: BoxInstance[] = [];
  const radiusX = pond.outerRadiusX - pond.rimWidth / 2;
  const radiusZ = pond.outerRadiusZ - pond.rimWidth / 2;
  const angleStep = (Math.PI * 2) / pond.rimSegments;
  for (let index = 0; index < pond.rimSegments; index++) {
    const angle = (index + 0.5) * angleStep;
    const center = {
      x: pond.center.x + radiusX * Math.cos(angle),
      z: pond.center.z + radiusZ * Math.sin(angle),
    };
    const atNorthOrSouthBridge =
      Math.abs(center.x - NESTED_CITY_GARDEN.bridge.center.x) < NESTED_CITY_GARDEN.bridge.width / 2 + 0.28 &&
      Math.abs(center.z - NESTED_CITY_GARDEN.bridge.center.z) > pond.outerRadiusZ - pond.rimWidth * 1.4;
    if (atNorthOrSouthBridge) continue;

    const from = {
      x: pond.center.x + radiusX * Math.cos(angle - angleStep / 2),
      z: pond.center.z + radiusZ * Math.sin(angle - angleStep / 2),
    };
    const to = {
      x: pond.center.x + radiusX * Math.cos(angle + angleStep / 2),
      z: pond.center.z + radiusZ * Math.sin(angle + angleStep / 2),
    };
    copingBoxes.push({
      width: pond.rimWidth,
      height: pond.rimHeight,
      depth: Math.hypot(to.x - from.x, to.z - from.z) + 0.05,
      x: center.x,
      y: pond.rimHeight / 2,
      z: center.z,
      rotationY: segmentYaw({ from, to }),
    });
  }
  addBoxBatch(group, copingBoxes, stoneMaterial, "nested-city-garden:pond-coping-stones");

  const lotusPads = [
    { x: pond.center.x - 1.55, z: pond.center.z - 0.92, scale: 0.78 },
    { x: pond.center.x + 1.62, z: pond.center.z + 0.82, scale: 0.9 },
    { x: pond.center.x - 1.35, z: pond.center.z + 1.35, scale: 0.68 },
  ];
  const lotusLeafGeometry = new THREE.CircleGeometry(0.38, 18);
  const flowerGeometry = new THREE.SphereGeometry(0.13, 12, 8);
  lotusPads.forEach(({ x, z, scale }, index) => {
    addGardenCircle(
      group,
      { x, z },
      scale,
      scale * 0.78,
      pond.waterY + 0.018,
      lotusMaterial,
      `nested-city-garden:lotus-leaf:${index}`,
      lotusLeafGeometry,
    );
    const flower = new THREE.Mesh(flowerGeometry, flowerMaterial);
    flower.name = `nested-city-garden:lotus-blossom:${index}`;
    flower.position.set(x + (index % 2 ? 0.12 : -0.08), pond.waterY + 0.16, z + 0.08);
    flower.scale.set(1, 0.72, 1);
    flower.castShadow = true;
    group.add(flower);
  });
}

function addChineseGardenBridge(
  group: THREE.Group,
  timberMaterial: THREE.Material,
  darkTimberMaterial: THREE.Material,
) {
  const bridge = NESTED_CITY_GARDEN.bridge;
  const segmentLength = bridge.length / bridge.treadCount;
  for (let index = 0; index < bridge.treadCount; index++) {
    const z = bridge.center.z - bridge.length / 2 + (index + 0.5) * segmentLength;
    const deckTop = nestedCityGardenSurfaceAt(bridge.center.x, z) ?? bridge.endHeight;
    addBox(
      group,
      { width: bridge.width, height: bridge.deckThickness, depth: segmentLength + 0.025 },
      { x: bridge.center.x, y: deckTop - bridge.deckThickness / 2, z },
      timberMaterial,
      `nested-city-garden:arched-bridge-plank:${index}`,
      0,
      false,
    );
    for (const side of [-1, 1]) {
      addBox(
        group,
        { width: 0.16, height: 0.17, depth: segmentLength + 0.04 },
        {
          x: bridge.center.x + side * 0.56,
          y: deckTop - 0.18,
          z,
        },
        darkTimberMaterial,
        `nested-city-garden:bridge-stringer:${index}:${side}`,
        0,
        false,
      );
    }
  }

  const railPostCount = 9;
  for (const side of [-1, 1]) {
    const postPoints: Array<{ z: number; surfaceY: number }> = [];
    for (let index = 0; index < railPostCount; index++) {
      const t = index / (railPostCount - 1);
      const z = bridge.center.z - bridge.length / 2 + t * bridge.length;
      const surfaceY = nestedCityGardenSurfaceAt(bridge.center.x, z) ?? bridge.endHeight;
      postPoints.push({ z, surfaceY });
      addBox(
        group,
        { width: 0.09, height: bridge.railHeight * 0.9, depth: 0.09 },
        {
          x: bridge.center.x + side * bridge.railOffset,
          y: surfaceY + bridge.railHeight * 0.45,
          z,
        },
        darkTimberMaterial,
        `nested-city-garden:bridge-rail-post:${side}:${index}`,
        0,
        false,
      );
    }
    for (let index = 0; index < postPoints.length - 1; index++) {
      const from = postPoints[index];
      const to = postPoints[index + 1];
      addBox(
        group,
        { width: 0.1, height: 0.09, depth: to.z - from.z + 0.04 },
        {
          x: bridge.center.x + side * bridge.railOffset,
          y: (from.surfaceY + to.surfaceY) / 2 + bridge.railHeight * 0.82,
          z: (from.z + to.z) / 2,
        },
        timberMaterial,
        `nested-city-garden:bridge-handrail:${side}:${index}`,
        0,
        false,
      );
    }
  }
}

function addChineseGardenPath(
  group: THREE.Group,
  path: (typeof NESTED_CITY_GARDEN.paths)[number],
  gravelMaterial: THREE.Material,
  pavingMaterial: THREE.Material,
  index: number,
) {
  addBox(
    group,
    { width: path.width, height: 0.035, depth: path.length },
    { x: path.center.x, y: 0.0175, z: path.center.z },
    gravelMaterial,
    `nested-city-garden:path-base:${path.id}`,
    0,
    false,
  );
  const paverCount = Math.max(2, Math.ceil(path.length / 0.72));
  const paverDepth = path.length / paverCount;
  for (let step = 0; step < paverCount; step++) {
    const z = path.center.z - path.length / 2 + (step + 0.5) * paverDepth;
    addBox(
      group,
      { width: path.width * (step % 3 === 0 ? 0.78 : 0.86), height: 0.045, depth: paverDepth * 0.83 },
      { x: path.center.x, y: 0.055, z },
      step % 2 === 0 ? pavingMaterial : gravelMaterial,
      `nested-city-garden:path-paver:${index}:${step}`,
      step % 2 === 0 ? 0.025 : -0.02,
      false,
    );
  }
}

function addPavilionBench(
  group: THREE.Group,
  center: CityPlanPoint,
  width: number,
  depth: number,
  name: string,
  pavilion: typeof NESTED_CITY_GARDEN.pavilion,
  seatMaterial: THREE.Material,
  frameMaterial: THREE.Material,
) {
  const seating = pavilion.seating;
  const floorY = pavilion.platformHeight;
  const seatTopY = floorY + seating.height;
  const seatBottomY = seatTopY - seating.thickness;
  const longAlongX = width >= depth;
  const longLength = Math.max(width, depth);
  const legHeight = seatBottomY - floorY;
  const legInset = seating.legWidth / 2 + 0.025;

  addBox(
    group,
    { width, height: seating.thickness, depth },
    { x: center.x, y: seatTopY - seating.thickness / 2, z: center.z },
    seatMaterial,
    `nested-city-garden:pavilion-bench:${name}:seat`,
    0,
    false,
  );
  for (const side of [-1, 1]) {
    const apron = longAlongX
      ? { width: width * 0.82, height: 0.075, depth: 0.075 }
      : { width: 0.075, height: 0.075, depth: depth * 0.82 };
    addBox(
      group,
      apron,
      {
        x: center.x + (longAlongX ? 0 : side * (width / 2 - 0.09)),
        y: seatBottomY - 0.038,
        z: center.z + (longAlongX ? side * (depth / 2 - 0.09) : 0),
      },
      frameMaterial,
      `nested-city-garden:pavilion-bench:${name}:apron:${side}`,
      0,
      false,
    );
  }

  const legCount = Math.max(2, Math.round(longLength / 0.9));
  for (let index = 0; index < legCount; index++) {
    const t = index / (legCount - 1);
    const along = -longLength / 2 + legInset + t * (longLength - legInset * 2);
    addBox(
      group,
      {
        width: seating.legWidth,
        height: legHeight,
        depth: seating.legWidth,
      },
      {
        x: center.x + (longAlongX ? along : 0),
        y: floorY + legHeight / 2,
        z: center.z + (longAlongX ? 0 : along),
      },
      frameMaterial,
      `nested-city-garden:pavilion-bench:${name}:leg:${index}`,
      0,
      false,
    );
  }

  registerCollider(group, makeColliderBox(center, width, depth, floorY, seatTopY));
}

function addPavilionStoneTable(
  group: THREE.Group,
  center: CityPlanPoint,
  pavilion: typeof NESTED_CITY_GARDEN.pavilion,
  stoneMaterial: THREE.Material,
  darkStoneMaterial: THREE.Material,
) {
  const table = pavilion.table;
  const floorY = pavilion.platformHeight;
  const topY = floorY + table.height;
  const stemHeight = table.height - table.topThickness - table.footHeight - table.capHeight;
  const stemBottomY = floorY + table.footHeight;
  const capBottomY = stemBottomY + stemHeight;
  const topBottomY = topY - table.topThickness;

  addBox(
    group,
    { width: table.footWidth, height: table.footHeight, depth: table.footWidth },
    { x: center.x, y: floorY + table.footHeight / 2, z: center.z },
    darkStoneMaterial,
    "nested-city-garden:pavilion-stone-table:foot",
    0,
    false,
  );
  addGardenCylinder(
    group,
    center,
    table.stemRadius * 0.94,
    table.stemRadius,
    stemHeight,
    stemBottomY,
    stoneMaterial,
    "nested-city-garden:pavilion-stone-table:pedestal",
    false,
    16,
  );
  addGardenCylinder(
    group,
    center,
    table.capRadius,
    table.capRadius * 0.82,
    table.capHeight,
    capBottomY,
    darkStoneMaterial,
    "nested-city-garden:pavilion-stone-table:capital",
    false,
    16,
  );
  addGardenCylinder(
    group,
    center,
    table.topRadius * 0.96,
    table.topRadius,
    table.topThickness,
    topBottomY,
    stoneMaterial,
    "nested-city-garden:pavilion-stone-table:top",
    false,
    24,
  );

  const inlay = new THREE.Mesh(
    new THREE.TorusGeometry(table.inlayRadius, table.inlayTube, 8, 40),
    darkStoneMaterial,
  );
  inlay.name = "nested-city-garden:pavilion-stone-table:inlaid-ring";
  inlay.rotation.x = Math.PI / 2;
  inlay.position.set(center.x, topY + 0.002, center.z);
  inlay.castShadow = true;
  inlay.receiveShadow = true;
  group.add(inlay);

  registerCollider(group, makeColliderBox(
    center,
    table.topRadius * 2,
    table.topRadius * 2,
    floorY,
    topY,
  ));
}

function addChineseGardenPavilion(
  group: THREE.Group,
  stoneMaterial: THREE.Material,
  darkStoneMaterial: THREE.Material,
  timberMaterial: THREE.Material,
  darkTimberMaterial: THREE.Material,
  pillarMaterial: THREE.Material,
  roofMaterial: THREE.Material,
  roofUndersideMaterial: THREE.Material,
  goldMaterial: THREE.Material,
  lanternGlowMaterial: THREE.Material,
) {
  const pavilion = NESTED_CITY_GARDEN.pavilion;
  const center = pavilion.center;
  const platform = makeColliderBox(
    center,
    pavilion.platformWidth,
    pavilion.platformDepth,
    0,
    pavilion.platformHeight,
  );
  platform.standable = true;
  registerCollider(group, platform);
  addBox(
    group,
    { width: pavilion.platformWidth, height: pavilion.platformStoneHeight, depth: pavilion.platformDepth },
    { x: center.x, y: pavilion.platformStoneHeight / 2, z: center.z },
    stoneMaterial,
    "nested-city-garden:pavilion-stone-plinth",
    0,
    false,
  );
  addBox(
    group,
    {
      width: pavilion.platformWidth - 0.12,
      height: pavilion.floorThickness,
      depth: pavilion.platformDepth - 0.12,
    },
    {
      x: center.x,
      y: pavilion.platformStoneHeight + pavilion.floorThickness / 2,
      z: center.z,
    },
    timberMaterial,
    "nested-city-garden:pavilion-timber-floor",
    0,
    false,
  );

  let lowerStepTop = 0;
  for (const [index, step] of pavilion.steps.entries()) {
    const height = step.topY - lowerStepTop;
    addBox(
      group,
      { width: pavilion.stepWidth, height, depth: pavilion.stepDepth },
      { x: step.center.x, y: lowerStepTop + height / 2, z: step.center.z },
      index === 0 ? darkTimberMaterial : stoneMaterial,
      `nested-city-garden:pavilion-entry-step:${index}`,
      0,
      false,
    );
    const stepCollider = makeColliderBox(
      step.center,
      pavilion.stepWidth,
      pavilion.stepDepth,
      lowerStepTop,
      step.topY,
    );
    stepCollider.standable = true;
    registerCollider(group, stepCollider);
    lowerStepTop = step.topY;
  }

  const seating = pavilion.seating;
  const benches = [
    {
      name: "north",
      center: { x: center.x, z: center.z - seating.endInsetZ },
      width: seating.endLength,
      depth: seating.depth,
    },
    {
      name: "south-left",
      center: { x: center.x - seating.entrySegmentOffsetX, z: center.z + seating.endInsetZ },
      width: seating.entrySegmentLength,
      depth: seating.depth,
    },
    {
      name: "south-right",
      center: { x: center.x + seating.entrySegmentOffsetX, z: center.z + seating.endInsetZ },
      width: seating.entrySegmentLength,
      depth: seating.depth,
    },
    {
      name: "west",
      center: { x: center.x - seating.sideInsetX, z: center.z },
      width: seating.depth,
      depth: seating.sideLength,
    },
    {
      name: "east",
      center: { x: center.x + seating.sideInsetX, z: center.z },
      width: seating.depth,
      depth: seating.sideLength,
    },
  ];
  for (const bench of benches) {
    addPavilionBench(
      group,
      bench.center,
      bench.width,
      bench.depth,
      bench.name,
      pavilion,
      timberMaterial,
      darkTimberMaterial,
    );
  }
  addPavilionStoneTable(group, center, pavilion, stoneMaterial, darkStoneMaterial);

  const pillarPositions = [
    { x: center.x - pavilion.columnInsetX, z: center.z - pavilion.columnInsetZ },
    { x: center.x + pavilion.columnInsetX, z: center.z - pavilion.columnInsetZ },
    { x: center.x - pavilion.columnInsetX, z: center.z + pavilion.columnInsetZ },
    { x: center.x + pavilion.columnInsetX, z: center.z + pavilion.columnInsetZ },
  ];
  pillarPositions.forEach((position, index) => {
    addGardenCylinder(
      group,
      position,
      pavilion.columnRadius,
      pavilion.columnRadius * 1.18,
      pavilion.columnHeight,
      pavilion.platformHeight,
      pillarMaterial,
      `nested-city-garden:pavilion-red-pillar:${index}`,
      true,
      14,
    );
    addGardenCylinder(
      group,
      position,
      0.25,
      0.27,
      0.16,
      pavilion.platformHeight,
      stoneMaterial,
      `nested-city-garden:pavilion-column-base:${index}`,
      false,
      12,
    );
    addGardenCylinder(
      group,
      position,
      0.26,
      0.22,
      0.12,
      pavilion.beamY - 0.05,
      timberMaterial,
      `nested-city-garden:pavilion-column-capital:${index}`,
      false,
      12,
    );
  });

  const beamHeight = 0.2;
  const halfColumnX = pavilion.columnInsetX;
  const halfColumnZ = pavilion.columnInsetZ;
  addBox(
    group,
    { width: halfColumnX * 2 + 0.38, height: beamHeight, depth: 0.22 },
    { x: center.x, y: pavilion.beamY, z: center.z - halfColumnZ },
    darkTimberMaterial,
    "nested-city-garden:pavilion-north-tie-beam",
    0,
    false,
  );
  addBox(
    group,
    { width: halfColumnX * 2 + 0.38, height: beamHeight, depth: 0.22 },
    { x: center.x, y: pavilion.beamY, z: center.z + halfColumnZ },
    darkTimberMaterial,
    "nested-city-garden:pavilion-south-tie-beam",
    0,
    false,
  );
  for (const side of [-1, 1]) {
    addBox(
      group,
      { width: 0.22, height: beamHeight, depth: halfColumnZ * 2 + 0.3 },
      { x: center.x + side * halfColumnX, y: pavilion.beamY, z: center.z },
      darkTimberMaterial,
      `nested-city-garden:pavilion-side-tie-beam:${side}`,
      0,
      false,
    );
  }

  const roofTop = makeChineseRoofGeometry(
    center,
    pavilion.roofWidth,
    pavilion.roofDepth,
    pavilion.eaveY,
    pavilion.ridgeY,
    pavilion.roofCornerLift,
  );
  const roofUnderside = makeChineseRoofGeometry(
    center,
    pavilion.roofWidth,
    pavilion.roofDepth,
    pavilion.eaveY,
    pavilion.ridgeY,
    pavilion.roofCornerLift,
    -pavilion.roofThickness,
  );
  const roof = new THREE.Mesh(roofTop, roofMaterial);
  roof.name = "nested-city-garden:pavilion-upturned-hip-roof";
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);
  const underside = new THREE.Mesh(roofUnderside, roofUndersideMaterial);
  underside.name = "nested-city-garden:pavilion-roof-soffit";
  underside.castShadow = false;
  underside.receiveShadow = true;
  group.add(underside);

  addBox(
    group,
    { width: pavilion.roofWidth * 0.48, height: 0.1, depth: 0.18 },
    { x: center.x, y: pavilion.ridgeY + 0.02, z: center.z },
    goldMaterial,
    "nested-city-garden:pavilion-ridge-ornament",
    0,
    false,
  );
  for (const dx of [-1, 1]) {
    addGardenCylinder(
      group,
      { x: center.x + dx * pavilion.roofWidth * 0.2, z: center.z },
      0.075,
      0.1,
      0.24,
      pavilion.ridgeY + 0.04,
      goldMaterial,
      `nested-city-garden:pavilion-ridge-finial:${dx}`,
      false,
      8,
    );
  }
  for (const dx of [-1, 1]) {
    for (const dz of [-1, 1]) {
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), goldMaterial);
      finial.name = `nested-city-garden:pavilion-upturned-eave-finial:${dx}:${dz}`;
      finial.position.set(
        center.x + dx * pavilion.roofWidth / 2,
        pavilion.eaveY + pavilion.roofCornerLift,
        center.z + dz * pavilion.roofDepth / 2,
      );
      finial.castShadow = true;
      group.add(finial);
    }
  }

  addGardenCylinder(
    group,
    center,
    0.045,
    0.045,
    0.22,
    pavilion.beamY - 0.22,
    darkTimberMaterial,
    "nested-city-garden:pavilion-hanging-lantern-frame",
    false,
    10,
  );
  const hangingLantern = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 10), lanternGlowMaterial);
  hangingLantern.name = "nested-city-garden:pavilion-hanging-lantern";
  hangingLantern.position.set(center.x, pavilion.beamY - 0.24, center.z);
  hangingLantern.scale.set(0.8, 1.1, 0.8);
  group.add(hangingLantern);
}

function addChineseGardenLantern(
  group: THREE.Group,
  center: CityPlanPoint,
  height: number,
  stoneMaterial: THREE.Material,
  darkTimberMaterial: THREE.Material,
  glowMaterial: THREE.Material,
  roofMaterial: THREE.Material,
  index: number,
) {
  const baseHeight = 0.18;
  const stemHeight = Math.max(0.38, height * 0.34);
  const chamberHeight = Math.max(0.28, height * 0.24);
  const roofHeight = 0.2;
  const stemBottom = baseHeight;
  const chamberBottom = stemBottom + stemHeight;
  const roofBottom = chamberBottom + chamberHeight;
  const roofTop = Math.min(height - 0.1, roofBottom + roofHeight);
  addGardenCylinder(group, center, 0.27, 0.3, baseHeight, 0, stoneMaterial,
    `nested-city-garden:stone-lantern:${index}:base`, false, 8);
  addGardenCylinder(group, center, 0.11, 0.14, stemHeight, stemBottom, darkTimberMaterial,
    `nested-city-garden:stone-lantern:${index}:stem`, false, 8);
  addBox(
    group,
    { width: 0.42, height: chamberHeight, depth: 0.42 },
    { x: center.x, y: chamberBottom + chamberHeight / 2, z: center.z },
    darkTimberMaterial,
    `nested-city-garden:stone-lantern:${index}:chamber-frame`,
    0,
    false,
  );
  const lanternGlass = new THREE.Mesh(new THREE.BoxGeometry(0.25, chamberHeight * 0.66, 0.25), glowMaterial);
  lanternGlass.name = `nested-city-garden:stone-lantern:${index}:warm-glass`;
  lanternGlass.position.set(center.x, chamberBottom + chamberHeight / 2, center.z);
  group.add(lanternGlass);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.37, Math.max(0.16, roofTop - roofBottom), 4), roofMaterial);
  cap.name = `nested-city-garden:stone-lantern:${index}:pagoda-cap`;
  cap.rotation.y = Math.PI / 4;
  cap.position.set(center.x, (roofBottom + roofTop) / 2, center.z);
  cap.castShadow = true;
  group.add(cap);
  addGardenCylinder(group, center, 0.06, 0.08, height - roofTop, roofTop, stoneMaterial,
    `nested-city-garden:stone-lantern:${index}:finial`, false, 8);
  registerCollider(group, makeColliderBox(center, 0.62, 0.62, 0, height));
}

function addChineseGardenPine(
  group: THREE.Group,
  center: CityPlanPoint,
  height: number,
  barkMaterial: THREE.Material,
  leafMaterial: THREE.Material,
  index: number,
) {
  const trunkHeight = height * 0.42;
  addGardenCylinder(group, center, 0.1, 0.16, trunkHeight, 0, barkMaterial,
    `nested-city-garden:pine:${index}:trunk`, true, 9);
  const tiers = [
    { base: trunkHeight * 0.48, height: height * 0.39, radius: height * 0.29 },
    { base: trunkHeight * 0.8, height: height * 0.32, radius: height * 0.24 },
    { base: trunkHeight * 1.1, height: height * 0.27, radius: height * 0.18 },
  ];
  tiers.forEach((tier, tierIndex) => {
    const crown = new THREE.Mesh(new THREE.ConeGeometry(tier.radius, tier.height, 9), leafMaterial);
    crown.name = `nested-city-garden:pine:${index}:tier:${tierIndex}`;
    crown.position.set(center.x, tier.base + tier.height / 2, center.z);
    crown.rotation.y = (index % 2) * 0.18;
    crown.castShadow = true;
    crown.receiveShadow = true;
    group.add(crown);
  });
}

function addChineseGarden(
  group: THREE.Group,
  materials: {
    stone: THREE.Material;
    darkStone: THREE.Material;
    gravel: THREE.Material;
    paving: THREE.Material;
    timber: THREE.Material;
    darkTimber: THREE.Material;
    pillar: THREE.Material;
    roof: THREE.Material;
    roofUnderside: THREE.Material;
    gold: THREE.Material;
    water: THREE.Material;
    lotus: THREE.Material;
    flower: THREE.Material;
    leaves: THREE.Material;
    bark: THREE.Material;
    lanternGlow: THREE.Material;
  },
) {
  const garden = new THREE.Group();
  garden.name = "nested-city-central-chinese-garden-1F";
  garden.userData.kind = "nestedCityChineseGarden";
  garden.userData.floorY = 0;
  group.add(garden);

  for (const [index, path] of NESTED_CITY_GARDEN.paths.entries()) {
    addChineseGardenPath(garden, path, materials.gravel, materials.paving, index);
  }
  addChineseGardenPond(
    garden,
    materials.stone,
    materials.darkStone,
    materials.water,
    materials.timber,
    materials.lotus,
    materials.flower,
  );
  addChineseGardenBridge(garden, materials.timber, materials.darkTimber);
  addChineseGardenPavilion(
    garden,
    materials.stone,
    materials.darkStone,
    materials.timber,
    materials.darkTimber,
    materials.pillar,
    materials.roof,
    materials.roofUnderside,
    materials.gold,
    materials.lanternGlow,
  );
  NESTED_CITY_GARDEN.lanterns.forEach(({ center, height }, index) => {
    addChineseGardenLantern(
      garden,
      center,
      height,
      materials.stone,
      materials.darkTimber,
      materials.lanternGlow,
      materials.roof,
      index,
    );
  });
  NESTED_CITY_GARDEN.pines.forEach(({ center, height }, index) => {
    addChineseGardenPine(garden, center, height, materials.bark, materials.leaves, index);
  });
}

const EMPTY_HIDDEN_WALL_BOOK_IDS: readonly string[] = [];

export const NestedCityGeometry: React.FC<{
  api: StudySceneApi;
  wallDecorBooks: readonly WallShelfDecorBook[];
  hiddenBlankBookIds?: readonly string[];
  whiteModel?: boolean;
  structureOnly?: boolean;
}> = ({
  api,
  wallDecorBooks,
  hiddenBlankBookIds = EMPTY_HIDDEN_WALL_BOOK_IDS,
  whiteModel = false,
  structureOnly = false,
}) => {
  const wallBookMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const hiddenWallBookIdsRef = useRef<ReadonlySet<string>>(new Set(hiddenBlankBookIds));

  // eslint-disable-next-line react-hooks/immutability -- this effect intentionally mutates the Three.js scene graph
  useEffect(() => {
    const group = new THREE.Group();
    let wallBooksMesh: THREE.InstancedMesh | null = null;
    group.name = "multi-level-trapezoid-library";
    api.scene.add(group);

    const originalEnvironmentIntensity = api.scene.environmentIntensity;
    // Three.js owns this mutable scene property; isolate the structural view from environment reflections.
    // eslint-disable-next-line react-hooks/immutability -- intentional imperative Three.js scene mutation
    if (structureOnly) api.scene.environmentIntensity = 0;

    const materials: THREE.Material[] = [];
    const material = (options: THREE.MeshStandardMaterialParameters) => {
      const created = new THREE.MeshStandardMaterial(options);
      materials.push(created);
      return created;
    };
    const color = (normal: string, white = "#f2f0ec") => whiteModel ? white : normal;

    const wallMaterial = material({
      color: color("#41474b"), roughness: 0.88, metalness: 0.08, envMapIntensity: structureOnly ? 0 : 0.05,
    });
    const groundMaterial = material({
      color: color(structureOnly ? "#795d42" : "#725c47"), roughness: 0.82, metalness: 0.02, envMapIntensity: 0,
    });
    const galleryMaterial = material({
      color: color(structureOnly ? "#846747" : "#806345"), roughness: 0.78, metalness: 0.01, envMapIntensity: 0,
    });
    const corridorMaterial = material({
      color: color(structureOnly ? "#a18461" : "#947352"), roughness: 0.78, metalness: 0.01, envMapIntensity: 0,
    });
    const darkMaterial = material({
      color: color("#343a3e"), roughness: 0.72, metalness: 0.32, envMapIntensity: structureOnly ? 0 : 0.06,
    });
    const shelfAnisotropy = Math.min(api.quality.textureAnisotropy, api.renderer.capabilities.getMaxAnisotropy());
    const shelfWoodTexture = whiteModel
      ? null
      : makeShelfSurfaceTexture("walnut", api.quality.detailMapSize, shelfAnisotropy);
    const shelfBackTexture = whiteModel
      ? null
      : makeShelfSurfaceTexture("marble", api.quality.detailMapSize, shelfAnisotropy);
    const shelfGlowTexture = makeWarmShelfGlowTexture(whiteModel);
    const ownedTextures = [shelfGlowTexture, shelfWoodTexture, shelfBackTexture]
      .filter((texture): texture is THREE.CanvasTexture => texture !== null);
    const textureDisposers: Array<() => void> = [];
    const shelfWoodMaterial = material({
      color: color(LOOK.shelfWood), map: shelfWoodTexture,
      roughness: 0.52, metalness: 0.03,
    });
    const shelfBackMaterial = material({
      color: color(LOOK.shelfBack), map: shelfBackTexture,
      roughness: 0.8, metalness: 0,
      emissive: new THREE.Color(whiteModel ? "#f2f0ec" : "#5d472f"),
      emissiveIntensity: whiteModel ? 0 : 0.07,
    });
    if (!whiteModel) {
      const anisotropy = shelfAnisotropy;
      textureDisposers.push(attachPhotoMap(shelfWoodMaterial, "walnut", {
        anisotropy,
        repeat: TEXTURES.repeat.shelf,
        tint: LOOK.shelfWoodTint,
      }));
      textureDisposers.push(attachPhotoMap(shelfBackMaterial, "marble", {
        anisotropy,
        repeat: [2.6, 1.2],
        tint: LOOK.shelfBackTint,
      }));
    }
    const shelfLedMaterial = new THREE.MeshBasicMaterial({ color: color(LOOK.ledSoft), toneMapped: false });
    const shelfGlowMaterial = new THREE.MeshBasicMaterial({
      map: shelfGlowTexture,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    materials.push(shelfLedMaterial, shelfGlowMaterial);
    const timberMaterial = material({
      color: color("#b78350"), roughness: 0.73, metalness: 0.01, envMapIntensity: 0,
    });
    const stairWoodMaterial = material({
      color: color("#a67748"), roughness: 0.68, metalness: 0.02, envMapIntensity: 0,
    });
    const wallBookMaterial = material({
      color: "#ffffff", roughness: 0.86, metalness: 0, envMapIntensity: 0,
    });
    const glassMaterial = material({
      color: color("#a9c1c6"), roughness: 0.16, metalness: 0.08, transparent: true, opacity: whiteModel ? 0.28 : 0.24,
      depthWrite: false, side: THREE.DoubleSide,
    });
    const tableMetalMaterial = material({
      color: color("#4a4d4b"), roughness: 0.58, metalness: 0.42, envMapIntensity: 0,
    });
    const soilMaterial = material({ color: color("#49382b"), roughness: 1, metalness: 0, envMapIntensity: 0 });
    const leafMaterial = material({
      color: color("#698253"), roughness: 0.9, metalness: 0, envMapIntensity: 0,
    });
    const gardenAnisotropy = Math.min(api.quality.textureAnisotropy, api.renderer.capabilities.getMaxAnisotropy());
    const gardenOwnedTextures: THREE.Texture[] = [];
    const makeGardenMaps = (kind: GardenSurfaceKind) => {
      const maps = makeGardenSurfaceMaps(kind, api.quality.detailMapSize, gardenAnisotropy);
      gardenOwnedTextures.push(maps.map, maps.bump, maps.roughness);
      return maps;
    };
    const stoneMaps = whiteModel ? null : makeGardenMaps("stone");
    const timberMaps = whiteModel ? null : makeGardenMaps("timber");
    const lacquerMaps = whiteModel ? null : makeGardenMaps("lacquer");
    const roofTileMaps = whiteModel ? null : makeGardenMaps("roofTile");

    const applyGardenMaps = (surface: THREE.MeshStandardMaterial, maps: GardenSurfaceMaps, bumpScale: number) => {
      surface.map = maps.map;
      surface.bumpMap = maps.bump;
      surface.bumpScale = bumpScale;
      surface.roughnessMap = maps.roughness;
      surface.needsUpdate = true;
    };
    const gardenStoneMaterial = material({ color: color("#a99b82"), roughness: 0.94, metalness: 0, envMapIntensity: 0.06 });
    const gardenDarkStoneMaterial = material({ color: color("#4c5b56"), roughness: 0.94, metalness: 0, envMapIntensity: 0.06 });
    const gardenGravelMaterial = material({ color: color("#827760"), roughness: 1, metalness: 0, envMapIntensity: 0.02 });
    const gardenPavingMaterial = material({ color: color("#c1b18e"), roughness: 0.96, metalness: 0, envMapIntensity: 0.06 });
    const gardenTimberMaterial = material({ color: color("#986743"), roughness: 0.86, metalness: 0, envMapIntensity: 0.04 });
    const gardenDarkTimberMaterial = material({ color: color("#50382a"), roughness: 0.88, metalness: 0, envMapIntensity: 0.04 });
    const gardenPillarMaterial = material({ color: color("#873f31"), roughness: 0.84, metalness: 0, envMapIntensity: 0.04 });
    const gardenRoofMaterial = material({
      color: color("#3f6656"), roughness: 0.82, metalness: 0.01, envMapIntensity: 0.12, side: THREE.DoubleSide,
    });
    const gardenRoofUndersideMaterial = material({
      color: color("#684832"), roughness: 0.9, metalness: 0, envMapIntensity: 0.04, side: THREE.DoubleSide,
    });
    if (stoneMaps) {
      applyGardenMaps(gardenStoneMaterial, stoneMaps, 0.045);
      applyGardenMaps(gardenDarkStoneMaterial, stoneMaps, 0.05);
      applyGardenMaps(gardenGravelMaterial, stoneMaps, 0.06);
      applyGardenMaps(gardenPavingMaterial, stoneMaps, 0.035);
    }
    if (timberMaps) {
      applyGardenMaps(gardenTimberMaterial, timberMaps, 0.025);
      applyGardenMaps(gardenDarkTimberMaterial, timberMaps, 0.028);
      applyGardenMaps(gardenRoofUndersideMaterial, timberMaps, 0.018);
    }
    if (lacquerMaps) applyGardenMaps(gardenPillarMaterial, lacquerMaps, 0.014);
    if (roofTileMaps) applyGardenMaps(gardenRoofMaterial, roofTileMaps, 0.022);
    const gardenGoldMaterial = material({ color: color("#a8834b"), roughness: 0.62, metalness: 0.24, envMapIntensity: 0.06 });
    const gardenWaterMaterial = material({
      color: color("#357680"), roughness: 0.2, metalness: 0.12, transparent: true, opacity: 0.88,
      depthWrite: false, side: THREE.DoubleSide,
    });
    const gardenLotusMaterial = material({ color: color("#557d59"), roughness: 0.9, metalness: 0 });
    const gardenFlowerMaterial = material({ color: color("#efd0d5"), roughness: 0.68, metalness: 0 });
    const gardenBarkMaterial = material({ color: color("#694a32"), roughness: 0.9, metalness: 0 });
    const gardenLanternGlowMaterial = material({
      color: color("#f5bd69"), emissive: color("#f1a542"), emissiveIntensity: whiteModel ? 0.16 : 1.2,
      roughness: 0.36, metalness: 0,
    });

    const ownedGeometries: THREE.BufferGeometry[] = [];
    addTrapezoidShell(group, wallMaterial);
    if (structureOnly) addGroundFloor(group, groundMaterial);
    addGalleryFloors(group, galleryMaterial, corridorMaterial, structureOnly);
    wallBooksMesh = addSideBookshelves(
      group,
      NESTED_CITY.trapezoid.wallEdges,
      shelfBackMaterial,
      shelfWoodMaterial,
      shelfLedMaterial,
      shelfGlowMaterial,
      wallBookMaterial,
      wallDecorBooks,
      whiteModel,
    );
    wallBookMeshRef.current = wallBooksMesh;
    if (wallBooksMesh) applyHiddenWallBooks(wallBooksMesh, wallDecorBooks, hiddenWallBookIdsRef.current);
    addGallerySupportBeams(group, darkMaterial);
    addGallerySupportColumns(group, darkMaterial);
    addGalleryGuardrails(group, darkMaterial, glassMaterial);
    addGalleryStairs(group, stairWoodMaterial, corridorMaterial, darkMaterial);

    addGalleryFurniture(group, NESTED_CITY.trapezoid.wallEdges, timberMaterial, tableMetalMaterial, soilMaterial, leafMaterial);
    addChineseGarden(group, {
      stone: gardenStoneMaterial,
      darkStone: gardenDarkStoneMaterial,
      gravel: gardenGravelMaterial,
      paving: gardenPavingMaterial,
      timber: gardenTimberMaterial,
      darkTimber: gardenDarkTimberMaterial,
      pillar: gardenPillarMaterial,
      roof: gardenRoofMaterial,
      roofUnderside: gardenRoofUndersideMaterial,
      gold: gardenGoldMaterial,
      water: gardenWaterMaterial,
      lotus: gardenLotusMaterial,
      flower: gardenFlowerMaterial,
      leaves: leafMaterial,
      bark: gardenBarkMaterial,
      lanternGlow: gardenLanternGlowMaterial,
    });

    if (structureOnly) {
      const hemisphere = new THREE.HemisphereLight("#f4f6fa", "#77736c", 2.25);
      const key = new THREE.DirectionalLight("#fff4e6", 2.65);
      key.position.set(42, 64, 38);
      key.target.position.set(0, 7, 0);
      key.castShadow = true;
      key.shadow.mapSize.set(api.quality.shadowMap, api.quality.shadowMap);
      key.shadow.camera.left = -34;
      key.shadow.camera.right = 34;
      key.shadow.camera.top = 34;
      key.shadow.camera.bottom = -34;
      key.shadow.camera.near = 0.1;
      key.shadow.camera.far = 120;
      key.shadow.bias = -0.0002;
      group.add(hemisphere, key, key.target);
    }

    // Keep the plant geometry shared among planters, but dispose it with this scene group.
    group.traverse((object) => {
      if (object instanceof THREE.Mesh && object.geometry !== UNIT_BOX && !ownedGeometries.includes(object.geometry)) {
        ownedGeometries.push(object.geometry);
      }
    });

    return () => {
      api.scene.remove(group);
      if (wallBookMeshRef.current === wallBooksMesh) wallBookMeshRef.current = null;
      if (structureOnly) api.scene.environmentIntensity = originalEnvironmentIntensity;
      textureDisposers.forEach((dispose) => dispose());
      ownedGeometries.forEach((geometry) => geometry.dispose());
      materials.forEach((entry) => entry.dispose());
      ownedTextures.forEach((texture) => texture.dispose());
      gardenOwnedTextures.forEach((texture) => texture.dispose());
    };
  }, [api, structureOnly, wallDecorBooks, whiteModel]);

  useLayoutEffect(() => {
    const hiddenIds = new Set(hiddenBlankBookIds);
    hiddenWallBookIdsRef.current = hiddenIds;
    const mesh = wallBookMeshRef.current;
    if (mesh && mesh.count === wallDecorBooks.length && wallDecorBooks.length) {
      applyHiddenWallBooks(mesh, wallDecorBooks, hiddenIds);
    }
  }, [hiddenBlankBookIds, wallDecorBooks]);

  return null;
};
