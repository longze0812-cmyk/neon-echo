import * as THREE from 'three';
import { createPatrolDrone } from './assets/patrol-drone.js';
import { createSentryTurret } from './assets/sentry-turret.js';
import { createSignalJammer } from './assets/signal-jammer.js';

function intersectRayCylinder(origin, dir, cx, cz, yMin, yMax, radius) {
  const ox = origin.x - cx;
  const oz = origin.z - cz;
  const a = dir.x * dir.x + dir.z * dir.z;
  const b = 2 * (ox * dir.x + oz * dir.z);
  const c = ox * ox + oz * oz - radius * radius;
  if (a < 1e-8) return null;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t0 = (-b - sqrtD) / (2 * a);
  const t1 = (-b + sqrtD) / (2 * a);

  for (const t of [t0, t1]) {
    if (t > 0.2) {
      const hy = origin.y + dir.y * t;
      if (hy >= yMin && hy <= yMax) {
        const point = origin.clone().addScaledVector(dir, t);
        const normal = new THREE.Vector3(point.x - cx, 0, point.z - cz).normalize();
        return { distance: t, point, normal };
      }
    }
  }
  return null;
}

const UP_VEC = new THREE.Vector3(0, 1, 0);
const tmpSphereOC = new THREE.Vector3();

function intersectRaySphere(origin, dir, center, radius) {
  tmpSphereOC.subVectors(origin, center);
  const b = tmpSphereOC.dot(dir);
  const c = tmpSphereOC.dot(tmpSphereOC) - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t <= 0.2) return null;
  const point = origin.clone().addScaledVector(dir, t);
  const normal = new THREE.Vector3().subVectors(point, center).normalize();
  return { distance: t, point, normal };
}

