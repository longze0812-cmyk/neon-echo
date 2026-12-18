import * as THREE from 'three';
import {
  PartCollector,
  createHeroMaterials,
  createStencilDecalTexture,
} from './assets/asset-kit.js';
import { createPulseRifle } from './assets/pulse-rifle.js';
import { createPatrolDrone } from './assets/patrol-drone.js';
import { createSentryTurret } from './assets/sentry-turret.js';
import { createSignalJammer } from './assets/signal-jammer.js';

/**
 * 构建脉冲步枪专用天台战术军械展台（深钢防滑工作台面 + 纤细边框导光灯带 + 精密 V 型磁吸钛银步枪托架）
 */
function createWeaponDisplayStand(materials) {
  const standGroup = new THREE.Group();
  standGroup.name = 'WeaponDisplayWorkbench';

  const col = new PartCollector();
  // 重型斜角暗钢展台基座与承重箱体（严格贴地 y=0）
  col.addBox('gunmetal', 1.32, 0.08, 0.64, { pos: [0, 0.04, 0], bevel: 0.012, uvScale: 2.0 });
  col.addBox('armorSlate', 1.18, 0.72, 0.48, { pos: [0, 0.44, 0], bevel: 0.016, uvScale: 1.8 });
  col.addBox('ribbedSteel', 1.04, 0.48, 0.52, { pos: [0, 0.44, 0], bevel: 0.010, uvScale: 2.6 });

  // 顶层暗钢工作台面 + 防滑碳黑军械垫（杜绝整块白青过曝灯箱洗白枪身！）
  col.addBox('gunmetal', 1.42, 0.085, 0.68, { pos: [0, 0.84, 0], bevel: 0.014, uvScale: 2.0 });
  col.addBox('polymerDark', 1.16, 0.018, 0.46, { pos: [0, 0.888, 0], bevel: 0.004, uvScale: 3.5 });
  col.addBox('hazardStripe', 1.24, 0.040, 0.022, { pos: [0, 0.84, 0.342], bevel: 0.004, uvScale: 3.0 });
  col.addBox('hazardStripe', 1.24, 0.040, 0.022, { pos: [0, 0.84, -0.342], bevel: 0.004, uvScale: 3.0 });

  // 纤细克制边缘导光细线（高级赛博工业灯箱线条，绝不泛白糊片）
  col.addBox('emissiveCyan', 1.18, 0.008, 0.012, { pos: [0, 0.892, 0.242], bevel: 0.001 });
  col.addBox('emissiveCyan', 1.18, 0.008, 0.012, { pos: [0, 0.892, -0.242], bevel: 0.001 });
  col.addBox('emissiveAmber', 0.014, 0.010, 0.49, { pos: [-0.60, 0.892, 0], bevel: 0.001 });
  col.addBox('emissiveAmber', 0.014, 0.010, 0.49, { pos: [0.60, 0.892, 0], bevel: 0.001 });

  // 纤细 CNC 钛银 V 型步枪展示支架（精准错开下挂手电与手枪握把，零穿帮、零笨重块感！）
  // 步枪中心在展台局部 x = +0.08, y = 1.155, 枪口朝 -X：
  // 1) 前支座 x = -0.105（精准托住护木后段下导轨，位于下挂手电后方 4cm，完全不穿模！）
  col.addBox('gunmetal', 0.055, 0.018, 0.14, { pos: [-0.105, 0.902, 0], bevel: 0.003 });
  col.addCyl('titanium', 0.012, 0.016, 0.20, 12, { pos: [-0.105, 1.005, 0] });
  col.addBox('gunmetal', 0.036, 0.024, 0.068, { pos: [-0.105, 1.105, 0], bevel: 0.004 });
  col.addBox('titanium', 0.032, 0.036, 0.010, { pos: [-0.105, 1.125, 0.032], rot: [0.16, 0, 0], bevel: 0.002 });
  col.addBox('titanium', 0.032, 0.036, 0.010, { pos: [-0.105, 1.125, -0.032], rot: [-0.16, 0, 0], bevel: 0.002 });

  // 2) 后支座 x = +0.295（精准托住枪托缓冲管下方，完全位于手枪握把后方，清晰展露握把与弹匣轮廓！）
  col.addBox('gunmetal', 0.055, 0.018, 0.14, { pos: [0.295, 0.902, 0], bevel: 0.003 });
  col.addCyl('titanium', 0.012, 0.016, 0.23, 12, { pos: [0.295, 1.02, 0] });
  col.addBox('gunmetal', 0.036, 0.024, 0.056, { pos: [0.295, 1.135, 0], bevel: 0.004 });
  col.addBox('titanium', 0.032, 0.034, 0.009, { pos: [0.295, 1.155, 0.025], rot: [0.14, 0, 0], bevel: 0.002 });
  col.addBox('titanium', 0.032, 0.034, 0.009, { pos: [0.295, 1.155, -0.025], rot: [-0.14, 0, 0], bevel: 0.002 });

  col.buildInto(standGroup, materials, { castShadow: true, receiveShadow: true, namePrefix: 'weapon_stand' });

  // 展台正面工业规格铭牌（Canvas 2D）
  const standPlaqueTex = createStencilDecalTexture({
    width: 512,
    height: 144,
    bg: '#08111c',
    border: '#00e2ff',
    accent: '#ff8c24',
    kicker: 'HERO ASSET 01 // TACTICAL ARMORY',
    title: 'NX-77 PULSE RIFLE',
    sub: '6.8MM HV · HOLO-OPTIC · 32 RDS',
    showHazardBar: true,
  });
  const standPlaqueMat = new THREE.MeshStandardMaterial({
    map: standPlaqueTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: standPlaqueTex,
    emissiveIntensity: 0.42,
    roughness: 0.36,
    metalness: 0.25,
  });
  const plaqueMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.19), standPlaqueMat);
  plaqueMesh.position.set(0, 0.56, 0.275);
  plaqueMesh.rotation.x = -0.10;
  standGroup.add(plaqueMesh);

  return {
    group: standGroup,
    dispose() {
      standPlaqueTex.dispose();
    },
  };
}

