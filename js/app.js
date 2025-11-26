// Mapa MTB Arauco V7
// - Base de datos en TRAILS (data/trails.js)
// - Panel limpio con doble botón KMZ/GPX
// - Métricas automáticas en header
// - Botón flotante para "solo ruta seleccionada"

let map;
let trailsGeoJSON = null;
let selectedTrailId = null;
let showOnlySelected = false;

function getDifficultyTagClass(difficulty) {
  if (!difficulty) return "";
  return difficulty.toLowerCase();
}

function getTypeTagClass(type) {
  if (!type) return "";
  return type.toLowerCase();
}

function formatDesnivel(ascent, descent) {
  if (
    ascent === null ||
    ascent === undefined ||
    descent === null ||
    descent === undefined
  ) {
    return "Desnivel por definir";
  }
  if (ascent === 0 && descent === 0) {
    return "Desnivel por definir";
  }
  return `+${ascent} m / -${descent} m`;
}

function initMap() {
  map = new maplibregl.Map({
    container: "map",
    style: {
      version: 8,
      sources: {
        osm: {
          type: "raster",
          tiles: [
            "https://a.tile.openstreetmap.org/{z}/{x}/{y}.png",
            "https://b.tile.openstreetmap.org/{z}/{x}/{y}.png",
            "https://c.tile.openstreetmap.org/{z}/{x}/{y}.png"
          ],
          tileSize: 256
        }
      },
      layers: [
        {
          id: "osm-base",
          type: "raster",
          source: "osm"
        }
      ]
    },
    center: [-73.3, -37.5],
    zoom: 8,
    maxZoom: 18,
    minZoom: 5
  });

  map.addControl(new maplibregl.NavigationControl(), "top-right");
  map.addControl(new maplibregl.ScaleControl(), "bottom-right");

  map.on("load", async () => {
    await loadGeoData();
    addTrailLayers();
    renderRutasList();
    actualizarResumen();
    setupMapInteractions();
  });
}

async function loadGeoData() {
  try {
    const resp = await fetch("rutas.geojson");
    const raw = await resp.json();

    const idsPermitidos = new Set(TRAILS.map((t) => t.id));

    const mergedFeatures = raw.features
      .filter((f) => idsPermitidos.has(f.properties.id))
      .map((f) => {
        const base = TRAILS.find((t) => t.id === f.properties.id);
        const p = f.properties || {};

        return {
          type: "Feature",
          geometry: f.geometry,
          properties: {
            id: base.id,
            nombre: base.name || p.nombre || "Ruta sin nombre",
            type: base.type,
            disciplina: base.type,
            club: base.club || p.club || "",
            dificultad: base.difficulty || p.dificultad || "",
            distancia_km: base.distanceKm ?? p.distancia_km ?? 0,
            desnivel_positivo: base.ascent ?? p.desnivel_positivo ?? null,
            desnivel_negativo: base.descent ?? p.desnivel_negativo ?? null,
            ubicacion: base.location || p.ubicacion || "",
            kmz: base.kmz || p.kmz || "",
            gpx: base.gpx || null
          }
        };
      });

    trailsGeoJSON = {
      type: "FeatureCollection",
      features: mergedFeatures
    };

    map.addSource("trails", {
      type: "geojson",
      data: trailsGeoJSON
    });
  } catch (err) {
    console.error("Error cargando rutas.geojson:", err);
    const el = document.getElementById("ruta-count");
    if (el) el.textContent = "Error cargando rutas";
  }
}

// Métricas header: "Mapa MTB Arauco – XX senderos disponibles · YY km totales"
function actualizarResumen() {
  const el = document.getElementById("ruta-count");
  if (!el || !TRAILS || !TRAILS.length) return;

  const totalSenderos = TRAILS.length;
  const totalKm = TRAILS.reduce(
    (acc, t) => acc + (t.distanceKm || 0),
    0
  );
  const totalKmRounded = totalKm.toFixed(1);

  el.textContent = `Mapa MTB Arauco – ${totalSenderos} senderos disponibles · ${totalKmRounded} km totales`;
}