function wrapAngleDiff(target, current) {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * 阶段 4 完整敌人 AI 与 3 座信号干扰塔任务系统
 * - 3 座信号干扰塔（JAMMER-01/02/03，独立血量、残血电弧黑烟、摧毁大爆炸与脉冲光柱熄灭）
 * - 4 架悬浮巡逻无人机（分区巡航 + 0.90s 红线雷达预警充能 + 双联高能发光弹 + 机动规避）
 * - 3 座自动哨戒炮（yawGroup/pitchGroup 实时追踪玩家 + 0.90s 红线预警 + 3 连短点射）
 */
export function createAISystem({
  scene,
  level,
  heroMaterials,
  combatJuice,
  audio,
  callbacks = {},
}) {
  const aiRoot = new THREE.Group();
  aiRoot.name = 'Stage4_CombatEntities';
  scene.add(aiRoot);

  const entityColliderTags = new Set();
  const jammerBaseColor = new THREE.Color(0xff5238);
  const jammerFlashColor = new THREE.Color(0x9af6ff);

  // =========================================================================
  // 1. 实例化 3 座信号干扰塔
  // =========================================================================
  const jammers = level.jammerSpawns.map((spec) => {
    entityColliderTags.add(spec.id);
    const asset = createSignalJammer(heroMaterials, {
      castShadow: false,
      receiveShadow: true,
      code: spec.code,
    });
    asset.group.position.set(...spec.position);
    asset.group.rotation.y = spec.rotY;
    aiRoot.add(asset.group);

    const coreLight = new THREE.PointLight(0xff5238, 22, 18.0, 1.85);
    coreLight.position.set(spec.position[0], spec.position[1] + 1.9, spec.position[2]);
    aiRoot.add(coreLight);

    return {
      id: spec.id,
      type: 'jammer',
      code: spec.code,
      zoneName: spec.zoneName,
      spawnPos: new THREE.Vector3(...spec.position),
      spawnRotY: spec.rotY,
      asset,
      coreLight,
      maxHp: 240,
      hp: 240,
      destroyed: false,
      smokeTimer: 0,
    };
  });

  // =========================================================================
  // 2. 实例化 4 架悬浮巡逻无人机（关闭单机 chargeLight 省下 4 盏 PointLight 着色器开销）
  // =========================================================================
  const drones = level.droneSpawns.map((spec, idx) => {
    const asset = createPatrolDrone(heroMaterials, {
      castShadow: false,
      receiveShadow: true,
      includeChargeLight: false,
    });
    asset.group.position.set(...spec.position);
    aiRoot.add(asset.group);

    return {
      id: spec.id,
      type: 'drone',
      zoneName: spec.zoneName,
      spawnPos: new THREE.Vector3(...spec.position),
      waypoints: spec.waypoints.map((w) => new THREE.Vector3(...w)),
      waypointIdx: 0,
      asset,
      maxHp: 110,
      hp: 110,
      destroyed: false,
      state: 'patrol', // 'patrol' | 'charging' | 'firing' | 'cooldown'
      stateTimer: 0,
      chargeDuration: 0.95,
      burstLeft: 0,
      burstTimer: 0,
      losLostTimer: 0,
      alertTimer: 0,
      strafeDir: idx % 2 === 0 ? 1 : -1,
      yaw: 0,
      smokeTimer: 0,
    };
  });

  // =========================================================================
  // 3. 实例化 3 座自动哨戒炮
  // =========================================================================
  const turrets = level.turretSpawns.map((spec) => {
    entityColliderTags.add(spec.id);
    const asset = createSentryTurret(heroMaterials, {
      castShadow: false,
      receiveShadow: true,
    });
    asset.group.position.set(...spec.position);
    asset.group.rotation.y = spec.rotY;
    aiRoot.add(asset.group);

    return {
      id: spec.id,
      type: 'turret',
      zoneName: spec.zoneName,
      spawnPos: new THREE.Vector3(...spec.position),
      baseRotY: spec.rotY,
      asset,
      maxHp: 150,
      hp: 150,
      destroyed: false,
      state: 'idle', // 'idle' | 'charging' | 'firing' | 'cooldown'
      stateTimer: 0,
      chargeDuration: 0.95,
      burstLeft: 0,
      burstTimer: 0,
      alertTimer: 0,
      barrelToggle: false,
      currentYaw: 0,
      currentPitch: -0.04,
      smokeTimer: 0,
      ignoreSet: new Set([spec.id]),
    };
  });

  // 全局预警音防堆叠节流（避免 3 个敌人同时发出雷达音显得刺耳）
  let warningSoundCooldown = 0;

  const tmpPosA = new THREE.Vector3();
  const tmpPosB = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpToTarget = new THREE.Vector3();
  const tmpMuzzle = new THREE.Vector3();
  const tmpDroneCenter = new THREE.Vector3();
  const tmpDroneEye = new THREE.Vector3();
  const tmpTurretHead = new THREE.Vector3();

  function playWarningAudioThrottled(duration = 0.85) {
    if (warningSoundCooldown <= 0) {
      audio?.playWarningCharge?.(duration);
      warningSoundCooldown = 1.05;
    }
  }

  function getDestroyedJammerCount() {
    let n = 0;
    for (const j of jammers) if (j.destroyed) n += 1;
    return n;
  }

  function getDestroyedEnemyCount() {
    let n = 0;
    for (const d of drones) if (d.destroyed) n += 1;
    for (const t of turrets) if (t.destroyed) n += 1;
    return n;
  }

  function getTotalEnemyCount() {
    return drones.length + turrets.length;
  }

  /**
   * 销毁指定信号干扰塔（支持正常击毁和脚本演示调用）
   */
  function destroyJammer(jammer, opts = {}) {
    if (!jammer || jammer.destroyed) return false;
    jammer.hp = 0;
    jammer.destroyed = true;
    jammer.asset.setDestroyed(true);
    jammer.coreLight.intensity = 0;
    level.setJammerBeaconActive(jammer.id, false);

    const blastCenter = jammer.spawnPos.clone().add(new THREE.Vector3(0, 1.9, 0));
    combatJuice.spawnExplosion(blastCenter, {
      isJammer: true,
      scale: opts.scale ?? 1.25,
      silent: Boolean(opts.silent),
      floorY: jammer.spawnPos.y + 0.04,
    });

    const destroyedCount = getDestroyedJammerCount();
    callbacks.onJammerDestroyed?.(jammer, destroyedCount, jammers.length);
    return true;
  }

  function destroyDrone(drone, opts = {}) {
    if (!drone || drone.destroyed) return false;
    drone.hp = 0;
    drone.destroyed = true;
    drone.state = 'destroyed';
    drone.asset.setWarningCharge(0);
    drone.asset.group.visible = false;

    const blastCenter = drone.asset.group.position.clone();
    const floorSample = level.collision.sampleFloor(blastCenter.x, blastCenter.z, blastCenter.y, 0.35);
    combatJuice.spawnExplosion(blastCenter, {
      isJammer: false,
      scale: 0.95,
      silent: Boolean(opts.silent),
      floorY: floorSample.y + 0.03,
    });

    callbacks.onEnemyDestroyed?.(drone, getDestroyedEnemyCount(), getTotalEnemyCount());
    return true;
  }

  function destroyTurret(turret, opts = {}) {
    if (!turret || turret.destroyed) return false;
    turret.hp = 0;
    turret.destroyed = true;
    turret.state = 'destroyed';
    turret.asset.setDestroyed(true);

    const blastCenter = turret.spawnPos.clone().add(new THREE.Vector3(0, 1.05, 0));
    combatJuice.spawnExplosion(blastCenter, {
      isJammer: false,
      scale: 1.05,
      silent: Boolean(opts.silent),
      floorY: turret.spawnPos.y + 0.04,
    });

    callbacks.onEnemyDestroyed?.(turret, getDestroyedEnemyCount(), getTotalEnemyCount());
    return true;
  }

  /**
   * 对目标施加伤害，返回 { damaged, killed, remainingHp }
   */
  function applyDamage(entity, amount, hitPoint, isWeakpoint = false) {
    if (!entity || entity.destroyed) return { damaged: false, killed: false, remainingHp: 0 };

    entity.hp = Math.max(0, entity.hp - amount);
    combatJuice.triggerTargetHitFeedback(entity, hitPoint, isWeakpoint);

    if (entity.type === 'jammer') {
      entity.asset.setDamagedRatio(1 - entity.hp / entity.maxHp);
    }

    if (entity.hp <= 0) {
      if (entity.type === 'jammer') destroyJammer(entity);
      else if (entity.type === 'drone') destroyDrone(entity);
      else if (entity.type === 'turret') destroyTurret(entity);
      return { damaged: true, killed: true, remainingHp: 0 };
    }

    // 无人机或哨戒炮挨打后延长警戒半径（6.5s 内可在更远距离反击，仍受视线与同屏集火上限约束）
    if (entity.type === 'drone' || entity.type === 'turret') {
      entity.alertTimer = 6.5;
    }

    return { damaged: true, killed: false, remainingHp: entity.hp };
  }

  /**
   * 玩家射击统一射线检测（严格先算墙体掩体遮挡，再判定存活的干扰塔/无人机/哨戒炮，杜绝穿墙打怪）
   */
  function raycastCombat(origin, dir, maxDist = 75) {
    const solidHit = level.collision.raycastSolid(origin, dir, maxDist, entityColliderTags);
    const maxAllowed = solidHit ? solidHit.distance + 0.14 : maxDist;

    let best = null;
    const consider = (hit, entity, kind) => {
      if (!hit || hit.distance > maxAllowed) return;
      if (!best || hit.distance < best.distance) {
        best = {
          ...hit,
          entity,
          targetId: entity.type,
          kind,
        };
      }
    };

    // 1. 信号干扰塔（核心弱点 + 外装甲）
    for (const j of jammers) {
      if (j.destroyed) continue;
      const bx = j.spawnPos.x;
      const by = j.spawnPos.y;
      const bz = j.spawnPos.z;
      const coreHit = intersectRayCylinder(origin, dir, bx, bz, by + 0.82, by + 2.74, 0.36);
      if (coreHit) {
        consider(coreHit, j, 'weakpoint');
      } else {
        const armorHit = intersectRayCylinder(origin, dir, bx, bz, by, by + 3.65, 0.92);
        consider(armorHit, j, 'armor');
      }
    }

    // 2. 巡逻无人机（正面红眼弱点 + 机体）
    for (const d of drones) {
      if (d.destroyed) continue;
      d.asset.bodyPivot.getWorldPosition(tmpDroneCenter);
      d.asset.eyeGroup.getWorldPosition(tmpDroneEye);
      const eyeHit = intersectRaySphere(origin, dir, tmpDroneEye, 0.27);
      if (eyeHit) {
        consider(eyeHit, d, 'weakpoint');
      } else {
        const bodyHit = intersectRaySphere(origin, dir, tmpDroneCenter, 0.66);
        consider(bodyHit, d, 'armor');
      }
    }

    // 3. 自动哨戒炮（光电红眼头弱点精准对齐镜头局部坐标 + 炮塔/底座）
    for (const t of turrets) {
      if (t.destroyed) continue;
      tmpTurretHead.set(0.012, 0.218, 0.210);
      t.asset.pitchGroup.localToWorld(tmpTurretHead);
      const opticHit = intersectRaySphere(origin, dir, tmpTurretHead, 0.28);
      if (opticHit) {
        consider(opticHit, t, 'weakpoint');
      } else {
        const bodyHit = intersectRayCylinder(
          origin,
          dir,
          t.spawnPos.x,
          t.spawnPos.z,
          t.spawnPos.y,
          t.spawnPos.y + 1.56,
          0.70
        );
        consider(bodyHit, t, 'armor');
      }
    }

    if (best) return best;

    if (solidHit) {
      return {
        distance: solidHit.distance,
        point: solidHit.point,
        normal: solidHit.normal,
        entity: null,
        targetId: solidHit.tag || 'env',
        kind: 'env',
      };
    }

    return {
      distance: 48,
      point: origin.clone().addScaledVector(dir, 48),
      normal: dir.clone().negate(),
      entity: null,
      targetId: 'sky',
      kind: 'env',
    };
  }

  /**
   * 帧更新：驱动所有干扰塔、无人机 AI 与自动哨戒炮 AI
   */
  function update(dt, elapsed, { playerEyePos, combatActive = false } = {}) {
    if (warningSoundCooldown > 0) {
      warningSoundCooldown = Math.max(0, warningSoundCooldown - dt);
    }

    // 1. 更新 3 座信号干扰塔（核心点光脉动 + 残血/摧毁黑烟电弧）
    for (const j of jammers) {
      j.asset.update(dt, elapsed);
      if (j.destroyed) {
        j.smokeTimer -= dt;
        if (j.smokeTimer <= 0) {
          j.smokeTimer = 0.28 + Math.random() * 0.22;
          tmpPosA.set(j.spawnPos.x, j.spawnPos.y + 2.1, j.spawnPos.z);
          combatJuice.spawnSmoke(tmpPosA, 1, {
            startScale: 0.7,
            endScale: 2.6,
            maxAge: 1.5,
            colorHex: 0x384654,
          });
        }
        continue;
      }

      const hf = j.asset.getHitFlash();
      j.coreLight.intensity = 20.0 + 4.0 * Math.sin(elapsed * 2.8) + hf * 24.0;
      j.coreLight.color.copy(jammerBaseColor).lerp(jammerFlashColor, hf * 0.72);

      // 残血 < 55% 持续冒烟并迸发电弧火花
      if (j.hp < j.maxHp * 0.55) {
        j.smokeTimer -= dt;
        if (j.smokeTimer <= 0) {
          j.smokeTimer = 0.20 + Math.random() * 0.16;
          tmpPosA.set(
            j.spawnPos.x + (Math.random() - 0.5) * 0.55,
            j.spawnPos.y + 1.4 + Math.random() * 1.1,
            j.spawnPos.z + (Math.random() - 0.5) * 0.55
          );
          combatJuice.spawnSmoke(tmpPosA, 1, {
            startScale: 0.55,
            endScale: 2.1,
            maxAge: 1.2,
            colorHex: 0x526478,
          });
          if (Math.random() < 0.55) {
            combatJuice.spawnImpactSparks(tmpPosA, UP_VEC, 'weakpoint', 7);
          }
        }
      }
    }

    // 统计当前同屏正在充能/开火的敌人数（严格限流 ≤ 2，杜绝开局或进区被 4 敌瞬间集火融化）
    const MAX_ACTIVE_ATTACKERS = 2;
    let activeAttackers = 0;
    for (const d of drones) {
      if (!d.destroyed && (d.state === 'charging' || d.state === 'firing')) activeAttackers += 1;
    }
    for (const t of turrets) {
      if (!t.destroyed && (t.state === 'charging' || t.state === 'firing')) activeAttackers += 1;
    }

    // 2. 更新 4 架巡逻无人机 AI
    for (const d of drones) {
      if (d.destroyed) continue;
      if (d.alertTimer > 0) d.alertTimer = Math.max(0, d.alertTimer - dt);
      d.asset.update(dt, elapsed);

      const dPos = d.asset.group.position;

      // 残血冒黑烟
      if (d.hp < d.maxHp * 0.5) {
        d.smokeTimer -= dt;
        if (d.smokeTimer <= 0) {
          d.smokeTimer = 0.18;
          combatJuice.spawnSmoke(dPos, 1, {
            startScale: 0.45,
            endScale: 1.8,
            maxAge: 0.95,
            colorHex: 0x485868,
          });
        }
      }

      if (!combatActive || !playerEyePos) {
        // 非战斗态温和巡航
        const wp = d.waypoints[d.waypointIdx];
        tmpToTarget.subVectors(wp, dPos);
        const dist = tmpToTarget.length();
        if (dist < 0.8) {
          d.waypointIdx = (d.waypointIdx + 1) % d.waypoints.length;
        } else {
          tmpToTarget.divideScalar(dist);
          dPos.addScaledVector(tmpToTarget, Math.min(dist, 2.8 * dt));
          const desiredYaw = Math.atan2(tmpToTarget.x, tmpToTarget.z);
          d.yaw += wrapAngleDiff(desiredYaw, d.yaw) * Math.min(1, dt * 3.0);
          d.asset.group.rotation.y = d.yaw;
        }
        d.asset.setWarningCharge(0);
        d.asset.clearLockOverride();
        continue;
      }

      // 玩家距离与无遮挡视线检查（默认 22.5m 分区触发，受击警戒时扩至 30.5m，杜绝全图跨区乱拉仇恨）
      tmpToTarget.subVectors(playerEyePos, dPos);
      const distToPlayer = tmpToTarget.length();
      const maxSight = d.alertTimer > 0 ? 30.5 : 22.5;
      const canSeePlayer =
        distToPlayer < maxSight && level.collision.hasLineOfSight(dPos, playerEyePos, entityColliderTags);

      if (d.state === 'patrol') {
        const wp = d.waypoints[d.waypointIdx];
        tmpDir.subVectors(wp, dPos);
        const wDist = tmpDir.length();
        if (wDist < 0.9) {
          d.waypointIdx = (d.waypointIdx + 1) % d.waypoints.length;
        } else {
          tmpDir.divideScalar(wDist);
          dPos.addScaledVector(tmpDir, Math.min(wDist, 3.6 * dt));
          const desiredYaw = Math.atan2(tmpDir.x, tmpDir.z);
          d.yaw += wrapAngleDiff(desiredYaw, d.yaw) * Math.min(1, dt * 3.5);
          d.asset.group.rotation.y = d.yaw;
        }
        d.asset.setWarningCharge(0);
        d.asset.clearLockOverride();

        if (canSeePlayer && activeAttackers < MAX_ACTIVE_ATTACKERS) {
          d.state = 'charging';
          d.stateTimer = 0;
          d.losLostTimer = 0;
          activeAttackers += 1;
          playWarningAudioThrottled(d.chargeDuration);
        }
      } else if (d.state === 'charging') {
        // 朝向玩家并轻度横向悬浮平移，让玩家预判红线
        const desiredYaw = Math.atan2(tmpToTarget.x, tmpToTarget.z);
        d.yaw += wrapAngleDiff(desiredYaw, d.yaw) * Math.min(1, dt * 6.5);
        d.asset.group.rotation.y = d.yaw;

        // 轻微横移保持空中灵动感
        const sideX = Math.cos(d.yaw) * d.strafeDir;
        const sideZ = -Math.sin(d.yaw) * d.strafeDir;
        dPos.x = Math.max(-25, Math.min(25, dPos.x + sideX * 1.4 * dt));
        dPos.z = Math.max(-27, Math.min(23, dPos.z + sideZ * 1.4 * dt));

        if (!canSeePlayer) {
          d.losLostTimer += dt;
          if (d.losLostTimer > 0.40) {
            d.state = 'patrol';
            activeAttackers = Math.max(0, activeAttackers - 1);
            d.asset.setWarningCharge(0);
            d.asset.clearLockOverride();
            continue;
          }
        } else {
          d.losLostTimer = 0;
        }

        d.stateTimer += dt;
        const chargeLevel = Math.min(1.0, d.stateTimer / d.chargeDuration);
        const horizDist = Math.hypot(tmpToTarget.x, tmpToTarget.z);
        // 瞄准玩家胸口下方（避开相机近裁面），确保俯角红线锐利自然不遮脸
        const aimDeltaY = tmpToTarget.y - 0.48;
        const laserPitch = Math.atan2(-aimDeltaY, Math.max(0.5, horizDist));
        d.asset.setWarningCharge(chargeLevel, {
          scanYaw: 0,
          laserPitch,
          beamLength: Math.min(32, Math.max(1.2, distToPlayer - 0.65)),
        });

        if (d.stateTimer >= d.chargeDuration) {
          d.state = 'firing';
          d.burstLeft = 2;
          d.burstTimer = 0;
        }
      } else if (d.state === 'firing') {
        const desiredYaw = Math.atan2(tmpToTarget.x, tmpToTarget.z);
        d.yaw += wrapAngleDiff(desiredYaw, d.yaw) * Math.min(1, dt * 8.0);
        d.asset.group.rotation.y = d.yaw;

        d.burstTimer -= dt;
        if (d.burstTimer <= 0 && d.burstLeft > 0) {
          d.asset.group.updateMatrixWorld(true);
          d.asset.muzzlePoint.getWorldPosition(tmpMuzzle);
          tmpDir.subVectors(playerEyePos, tmpMuzzle);
          // 轻微人性化散射，配合玩家侧身走位可潇洒躲避
          tmpDir.y -= 0.14;
          tmpDir.normalize();
          tmpDir.x += (Math.random() - 0.5) * 0.036;
          tmpDir.y += (Math.random() - 0.5) * 0.024;
          tmpDir.z += (Math.random() - 0.5) * 0.036;
          tmpDir.normalize();

          combatJuice.spawnEnemyBolt(tmpMuzzle, tmpDir, {
            speed: 28.0,
            damage: 9,
            colorHex: 0xff2042,
            sourcePos: dPos,
          });
          audio?.playEnemyFire?.(false);
          d.burstLeft -= 1;
          d.burstTimer = 0.18;
        }

        if (d.burstLeft <= 0) {
          d.state = 'cooldown';
          activeAttackers = Math.max(0, activeAttackers - 1);
          d.stateTimer = 1.85 + Math.random() * 0.55;
          d.strafeDir *= -1;
          d.asset.setWarningCharge(0);
          d.asset.clearLockOverride();
        }
      } else if (d.state === 'cooldown') {
        d.stateTimer -= dt;
        const sideX = Math.cos(d.yaw) * d.strafeDir;
        const sideZ = -Math.sin(d.yaw) * d.strafeDir;
        dPos.x = Math.max(-25, Math.min(25, dPos.x + sideX * 2.6 * dt));
        dPos.z = Math.max(-27, Math.min(23, dPos.z + sideZ * 2.6 * dt));
        if (d.stateTimer <= 0) {
          if (canSeePlayer && activeAttackers < MAX_ACTIVE_ATTACKERS) {
            d.state = 'charging';
            d.stateTimer = 0;
            activeAttackers += 1;
            playWarningAudioThrottled(d.chargeDuration);
          } else {
            d.state = 'patrol';
            d.stateTimer = 0;
          }
        }
      }
    }

    // 3. 更新 3 座自动哨戒炮 AI（yawGroup/pitchGroup 实时追踪玩家 + 红线预警 + 短点射）
    for (const t of turrets) {
      t.asset.update(dt, elapsed);
      if (t.destroyed) {
        t.smokeTimer -= dt;
        if (t.smokeTimer <= 0) {
          t.smokeTimer = 0.34;
          tmpPosB.set(t.spawnPos.x, t.spawnPos.y + 1.15, t.spawnPos.z);
          combatJuice.spawnSmoke(tmpPosB, 1, {
            startScale: 0.45,
            endScale: 1.7,
            maxAge: 1.1,
            colorHex: 0x3b4856,
          });
        }
        continue;
      }
      if (t.alertTimer > 0) t.alertTimer = Math.max(0, t.alertTimer - dt);

      if (t.hp < t.maxHp * 0.5) {
        t.smokeTimer -= dt;
        if (t.smokeTimer <= 0) {
          t.smokeTimer = 0.24;
          tmpPosB.set(t.spawnPos.x, t.spawnPos.y + 1.25, t.spawnPos.z);
          combatJuice.spawnSmoke(tmpPosB, 1, {
            startScale: 0.35,
            endScale: 1.4,
            maxAge: 0.9,
            colorHex: 0x566474,
          });
        }
      }

      if (!combatActive || !playerEyePos) {
        t.asset.clearAimOverride();
        t.asset.setWarningCharge(0, 4.2);
        continue;
      }

      t.asset.pitchGroup.getWorldPosition(tmpTurretHead);
      tmpToTarget.subVectors(playerEyePos, tmpTurretHead);
      const dist = tmpToTarget.length();
      const turretSight = t.alertTimer > 0 ? 29.5 : 21.5;
      const canSee =
        dist < turretSight && level.collision.hasLineOfSight(tmpTurretHead, playerEyePos, t.ignoreSet);

      if (canSee) {
        // 转换目标方位角到炮塔局部坐标系（瞄准玩家胸腹，避免激光射向镜头正上方）
        const worldYaw = Math.atan2(tmpToTarget.x, tmpToTarget.z);
        const desiredLocalYaw = wrapAngleDiff(worldYaw - t.baseRotY, 0);
        const horiz = Math.hypot(tmpToTarget.x, tmpToTarget.z);
        const desiredPitch = Math.atan2(-(tmpToTarget.y - 0.45), Math.max(0.5, horiz));

        t.currentYaw += wrapAngleDiff(desiredLocalYaw, t.currentYaw) * Math.min(1, dt * 5.2);
        t.currentPitch += (desiredPitch - t.currentPitch) * Math.min(1, dt * 5.2);
        t.asset.setAimOverride(t.currentYaw, t.currentPitch);
      }

      if (t.state === 'idle') {
        t.asset.setWarningCharge(0, 4.2);
        if (canSee && activeAttackers < MAX_ACTIVE_ATTACKERS) {
          t.state = 'charging';
          t.stateTimer = 0;
          activeAttackers += 1;
          playWarningAudioThrottled(t.chargeDuration);
        } else if (!canSee) {
          t.asset.clearAimOverride();
        }
      } else if (t.state === 'charging') {
        if (!canSee) {
          t.state = 'idle';
          activeAttackers = Math.max(0, activeAttackers - 1);
          t.asset.setWarningCharge(0, 4.2);
          continue;
        }
        t.stateTimer += dt;
        const charge = Math.min(1.0, t.stateTimer / t.chargeDuration);
        t.asset.setWarningCharge(charge, Math.min(31, dist));
        if (t.stateTimer >= t.chargeDuration) {
          t.state = 'firing';
          t.burstLeft = 3;
          t.burstTimer = 0;
        }
      } else if (t.state === 'firing') {
        if (!canSee) {
          t.state = 'cooldown';
          activeAttackers = Math.max(0, activeAttackers - 1);
          t.stateTimer = 1.5;
          t.asset.setWarningCharge(0, 4.2);
          continue;
        }
        t.asset.setWarningCharge(1.0, Math.min(31, dist));
        t.burstTimer -= dt;
        if (t.burstTimer <= 0 && t.burstLeft > 0) {
          t.asset.group.updateMatrixWorld(true);
          const muzzleNode = t.barrelToggle ? t.asset.muzzleLeft : t.asset.muzzleRight;
          t.barrelToggle = !t.barrelToggle;
          muzzleNode.getWorldPosition(tmpMuzzle);

          tmpDir.subVectors(playerEyePos, tmpMuzzle);
          tmpDir.y -= 0.12;
          tmpDir.normalize();
          tmpDir.x += (Math.random() - 0.5) * 0.032;
          tmpDir.y += (Math.random() - 0.5) * 0.022;
          tmpDir.z += (Math.random() - 0.5) * 0.032;
          tmpDir.normalize();

          combatJuice.spawnEnemyBolt(tmpMuzzle, tmpDir, {
            speed: 32.0,
            damage: 7,
            colorHex: 0xff3b18,
            sourcePos: t.spawnPos,
          });
          audio?.playEnemyFire?.(true);
          t.burstLeft -= 1;
          t.burstTimer = 0.145;
        }

        if (t.burstLeft <= 0) {
          t.state = 'cooldown';
          activeAttackers = Math.max(0, activeAttackers - 1);
          t.stateTimer = 2.1;
          t.asset.setWarningCharge(0, 4.2);
        }
      } else if (t.state === 'cooldown') {
        t.stateTimer -= dt;
        t.asset.setWarningCharge(0, 4.2);
        if (t.stateTimer <= 0) {
          if (canSee && activeAttackers < MAX_ACTIVE_ATTACKERS) {
            t.state = 'charging';
            t.stateTimer = 0;
            activeAttackers += 1;
            playWarningAudioThrottled(t.chargeDuration);
          } else {
            t.state = 'idle';
            t.stateTimer = 0;
          }
        }
      }
    }
  }

  /**
   * 重置所有敌人与干扰塔至满血初始状态（用于重开局与确定性验收截图）
   */
  function resetAll() {
    level.resetBeacons();
    for (const j of jammers) {
      j.hp = j.maxHp;
      j.destroyed = false;
      j.smokeTimer = 0;
      j.asset.group.position.copy(j.spawnPos);
      j.asset.group.rotation.y = j.spawnRotY;
      j.asset.setDestroyed(false);
      j.asset.setDamagedRatio(0);
      j.asset.setHitFlashImmediate(0);
      j.coreLight.intensity = 22;
    }

    for (const d of drones) {
      d.hp = d.maxHp;
      d.destroyed = false;
      d.state = 'patrol';
      d.stateTimer = 0;
      d.alertTimer = 0;
      d.waypointIdx = 0;
      d.smokeTimer = 0;
      d.asset.group.visible = true;
      d.asset.group.position.copy(d.spawnPos);
      d.asset.group.rotation.set(0, 0, 0);
      d.asset.setWarningCharge(0);
      d.asset.clearLockOverride();
    }

    for (const t of turrets) {
      t.hp = t.maxHp;
      t.destroyed = false;
      t.state = 'idle';
      t.stateTimer = 0;
      t.alertTimer = 0;
      t.currentYaw = 0;
      t.currentPitch = -0.04;
      t.smokeTimer = 0;
      t.asset.group.position.copy(t.spawnPos);
      t.asset.group.rotation.y = t.baseRotY;
      t.asset.setDestroyed(false);
      t.asset.clearAimOverride();
      t.asset.setWarningCharge(0, 4.2);
    }
  }

  function getHudStatus() {
    return {
      jammers: jammers.map((j) => ({
        id: j.id,
        code: j.code,
        zoneName: j.zoneName,
        x: j.spawnPos.x,
        y: j.spawnPos.y,
        z: j.spawnPos.z,
        hp: j.hp,
        maxHp: j.maxHp,
        destroyed: j.destroyed,
      })),
      jammersDestroyed: getDestroyedJammerCount(),
      jammersTotal: jammers.length,
      enemiesDestroyed: getDestroyedEnemyCount(),
      enemiesTotal: getTotalEnemyCount(),
    };
  }

  function standDownAll() {
    for (const d of drones) {
      if (d.destroyed) continue;
      d.state = 'patrol';
      d.stateTimer = 0;
      d.burstLeft = 0;
      d.asset.setWarningCharge(0);
      d.asset.clearLockOverride();
    }
    for (const t of turrets) {
      if (t.destroyed) continue;
      t.state = 'idle';
      t.stateTimer = 0;
      t.burstLeft = 0;
      t.asset.setWarningCharge(0, 4.2);
      t.asset.clearAimOverride();
    }
  }

  return {
    root: aiRoot,
    jammers,
    drones,
    turrets,
    raycastCombat,
    applyDamage,
    destroyJammer,
    destroyDrone,
    destroyTurret,
    standDownAll,
    update,
    resetAll,
    getHudStatus,
    getDestroyedJammerCount,
    getDestroyedEnemyCount,
    getTotalEnemyCount,
    dispose() {
      for (const j of jammers) j.asset.dispose();
      for (const d of drones) d.asset.dispose();
      for (const t of turrets) t.asset.dispose();
    },
  };
}