/**
 * 装配阶段 2 全部 4 类核心英雄资产、战术展台、FPS 持枪挂架、Lookdev 聚焦灯光与 5 个阶段 2 验收机位
 */
export function attachStage2Showcase(stage1, camera, bakedAssets) {
  const { scene } = stage1;
  const materials = createHeroMaterials(bakedAssets);

  // 确保主相机加入场景图，使挂在相机上的 FPS 第一人称脉冲步枪正常渲染
  if (!camera.parent) {
    scene.add(camera);
  }

  const stage2Root = new THREE.Group();
  stage2Root.name = 'Stage2_HeroAssets';
  scene.add(stage2Root);

  // =========================================================================
  // 1. 第一人称持枪视角步枪（挂载于 camera 右下角黄金 FPS 构图，仅 S2-0 显示）
  // =========================================================================
  const fpsWeaponRig = new THREE.Group();
  fpsWeaponRig.name = 'FPSWeaponRig';
  camera.add(fpsWeaponRig);

  const fpsRifle = createPulseRifle(materials, { castShadow: false, receiveShadow: true });
  fpsRifle.group.name = 'FPS_PulseRifle';
  // FPS 黄金持枪位姿：略微前推令枪托自然收出右下屏外，彻底消除边缘亮块，完整突出弹药屏/全息准星/导轨与护木！
  const fpsBasePos = new THREE.Vector3(0.204, -0.168, -0.488);
  const fpsBaseRot = new THREE.Euler(0.030, 0.082, -0.022, 'YXZ');
  fpsRifle.group.position.copy(fpsBasePos);
  fpsRifle.group.rotation.copy(fpsBaseRot);
  fpsWeaponRig.add(fpsRifle.group);
  fpsWeaponRig.visible = false;

  // =========================================================================
  // 2. 天台战术展台上的脉冲步枪（移至西南开阔区并朝向正北霓虹灯牌方向，彻底避开 TestBench 磨砂球！）
  // =========================================================================
  const weaponStand = createWeaponDisplayStand(materials);
  const standPos = new THREE.Vector3(-6.8, 0.0, 8.4);
  const standRotY = -0.16;
  weaponStand.group.position.copy(standPos);
  weaponStand.group.rotation.y = standRotY;
  stage2Root.add(weaponStand.group);

  const showcaseRifle = createPulseRifle(materials, { castShadow: false, receiveShadow: true });
  showcaseRifle.group.name = 'Showcase_PulseRifle';
  // 步枪枪口(-Z) 指向展台 -X，左侧面(-X) 正对展台前方 +Z，精准落座于双 V 型钛银托架内！
  showcaseRifle.group.position.set(0.08, 1.155, 0.0);
  showcaseRifle.group.rotation.set(0.0, Math.PI * 0.5, 0.0);
  weaponStand.group.add(showcaseRifle.group);

  // =========================================================================
  // 3. 停机坪三类敌方/目标英雄资产（同框真实比例对照 + 各自独立近景特写）
  // =========================================================================
  // 3A. 信号干扰塔（3.85m 高，旋转 60° 让左右两翼展开护甲呈 V 字敞开，正面彻底暴露琥珀/洋红脉冲核！）
  const jammerPos = new THREE.Vector3(0.35, 0.0, -3.55);
  const signalJammer = createSignalJammer(materials);
  signalJammer.group.position.copy(jammerPos);
  signalJammer.group.rotation.y = Math.PI / 3;
  stage2Root.add(signalJammer.group);

  // 3B. 悬浮巡逻无人机（宽 1.18m，悬停于停机坪左前空中，与背景防撞柱彻底拉开层次）
  const dronePos = new THREE.Vector3(-2.10, 2.08, -1.60);
  const droneRotY = 0.44;
  const patrolDrone = createPatrolDrone(materials);
  patrolDrone.group.position.copy(dronePos);
  patrolDrone.group.rotation.y = droneRotY;
  stage2Root.add(patrolDrone.group);

  // 3C. 自动哨戒炮（高 1.58m，面向停机坪中央警戒区）
  const turretPos = new THREE.Vector3(3.15, 0.0, -1.65);
  const turretRotY = -0.78;
  const sentryTurret = createSentryTurret(materials);
  sentryTurret.group.position.copy(turretPos);
  sentryTurret.group.rotation.y = turretRotY;
  stage2Root.add(sentryTurret.group);

  // =========================================================================
  // 4. 精控 Lookdev 补光组（仅 3 盏短距 PointLight，兼顾性能与高光层次）
  // =========================================================================
  const jammerCoreLight = new THREE.PointLight(0xff5238, 18, 14.0, 1.9);
  jammerCoreLight.position.set(jammerPos.x, 1.82, jammerPos.z);
  stage2Root.add(jammerCoreLight);

  const heroKeyLight = new THREE.PointLight(0x9ce2ff, 8.5, 5.8, 1.85);
  const heroRimLight = new THREE.PointLight(0xff9c48, 6.2, 5.4, 1.85);
  stage2Root.add(heroKeyLight);
  stage2Root.add(heroRimLight);

  const standToWorld = (lx, ly, lz) => {
    const v = new THREE.Vector3(lx, ly, lz);
    v.applyAxisAngle(new THREE.Vector3(0, 1, 0), standRotY);
    v.add(standPos);
    return [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))];
  };

  // =========================================================================
  // 5. 5 个阶段 2 专用高清无遮挡验收机位（追加至总机位列表索引 5..9）
  // =========================================================================
  const baseIndex = stage1.cameraPresets.length;
  const stage2Presets = [
    {
      index: baseIndex + 0,
      id: 's2-0',
      stage: 2,
      shortLabel: 'FPS',
      name: 'S2-0 第一人称持枪视角（脉冲步枪 + 雨夜天台与全息巨塔）',
      position: [1.55, 1.72, 4.35],
      target: [-0.25, 2.35, -5.8],
      fov: 56,
      isFps: true,
    },
    {
      index: baseIndex + 1,
      id: 's2-1',
      stage: 2,
      shortLabel: 'RIFLE',
      name: 'S2-1 脉冲步枪 3/4 侧面高精特写（战术展台灯箱）',
      // 从展台左前/后 3/4 黄金角取景：OLED 弹药屏 32/32、全息准星、导轨、护木铜线圈与制退器全览，背景纯净夜景
      position: standToWorld(0.22, 1.35, 0.80),
      target: standToWorld(-0.02, 1.14, 0.0),
      fov: 38,
    },
    {
      index: baseIndex + 2,
      id: 's2-2',
      stage: 2,
      shortLabel: 'DRONE',
      name: 'S2-2 悬浮巡逻无人机近景特写（装甲、涵道光环与独眼红光）',
      position: [-0.88, 2.34, -0.22],
      target: [-2.12, 2.04, -1.60],
      fov: 40,
    },
    {
      index: baseIndex + 3,
      id: 's2-3',
      stage: 2,
      shortLabel: 'TURRET',
      name: 'S2-3 自动哨戒炮近景特写（液压三脚座、双枪管与红点锁定）',
      // 3/4 侧前高位：清晰拉开双联脉冲枪管间距、供弹链盒、三脚液压警示腿，且顶部雷达与 HUD 留足呼吸空隙
      position: [1.38, 1.54, 0.05],
      target: [3.10, 0.86, -1.62],
      fov: 43,
    },
    {
      index: baseIndex + 4,
      id: 's2-4',
      stage: 2,
      shortLabel: 'GROUP',
      name: 'S2-4 信号干扰塔 + 敌方资产停机坪同框比例对照',
      position: [0.42, 2.35, 5.25],
      target: [0.35, 1.68, -2.55],
      fov: 48,
    },
  ];

  const allPresets = [...stage1.cameraPresets, ...stage2Presets];

  function configureRigForPreset(preset) {
    const isFps = Boolean(preset?.isFps);
    fpsWeaponRig.visible = isFps;

    if (isFps) {
      if (heroKeyLight.parent !== camera) camera.add(heroKeyLight);
      if (heroRimLight.parent !== camera) camera.add(heroRimLight);
      heroKeyLight.color.setHex(0x98e4ff);
      heroKeyLight.intensity = 4.0;
      heroKeyLight.distance = 2.6;
      heroKeyLight.position.set(-0.34, 0.42, -0.30);

      // 柔化并前移右侧暖轮廓光，避免打亮右下角枪托尾端
      heroRimLight.color.setHex(0xff9b42);
      heroRimLight.intensity = 2.2;
      heroRimLight.distance = 2.2;
      heroRimLight.position.set(0.42, 0.24, -0.82);
      return;
    }

    if (heroKeyLight.parent !== stage2Root) stage2Root.add(heroKeyLight);
    if (heroRimLight.parent !== stage2Root) stage2Root.add(heroRimLight);

    if (preset?.id === 's2-1') {
      heroKeyLight.color.setHex(0xb8ecff);
      heroKeyLight.intensity = 8.4;
      heroKeyLight.distance = 5.2;
      heroKeyLight.position.set(...standToWorld(0.45, 2.02, 1.20));

      heroRimLight.color.setHex(0xff963c);
      heroRimLight.intensity = 6.8;
      heroRimLight.distance = 4.8;
      heroRimLight.position.set(...standToWorld(-0.72, 1.65, -0.78));
    } else if (preset?.id === 's2-2') {
      // 巡逻无人机侧上 45° 柔光：彻底移开造成底部炮舱白黄镜面过曝的正面直射光，清晰呈现底部双枪管与红色激光发射口
      heroKeyLight.color.setHex(0x9ce2ff);
      heroKeyLight.intensity = 7.4;
      heroKeyLight.distance = 5.8;
      heroKeyLight.position.set(-0.45, 3.35, -1.45);

      heroRimLight.color.setHex(0xff9438);
      heroRimLight.intensity = 6.5;
      heroRimLight.distance = 5.4;
      heroRimLight.position.set(-3.55, 2.55, -2.75);
    } else if (preset?.id === 's2-3') {
      heroKeyLight.color.setHex(0xb2eaff);
      heroKeyLight.intensity = 12.5;
      heroKeyLight.distance = 7.0;
      heroKeyLight.position.set(1.25, 2.55, 0.65);

      heroRimLight.color.setHex(0xff9838);
      heroRimLight.intensity = 10.0;
      heroRimLight.distance = 6.5;
      heroRimLight.position.set(4.55, 2.15, -3.05);
    } else if (preset?.id === 's2-4') {
      heroKeyLight.color.setHex(0x8cd8ff);
      heroKeyLight.intensity = 22.0;
      heroKeyLight.distance = 16.0;
      heroKeyLight.position.set(-1.5, 4.6, 3.4);

      heroRimLight.color.setHex(0xff963a);
      heroRimLight.intensity = 18.0;
      heroRimLight.distance = 15.0;
      heroRimLight.position.set(4.8, 3.8, -5.2);
    } else {
      heroKeyLight.color.setHex(0x9ce2ff);
      heroKeyLight.intensity = 6.0;
      heroKeyLight.distance = 4.2;
      heroKeyLight.position.set(...standToWorld(0.35, 1.95, 0.95));

      heroRimLight.color.setHex(0xff963c);
      heroRimLight.intensity = 4.2;
      heroRimLight.distance = 3.8;
      heroRimLight.position.set(...standToWorld(-0.65, 1.55, -0.65));
    }
  }

  let externalFpsWeaponDriver = false;
  const jammerBaseColor = new THREE.Color(0xff5238);
  const jammerFlashColor = new THREE.Color(0x9af6ff);

  function setExternalFpsWeaponDriver(enabled) {
    externalFpsWeaponDriver = Boolean(enabled);
  }

  function update(dt, elapsed) {
    const hitFlash = signalJammer.getHitFlash ? signalJammer.getHitFlash() : 0;
    jammerCoreLight.intensity = 16.5 + 3.4 * Math.sin(elapsed * 2.8) + hitFlash * 24.0;
    jammerCoreLight.color.copy(jammerBaseColor).lerp(jammerFlashColor, hitFlash * 0.72);

    signalJammer.update(dt, elapsed);
    patrolDrone.update(dt, elapsed);
    sentryTurret.update(dt, elapsed);
    showcaseRifle.update(dt, elapsed);

    if (fpsWeaponRig.visible) {
      fpsRifle.update(dt, elapsed);
      if (!externalFpsWeaponDriver) {
        fpsRifle.group.position.set(
          fpsBasePos.x + Math.sin(elapsed * 1.45) * 0.0020,
          fpsBasePos.y + Math.sin(elapsed * 2.9) * 0.0018,
          fpsBasePos.z
        );
        fpsRifle.group.rotation.set(
          fpsBaseRot.x + Math.sin(elapsed * 2.9) * 0.0022,
          fpsBaseRot.y + Math.cos(elapsed * 1.45) * 0.0022,
          fpsBaseRot.z
        );
      }
    }
  }

  return {
    root: stage2Root,
    allPresets,
    stage2Presets,
    fpsWeaponRig,
    fpsBasePos,
    fpsBaseRot,
    setExternalFpsWeaponDriver,
    assets: {
      fpsRifle,
      showcaseRifle,
      patrolDrone,
      sentryTurret,
      signalJammer,
      weaponStand,
    },
    configureRigForPreset,
    update,
    dispose() {
      fpsRifle.dispose();
      showcaseRifle.dispose();
      patrolDrone.dispose();
      sentryTurret.dispose();
      signalJammer.dispose();
      weaponStand.dispose();
      materials.dispose();
    },
  };
}