function addTrailLayers() {
  if (!trailsGeoJSON || !map.getSource("trails")) return;

  // Líneas base
  if (!map.getLayer("trails-line")) {
    map.addLayer({
      id: "trails-line",
      type: "line",
      source: "trails",
      paint: {
        "line-width": 3,
        "line-color": [
          "case",
          ["==", ["get", "disciplina"], "DH"],
          "#c62828",
          "#2e7d32"
        ],
        "line-opacity": 0.6
      },
      layout: {
        "line-cap": "round",
        "line-join": "round"
      }
    });
  }

  // Línea seleccionada
  if (!map.getLayer("trails-selected")) {
    map.addLayer({
      id: "trails-selected",
      type: "line",
      source: "trails",
      paint: {
        "line-width": 6,
        "line-color": "#ffd600",
        "line-opacity": 0
      },
      layout: {
        "line-cap": "round",
        "line-join": "round"
      },
      filter: ["==", ["get", "id"], ""]
    });
  }

  // Puntos representativos
  const puntos = {
    type: "FeatureCollection",
    features: trailsGeoJSON.features.map((f) => {
      const geom = f.geometry;
      let coords = [];

      if (geom.type === "LineString") {
        coords = geom.coordinates;
      } else if (geom.type === "MultiLineString") {
        geom.coordinates.forEach((seg) => {
          coords = coords.concat(seg);
        });
      }

      let p = coords.length
        ? coords[Math.floor(coords.length / 2)]
        : [-73.3, -37.5];

      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: p },
        properties: { ...f.properties }
      };
    })
  };

  if (!map.getSource("trails-points")) {
    map.addSource("trails-points", {
      type: "geojson",
      data: puntos
    });

    map.addLayer({
      id: "trails-pins",
      type: "circle",
      source: "trails-points",
      paint: {
        "circle-radius": 4,
        "circle-color": "#111",
        "circle-stroke-width": 1,
        "circle-stroke-color": "#fff"
      }
    });
  }
}

// Panel lateral

function renderRutasList() {
  const cont = document.getElementById("rutas-list");
  if (!cont) return;

  cont.innerHTML = "";

  const sorted = [...TRAILS].sort((a, b) => {
    if (a.type !== b.type) {
      return a.type.localeCompare(b.type);
    }
    return a.name.localeCompare(b.name);
  });

  sorted.forEach((t) => {
    const card = createRutaCard(t);
    cont.appendChild(card);
  });
}

function createRutaCard(trail) {
  const card = document.createElement("div");
  card.className = "ruta-card";
  card.dataset.id = trail.id;

  const desnivelTxt = formatDesnivel(trail.ascent, trail.descent);

  card.innerHTML = `
    <div class="ruta-header">
      <h3>${trail.name}</h3>
      <div class="ruta-tags">
        <span class="tag tag-${getTypeTagClass(trail.type)}">${trail.type || ""}</span>
        <span class="tag tag-${getDifficultyTagClass(trail.difficulty)}">${(trail.difficulty || "").toUpperCase()}</span>
      </div>
    </div>
    <div class="ruta-info">
      <div class="ruta-stat">
        <span class="stat-label">Distancia</span>
        <span class="stat-value">${(trail.distanceKm || 0).toFixed(2)} km</span>
      </div>
      <div class="ruta-stat">
        <span class="stat-label">Desnivel</span>
        <span class="stat-value">${desnivelTxt}</span>
      </div>
      <div class="ruta-stat">
        <span class="stat-label">Ubicación</span>
        <span class="stat-value">${trail.location || ""}</span>
      </div>
      <div class="ruta-stat">
        <span class="stat-label">Club</span>
        <span class="stat-value">${trail.club || ""}</span>
      </div>
    </div>
    <div class="ruta-footer">
      <button class="btn btn-kmz" data-action="kmz">Descargar KMZ</button>
      <button class="btn btn-gpx ${trail.gpx ? "" : "btn-disabled"}" data-action="gpx" ${
        trail.gpx ? "" : "disabled"
      }>
        ${trail.gpx ? "Descargar GPX" : "Próximamente GPX"}
      </button>
    </div>
  `;

  card.addEventListener("click", (e) => {
    const action = e.target.dataset.action;

    if (action === "kmz") {
      e.stopPropagation();
      downloadFile(trail.kmz);
      return;
    }

    if (action === "gpx") {
      e.stopPropagation();
      if (trail.gpx) {
        downloadFile(trail.gpx);
      }
      return;
    }

    selectTrail(trail.id);
    centerOnTrail(trail.id);
  });

  return card;
}

