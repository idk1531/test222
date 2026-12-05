import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import {
  CAMERA, CABINET_FOOTPRINT, CATEGORY_LABEL_PLANE, CHAIR, COLLIDERS, DESK, DESK_FOOTPRINT, DESK_PREVIEW_PLANE, DESK_SNAP, FIDELITY, JUMP,
  MARBLE_ROUGH, MATCH_VIEW, NESTED_CITY, NESTED_CITY_CAMERA_VIEWS, NESTED_CITY_GARDEN, PLAYER_RADIUS, ROOM, ROOM_AREA_SCALE, ROOM_INTERACTION_RANGE, SHELF, SHELF_INWARD, SIT,
  cityTrapezoidCornerFootprint, cityTrapezoidWallBandFootprint, clipCityPolygonToTrapezoid,
  collectSceneColliders, floorHeightBelow, hasWalkableSupport, isCityPointInsidePolygon, isCityPointInsideTrapezoid,
  colliderOverlapsCircle, makeColliderBox, nestedCityGardenSurfaceAt, nestedCityGuardrailSegments, nestedCityInspectionDistance,
  RENDER_QUALITY, SUN, TEXTURES, WINDOW, canvasSizeForPlane, heldCoverPlaneSize, spineLabelLayout, spineLabelTextBounds, spineTitleGlyphs,
  clampRoomPosition, clampPitchRad, clampHeight, clampToDesk,
  forwardFromYawPitch, easeInOutCubic, groundHeightAt, isWithinSitTrigger, isWithinRoomInteractionRange, projectToScreen, detectQuality,
  pixelRatioForViewport, resolveSceneQuality,
  resolveAirborneSurfaceMove, resolveCollision, nestedCityFloorLabel, shelfFrontX, shelfPlankCount, shelfPlankY, stepJump, roomFovFor, thirdPersonHandOffset,
  yawFromLookDelta, pitchFromLookDelta, resolveThirdPersonCamera, canJump, stepVerticalMotion,
  THIRD_PERSON, firstPersonHeldAnchor, firstPersonViewVisibility, VIEW_MODEL, PLAYER_RADIUS as RADIUS,
} from "../src/lib/room3d";
import { DEFAULT_CAMERA } from "../src/lib/study";
import { canvasCJKFont } from "../src/lib/fonts";
import { CHARACTER, characterAnim } from "../src/lib/character";
import { resolveAction, type HitKind, type InputKey, type RoomAction, type RoomActionCtx } from "../src/lib/roomActions";
import { makeNestedWallShelfDecorBooks } from "../src/lib/wallShelfBooks";

const edge = clampRoomPosition(100, -100);
assert.ok(isCityPointInsidePolygon(edge, NESTED_CITY.trapezoid.walkableFootprint),
  "camera/player clamps must use the inset trapezoid, not the old square room boundary");
assert.ok(!isCityPointInsideTrapezoid({ x: 100, z: -100 }, 0.84));

// Trapezoid envelope and four corridor levels (1F–4F).
assert.equal(ROOM_AREA_SCALE, 16);
assert.equal(ROOM.width, 48);
assert.equal(ROOM.depth, 48);
assert.equal(ROOM.width * ROOM.depth, 2304);
assert.equal(ROOM.height, 16);
assert.equal(ROOM.wall, 0.32);
assert.deepEqual(DEFAULT_CAMERA, { yaw: 70, pitch: 15, x: 0, z: 22.4, height: 1.52, floorY: 0 });
assert.deepEqual(NESTED_CITY.levels, [0, 4, 8, 12]);
assert.deepEqual(nestedCityFloorLabel(0), { full: "1F · 0 m", compact: "1F" });
assert.deepEqual(nestedCityFloorLabel(4), { full: "2F · 4 m", compact: "2F" });
assert.deepEqual(nestedCityFloorLabel(8), { full: "3F · 8 m", compact: "3F" });
assert.deepEqual(nestedCityFloorLabel(12), { full: "4F · 12 m", compact: "4F" });
assert.deepEqual(nestedCityFloorLabel(2), { full: "樓層間", compact: "樓層間" });
assert.deepEqual(nestedCityFloorLabel(Number.NaN), { full: "位置未知", compact: "未知" });

const nestedWallBooks = makeNestedWallShelfDecorBooks();
const nestedWallBooksRepeated = makeNestedWallShelfDecorBooks();
assert.ok(nestedWallBooks.length > 0, "multi-level side-wall shelving must provide interactive blank books");
assert.equal(new Set(nestedWallBooks.map((book) => book.id)).size, nestedWallBooks.length,
  "wall blank-book source IDs must be unique for raycast and persistence mapping");
assert.deepEqual(new Set(nestedWallBooks.map((book) => book.wallId)), new Set(["BC", "AD"]));
assert.deepEqual(new Set(nestedWallBooks.map((book) => book.floorY)), new Set(NESTED_CITY.levels));
assert.deepEqual(
  [nestedWallBooks[0].id, nestedWallBooks.at(-1)?.id],
  [nestedWallBooksRepeated[0].id, nestedWallBooksRepeated.at(-1)?.id],
  "wall blank-book transforms must keep stable IDs across scene rebuilds",
);

