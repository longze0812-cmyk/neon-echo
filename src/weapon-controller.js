import * as THREE from 'three';

const MAX_AMMO = 32;
const FIRE_INTERVAL = 0.102; // ~588 RPM，沉稳清脆有节奏感
const RELOAD_DURATION = 1.85;

/**
 * 轻量解析射线-竖直圆柱交点（绕 Y 轴，y in [yMin, yMax]）
 */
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
    if (t > 0.25) {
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

/**
 * 轻量解析射线-球体交点
 */
function intersectRaySphere(origin, dir, center, radius) {
  const oc = new THREE.Vector3().subVectors(origin, center);
  const b = oc.dot(dir);
  const c = oc.dot(oc) - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t <= 0.25) return null;
  const point = origin.clone().addScaledVector(dir, t);
  const normal = new THREE.Vector3().subVectors(point, center).normalize();
  return { distance: t, point, normal };
}

function easeOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return 1 - (1 - x) ** 3;
}

function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
}

/**
 * 阶段 3 脉冲步枪打击感与靶场控制器：
 * - 呼吸摆动 + 鼠标微移惯性跟随（无 Pointer Lock，不抢占顶部 HUD 操作）
 * - 左键单点/按住连射 + R 键/空仓自动换弹
 * - 后坐力弹簧回弹 + boltGroup 枪栓往复 + magazineGroup 换弹拔插 + 弹药屏实时跳字
 * - 停机坪三类英雄资产精准命中反馈（弱点暴击 vs 金属护甲跳弹）+ 动态准星 & Hitmarker
 * - 5 个阶段 3 确定性定格验收场景编排
 */
