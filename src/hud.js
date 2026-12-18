/**
 * 《霓虹回响》（Neon Echo）阶段 4 — 电影级极简赛博实战 HUD 与界面控制器
 * 零外部字体与素材，全 DOM + CSS 轻量渲染（0 WebGL Draw Calls）
 */

const SENS_STORAGE_KEY = 'neon_echo_mouse_sens';

export function loadSavedSensitivity() {
  try {
    const raw = window.localStorage.getItem(SENS_STORAGE_KEY);
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0.05 && num <= 4.0) return num;
  } catch {
    // 忽略存储限制
  }
  return 0.8;
}

export function saveSensitivity(val) {
  try {
    window.localStorage.setItem(SENS_STORAGE_KEY, String(val));
  } catch {
    // 忽略存储限制
  }
}

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function createHudController({
  onStartMission,
  onResumeMission,
  onRestartMission,
  onQualityChange,
  onSensitivityChange,
  onToggleMute,
  onSelectCameraPreset,
  onReturnFromDebug,
  onToggleDevBar,
}) {
  const els = {
    // 主遮罩面板
    briefingOverlay: document.getElementById('briefing-overlay'),
    startBtn: document.getElementById('btn-start-mission'),
    pauseOverlay: document.getElementById('pause-overlay'),
    resumeBtn: document.getElementById('btn-resume'),
    restartPauseBtn: document.getElementById('btn-restart-pause'),
    sensSlider: document.getElementById('pause-sens-slider'),
    sensValue: document.getElementById('pause-sens-value'),
    pauseMuteBtn: document.getElementById('pause-mute-btn'),

    victoryOverlay: document.getElementById('victory-overlay'),
    victoryTime: document.getElementById('stat-victory-time'),
    victoryAcc: document.getElementById('stat-victory-acc'),
    victoryKills: document.getElementById('stat-victory-kills'),
    victoryCrits: document.getElementById('stat-victory-crits'),
    victoryReplayBtn: document.getElementById('btn-victory-replay'),

    defeatOverlay: document.getElementById('defeat-overlay'),
    defeatJammers: document.getElementById('stat-defeat-jammers'),
    defeatKills: document.getElementById('stat-defeat-kills'),
    defeatRetryBtn: document.getElementById('btn-defeat-retry'),

    // 实战极简 HUD
    combatHud: document.getElementById('combat-hud'),
    jammerCount: document.getElementById('hud-jammer-count'),
    jammerNodes: Array.from(document.querySelectorAll('.jammer-node')),
    missionTimer: document.getElementById('hud-mission-timer'),
    compassTrack: document.getElementById('hud-compass-track'),
    compassMarkers: document.getElementById('hud-compass-markers'),
    objectiveHint: document.getElementById('hud-objective-hint'),

    healthValue: document.getElementById('hud-health-value'),
    healthBarFill: document.getElementById('hud-health-fill'),
    healthStatus: document.getElementById('hud-health-status'),
    healthPanel: document.getElementById('hud-health-panel'),

    ammoCurrent: document.getElementById('hud-ammo-current'),
    ammoMax: document.getElementById('hud-ammo-max'),
    reloadBarWrap: document.getElementById('hud-reload-wrap'),
    reloadBarFill: document.getElementById('hud-reload-fill'),
    ammoPanel: document.getElementById('hud-ammo-panel'),

    // 动态准星 & 受击方向提示 & 战术播报
    reticleRoot: document.getElementById('fps-reticle'),
    hitmarker: document.getElementById('fps-hitmarker'),
    reticleStatus: document.getElementById('reticle-status'),
    damageVignette: document.getElementById('damage-vignette'),
    damageArcTop: document.getElementById('dmg-arc-top'),
    damageArcBottom: document.getElementById('dmg-arc-bottom'),
    damageArcLeft: document.getElementById('dmg-arc-left'),
    damageArcRight: document.getElementById('dmg-arc-right'),
    toastBanner: document.getElementById('tactical-toast'),
    targetBar: document.getElementById('hud-target-bar'),
    targetName: document.getElementById('hud-target-name'),
    targetHp: document.getElementById('hud-target-hp'),
    targetFill: document.getElementById('hud-target-fill'),

    // 默认隐藏的 F9 开发者工具条
    devBar: document.getElementById('dev-bar'),
    devMetrics: document.getElementById('dev-metrics'),
    devReturnBtn: document.getElementById('dev-return-btn'),
    devCloseBtn: document.getElementById('dev-close-btn'),

    // 所有画质切换按钮（简报页 + 暂停菜单 + F9 调试栏联动）
    qualityBtns: Array.from(document.querySelectorAll('[data-quality]')),
    presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
  };

  let devBarVisible = false;
  let toastTimer = 0;
  let dmgFlashIntensity = 0;
  const dmgArcLevels = { top: 0, bottom: 0, left: 0, right: 0 };

  // 预创建 3 个固定罗盘标记节点（避免每帧 innerHTML 销毁重建 DOM 产生 GC 与回流抖动）
  const compassPips = [];
  if (els.compassMarkers) {
    els.compassMarkers.textContent = '';
    for (let i = 0; i < 3; i += 1) {
      const pip = document.createElement('span');
      pip.className = 'compass-pip';
      pip.style.display = 'none';
      const diamond = document.createElement('i');
      diamond.textContent = '◆';
      pip.appendChild(diamond);
      pip.appendChild(document.createTextNode(String(i + 1)));
      els.compassMarkers.appendChild(pip);
      compassPips.push(pip);
    }
  }

  // 绑定按钮交互
  els.startBtn?.addEventListener('click', () => onStartMission?.());
  els.resumeBtn?.addEventListener('click', () => onResumeMission?.());
  els.restartPauseBtn?.addEventListener('click', () => onRestartMission?.());
  els.victoryReplayBtn?.addEventListener('click', () => onRestartMission?.());
  els.defeatRetryBtn?.addEventListener('click', () => onRestartMission?.());
  els.pauseMuteBtn?.addEventListener('click', () => onToggleMute?.());
  els.devReturnBtn?.addEventListener('click', () => onReturnFromDebug?.());
  els.devCloseBtn?.addEventListener('click', () => setDevBarVisible(false));

  els.sensSlider?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (els.sensValue) els.sensValue.textContent = `${val.toFixed(2)}×`;
    saveSensitivity(val);
    onSensitivityChange?.(val);
  });

  els.qualityBtns.forEach((btn) => {
    btn.addEventListener('click', () => onQualityChange?.(btn.dataset.quality));
  });

  els.presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => onSelectCameraPreset?.(Number(btn.dataset.preset)));
  });

  function setQualityUI(tier) {
    for (const btn of els.qualityBtns) {
      btn.classList.toggle('is-active', btn.dataset.quality === tier);
    }
  }

  function setSensitivityUI(val) {
    if (els.sensSlider) els.sensSlider.value = String(val);
    if (els.sensValue) els.sensValue.textContent = `${val.toFixed(2)}×`;
  }

  function setMutedUI(muted) {
    if (!els.pauseMuteBtn) return;
    els.pauseMuteBtn.textContent = muted ? '音频：已静音 (M)' : '音频：已开启 (M)';
    els.pauseMuteBtn.classList.toggle('is-muted', muted);
  }

  function setDevBarVisible(visible) {
    devBarVisible = Boolean(visible);
    els.devBar?.classList.toggle('is-visible', devBarVisible);
    onToggleDevBar?.(devBarVisible);
    return devBarVisible;
  }

  function isDevBarVisible() {
    return devBarVisible;
  }

  function setScreenMode(mode) {
    // mode: 'briefing' | 'playing' | 'paused' | 'victory' | 'defeat' | 'clean'
    els.briefingOverlay?.classList.toggle('is-visible', mode === 'briefing');
    els.pauseOverlay?.classList.toggle('is-visible', mode === 'paused');
    els.victoryOverlay?.classList.toggle('is-visible', mode === 'victory');
    els.defeatOverlay?.classList.toggle('is-visible', mode === 'defeat');
    els.combatHud?.classList.toggle('is-visible', mode === 'playing');
    els.reticleRoot?.classList.toggle('is-visible', mode === 'playing');
  }

  function showToast(text, accent = 'cyan', duration = 2.6) {
    if (!els.toastBanner) return;
    els.toastBanner.textContent = text;
    els.toastBanner.dataset.accent = accent;
    els.toastBanner.classList.add('is-visible');
    toastTimer = duration;
  }

  function triggerDamageIndicator(relAngleRad, intensity = 1.0) {
    // relAngleRad: 0=正前方, +PI/2=左侧, -PI/2=右侧, ±PI=后方
    dmgFlashIntensity = Math.min(1.0, Math.max(dmgFlashIntensity, 0.72 * intensity));
    const front = Math.cos(relAngleRad);
    const left = Math.sin(relAngleRad);
    if (front > 0.35) dmgArcLevels.top = Math.min(1, dmgArcLevels.top + intensity);
    if (front < -0.35) dmgArcLevels.bottom = Math.min(1, dmgArcLevels.bottom + intensity);
    if (left > 0.35) dmgArcLevels.left = Math.min(1, dmgArcLevels.left + intensity);
    if (left < -0.35) dmgArcLevels.right = Math.min(1, dmgArcLevels.right + intensity);
    // 兜底保证至少亮起最接近的一侧
    if (Math.abs(front) <= 0.35 && Math.abs(left) <= 0.35) {
      dmgArcLevels.top = Math.min(1, dmgArcLevels.top + intensity);
    }
  }

  function clearFeedback() {
    dmgFlashIntensity = 0;
    dmgArcLevels.top = 0;
    dmgArcLevels.bottom = 0;
    dmgArcLevels.left = 0;
    dmgArcLevels.right = 0;
    toastTimer = 0;
    els.toastBanner?.classList.remove('is-visible');
    els.targetBar?.classList.remove('is-visible');
    syncDamageVisuals();
  }

  function decayFeedbackOnly(dt) {
    if (dmgFlashIntensity > 0) {
      dmgFlashIntensity = Math.max(0, dmgFlashIntensity - dt * 2.8);
    }
    for (const k of ['top', 'bottom', 'left', 'right']) {
      if (dmgArcLevels[k] > 0) {
        dmgArcLevels[k] = Math.max(0, dmgArcLevels[k] - dt * 2.6);
      }
    }
    syncDamageVisuals();
  }

  function syncDamageVisuals() {
    if (els.damageVignette) {
      els.damageVignette.style.opacity = dmgFlashIntensity.toFixed(3);
    }
    if (els.damageArcTop) els.damageArcTop.style.opacity = dmgArcLevels.top.toFixed(3);
    if (els.damageArcBottom) els.damageArcBottom.style.opacity = dmgArcLevels.bottom.toFixed(3);
    if (els.damageArcLeft) els.damageArcLeft.style.opacity = dmgArcLevels.left.toFixed(3);
    if (els.damageArcRight) els.damageArcRight.style.opacity = dmgArcLevels.right.toFixed(3);
  }

  function updateCombatHud(state, dt) {
    // 1. 衰减受击暗红提示与战术播报
    if (dmgFlashIntensity > 0) {
      dmgFlashIntensity = Math.max(0, dmgFlashIntensity - dt * 2.1);
    }
    for (const k of ['top', 'bottom', 'left', 'right']) {
      if (dmgArcLevels[k] > 0) {
        dmgArcLevels[k] = Math.max(0, dmgArcLevels[k] - dt * 1.9);
      }
    }
    syncDamageVisuals();

    if (toastTimer > 0) {
      toastTimer = Math.max(0, toastTimer - dt);
      if (toastTimer <= 0) {
        els.toastBanner?.classList.remove('is-visible');
      }
    }

    if (!state) return;

    // 2. 左上角任务进度 + 计时器
    if (els.jammerCount) {
      els.jammerCount.textContent = `${state.jammersDestroyed} / ${state.jammersTotal}`;
    }
    if (els.missionTimer) {
      els.missionTimer.textContent = formatTime(state.missionTime);
    }
    if (els.jammerNodes.length && state.jammers) {
      state.jammers.forEach((j, idx) => {
        const node = els.jammerNodes[idx];
        if (!node) return;
        node.classList.toggle('is-cleared', j.destroyed);
      });
    }

    // 3. 轻量目标方向罗盘（复用预创建 DOM 节点，零每帧 innerHTML 分配）
    if (compassPips.length && state.jammers && state.playerPos) {
      let nearest = null;
      let nearestDist = Infinity;
      for (let i = 0; i < compassPips.length; i += 1) {
        const pip = compassPips[i];
        const j = state.jammers[i];
        if (!j || j.destroyed) {
          pip.style.display = 'none';
          continue;
        }
        const dx = j.x - state.playerPos.x;
        const dz = j.z - state.playerPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = j;
        }
        // Three.js 玩家前向是 (-sin(yaw), -cos(yaw))
        const targetAngle = Math.atan2(-dx, -dz);
        let rel = targetAngle - state.playerYaw;
        while (rel > Math.PI) rel -= Math.PI * 2;
        while (rel < -Math.PI) rel += Math.PI * 2;
        // 将 [-PI/2, +PI/2] 映射到 [6%, 94%]（左侧为正 rel -> 向左偏移，右侧为负 rel -> 向右偏移）
        const clamped = Math.max(-1, Math.min(1, -rel / (Math.PI * 0.55)));
        const pct = 50 + clamped * 44;
        pip.style.display = '';
        pip.style.left = `${pct.toFixed(1)}%`;
        pip.classList.toggle('is-edge', Math.abs(rel) > Math.PI * 0.52);
      }

      if (els.objectiveHint) {
        if (nearest) {
          els.objectiveHint.textContent = `最近目标：${nearest.zoneName} · ${Math.round(nearestDist)}m`;
        } else {
          els.objectiveHint.textContent = '全部干扰塔已摧毁 · 信号恢复中';
        }
      }
    }

    // 4. 左下角护盾/生命条
    const hp = Math.ceil(Math.max(0, state.health));
    const maxHp = state.maxHealth || 100;
    const hpPct = Math.max(0, Math.min(100, (state.health / maxHp) * 100));
    if (els.healthValue) els.healthValue.textContent = String(hp).padStart(2, '0');
    if (els.healthBarFill) els.healthBarFill.style.width = `${hpPct.toFixed(1)}%`;
    if (els.healthPanel) {
      els.healthPanel.classList.toggle('is-low', hp <= 30);
      els.healthPanel.classList.toggle('is-recharging', Boolean(state.shieldRecharging));
    }
    if (els.healthStatus) {
      if (hp <= 30) els.healthStatus.textContent = 'CRITICAL // SEEK COVER';
      else if (state.shieldRecharging) els.healthStatus.textContent = 'SHIELD RECHARGING +';
      else els.healthStatus.textContent = 'TACTICAL SHIELD';
    }

    // 5. 右下角弹药与换弹进度
    if (els.ammoCurrent) els.ammoCurrent.textContent = String(state.ammo).padStart(2, '0');
    if (els.ammoMax) els.ammoMax.textContent = String(state.maxAmmo);
    if (els.ammoPanel) {
      els.ammoPanel.classList.toggle('is-low', state.ammo <= 8 && !state.reloading);
      els.ammoPanel.classList.toggle('is-reloading', Boolean(state.reloading));
    }
    if (els.reloadBarWrap && els.reloadBarFill) {
      els.reloadBarWrap.classList.toggle('is-visible', Boolean(state.reloading));
      els.reloadBarFill.style.width = `${Math.round((state.reloadProgress || 0) * 100)}%`;
    }

    // 6. 动态准星 & Hitmarker
    if (els.reticleRoot) {
      const gapPx = Math.round(7 + (state.crosshairSpread || 0) * 24);
      els.reticleRoot.style.setProperty('--reticle-gap', `${gapPx}px`);
      els.reticleRoot.classList.toggle('is-target-weak', state.hoveredTargetKind === 'weakpoint');
      els.reticleRoot.classList.toggle('is-target-armor', state.hoveredTargetKind === 'armor');
      els.reticleRoot.classList.toggle('is-reloading', Boolean(state.reloading));
      els.reticleRoot.classList.toggle('is-ads', (state.adsAlpha || 0) > 0.55);
    }
    // 7. 极简目标锁定血条
    if (els.targetBar) {
      const tInfo = state.targetInfo;
      const showTarget = Boolean(tInfo && tInfo.hp > 0);
      els.targetBar.classList.toggle('is-visible', showTarget);
      if (showTarget) {
        els.targetBar.classList.toggle('is-hostile', !tInfo.isJammer);
        if (els.targetName) els.targetName.textContent = tInfo.label;
        if (els.targetHp) els.targetHp.textContent = `${Math.ceil(tInfo.hp)} / ${tInfo.maxHp}`;
        if (els.targetFill) {
          const pct = Math.max(0, Math.min(100, (tInfo.hp / Math.max(1, tInfo.maxHp)) * 100));
          els.targetFill.style.width = `${pct.toFixed(1)}%`;
        }
      }
    }
    if (els.hitmarker) {
      const showHm = Boolean(state.hitmarkerFrozen) || (state.hitmarkerTimer || 0) > 0.005;
      els.hitmarker.classList.toggle('is-visible', showHm);
      els.hitmarker.classList.toggle('is-weakpoint', state.hitmarkerKind === 'weakpoint');
      if (showHm) {
        const ratio = state.hitmarkerFrozen ? 1.0 : Math.min(1, (state.hitmarkerTimer || 0) / 0.19);
        const scale = state.hitmarkerKind === 'weakpoint' ? 0.94 + (1 - ratio) * 0.34 : 0.86 + (1 - ratio) * 0.24;
        els.hitmarker.style.opacity = String(Math.min(1, ratio * 1.45));
        els.hitmarker.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      } else {
        els.hitmarker.style.opacity = '0';
      }
    }
    if (els.reticleStatus) {
      if (state.reloading) {
        els.reticleStatus.textContent = 'RELOADING';
        els.reticleStatus.classList.add('is-warn');
      } else if (state.ammo <= 6) {
        els.reticleStatus.textContent = 'LOW AMMO [R]';
        els.reticleStatus.classList.add('is-warn');
      } else {
        els.reticleStatus.textContent = '';
        els.reticleStatus.classList.remove('is-warn');
      }
    }
  }

  function showVictoryStats({ missionTime, accuracy, enemiesDestroyed, enemiesTotal, weakpointHits }) {
    if (els.victoryTime) els.victoryTime.textContent = formatTime(missionTime);
    if (els.victoryAcc) els.victoryAcc.textContent = `${Math.round(accuracy * 100)}%`;
    if (els.victoryKills) els.victoryKills.textContent = `${enemiesDestroyed} / ${enemiesTotal}`;
    if (els.victoryCrits) els.victoryCrits.textContent = String(weakpointHits);
    setScreenMode('victory');
  }

  function showDefeatStats({ jammersDestroyed, jammersTotal, enemiesDestroyed, enemiesTotal }) {
    if (els.defeatJammers) els.defeatJammers.textContent = `${jammersDestroyed} / ${jammersTotal}`;
    if (els.defeatKills) els.defeatKills.textContent = `${enemiesDestroyed} / ${enemiesTotal}`;
    setScreenMode('defeat');
  }

  function updateDevMetrics(text) {
    if (els.devMetrics) els.devMetrics.textContent = text;
  }

  return {
    setScreenMode,
    setQualityUI,
    setSensitivityUI,
    setMutedUI,
    setDevBarVisible,
    isDevBarVisible,
    showToast,
    triggerDamageIndicator,
    clearFeedback,
    decayFeedbackOnly,
    updateCombatHud,
    showVictoryStats,
    showDefeatStats,
    updateDevMetrics,
  };
}