// Trapezoid envelope and complete four-sided corridor rings (coordinates are X/Z in metres).
{
  const { trapezoid, corridor, gallery } = NESTED_CITY;
  const { A, B, C, D } = trapezoid.points;
  const trapezoidVertices = [A, B, C, D];
  assert.deepEqual([A, B, C, D], [
    { x: -12, z: -24 }, { x: 12, z: -24 }, { x: 24, z: 24 }, { x: -24, z: 24 },
  ]);
  assert.equal(trapezoid.shortBase, 24);
  assert.equal(trapezoid.longBase, 48);
  assert.equal(trapezoid.depth, 48);
  assert.equal(trapezoid.openEdge, "CD");
  assert.deepEqual(trapezoid.wallEdges.map(({ id }) => id), ["AB", "BC", "AD"],
    "CD remains an open exterior edge, not a building wall");
  assert.deepEqual(trapezoid.corridorEdges.map(({ id }) => id), ["AB", "BC", "CD", "DA"],
    "the corridor nevertheless follows all four sides, including the open CD edge");
  assert.deepEqual(trapezoid.wallBandLevels, [0, 4, 8, 12, 16]);
  assert.equal(trapezoid.walkableFootprint.length, 4);
  assert.ok(trapezoid.walkableFootprint.every((point) => isCityPointInsidePolygon(point, trapezoidVertices)),
    "the playable floor/camera polygon must be inset inside the exterior trapezoid");
  for (const wall of trapezoid.wallEdges) {
    const wallBand = cityTrapezoidWallBandFootprint(wall, ROOM.wall);
    assert.ok(wallBand.length >= 4 && wallBand.every((point) => isCityPointInsidePolygon(point, trapezoidVertices)),
      `${wall.id} exterior wall thickness must be directed inward and clipped to ABCD`);
  }
  for (const corner of trapezoidVertices) {
    const post = cityTrapezoidCornerFootprint(corner, ROOM.wall);
    assert.ok(post.length >= 3 && post.every((point) => isCityPointInsidePolygon(point, trapezoidVertices)),
      "the corner-post footprint must not extend beyond the actual outer wall");
  }

  assert.deepEqual(corridor.floors, [0, 4, 8, 12]);
  assert.equal(corridor.width, 2);
  assert.equal(NESTED_CITY.floorHeight, 4);
  assert.deepEqual(corridor.perimeterEdges.map(({ id }) => id), ["AB", "BC", "CD", "DA"]);
  assert.deepEqual(corridor.segments.map(({ id }) => id), ["AB", "BC", "CD", "DA"]);
  assert.ok(corridor.segments.every(({ width }) => width === corridor.width));
  assert.deepEqual(corridor.floorLayouts.map(({ level, floorNumber, parity, sideWall, sideClearance, perimeterInsets }) => ({
    level, floorNumber, parity, sideWall, sideClearance, perimeterInsets,
  })), [
    { level: 0, floorNumber: 1, parity: "odd", sideWall: "AD", sideClearance: 0, perimeterInsets: [ROOM.wall, ROOM.wall, 0, ROOM.wall] },
    { level: 4, floorNumber: 2, parity: "even", sideWall: "BC", sideClearance: corridor.width, perimeterInsets: [ROOM.wall + corridor.width, ROOM.wall + corridor.width, corridor.width, ROOM.wall + corridor.width] },
    { level: 8, floorNumber: 3, parity: "odd", sideWall: "AD", sideClearance: 0, perimeterInsets: [ROOM.wall, ROOM.wall, 0, ROOM.wall] },
    { level: 12, floorNumber: 4, parity: "even", sideWall: "BC", sideClearance: corridor.width, perimeterInsets: [ROOM.wall + corridor.width, ROOM.wall + corridor.width, corridor.width, ROOM.wall + corridor.width] },
  ], "every floor has the four-sided ring; even floors keep a full 2 m gap from the inner wall face");
  assert.deepEqual(gallery.floorLayouts.map(({ level, parity }) => ({ level, parity })), [
    { level: 4, parity: "even" }, { level: 8, parity: "odd" }, { level: 12, parity: "even" },
  ]);
  assert.equal(gallery.width, 4.6);
  assert.equal(gallery.floorLayouts.length * 4, 12,
    "the three gallery levels must provide twelve individually seatable reading chairs");

  const signedArea = (points: readonly { x: number; z: number }[]) => points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + point.x * next.z - next.x * point.z;
  }, 0) / 2;
  const trapezoidArea = (trapezoid.shortBase + trapezoid.longBase) * trapezoid.depth / 2;
  const oversizedSquare = clipCityPolygonToTrapezoid([
    { x: -30, z: -30 }, { x: 30, z: -30 }, { x: 30, z: 30 }, { x: -30, z: 30 },
  ]);
  assert.ok(Math.abs(Math.abs(signedArea(oversizedSquare)) - trapezoidArea) < 1e-8,
    "polygon clipping must return the real trapezoid, not merely a 48×48 bounding box");
  assert.equal(trapezoidArea, 1728);

  const edgeDistance = (point: { x: number; z: number }, edge: typeof trapezoid.corridorEdges[number]) =>
    (point.x - edge.from.x) * edge.inward.x + (point.z - edge.from.z) * edge.inward.z;
  const assertIsoscelesTrapezoid = (segments: typeof corridor.segments, name: string) => {
    const [bottom, right, top, left] = segments;
    const bottomVector = { x: bottom.to.x - bottom.from.x, z: bottom.to.z - bottom.from.z };
    const topVector = { x: top.to.x - top.from.x, z: top.to.z - top.from.z };
    const baseCross = bottomVector.x * topVector.z - bottomVector.z * topVector.x;
    const length = (segment: typeof bottom) => Math.hypot(segment.to.x - segment.from.x, segment.to.z - segment.from.z);
    assert.ok(Math.abs(baseCross) < 1e-6, `${name} parallel bases must remain parallel`);
    assert.ok(Math.abs(length(right) - length(left)) < 1e-6,
      `${name} slanted sides must be equal in length`);
  };
  for (const layout of corridor.floorLayouts) {
    assertIsoscelesTrapezoid(layout.corridorSegments, `${layout.floorNumber}F corridor`);
    assertIsoscelesTrapezoid(layout.gallerySegments, `${layout.floorNumber}F gallery`);
    assert.equal(layout.corridorSegments.length, 4,
      `${layout.floorNumber}F corridor must have all four trapezoid runs`);
    assert.equal(layout.corridorFootprints.length, 4,
      `${layout.floorNumber}F corridor must render four connected floor slabs`);
    assert.equal(layout.gallerySegments.length, 4,
      `${layout.floorNumber}F gallery ring must have all four trapezoid runs`);
    assert.equal(layout.galleryFootprints.length, 4,
      `${layout.floorNumber}F gallery deck must also follow all four sides`);
    assert.deepEqual(layout.corridorSegments.map(({ id }) => id), ["AB", "BC", "CD", "DA"]);
    assert.deepEqual(layout.gallerySegments.map(({ id }) => id), ["AB", "BC", "CD", "DA"]);
    const requiredClearance = layout.sideClearance;
    for (const [index, edge] of trapezoid.corridorEdges.entries()) {
      const wallFaceInset = edge.id === "CD" ? 0 : ROOM.wall;
      const outerEdge = layout.corridorOuterEdges[index];
      for (const point of [outerEdge.from, outerEdge.to]) {
        assert.ok(Math.abs(edgeDistance(point, edge) - wallFaceInset - requiredClearance) < 1e-6,
          `${layout.floorNumber}F ${edge.id} corridor edge must be exactly ${requiredClearance} m from the inner wall face`);
      }
    }

    for (const [index, footprint] of layout.corridorFootprints.entries()) {
      assert.equal(footprint.length, 4);
      assert.ok(footprint.every((point) => isCityPointInsidePolygon(point, trapezoidVertices)),
        `${layout.floorNumber}F ${layout.corridorSegments[index].id} corridor must stay inside ABCD`);
      assert.ok(footprint.every((point) => trapezoid.corridorEdges.every((edge, edgeIndex) =>
        edgeDistance(point, edge) >= layout.perimeterInsets[edgeIndex] - 1e-6)),
      `${layout.floorNumber}F corridor ring must clear each wall face by the configured amount`);
      const center = footprint.reduce((sum, point) => ({
        x: sum.x + point.x / footprint.length,
        z: sum.z + point.z / footprint.length,
      }), { x: 0, z: 0 });
      assert.ok(isCityPointInsidePolygon(center, footprint),
        `${layout.floorNumber}F ${layout.corridorSegments[index].id} slab must contain its centre`);
      assert.ok(isCityPointInsidePolygon({
        x: (layout.corridorSegments[index].from.x + layout.corridorSegments[index].to.x) / 2,
        z: (layout.corridorSegments[index].from.z + layout.corridorSegments[index].to.z) / 2,
      }, footprint), `${layout.floorNumber}F ${layout.corridorSegments[index].id} run must be walkable`);
      if (layout.level > 0) {
        assert.equal(groundHeightAt(center.x, center.z, layout.level), layout.level,
          `${layout.floorNumber}F corridor must be walkable on its own level`);
      }
      const shape = new THREE.Shape();
      shape.moveTo(footprint[0].x, -footprint[0].z);
      for (const point of footprint.slice(1)) shape.lineTo(point.x, -point.z);
      shape.closePath();
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false });
      geometry.rotateX(-Math.PI / 2);
      geometry.computeBoundingBox();
      assert.ok(geometry.attributes.position.count > 0 && geometry.boundingBox,
        `${layout.floorNumber}F ${layout.corridorSegments[index].id} must triangulate to slab geometry`);
      assert.ok(geometry.boundingBox!.min.x >= -ROOM.width / 2 - 1e-6 &&
        geometry.boundingBox!.max.x <= ROOM.width / 2 + 1e-6 &&
        geometry.boundingBox!.min.z >= -ROOM.depth / 2 - 1e-6 &&
        geometry.boundingBox!.max.z <= ROOM.depth / 2 + 1e-6,
      "each corridor slab must stay within the 48×48 m envelope");
      geometry.dispose();
    }

    for (const [index, footprint] of layout.galleryFootprints.entries()) {
      assert.equal(footprint.length, 4);
      assert.ok(footprint.every((point) => isCityPointInsidePolygon(point, trapezoidVertices)),
        `${layout.floorNumber}F ${layout.gallerySegments[index].id} gallery must stay inside ABCD`);
      assert.ok(footprint.every((point) => trapezoid.corridorEdges.every((edge, edgeIndex) =>
        edgeDistance(point, edge) >= layout.perimeterInsets[edgeIndex] - 1e-6)),
      `${layout.floorNumber}F gallery ring must maintain the same wall clearance`);
      const segment = layout.gallerySegments[index];
      const midpoint = { x: (segment.from.x + segment.to.x) / 2, z: (segment.from.z + segment.to.z) / 2 };
      assert.ok(isCityPointInsidePolygon(midpoint, footprint),
        `${layout.floorNumber}F ${segment.id} gallery run must be continuous`);
    }

    for (let index = 0; index < 4; index++) {
      const next = (index + 1) % 4;
      assert.deepEqual(layout.corridorFootprints[index][1], layout.corridorFootprints[next][0],
        `${layout.floorNumber}F corridor outer corners must join without gaps`);
      assert.deepEqual(layout.corridorFootprints[index][2], layout.corridorFootprints[next][3],
        `${layout.floorNumber}F corridor inner corners must join without gaps`);
      assert.deepEqual(layout.corridorSegments[index].to, layout.corridorSegments[next].from,
        `${layout.floorNumber}F corridor centerlines must close into a trapezoid`);
      assert.deepEqual(layout.galleryFootprints[index][1], layout.galleryFootprints[next][0],
        `${layout.floorNumber}F gallery outer corners must join without gaps`);
      assert.deepEqual(layout.galleryFootprints[index][2], layout.galleryFootprints[next][3],
        `${layout.floorNumber}F gallery inner corners must join without gaps`);
    }

    const ringArea = layout.galleryFootprints.reduce((sum, footprint) => sum + Math.abs(signedArea(footprint)), 0);
    assert.ok(ringArea > 0 && ringArea < trapezoidArea * 0.6,
      `${layout.floorNumber}F four-sided gallery ring must preserve the central atrium`);
    assert.ok(!layout.galleryFootprints.some((footprint) => isCityPointInsidePolygon({ x: 0, z: 0 }, footprint)),
      `${layout.floorNumber}F must leave the central atrium open`);
    if (layout.level > 0) {
      assert.equal(groundHeightAt(0, 0, layout.level), 0,
        `${layout.floorNumber}F central atrium must not create an invisible floor`);
      for (const segment of layout.gallerySegments) {
        const midpoint = { x: (segment.from.x + segment.to.x) / 2, z: (segment.from.z + segment.to.z) / 2 };
        assert.equal(groundHeightAt(midpoint.x, midpoint.z, layout.level), layout.level,
          `${layout.floorNumber}F ${segment.id} gallery surface must be walkable`);
      }
    }

    if (requiredClearance > 0) {
      for (const edge of trapezoid.corridorEdges) {
        const wallMidpoint = {
          x: (edge.from.x + edge.to.x) / 2,
          z: (edge.from.z + edge.to.z) / 2,
        };
        const wallFaceInset = edge.id === "CD" ? 0 : ROOM.wall;
        const wallGap = {
          x: wallMidpoint.x + edge.inward.x * (wallFaceInset + requiredClearance / 2),
          z: wallMidpoint.z + edge.inward.z * (wallFaceInset + requiredClearance / 2),
        };
        const justInside = {
          x: wallMidpoint.x + edge.inward.x * (wallFaceInset + requiredClearance + 0.01),
          z: wallMidpoint.z + edge.inward.z * (wallFaceInset + requiredClearance + 0.01),
        };
        assert.ok(![...layout.corridorFootprints, ...layout.galleryFootprints].some((footprint) =>
          isCityPointInsidePolygon(wallGap, footprint)),
        `${layout.floorNumber}F ${edge.id} must keep a 2 m open gap before the corridor ring`);
        assert.notEqual(groundHeightAt(wallGap.x, wallGap.z, layout.level), layout.level,
          `${layout.floorNumber}F ${edge.id} wall gap must not be walkable`);
        assert.ok(isCityPointInsidePolygon(justInside, layout.corridorFootprints.find((_, index) =>
          layout.corridorSegments[index].id === edge.id)!),
        `${layout.floorNumber}F ${edge.id} corridor must begin after its full clearance`);
      }
    }
  }

  assert.deepEqual(Object.keys(NESTED_CITY).sort(), ["corridor", "floorHeight", "gallery", "levels", "stairs", "trapezoid"]);
  assert.deepEqual(Object.keys(NESTED_CITY.corridor).sort(), ["floorLayouts", "floors", "perimeterEdges", "segments", "width"]);
  assert.deepEqual(Object.keys(NESTED_CITY.gallery).sort(), ["floorLayouts", "floors", "width"]);
  assert.deepEqual(Object.keys(NESTED_CITY.stairs).sort(), ["flights", "landings", "riserCount", "width"]);

  assert.equal(NESTED_CITY.stairs.riserCount, 24);
  assert.equal(NESTED_CITY.stairs.flights.length, 12,
    "each of the four corridor sides needs a walkable flight between every pair of floors");
  assert.equal(NESTED_CITY.stairs.landings.length, 24,
    "each stair flight needs a lower and upper platform connected to its floor ring");
  for (const edge of ["AB", "BC", "CD", "DA"] as const) {
    assert.equal(NESTED_CITY.stairs.flights.filter((flight) => flight.edge === edge).length, 3,
      `${edge} needs stair flights for 1F→2F, 2F→3F, and 3F→4F`);
  }
  for (const flight of NESTED_CITY.stairs.flights) {
    assert.equal(flight.treads.length, NESTED_CITY.stairs.riserCount);
    assert.equal(flight.upperLevel - flight.lowerLevel, NESTED_CITY.floorHeight);
    assert.ok(flight.treadDepth >= 0.22 && flight.treadDepth <= 0.34,
      `${flight.id} must have usable tread depth`);
    let climbedHeight = flight.lowerLevel;
    for (const tread of flight.treads) {
      assert.ok(Math.abs(tread.topHeight - (
        flight.lowerLevel + flight.riserHeight * (tread.index + 1)
      )) < 1e-9, `${flight.id} risers must rise evenly`);
      assert.ok(tread.footprint.every((point) =>
        isCityPointInsidePolygon(point, trapezoid.walkableFootprint)),
      `${flight.id} stair treads must remain inside the walkable building footprint`);
      const nextHeight = groundHeightAt(tread.center.x, tread.center.z, climbedHeight);
      assert.equal(nextHeight, tread.topHeight,
        `${flight.id} tread ${tread.index + 1} must be reachable from the previous tread`);
      assert.ok(nextHeight - climbedHeight <= 0.62,
        `${flight.id} must never exceed the controller's walkable step height`);
      climbedHeight = nextHeight;
    }
    assert.equal(climbedHeight, flight.upperLevel, `${flight.id} must reach its upper corridor level`);

    let descendedHeight = flight.upperLevel;
    for (const tread of [...flight.treads].reverse()) {
      const nextHeight = groundHeightAt(tread.center.x, tread.center.z, descendedHeight);
      assert.equal(nextHeight, tread.topHeight,
        `${flight.id} tread ${tread.index + 1} must also be reachable when descending`);
      assert.ok(descendedHeight - nextHeight <= 0.62,
        `${flight.id} must never exceed the controller's walkable drop height`);
      descendedHeight = nextHeight;
    }
    const lowerConnection = NESTED_CITY.stairs.landings.find((landing) =>
      landing.id === `${flight.id}:lower-landing`)!.connectionPoint;
    assert.equal(groundHeightAt(lowerConnection.x, lowerConnection.z, flight.lowerLevel), flight.lowerLevel,
      `${flight.id} must exit onto its lower gallery or ground floor`);
  }
  for (const landing of NESTED_CITY.stairs.landings) {
    assert.ok(landing.footprint.length === 4);
    assert.ok(landing.footprint.every((point) => isCityPointInsidePolygon(point, trapezoid.walkableFootprint)),
      `${landing.id} must stay within the playable envelope`);
    assert.ok(Math.abs(groundHeightAt(landing.center.x, landing.center.z, landing.level) - landing.level) <= 0.62,
      `${landing.id} must connect to its stair without an unwalkable gap`);
    assert.equal(groundHeightAt(landing.connectionPoint.x, landing.connectionPoint.z, landing.level), landing.level,
      `${landing.id} must start directly on the gallery ring`);
    for (const t of [0.25, 0.5, 0.75]) {
      const point = {
        x: landing.connectionPoint.x + (landing.center.x - landing.connectionPoint.x) * t,
        z: landing.connectionPoint.z + (landing.center.z - landing.connectionPoint.z) * t,
      };
      assert.ok(Math.abs(groundHeightAt(point.x, point.z, landing.level) - landing.level) <= 0.62,
        `${landing.id} bridge must remain walkable from the ring to the stairs`);
    }
  }
  const guardrailSegments = nestedCityGuardrailSegments();
  assert.ok(guardrailSegments.length > 0, "gallery edges must generate physical guardrail runs");
  for (const landing of NESTED_CITY.stairs.landings) {
    if (landing.level === 0) continue;
    const layout = NESTED_CITY.gallery.floorLayouts.find(({ level }) => level === landing.level)!;
    const edge = layout.galleryInnerEdges.find(({ id }) => id === landing.edge)!;
    const edgeLength = Math.hypot(edge.to.x - edge.from.x, edge.to.z - edge.from.z);
    const openingStart = Math.max(0, landing.connectionT - (landing.width / 2 + 0.28) / edgeLength);
    const openingEnd = Math.min(1, landing.connectionT + (landing.width / 2 + 0.28) / edgeLength);
    assert.ok(guardrailSegments
      .filter((segment) => segment.kind === "atrium" && segment.level === landing.level && segment.id === landing.edge)
      .every((segment) => segment.endT <= openingStart + 1e-6 || segment.startT >= openingEnd - 1e-6),
    `${landing.id} must leave a collider-free railing opening for the stair/drop route`);
  }
}
console.log("  ✓ 每層四邊閉合等腰梯形走廊、偶數層四邊 2 m 淨距、挑空中庭留白");
console.log("  ✓ 四邊各三段可上下行走的樓梯、24 階踏面、平台與無欄杆落差通道");

