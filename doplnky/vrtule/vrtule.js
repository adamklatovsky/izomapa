// Doplněk „Větrné elektrárny“: animovaná 3D gondola, kužel náboje, 3 listy rotoru s červenými špičkami,
// vržený animovaný stín na terén a noční letecké výstražné světlo.
// Při tubus: true (výchozí) kreslí i kónický tubus – funguje tedy na každé mapě bez nového renderu.
// Směr gondoly a otáčky rotoru se plynule řídí skutečným větrem (view.wind z Open-Meteo, při "vitr": true)
// a počasím; bez něj použije výchozí SZ vítr shodný s kouřem z komínů a plachetnicemi.
// Lokální záznam v mista.json (do 35 m) přepíše obecný název a popisek z OSM.
(() => {
  const ID = 'vrtule';
  const Izomapa = window.Izomapa;
  if (!Izomapa) return;

  // Stejný vektor slunce jako THREE.Vector3(0.38, 0.62, 0.68) v render.html a kamera pro AZ=225°, EL=30° (geo.py)
  const SUN = (() => { const v = [0.38, -0.68, 0.62], n = Math.hypot(...v); return v.map((q) => q / n); })();
  const CAM_DIR = (() => { const v = [-1, -1, Math.SQRT2 / Math.sqrt(3)], n = Math.hypot(...v); return v.map((q) => q / n); })();
  const DEF_YAW = 3 * Math.PI / 4; // SZ vítr (fouká na JV / doprava po obrazovce, shodně s 89-kresleni.js a lode.js)

  const BODY_C = [234, 238, 244], BLADE_C = [242, 245, 248], TIP_RED = [212, 54, 44];
  const HUB_C = [238, 242, 246], TUBE_L = [235, 240, 246], TUBE_R = [210, 216, 224], COLLAR_C = [208, 216, 226];
  const TWO_PI = Math.PI * 2, THIRD_PI = TWO_PI / 3;

  const shade = (rgb, nx, ny, nz, night) => {
    const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
    const dot = Math.max(0, (nx * SUN[0] + ny * SUN[1] + nz * SUN[2]) * inv);
    const lit = (0.64 + 0.40 * dot) * (1 - 0.56 * night);
    return `rgb(${Math.min(255, Math.max(0, Math.round(rgb[0] * lit)))},${Math.min(255, Math.max(0, Math.round(rgb[1] * lit)))},${Math.min(255, Math.max(0, Math.round(rgb[2] * lit)))})`;
  };

  const drawPoly = (ctx, pts, col, stroke, lw) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  };

  // Sjednocení orientace vrcholů podcest na stejné znaménko (CW), aby se v jednom nonzero ctx.fill() nevyrušily dírou
  const addPolyPath = (ctx, pts) => {
    const n = pts.length;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      s += a[0] * b[1] - b[0] * a[1];
    }
    if (s >= 0) {
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < n; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    } else {
      ctx.moveTo(pts[n - 1][0], pts[n - 1][1]);
      for (let i = n - 2; i >= 0; i--) ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.closePath();
  };

  let unsub = null, unsubClick = null, pop = null, onKey = null, onPtr = null;

  Izomapa.registerPlugin(ID, {
    onInit(api) {
      const D = api.getPluginData(ID);
      if (!D || !(D.vrtule || []).length) return;
      const toImg = api.toImg, gz = api.gz;

      const closePop = () => { if (pop) { pop.remove(); pop = null; } };
      onKey = (e) => { if (e.key === 'Escape' && pop) closePop(); };
      onPtr = (e) => { if (pop && !pop.contains(e.target)) closePop(); };
      addEventListener('keydown', onKey);
      document.addEventListener('pointerdown', onPtr);

      // Předpočet neměnné výšky paty, náboje a koncové výšky stínu na terénu (bez zbytečných volání gz() v onFrame)
      const state = D.vrtule.map((v, i) => {
        const baseZ = gz(v.x, v.y);
        const hubZ = baseZ + v.h + 0.9;
        let tH = v.h / SUN[2];
        let shX = v.x - SUN[0] * tH, shY = v.y - SUN[1] * tH;
        const shGroundZ = gz(shX, shY);
        tH = Math.max(0, (hubZ - shGroundZ) / SUN[2]);
        shX = v.x - SUN[0] * tH; shY = v.y - SUN[1] * tH;
        const shTopZ = gz(shX, shY);
        const baseImg = toImg(v.x, v.y, baseZ);
        const topImg = toImg(v.x, v.y, baseZ + v.h);
        const hubImg = toImg(v.x, v.y, hubZ);
        const shTopImg = toImg(shX, shY, shTopZ);
        return {
          ...v,
          baseZ, hubZ, shGroundZ: shTopZ,
          baseImg, topImg, hubImg, shTopImg,
          phase: (i * 1.1 + 0.35) % TWO_PI,
          yaw: DEF_YAW,
          omega: 1.0,
        };
      });

      const drawn = [];
      const visList = [];
      const bladesBuf = [{ ca: 0, sa: 0, d: 0 }, { ca: 0, sa: 0, d: 0 }, { ca: 0, sa: 0, d: 0 }];

      unsub = api.onFrame((ctx, view) => {
        const { sx, ox, oy, dt, now, night, weather, wind } = view;
        drawn.length = 0;
        if (sx < 0.08) {
          if (pop) closePop();
          return;
        }

        // Cílový směr a síla větru ze stejného view.wind (Open-Meteo), které používá kouř z komínů
        let targetStrength;
        let targetYaw = DEF_YAW;
        if (wind && typeof wind.strength === 'number') {
          targetStrength = wind.strength;
          const e = (wind.dx - 2 * wind.dy) * 0.7071;
          const n = (-wind.dx - 2 * wind.dy) * 0.7071;
          if (Math.hypot(e, n) > 0.05) targetYaw = Math.atan2(-n, -e);
          if (weather === 'fog') targetStrength *= 0.3;
          else if (weather === 'rain' || weather === 'snow') targetStrength = Math.min(2.4, targetStrength * 1.35 + 0.25);
        } else {
          targetStrength = weather === 'rain' ? 1.85 : weather === 'snow' ? 1.55 : weather === 'fog' ? 0.22 : 0.95;
        }
        const targetOmega = targetStrength < 0.28 ? 0.06 : Math.min(3.4, 0.35 + targetStrength * 1.25);
        const kOmega = Math.min(1, dt * 1.8);
        const kYaw = Math.min(1, dt * 0.45);

        // Aktualizace fáze a azimutu globálně (před view.vis), aby sousední elektrárny v parku zůstaly synchronní
        visList.length = 0;
        for (let i = 0; i < state.length; i++) {
          const v = state[i];
          v.omega += (targetOmega - v.omega) * kOmega;
          v.phase = (v.phase + v.omega * dt) % TWO_PI;
          const diff = Math.atan2(Math.sin(targetYaw - v.yaw), Math.cos(targetYaw - v.yaw));
          v.yaw += diff * kYaw;
          // Okraj pokrývá i dlouhý stín na SZ (~1,45 × (h + r))
          const pad = Math.max(120, 1.45 * (v.h + v.r) / 0.2 * sx + 40);
          if (view.vis(v.hubImg[0], v.hubImg[1], pad)) visList.push(v);
        }
        if (!visList.length) return;

        // Seřadit odzadu dopředu (vzestupně dle obrazovkové polohy paty baseImg[1]) pro správný překryv větrných parků
        if (visList.length > 1) visList.sort((a, b) => a.baseImg[1] - b.baseImg[1]);

        const lw = Math.max(0.6, 0.7 * sx);
        const edgeCol = `rgba(60,68,78,${(0.45 * (1 - 0.5 * night)).toFixed(2)})`;
        const bladeEdge = `rgba(74,82,94,${(0.48 * (1 - 0.45 * night)).toFixed(2)})`;
        const shAlpha = weather === 'fog' ? 0 : (weather === 'rain' || weather === 'snow' ? 0.14 : 0.28) * Math.max(0, 1 - night * 1.35);

        const toScr = (x, y, z) => {
          const p = toImg(x, y, z);
          return [ox + p[0] * sx, oy + p[1] * sx];
        };

        // 1. PRŮCHOD: všechny stíny (v jedné cestě na elektrárnu -> nulové zdvojení průhlednosti a stín nikdy nepřebije jiný tubus)
        if (shAlpha > 0.02) {
          ctx.fillStyle = `rgba(18,26,34,${shAlpha.toFixed(2)})`;
          for (let vi = 0; vi < visList.length; vi++) {
            const v = visList[vi];
            const fx = Math.cos(v.yaw), fy = Math.sin(v.yaw), rx = -fy, ry = fx;
            const shZ = v.shGroundZ;
            const shPt = (fl, rt, up) => {
              const wx = v.x + fx * fl + rx * rt, wy = v.y + fy * fl + ry * rt, wz = v.hubZ + up;
              const t = Math.max(0, (wz - shZ) / SUN[2]);
              return toScr(wx - SUN[0] * t, wy - SUN[1] * t, shZ);
            };
            ctx.beginPath();
            if (v.tubus !== false) {
              // Lichoběžník stínu tubusu přesně od paty (žádný kulatý přesah před věž)
              const bx = ox + v.baseImg[0] * sx, by = oy + v.baseImg[1] * sx;
              const tx = ox + v.shTopImg[0] * sx, ty = oy + v.shTopImg[1] * sx;
              const dx = tx - bx, dy = ty - by, dl = Math.hypot(dx, dy) || 1;
              const nx = -dy / dl, ny = dx / dl;
              const r0 = Math.max(1.2, (1.9 / 0.2) * sx * 0.55);
              const r1 = Math.max(0.7, (1.0 / 0.2) * sx * 0.55);
              addPolyPath(ctx, [[bx + nx * r0, by + ny * r0], [bx - nx * r0, by - ny * r0], [tx - nx * r1, ty - ny * r1], [tx + nx * r1, ty + ny * r1]]);
            }
            // Stín gondoly
            addPolyPath(ctx, [shPt(-3.2, -1.35, 0.2), shPt(2.2, -1.35, 0.2), shPt(2.2, 1.35, 0.2), shPt(-3.2, 1.35, 0.2)]);
            // Stíny 3 rotujících listů
            const R = v.r, bF = 2.7;
            for (let i = 0; i < 3; i++) {
              const a = v.phase + i * THIRD_PI;
              const ca = Math.cos(a), sa = Math.sin(a), tr = -sa, tu = ca;
              addPolyPath(ctx, [
                shPt(bF, ca * 0.6 - tr * 0.65, sa * 0.6 - tu * 0.65),
                shPt(bF, ca * (R * 0.25) - tr * 1.25, sa * (R * 0.25) - tu * 1.25),
                shPt(bF, ca * R - tr * 0.26, sa * R - tu * 0.26),
                shPt(bF, ca * R + tr * 0.26, sa * R + tu * 0.26),
                shPt(bF, ca * (R * 0.25) + tr * 0.70, sa * (R * 0.25) + tu * 0.70),
                shPt(bF, ca * 0.6 + tr * 0.65, sa * 0.6 + tu * 0.65),
              ]);
            }
            ctx.fill();
          }
        }

        // 2. PRŮCHOD: 3D tělesa (tubus, gondola, 3 listy, náboj, noční maják) se správným hloubkovým pořadím
        const blinkOn = night > 0.22 && Math.sin(now / 1000 * Math.PI * 1.4) > 0.15;
        const tubeColL = shade(TUBE_L, -0.4, -0.8, 0.2, night);
        const tubeColR = shade(TUBE_R, 0.7, -0.3, 0.2, night);
        const collarCol = shade(COLLAR_C, 0.2, -0.7, 0.3, night);
        const topFaceCol = shade(BODY_C, 0, 0, 1, night);

        for (let vi = 0; vi < visList.length; vi++) {
          const v = visList[vi];
          const fx = Math.cos(v.yaw), fy = Math.sin(v.yaw), rx = -fy, ry = fx;
          const bx = ox + v.baseImg[0] * sx, by = oy + v.baseImg[1] * sx;
          const tx = ox + v.topImg[0] * sx, ty = oy + v.topImg[1] * sx;
          const P = (fl, rt, up) => toScr(v.x + fx * fl + rx * rt, v.y + fy * fl + ry * rt, v.hubZ + up);
          const camDot = fx * CAM_DIR[0] + fy * CAM_DIR[1];
          const rotorInFront = camDot >= -0.05;
          const rBot = Math.max(1.6, (2.1 / 0.2) * sx);
          const rTop = Math.max(1.0, (1.1 / 0.2) * sx);

          const drawTower = () => {
            if (v.tubus === false) return;
            drawPoly(ctx, [[bx - rBot, by], [bx + rBot * 0.15, by], [tx + rTop * 0.15, ty], [tx - rTop, ty]], tubeColL);
            drawPoly(ctx, [[bx + rBot * 0.15, by], [bx + rBot, by], [tx + rTop, ty], [tx + rTop * 0.15, ty]], tubeColR);
            ctx.strokeStyle = edgeCol;
            ctx.lineWidth = lw;
            ctx.beginPath();
            ctx.moveTo(bx - rBot, by); ctx.lineTo(tx - rTop, ty);
            ctx.moveTo(bx + rBot, by); ctx.lineTo(tx + rTop, ty);
            ctx.stroke();
            const rCol = rTop * 1.12, cH = Math.max(1.0, (0.7 / 0.2) * sx);
            drawPoly(ctx, [[tx - rCol, ty + cH * 0.5], [tx + rCol, ty + cH * 0.5], [tx + rCol, ty - cH * 0.5], [tx - rCol, ty - cH * 0.5]], collarCol, edgeCol, lw);
          };

          const drawNacelle = () => {
            const fl0 = -3.2, fl1 = 2.0, w = 1.35, z0 = -1.1, z1 = 1.35;
            if (camDot > 0) drawPoly(ctx, [P(fl1, -w, z0), P(fl1, w, z0), P(fl1, w, z1), P(fl1, -w, z1)], shade(BODY_C, fx, fy, 0, night), edgeCol, lw);
            else drawPoly(ctx, [P(fl0, w, z0), P(fl0, -w, z0), P(fl0, -w, z1), P(fl0, w, z1)], shade(BODY_C, -fx, -fy, 0, night), edgeCol, lw);
            const rDot = rx * CAM_DIR[0] + ry * CAM_DIR[1];
            if (rDot > 0) drawPoly(ctx, [P(fl1, w, z0), P(fl0, w, z0), P(fl0, w, z1), P(fl1, w, z1)], shade(BODY_C, rx, ry, 0, night), edgeCol, lw);
            else drawPoly(ctx, [P(fl0, -w, z0), P(fl1, -w, z0), P(fl1, -w, z1), P(fl0, -w, z1)], shade(BODY_C, -rx, -ry, 0, night), edgeCol, lw);
            drawPoly(ctx, [P(fl0, -w, z1), P(fl1, -w, z1), P(fl1, w, z1), P(fl0, w, z1)], topFaceCol, edgeCol, lw);
          };

          const drawSpinner = () => {
            const [hx, hy] = P(3.0, 0, 0);
            const hr = Math.max(1.8, (1.45 / 0.2) * sx);
            ctx.beginPath();
            ctx.arc(hx, hy, hr, 0, TWO_PI);
            ctx.fillStyle = shade(HUB_C, rotorInFront ? fx : -fx, rotorInFront ? fy : -fy, 0.4, night);
            ctx.fill();
            ctx.strokeStyle = bladeEdge;
            ctx.lineWidth = lw;
            ctx.stroke();
          };

          const drawBlades = () => {
            const R = v.r, bF = 2.7, nSign = rotorInFront ? 1 : -1;
            for (let i = 0; i < 3; i++) {
              const a = v.phase + i * THIRD_PI;
              const ca = Math.cos(a), sa = Math.sin(a);
              bladesBuf[i].ca = ca; bladesBuf[i].sa = sa;
              bladesBuf[i].d = rx * ca * CAM_DIR[0] + ry * ca * CAM_DIR[1] + sa * CAM_DIR[2];
            }
            bladesBuf.sort((a, b) => a.d - b.d);
            const r0 = 0.7, r1 = R * 0.22, rRed = R * 0.84;
            for (let i = 0; i < 3; i++) {
              const ca = bladesBuf[i].ca, sa = bladesBuf[i].sa, tr = -sa, tu = ca;
              const bodyPts = [
                P(bF, ca * r0 - tr * 0.62, sa * r0 - tu * 0.62),
                P(bF, ca * r1 - tr * 1.35, sa * r1 - tu * 1.35),
                P(bF, ca * rRed - tr * 0.47, sa * rRed - tu * 0.47),
                P(bF, ca * rRed + tr * 0.25, sa * rRed + tu * 0.25),
                P(bF, ca * r1 + tr * 0.74, sa * r1 + tu * 0.74),
                P(bF, ca * r0 + tr * 0.62, sa * r0 + tu * 0.62),
              ];
              const tipPts = [
                bodyPts[2],
                P(bF, ca * R - tr * 0.24, sa * R - tu * 0.24),
                P(bF, ca * R + tr * 0.24, sa * R + tu * 0.24),
                bodyPts[3],
              ];
              const nx = nSign * fx * 0.75 + rx * tr * 0.35;
              const ny = nSign * fy * 0.75 + ry * tr * 0.35;
              const nz = tu * 0.35 + 0.25;
              drawPoly(ctx, bodyPts, shade(BLADE_C, nx, ny, nz, night), bladeEdge, lw);
              drawPoly(ctx, tipPts, shade(TIP_RED, nx, ny, nz, night), bladeEdge, lw);
            }
          };

          // Hloubkové pořadí bez Escherova efektu: při větru od SV je rotor za věží, takže tubus a gondola jej částečně zakrývají
          if (rotorInFront) {
            drawTower();
            drawNacelle();
            drawBlades();
            drawSpinner();
          } else {
            drawSpinner();
            drawBlades();
            drawTower();
            drawNacelle();
          }

          if (blinkOn) {
            const [lx, ly] = P(-2.2, 0, 1.85);
            const gr = Math.max(4, 14 * sx);
            const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, gr);
            const al = Math.min(0.85, (night - 0.18) * 1.1);
            g.addColorStop(0, `rgba(255,58,42,${al.toFixed(2)})`);
            g.addColorStop(1, 'rgba(255,58,42,0)');
            ctx.fillStyle = g;
            ctx.fillRect(lx - gr, ly - gr, gr * 2, gr * 2);
            ctx.fillStyle = '#ff4a38';
            ctx.beginPath();
            ctx.arc(lx, ly, Math.max(1.4, 2.2 * sx), 0, TWO_PI);
            ctx.fill();
          }

          const hitR = Math.max(12, Math.min(48, (v.r * 0.38 / 0.2) * sx));
          const shaftHalfW = Math.max(5, rBot + 3);
          drawn.push({ v, bx, by, tx, ty, hitR, shaftHalfW });
        }
      }, { layer: 'world', priority: 5 });

      unsubClick = api.onMapClick?.((e) => {
        closePop();
        const r = document.getElementById('osd')?.getBoundingClientRect();
        const hit = [...drawn].reverse().find(({ v, bx, by, tx, ty, hitR, shaftHalfW }) => {
          const inHub = Math.hypot(e.screenX - tx, e.screenY - ty) <= hitR;
          if (inHub) return true;
          const inShaft = Math.abs(e.screenX - tx) <= shaftHalfW && e.screenY >= ty - 6 && e.screenY <= by + 6;
          return inShaft && !api.occluded(v.x, v.y, v.baseZ + 2, 1.5, 4);
        });
        if (!r || !hit) return false;
        const V = hit.v;
        // Při tubus: false a kliknutí na samotný 3D tubus (mimo širokou zónu rotoru) předat klik dominantě v dlaždicích
        if (V.tubus === false && Math.abs(e.screenX - hit.tx) <= hit.shaftHalfW && e.screenY >= hit.ty - 6 && e.screenY <= hit.by + 6) {
          return false;
        }

        document.getElementById('cardClose')?.click();
        pop = document.createElement('div');
        pop.style.cssText = 'position:fixed;z-index:50;max-width:280px;padding:9px 11px;border-radius:6px;background:rgba(24,26,32,.94);color:#f2f2ee;'
          + 'font:13px/1.38 system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.45)';
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;align-items:flex-start;justify-content:space-between;gap:8px';
        const b = document.createElement('b');
        b.textContent = V.nazev || 'Větrná elektrárna';
        const xBtn = document.createElement('button');
        xBtn.type = 'button';
        xBtn.textContent = '×';
        xBtn.setAttribute('aria-label', 'Zavřít');
        xBtn.style.cssText = 'background:none;border:0;color:#c8ccd4;font:16px/1 system-ui,sans-serif;cursor:pointer;padding:0 2px';
        xBtn.addEventListener('click', closePop);
        head.append(b, xBtn);
        pop.appendChild(head);
        if (V.popis) {
          const d = document.createElement('div');
          d.style.marginTop = '4px';
          d.textContent = V.popis;
          pop.appendChild(d);
        }
        const info = [`Výška osy: ${V.h} m`, `průměr rotoru: ${Math.round(V.r * 2)} m`];
        if (V.vykon) info.push(`výkon: ${V.vykon}`);
        const meta = document.createElement('div');
        meta.style.cssText = 'opacity:0.82;margin-top:4px;font-size:12px';
        meta.textContent = info.join(', ');
        pop.appendChild(meta);
        document.body.appendChild(pop);

        if (matchMedia('(max-width: 640px)').matches) {
          Object.assign(pop.style, { left: '8px', right: '8px', maxWidth: 'none', bottom: 'calc(72px + env(safe-area-inset-bottom, 0px))' });
        } else {
          const left = Math.max(8, Math.min(r.left + e.screenX + 12, innerWidth - pop.offsetWidth - 8));
          const top = Math.max(8, Math.min(r.top + e.screenY - 60, innerHeight - pop.offsetHeight - 8));
          pop.style.left = `${left}px`;
          pop.style.top = `${top}px`;
        }
        return true;
      }, { priority: 4 });
    },
    onDestroy() {
      if (unsub) unsub();
      if (unsubClick) unsubClick();
      if (onKey) removeEventListener('keydown', onKey);
      if (onPtr) document.removeEventListener('pointerdown', onPtr);
      if (pop) { pop.remove(); pop = null; }
    },
  });
})();
