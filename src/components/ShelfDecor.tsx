"use client";

import React, { useEffect } from "react";
import * as THREE from "three";
import { blankBookCardId } from "@/lib/blankBooks";
import { makeShelfDecorBooks } from "@/lib/shelfDecorBooks";
import {
  DESK,
  DESK_FOOTPRINT,
  FIDELITY,
  makeColliderBox,
  SHELF_INWARD,
  type Aabb,
  type ShelfLayout,
} from "@/lib/room3d";
import type { StudySceneApi } from "./StudyScene";

const NO_HIDDEN_BOOKS: string[] = [];

/**
 * 書房回折桌面裝飾：保留桌上空書與相框；主書房中央長書牆的書本不再渲染。
 * 空書仍以瞬態 ID 對應既有編輯／拿放流程，不會先建立持久資料。
 * 逐項關閉：FIDELITY.decor。
 */
export const ShelfDecor: React.FC<{
  api: StudySceneApi;
  layout: ShelfLayout;
  hiddenBlankBookIds?: string[];
}> = ({ api, layout, hiddenBlankBookIds = NO_HIDDEN_BOOKS }) => {
  useEffect(() => {
    if (!FIDELITY.decor) return;
    const group = new THREE.Group();
    group.name = "desk-decor";
    api.scene.add(group);
    const materials: THREE.Material[] = [];
    const hidden = new Set(hiddenBlankBookIds);
    const sideDesk = DESK_FOOTPRINT[1];
    const deskDecorBooks = makeShelfDecorBooks(layout).filter((book) => {
      if (hidden.has(blankBookCardId(book.id)) || book.plankIndex >= 0 || book.y < DESK.top) return false;
      return book.x - book.sx / 2 >= sideDesk.minX - 0.02 &&
        book.x + book.sx / 2 <= sideDesk.maxX + 0.02 &&
        book.z - book.sz / 2 >= sideDesk.minZ - 0.02 &&
        book.z + book.sz / 2 <= sideDesk.maxZ + 0.02;
    });
    const registerCollider = (collider: Aabb) => {
      const colliders = group.userData.collisionBoxes as Aabb[] | undefined;
      if (colliders) colliders.push(collider);
      else group.userData.collisionBoxes = [collider];
    };
    const registerObjectCollider = (object: THREE.Object3D) => {
      object.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(object);
      if (bounds.isEmpty()) return;
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      registerCollider(makeColliderBox(
        { x: center.x, z: center.z },
        size.x,
        size.z,
        bounds.min.y,
        bounds.max.y,
      ));
    };

    // Keep the original blank-book models on the west return desk; shelf/ledge/floor stacks are omitted.
    for (const book of deskDecorBooks) {
      const coverMaterial = new THREE.MeshStandardMaterial({
        color: book.color,
        roughness: book.pageEdges ? 0.86 : 0.88,
      });
      const pageMaterial = book.pageEdges
        ? new THREE.MeshStandardMaterial({ color: "#e6dcc8", roughness: 0.95 })
        : coverMaterial;
      materials.push(coverMaterial);
      if (book.pageEdges) materials.push(pageMaterial);
      const bookMesh = new THREE.Mesh(
        new THREE.BoxGeometry(book.sx, book.sy, book.sz),
        book.pageEdges
          ? [pageMaterial, pageMaterial, coverMaterial, pageMaterial, pageMaterial, pageMaterial]
          : coverMaterial,
      );
      bookMesh.position.set(book.x, book.y, book.z);
      bookMesh.rotation.y = book.ry;
      bookMesh.castShadow = true;
      bookMesh.receiveShadow = true;
      bookMesh.userData.kind = "book";
      bookMesh.userData.cardId = blankBookCardId(book.id);
      bookMesh.userData.categoryId = null;
      bookMesh.userData.place = "shelf";
      group.add(bookMesh);
      registerObjectCollider(bookMesh);
    }

    const frameBlack = new THREE.MeshStandardMaterial({ color: "#141210", roughness: 0.6 });
    const frameFace = new THREE.MeshStandardMaterial({ color: "#cfc6b6", roughness: 0.85 });
    materials.push(frameBlack, frameFace);

    // ---- Keep the picture frame on the west return desk ----
    {
      const sideDeskEdgeX = SHELF_INWARD > 0 ? sideDesk.minX : sideDesk.maxX;
      const returnLength = sideDesk.maxZ - sideDesk.minZ;
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.34, 0.44), frameBlack);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), frameFace);
      face.rotation.y = SHELF_INWARD * (Math.PI / 2);
      face.position.x = SHELF_INWARD * 0.014;
      back.castShadow = true;
      back.receiveShadow = true;
      const holder = new THREE.Group();
      holder.add(back, face);
      holder.position.set(
        sideDeskEdgeX + SHELF_INWARD * 0.06,
        DESK.top + 0.18,
        sideDesk.minZ + returnLength * 0.72,
      );
      holder.rotation.z = SHELF_INWARD * 0.08;
      group.add(holder);
      registerObjectCollider(holder);
    }

    return () => {
      api.scene.remove(group);
      group.traverse((object) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose();
      });
      materials.forEach((material) => material.dispose());
    };
  }, [api, hiddenBlankBookIds, layout]);

  return null;
};
