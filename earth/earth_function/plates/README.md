# 板块观察

入口：地球探索 → 地球板块 → 边界分布 / 三维分块。同一 Three.js 场景、相机和侧栏，不嵌入或跳转到独立导出页。

## 模块与数据

- `plates.js`：原始边界类型与共用板块导航。
- `plate-groups.js`：两种模式共用的 14 组编号、名称键、颜色、代码与导航坐标。
- `split.js`：三维模式 UI、按需载入、全景与单块取景、名称投影；替代原线框分离实现。
- `mode-switch.js`：异步模式切换与取消保护；离开后，旧请求不能重新激活三维场景。
- `shell-model.js`：外表面、内表面及真实边界侧壁；灰色微板块保留原位。
- `shell-data.json` / `textures/plate-groups.png`：同源 PB2002 闭合多边形及 8192 × 4096 分组掩膜。由本地 14 组修正版导出流程生成，运行时不依赖 `exports/`。
- 地表沿用 `earth/main/earth.jpg`，不更换自由观察的地球材质。

仅首次进入三维模式才载入曲面渲染模块、几何数据与掩膜。退出会恢复原相机位置、观察目标、缩放范围、叠加层及自转状态。切换其他地球功能、恢复初始或加载失败也会正常退出。Esc 从单块返回全景，再次按下返回边界模式。

## 科学口径

14 组是教学分组，不是“全球仅有 14 个板块”。美洲合并 NA + SA，印度洋合并 IN + AU；非洲 AF 与索马里 SO 单列。欧亚组沿用项目原归并口径，其余微板块不擅自归并。完整保留 54 个源几何要素、52 个源代码。

边界分布保留 PB2002 原始边界与类型；选择教学组时，高亮其外缘，而非组内分界。三维模式删除同组内部侧壁，180° 地图切口不作为物理边缘。壳层厚度和分离距离为观察而夸张，不代表实际厚度、漂移或运动方向。PB2002 不是唯一或最新的板块划分。

来源：Peter Bird (2003), *An updated digital model of plate boundaries*；Hugo Ahlenius / Nordpil、[fraxen/tectonicplates](https://github.com/fraxen/tectonicplates)，[ODC-BY 1.0](https://opendatacommons.org/licenses/by/1-0/)。

## 检查

```sh
node --test earth/earth_function/plates/shell.test.js \
  ui/release-surface.test.js ui/topic-switcher.test.js \
  Solar_System/system/system.test.js
npm run build
```

2026-12-15 本地检查：数据、真实 Three.js 球壳、异步取消/重试、实际 UI 事件（模拟 DOM）、相机/状态恢复与公开页面回归测试通过，生产构建通过。预览页面及三维模块、数据和掩膜 HTTP 200。

浏览器连接受到客户端网络策略限制，未完成真实浏览器中的 WebGL 画面与鼠标操作目视验收；模拟 DOM 和 HTTP 检查不等于此项验收。开发预览可打开 `http://127.0.0.1:5173/` 手动确认。
