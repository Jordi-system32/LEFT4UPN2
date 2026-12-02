import * as THREE from 'three';

const CELL = 0.6;
const WALK_RADIUS = 5;
const DETECTION_RADIUS = 10;
const VERTICAL_TOLERANCE = 0.5;
const ATTACK_RADIUS = 1.35;

export function isZombiePart(part) {
  return part?.behavior?.type === 'zombie' || part?.zombieType === 'zombie' ||
    /zombie/i.test(`${part?.name || ''} ${part?.assetLabel || ''} ${part?.assetFile || ''}`);
}

export function createZombieRuntime(root, part, model, clips) {
  if (!isZombiePart(part)) return null;
  const mixer = new THREE.AnimationMixer(model);
  const find = (...terms) => clips.find(clip => terms.some(term => term.test(clip.name)));
  const actions = {
    walk: find(/walk/i), run: find(/run/i), attack: find(/attack|bite/i), death: find(/death|die/i)
  };
  const runtime = {
    root, part, mixer, actions, phase: 'walk', home: new THREE.Vector2(root.position.x, root.position.z),
    target: null, path: [], pathIndex: 0, repathIn: 0, attackIn: 0,
    wanderIn: 0, activeAction: null, hp: 100, maxHp: 100, dead: false, deathElapsed: 0,
    verticalVelocity: 0, grounded: false, gravity: 18
  };
  root.userData.zombieRuntime = runtime;
  changePhase(runtime, 'walk');
  return runtime;
}

function changePhase(zombie, phase) {
  if (zombie.phase === phase && zombie.activeAction) return;
  zombie.phase = phase;
  const clip = zombie.actions[phase];
  if (!clip) { zombie.activeAction = null; return; }
  const next = zombie.mixer.clipAction(clip);
  if (phase === 'death') { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; }
  next.reset().setEffectiveTimeScale(phase === 'attack' ? 1 : 1).setEffectiveWeight(1).play();
  if (zombie.activeAction && zombie.activeAction !== next) zombie.activeAction.crossFadeTo(next, .22, false);
  zombie.activeAction = next;
}

export function damageZombie(zombie, amount) {
  if (!zombie || zombie.dead) return false;
  zombie.hp = Math.max(0, zombie.hp - amount);
  if (zombie.hp === 0) {
    zombie.dead = true; zombie.target = null; zombie.path = []; zombie.deathElapsed = 0;
    changePhase(zombie, 'death');
  }
  return true;
}

function blocked(fromX, fromZ, toX, toZ, feetY, root, obstacles, collisionEnabled = true) {
  if (!collisionEnabled) return false;
  const dx = toX - fromX, dz = toZ - fromZ, distance = Math.hypot(dx, dz);
  if (distance < .025) return false;
  const dir = new THREE.Vector3(dx / distance, 0, dz / distance);
  const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(.22);
  const ray = new THREE.Raycaster();
  const minX = Math.min(fromX, toX) - .5, maxX = Math.max(fromX, toX) + .5;
  const minZ = Math.min(fromZ, toZ) - .5, maxZ = Math.max(fromZ, toZ) + .5;
  const height = root.userData.baseSize?.h || 1.75;
  const nearby = obstacles.filter(group => {
    if (group === root) return false;
    const size = group.userData.baseSize || { w: 1, h: 2, d: 1 };
    const c = Math.abs(Math.cos(group.rotation.y || 0)), s = Math.abs(Math.sin(group.rotation.y || 0));
    const halfX = c * size.w / 2 + s * size.d / 2 + .22, halfZ = s * size.w / 2 + c * size.d / 2 + .22;
    return group.position.x + halfX >= minX && group.position.x - halfX <= maxX &&
      group.position.z + halfZ >= minZ && group.position.z - halfZ <= maxZ;
  });
  const radius = Math.max(.18, Math.min(.4, Math.min(root.userData.baseSize?.w || .5, root.userData.baseSize?.d || .5) / 2));
  for (const offset of [0, -1, 1]) for (const heightFraction of [.18, .5, .82]) {
    const origin = new THREE.Vector3(fromX, feetY + height * heightFraction, fromZ).addScaledVector(side, offset * radius / .22);
    ray.set(origin, dir); ray.far = Math.max(.05, distance - .04);
    if (ray.intersectObjects(nearby, true).some(hit => hit.distance > .025)) return true;
  }
  return false;
}