// 中式庭園只佔中央 1F 挑空底面；所有景觀、通路與簷頂均避開高樓梯／平台及側牆書架。
{
  const garden = NESTED_CITY_GARDEN;
  const rect = (center: { x: number; z: number }, width: number, depth: number) => [
    { x: center.x - width / 2, z: center.z - depth / 2 },
    { x: center.x + width / 2, z: center.z - depth / 2 },
    { x: center.x + width / 2, z: center.z + depth / 2 },
    { x: center.x - width / 2, z: center.z + depth / 2 },
  ];
  const volumes = [
    {
      id: "pond and stone coping",
      footprint: rect(garden.pond.center, garden.pond.outerRadiusX * 2, garden.pond.outerRadiusZ * 2),
      minY: 0,
      maxY: garden.pond.rimHeight,
    },
    {
      id: "arched bridge and handrails",
      footprint: rect(
        garden.bridge.center,
        Math.max(garden.bridge.width, garden.bridge.railOffset * 2 + 0.1),
        garden.bridge.length,
      ),
      minY: 0,
      maxY: garden.bridge.endHeight + garden.bridge.crownRise + garden.bridge.railHeight + 0.1,
    },
    {
      id: "pavilion and upturned roof",
      footprint: rect(garden.pavilion.center, garden.pavilion.roofWidth, garden.pavilion.roofDepth),
      minY: 0,
      maxY: garden.pavilion.ridgeY + garden.pavilion.roofCornerLift + 0.1,
    },
    ...garden.paths.map((path) => ({
      id: path.id,
      footprint: rect(path.center, path.width, path.length),
      minY: 0,
      maxY: 0.12,
    })),
    ...garden.lanterns.map((lantern, index) => ({
      id: `stone lantern ${index + 1}`,
      footprint: rect(lantern.center, 0.62, 0.62),
      minY: 0,
      maxY: lantern.height,
    })),
    ...garden.pines.map((pine, index) => ({
      id: `ornamental pine ${index + 1}`,
      footprint: rect(pine.center, 1.5, 1.5),
      minY: 0,
      maxY: pine.height,
    })),
  ];
  const segmentDistance = (point: { x: number; z: number }, from: { x: number; z: number }, to: { x: number; z: number }) => {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 0
      ? Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.z - from.z) * dz) / lengthSq))
      : 0;
    return Math.hypot(point.x - from.x - dx * t, point.z - from.z - dz * t);
  };
  const polygonsIntersectOrTouch = (first: typeof volumes[number]["footprint"], second: readonly { x: number; z: number }[]) => {
    const orientation = (a: { x: number; z: number }, b: { x: number; z: number }, c: { x: number; z: number }) =>
      (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    const segmentsIntersect = (
      a: { x: number; z: number }, b: { x: number; z: number },
      c: { x: number; z: number }, d: { x: number; z: number },
    ) => {
      const epsilon = 1e-9;
      const onSegment = (from: { x: number; z: number }, to: { x: number; z: number }, point: { x: number; z: number }) =>
        point.x >= Math.min(from.x, to.x) - epsilon && point.x <= Math.max(from.x, to.x) + epsilon &&
        point.z >= Math.min(from.z, to.z) - epsilon && point.z <= Math.max(from.z, to.z) + epsilon;
      const o1 = orientation(a, b, c);
      const o2 = orientation(a, b, d);
      const o3 = orientation(c, d, a);
      const o4 = orientation(c, d, b);
      const crosses = (first: number, second: number) =>
        (first > epsilon && second < -epsilon) || (first < -epsilon && second > epsilon);
      return (crosses(o1, o2) && crosses(o3, o4)) ||
        (Math.abs(o1) <= epsilon && onSegment(a, b, c)) ||
        (Math.abs(o2) <= epsilon && onSegment(a, b, d)) ||
        (Math.abs(o3) <= epsilon && onSegment(c, d, a)) ||
        (Math.abs(o4) <= epsilon && onSegment(c, d, b));
    };
    if (first.some((point) => isCityPointInsidePolygon(point, second)) ||
      second.some((point) => isCityPointInsidePolygon(point, first))) return true;
    return first.some((point, index) => second.some((next, nextIndex) =>
      segmentsIntersect(point, first[(index + 1) % first.length], next, second[(nextIndex + 1) % second.length])));
  };
  const polygonDistance = (first: typeof volumes[number]["footprint"], second: readonly { x: number; z: number }[]) => {
    if (polygonsIntersectOrTouch(first, second)) return 0;
    let distance = Infinity;
    for (const point of first) {
      for (let index = 0; index < second.length; index++) {
        distance = Math.min(distance, segmentDistance(point, second[index], second[(index + 1) % second.length]));
      }
    }
    for (const point of second) {
      for (let index = 0; index < first.length; index++) {
        distance = Math.min(distance, segmentDistance(point, first[index], first[(index + 1) % first.length]));
      }
    }
    return distance;
  };
  const stairVolumes = NESTED_CITY.stairs.flights.flatMap((flight) => flight.treads.map((tread) => ({
    id: `${flight.id} tread ${tread.index + 1}`,
    footprint: tread.footprint,
    minY: tread.topHeight - flight.riserHeight,
    maxY: tread.topHeight + 0.95,
  }))).concat(NESTED_CITY.stairs.landings.map((landing) => ({
    id: landing.id,
    footprint: landing.footprint,
    minY: landing.level - 0.12,
    maxY: landing.level + 0.95,
  })));
  const levelTwoAtrium = NESTED_CITY.gallery.floorLayouts.find(({ level }) => level === 4)!;
  const atriumPolygon = levelTwoAtrium.galleryInnerEdges.map(({ from }) => from);

  for (const volume of volumes) {
    assert.ok(volume.footprint.every((point) => isCityPointInsidePolygon(point, atriumPolygon)),
      `${volume.id} must stay inside the central atrium footprint`);
    for (const wall of NESTED_CITY.trapezoid.wallEdges.filter(({ id }) => id === "BC" || id === "AD")) {
      const minimumWallGap = Math.min(...volume.footprint.map((point) =>
        (point.x - wall.from.x) * wall.inward.x + (point.z - wall.from.z) * wall.inward.z));
      assert.ok(minimumWallGap > ROOM.wall + 2,
        `${volume.id} must remain well clear of the ${wall.id} side-wall bookshelves`);
    }
    for (const stair of stairVolumes) {
      if (volume.maxY < stair.minY || stair.maxY < volume.minY) continue;
      assert.ok(polygonDistance(volume.footprint, stair.footprint) >= 0.65,
        `${volume.id} must keep a 0.65 m plan clearance from ${stair.id} wherever their heights overlap`);
    }
  }

  assert.equal(garden.pond.center.x, 0);
  assert.equal(garden.pond.center.z, 0);
  assert.equal(garden.pavilion.center.x, 0);
  const pavilion = garden.pavilion;
  const seating = pavilion.seating;
  const table = pavilion.table;
  assert.ok(seating.height >= 0.38 && seating.height <= 0.5, "pavilion benches should be at a comfortable seat height");
  assert.ok(seating.sideInsetX + seating.depth / 2 < pavilion.platformWidth / 2,
    "side benches must fit within the pavilion deck");
  assert.ok(seating.endInsetZ + seating.depth / 2 < pavilion.platformDepth / 2,
    "end benches must fit within the pavilion deck");
  assert.ok(2 * seating.entrySegmentOffsetX - seating.entrySegmentLength > 1,
    "the front bench ring must preserve a clear entrance path");
  assert.ok(table.height > seating.height + 0.2, "the centered stone table must rise above the surrounding benches");
  assert.ok(table.topRadius < seating.sideInsetX - seating.depth / 2,
    "the stone table must remain clear of side seating");
  assert.equal(garden.bridge.length > garden.pond.outerRadiusZ * 2, true,
    "the arched bridge must land on both stone pond banks");
  const bridgeStart = nestedCityGardenSurfaceAt(
    garden.bridge.center.x,
    garden.bridge.center.z - garden.bridge.length / 2,
  );
  const bridgeCrown = nestedCityGardenSurfaceAt(garden.bridge.center.x, garden.bridge.center.z);
  const bridgeEnd = nestedCityGardenSurfaceAt(
    garden.bridge.center.x,
    garden.bridge.center.z + garden.bridge.length / 2,
  );
  assert.equal(bridgeStart, garden.bridge.endHeight);
  assert.equal(bridgeCrown, garden.bridge.endHeight + garden.bridge.crownRise);
  assert.equal(bridgeEnd, garden.bridge.endHeight);
  let previousBridgeHeight: number = bridgeStart!;
  for (let index = 1; index <= 24; index++) {
    const z = garden.bridge.center.z - garden.bridge.length / 2 + (index / 24) * garden.bridge.length;
    const nextHeight = groundHeightAt(garden.bridge.center.x, z, previousBridgeHeight);
    assert.ok(Math.abs(nextHeight - previousBridgeHeight) <= 0.62,
      "the arched bridge must remain within the normal walkable step height");
    previousBridgeHeight = nextHeight;
  }
  assert.equal(groundHeightAt(garden.pavilion.center.x, garden.pavilion.center.z), garden.pavilion.platformHeight,
    "the pavilion deck is a supported low step above the 1F floor");
  for (const step of garden.pavilion.steps) {
    assert.equal(groundHeightAt(step.center.x, step.center.z), step.topY,
      "the pavilion entry steps must connect the central path to the raised deck");
  }
  assert.equal(nestedCityGardenSurfaceAt(0, 8), null,
    "the garden path must not create a false elevated floor outside the bridge and pavilion");
}
console.log("  ✓ 中央中式庭園：池塘、拱橋、木亭環形座椅與石桌避開樓梯／平台／側牆書架");

assert.equal(DESK.width, 5.79, "room-area growth must not scale the existing desk");
assert.equal(DESK_FOOTPRINT[0].maxX - DESK_FOOTPRINT[0].minX, DESK.width);

