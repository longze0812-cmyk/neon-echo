# 霓虹回响 / Neon Echo

> **赛博雨夜单文件 3D 第一人称射击 Demo** · *Rain-Soaked Cyberpunk Single-File 3D FPS (`v1.0.0`)*

> [!TIP]
> ### 🎮 在线试玩 / Play Online
> **立即开玩**：👉 [**https://longze0812-cmyk.github.io/neon-echo/**](https://longze0812-cmyk.github.io/neon-echo/)
>
> 点击上方链接即可在桌面浏览器中直接畅玩，无需安装任何客户端或插件；也支持下载 [`docs/index.html`](docs/index.html) 断网双击离线运行。

---

## 实机截图 / Screenshots

### 1. 开局战术简报与雨夜天台
![开局战术简报](docs/preview/stage4-0.png)

### 2. 第一人称战斗 · NX-77 脉冲步枪与霓虹湿滑反射
![第一人称实机战斗](docs/preview/stage4-1.png)

### 3. 摩天楼天台关卡鸟瞰 · 3 座信号干扰塔攻防
![摩天楼天台关卡鸟瞰](docs/preview/stage4-3.png)

---

## 核心亮点 / Highlights

- **100% 纯代码零外部素材**：无任何外部图片、`.glb`/`.obj` 模型、音频文件或在线字体/CDN 依赖，所有几何体、材质、音效与 HUD 均由代码程序化生成。
- **827 KB 单文件离线运行**：基于 `Three.js r180` + `Vite` + `vite-plugin-singlefile` 打包，单 HTML 文件断网双击即玩。
- **GPU 烘焙 PBR 与雨夜电影感后期**：启动时通过 `WebGLRenderTarget` + GLSL 异步分帧烘焙程序化 PBR 贴图，结合原生 `MeshStandardMaterial` 湿滑积水反光、雨痕流动、HDR `ACESFilmic` 色调映射、精准阈值 Bloom 泛光、体积雨丝与暗角颗粒。
- **16 类纯代码 Web Audio 合成音效**：程序化实时合成脉冲枪声、弱点暴击、弹壳落地、战术换弹、无人机锁定警报、干扰塔爆裂与雨夜环境白噪等立体声效，搭配后坐力、枪口闪光、抛壳与受击反馈。
- **150+ FPS 高性能渲染**：重复工业构件全面使用 `InstancedMesh` 合并渲染，内置 `LOW / MED / HIGH` 三档画质实时切换并自动保存偏好。

---

## 操作说明 / Controls

| 按键 | 功能 |
| :--- | :--- |
| `W` `A` `S` `D` | 战术移动 |
| `Shift` | 冲刺推进 |
| `Space` | 跳跃 / 攀台 |
| `鼠标左键 (LMB)` | 脉冲步枪射击 |
| `鼠标右键 (RMB)` | 全息瞄准（全景开镜） |
| `R` | 战术换弹 |
| `ESC` | 暂停 / 画质与设置菜单 |

> **任务目标**：空降摩天楼天台，穿越停机坪、东侧机电高台与西侧霓虹回廊，规避巡逻无人机与哨戒炮的红线锁定，击穿弱点核心并摧毁全部 **3 座信号干扰塔**，恢复全息巨塔通信。

---

## 本地开发与构建 / Local Development

```bash
npm install
npm run dev      # 启动本地开发服务器
npm run build    # 构建 827 KB 单文件产物 dist/index.html
```
