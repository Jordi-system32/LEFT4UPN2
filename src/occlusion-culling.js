const OCCLUDER_KINDS = new Set(['wall', 'solid', 'room']);

/** Conservative occlusion culling for GLB render groups in presentation mode. */
export class ConservativeOcclusionCulling {
  constructor(THREE, { interval = 0.22, maxDistance = 85, safetyDistance = 0.12 } = {}) {
    this.THREE = THREE;
    this.interval = interval;
    this.maxDistance = maxDistance;
    this.safetyDistance = safetyDistance;
    this.targets = [];
    this.occluders = [];
    this.elapsed = interval;
    this.lastCameraPosition = new THREE.Vector3(Number.POSITIVE_INFINITY, 0, 0);
    this.lastCameraDirection = new THREE.Vector3();
    this.projectionView = new THREE.Matrix4();
    this.frustum = new THREE.Frustum();
    this.raycaster = new THREE.Raycaster();
    this.ray = new THREE.Ray();
    this.direction = new THREE.Vector3();
    this.boxHit = new THREE.Vector3();
  }

  rebuild(parts, meshes) {
    this.restore();
    this.targets = [];
    this.occluders = [];
    for (const part of parts) {
      const root = meshes.get(part.id);
      if (!root) continue;
      if (part.kind === 'asset' && root.userData.assetModelHolder) {
        this.targets.push({ part, root, model: root.userData.assetModelHolder });
      }
      if (!OCCLUDER_KINDS.has(part.kind) || part.translucent === true || Number(part.opacity) < 0.96) continue;
      root.updateWorldMatrix(true, true);
      root.traverse(mesh => {
        if (!mesh.isMesh || !mesh.geometry || !mesh.visible) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        if (!materials.some(material => material && material.visible !== false && !material.transparent && material.opacity >= 0.96)) return;
        const bounds = new this.THREE.Box3().setFromObject(mesh);
        if (!bounds.isEmpty()) this.occluders.push({ mesh, bounds, root });
      });
    }
    this.elapsed = this.interval;
  }

  restore() {
    for (const { model } of this.targets) model.visible = true;
    this.elapsed = this.interval;
  }

  update(camera, dt = 0, force = false) {
    if (!this.targets.length || !this.occluders.length) return;
    this.elapsed += Math.max(0, dt);
    camera.updateMatrixWorld(true);
    const cameraPosition = camera.getWorldPosition(new this.THREE.Vector3());
    const cameraDirection = camera.getWorldDirection(new this.THREE.Vector3()).normalize();
    const moved = cameraPosition.distanceToSquared(this.lastCameraPosition) > 1.44;
    const turned = cameraDirection.dot(this.lastCameraDirection) < 0.96;
    if (!force && this.elapsed < this.interval && !moved && !turned) return;
    this.elapsed = 0;
    this.lastCameraPosition.copy(cameraPosition);
    this.lastCameraDirection.copy(cameraDirection);
    this.projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projectionView);

    for (const { part, root, model } of this.targets) {
      model.visible = true;
      if (!root.visible) continue;
      root.updateWorldMatrix(true, false);
      const center = root.getWorldPosition(new this.THREE.Vector3());
      const distance = center.distanceTo(cameraPosition);
      if (distance < 2.5 || distance > this.maxDistance) continue;

      const half = new this.THREE.Vector3(
        Math.max(0.05, Number(part.w) || 1) / 2,
        Math.max(0.05, Number(part.h) || 1) / 2,
        Math.max(0.05, Number(part.d) || 1) / 2,
      );
      const bounds = new this.THREE.Box3(half.clone().negate(), half).applyMatrix4(root.matrixWorld);
      if (!this.frustum.intersectsBox(bounds)) continue;
      let hasVisibleSample = false;
      for (const point of this.sampleBox(bounds)) {
        const targetDistance = point.distanceTo(cameraPosition);
        if (targetDistance < 2.5 || !this.isOccluded(cameraPosition, point, targetDistance)) {
          hasVisibleSample = true;
          break;
        }
      }
      if (!hasVisibleSample) model.visible = false;
    }
  }

  sampleBox(box) {
    const { min, max } = box;
    const center = box.getCenter(new this.THREE.Vector3());
    const points = [center];
    for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) {
      points.push(new this.THREE.Vector3(x ? max.x : min.x, y ? max.y : min.y, z ? max.z : min.z));
    }
    points.push(
      new this.THREE.Vector3(center.x, min.y, center.z), new this.THREE.Vector3(center.x, max.y, center.z),
      new this.THREE.Vector3(min.x, center.y, center.z), new this.THREE.Vector3(max.x, center.y, center.z),
      new this.THREE.Vector3(center.x, center.y, min.z), new this.THREE.Vector3(center.x, center.y, max.z),
    );
    return points;
  }

  isOccluded(origin, target, targetDistance) {
    this.direction.subVectors(target, origin).normalize();
    this.ray.origin.copy(origin);
    this.ray.direction.copy(this.direction);
    const candidates = [];
    for (const entry of this.occluders) {
      if (!entry.root.visible || !entry.mesh.visible) continue;
      const hit = this.ray.intersectBox(entry.bounds, this.boxHit);
      if (!hit) continue;
      const distance = hit.distanceTo(origin);
      if (distance > this.safetyDistance && distance < targetDistance - this.safetyDistance) candidates.push(entry.mesh);
    }
    if (!candidates.length) return false;
    this.raycaster.set(origin, this.direction);
    this.raycaster.near = this.safetyDistance;
    this.raycaster.far = targetDistance - this.safetyDistance;
    return this.raycaster.intersectObjects(candidates, false).length > 0;
  }
}