// 書房 v8.7 B：canvas 與實際平面同 aspect；直排中文至多六字，超長尾字改省略號。
const spineLayout = spineLabelLayout({ title: "書房書脊排版測試標題", thickness: 0.03, height: 0.22 });
assert.equal(spineLayout.canvasH, 512);
assert.equal(spineLayout.canvasW, Math.round(spineLayout.canvasH * spineLayout.planeW / spineLayout.planeH));
assert.ok(spineLayout.canvasW >= 96);
assert.equal(spineLayout.fontSize, Math.round(spineLayout.canvasW * 0.62));
assert.ok(spineLayout.fontSize >= 40);
assert.equal(spineLayout.lineGap, spineLayout.fontSize * 1.25);
assert.ok(Math.abs(spineLayout.canvasW / spineLayout.canvasH - spineLayout.planeW / spineLayout.planeH) < 0.002);
assert.deepEqual(spineTitleGlyphs("特別長的書房測試標題"), ["特", "別", "長", "的", "書", "…"]);
assert.deepEqual(spineTitleGlyphs("正好六個字嗎"), ["正", "好", "六", "個", "字", "嗎"]);
assert.deepEqual(spineTitleGlyphs("書名"), ["書", "名"]);
const cjkFont = canvasCJKFont();
assert.ok(cjkFont.includes('"SciNotes Noto Sans TC"'));
assert.ok(cjkFont.includes('"Microsoft JhengHei"') && cjkFont.endsWith("sans-serif"));
const spineBounds = spineLabelTextBounds({ ...spineLayout, charCount: 6 });
assert.ok(spineBounds.left >= 0 && spineBounds.right <= spineLayout.canvasW);
assert.ok(spineBounds.top >= 0 && spineBounds.bottom <= spineLayout.canvasH, "六字脊標題需在 canvas 高度內排完");
assert.deepEqual(CATEGORY_LABEL_PLANE, { width: 0.18, height: 0.05 });
assert.deepEqual(DESK_PREVIEW_PLANE, { width: 1.7, height: 0.42 });
const heldCoverPlane = heldCoverPlaneSize(0.18, 0.22);
const heldCoverSize = canvasSizeForPlane(heldCoverPlane.width, heldCoverPlane.height, 512);
assert.ok(Math.abs(heldCoverSize.aspect - heldCoverPlane.width / heldCoverPlane.height) < 1 / heldCoverSize.height);
const categoryLabelSize = canvasSizeForPlane(CATEGORY_LABEL_PLANE.width, CATEGORY_LABEL_PLANE.height, 160);
assert.ok(Math.abs(categoryLabelSize.aspect - CATEGORY_LABEL_PLANE.width / CATEGORY_LABEL_PLANE.height) < 1 / categoryLabelSize.height);
const deskPreviewSize = canvasSizeForPlane(DESK_PREVIEW_PLANE.width, DESK_PREVIEW_PLANE.height, 512);
assert.ok(Math.abs(deskPreviewSize.aspect - DESK_PREVIEW_PLANE.width / DESK_PREVIEW_PLANE.height) < 1 / deskPreviewSize.height);
console.log("  ✓ 48 × 48 × 16 m 梯形建築與既有書本／畫布標籤比例");

// v8.4 家具 AABB：櫃體碰撞沿用 RoomGeometry 的同一 footprint，桌緣採玩家半徑擴張。
assert.deepEqual(
  COLLIDERS.filter((collider) => collider.kind === "cabinet").map(({ minX, maxX, minZ, maxZ }) => ({ minX, maxX, minZ, maxZ })),
  CABINET_FOOTPRINT
);
assert.ok(COLLIDERS.some((collider) => collider.kind === "desk" && collider.standable === false));
assert.ok(!COLLIDERS.some((collider) => collider.kind === "shelf"),
  "the removed central bookshelf must no longer block movement");
const chairCollider = COLLIDERS.find((collider) => collider.kind === "chair")!;
assert.ok(CHAIR.x > chairCollider.minX && CHAIR.x < chairCollider.maxX && CHAIR.z > chairCollider.minZ && CHAIR.z < chairCollider.maxZ);
const deskEdge = resolveCollision(0, DESK_FOOTPRINT[0].maxZ + 0.1);
assert.equal(deskEdge.x, 0);
assert.ok(Math.abs(deskEdge.z - (DESK_FOOTPRINT[0].maxZ + PLAYER_RADIUS)) < 1e-9, "玩家需停在桌板南緣外側");
let diagonal = { x: 2.4, z: -1.3 };
for (let i = 0; i < 50; i++) {
  const separated = resolveCollision(diagonal.x - 0.02, diagonal.z - 0.02);
  diagonal = clampRoomPosition(separated.x, separated.z);
}
assert.ok(Number.isFinite(diagonal.x) && Number.isFinite(diagonal.z));
assert.ok(diagonal.x < 2.4 && diagonal.z < -1.3, "斜向撞桌角仍須沿障礙滑動，不能卡死");
assert.ok(!COLLIDERS.some((collider) =>
  collider.top > 0.05 && (collider.bottom ?? 0) < 1.75 &&
  diagonal.x > collider.minX - PLAYER_RADIUS && diagonal.x < collider.maxX + PLAYER_RADIUS &&
  diagonal.z > collider.minZ - PLAYER_RADIUS && diagonal.z < collider.maxZ + PLAYER_RADIUS
), "地面層斜向分離後不可仍與角色高度相交的 AABB 重疊");
const otherPlayer = { x: 0, z: 0 };
const playerSeparation = resolveCollision(0.32, 0, PLAYER_RADIUS, false, false, undefined, otherPlayer);
assert.ok(Math.hypot(playerSeparation.x - otherPlayer.x, playerSeparation.z - otherPlayer.z) >= PLAYER_RADIUS * 2 - 1e-9,
  "雙人共享時不可穿過遠端玩家的水平碰撞範圍");
assert.deepEqual(resolveCollision(1, 0, PLAYER_RADIUS, false, false, undefined, otherPlayer), { x: 1, z: 0 },
  "遠離遠端玩家時不應被動態玩家碰撞體推動");
const railingCollider = makeColliderBox({ x: 0, z: 0 }, 0.12, 2.6, 4, 5.04, "model", Math.PI / 4);
const colliderScene = new THREE.Group();
const railingModel = new THREE.Group();
railingModel.userData.collisionBoxes = [railingCollider];
colliderScene.add(railingModel);
assert.deepEqual(collectSceneColliders(colliderScene), [railingCollider],
  "procedural models must expose their registered collision boxes to the player controller");
const stoppedAtRail = resolveCollision(0, 0, PLAYER_RADIUS, false, false, undefined, undefined, 4, [railingCollider]);
assert.ok(!colliderOverlapsCircle(railingCollider, stoppedAtRail.x, stoppedAtRail.z, PLAYER_RADIUS - 1e-5),
  "an existing rotated railing collider must stop the player at its edge");
assert.deepEqual(resolveCollision(0, 0, PLAYER_RADIUS, false, false, undefined, undefined, 4), { x: 0, z: 0 },
  "a gap with no railing collider must remain traversable");
assert.deepEqual(resolveCollision(0, 0, PLAYER_RADIUS, false, false, undefined, undefined, 2, [railingCollider]), { x: 0, z: 0 },
  "a railing collider above the player's head must not block a lower fall");
const openAtriumPoint = { x: 0, z: 8 };
assert.equal(groundHeightAt(0, 0), NESTED_CITY_GARDEN.bridge.endHeight + NESTED_CITY_GARDEN.bridge.crownRise,
  "the garden bridge crown must be treated as a supported 1F surface");
assert.equal(floorHeightBelow(0, 0, 8), NESTED_CITY_GARDEN.bridge.endHeight + NESTED_CITY_GARDEN.bridge.crownRise,
  "a fall above the pond crossing must land on the arched bridge");
assert.equal(floorHeightBelow(openAtriumPoint.x, openAtriumPoint.z, 8), 0,
  "the open atrium beside the garden must still expose the ground floor");
assert.equal(hasWalkableSupport(openAtriumPoint.x, openAtriumPoint.z, 0), true,
  "the ground floor beside the garden must support the player");
assert.equal(hasWalkableSupport(openAtriumPoint.x, openAtriumPoint.z, 8), false,
  "an unsupported position above the atrium must trigger a fall even when movement is idle");
const catchableTread = NESTED_CITY.stairs.flights[0].treads[10];
assert.equal(
  floorHeightBelow(catchableTread.center.x, catchableTread.center.z, catchableTread.topHeight + 1e-6),
  catchableTread.topHeight,
  "fall landing queries must also include intermediate stair treads",
);
assert.equal(hasWalkableSupport(catchableTread.center.x, catchableTread.center.z, catchableTread.topHeight), true,
  "stair tread surfaces must continue supporting normal walking");
const blockedJumpStep = resolveAirborneSurfaceMove(
  { x: 0, z: 0, floorY: 0.167, jumpOffset: 0.05, falling: false },
  { x: 0.1, z: 0 },
  0.333,
);
assert.equal(blockedJumpStep.moved, false,
  "a jump must not move the player through an uphill tread while their feet are below it");
const clearedJumpStep = resolveAirborneSurfaceMove(
  { x: 0, z: 0, floorY: 0.167, jumpOffset: 0.3, falling: false },
  { x: 0.1, z: 0 },
  0.333,
);
assert.equal(clearedJumpStep.moved, true);
assert.ok(Math.abs(clearedJumpStep.floorY + clearedJumpStep.jumpOffset - 0.467) < 1e-9,
  "moving onto a higher tread must preserve the absolute jump height while rebasing its support");
const descendingJumpStep = resolveAirborneSurfaceMove(
  { x: 0, z: 0, floorY: 0.667, jumpOffset: 0.5, falling: false },
  { x: 0.1, z: 0 },
  0,
  0.5,
);
assert.equal(descendingJumpStep.floorY, 0.5,
  "a lower stair support below the airborne feet must be used even when nearest-height lookup misses it");
assert.ok(Math.abs(descendingJumpStep.floorY + descendingJumpStep.jumpOffset - 1.167) < 1e-9,
  "moving down across treads must preserve the absolute jump height");
const trueFallMove = resolveAirborneSurfaceMove(
  { x: 0, z: 0, floorY: 4, jumpOffset: 0, falling: true },
  { x: 0.1, z: 0 },
  0,
);
assert.equal(trueFallMove.moved, true);
assert.equal(trueFallMove.floorY, 4,
  "a genuine fall must retain its existing free-flight behavior instead of snapping to a distant floor");

// Regression: jump while walking up/down every stair flight; never pass through the treads.
for (const flight of NESTED_CITY.stairs.flights) {
  const length = Math.hypot(flight.end.x - flight.start.x, flight.end.z - flight.start.z);
  const directions = [
    { label: "上樓", sign: 1, startIndices: [0, 4, 8, 12, 16, 20], speedMultipliers: [1, CAMERA.sprintMultiplier] },
    { label: "下樓", sign: -1, startIndices: [4, 8, 12, 16, 20], speedMultipliers: [1] },
  ] as const;
  for (const { label, sign, startIndices, speedMultipliers } of directions) {
    const direction = {
      x: (flight.end.x - flight.start.x) / length * sign,
      z: (flight.end.z - flight.start.z) / length * sign,
    };
    for (const speedMultiplier of speedMultipliers) {
      const dt = speedMultiplier === 1 ? 1 / 60 : 0.05;
      for (const startIndex of startIndices) {
        const takeoff = flight.treads[startIndex];
        let state = {
          x: takeoff.center.x,
          z: takeoff.center.z,
          floorY: takeoff.topHeight,
          jumpOffset: 0,
          velocity: JUMP.velocity,
          onGround: false,
          falling: false,
        };
        const start = { x: state.x, z: state.z };
        for (let frame = 0; frame < 90 && !state.onGround && !state.falling; frame++) {
          const feetY = state.floorY + state.jumpOffset;
          const target = {
            x: state.x + direction.x * CAMERA.walkSpeed * speedMultiplier * dt,
            z: state.z + direction.z * CAMERA.walkSpeed * speedMultiplier * dt,
          };
          const nextFloorY = groundHeightAt(target.x, target.z, feetY);
          const supportFloorY = floorHeightBelow(target.x, target.z, feetY);
          const moved = resolveAirborneSurfaceMove(state, target, nextFloorY, supportFloorY);
          state.x = moved.x;
          state.z = moved.z;
          state.floorY = moved.floorY;
          state.jumpOffset = moved.jumpOffset;
          const landing = floorHeightBelow(state.x, state.z, state.floorY + state.jumpOffset);
          state = { ...state, ...stepVerticalMotion(state, Math.min(dt, 0.05), landing) };
        }
        assert.equal(state.falling, false,
          `${flight.id} ${label} jump from tread ${startIndex + 1} must not become a fall`);
        assert.equal(state.onGround, true,
          `${flight.id} ${label} jump from tread ${startIndex + 1} must settle on a walkable surface`);
        assert.ok(Math.hypot(state.x - start.x, state.z - start.z) > 0.2,
          `${flight.id} ${label} jump should still allow stair movement`);
      }
    }
  }
}
const solidLandingBox = makeColliderBox({ x: 0, z: 0 }, 0.8, 0.8, 2, 2.5);
assert.equal(floorHeightBelow(0, 0, 8, [solidLandingBox]), 2.5,
  "falling must stop on a solid model collider instead of passing through it");
