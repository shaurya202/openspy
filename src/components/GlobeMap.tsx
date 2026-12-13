"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import maplibregl from "maplibre-gl";
import type { CandidateLocation, LocateResult } from "@/types/openspy";
import { createGeodesicCircleGeoJSON, isValidCoord } from "@/lib/geo-utils";

export interface GlobeMapHandle {
  flyToResult: (result: LocateResult) => void;
  flyToCandidate: (candidate: CandidateLocation) => void;
  resetOrbitalView: () => void;
  captureSnapshot: () => string | null;
}

interface GlobeMapProps {
  result: LocateResult | null;
  activeCandidateRank: number | null;
  onSelectCandidate?: (candidate: CandidateLocation) => void;
  isScanning?: boolean;
}

const GLOBE_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  projection: { type: "globe" },
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sprite: "https://tiles.openfreemap.org/sprites/ofm_f384/ofm",
  sky: {
    "sky-color": "#0c0d0f",
    "sky-horizon-blend": 0.36,
    "horizon-color": "#262015",
    "horizon-fog-blend": 0.45,
    "fog-color": "#111214",
    "fog-ground-blend": 0.25,
    "atmosphere-blend": [
      "interpolate",
      ["linear"],
      ["zoom"],
      0,
      0.85,
      6,
      0.45,
      11,
      0,
    ],
  },
  sources: {
    "arcgis-satellite": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
    },
    openmaptiles: {
      type: "vector",
      url: "https://tiles.openfreemap.org/planet",
      attribution: "© OpenFreeMap © OpenStreetMap",
    },
  },
  layers: [
    {
      id: "satellite-imagery",
      type: "raster",
      source: "arcgis-satellite",
      paint: {
        "raster-saturation": -0.06,
        "raster-contrast": 0.06,
      },
    },
    {
      id: "boundary-state",
      type: "line",
      source: "openmaptiles",
      "source-layer": "boundary",
      minzoom: 4,
      filter: [
        "all",
        [">=", ["get", "admin_level"], 3],
        ["<=", ["get", "admin_level"], 6],
        ["!=", ["get", "maritime"], 1],
      ],
      paint: {
        "line-color": "rgba(148, 163, 184, 0.28)",
        "line-dasharray": [2, 2],
        "line-width": 1,
      },
    },
    {
      id: "boundary-country",
      type: "line",
      source: "openmaptiles",
      "source-layer": "boundary",
      filter: [
        "all",
        ["==", ["get", "admin_level"], 2],
        ["!=", ["get", "maritime"], 1],
      ],
      paint: {
        "line-color": "rgba(245, 184, 46, 0.34)",
        "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.7, 6, 1.4],
      },
    },
    {
      id: "building-3d",
      type: "fill-extrusion",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 14,
      filter: ["!", ["has", "hide_3d"]],
      paint: {
        "fill-extrusion-base": ["get", "render_min_height"],
        "fill-extrusion-height": ["get", "render_height"],
        "fill-extrusion-color": "rgba(203, 213, 225, 0.72)",
        "fill-extrusion-opacity": 0.56,
      },
    },
    {
      id: "road-label",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "transportation_name",
      minzoom: 13,
      layout: {
        "symbol-placement": "line",
        "text-field": [
          "coalesce",
          ["get", "name:latin"],
          ["get", "name_en"],
          ["get", "name"],
        ],
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
      },
      paint: {
        "text-color": "#e2e8f0",
        "text-halo-color": "rgba(6, 8, 12, 0.9)",
        "text-halo-width": 1.4,
      },
    },
    {
      id: "label-city",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "place",
      minzoom: 3,
      filter: ["==", ["get", "class"], "city"],
      layout: {
        "text-field": [
          "coalesce",
          ["get", "name_en"],
          ["get", "name:latin"],
          ["get", "name"],
        ],
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 3, 10, 10, 15],
        "text-max-width": 8,
      },
      paint: {
        "text-color": "#f1f5f9",
        "text-halo-color": "rgba(6, 8, 12, 0.88)",
        "text-halo-width": 1.4,
      },
    },
    {
      id: "label-country",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "place",
      minzoom: 1,
      maxzoom: 7,
      filter: [
        "all",
        ["==", ["get", "class"], "country"],
        ["<=", ["get", "rank"], 2],
      ],
      layout: {
        "text-field": [
          "coalesce",
          ["get", "name_en"],
          ["get", "name:latin"],
          ["get", "name"],
        ],
        "text-font": ["Noto Sans Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 1, 9, 5, 14],
        "text-transform": "uppercase",
        "text-letter-spacing": 0.12,
      },
      paint: {
        "text-color": "rgba(226, 232, 240, 0.82)",
        "text-halo-color": "rgba(6, 8, 12, 0.9)",
        "text-halo-width": 1.5,
      },
    },
  ],
};

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