export function createWeaponController({
  camera,
  controls,
  domElement,
  stage2,
  combatJuice,
  audio,
  reticleEls,
}) {
  const { fpsRifle, signalJammer, patrolDrone, sentryTurret } = stage2.assets;
  const basePos = stage2.fpsBasePos.clone();
  const baseRot = stage2.fpsBaseRot.clone();
  const magRestPos = fpsRifle.magazineGroup.position.clone();
  const magRestRot = fpsRifle.magazineGroup.rotation.clone();

  stage2.setExternalFpsWeaponDriver(true);

  // 弹药与开火状态
  let ammo = MAX_AMMO;
  let fireCooldown = 0;
  let isTriggerHeld = false;
  let burstCounter = 0;
  let dryFireCooldown = 0;
  let autoReloadTimer = -1;

  // 换弹动画状态
  let reloading = false;
  let reloadTime = 0;
  let reloadStageFlags = { magOut: false, magIn: false, boltRack: false };
  let frozenReloadProgress = null;

  // 武器后坐力与枪栓弹簧状态
  let recoilZ = 0;
  let recoilVelZ = 0;
  let recoilPitch = 0;
  let recoilVelPitch = 0;
  let recoilYaw = 0;
  let recoilRoll = 0;
  let boltTravel = 0;
  let hitstopTimer = 0;

  // 鼠标微移瞄准与枪身惯性（仅在 FPS 靶场激活，绝不使用 Pointer Lock）
  let fpsRangeActive = false;
  let showcaseLocked = false; // 定格截图期间冻结交互输入漂移
  let aimBaseYaw = 0;
  let aimBasePitch = 0;
  const aimCamOrigin = new THREE.Vector3();
  let pointerNormX = 0;
  let pointerNormY = 0;
  let smoothAimYaw = 0;
  let smoothAimPitch = 0;
  let swayX = 0;
  let swayY = 0;
  let swayRoll = 0;
  let lastPointerNormX = 0;
  let lastPointerNormY = 0;

  // 动态准星扩张 & Hitmarker 状态
  let crosshairSpread = 0;
  let hitmarkerTimer = 0;
  let hitmarkerKind = 'armor'; // 'armor' | 'weakpoint'
  let hitmarkerFrozen = false;
  let hoveredTargetKind = null;

  // 自动连射演示队列（供 HUD FIRE 按钮与调试使用）
  let demoBurstRemaining = 0;
  let demoBurstTimer = 0;

  // 交互靶场内无人机周期性红线预警充能（仅视觉与预警音，严格不开火）
  let droneWarnCooldown = 5.5;
  let droneWarnActive = 0;

  // 复用临时向量
  const tmpRayOrigin = new THREE.Vector3();
  const tmpRayDir = new THREE.Vector3();
  const tmpMuzzlePos = new THREE.Vector3();
  const tmpEjectPos = new THREE.Vector3();
  const tmpRifleQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpDroneCenter = new THREE.Vector3();
  const tmpDroneEye = new THREE.Vector3();
  const tmpTurretHead = new THREE.Vector3();

  function syncAmmoDisplay() {
    fpsRifle.setAmmo(ammo, MAX_AMMO);
  }

  function setAmmoCount(val) {
    ammo = Math.max(0, Math.min(MAX_AMMO, Math.round(val)));
    syncAmmoDisplay();
  }

  function syncReticleDOM() {
    const root = reticleEls?.root;
    if (!root) return;

    root.classList.toggle('is-visible', fpsRangeActive);
    if (!fpsRangeActive) return;

    const gapPx = Math.round(8 + crosshairSpread * 24);
    root.style.setProperty('--reticle-gap', `${gapPx}px`);
    root.classList.toggle('is-target-weak', hoveredTargetKind === 'weakpoint');
    root.classList.toggle('is-target-armor', hoveredTargetKind === 'armor');
    root.classList.toggle('is-reloading', reloading || frozenReloadProgress !== null);

    const hm = reticleEls.hitmarker;
    if (hm) {
      const showHm = hitmarkerFrozen || hitmarkerTimer > 0.005;
      hm.classList.toggle('is-visible', showHm);
      hm.classList.toggle('is-weakpoint', hitmarkerKind === 'weakpoint');
      hm.classList.toggle('is-armor', hitmarkerKind === 'armor');
      if (showHm) {
        const ratio = hitmarkerFrozen ? 1.0 : Math.min(1, hitmarkerTimer / 0.19);
        const scale = hitmarkerKind === 'weakpoint' ? 0.92 + (1 - ratio) * 0.35 : 0.85 + (1 - ratio) * 0.25;
        hm.style.opacity = String(Math.min(1, ratio * 1.45));
        hm.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      } else {
        hm.style.opacity = '0';
        hm.style.transform = 'translate(-50%, -50%) scale(0.85)';
      }
    }

    if (reticleEls.statusLabel) {
      if (reloading || frozenReloadProgress !== null) {
        reticleEls.statusLabel.textContent = `RELOADING // ${String(ammo).padStart(2, '0')} / ${MAX_AMMO}`;
        reticleEls.statusLabel.classList.add('is-warn');
      } else if (ammo <= 8) {
        reticleEls.statusLabel.textContent = `LOW AMMO // ${String(ammo).padStart(2, '0')} / ${MAX_AMMO} [R]`;
        reticleEls.statusLabel.classList.add('is-warn');
      } else {
        reticleEls.statusLabel.textContent = '';
        reticleEls.statusLabel.classList.remove('is-warn');
      }
    }
  }

  /**
   * 同步 FPS 相机基准朝向（当切入 S2-0 或 S3 机位时调用）
   */
  function syncCameraBasisFromCurrent(enableRange) {
    fpsRangeActive = Boolean(enableRange);
    showcaseLocked = false;
    hitmarkerFrozen = false;
    frozenReloadProgress = null;
    combatJuice.setFrozen(false);
    patrolDrone.clearLockOverride();

    if (fpsRangeActive) {
      controls.enabled = false;
      aimCamOrigin.copy(camera.position);
      const lookDir = new THREE.Vector3();
      camera.getWorldDirection(lookDir);
      aimBaseYaw = Math.atan2(-lookDir.x, -lookDir.z);
      aimBasePitch = Math.asin(Math.max(-0.98, Math.min(0.98, lookDir.y)));
      pointerNormX = 0;
      pointerNormY = 0;
      smoothAimYaw = 0;
      smoothAimPitch = 0;
    } else {
      controls.enabled = true;
      isTriggerHeld = false;
      demoBurstRemaining = 0;
      patrolDrone.setWarningCharge(0);
    }
    syncReticleDOM();
  }

  /**
   * 射线检测靶场目标：精确区分干扰塔核心/无人机独眼/哨戒炮光电弱点 vs 金属护甲 vs 天台环境
   */
  function raycastRangeTargets(origin, dir) {
    let best = null;
    const consider = (hit, targetId, kind) => {
      if (!hit) return;
      if (!best || hit.distance < best.distance) {
        best = { ...hit, targetId, kind };
      }
    };

    // 1. 信号干扰塔（核心弱点圆柱 + 护甲鳍片与底座）
    const jx = signalJammer.group.position.x;
    const jz = signalJammer.group.position.z;
    const coreHit = intersectRayCylinder(origin, dir, jx, jz, 0.84, 2.70, 0.34);
    if (coreHit) {
      consider(coreHit, 'jammer', 'weakpoint');
    } else {
      const jammerArmor = intersectRayCylinder(origin, dir, jx, jz, 0.0, 3.65, 0.90);
      consider(jammerArmor, 'jammer', 'armor');
    }

    // 2. 悬浮巡逻无人机（实时读取悬停高度，正面独眼弱点 + 机体与涵道护甲）
    patrolDrone.bodyPivot.getWorldPosition(tmpDroneCenter);
    patrolDrone.eyeGroup.getWorldPosition(tmpDroneEye);
    const droneEyeHit = intersectRaySphere(origin, dir, tmpDroneEye, 0.25);
    if (droneEyeHit) {
      consider(droneEyeHit, 'drone', 'weakpoint');
    } else {
      const droneBodyHit = intersectRaySphere(origin, dir, tmpDroneCenter, 0.64);
      consider(droneBodyHit, 'drone', 'armor');
    }

    // 3. 自动哨戒炮（顶部光电追踪头弱点 + 炮塔/三脚底座护甲）
    sentryTurret.pitchGroup.getWorldPosition(tmpTurretHead);
    tmpTurretHead.y += 0.22;
    const turretOpticHit = intersectRaySphere(origin, dir, tmpTurretHead, 0.25);
    if (turretOpticHit) {
      consider(turretOpticHit, 'turret', 'weakpoint');
    } else {
      const tx = sentryTurret.group.position.x;
      const tz = sentryTurret.group.position.z;
      const turretBody = intersectRayCylinder(origin, dir, tx, tz, 0.0, 1.52, 0.68);
      consider(turretBody, 'turret', 'armor');
    }

    // 4. 兜底：天台湿滑地面 y=0 或 38m 远处空气点
    if (!best) {
      if (dir.y < -0.02) {
        const tGround = -origin.y / dir.y;
        if (tGround > 0.4 && tGround < 42) {
          best = {
            distance: tGround,
            point: origin.clone().addScaledVector(dir, tGround),
            normal: new THREE.Vector3(0, 1, 0),
            targetId: 'ground',
            kind: 'env',
          };
        }
      }
      if (!best) {
        best = {
          distance: 32,
          point: origin.clone().addScaledVector(dir, 32),
          normal: dir.clone().negate(),
          targetId: 'sky',
          kind: 'env',
        };
      }
    }

    return best;
  }

  /**
   * 执行单发脉冲步枪射击（完整串联音效、后坐力、枪栓、枪口焰、抛壳、曳光、火花、受击闪白与 Hitmarker）
   */
  function fireSingleShot(options = {}) {
    const {
      silentAudio = false,
      forcedHit = null,
      shellOpts = {},
      sparkCount = null,
      consumeAmmo = true,
    } = options;

    if (reloading && !options.ignoreReload) return false;

    if (ammo <= 0) {
      if (dryFireCooldown <= 0 && !silentAudio) {
        audio.playDryFire();
        dryFireCooldown = 0.22;
        if (autoReloadTimer < 0) autoReloadTimer = 0.24;
      }
      return false;
    }

    if (consumeAmmo) {
      ammo = Math.max(0, ammo - 1);
      syncAmmoDisplay();
    }
    fireCooldown = FIRE_INTERVAL;
    burstCounter += 1;

    // 1. 强打击感后坐力冲量 + 枪栓高速后抽
    recoilVelZ += 0.56;
    recoilZ = Math.min(0.056, recoilZ + 0.024);
    recoilVelPitch += 1.05;
    recoilPitch = Math.min(0.11, recoilPitch + 0.036);
    recoilYaw += (Math.random() - 0.5) * 0.014;
    recoilRoll += (Math.random() > 0.5 ? 1 : -1) * (0.016 + Math.random() * 0.014);
    boltTravel = 1.0;

    // 动态准星外扩
    crosshairSpread = Math.min(1.0, crosshairSpread + 0.34);

    // 2. 更新矩阵读取精准世界挂点（muzzlePoint / ejectPort）
    camera.updateMatrixWorld(true);
    fpsRifle.muzzlePoint.getWorldPosition(tmpMuzzlePos);
    fpsRifle.ejectPort.getWorldPosition(tmpEjectPos);
    fpsRifle.group.getWorldQuaternion(tmpRifleQuat);

    // 3. 射线判定弹着点
    let hit = forcedHit;
    if (!hit) {
      tmpRayOrigin.copy(camera.position);
      camera.getWorldDirection(tmpRayDir);
      // 极轻微连射散布（首枪绝对精准，连射后微散）
      const spreadAngle = Math.min(0.014, Math.max(0, burstCounter - 1) * 0.0022);
      if (spreadAngle > 0.0001) {
        tmpRayDir.x += (Math.random() - 0.5) * spreadAngle;
        tmpRayDir.y += (Math.random() - 0.5) * spreadAngle;
        tmpRayDir.normalize();
      }
      hit = raycastRangeTargets(tmpRayOrigin, tmpRayDir);
    }

    const isWeak = hit.kind === 'weakpoint';
    const isArmor = hit.kind === 'armor';

    // 4. 触发全部视觉打击感特效池
    combatJuice.triggerMuzzleFlash(isWeak ? 1.15 : 1.0);
    combatJuice.spawnShellCasing(tmpEjectPos, tmpRifleQuat, {
      silent: silentAudio,
      ...shellOpts,
    });
    combatJuice.spawnTracer(tmpMuzzlePos, hit.point, isWeak);
    combatJuice.spawnSmoke(tmpMuzzlePos, 1, {
      startScale: 0.24,
      endScale: 0.92,
      maxAge: 0.95,
      colorHex: 0x82c8e2,
    });

    if (hit.targetId !== 'sky') {
      const count = sparkCount ?? (isWeak ? 38 : isArmor ? 28 : 16);
      combatJuice.spawnImpactSparks(hit.point, hit.normal, hit.kind, count);
      combatJuice.spawnSmoke(hit.point, isWeak ? 3 : 2, {
        startScale: 0.36,
        endScale: 1.55,
        maxAge: 1.35,
        colorHex: isWeak ? 0x8ad6ec : 0x8899aa,
      });
    }

    // 5. 受击反馈、微顿帧、屏幕震动、Hitmarker 与分层音效
    if (isWeak || isArmor) {
      combatJuice.triggerTargetHitFeedback(hit.targetId, hit.point, isWeak);
      hitmarkerKind = isWeak ? 'weakpoint' : 'armor';
      hitmarkerTimer = isWeak ? 0.22 : 0.16;
      if (isWeak) {
        hitstopTimer = 0.018;
      }
    }

    combatJuice.addScreenShake(isWeak ? 0.016 : 0.010);

    if (!silentAudio) {
      audio.playGunshot(burstCounter, false);
      if (isWeak) {
        audio.playHitWeakpoint();
      } else if (isArmor) {
        audio.playHitArmor();
      }
    }

    // 打空后延迟一小拍自动启动战术换弹
    if (ammo === 0 && !options.disableAutoReload) {
      autoReloadTimer = 0.32;
    }

    syncReticleDOM();
    return true;
  }

  function startReload(options = {}) {
    if (reloading && !options.force) return false;
    if (ammo >= MAX_AMMO && !options.force) return false;

    reloading = true;
    reloadTime = 0;
    autoReloadTimer = -1;
    frozenReloadProgress = null;
    reloadStageFlags = { magOut: false, magIn: false, boltRack: false };
    syncReticleDOM();
    return true;
  }

  function triggerDemoBurst(shots = 5) {
    if (!fpsRangeActive) return false;
    showcaseLocked = false;
    hitmarkerFrozen = false;
    frozenReloadProgress = null;
    combatJuice.setFrozen(false);
    if (ammo < shots) {
      setAmmoCount(MAX_AMMO);
    }
    demoBurstRemaining = Math.max(1, shots);
    demoBurstTimer = 0;
    return true;
  }

  /**
   * 按归一化进度 p ∈ [0, 1] 计算战术换弹动画位姿（枪身微倾不挡视野 + magazineGroup 清晰拔插 + boltGroup 拉栓）
   */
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
      // 阶段 A：优雅抬升并向右轻翻倾枪——把底部弹匣井与半拔出弹匣送入右下黄金视野，同时让出中心视野且不刺眼反光
      const t = easeInOutCubic(p / 0.22);
      tilt = t;
      liftY = t * 0.064;
      shiftX = t * 0.018;
      shiftZ = -t * 0.022;
    } else if (p < 0.56) {
      // 阶段 B：拔出旧弹匣（在 p=0.40 处弹匣上沿仍紧贴弹匣井口下沿抽出约 9cm，毫无悬空断节感！）
      tilt = 1.0;
      liftY = 0.064;
      shiftX = 0.018;
      shiftZ = -0.022;
      const t = (p - 0.22) / 0.34;
      const e = easeInOutCubic(t);
      magDrop = e * 0.145;
      magTilt = e * 0.14;
      magSlideX = -e * 0.008;
    } else if (p < 0.78) {
      // 阶段 C：新弹匣迅速拍入到位（带清脆向上拍击回震）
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
      // 阶段 D：拉动枪栓上膛 + 枪身平稳回位
      const t = (p - 0.78) / 0.22;
      const ret = 1 - easeInOutCubic(t);
      tilt = 0.75 * ret;
      liftY = 0.064 * ret;
      shiftX = 0.0135 * ret;
      shiftZ = -0.0165 * ret;
      boltPull = t < 0.55 ? Math.sin((t / 0.55) * Math.PI) : 0;
    }

    // 倾枪角度：绕 -Z 顺时针外倾（roll -0.44 rad），枪顶优雅偏右不挡视野，
    // 左侧 04/32 警告红 OLED 屏避开强镜面高光清晰可读，下方弹匣正从弹匣井顺滑抽出！
    outPos.x += shiftX;
    outPos.y += liftY;
    outPos.z += shiftZ;
    outRot.x += tilt * 0.16;
    outRot.y -= tilt * 0.06;
    outRot.z -= tilt * 0.44;

    // 弹匣沿弹匣井倾斜轴顺畅向下滑出（与井口自然衔接，无悬空漂浮感）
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

  function updateWeaponTransform(dt, elapsed) {
    if (!stage2.fpsWeaponRig.visible) return;

    // 弹簧阻尼更新后坐力（微顿帧时冻结一瞬间强化击中顿挫感）
    const springDt = hitstopTimer > 0 ? dt * 0.15 : dt;
    if (hitstopTimer > 0) hitstopTimer = Math.max(0, hitstopTimer - dt);

    // Z 轴后坐力二阶阻尼弹簧
    const kZ = 210;
    const cZ = 22;
    const accZ = -kZ * recoilZ - cZ * recoilVelZ;
    recoilVelZ += accZ * springDt;
    recoilZ = Math.max(-0.008, Math.min(0.068, recoilZ + recoilVelZ * springDt));

    // Pitch 枪口上跳弹簧
    const kP = 195;
    const cP = 21;
    const accP = -kP * recoilPitch - cP * recoilVelPitch;
    recoilVelPitch += accP * springDt;
    recoilPitch = Math.max(-0.02, Math.min(0.14, recoilPitch + recoilVelPitch * springDt));

    const decayRot = Math.exp(-springDt * 15.0);
    recoilYaw *= decayRot;
    recoilRoll *= decayRot;

    // 枪栓高速往复抽动回弹
    if (boltTravel > 0) {
      boltTravel = Math.max(0, boltTravel - springDt * 15.5);
    }

    // 呼吸 8 字形 Lissajous 摆动
    const breathX = Math.sin(elapsed * 1.45) * 0.0024;
    const breathY = Math.sin(elapsed * 2.90) * 0.0020;
    const breathPitch = Math.sin(elapsed * 2.90) * 0.0026;
    const breathYaw = Math.cos(elapsed * 1.45) * 0.0025;

    // 枪身瞄准延迟惯性
    const swayDecay = Math.exp(-dt * 9.5);
    swayX *= swayDecay;
    swayY *= swayDecay;
    swayRoll *= swayDecay;

    const pos = basePos.clone();
    const rot = baseRot.clone();

    pos.x += breathX + swayX;
    pos.y += breathY + swayY - recoilZ * 0.12;
    pos.z += recoilZ;

    rot.x += breathPitch + recoilPitch;
    rot.y += breathYaw + recoilYaw;
    rot.z += swayRoll + recoilRoll;

    // 默认复位弹匣与枪栓
    fpsRifle.magazineGroup.position.copy(magRestPos);
    fpsRifle.magazineGroup.rotation.copy(magRestRot);
    fpsRifle.boltGroup.position.z = boltTravel * 0.058;

    // 换弹曲线驱动（实时或定格）
    if (frozenReloadProgress !== null) {
      applyReloadPose(frozenReloadProgress, pos, rot);
    } else if (reloading) {
      reloadTime += dt;
      const p = Math.min(1, reloadTime / RELOAD_DURATION);

      if (p >= 0.18 && !reloadStageFlags.magOut) {
        reloadStageFlags.magOut = true;
        audio.playMagOut();
      }
      if (p >= 0.68 && !reloadStageFlags.magIn) {
        reloadStageFlags.magIn = true;
        audio.playMagIn();
        setAmmoCount(MAX_AMMO);
        combatJuice.addScreenShake(0.006);
      }
      if (p >= 0.80 && !reloadStageFlags.boltRack) {
        reloadStageFlags.boltRack = true;
        audio.playBoltRack();
      }

      applyReloadPose(p, pos, rot);

      if (p >= 1) {
        reloading = false;
        reloadTime = 0;
        syncReticleDOM();
      }
    }

    fpsRifle.group.position.copy(pos);
    fpsRifle.group.rotation.copy(rot);
  }

  function update(dt, elapsed) {
    if (fireCooldown > 0) fireCooldown = Math.max(0, fireCooldown - dt);
    if (dryFireCooldown > 0) dryFireCooldown = Math.max(0, dryFireCooldown - dt);

    if (autoReloadTimer > 0) {
      autoReloadTimer -= dt;
      if (autoReloadTimer <= 0) {
        autoReloadTimer = -1;
        if (!reloading && ammo === 0) startReload();
      }
    }

    // 准星收缩与 Hitmarker 淡出
    if (!showcaseLocked) {
      crosshairSpread = Math.max(0, crosshairSpread - dt * 2.8);
      if (hitmarkerTimer > 0) {
        hitmarkerTimer = Math.max(0, hitmarkerTimer - dt);
      }
    }

    // FPS 靶场微移视角 + 屏幕震动叠加
    if (fpsRangeActive && !showcaseLocked) {
      const targetYaw = -pointerNormX * 0.42; // ±24° 覆盖停机坪全宽三目标
      const targetPitch = -pointerNormY * 0.24; // ±14° 覆盖无人机与地面
      const lerpAlpha = 1 - Math.exp(-dt * 11.0);
      smoothAimYaw += (targetYaw - smoothAimYaw) * lerpAlpha;
      smoothAimPitch += (targetPitch - smoothAimPitch) * lerpAlpha;

      const shake = combatJuice.getScreenShakeOffset();
      camera.position.copy(aimCamOrigin);
      tmpEuler.set(
        aimBasePitch + smoothAimPitch + shake.y * 0.85,
        aimBaseYaw + smoothAimYaw + shake.x * 0.85,
        shake.x * 0.35,
        'YXZ'
      );
      camera.quaternion.setFromEuler(tmpEuler);

      // 实时检测准星当前悬停目标，给动态准星微微高亮反馈
      camera.getWorldDirection(tmpRayDir);
      const hover = raycastRangeTargets(camera.position, tmpRayDir);
      hoveredTargetKind = hover && (hover.kind === 'weakpoint' || hover.kind === 'armor') ? hover.kind : null;

      // 无人机在靶场内偶发红线预警充能演示（仅提示音+激光加亮，不开火）
      if (droneWarnActive > 0) {
        droneWarnActive = Math.max(0, droneWarnActive - dt);
        const charge = Math.sin((droneWarnActive / 0.85) * Math.PI);
        patrolDrone.setWarningCharge(charge);
      } else {
        droneWarnCooldown -= dt;
        if (droneWarnCooldown <= 0) {
          droneWarnCooldown = 7.5 + Math.random() * 4.0;
          droneWarnActive = 0.85;
          patrolDrone.setWarningCharge(0.35);
          audio.playWarningCharge(0.75);
        }
      }

      // 处理自动连射演示队列
      if (demoBurstRemaining > 0) {
        demoBurstTimer -= dt;
        if (demoBurstTimer <= 0 && !reloading) {
          fireSingleShot();
          demoBurstRemaining -= 1;
          demoBurstTimer = FIRE_INTERVAL;
        }
      } else if (isTriggerHeld && fireCooldown <= 0 && !reloading) {
        fireSingleShot();
      } else if (!isTriggerHeld && fireCooldown <= 0) {
        burstCounter = 0;
      }
    }

    updateWeaponTransform(dt, elapsed);
    syncReticleDOM();
  }

  // =========================================================================
  // 鼠标与键盘事件监听（无 Pointer Lock，不干扰顶部 HUD 按钮点击）
  // =========================================================================
  function isTargetCanvas(ev) {
    return ev.target === domElement;
  }

  const onPointerMove = (ev) => {
    if (!fpsRangeActive || showcaseLocked) return;
    const rect = domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((ev.clientY - rect.top) / rect.height) * 2 - 1;
    pointerNormX = Math.max(-1, Math.min(1, nx));
    pointerNormY = Math.max(-1, Math.min(1, ny));

    const dx = pointerNormX - lastPointerNormX;
    const dy = pointerNormY - lastPointerNormY;
    lastPointerNormX = pointerNormX;
    lastPointerNormY = pointerNormY;

    swayX = Math.max(-0.022, Math.min(0.022, swayX - dx * 0.048));
    swayY = Math.max(-0.018, Math.min(0.018, swayY + dy * 0.036));
    swayRoll = Math.max(-0.045, Math.min(0.045, swayRoll - dx * 0.14));
  };

  const onPointerDown = (ev) => {
    if (!fpsRangeActive || ev.button !== 0 || !isTargetCanvas(ev)) return;
    audio.unlock();
    if (showcaseLocked) {
      // 用户主动点击即从定格展示无缝切回可玩靶场
      showcaseLocked = false;
      hitmarkerFrozen = false;
      frozenReloadProgress = null;
      combatJuice.setFrozen(false);
      patrolDrone.clearLockOverride();
    }
    isTriggerHeld = true;
    burstCounter = 0;
    if (fireCooldown <= 0) {
      fireSingleShot();
    }
  };

  const onPointerUp = (ev) => {
    if (ev.button === 0) {
      isTriggerHeld = false;
      burstCounter = 0;
    }
  };

  const onKeyDown = (ev) => {
    if (!fpsRangeActive) return;
    if (ev.key === 'r' || ev.key === 'R') {
      audio.unlock();
      if (showcaseLocked) {
        showcaseLocked = false;
        hitmarkerFrozen = false;
        frozenReloadProgress = null;
        combatJuice.setFrozen(false);
      }
      startReload();
    }
  };

  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKeyDown);

  // =========================================================================
  // 阶段 3 确定性定格验收机位编排器（S3-0 ~ S3-4）
  // 精准定格每个打击感高光瞬间，确保自动截图每次 100% 稳定可复现
  // =========================================================================
  const stage3ShowcaseSpecs = [
    {
      index: 0,
      id: 's3-0',
      name: 'S3-0 开火高光定格（枪口焰 + 枪栓后座 + 曳光 + 抛壳）',
      position: [1.55, 1.72, 4.35],
      target: [-0.28, 2.02, -4.8],
      fov: 56,
    },
    {
      index: 1,
      id: 's3-1',
      name: 'S3-1 命中信号干扰塔核心（火花爆发 + 核心闪白 + 红色 Hitmarker）',
      position: [1.22, 1.78, 2.55],
      target: [0.35, 1.76, -3.55],
      fov: 50,
    },
    {
      index: 2,
      id: 's3-2',
      name: 'S3-2 无人机红线预警充能 + 受击火花特写',
      position: [-0.15, 2.08, 1.28],
      target: [-2.08, 2.04, -1.60],
      fov: 46,
    },
    {
      index: 3,
      id: 's3-3',
      name: 'S3-3 战术换弹动作定格（倾枪 + 拔出弹匣 + 04/32 警告红屏）',
      position: [1.55, 1.72, 4.35],
      target: [-0.25, 2.35, -5.8],
      fov: 56,
    },
    {
      index: 4,
      id: 's3-4',
      name: 'S3-4 连射 10 发后的战场残留与粒子池性能检验',
      position: [1.26, 1.38, 3.85],
      target: [0.22, 0.58, -1.65],
      fov: 56,
    },
  ];

  function setupFpsCamera(spec) {
    stage2.configureRigForPreset({ id: spec.id, isFps: true });
    camera.fov = spec.fov;
    camera.position.set(...spec.position);
    camera.lookAt(...spec.target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    fpsRangeActive = true;
    controls.enabled = false;
    aimCamOrigin.copy(camera.position);
    const lookDir = new THREE.Vector3();
    camera.getWorldDirection(lookDir);
    aimBaseYaw = Math.atan2(-lookDir.x, -lookDir.z);
    aimBasePitch = Math.asin(Math.max(-0.98, Math.min(0.98, lookDir.y)));
    smoothAimYaw = 0;
    smoothAimPitch = 0;
    pointerNormX = 0;
    pointerNormY = 0;
  }

  function resetAllWeaponDynamics() {
    recoilZ = 0;
    recoilVelZ = 0;
    recoilPitch = 0;
    recoilVelPitch = 0;
    recoilYaw = 0;
    recoilRoll = 0;
    boltTravel = 0;
    hitstopTimer = 0;
    swayX = 0;
    swayY = 0;
    swayRoll = 0;
    reloading = false;
    reloadTime = 0;
    frozenReloadProgress = null;
    autoReloadTimer = -1;
    demoBurstRemaining = 0;
    isTriggerHeld = false;
    crosshairSpread = 0;
    hitmarkerTimer = 0;
    hitmarkerFrozen = false;
    hoveredTargetKind = null;
    patrolDrone.clearLockOverride();
    patrolDrone.setWarningCharge(0);
    signalJammer.setHitFlashImmediate(0);
    combatJuice.clearAll();
    combatJuice.setFrozen(false);
  }

  function applyStage3Showcase(slotIndex) {
    const idx = Math.max(0, Math.min(stage3ShowcaseSpecs.length - 1, Number(slotIndex) || 0));
    const spec = stage3ShowcaseSpecs[idx];

    resetAllWeaponDynamics();
    setupFpsCamera(spec);
    showcaseLocked = true;

    const simElapsed = 2.4;

    if (idx === 0) {
      // S3-0：开火高光定格 —— 前两发已抛壳在右上空中弧线，第三发定格于开火高光瞬间（清晰星芒枪口焰 + 瞬态青光照枪身 + 枪栓后座 + 曳光 + 抛壳）
      setAmmoCount(32);
      updateWeaponTransform(0.016, simElapsed);
      camera.updateMatrixWorld(true);

      const farTarget = new THREE.Vector3(-0.95, 2.08, -7.8);
      const farHit = {
        distance: camera.position.distanceTo(farTarget),
        point: farTarget,
        normal: new THREE.Vector3(0, 0, 1),
        targetId: 'sky',
        kind: 'env',
      };

      // 连续开 2 发并推进物理，让前 2 枚精致黄铜弹壳自然飞旋在右前方中景空中
      fireSingleShot({
        silentAudio: true,
        forcedHit: farHit,
        shellOpts: { rightSpeed: 0.72, upSpeed: 1.24, backSpeed: -0.65 },
        sparkCount: 0,
      });
      for (let s = 0; s < 8; s += 1) {
        combatJuice.stepSimulation(0.016, simElapsed + s * 0.016);
        updateWeaponTransform(0.016, simElapsed + s * 0.016);
      }

      fireSingleShot({
        silentAudio: true,
        forcedHit: farHit,
        shellOpts: { rightSpeed: 0.54, upSpeed: 1.05, backSpeed: -0.45 },
        sparkCount: 0,
      });
      for (let s = 0; s < 5; s += 1) {
        combatJuice.stepSimulation(0.016, simElapsed + 0.13 + s * 0.016);
        updateWeaponTransform(0.016, simElapsed + 0.13 + s * 0.016);
      }

      // 第 3 发主高光定格：枪口锐利十字/制退器侧焰 + 枪栓后抽到位 + 锋利脉冲曳光贯通 + 第 3 枚弹壳刚离口
      fireSingleShot({
        silentAudio: true,
        forcedHit: farHit,
        shellOpts: { rightSpeed: 0.42, upSpeed: 0.85, backSpeed: -0.25 },
        sparkCount: 0,
      });
      recoilZ = 0.036;
      recoilPitch = 0.048;
      boltTravel = 0.94;
      updateWeaponTransform(0.008, simElapsed + 0.22);
      combatJuice.stepSimulation(0.014, simElapsed + 0.22);
      combatJuice.triggerMuzzleFlash(1.05);
      crosshairSpread = 0.65;
      hitmarkerFrozen = false;
      hitmarkerTimer = 0;
      combatJuice.setFrozen(true);
    } else if (idx === 1) {
      // S3-1：准星锁定信号干扰塔能量核心并命中瞬间（锐利金青火花飞丝爆发 + 核心过载闪白 + 红色 Hitmarker，绝不洗白整座塔）
      setAmmoCount(27);
      updateWeaponTransform(0.016, simElapsed);
      camera.updateMatrixWorld(true);

      const corePoint = new THREE.Vector3(0.35, 1.76, -3.22);
      const coreNormal = new THREE.Vector3(0.22, 0.06, 0.97).normalize();
      fireSingleShot({
        silentAudio: true,
        forcedHit: {
          distance: camera.position.distanceTo(corePoint),
          point: corePoint,
          normal: coreNormal,
          targetId: 'jammer',
          kind: 'weakpoint',
        },
        sparkCount: 64,
      });

      // 推进 40ms 让放射状高能火花充分舒展成凌厉长飞丝！
      for (let s = 0; s < 3; s += 1) {
        combatJuice.stepSimulation(0.014, simElapsed + s * 0.014);
        updateWeaponTransform(0.014, simElapsed + s * 0.014);
      }
      signalJammer.setHitFlashImmediate(0.88);
      combatJuice.triggerTargetHitFeedback('jammer', corePoint, true);
      combatJuice.triggerMuzzleFlash(0.45);
      crosshairSpread = 0.78;
      hoveredTargetKind = 'weakpoint';
      hitmarkerKind = 'weakpoint';
      hitmarkerFrozen = true;
      combatJuice.setFrozen(true);
    } else if (idx === 2) {
      // S3-2：悬浮巡逻无人机红线预警充能 + 受击火花特写（保留正面独眼与装甲细节，猩红激光与左颊炸裂火花完美分明！）
      setAmmoCount(21);
      patrolDrone.setWarningCharge(0.95, { scanYaw: 0.14, laserPitch: 0.24 });
      patrolDrone.update(0.016, simElapsed);
      updateWeaponTransform(0.016, simElapsed);
      camera.updateMatrixWorld(true);

      patrolDrone.eyeGroup.getWorldPosition(tmpDroneEye);
      // 命中点落在无人机左前护颊与左涵道连接处，彻底敞开正面猩红独眼与激光发射口！
      const hitPt = tmpDroneEye.clone().add(new THREE.Vector3(-0.24, 0.04, 0.04));
      const hitNorm = new THREE.Vector3(0.25, 0.18, 0.95).normalize();

      fireSingleShot({
        silentAudio: true,
        forcedHit: {
          distance: camera.position.distanceTo(hitPt),
          point: hitPt,
          normal: hitNorm,
          targetId: 'drone',
          kind: 'weakpoint',
        },
        sparkCount: 54,
      });
      for (let s = 0; s < 3; s += 1) {
        combatJuice.stepSimulation(0.014, simElapsed + s * 0.014);
        patrolDrone.update(0.014, simElapsed + s * 0.014);
        updateWeaponTransform(0.014, simElapsed + s * 0.014);
      }
      combatJuice.triggerTargetHitFeedback('drone', hitPt, true);
      patrolDrone.setWarningCharge(0.95, { scanYaw: 0.14, laserPitch: 0.24 });
      crosshairSpread = 0.62;
      hoveredTargetKind = 'weakpoint';
      hitmarkerKind = 'weakpoint';
      hitmarkerFrozen = true;
      combatJuice.setFrozen(true);
    } else if (idx === 3) {
      // S3-3：战术换弹动作定格（枪身优雅抬升微倾 + 弹匣紧贴弹匣井清晰半抽出 + 04 / 32 警告红屏清澈无眩光！）
      setAmmoCount(4);
      frozenReloadProgress = 0.37;
      updateWeaponTransform(0.016, simElapsed);
      camera.updateMatrixWorld(true);

      fpsRifle.muzzlePoint.getWorldPosition(tmpMuzzlePos);
      combatJuice.spawnSmoke(tmpMuzzlePos, 3, {
        startScale: 0.24,
        endScale: 0.68,
        maxAge: 1.25,
        colorHex: 0x8ccce4,
      });
      combatJuice.stepSimulation(0.20, simElapsed);
      crosshairSpread = 0.12;
      hitmarkerFrozen = false;
      hitmarkerTimer = 0;
      combatJuice.setFrozen(true);
    } else if (idx === 4) {
      // S3-4：真实模拟连射 10 发后，湿滑停机坪前中景清晰散落 10 枚暖金金属弹壳 + 淡青硝烟飘散 + 步枪回正待机！
      setAmmoCount(32);
      updateWeaponTransform(0.016, simElapsed);
      camera.updateMatrixWorld(true);

      let t = simElapsed;
      for (let shot = 0; shot < 10; shot += 1) {
        const jitterX = ((shot % 3) - 1) * 0.14;
        const targetPt = new THREE.Vector3(0.35 + jitterX, 1.55 + (shot % 2) * 0.28, -3.22);
        const hitNorm = new THREE.Vector3(0.2, 0.1, 0.97).normalize();
        // 计算精确落点分布：让 10 枚弹壳弧线弹跳落在镜头正前方 1.4~2.5m 的清晰停机坪湿滑地面视野中！
        const spreadCol = (shot % 5) - 2;
        const spreadRow = Math.floor(shot / 5);
        fireSingleShot({
          silentAudio: true,
          forcedHit: {
            distance: camera.position.distanceTo(targetPt),
            point: targetPt,
            normal: hitNorm,
            targetId: 'jammer',
            kind: shot % 2 === 0 ? 'weakpoint' : 'armor',
          },
          shellOpts: {
            rightSpeed: -0.92 + spreadCol * 0.24 + spreadRow * 0.12,
            upSpeed: 0.55 + (shot % 3) * 0.16,
            backSpeed: -1.45 - spreadRow * 0.58 - (shot % 3) * 0.18,
            maxAge: 14.0,
          },
          sparkCount: 22,
        });
        for (let step = 0; step < 6; step += 1) {
          t += 0.0175;
          combatJuice.stepSimulation(0.0175, t);
          updateWeaponTransform(0.0175, t);
          signalJammer.update(0.0175, t);
        }
      }

      // 推进 0.52s 让前 8 枚弹壳稳落停机坪湿滑地面、后 2 枚刚弹跳收尾，同时火花自然燃尽、硝烟缭绕
      for (let step = 0; step < 30; step += 1) {
        t += 0.0175;
        combatJuice.stepSimulation(0.0175, t);
        updateWeaponTransform(0.0175, t);
        signalJammer.update(0.0175, t);
      }

      fpsRifle.muzzlePoint.getWorldPosition(tmpMuzzlePos);
      combatJuice.spawnSmoke(tmpMuzzlePos, 3, {
        startScale: 0.24,
        endScale: 0.92,
        maxAge: 1.5,
        colorHex: 0x8ccbe2,
      });
      combatJuice.spawnSmoke(new THREE.Vector3(0.35, 1.72, -3.10), 4, {
        startScale: 0.48,
        endScale: 1.65,
        maxAge: 1.6,
        colorHex: 0x8ec4dc,
      });
      combatJuice.stepSimulation(0.24, t + 0.24);

      crosshairSpread = 0.06;
      hitmarkerFrozen = false;
      hitmarkerTimer = 0;
      combatJuice.setFrozen(true);
    }

    syncReticleDOM();
    return {
      slot: idx,
      id: spec.id,
      name: spec.name,
      ammo,
      poolStats: combatJuice.getPoolStats(),
    };
  }

  return {
    stage3ShowcaseSpecs,
    syncCameraBasisFromCurrent,
    fireSingleShot,
    startReload,
    triggerDemoBurst,
    setAmmoCount,
    applyStage3Showcase,
    update,
    getState() {
      return {
        ammo,
        maxAmmo: MAX_AMMO,
        reloading,
        fpsRangeActive,
        showcaseLocked,
        poolStats: combatJuice.getPoolStats(),
      };
    },
    dispose() {
      domElement.removeEventListener('pointermove', onPointerMove);
      domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
    },
  };
}
