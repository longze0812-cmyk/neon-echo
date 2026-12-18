import * as THREE from 'three';

const MAX_AMMO = 32;
const FIRE_INTERVAL = 0.102;
const RELOAD_DURATION = 1.82;

const PLAYER_EYE_HEIGHT = 1.66;
const PLAYER_RADIUS = 0.48;
const WALK_SPEED = 6.8;
const SPRINT_SPEED = 10.0;
const JUMP_SPEED = 6.5;
const GRAVITY = 17.5;

const MAX_HEALTH = 100;
const SHIELD_REGEN_DELAY = 4.0;
const SHIELD_REGEN_RATE = 18.0;

function easeOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return 1 - (1 - x) ** 3;
}

function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
}

/**
 * 《霓虹回响》（Neon Echo）阶段 4 — 完整第一人称操控、武器打击感、玩家生存与胜负闭环核心引擎
 */
export function createGameController({
  camera,
  controls,
  domElement,
  stage1,
  level,
  ai,
  fpsWeaponRig,
  fpsRifle,
  fpsBasePos,
  fpsBaseRot,
  combatJuice,
  audio,
  hud,
  initialSensitivity = 1.0,
}) {
  const magRestPos = fpsRifle.magazineGroup.position.clone();
  const magRestRot = fpsRifle.magazineGroup.rotation.clone();

  // 模式状态机：'briefing' | 'playing' | 'paused' | 'victory' | 'defeat' | 'debug'
  let mode = 'briefing';
  let prevModeBeforeDebug = 'briefing';
  let showcaseFrozen = false;
  let victoryPending = false;
  let victoryDelayTimer = -1;

  // 玩家运动与视角状态
  const playerPos = level.playerSpawn.position.clone();
  let playerVelY = 0;
  let onGround = true;
  let onMetalSurface = false;
  let playerYaw = level.playerSpawn.yaw;
  let playerPitch = level.playerSpawn.pitch;
  let mouseSensitivity = initialSensitivity;
  let stepDistAccum = 0;
  let walkBobPhase = 0;
  let walkBobAmp = 0;
  let landDip = 0;
  let baseFov = 62;
  const adsFov = 44;
  const adsPos = new THREE.Vector3(0.0, -0.10575, -0.132);
  const adsRot = new THREE.Euler(0.0, 0.0, 0.0, 'YXZ');
  let isAdsHeld = false;
  let adsAlpha = 0;

  // 玩家生存与护盾自动回充
  let health = MAX_HEALTH;
  let timeSinceLastHit = 10.0;
  let shieldRecharging = false;
  let hurtRoll = 0;

  // 武器弹药、后坐力、枪栓与换弹状态
  let ammo = MAX_AMMO;
  let fireCooldown = 0;
  let dryFireCooldown = 0;
  let autoReloadTimer = -1;
  let isTriggerHeld = false;
  let burstCounter = 0;

  let reloading = false;
  let reloadTime = 0;
  let reloadFlags = { magOut: false, magIn: false, boltRack: false };

  let recoilZ = 0;
  let recoilVelZ = 0;
  let recoilPitch = 0;
  let recoilVelPitch = 0;
  let recoilYaw = 0;
  let recoilRoll = 0;
  let recoilPitchAccum = 0;
  let boltTravel = 0;
  let hitstopTimer = 0;

  let swayX = 0;
  let swayY = 0;
  let swayRoll = 0;

  let crosshairSpread = 0;
  let hitmarkerTimer = 0;
  let hitmarkerKind = 'armor';
  let hitmarkerFrozen = false;
  let hoveredTargetKind = null;
  let lockedTarget = null;
  let lockedTargetTimer = 0;

  // 实战任务统计
  let missionTime = 0;
  let shotsFired = 0;
  let shotsHit = 0;
  let weakpointHits = 0;

  // 键盘按键状态
  const keys = {
    KeyW: false,
    KeyS: false,
    KeyA: false,
    KeyD: false,
    ShiftLeft: false,
    ShiftRight: false,
    Space: false,
  };

  // 复用临时数学对象
  const tmpForward = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpMove = new THREE.Vector3();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpRayOrigin = new THREE.Vector3();
  const tmpRayDir = new THREE.Vector3();
  const tmpMuzzlePos = new THREE.Vector3();
  const tmpEjectPos = new THREE.Vector3();
  const tmpRifleQuat = new THREE.Quaternion();
  const tmpPlayerEye = new THREE.Vector3();
  const tmpPlayerCenter = new THREE.Vector3();
  const tmpSeg = new THREE.Vector3();
  const tmpClosestPt = new THREE.Vector3();
  const tmpWeaponPos = new THREE.Vector3();
  const tmpWeaponRot = new THREE.Euler(0, 0, 0, 'YXZ');

  // =========================================================================
  // 敌方能量弹与玩家/掩体碰撞回调（绑定至 combatJuice，采用连续线段最近点防穿透 Tunneling）
  // =========================================================================
  combatJuice.setEnemyBoltHandler((bolt) => {
    tmpSeg.subVectors(bolt.pos, bolt.prevPos);
    const stepLen = tmpSeg.length();
    if (stepLen < 1e-5) return null;
    tmpSeg.divideScalar(stepLen);

    // 1. 掩体阻挡（躲在掩体或斜坡后面绝不会被打中！）
    const solidHit = level.collision.raycastSolid(bolt.prevPos, tmpSeg, stepLen + 0.08);
    if (solidHit) {
      return { hit: true, kind: 'solid', point: solidHit.point, normal: solidHit.normal };
    }

    // 2. 命中玩家躯干（连续线段到躯干中心的最短距离，杜绝掉帧高速穿身）
    if (mode === 'playing' && !showcaseFrozen && !victoryPending) {
      tmpPlayerCenter.set(playerPos.x, playerPos.y + 1.05, playerPos.z);
      const proj = Math.max(0, Math.min(stepLen, tmpClosestPt.subVectors(tmpPlayerCenter, bolt.prevPos).dot(tmpSeg)));
      tmpClosestPt.copy(bolt.prevPos).addScaledVector(tmpSeg, proj);
      if (tmpClosestPt.distanceToSquared(tmpPlayerCenter) < 0.72 * 0.72) {
        onPlayerDamaged(bolt.damage, bolt.sourcePos);
        return { hit: true, kind: 'player' };
      }
    }
    return null;
  });

  function syncAmmoDisplay() {
    fpsRifle.setAmmo(ammo, MAX_AMMO);
  }

  function setSensitivity(val) {
    mouseSensitivity = Math.max(0.05, Math.min(4.0, Number(val) || 0.8));
  }

  function clearKeys() {
    for (const k of Object.keys(keys)) keys[k] = false;
    isTriggerHeld = false;
    isAdsHeld = false;
    burstCounter = 0;
  }

  function formatTargetInfo(entity) {
    if (!entity || entity.destroyed || entity.hp <= 0) return null;
    if (entity.type === 'jammer') {
      return {
        label: `${entity.code} · ${entity.zoneName}`,
        hp: entity.hp,
        maxHp: entity.maxHp,
        isJammer: true,
      };
    }
    const label = entity.type === 'drone' ? `AEGIS-04 无人机 · ${entity.zoneName}` : `自动哨戒炮 · ${entity.zoneName}`;
    return {
      label,
      hp: entity.hp,
      maxHp: entity.maxHp,
      isJammer: false,
    };
  }

  function requestPointerLockSafe() {
    try {
      if (document.pointerLockElement !== domElement && domElement.requestPointerLock) {
        const res = domElement.requestPointerLock();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
    } catch {
      // 无头自动化环境静默跳过 Pointer Lock 异常
    }
  }

  function exitPointerLockSafe() {
    try {
      if (document.pointerLockElement && document.exitPointerLock) {
        document.exitPointerLock();
      }
    } catch {
      // 忽略异常
    }
  }

  // =========================================================================
  // 玩家受击、胜利与失败状态流转
  // =========================================================================
  function onPlayerDamaged(amount, sourcePos) {
    if (mode !== 'playing' || victoryPending || health <= 0) return;
    health = Math.max(0, health - amount);
    timeSinceLastHit = 0;
    shieldRecharging = false;

    audio.playPlayerHit();
    combatJuice.addScreenShake(0.022);
    hurtRoll = (Math.random() > 0.5 ? 1 : -1) * 0.048;

    // 计算来袭方位角，点亮对应方向的暗红受击指示弧
    if (sourcePos) {
      const dx = sourcePos.x - playerPos.x;
      const dz = sourcePos.z - playerPos.z;
      const srcAngle = Math.atan2(-dx, -dz);
      let rel = srcAngle - playerYaw;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      hud.triggerDamageIndicator(rel, 1.0);
    } else {
      hud.triggerDamageIndicator(0, 0.9);
    }

    if (health <= 0) {
      triggerDefeat();
    }
  }

  function onJammerDestroyed(jammer, destroyedCount, totalCount) {
    if (destroyedCount >= totalCount) {
      hud.showToast('全部 3/3 信号干扰塔已摧毁 // 巨塔信号恢复脉冲启动！', 'cyan', 4.0);
      stage1.setTowerRestored(1.0);
      audio.playVictory();
      // 立即解除残余敌军敌对状态并启用帧同步倒计时，杜绝演出期被击杀或重开竞态
      ai.standDownAll?.();
      if (mode === 'playing' && !showcaseFrozen) {
        victoryPending = true;
        victoryDelayTimer = 1.35;
      }
    } else {
      hud.showToast(`${jammer.code}（${jammer.zoneName}）已摧毁 // ${destroyedCount} / ${totalCount}`, 'amber', 3.0);
    }
  }

  function onEnemyDestroyed(enemy) {
    const label = enemy.type === 'drone' ? '巡逻无人机' : '自动哨戒炮';
    hud.showToast(`已击毁${label} // ${enemy.zoneName}`, 'cyan', 1.8);
  }

  function triggerVictory() {
    mode = 'victory';
    clearKeys();
    exitPointerLockSafe();
    fpsWeaponRig.visible = false;
    hud.clearFeedback();
    stage1.setTowerRestored(1.0);

    const accuracy = shotsFired > 0 ? shotsHit / shotsFired : 0;
    hud.showVictoryStats({
      missionTime,
      accuracy,
      enemiesDestroyed: ai.getDestroyedEnemyCount(),
      enemiesTotal: ai.getTotalEnemyCount(),
      weakpointHits,
    });
  }

  function triggerDefeat() {
    mode = 'defeat';
    clearKeys();
    exitPointerLockSafe();
    fpsWeaponRig.visible = false;
    hud.clearFeedback();
    audio.playDefeat();
    hud.showDefeatStats({
      jammersDestroyed: ai.getDestroyedJammerCount(),
      jammersTotal: ai.jammers.length,
      enemiesDestroyed: ai.getDestroyedEnemyCount(),
      enemiesTotal: ai.getTotalEnemyCount(),
    });
  }

  function resetMissionState() {
    showcaseFrozen = false;
    hitmarkerFrozen = false;
    victoryPending = false;
    victoryDelayTimer = -1;
    combatJuice.setFrozen(false);
    combatJuice.clearAll();
    ai.resetAll();
    stage1.setTowerRestored(0, true);
    hud.clearFeedback();

    playerPos.copy(level.playerSpawn.position);
    playerVelY = 0;
    onGround = true;
    onMetalSurface = false;
    playerYaw = level.playerSpawn.yaw;
    playerPitch = level.playerSpawn.pitch;
    stepDistAccum = 0;
    walkBobPhase = 0;
    walkBobAmp = 0;
    landDip = 0;

    health = MAX_HEALTH;
    timeSinceLastHit = 10.0;
    shieldRecharging = false;
    hurtRoll = 0;

    ammo = MAX_AMMO;
    syncAmmoDisplay();
    fireCooldown = 0;
    dryFireCooldown = 0;
    autoReloadTimer = -1;
    reloading = false;
    reloadTime = 0;
    recoilZ = 0;
    recoilVelZ = 0;
    recoilPitch = 0;
    recoilVelPitch = 0;
    recoilYaw = 0;
    recoilRoll = 0;
    recoilPitchAccum = 0;
    adsAlpha = 0;
    boltTravel = 0;
    crosshairSpread = 0;
    hitmarkerTimer = 0;
    hoveredTargetKind = null;
    lockedTarget = null;
    lockedTargetTimer = 0;

    missionTime = 0;
    shotsFired = 0;
    shotsHit = 0;
    weakpointHits = 0;
    clearKeys();
  }

  function enterBriefing() {
    resetMissionState();
    mode = 'briefing';
    controls.enabled = false;
    fpsWeaponRig.visible = false;
    exitPointerLockSafe();
    hud.setScreenMode('briefing');
  }

  function startMission({ lockPointer = true } = {}) {
    audio.unlock();
    resetMissionState();
    mode = 'playing';
    controls.enabled = false;
    fpsWeaponRig.visible = true;
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
    applyCameraFromPlayer();
    hud.setScreenMode('playing');
    hud.showToast('空降完成 // 摧毁 3 座信号干扰塔恢复巨塔通信', 'cyan', 3.4);
    if (lockPointer) requestPointerLockSafe();
  }

  function pauseMission() {
    if (mode !== 'playing') return;
    mode = 'paused';
    clearKeys();
    exitPointerLockSafe();
    hud.setScreenMode('paused');
  }

  function resumeMission() {
    if (mode !== 'paused') return;
    audio.unlock();
    mode = 'playing';
    controls.enabled = false;
    fpsWeaponRig.visible = true;
    hud.setScreenMode('playing');
    requestPointerLockSafe();
  }

  function enterDebugView(enableOrbit = true) {
    if (mode !== 'debug') {
      prevModeBeforeDebug = mode;
    }
    showcaseFrozen = false;
    hitmarkerFrozen = false;
    combatJuice.setFrozen(false);
    mode = 'debug';
    clearKeys();
    exitPointerLockSafe();
    controls.enabled = Boolean(enableOrbit);
    fpsWeaponRig.visible = false;
    hud.setScreenMode('clean');
  }

  function exitDebugView() {
    if (mode !== 'debug') return false;
    stage1?.setTestBenchVisible?.(false);
    controls.enabled = false;
    if (prevModeBeforeDebug === 'playing' || prevModeBeforeDebug === 'paused') {
      mode = 'paused';
      fpsWeaponRig.visible = true;
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
      applyCameraFromPlayer();
      hud.setScreenMode('paused');
    } else if (prevModeBeforeDebug === 'victory') {
      mode = 'victory';
      hud.setScreenMode('victory');
    } else if (prevModeBeforeDebug === 'defeat') {
      mode = 'defeat';
      hud.setScreenMode('defeat');
    } else {
      enterBriefing();
    }
    return true;
  }

  // =========================================================================
  // 射击与战术换弹系统（完整复用阶段 3 打击感）
  // =========================================================================
  function fireSingleShot(options = {}) {
    const { silentAudio = false, forcedHit = null, consumeAmmo = true, sparkCount = null } = options;
    if (reloading && !options.ignoreReload) return false;

    if (ammo <= 0) {
      if (dryFireCooldown <= 0 && !silentAudio) {
        audio.playDryFire();
        dryFireCooldown = 0.22;
        if (autoReloadTimer < 0) autoReloadTimer = 0.22;
      }
      return false;
    }

    if (consumeAmmo) {
      ammo = Math.max(0, ammo - 1);
      syncAmmoDisplay();
    }
    fireCooldown = FIRE_INTERVAL;
    burstCounter += 1;
    shotsFired += 1;

    recoilVelZ += 0.54;
    recoilZ = Math.min(0.056, recoilZ + 0.023);
    recoilVelPitch += 1.02;
    recoilPitch = Math.min(0.11, recoilPitch + 0.034);
    recoilYaw += (Math.random() - 0.5) * 0.013;
    recoilRoll += (Math.random() > 0.5 ? 1 : -1) * (0.015 + Math.random() * 0.013);
    boltTravel = 1.0;
    crosshairSpread = Math.min(1.0, crosshairSpread + 0.30);

    // 轻微真实枪口上抬（全息开镜 ADS 时后坐更稳，停火后支持柔和回正）
    if (!showcaseFrozen) {
      const kick = adsAlpha > 0.5 ? 0.0024 : 0.0040;
      playerPitch = Math.min(1.38, playerPitch + kick);
      recoilPitchAccum = Math.min(0.065, recoilPitchAccum + kick);
    }

    camera.updateMatrixWorld(true);
    fpsRifle.muzzlePoint.getWorldPosition(tmpMuzzlePos);
    fpsRifle.ejectPort.getWorldPosition(tmpEjectPos);
    fpsRifle.group.getWorldQuaternion(tmpRifleQuat);

    let hit = forcedHit;
    if (!hit) {
      tmpRayOrigin.copy(camera.position);
      camera.getWorldDirection(tmpRayDir);
      const adsSpreadMul = 1.0 - adsAlpha * 0.58;
      const spreadAngle = Math.min(0.015, Math.max(0, burstCounter - 1) * 0.0022) * adsSpreadMul;
      if (spreadAngle > 0.0001) {
        tmpRayDir.x += (Math.random() - 0.5) * spreadAngle;
        tmpRayDir.y += (Math.random() - 0.5) * spreadAngle;
        tmpRayDir.normalize();
      }
      hit = ai.raycastCombat(tmpRayOrigin, tmpRayDir, 76);
    }

    const isWeak = hit.kind === 'weakpoint';
    const isArmor = hit.kind === 'armor';

    combatJuice.triggerMuzzleFlash(isWeak ? 1.15 : 1.0);
    combatJuice.spawnShellCasing(tmpEjectPos, tmpRifleQuat, { silent: silentAudio });
    combatJuice.spawnTracer(tmpMuzzlePos, hit.point, isWeak);
    combatJuice.spawnSmoke(tmpMuzzlePos, 1, {
      startScale: 0.24,
      endScale: 0.90,
      maxAge: 0.9,
      colorHex: 0x82c8e2,
    });

    if (hit.targetId !== 'sky') {
      const count = sparkCount ?? (isWeak ? 36 : isArmor ? 26 : 14);
      combatJuice.spawnImpactSparks(hit.point, hit.normal, hit.kind, count);
      combatJuice.spawnSmoke(hit.point, isWeak ? 2 : 1, {
        startScale: 0.34,
        endScale: 1.45,
        maxAge: 1.25,
        colorHex: isWeak ? 0x8ad6ec : 0x8899aa,
      });
    }

    if (hit.entity && (isWeak || isArmor)) {
      shotsHit += 1;
      if (isWeak) weakpointHits += 1;

      const dmg = isWeak ? 54 : 24;
      ai.applyDamage(hit.entity, dmg, hit.point, isWeak);
      lockedTarget = hit.entity.destroyed ? null : hit.entity;
      lockedTargetTimer = hit.entity.destroyed ? 0 : 1.5;

      hitmarkerKind = isWeak ? 'weakpoint' : 'armor';
      hitmarkerTimer = isWeak ? 0.22 : 0.16;
      if (isWeak) hitstopTimer = 0.016;
    }

    combatJuice.addScreenShake(isWeak ? 0.014 : 0.009);

    if (!silentAudio) {
      audio.playGunshot(burstCounter, false);
      if (isWeak) audio.playHitWeakpoint();
      else if (isArmor) audio.playHitArmor();
    }

    if (ammo === 0 && !options.disableAutoReload) {
      autoReloadTimer = 0.28;
    }
    return true;
  }

  function startReload(options = {}) {
    if (reloading && !options.force) return false;
    if (ammo >= MAX_AMMO && !options.force) return false;
    reloading = true;
    reloadTime = 0;
    autoReloadTimer = -1;
    reloadFlags = { magOut: false, magIn: false, boltRack: false };
    return true;
  }

  function applyReloadPose(p, outPos, outRot) {
    let tilt = 0;
    let liftY = 0;
    let shiftX = 0;
    let shiftZ = 0;
    let magDrop = 0;
    let magTilt = 0;
    let magSlideX = 0;
    let boltPull = 0;

    if (p < 0.22) {
      const t = easeInOutCubic(p / 0.22);
      tilt = t;
      liftY = t * 0.064;
      shiftX = t * 0.018;
      shiftZ = -t * 0.022;
    } else if (p < 0.56) {
      tilt = 1.0;
      liftY = 0.064;
      shiftX = 0.018;
      shiftZ = -0.022;
      const e = easeInOutCubic((p - 0.22) / 0.34);
      magDrop = e * 0.145;
      magTilt = e * 0.14;
      magSlideX = -e * 0.008;
    } else if (p < 0.78) {
      const t = (p - 0.56) / 0.22;
      const e = 1 - easeOutCubic(t);
      tilt = 1.0 - t * 0.25;
      const seatKick = t > 0.78 ? Math.sin(((t - 0.78) / 0.22) * Math.PI) * 0.014 : 0;
      liftY = 0.064 + seatKick;
      shiftX = 0.018 * (1 - t * 0.25);
      shiftZ = -0.022 * (1 - t * 0.25);
      magDrop = e * 0.145;
      magTilt = e * 0.12;
      magSlideX = -e * 0.006;
    } else {
      const t = (p - 0.78) / 0.22;
      const ret = 1 - easeInOutCubic(t);
      tilt = 0.75 * ret;
      liftY = 0.064 * ret;
      shiftX = 0.0135 * ret;
      shiftZ = -0.0165 * ret;
      boltPull = t < 0.55 ? Math.sin((t / 0.55) * Math.PI) : 0;
    }

    outPos.x += shiftX;
    outPos.y += liftY;
    outPos.z += shiftZ;
    outRot.x += tilt * 0.16;
    outRot.y -= tilt * 0.06;
    outRot.z -= tilt * 0.44;

    fpsRifle.magazineGroup.position.set(
      magRestPos.x + magSlideX,
      magRestPos.y - magDrop,
      magRestPos.z + magDrop * 0.14
    );
    fpsRifle.magazineGroup.rotation.set(
      magRestRot.x - magTilt,
      magRestRot.y,
      magRestRot.z + magTilt * 0.12
    );

    if (boltPull > 0.001) {
      fpsRifle.boltGroup.position.z = boltPull * 0.060;
    }
  }

  function applyCameraFromPlayer() {
    const shake = combatJuice.getScreenShakeOffset();
    const bobY = Math.sin(walkBobPhase * 2.0) * 0.042 * walkBobAmp;
    camera.position.set(playerPos.x, playerPos.y + PLAYER_EYE_HEIGHT + bobY - landDip, playerPos.z);
    tmpEuler.set(
      Math.max(-1.42, Math.min(1.42, playerPitch + shake.y * 0.9)),
      playerYaw + shake.x * 0.9,
      shake.x * 0.35 + hurtRoll,
      'YXZ'
    );
    camera.quaternion.setFromEuler(tmpEuler);
  }

  function updateWeaponTransform(dt, elapsed, isSprinting = false) {
    if (!fpsWeaponRig.visible) return;

    const springDt = hitstopTimer > 0 ? dt * 0.15 : dt;
    if (hitstopTimer > 0) hitstopTimer = Math.max(0, hitstopTimer - dt);

    const accZ = -210 * recoilZ - 22 * recoilVelZ;
    recoilVelZ += accZ * springDt;
    recoilZ = Math.max(-0.008, Math.min(0.068, recoilZ + recoilVelZ * springDt));

    const accP = -195 * recoilPitch - 21 * recoilVelPitch;
    recoilVelPitch += accP * springDt;
    recoilPitch = Math.max(-0.02, Math.min(0.14, recoilPitch + recoilVelPitch * springDt));

    const decayRot = Math.exp(-springDt * 15.0);
    recoilYaw *= decayRot;
    recoilRoll *= decayRot;

    if (boltTravel > 0) boltTravel = Math.max(0, boltTravel - springDt * 15.5);

    const swayDecay = Math.exp(-dt * 10.0);
    swayX *= swayDecay;
    swayY *= swayDecay;
    swayRoll *= swayDecay;

    const adsDamp = 1.0 - adsAlpha * 0.62;
    const breathX = Math.sin(elapsed * 1.45) * 0.0022 * adsDamp;
    const breathY = Math.sin(elapsed * 2.90) * 0.0018 * adsDamp;
    const walkX = Math.cos(walkBobPhase) * 0.009 * walkBobAmp * adsDamp;
    const walkY = Math.abs(Math.sin(walkBobPhase)) * -0.010 * walkBobAmp * adsDamp;
    const sprintTilt = isSprinting && !reloading && !isTriggerHeld && adsAlpha < 0.2 ? 1.0 : 0.0;

    // 腰射与全息开镜 ADS 姿态平滑插值（精确对准 opticGroup 全息瞄具中心）
    const pos = tmpWeaponPos.lerpVectors(fpsBasePos, adsPos, adsAlpha);
    const rot = tmpWeaponRot.set(
      THREE.MathUtils.lerp(fpsBaseRot.x, adsRot.x, adsAlpha),
      THREE.MathUtils.lerp(fpsBaseRot.y, adsRot.y, adsAlpha),
      THREE.MathUtils.lerp(fpsBaseRot.z, adsRot.z, adsAlpha),
      'YXZ'
    );

    const recoilVis = 1.0 - adsAlpha * 0.58;
    pos.x += breathX + swayX * adsDamp + walkX - sprintTilt * 0.022;
    pos.y += breathY + swayY * adsDamp + walkY - recoilZ * 0.12 * recoilVis - landDip * 0.35 * adsDamp - sprintTilt * 0.026;
    pos.z += recoilZ * (1.0 - adsAlpha * 0.45) + sprintTilt * 0.015;

    rot.x += recoilPitch * recoilVis - sprintTilt * 0.08;
    rot.y += recoilYaw * recoilVis + sprintTilt * 0.14;
    rot.z += (swayRoll + recoilRoll) * recoilVis + sprintTilt * 0.10;

    fpsRifle.magazineGroup.position.copy(magRestPos);
    fpsRifle.magazineGroup.rotation.copy(magRestRot);
    fpsRifle.boltGroup.position.z = boltTravel * 0.058;

    if (reloading) {
      reloadTime += dt;
      const p = Math.min(1, reloadTime / RELOAD_DURATION);
      if (p >= 0.18 && !reloadFlags.magOut) {
        reloadFlags.magOut = true;
        audio.playMagOut();
      }
      if (p >= 0.68 && !reloadFlags.magIn) {
        reloadFlags.magIn = true;
        audio.playMagIn();
        ammo = MAX_AMMO;
        syncAmmoDisplay();
        combatJuice.addScreenShake(0.006);
      }
      if (p >= 0.80 && !reloadFlags.boltRack) {
        reloadFlags.boltRack = true;
        audio.playBoltRack();
      }
      applyReloadPose(p, pos, rot);
      if (p >= 1) {
        reloading = false;
        reloadTime = 0;
      }
    }

    fpsRifle.group.position.copy(pos);
    fpsRifle.group.rotation.copy(rot);
  }

  // =========================================================================
  // 输入监听（Pointer Lock + WASD/Shift/Space/R/ESC/左键开火）
  // =========================================================================
  const onMouseMove = (ev) => {
    if (mode !== 'playing' || showcaseFrozen) return;
    if (document.pointerLockElement !== domElement) return;
    const adsSensMul = 1.0 - adsAlpha * 0.45;
    // 降低基准转向系数并扩宽至 0.05×–4.00×（最低档比旧版低约 11 倍，适配高 DPI 鼠标精准控枪）
    const scale = 0.00095 * mouseSensitivity * adsSensMul;
    const dx = ev.movementX || 0;
    const dy = ev.movementY || 0;

    const turnX = dx * scale;
    const turnY = dy * scale;
    playerYaw -= turnX;
    playerPitch = Math.max(-1.38, Math.min(1.38, playerPitch - turnY));
    if (dy > 0) recoilPitchAccum = 0; // 玩家主动下拉压枪时停止自动回正，避免手感冲突

    // 武器惯性摆动与实际转向角联动，避免高 DPI 低灵敏度下枪身异常乱甩
    swayX = Math.max(-0.024, Math.min(0.024, swayX - turnX * 0.13));
    swayY = Math.max(-0.018, Math.min(0.018, swayY + turnY * 0.11));
    swayRoll = Math.max(-0.045, Math.min(0.045, swayRoll - turnX * 0.28));
  };

  const onMouseDown = (ev) => {
    if (mode !== 'playing' || ev.target !== domElement) return;
    if (ev.button === 2) {
      ev.preventDefault();
      isAdsHeld = true;
      return;
    }
    if (ev.button !== 0) return;
    audio.unlock();
    if (showcaseFrozen) {
      showcaseFrozen = false;
      hitmarkerFrozen = false;
      combatJuice.setFrozen(false);
    }
    // 未处于指针锁定时，首次点击仅重新锁定鼠标而不误开一枪
    if (document.pointerLockElement !== domElement && domElement.requestPointerLock) {
      requestPointerLockSafe();
      return;
    }
    isTriggerHeld = true;
    burstCounter = 0;
    if (fireCooldown <= 0) {
      fireSingleShot();
    }
  };

  const onMouseUp = (ev) => {
    if (ev.button === 0) {
      isTriggerHeld = false;
      burstCounter = 0;
    } else if (ev.button === 2) {
      isAdsHeld = false;
    }
  };

  const onContextMenu = (ev) => {
    if (mode === 'playing') ev.preventDefault();
  };

  const onKeyDown = (ev) => {
    if (ev.code in keys) {
      keys[ev.code] = true;
      if (mode === 'playing' && ev.code === 'Space') ev.preventDefault();
    }
    if (ev.code === 'KeyR' && mode === 'playing') {
      audio.unlock();
      startReload();
    }
    if (ev.code === 'Escape') {
      if (mode === 'playing') {
        pauseMission();
      } else if (mode === 'paused') {
        resumeMission();
      } else if (mode === 'debug') {
        exitDebugView();
      }
    }
  };

  const onKeyUp = (ev) => {
    if (ev.code in keys) {
      keys[ev.code] = false;
    }
  };

  const onPointerLockChange = () => {
    // 玩家按 ESC 退出 Pointer Lock 时自动弹出暂停菜单
    if (mode === 'playing' && !showcaseFrozen && document.pointerLockElement !== domElement) {
      pauseMission();
    }
  };

  window.addEventListener('mousemove', onMouseMove);
  domElement.addEventListener('mousedown', onMouseDown);
  domElement.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  document.addEventListener('pointerlockchange', onPointerLockChange);

  // =========================================================================
  // 主帧更新循环
  // =========================================================================
  function update(dt, elapsed) {
    if (mode === 'briefing') {
      // 开始简报背景：电影级缓动运镜，展现雨夜天台、3 座干扰塔脉冲光柱与远处全息巨塔
      if (!showcaseFrozen) {
        const orbit = Math.sin(elapsed * 0.16) * 4.5;
        if (Math.abs(camera.fov - 52) > 0.01) {
          camera.fov = 52;
          camera.updateProjectionMatrix();
        }
        camera.position.set(5.2 + orbit, 4.6 + Math.sin(elapsed * 0.24) * 0.45, 16.5);
        camera.lookAt(0.2, 5.2, -16.0);
      }
      ai.update(dt, elapsed, { playerEyePos: null, combatActive: false });
      return;
    }

    if (mode === 'victory') {
      if (!showcaseFrozen) {
        const sway = Math.sin(elapsed * 0.22) * 3.8;
        if (Math.abs(camera.fov - 52) > 0.01) {
          camera.fov = 52;
          camera.updateProjectionMatrix();
        }
        camera.position.set(2.8 + sway, 4.8, 12.2);
        camera.lookAt(0.4, 15.5, -52.0);
      }
      ai.update(dt, elapsed, { playerEyePos: null, combatActive: false });
      return;
    }

    if (mode === 'paused' || mode === 'defeat' || mode === 'debug') {
      if (mode === 'paused' || mode === 'defeat') {
        hud.decayFeedbackOnly?.(dt);
      }
      if (mode === 'debug') {
        ai.update(dt, elapsed, { playerEyePos: null, combatActive: false });
      }
      return;
    }

    // ---- 正式实战模式 (mode === 'playing') ----
    if (!showcaseFrozen) {
      missionTime += dt;

      // 1. 第一人称移动、冲刺、跳跃与斜坡/高台/掩体物理碰撞（全息开镜 ADS 时减速稳枪）
      const moveFwd = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
      const moveSide = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
      const wantAds = isAdsHeld && !reloading;
      const isSprinting = Boolean((keys.ShiftLeft || keys.ShiftRight) && moveFwd > 0 && !isTriggerHeld && !wantAds);
      const targetAds = wantAds ? 1.0 : 0.0;
      adsAlpha += (targetAds - adsAlpha) * Math.min(1, dt * 13.0);
      const speed = isSprinting ? SPRINT_SPEED : WALK_SPEED * (1.0 - adsAlpha * 0.34);

      tmpForward.set(-Math.sin(playerYaw), 0, -Math.cos(playerYaw));
      tmpRight.set(Math.cos(playerYaw), 0, -Math.sin(playerYaw));
      tmpMove.set(0, 0, 0);
      tmpMove.addScaledVector(tmpForward, moveFwd);
      tmpMove.addScaledVector(tmpRight, moveSide);

      const moveLen = tmpMove.length();
      if (moveLen > 0.01) {
        tmpMove.divideScalar(moveLen);
        const stepX = tmpMove.x * speed * dt;
        const stepZ = tmpMove.z * speed * dt;
        playerPos.x += stepX;
        playerPos.z += stepZ;
        level.collision.resolvePlayerHorizontal(playerPos, PLAYER_RADIUS, PLAYER_EYE_HEIGHT);

        if (onGround) {
          const movedDist = Math.hypot(stepX, stepZ);
          stepDistAccum += movedDist;
          walkBobPhase += dt * (isSprinting ? 12.2 : 8.6);
          walkBobAmp += (1.0 - walkBobAmp) * Math.min(1, dt * 10);
          const stride = isSprinting ? 2.15 : 1.75;
          if (stepDistAccum >= stride) {
            stepDistAccum = 0;
            audio.playFootstep(isSprinting, onMetalSurface);
          }
        }
      } else {
        walkBobAmp *= Math.exp(-dt * 10);
      }

      // 垂直重力、跳跃与高台/斜坡无缝贴地
      if (keys.Space && onGround) {
        playerVelY = JUMP_SPEED;
        onGround = false;
      }

      playerVelY -= GRAVITY * dt;
      playerPos.y += playerVelY * dt;

      const floor = level.collision.sampleFloor(playerPos.x, playerPos.z, playerPos.y, PLAYER_RADIUS * 0.72);
      if (playerPos.y <= floor.y) {
        if (!onGround && playerVelY < -3.2) {
          landDip = Math.min(0.14, Math.abs(playerVelY) * 0.014);
          audio.playFootstep(true, floor.isMetal);
        }
        playerPos.y = floor.y;
        playerVelY = 0;
        onGround = true;
        onMetalSurface = floor.isMetal;
      } else if (onGround && playerPos.y - floor.y <= 0.42 && playerVelY <= 0) {
        // 下斜坡自动紧贴地面，防止“一顿一顿悬空下落”
        playerPos.y = floor.y;
        playerVelY = 0;
        onMetalSurface = floor.isMetal;
      } else {
        onGround = false;
      }

      landDip *= Math.exp(-dt * 14.0);
      hurtRoll *= Math.exp(-dt * 10.0);

      // 冲刺轻微拓宽视野 / 右键全息开镜平滑拉近视野
      const targetFov = adsAlpha > 0.02
        ? THREE.MathUtils.lerp(baseFov, adsFov, adsAlpha)
        : isSprinting
          ? baseFov + 4.5
          : baseFov;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 11.0);
        camera.updateProjectionMatrix();
      }

      // 停火后柔和枪口回正（回落 45% 累积上抬，提升连射控枪爽感）
      if (!isTriggerHeld && fireCooldown <= 0 && recoilPitchAccum > 0.0002) {
        const recStep = Math.min(recoilPitchAccum, dt * 0.075);
        playerPitch = Math.max(-1.38, playerPitch - recStep * 0.45);
        recoilPitchAccum -= recStep;
      }

      applyCameraFromPlayer();

      // 2. 护盾脱离受击 4 秒后自动缓慢回充
      timeSinceLastHit += dt;
      if (timeSinceLastHit >= SHIELD_REGEN_DELAY && health < MAX_HEALTH) {
        shieldRecharging = true;
        health = Math.min(MAX_HEALTH, health + SHIELD_REGEN_RATE * dt);
      } else {
        shieldRecharging = false;
      }

      // 3. 武器冷却、自动换弹与准星侦测
      if (fireCooldown > 0) fireCooldown = Math.max(0, fireCooldown - dt);
      if (dryFireCooldown > 0) dryFireCooldown = Math.max(0, dryFireCooldown - dt);
      if (autoReloadTimer > 0) {
        autoReloadTimer -= dt;
        if (autoReloadTimer <= 0) {
          autoReloadTimer = -1;
          if (!reloading && ammo === 0) startReload();
        }
      }

      crosshairSpread = Math.max(0, crosshairSpread - dt * 2.8);
      if (hitmarkerTimer > 0) hitmarkerTimer = Math.max(0, hitmarkerTimer - dt);

      camera.getWorldDirection(tmpRayDir);
      const hover = ai.raycastCombat(camera.position, tmpRayDir, 68);
      hoveredTargetKind = hover?.entity ? hover.kind : null;
      if (hover?.entity && !hover.entity.destroyed) {
        lockedTarget = hover.entity;
        lockedTargetTimer = 1.4;
      } else if (lockedTargetTimer > 0) {
        lockedTargetTimer = Math.max(0, lockedTargetTimer - dt);
        if (lockedTargetTimer <= 0 || lockedTarget?.destroyed) {
          lockedTarget = null;
        }
      }

      if (isTriggerHeld && fireCooldown <= 0 && !reloading) {
        fireSingleShot();
      } else if (!isTriggerHeld && fireCooldown <= 0) {
        burstCounter = 0;
      }

      updateWeaponTransform(dt, elapsed, isSprinting);
      fpsRifle.update(dt, elapsed);

      // 4. 更新全部敌人 AI（1.8s 开局空降观察缓冲期，玩家开火后或超时即刻接敌；演出期自动停火）
      if (victoryPending) {
        ai.update(dt, elapsed, { playerEyePos: null, combatActive: false });
        victoryDelayTimer -= dt;
        if (victoryDelayTimer <= 0) {
          victoryPending = false;
          triggerVictory();
          return;
        }
      } else {
        const dropInGraceOver = missionTime >= 1.8 || shotsFired > 0;
        tmpPlayerEye.set(playerPos.x, playerPos.y + PLAYER_EYE_HEIGHT, playerPos.z);
        ai.update(dt, elapsed, { playerEyePos: tmpPlayerEye, combatActive: dropInGraceOver });
      }
    } else {
      fpsRifle.update(dt, elapsed);
    }

    // 5. 同步极简实战 HUD
    const aiHud = ai.getHudStatus();
    hud.updateCombatHud(
      {
        ...aiHud,
        missionTime,
        playerPos,
        playerYaw,
        health,
        maxHealth: MAX_HEALTH,
        shieldRecharging,
        ammo,
        maxAmmo: MAX_AMMO,
        reloading,
        reloadProgress: reloading ? Math.min(1, reloadTime / RELOAD_DURATION) : 0,
        crosshairSpread,
        hoveredTargetKind,
        adsAlpha,
        targetInfo: formatTargetInfo(lockedTarget),
        hitmarkerTimer,
        hitmarkerKind,
        hitmarkerFrozen,
      },
      showcaseFrozen ? 0 : dt
    );
  }

  // =========================================================================
  // 阶段 4 确定性 5 张高清验收截图编排器（stage4-0 ~ stage4-4）
  // =========================================================================
  const stage4ShotSpecs = [
    { index: 0, id: 'stage4-0', name: '开局雨夜空降标题与简报界面' },
    { index: 1, id: 'stage4-1', name: '实战第一人称混战瞬间（HUD + 持枪开火 + 无人机/哨戒炮红线预警同框）' },
    { index: 2, id: 'stage4-2', name: '信号干扰塔被摧毁的爆炸火花与冲击波定格' },
    { index: 3, id: 'stage4-3', name: '高处视角俯瞰完整扩建后的立体天台关卡与 3 座干扰塔布局' },
    { index: 4, id: 'stage4-4', name: '摧毁 3/3 干扰塔后的任务胜利结算界面' },
  ];

  function applyStage4Shot(slotIndex) {
    const idx = Math.max(0, Math.min(stage4ShotSpecs.length - 1, Number(slotIndex) || 0));
    resetMissionState();
    hud.setDevBarVisible(false);

    if (idx === 0) {
      // stage4-0：开局雨夜空降标题与简报界面（黄金构图展现停机坪、霓虹牌、干扰塔光柱与全息巨塔）
      mode = 'briefing';
      showcaseFrozen = true;
      controls.enabled = false;
      fpsWeaponRig.visible = false;
      hud.setScreenMode('briefing');
      camera.fov = 54;
      camera.position.set(5.6, 5.2, 16.4);
      camera.lookAt(0.2, 8.2, -22.0);
      camera.updateProjectionMatrix();
      ai.update(0.016, 2.0, { playerEyePos: null, combatActive: false });
      return stage4ShotSpecs[0];
    }

    if (idx === 1) {
      // stage4-1：实战第一人称混战瞬间（HUD + 持枪开火 + 无人机 & 哨戒炮红线激光预警 + 敌方红色光弹同框）
      mode = 'playing';
      showcaseFrozen = true;
      controls.enabled = false;
      fpsWeaponRig.visible = true;
      hud.setScreenMode('playing');

      playerPos.set(0.6, 0.0, 4.6);
      playerYaw = 0.08;
      playerPitch = 0.05;
      health = 84;
      ammo = 26;
      syncAmmoDisplay();
      missionTime = 38;
      camera.fov = 62;
      camera.updateProjectionMatrix();
      applyCameraFromPlayer();
      camera.updateMatrixWorld(true);

      // 精准排布停机坪无人机与自动哨戒炮进入黄金视野：
      // 红线激光精准扫向玩家前景左右身位/地面掩体（绝不怼进镜头近裁面造成冲天透视畸变！）
      const drone = ai.drones[0];
      const turret = ai.turrets[0];
      const jammer = ai.jammers[0];

      drone.asset.group.position.set(-2.45, 2.75, -2.25);
      const droneAimPt = new THREE.Vector3(0.15, 0.92, 2.45);
      const dToA = droneAimPt.clone().sub(drone.asset.group.position);
      drone.asset.group.rotation.y = Math.atan2(dToA.x, dToA.z);
      drone.asset.setWarningCharge(0.96, {
        scanYaw: 0,
        laserPitch: Math.atan2(-dToA.y, Math.hypot(dToA.x, dToA.z)),
        beamLength: dToA.length(),
      });
      drone.asset.update(0.016, 3.2);

      const turretAimPt = new THREE.Vector3(0.45, 1.05, 2.35);
      const tHead = turret.spawnPos.clone().add(new THREE.Vector3(0, 1.2, 0));
      const tToA = turretAimPt.clone().sub(tHead);
      turret.asset.setAimOverride(
        Math.atan2(tToA.x, tToA.z) - turret.baseRotY,
        Math.atan2(-tToA.y, Math.hypot(tToA.x, tToA.z))
      );
      turret.asset.setWarningCharge(0.96, tToA.length());
      turret.asset.update(0.016, 3.2);

      // 发射 3 发醒目的敌方高速红色发光能量弹斜穿雨夜空气，瞬间拉满实战交火张力！
      const dMuzzle = new THREE.Vector3();
      drone.asset.group.updateMatrixWorld(true);
      drone.asset.muzzlePoint.getWorldPosition(dMuzzle);
      const boltDir1 = droneAimPt.clone().sub(dMuzzle).normalize();
      combatJuice.spawnEnemyBolt(dMuzzle.clone().addScaledVector(boltDir1, 1.4), boltDir1, {
        speed: 28,
        colorHex: 0xff1e3a,
      });

      const tMuzzle = new THREE.Vector3();
      turret.asset.group.updateMatrixWorld(true);
      turret.asset.muzzleLeft.getWorldPosition(tMuzzle);
      const boltDir2 = turretAimPt.clone().sub(tMuzzle).normalize();
      combatJuice.spawnEnemyBolt(tMuzzle.clone().addScaledVector(boltDir2, 1.9), boltDir2, {
        speed: 32,
        colorHex: 0xff461a,
      });
      combatJuice.spawnEnemyBolt(tMuzzle.clone().addScaledVector(boltDir2, 3.6), boltDir2, {
        speed: 32,
        colorHex: 0xff2644,
      });

      // 玩家此时一枪命中干扰塔核心：触发完整枪口焰 + 曳光 + 抛壳 + 核心火花 + 红色暴击 Hitmarker！
      const coreHitPoint = jammer.spawnPos.clone().add(new THREE.Vector3(0, 1.82, 0.34));
      fireSingleShot({
        silentAudio: true,
        forcedHit: {
          distance: camera.position.distanceTo(coreHitPoint),
          point: coreHitPoint,
          normal: new THREE.Vector3(0, 0.1, 1).normalize(),
          entity: jammer,
          targetId: 'jammer',
          kind: 'weakpoint',
        },
        sparkCount: 44,
      });
      // 再补 2 枚空中翻滚抛壳，让开火瞬间更有连续扫射冲击力
      fpsRifle.ejectPort.getWorldPosition(tmpEjectPos);
      fpsRifle.group.getWorldQuaternion(tmpRifleQuat);
      combatJuice.spawnShellCasing(tmpEjectPos, tmpRifleQuat, { silent: true, rightSpeed: 1.4, upSpeed: 1.2 });
      combatJuice.stepSimulation(0.022, 3.22);
      combatJuice.triggerMuzzleFlash(1.18);
      combatJuice.setFrozen(true);

      hitmarkerKind = 'weakpoint';
      hitmarkerFrozen = true;
      hoveredTargetKind = 'weakpoint';
      crosshairSpread = 0.42;
      hud.triggerDamageIndicator(-0.65, 0.55);
      updateWeaponTransform(0.016, 3.22, false);

      hud.updateCombatHud(
        {
          ...ai.getHudStatus(),
          missionTime,
          playerPos,
          playerYaw,
          health,
          maxHealth: MAX_HEALTH,
          shieldRecharging: false,
          ammo,
          maxAmmo: MAX_AMMO,
          reloading: false,
          reloadProgress: 0,
          crosshairSpread,
          hoveredTargetKind,
          hitmarkerTimer: 0.2,
          hitmarkerKind,
          hitmarkerFrozen: true,
        },
        0
      );
      return stage4ShotSpecs[1];
    }

    if (idx === 2) {
      // stage4-2：信号干扰塔被摧毁的爆炸火花与冲击波定格
      mode = 'playing';
      showcaseFrozen = true;
      controls.enabled = false;
      fpsWeaponRig.visible = true;
      hud.setScreenMode('playing');

      playerPos.set(2.4, 0.0, 2.2);
      playerYaw = 0.20;
      playerPitch = 0.08;
      health = 92;
      ammo = 19;
      syncAmmoDisplay();
      missionTime = 52;
      camera.fov = 60;
      camera.updateProjectionMatrix();
      applyCameraFromPlayer();
      camera.updateMatrixWorld(true);

      // 引爆 1 号信号干扰塔并步进至火花瀑布、扰动冲击波与焦黑金属碎片最具张力的 0.16s 定格！
      const jammer1 = ai.jammers[0];
      ai.destroyJammer(jammer1, { silent: true, scale: 1.35 });
      combatJuice.spawnShockwave(jammer1.spawnPos.clone().add(new THREE.Vector3(0, 1.9, 0)), {
        startRadius: 1.0,
        endRadius: 6.2,
        maxAge: 0.42,
        horizontal: false,
        colorHex: 0xff7818,
      });
      for (let step = 0; step < 7; step += 1) {
        combatJuice.stepSimulation(0.023, 4.0 + step * 0.023);
      }
      combatJuice.setFrozen(true);

      hud.showToast('JAMMER-01（停机坪前区）已摧毁 // 1 / 3', 'amber', 4.0);
      updateWeaponTransform(0.016, 4.14, false);
      hud.updateCombatHud(
        {
          ...ai.getHudStatus(),
          missionTime,
          playerPos,
          playerYaw,
          health,
          maxHealth: MAX_HEALTH,
          shieldRecharging: false,
          ammo,
          maxAmmo: MAX_AMMO,
          reloading: false,
          reloadProgress: 0,
          crosshairSpread: 0.16,
          hoveredTargetKind: null,
          hitmarkerTimer: 0,
          hitmarkerKind: 'weakpoint',
          hitmarkerFrozen: false,
        },
        0
      );
      return stage4ShotSpecs[2];
    }

    if (idx === 3) {
      // stage4-3：高处视角俯瞰完整扩建后的立体天台关卡与 3 座干扰塔布局（干净全景无 HUD 遮挡）
      mode = 'debug';
      showcaseFrozen = true;
      controls.enabled = false;
      fpsWeaponRig.visible = false;
      hud.setScreenMode('clean');

      const ov = level.aerialOverviewPreset;
      camera.fov = ov.fov;
      camera.position.set(...ov.position);
      camera.lookAt(...ov.target);
      camera.updateProjectionMatrix();
      ai.update(0.016, 2.5, { playerEyePos: null, combatActive: false });
      return stage4ShotSpecs[3];
    }

    // stage4-4：摧毁 3/3 干扰塔后的任务胜利结算界面（背景全息巨塔恢复青蓝冲天信号脉冲）
    for (const j of ai.jammers) {
      j.hp = 0;
      j.destroyed = true;
      j.asset.setDestroyed(true);
      j.coreLight.intensity = 0;
      level.setJammerBeaconActive(j.id, false);
    }
    stage1.setTowerRestored(1.0, true);
    mode = 'victory';
    showcaseFrozen = true;
    controls.enabled = false;
    fpsWeaponRig.visible = false;

    camera.fov = 52;
    camera.position.set(2.4, 5.2, 13.5);
    camera.lookAt(0.4, 15.5, -52.0);
    camera.updateProjectionMatrix();

    hud.showVictoryStats({
      missionTime: 142,
      accuracy: 0.74,
      enemiesDestroyed: 6,
      enemiesTotal: ai.getTotalEnemyCount(),
      weakpointHits: 29,
    });
    return stage4ShotSpecs[4];
  }

  function getState() {
    return {
      mode,
      health: Math.round(health),
      maxHealth: MAX_HEALTH,
      ammo,
      maxAmmo: MAX_AMMO,
      reloading,
      missionTime: Number(missionTime.toFixed(1)),
      shotsFired,
      shotsHit,
      weakpointHits,
      playerPosition: [
        Number(playerPos.x.toFixed(2)),
        Number(playerPos.y.toFixed(2)),
        Number(playerPos.z.toFixed(2)),
      ],
      ...ai.getHudStatus(),
    };
  }

  function dispose() {
    window.removeEventListener('mousemove', onMouseMove);
    domElement.removeEventListener('mousedown', onMouseDown);
    domElement.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    document.removeEventListener('pointerlockchange', onPointerLockChange);
  }

  return {
    stage4ShotSpecs,
    enterBriefing,
    startMission,
    pauseMission,
    resumeMission,
    enterDebugView,
    exitDebugView,
    setSensitivity,
    fireSingleShot,
    startReload,
    onJammerDestroyed,
    onEnemyDestroyed,
    applyStage4Shot,
    getState,
    update,
    dispose,
  };
}