export const GlobeMap = forwardRef<GlobeMapHandle, GlobeMapProps>(
  function GlobeMap(
    { result, activeCandidateRank, onSelectCandidate, isScanning },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const markersRef = useRef<maplibregl.Marker[]>([]);
    const idleSpinRef = useRef<boolean>(true);
    const reducedMotionRef = useRef<boolean>(false);
    const isScanningRef = useRef<boolean>(Boolean(isScanning));
    const onSelectCandidateRef = useRef(onSelectCandidate);
    const [mapReady, setMapReady] = useState(false);

    useEffect(() => {
      isScanningRef.current = Boolean(isScanning);
    }, [isScanning]);

    useEffect(() => {
      onSelectCandidateRef.current = onSelectCandidate;
    }, [onSelectCandidate]);

    const clearMarkers = () => {
      for (const m of markersRef.current) {
        m.remove();
      }
      markersRef.current = [];
    };

    const updateGeoOverlays = (res: LocateResult | null) => {
      const map = mapRef.current;
      if (!map || !map.isStyleLoaded()) return;

      const radarSrc = map.getSource("openspy-radar") as
        | maplibregl.GeoJSONSource
        | undefined;
      const arcsSrc = map.getSource("openspy-arcs") as
        | maplibregl.GeoJSONSource
        | undefined;

      if (!res || res.status === "refused_private") {
        radarSrc?.setData(EMPTY_FC);
        arcsSrc?.setData(EMPTY_FC);
        return;
      }

      if (res.confidence_tier === "neighborhood_radius") {
        if (!isValidCoord(res.lat, res.lng)) {
          radarSrc?.setData(EMPTY_FC);
          arcsSrc?.setData(EMPTY_FC);
          return;
        }
        const circle = createGeodesicCircleGeoJSON(
          res.lng,
          res.lat,
          Math.max(2000, Math.min(15000, res.radius_meters))
        );
        radarSrc?.setData({
          type: "FeatureCollection",
          features: [circle],
        });
        arcsSrc?.setData(EMPTY_FC);
      } else if (res.confidence_tier === "verified_pin") {
        if (!isValidCoord(res.lat, res.lng)) {
          radarSrc?.setData(EMPTY_FC);
          arcsSrc?.setData(EMPTY_FC);
          return;
        }
        const ring = createGeodesicCircleGeoJSON(
          res.lng,
          res.lat,
          Math.max(40, Math.min(100, res.radius_meters || 65))
        );
        radarSrc?.setData({
          type: "FeatureCollection",
          features: [ring],
        });
        arcsSrc?.setData(EMPTY_FC);
      } else {
        // regional_candidates: draw soft uncertainty circles around valid top 3 + connecting lines
        const validCands = res.candidates.filter((c) =>
          isValidCoord(c.lat, c.lng)
        );
        const circles = validCands.map((c) =>
          createGeodesicCircleGeoJSON(c.lng, c.lat, 35_000)
        );
        radarSrc?.setData({
          type: "FeatureCollection",
          features: circles,
        });

        const coords = validCands.map((c) => [c.lng, c.lat]);
        if (coords.length >= 2) {
          arcsSrc?.setData({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: {},
                geometry: {
                  type: "LineString",
                  coordinates: coords,
                },
              },
            ],
          });
        } else {
          arcsSrc?.setData(EMPTY_FC);
        }
      }
    };

    const flyDuration = (ms: number) => (reducedMotionRef.current ? 0 : ms);

    const flyToResultInternal = (res: LocateResult) => {
      const map = mapRef.current;
      if (!map || res.status === "refused_private") return;
      idleSpinRef.current = false;
      const animate = !reducedMotionRef.current;

      if (res.confidence_tier === "verified_pin") {
        if (!isValidCoord(res.lat, res.lng)) return;
        map.flyTo({
          center: [res.lng, res.lat],
          zoom: 16.4,
          pitch: 56,
          bearing: -18,
          duration: flyDuration(3000),
          animate,
          essential: animate,
        });
      } else if (res.confidence_tier === "neighborhood_radius") {
        if (!isValidCoord(res.lat, res.lng)) return;
        const radiusKm = Math.max(2, (res.radius_meters || 5000) / 1000);
        const zoom = radiusKm <= 3 ? 12.6 : radiusKm <= 7 ? 11.4 : 10.4;
        map.flyTo({
          center: [res.lng, res.lat],
          zoom,
          pitch: 36,
          bearing: 0,
          duration: flyDuration(2700),
          animate,
          essential: animate,
        });
      } else if (res.candidates.length > 0) {
        const bounds = new maplibregl.LngLatBounds();
        const validCands = res.candidates.filter((c) =>
          isValidCoord(c.lat, c.lng)
        );
        for (const c of validCands) {
          bounds.extend([c.lng, c.lat]);
        }
        if (!bounds.isEmpty() && validCands.length > 0) {
          const ne = bounds.getNorthEast();
          const sw = bounds.getSouthWest();
          const span =
            Math.abs(ne.lng - sw.lng) + Math.abs(ne.lat - sw.lat);
          if (span < 0.05) {
            const top = validCands[0]!;
            map.flyTo({
              center: [top.lng, top.lat],
              zoom: 7.5,
              pitch: 20,
              duration: flyDuration(2500),
              animate,
              essential: animate,
            });
          } else {
            map.fitBounds(bounds, {
              // Desktop keeps the candidate pins clear of the side panels;
              // narrow screens must not reserve that much width.
              padding:
                window.innerWidth >= 1024
                  ? { top: 120, bottom: 120, left: 390, right: 410 }
                  : { top: 100, bottom: 100, left: 24, right: 24 },
              maxZoom: 7.5,
              duration: flyDuration(2600),
              animate,
              essential: animate,
            });
          }
        }
      }
    };

    useImperativeHandle(ref, () => ({
      flyToResult: (res) => {
        flyToResultInternal(res);
      },
      flyToCandidate: (cand) => {
        const map = mapRef.current;
        if (!map || !isValidCoord(cand.lat, cand.lng)) return;
        idleSpinRef.current = false;
        const animate = !reducedMotionRef.current;
        map.flyTo({
          center: [cand.lng, cand.lat],
          zoom: 8.2,
          pitch: 32,
          bearing: 0,
          duration: flyDuration(2100),
          animate,
          essential: animate,
        });
      },
      resetOrbitalView: () => {
        const map = mapRef.current;
        if (!map) return;
        idleSpinRef.current = !reducedMotionRef.current;
        const animate = !reducedMotionRef.current;
        map.flyTo({
          center: [12, 24],
          zoom: 1.85,
          pitch: 12,
          bearing: 0,
          duration: flyDuration(2200),
          animate,
          essential: animate,
        });
      },
      captureSnapshot: () => {
        const map = mapRef.current;
        if (!map) return null;
        try {
          return map.getCanvas().toDataURL("image/jpeg", 0.9);
        } catch {
          return null;
        }
      },
    }));

    useEffect(() => {
      if (!containerRef.current || mapRef.current) return;

      const map = new maplibregl.Map({
        container: containerRef.current,
        style: GLOBE_STYLE,
        center: [14, 24],
        zoom: 1.85,
        pitch: 10,
        bearing: 0,
        canvasContextAttributes: {
          antialias: true,
          preserveDrawingBuffer: true,
        },
        attributionControl: { compact: true },
      });

      map.addControl(
        new maplibregl.NavigationControl({ visualizePitch: true }),
        "bottom-right"
      );

      map.on("load", () => {
        map.addSource("openspy-radar", {
          type: "geojson",
          data: EMPTY_FC,
        });
        map.addSource("openspy-arcs", {
          type: "geojson",
          data: EMPTY_FC,
        });

        map.addLayer({
          id: "openspy-radar-fill",
          type: "fill",
          source: "openspy-radar",
          paint: {
            "fill-color": "#f5b82e",
            "fill-opacity": 0.14,
          },
        });

        map.addLayer({
          id: "openspy-radar-stroke",
          type: "line",
          source: "openspy-radar",
          paint: {
            "line-color": "#f5b82e",
            "line-width": 1.8,
            "line-dasharray": [3, 2],
            "line-opacity": 0.85,
          },
        });

        map.addLayer({
          id: "openspy-arcs-line",
          type: "line",
          source: "openspy-arcs",
          paint: {
            "line-color": "#f5b82e",
            "line-width": 1.4,
            "line-dasharray": [4, 4],
            "line-opacity": 0.78,
          },
        });

        setMapReady(true);
      });

      const stopIdle = () => {
        idleSpinRef.current = false;
      };
      map.on("mousedown", stopIdle);
      map.on("touchstart", stopIdle);
      map.on("wheel", stopIdle);

      const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      const syncMotionPref = () => {
        reducedMotionRef.current = motionQuery.matches;
        if (motionQuery.matches) idleSpinRef.current = false;
      };
      syncMotionPref();
      motionQuery.addEventListener("change", syncMotionPref);

      let frameId = 0;
      let lastTime = performance.now();
      const tickSpin = (now: number) => {
        const dt = Math.min(100, now - lastTime);
        lastTime = now;
        if (
          !reducedMotionRef.current &&
          idleSpinRef.current &&
          map.loaded() &&
          !map.isMoving()
        ) {
          const zoom = map.getZoom();
          if (zoom < 3.5) {
            const center = map.getCenter();
            const speed = isScanningRef.current ? 0.016 : 0.0045;
            map.setCenter([center.lng + dt * speed, center.lat]);
          }
        }
        frameId = requestAnimationFrame(tickSpin);
      };
      frameId = requestAnimationFrame(tickSpin);

      mapRef.current = map;

      return () => {
        motionQuery.removeEventListener("change", syncMotionPref);
        cancelAnimationFrame(frameId);
        clearMarkers();
        map.remove();
        mapRef.current = null;
      };
    }, []);

    // Render markers & radar overlays whenever result or activeCandidateRank updates
    useEffect(() => {
      if (!mapReady || !mapRef.current) return;
      const map = mapRef.current;

      clearMarkers();
      updateGeoOverlays(result);

      if (!result || result.status === "refused_private") {
        return;
      }

      if (result.confidence_tier === "verified_pin") {
        if (!isValidCoord(result.lat, result.lng)) return;
        map.setPaintProperty("openspy-radar-fill", "fill-color", "#63c77a");
        map.setPaintProperty("openspy-radar-stroke", "line-color", "#63c77a");

        const el = document.createElement("div");
        el.className = "relative flex items-center justify-center";
        el.innerHTML = `
          <div class="w-10 h-10 rounded-full border border-[#63c77a]/70 bg-[#63c77a]/15 animate-radar-pulse"></div>
          <div class="absolute w-3.5 h-3.5 rounded-full bg-[#63c77a] border-2 border-[#0c0d0f] shadow-[0_0_12px_rgba(99,199,122,0.85)]"></div>
          <div class="openspy-flap absolute left-5 top-1/2 -translate-y-1/2 whitespace-nowrap px-2 py-0.5 rounded-[2px] border border-[#63c77a]/55 text-[11px] font-mono uppercase tracking-wider text-[#63c77a] shadow-lg">
            ${escapeHtml(result.spot_name)}
          </div>
        `;
        const marker = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([result.lng, result.lat])
          .addTo(map);
        markersRef.current.push(marker);
      } else if (result.confidence_tier === "neighborhood_radius") {
        if (!isValidCoord(result.lat, result.lng)) return;
        map.setPaintProperty("openspy-radar-fill", "fill-color", "#f2ede0");
        map.setPaintProperty("openspy-radar-stroke", "line-color", "#f2ede0");

        const el = document.createElement("div");
        el.className = "relative flex items-center justify-center";
        el.innerHTML = `
          <div class="w-8 h-8 rounded-full border border-[#f2ede0]/70 bg-[#f2ede0]/12 animate-radar-pulse"></div>
          <div class="absolute w-3 h-3 rounded-full bg-[#f2ede0] border-2 border-[#0c0d0f] shadow-[0_0_10px_rgba(242,237,224,0.8)]"></div>
          <div class="openspy-flap absolute left-5 top-1/2 -translate-y-1/2 whitespace-nowrap px-2 py-0.5 rounded-[2px] border border-[#f2ede0]/45 text-[11px] font-mono uppercase tracking-wider text-[#f2ede0] shadow-lg">
            ${escapeHtml(result.city || result.spot_name)} · ${(result.radius_meters / 1000).toFixed(1)} km
          </div>
        `;
        const marker = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([result.lng, result.lat])
          .addTo(map);
        markersRef.current.push(marker);
      } else {
        map.setPaintProperty("openspy-radar-fill", "fill-color", "#f5b82e");
        map.setPaintProperty("openspy-radar-stroke", "line-color", "#f5b82e");

        for (const cand of result.candidates) {
          if (!isValidCoord(cand.lat, cand.lng)) continue;
          const isSelected = activeCandidateRank === cand.rank;
          const el = document.createElement("button");
          el.type = "button";
          el.className = `openspy-press group relative flex items-center gap-1.5 px-2 py-1 rounded-[2px] border font-mono text-[11px] transition-transform duration-150 ease-out cursor-pointer shadow-lg ${
            isSelected
              ? "bg-[#f5b82e] text-[#11100b] border-[#fce39d] scale-110 font-semibold z-20"
              : "openspy-flap text-[#f5b82e] border-[#f5b82e]/50 hover:border-[#f5b82e]"
          }`;
          el.innerHTML = `<span>#${cand.rank}</span><span>${cand.probability_percent}%</span>`;
          el.addEventListener("click", (e) => {
            e.stopPropagation();
            onSelectCandidateRef.current?.(cand);
          });
          const marker = new maplibregl.Marker({ element: el, anchor: "center" })
            .setLngLat([cand.lng, cand.lat])
            .addTo(map);
          markersRef.current.push(marker);
        }
      }
    }, [mapReady, result, activeCandidateRank]);

    return (
      <div className="relative w-full h-full bg-[#0c0d0f]">
        <div ref={containerRef} className="w-full h-full" />
        {/* Diagonal station transit sightline & warm matte vignette */}
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="pointer-events-none hidden md:block absolute inset-0 h-full w-full opacity-20"
        >
          <line
            x1="0"
            y1="8"
            x2="100"
            y2="92"
            stroke="#f5b82e"
            strokeWidth="0.12"
            strokeDasharray="1.2 1.6"
          />
        </svg>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_58%,rgba(10,11,13,0.68)_100%)]"
        />
      </div>
    );
  }
);

function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}