console.log("  ✓ 家具／模型／遠端玩家碰撞箱、開放欄杆缺口、樓梯與模型落地");

// 所有互動射線最遠 4 m；距離按命中表面測量，4 m 邊界包含在內。
assert.equal(ROOM_INTERACTION_RANGE, 4);
assert.equal(isWithinRoomInteractionRange(0), true);
assert.equal(isWithinRoomInteractionRange(4), true);
assert.equal(isWithinRoomInteractionRange(4 + 1e-6), false);
assert.equal(isWithinRoomInteractionRange(-1), false);
assert.equal(isWithinRoomInteractionRange(Number.NaN), false);

// 坐下觸發與「坐著滑進桌下 → F 安全起立」防死鎖。
assert.deepEqual(SIT, { triggerRadius: 0.34, seatY: 0.42, eyeY: 1.18, walkSpeed: 1.15, fov: 58, fadeOpacity: 0.25 });
assert.ok(isWithinSitTrigger(CHAIR.x + SIT.triggerRadius - 1e-6, CHAIR.z));
assert.equal(isWithinSitTrigger(CHAIR.x + SIT.triggerRadius + 1e-6, CHAIR.z), false, "trigger 半徑使用嚴格小於 0.34 m");
const seatedUnderDesk = resolveCollision(0, -1.9, PLAYER_RADIUS, true, true);
assert.deepEqual(seatedUnderDesk, { x: 0, z: -1.9 }, "坐姿可滑入桌下，桌／櫃碰撞暫時不阻擋");
const safeStand = resolveCollision(seatedUnderDesk.x, seatedUnderDesk.z, 0.30, true);
assert.ok(!COLLIDERS.some((collider) =>
  (collider.kind === "desk" || collider.kind === "cabinet") &&
  safeStand.x > collider.minX - 0.30 && safeStand.x < collider.maxX + 0.30 &&
  safeStand.z > collider.minZ - 0.30 && safeStand.z < collider.maxZ + 0.30
), "桌下按 F 起立前必須推到不與桌櫃重疊的安全位置");
const movedChair = { x: CHAIR.x + 1.5, z: CHAIR.z };
assert.deepEqual(resolveCollision(CHAIR.x, CHAIR.z, PLAYER_RADIUS, false, false, movedChair), { x: CHAIR.x, z: CHAIR.z },
  "椅子跟隨玩家後，碰撞箱也要移動，原位置不可殘留幽靈碰撞");
const gallerySeat = makeColliderBox({ x: 5, z: 5 }, 0.56, 0.32, 4.42, 4.5, "chair");
assert.notDeepEqual(
  resolveCollision(5, 5, PLAYER_RADIUS, false, false, movedChair, undefined, 4, [gallerySeat]),
  { x: 5, z: 5 },
  "primary chair movement must not shift a fixed gallery chair collider",
);
console.log("  ✓ SIT trigger 半徑、所有樓層椅子碰撞與安全起立");

// 跳躍高度是瞬態 offset；0.5 秒後 base height（持久化視高）仍與起跳前完全相同。
{
  const baseHeight = clampHeight(1.52);
  const heightBeforeJump = baseHeight;
  let jump = { offset: 0, velocity: JUMP.velocity, onGround: false };
  for (let i = 0; i < 50; i++) jump = stepJump(jump, 0.01);
  const cameraHeight = groundHeightAt(openAtriumPoint.x, openAtriumPoint.z) + baseHeight + jump.offset;
  assert.ok(Math.abs(baseHeight - heightBeforeJump) < 1e-6);
  assert.ok(Math.abs(cameraHeight - (baseHeight + jump.offset)) < 1e-9);
  assert.ok(jump.offset > 0);
  assert.ok(Math.abs(JUMP.velocity ** 2 / (2 * JUMP.gravity) - 0.56) < 0.01, "跳躍頂高應約 0.56 m");
  for (let i = 0; i < 25; i++) jump = stepJump(jump, 0.01);
  assert.deepEqual(jump, { offset: 0, velocity: 0, onGround: true });
}
console.log("  ✓ 跳躍頂高約 0.56 m、0.5 秒不污染 base height、最終落地");
{
  let verticalJump = { floorY: 0, jumpOffset: 0, velocity: JUMP.velocity, onGround: false, falling: false };
  let apex = 0;
  for (let i = 0; i < 120 && !verticalJump.onGround; i++) {
    const feetY = verticalJump.floorY + verticalJump.jumpOffset;
    verticalJump = stepVerticalMotion(verticalJump, 1 / 60,
      floorHeightBelow(openAtriumPoint.x, openAtriumPoint.z, feetY));
    apex = Math.max(apex, verticalJump.jumpOffset);
  }
  assert.ok(Math.abs(apex - 0.56) < 0.02, "new vertical controller preserves the normal jump arc");
  assert.equal(verticalJump.floorY, 0);
  assert.equal(verticalJump.onGround, true);

  let fall = { floorY: 8, jumpOffset: 0, velocity: 0, onGround: false, falling: true };
  let fallFrames = 0;
  while (!fall.onGround && fallFrames < 180) {
    const feetY = fall.floorY + fall.jumpOffset;
    fall = stepVerticalMotion(fall, 1 / 60,
      floorHeightBelow(openAtriumPoint.x, openAtriumPoint.z, feetY));
    fallFrames++;
  }
  assert.ok(fallFrames > 1, "an unrailed edge must cause a gravity-driven fall, not a teleport");
  assert.equal(fall.floorY, 0, "a falling player must land on the ground floor below the open atrium");
  assert.equal(fall.onGround, true);

  let modelFall = { floorY: 8, jumpOffset: 0, velocity: 0, onGround: false, falling: true };
  let modelFallFrames = 0;
  while (!modelFall.onGround && modelFallFrames < 180) {
    const feetY = modelFall.floorY + modelFall.jumpOffset;
    modelFall = stepVerticalMotion(
      modelFall,
      1 / 60,
      floorHeightBelow(0, 0, feetY, [solidLandingBox]),
    );
    modelFallFrames++;
  }
  assert.equal(modelFall.floorY, 2.5, "solid model collision boxes must stop a fall at their top surface");
  assert.equal(modelFall.onGround, true);
}
console.log("  ✓ 無欄杆空間自然墜落至地面，遇到實體模型則停在碰撞面");
assert.equal(clampPitchRad(-100), CAMERA.pitchMin);
assert.equal(clampPitchRad(-100, true), THREE.MathUtils.degToRad(-80), "seated pitch minimum relaxes to −80°");
assert.equal(clampPitchRad(100), CAMERA.pitchMax);
assert.equal(clampHeight(-1), CAMERA.heightMin);
assert.equal(clampHeight(100), CAMERA.heightMax);
assert.equal(CAMERA.lookSensitivity, 0.0042, "drag sensitivity remains unchanged");
assert.equal(CAMERA.lockSensitivity, 0.0022, "pointer-lock sensitivity is independently tuned");
assert.ok(forwardFromYawPitch(0, 0).distanceTo(forwardFromYawPitch(Math.PI * 8, 0)) < 1e-10);
assert.equal(easeInOutCubic(0), 0);
assert.equal(easeInOutCubic(0.5), 0.5);
assert.equal(easeInOutCubic(1), 1);
assert.ok(SUN.position.z < -ROOM.depth / 2);
assert.ok(SUN.target.z > -ROOM.depth / 2);

const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 80);
camera.updateMatrixWorld();
const viewport = { clientWidth: 375, clientHeight: 375 } as HTMLElement;
const center = projectToScreen(new THREE.Vector3(0, 0, -2), camera, viewport);
assert.deepEqual(center, { x: 187.5, y: 187.5, visible: true });
assert.equal(projectToScreen(new THREE.Vector3(0, 0, 2), camera, viewport).visible, false);
assert.ok(detectQuality().pixelRatio <= RENDER_QUALITY.desktopPixelRatio); // SSR-safe, no browser globals required.
const desktopQuality = resolveSceneQuality({
  mobile: false, devicePixelRatio: 3, width: 2560, height: 1440, deviceMemory: 16, hardwareConcurrency: 12,
});
assert.equal(desktopQuality.constrained, false);
assert.equal(desktopQuality.shadowMap, RENDER_QUALITY.desktopShadowMap);
assert.ok(desktopQuality.pixelRatio > 2 && desktopQuality.pixelRatio < 3);
const mobileQuality = resolveSceneQuality({
  mobile: true, devicePixelRatio: 3, width: 390, height: 844, deviceMemory: 8, hardwareConcurrency: 8,
});
assert.equal(mobileQuality.mobile, true);
assert.equal(mobileQuality.lightShafts, false);
assert.equal(mobileQuality.shadowMap, RENDER_QUALITY.mobileShadowMap);
assert.equal(mobileQuality.pixelRatio, RENDER_QUALITY.mobilePixelRatio);
const constrainedQuality = resolveSceneQuality({
  mobile: true, devicePixelRatio: 3, width: 430, height: 932, deviceMemory: 4, hardwareConcurrency: 4,
});
assert.equal(constrainedQuality.constrained, true);
assert.equal(constrainedQuality.shadowMap, RENDER_QUALITY.constrainedShadowMap);
assert.equal(constrainedQuality.detailMapSize, RENDER_QUALITY.constrainedDetailMapSize);
assert.equal(constrainedQuality.pixelRatio, RENDER_QUALITY.constrainedMobilePixelRatio);
assert.ok(pixelRatioForViewport({ pixelRatioCap: 3, pixelBudget: 24_000_000 }, 3840, 2160) < 3);
// ---- v8.2 照片級貼圖介接（public/textures/study-room）----
assert.equal(TEXTURES.enabled, true);
assert.ok(!TEXTURES.dir.startsWith("/"), "TEXTURES.dir 必須是相對路徑（assetUrl 負責補 basePath）");
assert.ok(["oak", "marble"].includes(TEXTURES.floor), "TEXTURES.floor 只能是 oak / marble");
for (const [key, file] of Object.entries(TEXTURES.files)) {
  const p = path.join(process.cwd(), "public", TEXTURES.dir, file);
  assert.ok(fs.existsSync(p), `缺少貼圖 ${key}：${p}（請跑 scripts/make-room-textures.sh）`);
  assert.ok(fs.statSync(p).size > 8_000, `貼圖 ${key} 過小，疑似損壞：${p}`);
}
for (const [key, [u, v]] of Object.entries(TEXTURES.repeat)) {
  assert.ok(u > 0 && v > 0, `TEXTURES.repeat.${key} 需為正數`);
}

// ---- 既有書本邏輯佈局與歷史參考機位相容性 ----
// 書本分類／排序仍沿用西側座標；這些值不再建立主書房中央長書牆的 3D 幾何。
assert.ok(SHELF.xBack < 0, "書本邏輯佈局保留原有西側座標");
assert.equal(Math.abs(SHELF.xBack), 5);
assert.equal(SHELF.width, 28, "保留既有書本邏輯佈局跨度");
assert.equal(SHELF_INWARD, 1); // 沿用舊的西側邏輯方向
// 歷史參考機位仍在可行走範圍內，不會被 clampRoomPosition 改寫
const match = clampRoomPosition(MATCH_VIEW.x, MATCH_VIEW.z);
assert.equal(match.x, MATCH_VIEW.x);
assert.equal(match.z, MATCH_VIEW.z);
// 歷史參考 yaw=-45° 時 screen-right 仍約為 (+X, −Z)。
{
  const yaw = MATCH_VIEW.yaw;
  const forward = forwardFromYawPitch(yaw, 0);
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  assert.ok(right.x > 0.5 && right.z < -0.5, "yaw=-45° 時畫面右方必須同時指向 +X 與 −Z");
  assert.ok(forward.x < 0 && forward.z < 0, "歷史參考 yaw=-45° 時視線須指向西北");
}
// 高窗跨越多層挑空；尺寸按初始假設建模，不冒稱由參考圖量得。
assert.equal(ROOM.height, 16);
assert.ok(WINDOW.sill >= 0 && WINDOW.top < ROOM.height);
assert.ok(WINDOW.top - WINDOW.sill > 14, "落地高窗需涵蓋大部分挑空高度");
assert.equal(WINDOW.mullions, 4);
assert.equal(WINDOW.bars, 0);