function findPath(zombie, targetX, targetZ, feetY, obstacles, collisionEnabled) {
  const start = { x: Math.round(zombie.root.position.x / CELL), z: Math.round(zombie.root.position.z / CELL) };
  const dx = targetX - zombie.root.position.x, dz = targetZ - zombie.root.position.z, dist = Math.hypot(dx, dz);
  const goalX = targetX - (dist ? dx / dist : 0) * .95, goalZ = targetZ - (dist ? dz / dist : 0) * .95;
  if (!collisionEnabled) return [new THREE.Vector3(goalX, zombie.root.position.y, goalZ)];
  const goal = { x: Math.round(goalX / CELL), z: Math.round(goalZ / CELL) };
  const minX = Math.min(start.x, goal.x) - 12, maxX = Math.max(start.x, goal.x) + 12;
  const minZ = Math.min(start.z, goal.z) - 12, maxZ = Math.max(start.z, goal.z) + 12;
  const key = node => `${node.x},${node.z}`, heuristic = node => Math.abs(node.x - goal.x) + Math.abs(node.z - goal.z);
  const open = [start], came = new Map(), gScore = new Map([[key(start), 0]]), closed = new Set();
  let found = null, visits = 0;
  while (open.length && visits++ < 1500) {
    open.sort((a, b) => (gScore.get(key(a)) + heuristic(a)) - (gScore.get(key(b)) + heuristic(b)));
    const current = open.shift(), currentKey = key(current);
    if (currentKey === key(goal)) { found = current; break; }
    if (closed.has(currentKey)) continue;
    closed.add(currentKey);
    for (const [ox, oz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      const next = { x: current.x + ox, z: current.z + oz }, nextKey = key(next);
      if (next.x < minX || next.x > maxX || next.z < minZ || next.z > maxZ || closed.has(nextKey)) continue;
      const wx = next.x * CELL, wz = next.z * CELL, cx = current.x * CELL, cz = current.z * CELL;
      if (blocked(cx, cz, wx, wz, feetY, zombie.root, obstacles, collisionEnabled)) continue;
      const cost = gScore.get(currentKey) + (ox && oz ? 1.414 : 1);
      if (cost >= (gScore.get(nextKey) ?? Infinity)) continue;
      came.set(nextKey, current); gScore.set(nextKey, cost); open.push(next);
    }
  }
  if (!found) return [];
  const path = [found];
  while (key(path[0]) !== key(start)) { const previous = came.get(key(path[0])); if (!previous) return []; path.unshift(previous); }
  return path.slice(1).map(node => new THREE.Vector3(node.x * CELL, zombie.root.position.y, node.z * CELL));
}

function chooseWanderTarget(zombie, feetY, obstacles, collisionEnabled) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const angle = Math.random() * Math.PI * 2, radius = 1.2 + Math.random() * (WALK_RADIUS - 1.2);
    const x = zombie.home.x + Math.cos(angle) * radius, z = zombie.home.y + Math.sin(angle) * radius;
    if (!blocked(zombie.root.position.x, zombie.root.position.z, x, z, feetY, zombie.root, obstacles, collisionEnabled)) {
      zombie.target = new THREE.Vector3(x, zombie.root.position.y, z); zombie.wanderIn = 2 + Math.random() * 2.5; return;
    }
  }
  zombie.target = null; zombie.wanderIn = .8;
}

