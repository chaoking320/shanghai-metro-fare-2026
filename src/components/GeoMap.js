/**
 * 模式 2：真实地理地图（动态懒加载 Leaflet + 高德 GCJ-02 瓦片）
 * 只有在用户切换到“真实地理地图”时才加载 Leaflet CSS/JS
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { diffColor, fareBandColor } from './TopoMap.js';
import { circleTierColor } from '../core/commuteCircle.js';

export function createGeoMap(containerEl, tooltipEl, { data, onPickStation }) {
  containerEl.classList.add('amap-soft-tiles');

  const map = L.map(containerEl, {
    center: [31.2304, 121.4737],
    zoom: 11,
    minZoom: 9,
    maxZoom: 16,
    zoomControl: false,
    preferCanvas: true,
  });

  const renderer = L.canvas({ padding: 0.5 });

  // 高德 GCJ-02 矢量瓦片，与 station.lng/lat 零偏移对齐
  L.tileLayer('https://wprd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&style=7&x={x}&y={y}&z={z}', {
    subdomains: '1234',
    maxZoom: 18,
    attribution: '底图 © 高德地图',
  }).addTo(map);

  const linesGroup = L.layerGroup().addTo(map);
  const circleGroup = L.layerGroup().addTo(map);
  const routeGroup = L.layerGroup().addTo(map);
  const nodesGroup = L.layerGroup().addTo(map);

  // 绘制线路折线（使用真实地理站点经纬度序列）
  const linePolys = [];
  for (const l of data.lines) {
    if (l.stations.length < 2) continue;
    const latlngs = l.stations.map((sid) => {
      const s = data.stations[sid];
      return [s.lat, s.lng];
    });
    if (l.loop) latlngs.push(latlngs[0]);

    const poly = L.polyline(latlngs, {
      renderer,
      color: l.color,
      weight: l.nonAdj ? 2.5 : 3.8,
      opacity: l.nonAdj ? 0.55 : 0.85,
      dashArray: l.nonAdj ? '6 6' : null,
    }).addTo(linesGroup);
    linePolys.push({ l, poly });
  }

  // 绘制站点圆点
  const markers = new Map();
  let lastState = { originId: null, destId: null, radarMode: 'diff', djk: null, route: null };

  for (const st of data.stations) {
    const m = L.circleMarker([st.lat, st.lng], {
      renderer,
      radius: st.t || st.vt ? 5.5 : 4,
      color: st.vt ? '#c83e2b' : '#334155',
      weight: 1.5,
      fillColor: '#ffffff',
      fillOpacity: 1,
    }).addTo(nodesGroup);

    m.on('click', () => onPickStation(st.id));
    m.on('mouseover', (e) => {
      const { originId, djk } = lastState;
      const lineNames = [...new Set(st.lines.map((lid) => data.lines[lid].name))].join(' · ');
      let extra = '';
      if (st.reg === 0) {
        extra = `<div style="color:#7dd3fc;margin-top:3px">市域/磁浮专属站 · 本次不调价</div>`;
      } else if (originId !== null && djk) {
        if (st.id === originId) {
          extra = `<div style="color:#38bdf8;margin-top:3px;font-weight:700">当前起点站</div>`;
        } else {
          const fo = djk.oldFares[st.id];
          const fn = djk.newFares[st.id];
          const df = djk.diffs[st.id];
          extra = `<div style="margin-top:3px">约 ${djk.dist[st.id].toFixed(1)} km · 旧 ¥${fo} → 新 ¥${fn} (${
            df > 0 ? '+' + df : '不变'
          })</div>`;
        }
      }
      tooltipEl.innerHTML = `<div style="font-weight:700">${st.n}</div><div style="color:#cbd5e1;font-size:11.5px">${lineNames}</div>${extra}`;
      tooltipEl.hidden = false;
      const pt = e.containerPoint;
      tooltipEl.style.left = `${Math.min(containerEl.clientWidth - 210, pt.x + 14)}px`;
      tooltipEl.style.top = `${Math.max(8, pt.y - 12)}px`;
    });
    m.on('mouseout', () => {
      tooltipEl.hidden = true;
    });

    markers.set(st.id, m);
  }

  function render(state) {
    lastState = state;
    const {
      originId,
      destId,
      radarMode,
      djk,
      route,
      circleStats,
      circleHideOutside,
      circleCompareOld,
    } = state;
    const hasOrigin = originId !== null && djk !== null;
    const hasRoute = route !== null;
    const isCircle = radarMode === 'circle' && hasOrigin && !hasRoute && Boolean(circleStats);

    circleGroup.clearLayers();

    for (const { l, poly } of linePolys) {
      poly.setStyle({
        opacity: isCircle
          ? circleHideOutside
            ? 0.06
            : 0.22
          : hasRoute
          ? 0.25
          : hasOrigin && radarMode !== 'line'
          ? 0.4
          : l.nonAdj
          ? 0.55
          : 0.85,
      });
    }

    if (isCircle) {
      const oSt = data.stations[originId];
      if (oSt) {
        L.circle([oSt.lat, oSt.lng], {
          renderer,
          radius: circleStats.cutoffKm * 1000,
          color: '#475569',
          weight: 1.8,
          dashArray: '6 6',
          fillColor: '#0284c7',
          fillOpacity: 0.05,
          interactive: false,
        }).addTo(circleGroup);
      }
      if (circleCompareOld) {
        for (const e of circleStats.lostEdges) {
          const s1 = data.stations[e.u];
          const s2 = data.stations[e.v];
          if (!s1 || !s2) continue;
          L.polyline([[s1.lat, s1.lng], [s2.lat, s2.lng]], {
            renderer,
            color: '#ef4444',
            weight: 2.8,
            dashArray: '5 5',
            opacity: 0.6,
            interactive: false,
          }).addTo(circleGroup);
        }
      }
      for (const e of circleStats.reachableEdges) {
        const s1 = data.stations[e.u];
        const s2 = data.stations[e.v];
        if (!s1 || !s2) continue;
        L.polyline([[s1.lat, s1.lng], [s2.lat, s2.lng]], {
          renderer,
          color: e.color,
          weight: 4.5,
          opacity: 0.92,
          interactive: false,
        }).addTo(circleGroup);
      }
    }

    for (const st of data.stations) {
      const m = markers.get(st.id);
      if (isCircle) {
        const inReach = circleStats.reachableIds.has(st.id);
        const inLost = circleCompareOld && circleStats.lostIds.has(st.id);
        if (st.id === originId) {
          m.setStyle({ radius: 9, fillColor: '#0284c7', color: '#ffffff', weight: 2.5, opacity: 1, fillOpacity: 1 });
          m.bringToFront();
        } else if (inReach) {
          m.setStyle({
            radius: st.t ? 6 : 4.8,
            fillColor: circleTierColor(djk.newFares[st.id]),
            color: '#ffffff',
            weight: 1.4,
            opacity: 1,
            fillOpacity: 1,
          });
          m.bringToFront();
        } else if (inLost) {
          m.setStyle({
            radius: 4.5,
            fillColor: '#fff1f2',
            color: '#ef4444',
            weight: 1.8,
            opacity: 0.9,
            fillOpacity: 0.9,
          });
        } else if (circleHideOutside) {
          m.setStyle({ radius: 0, opacity: 0, fillOpacity: 0 });
        } else {
          m.setStyle({ radius: 3.5, fillColor: '#cbd5e1', color: '#94a3b8', weight: 1, opacity: 0.4, fillOpacity: 0.4 });
        }
        continue;
      }

      if (st.id === originId) {
        m.setStyle({ radius: 8.5, fillColor: '#0284c7', color: '#ffffff', weight: 2.5, opacity: 1, fillOpacity: 1 });
        m.bringToFront();
      } else if (st.id === destId) {
        m.setStyle({ radius: 8.5, fillColor: '#c83e2b', color: '#ffffff', weight: 2.5, opacity: 1, fillOpacity: 1 });
        m.bringToFront();
      } else if (hasOrigin && st.reg === 1 && radarMode !== 'line') {
        const col =
          radarMode === 'diff'
            ? diffColor(djk.diffs[st.id])
            : fareBandColor(djk.newFares[st.id]);
        m.setStyle({ radius: st.t ? 5.8 : 4.5, fillColor: col, color: '#ffffff', weight: 1.2, opacity: 1, fillOpacity: 1 });
      } else {
        m.setStyle({
          radius: st.t || st.vt ? 5.2 : 3.8,
          fillColor: '#ffffff',
          color: st.vt ? '#c83e2b' : '#475569',
          weight: 1.5,
          opacity: 1,
          fillOpacity: 1,
        });
      }
    }

    routeGroup.clearLayers();
    if (hasRoute) {
      const latlngs = route.path.map((sid) => {
        const s = data.stations[sid];
        return [s.lat, s.lng];
      });
      L.polyline(latlngs, { renderer, color: '#0f172a', weight: 9, opacity: 0.16 }).addTo(routeGroup);
      L.polyline(latlngs, { renderer, color: '#c83e2b', weight: 5, opacity: 0.95 }).addTo(routeGroup);
    }
  }

  function fitCurrent(state) {
    if (state.route) {
      const bounds = L.latLngBounds(
        state.route.path.map((sid) => {
          const s = data.stations[sid];
          return [s.lat, s.lng];
        })
      );
      map.fitBounds(bounds, { padding: [45, 45], maxZoom: 13 });
    } else if (state.radarMode === 'circle' && state.circleStats && state.originId !== null) {
      const ids = state.circleCompareOld
        ? [...state.circleStats.reachableIds, ...state.circleStats.lostIds]
        : [...state.circleStats.reachableIds];
      const latlngs = ids
        .map((sid) => data.stations[sid])
        .filter(Boolean)
        .map((s) => [s.lat, s.lng]);
      if (latlngs.length > 1) {
        map.fitBounds(L.latLngBounds(latlngs), { padding: [36, 36], maxZoom: 13 });
      } else {
        const s = data.stations[state.originId];
        map.setView([s.lat, s.lng], 12);
      }
    } else if (state.originId !== null) {
      const s = data.stations[state.originId];
      map.setView([s.lat, s.lng], 12);
    } else {
      map.setView([31.2304, 121.4737], 11);
    }
  }

  return {
    render,
    fitCurrent,
    invalidate: () => map.invalidateSize(),
    zoomIn: () => map.zoomIn(),
    zoomOut: () => map.zoomOut(),
    resetView: () => map.setView([31.2304, 121.4737], 11),
  };
}