// Ordinary study-room view shares the same ABCD footprint; the original study/library furniture stays inside it.
const roomRectCorners = (rect: { minX: number; maxX: number; minZ: number; maxZ: number }) => [
  { x: rect.minX, z: rect.minZ }, { x: rect.maxX, z: rect.minZ },
  { x: rect.maxX, z: rect.maxZ }, { x: rect.minX, z: rect.maxZ },
];
for (const [name, footprint] of [
  ...DESK_FOOTPRINT.map((rect, index) => [`desk-${index + 1}`, rect] as const),
  ...CABINET_FOOTPRINT.map((rect, index) => [`cabinet-${index + 1}`, rect] as const),
]) {
  assert.ok(roomRectCorners(footprint).every((point) => isCityPointInsideTrapezoid(point)),
    `${name} in the regular study view must stay within the shared trapezoid ground floor`);
}
assert.ok(isCityPointInsideTrapezoid(
  { x: CHAIR.x, z: CHAIR.z }, Math.hypot(CHAIR.width / 2, CHAIR.depth / 2)
), "the existing study chair and its full plan footprint must remain inside the outer wall");
const windowEnvelope = [
  { x: WINDOW.cx - WINDOW.width / 2, z: NESTED_CITY.trapezoid.points.A.z },
  { x: WINDOW.cx + WINDOW.width / 2, z: NESTED_CITY.trapezoid.points.B.z },
];
assert.ok(windowEnvelope.every((point) => isCityPointInsideTrapezoid(point)),
  "the north window opening must fit between the short-base corner piers");
const roomGeometrySource = fs.readFileSync(path.join(process.cwd(), "src/components/RoomGeometry.tsx"), "utf8");
assert.doesNotMatch(roomGeometrySource, /\bSHELF\b|shelfRows|shelfPlank|shelfFrontX/,
  "the ordinary study-room geometry must not recreate the removed central bookshelf");
assert.match(roomGeometrySource, /new THREE\.Shape\(\)/);
assert.match(roomGeometrySource, /NESTED_CITY\.trapezoid\.points/);
assert.match(roomGeometrySource, /floor\.name = "trapezoid-ground-floor-ABCD"/);
assert.match(roomGeometrySource, /for \(const point of \[B, C, southWest\]\)/,
  "the ordinary view's actual Three.js floor must trace A→B→C→D, not render a square box");
assert.doesNotMatch(roomGeometrySource, /box\(D\s*\+\s*0\.48\s*,\s*0\.1\s*,\s*D\s*\+\s*0\.48/,
  "the old oversized square ground slab must not return");
assert.ok(TEXTURES.floor === "marble", "v8.3 地坪必須切到淺灰大理石");
assert.ok(MARBLE_ROUGH.desk < 0.45, "桌板需保留柔反射");
assert.ok(MARBLE_ROUGH.floor > 0.6 && MARBLE_ROUGH.floor <= 1, "地坪需比桌板更霧，避免變成整片鏡面");
assert.equal(FIDELITY.shelfWallSign, -1);
// 邏輯書架尺寸公式供書本佈局相容使用；主書房 3D 場景不繪製層板
assert.equal(shelfPlankCount(1), 5);
assert.equal(shelfPlankCount(6), 6);
assert.ok(Math.abs(shelfPlankY(0, 5) - SHELF.height) < 1e-9);
assert.ok(Math.abs(shelfPlankY(4, 5) - (SHELF.height - 4 * SHELF.pitch)) < 1e-9);
for (let r = 1; r < 5; r++) {
  assert.ok(Math.abs(shelfPlankY(r - 1, 5) - shelfPlankY(r, 5) - SHELF.pitch) < 1e-9);
}
// 舊版邏輯排版座標仍維持層板與腰高檯面的相對順序
assert.ok(shelfPlankY(4, 5) > SHELF.ledge.top + 0.1);
// 書脊方向仍位於保留的邏輯佈局前緣
assert.ok(shelfFrontX() > SHELF.xBack && shelfFrontX() < 0);

// ---- 多層梯形圖書館：每層四邊完整閉合，偶數層距四邊保留 2 m ----
{
  const { corridor, gallery } = NESTED_CITY;
  assert.deepEqual(corridor.floors, [0, 4, 8, 12]);
  assert.equal(corridor.width, 2);
  assert.equal(NESTED_CITY.floorHeight, 4);
  assert.deepEqual(corridor.segments.map(({ id }) => id), ["AB", "BC", "CD", "DA"]);
  assert.ok(corridor.floors.every((floor) => NESTED_CITY.levels.includes(floor as (typeof NESTED_CITY.levels)[number])));
  assert.ok(corridor.segments.every(({ width }) => width === corridor.width));
  assert.deepEqual(gallery.floorLayouts.map(({ level }) => level), [4, 8, 12]);

  for (const layout of corridor.floorLayouts) {
    assert.equal(layout.corridorFootprints.length, 4,
      `${layout.floorNumber}F must have a complete four-sided corridor`);
    assert.equal(layout.galleryFootprints.length, 4,
      `${layout.floorNumber}F must have a complete four-sided gallery ring`);
    for (const [index, segment] of layout.corridorSegments.entries()) {
      const midpoint = { x: (segment.from.x + segment.to.x) / 2, z: (segment.from.z + segment.to.z) / 2 };
      assert.ok(isCityPointInsidePolygon(midpoint, layout.corridorFootprints[index]),
        `${layout.floorNumber}F ${segment.id} corridor centerline must lie on its slab`);
      if (layout.level > 0) {
        assert.equal(groundHeightAt(midpoint.x, midpoint.z, layout.level), layout.level,
          `${layout.floorNumber}F ${segment.id} corridor must be walkable`);
      }
    }
    for (const [index, segment] of layout.gallerySegments.entries()) {
      const midpoint = { x: (segment.from.x + segment.to.x) / 2, z: (segment.from.z + segment.to.z) / 2 };
      assert.ok(isCityPointInsidePolygon(midpoint, layout.galleryFootprints[index]),
        `${layout.floorNumber}F ${segment.id} gallery centerline must lie on its deck`);
    }
  }
  assert.equal(groundHeightAt(0, 0, 8), 0,
    "the central atrium remains open despite the four-sided gallery rings");

  const nestedCitySource = fs.readFileSync(path.join(process.cwd(), "src/components/NestedCityGeometry.tsx"), "utf8");
  assert.match(nestedCitySource, /trapezoid-exterior-ABCD-open-CD/);
  assert.match(nestedCitySource, /NESTED_CITY\.trapezoid\.wallEdges/);
  assert.match(nestedCitySource, /NESTED_CITY\.corridor\.floorLayouts/);
  assert.match(nestedCitySource, /NESTED_CITY\.gallery\.floorLayouts/);
  assert.match(nestedCitySource, /layout\.corridorFootprints/,
    "each floor renderer must build the four perimeter corridor slabs");
  assert.match(nestedCitySource, /layout\.galleryInnerEdges/);
  assert.match(nestedCitySource, /layout\.galleryOuterEdges/);
  assert.match(nestedCitySource, /addSideBookshelves/);
  const wallShelfBooksSource = fs.readFileSync(path.join(process.cwd(), "src/lib/wallShelfBooks.ts"), "utf8");
  assert.match(wallShelfBooksSource, /SHELF_DECOR_BOOK_COLORS/,
    "multi-level wall books must use the same muted decorative book palette as the main shelf");
  assert.match(nestedCitySource, /instanceCardIds/,
    "instanced wall books must map ray hits to transient blank-book IDs");
  assert.match(nestedCitySource, /instanced-wall-shelf-blank-books/);
  assert.match(nestedCitySource, /hiddenBlankBookIds/,
    "picked-up, desk-placed, or written wall blanks must hide without rebuilding the nested scene");
  assert.match(nestedCitySource, /wallBookMeshRef/,
    "wall blank visibility must update on the existing instanced mesh");
  assert.match(nestedCitySource, /useLayoutEffect\(\(\) => \{[\s\S]{0,300}applyHiddenWallBooks/,
    "wall-source visibility changes must apply before paint");
  assert.match(nestedCitySource, /\}, \[api, structureOnly, wallDecorBooks, whiteModel\]\);/,
    "transient hidden-book IDs must not rebuild the multi-level scene");
  assert.match(nestedCitySource, /LOOK\.shelfWood[\s\S]{0,500}LOOK\.shelfBack/,
    "multi-level wall bookcases must share the main shelf walnut and stone finishes");
  assert.match(nestedCitySource, /warm-bookshelf-light-wash/,
    "multi-level wall bookcases must keep the same warm under-shelf lighting language");
  assert.match(nestedCitySource, /addGalleryGuardrails/);
  assert.match(nestedCitySource, /nestedCityGuardrailSegments/,
    "visible railing runs and their collision gaps must share one geometry layout");
  assert.match(nestedCitySource, /registerCollider/);
  assert.match(nestedCitySource, /makeColliderBox/);
  assert.match(nestedCitySource, /addGallerySupportBeams/);
  assert.match(nestedCitySource, /addGallerySupportColumns/);
  assert.match(nestedCitySource, /addGalleryStairs/);
  assert.match(nestedCitySource, /addBoxBatch\(group, treadBoxes, treadMaterial, "gallery-stair-treads-all-sides", false\)/,
    "stair tread batches must remain non-blocking so players can walk up the rendered steps");
  assert.match(nestedCitySource, /NESTED_CITY\.stairs/);
  const roomGeometrySource = fs.readFileSync(path.join(process.cwd(), "src/components/RoomGeometry.tsx"), "utf8");
  const roomFurnitureSource = fs.readFileSync(path.join(process.cwd(), "src/components/RoomFurniture.tsx"), "utf8");
  const book3DSource = fs.readFileSync(path.join(process.cwd(), "src/components/Book3D.tsx"), "utf8");
  const shelfDecorSource = fs.readFileSync(path.join(process.cwd(), "src/components/ShelfDecor.tsx"), "utf8");
  const cameraRigSource = fs.readFileSync(path.join(process.cwd(), "src/components/CameraRig.tsx"), "utf8");
  const studyRoomSource = fs.readFileSync(path.join(process.cwd(), "src/components/StudyRoomView.tsx"), "utf8");
  assert.match(roomGeometrySource, /userData\.collisionBoxes/,
    "box-based room models must register their physical bounds");
  assert.match(roomFurnitureSource, /makeColliderBox/,
    "composite room furniture must register its model bounds");
  assert.match(roomFurnitureSource, /chair\.userData\.seatFollowsPlayer = true/,
    "the desk chair must expose a seat anchor for the shared sit interaction");
  assert.match(nestedCitySource, /seat\.userData\.kind = "chair"/,
    "every generated gallery reading seat must be a raycastable chair target");
  assert.match(nestedCitySource, /seat\.userData\.seatFloorY = floorY/,
    "gallery chair targets must retain their floor height for seated camera placement");
  assert.match(nestedCitySource, /yaw,\s*true,\s*"chair"/,
    "each gallery chair must keep its own static collision volume");
  assert.match(cameraRigSource, /raycaster\.far = ROOM_INTERACTION_RANGE \+ camera\.position\.distanceTo\(interactionOrigin\)/,
    "raycasts must compensate for the current camera offset before checking player interaction range");
  assert.match(cameraRigSource, /isWithinRoomInteractionRange\(interactionDistanceFromPlayer\(intersection\.point\)\)/,
    "center and touch-assisted interactions must enforce the same four-metre player distance");
  assert.match(book3DSource, /registerBookCollision/,
    "placed data books must expose solid-body collision boxes");
  assert.match(shelfDecorSource, /registerCollider/,
    "retained desk decorations must expose their physical bounds");
  assert.match(shelfDecorSource, /deskDecorBooks/,
    "the west return desk keeps its original decorative blank books");
  assert.doesNotMatch(shelfDecorSource, /new THREE\.InstancedMesh/,
    "the removed central shelf no longer renders instanced wall books");
  assert.match(book3DSource, /deskBooks\.forEach/);
  assert.match(book3DSource, /deskBlankBooks\.forEach/);
  assert.doesNotMatch(book3DSource, /layout\.rows|categoryLabel/,
    "stored shelf books and board labels remain data-only in the ordinary 3D room");
  assert.match(studyRoomSource, /makeNestedWallShelfDecorBooks/,
    "StudyRoomView must register wall blanks in the same shared transient source list");
  assert.match(studyRoomSource, /\.\.\.wallDecorBooks/,
    "wall blanks must be discoverable by the existing open, pick-up, place, and write handlers");
  assert.match(studyRoomSource, /wallDecorBooks=\{wallDecorBooks\}/);
  assert.match(studyRoomSource, /hiddenBlankBookIds=\{hiddenBlankBookIds\}/);
  assert.match(cameraRigSource, /intersection\.instanceId/,
    "the room raycaster must resolve per-instance blank-book identities");
  assert.match(book3DSource, /makeBlankDecorBook/,
    "held and desk blank books must keep the decorative-book model");
  assert.match(book3DSource, /makeBookLabel/,
    "written-book spine text rendering remains on the existing label path");
  assert.match(cameraRigSource, /hasWalkableSupport/,
    "an unsupported player must start falling even when standing still");
  assert.match(cameraRigSource, /resolveAirborneSurfaceMove/,
    "stair jumps must use the tested airborne tread-support correction");
  assert.match(cameraRigSource, /floorHeightBelow[\s\S]{0,180}sceneCollidersRef\.current/,
    "fall landing must stop on registered solid models as well as gallery floors");
  assert.doesNotMatch(nestedCitySource, /central-atrium-frame-(?:outer|middle|inner)|addPortalFrame/,
    "all decorative portal frames are removed from the central atrium for the stair routes");
  assert.match(nestedCitySource, /addReadingTable/);
  assert.match(nestedCitySource, /addPlanter/);
  assert.doesNotMatch(nestedCitySource, /NESTED_CITY\.(?:legacyFrames|featureFrames|obsoleteColumns)/,
    "the renderer uses the current gallery data instead of the removed legacy T1/T2 structures");
  const room3dSource = fs.readFileSync(path.join(process.cwd(), "src/lib/room3d.ts"), "utf8");
  assert.doesNotMatch(room3dSource, /CityFrame|CityPlatform|bridgeRails|featureFrames/,
    "legacy T1/T2 geometry data must be deleted rather than kept dormant");

  assert.deepEqual(Object.keys(NESTED_CITY_CAMERA_VIEWS).sort(), ["main", "side", "top"]);
  const modelRadius = Math.hypot(ROOM.width / 2, ROOM.height / 2, ROOM.depth / 2);
  for (const aspect of [0.4, 0.56, 1, 16 / 9]) {
    for (const [view, preset] of Object.entries(NESTED_CITY_CAMERA_VIEWS) as Array<[
      keyof typeof NESTED_CITY_CAMERA_VIEWS,
      (typeof NESTED_CITY_CAMERA_VIEWS)[keyof typeof NESTED_CITY_CAMERA_VIEWS]
    ]>) {
      const verticalHalfFov = THREE.MathUtils.degToRad(preset.fov / 2);
      const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * aspect);
      const requiredDistance = modelRadius / Math.sin(Math.min(verticalHalfFov, horizontalHalfFov)) * 1.08;
      assert.ok(Number.isFinite(nestedCityInspectionDistance(view, aspect)) &&
        nestedCityInspectionDistance(view, aspect) >= requiredDistance - 1e-9,
      `${view} inspection view at aspect=${aspect} must fit the 48 × 48 × 16 m envelope`);
    }
  }

  const deskRect = DESK_FOOTPRINT[0];
  const deskCenter = { x: DESK.cx, z: (deskRect.minZ + deskRect.maxZ) / 2 };
  const lowerCollision = resolveCollision(deskCenter.x, deskCenter.z);
  const upperWalkPoint = { x: 0, z: 0.5 };
  const upperClearance = resolveCollision(upperWalkPoint.x, upperWalkPoint.z, PLAYER_RADIUS, false, false, undefined, undefined, 4);
  assert.notDeepEqual(lowerCollision, deskCenter, "the retained ground-floor desk remains solid");
  assert.deepEqual(upperClearance, upperWalkPoint, "ground-floor furniture must not block upper-floor movement");
}

