// Minimal Chrome DevTools Protocol helper for visual checks (no npm deps).
// Usage: node tools/cdp_test.mjs <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const outDir = process.argv[2] || "data/check";
const root = path.resolve(import.meta.dirname, "..");
const url = "file:///" + path.join(root, "index.html").replace(/\\/g, "/");
const port = 9333;
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "xmu-cdp-"));
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";

const child = spawn(chrome, [
  "--headless=new",
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${userDir}`,
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
  "--allow-file-access-from-files",
  "--window-size=1440,900",
  "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch (e) { /* retry */ }
    await sleep(200);
  }
  throw new Error("no devtools target");
}

const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
let nextId = 1;
const pending = new Map();
const events = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  } else if (msg.method === "Runtime.consoleAPICalled" || msg.method === "Runtime.exceptionThrown") {
    events.push(msg);
  }
};
function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const res = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails));
  return res.result.value;
}
async function shot(name) {
  const res = await send("Page.captureScreenshot", { format: "png" });
  const file = path.join(root, outDir, name);
  fs.writeFileSync(file, Buffer.from(res.data, "base64"));
  console.log("shot", file);
}

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
});
await send("Page.navigate", { url });
await sleep(3500);

// dismiss mood onboarding modal if it auto-opened so map screenshots are unobstructed
await evaluate(`(() => { const btn = document.querySelector('[data-action="skip"], .mood-close'); if (btn) btn.click(); })()`);
await sleep(700);

const report = await evaluate(`(() => {
  const meshes = [];
  const scene = Scene3D.getScene();
  let terrain = null;
  let instanced = 0;
  const instCounts = [];
  scene.traverse(o => {
    if (o.isMesh || o.isLine || o.isLineSegments) meshes.push(o);
    if (o.isInstancedMesh) { instanced++; instCounts.push(o.count); }
    if (o.name === "terrain") terrain = o;
  });
  let terrainInfo = null;
  if (terrain) {
    const pos = terrain.geometry.getAttribute("position");
    const col = terrain.geometry.getAttribute("color");
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < minY) minY = y; if (y > maxY) maxY = y; }
    terrainInfo = {
      verts: pos.count, minY, maxY,
      color0: col ? [col.getX(0), col.getY(0), col.getZ(0)] : null,
      matColor: terrain.material.color.getHexString(),
      vertexColors: terrain.material.vertexColors,
      opacity: terrain.material.opacity,
    };
  }
  return {
    title: document.title,
    entries: Scene3D.getEntries().length,
    sceneChildren: scene.children.length,
    vehicles: meshes.length,
    instanced,
    instCounts,
    trees: meshes.filter(o => o.geometry && o.geometry.type === "ConeGeometry").length,
    terrain: terrainInfo,
    roads: (window.CAMPUS.roads || []).length,
    lakes: (window.CAMPUS.lakes || []).length,
    buildings: (window.CAMPUS.buildings || []).length,
    errors: document.getElementById("search-results") ? "ok" : "missing",
  };
})()`);
console.log("report", JSON.stringify(report));

const roadInfo = await evaluate(`(() => {
  const out = [];
  Scene3D.getScene().traverse(o => {
    if (o.isMesh && o.renderOrder > 0) {
      const pos = o.geometry.getAttribute("position");
      const norm = o.geometry.getAttribute("normal");
      out.push({
        y: o.position.y, order: o.renderOrder,
        verts: pos ? pos.count : 0,
        color: o.material.color.getHexString(),
        emissive: o.material.emissive ? o.material.emissive.getHexString() : null,
        opacity: o.material.opacity, visible: o.visible,
        normalSample: norm ? [norm.getX(0), norm.getY(0), norm.getZ(0)] : null,
        posSample: pos ? [pos.getX(0), pos.getY(0), pos.getZ(0)] : null,
      });
    }
  });
  return out;
})()`);
console.log("roadMeshes", JSON.stringify(roadInfo));

// debug: highlight roads in red, then restore
await evaluate(`(() => {
  window.__roadDebug = [];
  Scene3D.getScene().traverse(o => {
    if (o.isMesh && o.renderOrder > 0) {
      window.__roadDebug.push([o.material.color.getHex(), o.material.emissive ? o.material.emissive.getHex() : 0, o.material.opacity]);
      o.material.color.setHex(0xff0000);
      if (o.material.emissive) o.material.emissive.setHex(0xff0000);
      o.material.opacity = 1;
      o.material.needsUpdate = true;
    }
  });
})()`);
await sleep(400);
await shot("cdp_roads_red.png");
await evaluate(`(() => {
  let i = 0;
  Scene3D.getScene().traverse(o => {
    if (o.isMesh && o.renderOrder > 0) {
      const d = window.__roadDebug[i++];
      o.material.color.setHex(d[0]);
      if (o.material.emissive) o.material.emissive.setHex(d[1]);
      o.material.opacity = d[2];
      o.material.needsUpdate = true;
    }
  });
})()`);

// capture clear/day and cloudy/day for cloud review
await evaluate(`Weather.set("clear", 1); Weather.setTime("day");`);
await sleep(1400);
await shot("cdp_default.png");
await evaluate(`Weather.set("cloudy", 1); Weather.setTime("day");`);
await sleep(1800);
await shot("cdp_cloudy.png");
await evaluate(`Weather.set("snow", 1); Weather.setTime("day");`);
await sleep(2200);
await shot("cdp_snow.png");
await evaluate(`Weather.set("rain", 1); Weather.setTime("day");`);
await sleep(2200);
await shot("cdp_rain.png");
await evaluate(`Weather.set("clear", 1); Weather.setTime("day");`);
await sleep(1500);

// toggle xray
await evaluate(`document.getElementById("xray-toggle").click()`);
await sleep(600);
await shot("cdp_xray.png");
await evaluate(`document.getElementById("xray-toggle").click()`);

// search + fly to 图书馆
await evaluate(`(() => {
  const input = document.getElementById("search-input");
  input.value = "图书馆";
  input.dispatchEvent(new Event("input"));
})()`);
await sleep(300);
await shot("cdp_search.png");
await evaluate(`document.querySelector(".result-item")?.click()`);
await sleep(1500);
await shot("cdp_focus.png");

// close-up on Furong Lake to inspect the sunken basin
await evaluate(`Scene3D.focus({ x: 14, z: 46, w: 6, d: 6, h: 32, hUnits: 8 })`);
await sleep(1500);
await shot("cdp_lake.png");

// debug: hide water surfaces to inspect the lakebed terrain
await evaluate(`(() => {
  window.__waterMeshes = [];
  Scene3D.getScene().traverse(o => {
    if (o.isMesh && o.material && o.material.type === "ShaderMaterial") {
      window.__waterMeshes.push(o);
      o.visible = false;
    }
  });
})()`);
await sleep(300);
await shot("cdp_lakebed.png");
await evaluate(`window.__waterMeshes.forEach(o => { o.visible = true; })`);

// close-up on hills + vegetation north of campus
await evaluate(`Scene3D.focus({ x: 70, z: -95, w: 12, d: 12, h: 36, hUnits: 9 })`);
await sleep(1500);
await shot("cdp_hills.png");

// close-up on east sports zone (courts + 一期运动场)
await evaluate(`Scene3D.focus({ x: 116, z: 10, w: 10, d: 10, h: 30, hUnits: 7.5 })`);
await sleep(1500);
await shot("cdp_sports_east.png");

// close-up on west 二期运动场
await evaluate(`Scene3D.focus({ x: -113.6, z: 8.3, w: 8, d: 8, h: 30, hUnits: 7.5 })`);
await sleep(1500);
await shot("cdp_sport_west.png");

// 小巨蛋 close-up
await evaluate(`Scene3D.focus({ x: 56.7, z: 33.4, w: 6, d: 6, h: 26, hUnits: 6.5 })`);
await sleep(1500);
await shot("cdp_xiaojudan.png");

// keyboard free-move test (W forward + E up)
const p0 = await evaluate(`Scene3D.getCamera().position.toArray()`);
await evaluate(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" })); window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));`);
await sleep(700);
await evaluate(`window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW" })); window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyE" }));`);
await sleep(250);
const p1 = await evaluate(`Scene3D.getCamera().position.toArray()`);
console.log("moveTest", JSON.stringify({ p0: p0.map(v => +v.toFixed(2)), p1: p1.map(v => +v.toFixed(2)) }));

// console events
console.log("events", events.length);
for (const e of events.slice(0, 10)) {
  console.log(e.method, JSON.stringify(e.params).slice(0, 400));
}

ws.close();
child.kill();