function selectTrail(trailId) {
  selectedTrailId = trailId;

  document
    .querySelectorAll(".ruta-card")
    .forEach((c) => c.classList.toggle("active", c.dataset.id === trailId));

  if (map && map.getLayer("trails-selected")) {
    map.setFilter("trails-selected", ["==", ["get", "id"], trailId]);
    map.setPaintProperty("trails-selected", "line-opacity", 0.9);
  }

  // Si estamos en modo "solo ruta seleccionada", actualizar filtro base
  if (showOnlySelected && map && map.getLayer("trails-line")) {
    map.setFilter("trails-line", ["==", ["get", "id"], trailId]);
  }

  const card = document.querySelector(`.ruta-card[data-id="${trailId}"]`);
  if (card) {
    card.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  updateFocusToggle();
}

function centerOnTrail(trailId) {
  if (!trailsGeoJSON || !map) return;

  const feat = trailsGeoJSON.features.find(
    (f) => f.properties.id === trailId
  );
  if (!feat) return;

  const bounds = new maplibregl.LngLatBounds();

  const geom = feat.geometry;
  if (geom.type === "LineString") {
    geom.coordinates.forEach((c) => bounds.extend(c));
  } else if (geom.type === "MultiLineString") {
    geom.coordinates.forEach((seg) => {
      seg.forEach((c) => bounds.extend(c));
    });
  }

  map.fitBounds(bounds, {
    padding: 80,
    duration: 1200,
    maxZoom: 15
  });
}

function downloadFile(path) {
  if (!path) return;
  const a = document.createElement("a");
  a.href = path;
  a.download = "";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

// Botón flotante: Ver solo esta ruta / Volver al mapa completo

function updateFocusToggle() {
  const btn = document.getElementById("focus-toggle");
  if (!btn) return;

  if (!selectedTrailId) {
    btn.classList.add("hidden");
    return;
  }

  btn.classList.remove("hidden");
  if (showOnlySelected) {
    btn.textContent = "← Volver al mapa completo";
  } else {
    btn.textContent = "🔍 Ver solo esta ruta";
  }
}

function toggleFocusMode() {
  if (!map || !map.getLayer("trails-line")) return;
  if (!selectedTrailId) return;

  if (showOnlySelected) {
    // Volver al mapa completo
    map.setFilter("trails-line", ["all"]);
    showOnlySelected = false;
  } else {
    // Mostrar solo la ruta seleccionada
    map.setFilter("trails-line", ["==", ["get", "id"], selectedTrailId]);
    showOnlySelected = true;
  }

  updateFocusToggle();
}

// Interacciones con el mapa

function createPopupContent(props) {
  const desnivelTxt = formatDesnivel(
    props.desnivel_positivo,
    props.desnivel_negativo
  );

  return `
    <div class="popup-content">
      <h3>${props.nombre}</h3>
      <div class="popup-meta">
        ${props.club || ""} · ${props.ubicacion || ""}
      </div>
      <div class="popup-tags">
        <span class="tag tag-${getTypeTagClass(
          props.disciplina
        )}">${props.disciplina || ""}</span>
        <span class="tag tag-${getDifficultyTagClass(
          props.dificultad
        )}">${(props.dificultad || "").toUpperCase()}</span>
      </div>
      <div class="popup-stats">
        <div>
          <span class="stat-label">Distancia</span>
          <span class="stat-value">${(props.distancia_km || 0).toFixed(
            2
          )} km</span>
        </div>
        <div>
          <span class="stat-label">Desnivel</span>
          <span class="stat-value">${desnivelTxt}</span>
        </div>
      </div>
    </div>
  `;
}

function setupMapInteractions() {
  if (!map) return;

  map.on("click", "trails-line", (e) => {
    if (!e.features || !e.features.length) return;
    const props = e.features[0].properties;
    selectTrail(props.id);
    centerOnTrail(props.id);

    new maplibregl.Popup()
      .setLngLat(e.lngLat)
      .setHTML(createPopupContent(props))
      .addTo(map);
  });

  map.on("click", "trails-pins", (e) => {
    if (!e.features || !e.features.length) return;
    const props = e.features[0].properties;
    selectTrail(props.id);
    centerOnTrail(props.id);

    new maplibregl.Popup()
      .setLngLat(e.lngLat)
      .setHTML(createPopupContent(props))
      .addTo(map);
  });

  // Hover simple (opcional)
  let hoveredId = null;
  map.on("mousemove", "trails-line", (e) => {
    map.getCanvas().style.cursor = "pointer";
    if (!e.features || !e.features.length) return;

    const fid = e.features[0].properties.id;
    if (hoveredId === fid) return;
    hoveredId = fid;
  });

  map.on("mouseleave", "trails-line", () => {
    map.getCanvas().style.cursor = "";
    hoveredId = null;
  });
}

// Toggle panel

document.addEventListener("DOMContentLoaded", () => {
  const toggle = document.getElementById("panel-toggle");
  if (toggle) {
    toggle.addEventListener("click", () => {
      const panel = document.getElementById("panel");
      if (!panel) return;
      panel.classList.toggle("hidden");
    });
  }

  const focusBtn = document.getElementById("focus-toggle");
  if (focusBtn) {
    focusBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFocusMode();
    });
  }

  initMap();
});