// ---- v8.4 clampToDesk 與 resolveAction 完整輸入表（5 命中 × 7 輸入）----
const actionKeys: InputKey[] = ["click", "shiftClick", "rightClick", "KeyE", "KeyQ", "KeyF", "Space"];
const actionHits: HitKind[] = ["book", "heldBook", "deskPaper", "chair", "none"];
const actionCardId = "v84-card";
const deskPoint = { x: 0, z: -1.9 };
const deskPointClamped = clampToDesk(deskPoint.x, deskPoint.z);
const baseActionCtx: RoomActionCtx = {
  mode: "room",
  flying: false,
  held: null,
  seated: false,
  bookOnDesk: false,
  hitDeskSurface: false,
  seatedCanStand: true,
  cardId: actionCardId,
  deskPoint,
  playerYawDeg: 37,
  chairInTrigger: false,
};
const roomActionCells: Array<{ hit: HitKind; key: InputKey; ctx: RoomActionCtx; expected: RoomAction }> = [];
for (const hit of actionHits) {
  for (const key of actionKeys) {
    const ctx: RoomActionCtx = {
      ...baseActionCtx,
      held: hit === "heldBook" ? actionCardId : null,
      hitDeskSurface: hit === "heldBook",
      chairInTrigger: hit === "chair",
    };
    let expected: RoomAction = { type: "noop" };
    if (hit === "book") {
      if (key === "click") expected = { type: "openCard", cardId: actionCardId, from: "shelf" };
      else if (key === "shiftClick" || key === "rightClick") expected = { type: "openPreview", cardId: actionCardId };
      else if (key === "KeyE") expected = { type: "pickUp", cardId: actionCardId };
    } else if (hit === "heldBook") {
      if (key === "click" || key === "KeyE") {
        expected = { type: "putOnDesk", ...deskPointClamped, yawDeg: 30 };
      } else if (key === "shiftClick" || key === "rightClick" || key === "KeyQ") {
        expected = { type: "returnToShelf" };
      }
    } else if (hit === "deskPaper" && key === "click") {
      expected = { type: "enterWorkView" };
    } else if (hit === "chair" && (key === "click" || key === "KeyF")) {
      expected = { type: "sit" };
    } else if (hit === "none" && key === "Space") {
      expected = { type: "jump" };
    }
    roomActionCells.push({ hit, key, ctx, expected });
  }
}
assert.equal(roomActionCells.length, 35, "the resolver test must cover every cell in the 5×7 action table");
for (const { hit, key, ctx, expected } of roomActionCells) {
  assert.deepEqual(resolveAction(hit, key, ctx), expected, `resolveAction(${hit}, ${key})`);
}
assert.deepEqual(resolveAction("chair", "click", { ...baseActionCtx, chairInTrigger: false }), { type: "sit" },
  "clicking any raycast chair within the shared 4 m range must not require the close-contact HUD trigger");
assert.deepEqual(resolveAction("chair", "KeyF", { ...baseActionCtx, chairInTrigger: false }), { type: "sit" },
  "F must sit on an aimed chair even outside the close-contact HUD trigger");
assert.deepEqual(resolveAction("chair", "click", { ...baseActionCtx, held: actionCardId }), { type: "sit" },
  "clicking a chair must remain available while carrying a book");
// The same shelf/desk row keeps its book-source distinction, and unsafe stand context never deadlocks.
assert.deepEqual(resolveAction("book", "click", { ...baseActionCtx, bookOnDesk: true }), {
  type: "openCard", cardId: actionCardId, from: "desk",
});
assert.deepEqual(resolveAction("heldBook", "click", { ...baseActionCtx, held: actionCardId }), { type: "noop" });
assert.deepEqual(resolveAction("none", "KeyF", { ...baseActionCtx, seated: true, seatedCanStand: false }), { type: "stand" });
assert.deepEqual(resolveAction("none", "Space", { ...baseActionCtx, seated: true }), { type: "noop" });
assert.deepEqual(resolveAction("book", "click", { ...baseActionCtx, mode: "work" }), { type: "noop" });
assert.deepEqual(resolveAction("book", "click", { ...baseActionCtx, flying: true }), { type: "noop" });
// 手持書：E 對準另一本書不得「換拿」；只有命中桌面才放下。Q 與準心無關。
assert.deepEqual(
  resolveAction("book", "KeyE", { ...baseActionCtx, held: actionCardId, hitDeskSurface: false }),
  { type: "noop" },
  "手持書時對準另一本書按 E 不可換拿"
);
assert.deepEqual(
  resolveAction("book", "KeyE", { ...baseActionCtx, held: actionCardId, hitDeskSurface: true }),
  { type: "putOnDesk", ...deskPointClamped, yawDeg: 30 },
  "手持書時對準桌面按 E 需放下"
);
assert.deepEqual(
  resolveAction("book", "KeyQ", { ...baseActionCtx, held: actionCardId }),
  { type: "returnToShelf" },
  "手持書時 Q 不受準心命中物件影響"
);
assert.deepEqual(
  resolveAction("none", "KeyQ", { ...baseActionCtx, held: actionCardId }),
  { type: "returnToShelf" },
  "手持書時 Q 在空白處也要回架"
);
assert.deepEqual(
  resolveAction("book", "KeyF", { ...baseActionCtx, held: actionCardId, seated: true }),
  { type: "stand" },
  "手持書且坐下時 F 仍需起立"
);

const outsideDesk = clampToDesk(100, -100);
assert.ok(Math.abs(outsideDesk.x / DESK_SNAP - Math.round(outsideDesk.x / DESK_SNAP)) < 1e-9);
assert.ok(Math.abs(outsideDesk.z / DESK_SNAP - Math.round(outsideDesk.z / DESK_SNAP)) < 1e-9);
assert.ok(DESK_FOOTPRINT.some((r) =>
  outsideDesk.x >= r.minX + 0.1 - 1e-9 && outsideDesk.x <= r.maxX - 0.1 + 1e-9 &&
  outsideDesk.z >= r.minZ + 0.1 - 1e-9 && outsideDesk.z <= r.maxZ - 0.1 + 1e-9
), "clampToDesk must keep the book center inside the L-shaped tabletop");
console.log("  ✓ resolveAction 35/35 cells, modifier/source variants, work/flight guards, and desk snapping");

// ---- v8.5 視角方向回歸：往左拖曳＝視線往左（不得再反轉）----
{
  const sensitivity = CAMERA.lookSensitivity;
  const startYaw = 0; // 望向 −Z（北）
  const right = forwardFromYawPitch(yawFromLookDelta(startYaw, 120, sensitivity), 0);
  const left = forwardFromYawPitch(yawFromLookDelta(startYaw, -120, sensitivity), 0);
  assert.ok(right.x > 0.4, "往右拖曳時 forward.x 必須為正（視線轉向東／畫面右方）");
  assert.ok(left.x < -0.4, "往左拖曳時 forward.x 必須為負（視線轉向西／畫面左方）");
  // 畫面右方向 = forward × up，符號與「右拖＝右轉」一致
  const screenRight = new THREE.Vector3().crossVectors(forwardFromYawPitch(startYaw, 0), new THREE.Vector3(0, 1, 0));
  assert.ok(screenRight.x > 0.9, "yaw=0 時畫面右方必須是 +X");
  assert.ok(screenRight.dot(right) > 0.4, "右拖後視線需落在原本的畫面右半邊");
  // Pointer Lock 使用同一組符號（e.movementX 與拖曳 dx 同方向）
  const locked = yawFromLookDelta(startYaw, 40, CAMERA.lockSensitivity);
  const dragged = yawFromLookDelta(startYaw, 40, CAMERA.lookSensitivity);
  assert.equal(Math.sign(locked), Math.sign(dragged));
  // 往下拖／往下移＝視線往下（pitch 變小）
  assert.ok(pitchFromLookDelta(0, 80, sensitivity) < 0);
  assert.ok(pitchFromLookDelta(0, -80, sensitivity) > 0);
  // 180° 轉身後左右仍然一致（不能只在 yaw=0 成立）
  const turned = Math.PI;
  // 面向南（+Z）時，畫面左方 = 東（+X）；往左拖曳必須轉向 +X。
  const turnedLeft = forwardFromYawPitch(yawFromLookDelta(turned, -120, sensitivity), 0);
  assert.ok(turnedLeft.x > 0, "轉身 180° 後往左拖曳，視線必須轉向面南時的左側（+X）");
}
console.log("  ✓ 視角方向回歸：拖曳與 Pointer Lock 左拖＝左轉、右拖＝右轉");