function applyGravity(zombie, dt, findFloor) {
  const root = zombie.root, height = zombie.part.h || 1.75;
  let feetY = root.position.y - height / 2;
  if (typeof findFloor !== 'function') return;
  if (zombie.grounded) {
    const support = findFloor(root.position.x, root.position.z, feetY, .46);
    if (support !== null && support >= feetY - .48 && support <= feetY + .46) {
      root.position.y += support + .01 - feetY; zombie.verticalVelocity = 0; return;
    }
    zombie.grounded = false;
  }
  const candidate = feetY + zombie.verticalVelocity * dt - .5 * zombie.gravity * dt * dt;
  const floor = findFloor(root.position.x, root.position.z, feetY, .06);
  zombie.verticalVelocity = Math.max(-40, zombie.verticalVelocity - zombie.gravity * dt);
  if (zombie.verticalVelocity <= 0 && floor !== null && candidate <= floor + .01 && feetY >= floor - .08) {
    root.position.y += floor + .01 - feetY; zombie.verticalVelocity = 0; zombie.grounded = true;
  } else {
    root.position.y = candidate + height / 2; zombie.grounded = false;
  }
}

export function updateZombies({ zombies, dt, playerFeet, obstacles, collisionEnabled = true, findFloor, damagePlayer }) {
  for (const zombie of zombies) {
    zombie.mixer.update(dt);
    applyGravity(zombie, dt, findFloor);
    if (zombie.dead) continue;
    const root = zombie.root, feetY = root.position.y - (zombie.part.h || 1.75) / 2;
    const dx = playerFeet.x - root.position.x, dz = playerFeet.z - root.position.z;
    const horizontalDistance = Math.hypot(dx, dz), verticalDistance = Math.abs(playerFeet.y - feetY);
    if (zombie.phase === 'walk' && horizontalDistance <= DETECTION_RADIUS && verticalDistance <= VERTICAL_TOLERANCE) {
      zombie.path = []; zombie.repathIn = 0; changePhase(zombie, 'run');
    }
    if (zombie.phase !== 'walk') {
      if (horizontalDistance <= ATTACK_RADIUS && verticalDistance <= 1.8) {
        changePhase(zombie, 'attack'); root.rotation.y = Math.atan2(dx, dz); zombie.attackIn -= dt;
        if (zombie.attackIn <= 0) { damagePlayer(4); zombie.attackIn = 1.25; }
        continue;
      }
      changePhase(zombie, 'run'); zombie.repathIn -= dt;
      if (zombie.repathIn <= 0 || !zombie.path.length) {
        zombie.path = findPath(zombie, playerFeet.x, playerFeet.z, feetY, obstacles, collisionEnabled);
        zombie.pathIndex = 0; zombie.repathIn = .65;
      }
      const waypoint = zombie.path[zombie.pathIndex];
      if (!waypoint) continue;
      const wx = waypoint.x - root.position.x, wz = waypoint.z - root.position.z, length = Math.hypot(wx, wz);
      if (length < .28) { zombie.pathIndex++; continue; }
      const step = Math.min(length, 2.3 * dt), nx = root.position.x + wx / length * step, nz = root.position.z + wz / length * step;
      if (!blocked(root.position.x, root.position.z, nx, nz, feetY, root, obstacles, collisionEnabled)) { root.position.x = nx; root.position.z = nz; }
      else { zombie.path = []; zombie.repathIn = 0; }
      root.rotation.y = Math.atan2(wx, wz);
      continue;
    }
    zombie.wanderIn -= dt;
    if (!zombie.target || zombie.wanderIn <= 0 || Math.hypot(zombie.target.x - root.position.x, zombie.target.z - root.position.z) < .3) chooseWanderTarget(zombie, feetY, obstacles, collisionEnabled);
    if (!zombie.target) continue;
    const wx = zombie.target.x - root.position.x, wz = zombie.target.z - root.position.z, length = Math.hypot(wx, wz), step = Math.min(length, .75 * dt);
    if (step && !blocked(root.position.x, root.position.z, root.position.x + wx / length * step, root.position.z + wz / length * step, feetY, root, obstacles, collisionEnabled)) {
      root.position.x += wx / length * step; root.position.z += wz / length * step; root.rotation.y = Math.atan2(wx, wz);
    } else if (step) { zombie.target = null; zombie.wanderIn = 0; }
  }
}