// ---- v8.5 第三人稱相機：站在角色後方、遇牆縮短、不進家具 ----
{
  const pose = { x: 0, z: 0, eyeY: 1.5, jumpOffset: 0 };
  const behind = resolveThirdPersonCamera(pose, 0, 0);
  assert.ok(behind.z > 0.8, "面向北時第三人稱相機需退到南側（+Z）");
  // over-the-shoulder：面向北時右肩在 +X，角色因此落在畫面左側而不擋住準心。
  assert.ok(behind.x > 0.2 && behind.x < 0.6, "第三人稱相機需有右肩偏移");
  assert.ok(behind.y > 1.8, "第三人稱相機需高於角色頭頂（不可貼在後腦）");
  assert.ok(behind.y < ROOM.height, "第三人稱相機不可穿出天花板");
  const nearWall = resolveThirdPersonCamera({ x: 0, z: 2.2, eyeY: 1.5, jumpOffset: 0 }, 0, 0);
  const dist = Math.hypot(nearWall.x, nearWall.z - 2.2);
  assert.ok(dist <= Math.hypot(THIRD_PERSON.distance, THIRD_PERSON.shoulder) + 1e-9);
  assert.ok(!COLLIDERS.some((collider) =>
    nearWall.y > (collider.bottom ?? 0) - 0.1 && nearWall.y < collider.top + 0.12 &&
    colliderOverlapsCircle(collider, nearWall.x, nearWall.z, 0.18)
  ), "第三人稱相機不得落入同高度的家具／結構碰撞體");
  assert.ok(isCityPointInsideTrapezoid({ x: nearWall.x, z: nearWall.z }, THIRD_PERSON.wallMargin),
    "第三人稱相機須保留與梯形外牆的最小淨距，不可沿用方形 Z 邊界");
  // 面西時相機在東側；面南時相機在北側（符號不可反）
  const faceWest = resolveThirdPersonCamera(pose, Math.PI / 2, 0);
  assert.ok(faceWest.x < -0.5, "面西時相機退到東側前需先確認方向：right = forward × up");
  const faceSouth = resolveThirdPersonCamera(pose, Math.PI, 0);
  assert.ok(faceSouth.z < -0.5, "面南時相機需退到北側（−Z）");
  // 牆角回歸：玩家貼在東南角時，相機不得被拉進角色頭部（實際預覽曾整個人物消失）。
  const cornerPosition = clampRoomPosition(100, 100);
  const cornerPose = { ...cornerPosition, eyeY: 1.55, jumpOffset: 0 };
  const corner = resolveThirdPersonCamera(cornerPose, -Math.PI / 4, -0.1);
  const cornerDist = Math.hypot(corner.x - cornerPose.x, corner.y - cornerPose.eyeY, corner.z - cornerPose.z);
  assert.ok(cornerDist > 1.0, "牆角第三人稱仍需保持可視距離，不可貼在角色身上");
  assert.ok(Math.hypot(corner.x - cornerPose.x, corner.z - cornerPose.z) > 0.25, "牆角相機至少要離開頭部水平 0.25 m");
  assert.ok(corner.y > 2.0, "牆角需抬高相機越過角色頭頂");
  assert.ok(isCityPointInsideTrapezoid({ x: corner.x, z: corner.z }, THIRD_PERSON.wallMargin),
    "牆角相機必須完整留在梯形房間內，並保留外牆淨距");
  assert.ok(!COLLIDERS.some((collider) =>
    corner.y > (collider.bottom ?? 0) - 0.1 && corner.y < collider.top + 0.12 &&
    colliderOverlapsCircle(collider, corner.x, corner.z, 0.18)
  ), "牆角相機不得落入同高度的家具／結構碰撞體");
  // 初始機位必須留給第三人稱足夠後退空間（否則一按 V 就貼臉）。
  const start = resolveThirdPersonCamera(
    { x: DEFAULT_CAMERA.x!, z: DEFAULT_CAMERA.z!, eyeY: DEFAULT_CAMERA.height!, jumpOffset: 0 },
    THREE.MathUtils.degToRad(DEFAULT_CAMERA.yaw),
    THREE.MathUtils.degToRad(DEFAULT_CAMERA.pitch)
  );
  const startDist = Math.hypot(start.x - DEFAULT_CAMERA.x!, start.z - DEFAULT_CAMERA.z!);
  assert.ok(startDist > 1.2, "初始相機位置需讓第三人稱退到 1.2 m 以上");
}
console.log("  ✓ 第三人稱相機：後方跟隨、牆面縮短、避開家具、牆角不貼臉");

// ---- 第一人稱 view model：站直時不得佔住畫面，低頭才出現 ----
{
  const level = firstPersonViewVisibility(0, false);
  assert.equal(level.arms, false, "站直時不顯示前臂");
  assert.equal(level.chest, false, "站直時不顯示胸口");
  const down = firstPersonViewVisibility(-0.35, false);
  assert.equal(down.arms, true, "低頭時需看見手臂");
  assert.equal(down.chest, false, "小幅低頭只露出手臂");
  const deep = firstPersonViewVisibility(-0.75, false);
  assert.equal(deep.chest, true, "低頭夠深時需看見軀幹");
  assert.equal(firstPersonViewVisibility(0, true).arms, true, "手持書時需有手掌");
  // 幾何上：水平視線時，胸口與手臂頂端都在垂直視錐之外。
  // view model 掛在相機空間：pitch 不會移動它，因此「站直時看不到」只能靠 pitch 閘門；
  // 幾何本身必須落在視錐內，否則低頭時會被裁掉（v8.6 前的實際 bug）。
  const halfH = Math.tan(THREE.MathUtils.degToRad(CAMERA.fov / 2)) * Math.abs(VIEW_MODEL.chest.z);
  assert.ok(VIEW_MODEL.chest.y + VIEW_MODEL.chest.height / 2 > -halfH, "胸口頂端必須在視錐內（低頭才看得見身體）");
  assert.ok(VIEW_MODEL.chest.y - VIEW_MODEL.chest.height / 2 < -halfH, "胸口下緣要超出畫面，避免變成漂浮方塊");
  const armHalfH = Math.tan(THREE.MathUtils.degToRad(CAMERA.fov / 2)) * Math.abs(VIEW_MODEL.arm.z);
  assert.ok(VIEW_MODEL.arm.y + VIEW_MODEL.arm.width / 2 > -armHalfH, "手臂必須在視錐內（低頭才看得見手）");
  assert.equal(firstPersonViewVisibility(0).arms, false, "站直（pitch 0）不得露出前臂");
  assert.equal(firstPersonViewVisibility(0).chest, false, "站直（pitch 0）不得露出胸口");
  assert.equal(firstPersonViewVisibility(-0.6).arms, true, "低頭必須露出前臂");
  assert.equal(firstPersonViewVisibility(-0.6).chest, true, "低頭必須露出胸口");
}
console.log("  ✓ 第一人稱 view model：站直不遮畫面，低頭才看見手臂／軀幹");

// ---- v8.5 跳躍閘門與角色動作 ----
{
  const base = { mode: "room" as const, flying: false, uiOpen: false, seated: false, onGround: true, typing: false };
  assert.equal(canJump(base), true);
  assert.equal(canJump({ ...base, seated: true }), false);
  assert.equal(canJump({ ...base, typing: true }), false);
  assert.equal(canJump({ ...base, mode: "work" }), false);
  assert.equal(canJump({ ...base, flying: true }), false);
  assert.equal(canJump({ ...base, uiOpen: true }), false);
  assert.equal(canJump({ ...base, onGround: false }), false);
  assert.ok(CHARACTER.eyeHeight > 1.4 && CHARACTER.eyeHeight < 1.75, "角色眼高需接近真人");
  const idle = characterAnim({ phase: 0, moving: false });
  const walkA = characterAnim({ phase: Math.PI / 2, moving: true });
  const walkB = characterAnim({ phase: (3 * Math.PI) / 2, moving: true });
  const jumpAnim = characterAnim({ phase: 0, moving: false, airborne: true });
  const sitAnim = characterAnim({ phase: 0, moving: false, seated: true });
  assert.ok(Math.abs(idle.leftLeg) < 0.1 && Math.abs(idle.rightLeg) < 0.1, "待機時雙腿接近直立");
  assert.ok(walkA.leftLeg > 0.3 && walkA.rightLeg < -0.3, "行走時雙腿反相擺動");
  assert.ok(walkB.leftLeg < -0.3 && walkB.rightLeg > 0.3, "行走半步後擺動方向反轉");
  assert.ok(jumpAnim.bodyDrop === 0 && jumpAnim.leftLeg !== idle.leftLeg, "跳躍有獨立姿勢");
  assert.ok(sitAnim.bodyDrop < 0, "坐下時身體下降");
  assert.notDeepEqual(idle, sitAnim);
  const holdAnim = characterAnim({ phase: 0, moving: false, holding: true });
  assert.ok(holdAnim.rightArm > 0.9 && holdAnim.leftArm > 0.7, "手持書時雙臂需向前抬到胸前");
  assert.ok(jumpAnim.leftArmZ < -1.8 && jumpAnim.rightArmZ > 1.8, "跳躍時雙臂向外展開");
  const runAnim = characterAnim({ phase: Math.PI / 2, moving: true, sprinting: true });
  const easedWalk = characterAnim({ phase: Math.PI / 2, moving: true, moveWeight: 0.35 });
  assert.ok(runAnim.leftLeg > walkA.leftLeg && runAnim.torsoLean > walkA.torsoLean, "衝刺步幅與前傾需高於行走");
  assert.ok(easedWalk.leftLeg < walkA.leftLeg && easedWalk.leftLeg > 0, "起步／停步權重需讓步態平滑漸變");
  // 第一人稱手持書錨點：直式在畫面中央偏左、橫式在右下，且都在相機前方。
  const portraitAnchor = firstPersonHeldAnchor(390 / 844, 58);
  const landscapeAnchor = firstPersonHeldAnchor(1440 / 900, 62);
  assert.ok(portraitAnchor.z < 0 && landscapeAnchor.z < 0);
  assert.ok(portraitAnchor.x < 0, "直式手持書需偏左，避開右側操作按鈕");
  assert.ok(landscapeAnchor.x > 0.1, "橫式手持書需偏右，不遮住準心");
  assert.ok(Math.abs(portraitAnchor.y) < 0.3 && Math.abs(landscapeAnchor.y) < 0.3);
  // 直式手機加寬視野，橫式維持 62°；手持書錨點要跟著 fov 走。
  assert.equal(roomFovFor(1440 / 900), 60);
  assert.ok(roomFovFor(390 / 844) > 74, "直式手機房間視野需加寬到 74° 以上");
  const wideAnchor = firstPersonHeldAnchor(390 / 844, roomFovFor(390 / 844));
  assert.ok(wideAnchor.x < 0 && wideAnchor.z < 0);
  // 第三人稱手持書：右手在角色右側、胸前高度、身體前方。
  const hand = thirdPersonHandOffset(1.62);
  assert.ok(hand.x > 0.2, "右手需在角色右側");
  assert.ok(hand.y > 0.9 && hand.y < 1.3, "右手需落在胸前高度");
  assert.ok(hand.z < -0.3, "右手需在角色前方（-Z）");
}
console.log("  ✓ 跳躍閘門（工作／輸入／坐下／離地）與角色待機／行走／跳躍／坐下動作");

console.log("ALL ROOM CHECKS PASS (trapezoid library / complete four-sided isosceles corridor rings on every floor / four-side walkable stair flights / even-floor 2 m perimeter clearance / four-sided galleries / central Chinese garden, walkable arched bridge, pavilion seating ring, and stone table / stair, landing, and side-shelf clearances / open atrium / reading furniture / 360° camera / flight easing / sunlight / projection / SSR quality / textures / desk decor and furniture / remote-player AABB / character detail, gait, sprint, jump, sit)");
