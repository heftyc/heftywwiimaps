import React, { useRef, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import mapboxgl from "mapbox-gl";
import ShipTimelinePopup from "./ShipTimelinePopup";
import "./ShipTimelineMapCanvas.css";

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_GL_ACCESS_TOKEN;

const styleId = import.meta.env.VITE_MAPBOX_SHIP_TIMELINE_STYLE_ID;
const geoJsonUrl =
  import.meta.env.VITE_SHIP_TIMELINE_GEOJSON_URL?.trim() ||
  "/data/ship-timeline.geojson";
const deploymentsUrl =
  import.meta.env.VITE_SHIP_TIMELINE_DEPLOYMENTS_URL?.trim() ||
  "/data/deployments.json";

const GEOJSON_SOURCE_ID = "ship-timeline-geojson";
const GEOJSON_POINTS_LAYER_ID = "ship-timeline-points-layer";
const LINE_SOURCE_ID = "timeline-connection-line";
const LINE_LAYER_ID = "timeline-connection-line-layer";

const DEFAULT_DEPLOYMENT_COLOR = "#000000";
const OTHER_DEPLOYMENT_OPACITY = 0.15;

// Pacific region: longitude 100 -> 260 (i.e. 100°E eastward across the
// antimeridian to 100°W), latitude -50 -> 80
const LAT_MIN = -50;
const LAT_MAX = 80;
const LNG_MIN = 100; // 100°E
const LNG_MAX = 260; // 100°W, expressed as 260 so the range is continuous

const clampToPacific = (map) => {
  const c = map.getCenter();

  const lat = Math.min(Math.max(c.lat, LAT_MIN), LAT_MAX);

  // Normalize longitude to [0, 360)
  const normalizedLng = ((c.lng % 360) + 360) % 360;
  let lng = normalizedLng;

  if (lng < LNG_MIN) {
    // Between 0 and 100: closest allowed edge is LNG_MIN
    lng = LNG_MIN;
  } else if (lng > LNG_MAX) {
    // Between 260 and 360: pick the nearer edge, wrapping across 0°
    const distToMax = lng - LNG_MAX;
    const distToMin = LNG_MIN + 360 - lng;
    lng = distToMax <= distToMin ? LNG_MAX : LNG_MIN;
  }

  if (lat !== c.lat || lng !== normalizedLng) {
    map.jumpTo({ center: [lng, lat] });
  }
};

// Maps numeric GeoJSON "Deployment" values to display colors.
const DEPLOYMENT_COLOR_MAP = {
  1: "#e6194b",
  2: "#3cb44b",
  3: "#4363d8",
  4: "#f58231",
  5: "#42d4f4",
  6: "#911eb4",
  7: "#f032e6",
  8: "#bfef45",
  9: "#fabed4",
  10: "#469990",
};

const parseDeploymentValue = (deployment) => {
  if (
    deployment === undefined ||
    deployment === null ||
    (typeof deployment === "string" && deployment.trim() === "")
  ) {
    return null;
  }

  const numericDeployment = Number(deployment);
  return Number.isFinite(numericDeployment) ? numericDeployment : null;
};

const parseDeploymentMetadata = (data) => {
  const metadataByValue = new Map();
  if (!data || typeof data !== "object") {
    return metadataByValue;
  }

  const entries = Array.isArray(data)
    ? data.map((item) => [item?.id ?? item?.value ?? item?.deployment, item])
    : Object.entries(data);

  for (const [rawId, entry] of entries) {
    const id = parseDeploymentValue(rawId);
    if (id === null || !entry || typeof entry !== "object") {
      continue;
    }

    const name =
      typeof entry.name === "string" && entry.name.trim() !== ""
        ? entry.name.trim()
        : null;
    const description =
      typeof entry.description === "string" ? entry.description.trim() : "";
    const color =
      typeof entry.color === "string" && entry.color.trim() !== ""
        ? entry.color.trim()
        : null;

    metadataByValue.set(id, { name, description, color });
  }

  return metadataByValue;
};

const getDeploymentColor = (deployment, deploymentMetadata = null) => {
  const numericDeployment = parseDeploymentValue(deployment);
  if (numericDeployment === null) {
    return DEFAULT_DEPLOYMENT_COLOR;
  }

  return (
    deploymentMetadata?.get(numericDeployment)?.color ??
    DEPLOYMENT_COLOR_MAP[numericDeployment] ??
    DEFAULT_DEPLOYMENT_COLOR
  );
};

const extractDeploymentsFromGeoJson = (geojson, deploymentMetadata = null) => {
  const deploymentsByValue = new Map();

  for (const feature of geojson.features) {
    const deploymentValue = parseDeploymentValue(
      feature.properties?.Deployment,
    );
    if (deploymentValue === null) {
      continue;
    }

    const rawDayCount = feature.properties?.["Day Count"];
    const dayCount =
      rawDayCount !== undefined && rawDayCount !== null && rawDayCount !== ""
        ? Number(rawDayCount)
        : NaN;

    const existing = deploymentsByValue.get(deploymentValue);
    if (!existing) {
      const metadata = deploymentMetadata?.get(deploymentValue);
      deploymentsByValue.set(deploymentValue, {
        value: deploymentValue,
        label: metadata?.name || `Deployment ${deploymentValue}`,
        description: metadata?.description || "",
        color: getDeploymentColor(deploymentValue, deploymentMetadata),
        minDayCount: Number.isFinite(dayCount) ? dayCount : null,
        maxDayCount: Number.isFinite(dayCount) ? dayCount : null,
      });
    } else if (Number.isFinite(dayCount)) {
      if (existing.minDayCount === null || dayCount < existing.minDayCount) {
        existing.minDayCount = dayCount;
      }
      if (existing.maxDayCount === null || dayCount > existing.maxDayCount) {
        existing.maxDayCount = dayCount;
      }
    }
  }

  return Array.from(deploymentsByValue.values()).sort(
    (a, b) => a.value - b.value,
  );
};

const parseTimeToHours = (rawTime) => {
  if (rawTime === undefined || rawTime === null || rawTime === "") {
    return 0;
  }

  const numericTime = Number(rawTime);
  if (!Number.isFinite(numericTime)) {
    return 0;
  }

  const hours = Math.floor(numericTime / 100);
  const minutes = numericTime % 100;
  return hours + minutes / 60;
};

const parseTimeDifference = (rawTimeDifference) => {
  if (
    rawTimeDifference === undefined ||
    rawTimeDifference === null ||
    (typeof rawTimeDifference === "string" && rawTimeDifference.trim() === "")
  ) {
    return null;
  }

  const numericDiff = Number(rawTimeDifference);
  return Number.isFinite(numericDiff) ? numericDiff : null;
};

/**
 * Enrich GeoJSON features with deployment metadata and a GCT-ordered `_sortTime`.
 * All points belonging to Day Count D are mapped into [D - 1, D] in GCT chronological order
 * (using US Navy Zone Description: GCT = local time + Time Difference).
 */
const enrichGeoJsonFeatures = (geojson, deploymentMetadata = null) => {
  const count = geojson.features.length;
  const sortTimes = new Array(count).fill(0);

  // Sort indices by Sequence so missing Time Difference values carry forward the last valid offset.
  const orderedIndices = geojson.features.map((_, i) => i);
  orderedIndices.sort((a, b) => {
    const seqA = Number(geojson.features[a].properties?.Sequence);
    const seqB = Number(geojson.features[b].properties?.Sequence);
    if (Number.isFinite(seqA) && Number.isFinite(seqB)) {
      return seqA - seqB;
    }
    return a - b;
  });

  const featuresByDay = new Map();
  let lastValidTimeDiff = 0;

  for (const idx of orderedIndices) {
    const props = geojson.features[idx].properties || {};
    const parsedDiff = parseTimeDifference(props["Time Difference"]);
    if (parsedDiff !== null) {
      lastValidTimeDiff = parsedDiff;
    }

    const rawDayCount = props["Day Count"];
    const dayCount =
      rawDayCount !== undefined && rawDayCount !== null && rawDayCount !== ""
        ? Number(rawDayCount)
        : NaN;
    if (!Number.isFinite(dayCount)) {
      sortTimes[idx] = 0;
      continue;
    }

    const localHours = parseTimeToHours(props.Time);
    const rawGctOffset = localHours + lastValidTimeDiff;

    if (!featuresByDay.has(dayCount)) {
      featuresByDay.set(dayCount, []);
    }
    featuresByDay.get(dayCount).push({ idx, localHours, rawGctOffset });
  }

  const sortTimesByDay = new Map();

  for (const [dayCount, entries] of featuresByDay.entries()) {
    const first = entries[0];
    const minRawGct = Math.min(...entries.map((e) => e.rawGctOffset));
    const base = Math.min(minRawGct, first.rawGctOffset - first.localHours);
    const maxRelHour = Math.max(
      ...entries.map((e) => e.rawGctOffset - base),
    );
    const span = Math.max(24, maxRelHour);

    const daySortTimes = [];
    for (const entry of entries) {
      const progress = Math.min(
        Math.max((entry.rawGctOffset - base) / span, 0),
        1,
      );
      const sortTime = dayCount - 1 + progress;
      sortTimes[entry.idx] = sortTime;
      daySortTimes.push(sortTime);
    }

    daySortTimes.sort((a, b) => a - b);
    sortTimesByDay.set(dayCount, daySortTimes);
  }

  const enrichedGeoJson = {
    ...geojson,
    features: geojson.features.map((feature, idx) => ({
      ...feature,
      properties: {
        ...(feature.properties || {}),
        _deploymentValue: parseDeploymentValue(feature.properties?.Deployment),
        _deploymentColor: getDeploymentColor(
          feature.properties?.Deployment,
          deploymentMetadata,
        ),
        _sortTime: sortTimes[idx],
      },
    })),
  };

  return { enrichedGeoJson, sortTimesByDay };
};

/**
 * Prevent line segments from wrapping around the globe when crossing the antimeridian.
 */
const unwrapLineCoords = (coords) => {
  const unwrapped = [];
  for (const [lng, lat] of coords) {
    if (unwrapped.length === 0) {
      unwrapped.push([lng, lat]);
      continue;
    }
    const prevLng = unwrapped[unwrapped.length - 1][0];
    let adjLng = lng;
    while (adjLng - prevLng > 180) adjLng -= 360;
    while (adjLng - prevLng < -180) adjLng += 360;
    unwrapped.push([adjLng, lat]);
  }
  return unwrapped;
};

/**
 * Deduplicate Point features by numeric Sequence and return them sorted ascending.
 */
const extractSortedPoints = (
  features,
  maxDayCount = Infinity,
  deploymentMetadata = null,
) => {
  const pointsBySequence = new Map();
  for (const f of features) {
    if (
      f.geometry?.type === "Point" &&
      f.properties &&
      f.properties.Sequence !== undefined
    ) {
      if (maxDayCount !== Infinity && f.properties._sortTime !== undefined) {
        const sortTime = Number(f.properties._sortTime);
        if (!Number.isNaN(sortTime) && sortTime > maxDayCount) {
          continue;
        }
      } else if (
        maxDayCount !== Infinity &&
        f.properties["Day Count"] !== undefined
      ) {
        const dayCount = Number(f.properties["Day Count"]);
        if (!Number.isNaN(dayCount) && dayCount > maxDayCount) {
          continue;
        }
      }
      const sequence = Number(f.properties.Sequence);
      if (!Number.isNaN(sequence) && !pointsBySequence.has(sequence)) {
        pointsBySequence.set(sequence, {
          sequence,
          coordinates: f.geometry.coordinates,
          color: getDeploymentColor(
            f.properties.Deployment,
            deploymentMetadata,
          ),
          deployment: parseDeploymentValue(f.properties.Deployment),
        });
      }
    }
  }

  const points = Array.from(pointsBySequence.values());
  points.sort((a, b) => a.sequence - b.sequence);
  return points;
};

const upsertConnectionLine = (map, points) => {
  const lineFeatures = [];
  if (points.length >= 2) {
    const unwrappedCoords = unwrapLineCoords(points.map((p) => p.coordinates));
    for (let i = 0; i < points.length - 1; i += 1) {
      lineFeatures.push({
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: [unwrappedCoords[i], unwrappedCoords[i + 1]],
        },
        properties: {
          // Use the color of the point with the higher Sequence value (points are sorted ascending).
          color: points[i + 1].color,
          deployment: points[i + 1].deployment,
        },
      });
    }
  }

  const lineGeoJSON = {
    type: "FeatureCollection",
    features: lineFeatures,
  };

  if (map.getSource(LINE_SOURCE_ID)) {
    map.getSource(LINE_SOURCE_ID).setData(lineGeoJSON);
  } else {
    map.addSource(LINE_SOURCE_ID, {
      type: "geojson",
      data: lineGeoJSON,
    });
    map.addLayer({
      id: LINE_LAYER_ID,
      type: "line",
      source: LINE_SOURCE_ID,
      layout: {
        "line-join": "round",
        "line-cap": "round",
      },
      paint: {
        "line-color": ["coalesce", ["get", "color"], DEFAULT_DEPLOYMENT_COLOR],
        "line-width": 3,
      },
    });
  }
};

const updateGeoJsonTimeline = (
  map,
  geojson,
  maxDayCount,
  deploymentMetadata = null,
) => {
  const points = extractSortedPoints(
    geojson.features,
    maxDayCount,
    deploymentMetadata,
  );
  upsertConnectionLine(map, points);

  if (map.getLayer(GEOJSON_POINTS_LAYER_ID)) {
    const dateFilter = ["<=", ["to-number", ["get", "_sortTime"]], maxDayCount];
    map.setFilter(GEOJSON_POINTS_LAYER_ID, dateFilter);
  }
};

const renderGeoJsonTimeline = (
  map,
  enrichedGeoJson,
  maxDayCount,
  deploymentMetadata = null,
) => {
  if (map.getSource(GEOJSON_SOURCE_ID)) {
    map.getSource(GEOJSON_SOURCE_ID).setData(enrichedGeoJson);
  } else {
    map.addSource(GEOJSON_SOURCE_ID, {
      type: "geojson",
      data: enrichedGeoJson,
    });
  }

  const points = extractSortedPoints(
    enrichedGeoJson.features,
    maxDayCount,
    deploymentMetadata,
  );
  upsertConnectionLine(map, points);

  if (!map.getLayer(GEOJSON_POINTS_LAYER_ID)) {
    map.addLayer({
      id: GEOJSON_POINTS_LAYER_ID,
      type: "circle",
      source: GEOJSON_SOURCE_ID,
      paint: {
        "circle-radius": 2.5,
        "circle-color": [
          "coalesce",
          ["get", "_deploymentColor"],
          DEFAULT_DEPLOYMENT_COLOR,
        ],
        "circle-stroke-width": 1.3,
        "circle-stroke-color": "#FFFFFF",
      },
    });
  }

  updateGeoJsonTimeline(map, enrichedGeoJson, maxDayCount, deploymentMetadata);
};

const applyDeploymentOpacity = (map, selectedDeployment) => {
  const isSelected = selectedDeployment !== null;

  if (map.getLayer(GEOJSON_POINTS_LAYER_ID)) {
    const pointOpacity = isSelected
      ? ["case", ["==", ["get", "_deploymentValue"], selectedDeployment], 1, 0]
      : 1;
    map.setPaintProperty(
      GEOJSON_POINTS_LAYER_ID,
      "circle-opacity",
      pointOpacity,
    );
    map.setPaintProperty(
      GEOJSON_POINTS_LAYER_ID,
      "circle-stroke-opacity",
      pointOpacity,
    );
  }

  if (map.getLayer(LINE_LAYER_ID)) {
    const lineOpacity = isSelected
      ? [
          "case",
          ["==", ["get", "deployment"], selectedDeployment],
          1,
          OTHER_DEPLOYMENT_OPACITY,
        ]
      : 1;
    map.setPaintProperty(LINE_LAYER_ID, "line-opacity", lineOpacity);
  }
};

/**
 * Mapbox map for the ship timeline page. The style (VITE_SHIP_TIMELINE_MAPBOX_STYLE_ID)
 * should define line layers whose geometries are LineStrings or MultiLineStrings—
 * coordinates in the style are rendered as line segments on the map.
 */
const ShipTimelineMapCanvas = ({
  currentDateNum,
  setCurrentDateNum,
  advancing = false,
  intervalMs = 200,
  onPauseTimeline,
}) => {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const popupRef = useRef(null);
  const popupRootRef = useRef(null);
  const geoJsonDataRef = useRef(null);
  const sortTimesByDayRef = useRef(new Map());
  const deploymentMetadataRef = useRef(null);
  const currentDateNumRef = useRef(currentDateNum);
  const prevDateNumRef = useRef(currentDateNum);
  const animationFrameRef = useRef(null);
  const [browserType, setBrowserType] = useState("");
  const [deployments, setDeployments] = useState([]);
  const [selectedDeployment, setSelectedDeployment] = useState(null);
  const selectedDeploymentRef = useRef(selectedDeployment);

  currentDateNumRef.current = currentDateNum;
  selectedDeploymentRef.current = selectedDeployment;

  useEffect(() => {
    if (!styleId) {
      return;
    }

    mapRef.current = new mapboxgl.Map({
      container: mapContainerRef.current,
      style: styleId,
      center: [-157.96, 21.36],
      zoom: 3,
    });

    mapRef.current.addControl(new mapboxgl.NavigationControl(), "bottom-left");

    const detectBrowser = () => {
      const browser = navigator.userAgent.toLowerCase();
      if (
        browser.includes("firefox") ||
        (browser.includes("safari") && !browser.includes("chrome"))
      ) {
        return "no-anchor";
      }
      return "anchor";
    };
    setBrowserType(`ship-timeline-map-container-${detectBrowser()}`);

    const map = mapRef.current;

    popupRef.current = new mapboxgl.Popup({
      offset: 10,
      closeButton: false,
      maxWidth: "1000px",
    });

    const handlePointClick = (e) => {
      const feature = e.features?.[0];
      if (!feature || feature.geometry?.type !== "Point") {
        return;
      }

      if (
        selectedDeploymentRef.current !== null &&
        parseDeploymentValue(feature.properties?.Deployment) !==
          selectedDeploymentRef.current
      ) {
        return;
      }

      const date = feature.properties?.Date ?? "";
      const coordinates = feature.geometry.coordinates.slice();

      // Ensure popup appears over the clicked copy of the point when wrapped across the antimeridian.
      while (Math.abs(e.lngLat.lng - coordinates[0]) > 180) {
        coordinates[0] += e.lngLat.lng > coordinates[0] ? 360 : -360;
      }

      if (popupRootRef.current) {
        popupRootRef.current.unmount();
      }
      const popupNode = document.createElement("div");
      popupRootRef.current = createRoot(popupNode);
      popupRootRef.current.render(<ShipTimelinePopup date={date} />);

      popupRef.current
        .setLngLat(coordinates)
        .setDOMContent(popupNode)
        .addTo(map);
    };

    const handlePointMouseEnter = () => {
      map.getCanvas().style.cursor = "pointer";
    };

    const handlePointMouseLeave = () => {
      map.getCanvas().style.cursor = "";
    };

    const handleMoveEnd = () => clampToPacific(map);

    map.on("click", GEOJSON_POINTS_LAYER_ID, handlePointClick);
    map.on("mouseenter", GEOJSON_POINTS_LAYER_ID, handlePointMouseEnter);
    map.on("mouseleave", GEOJSON_POINTS_LAYER_ID, handlePointMouseLeave);
    map.on("moveend", handleMoveEnd);

    let isCancelled = false;
    const abortController = new AbortController();

    map.on("load", async () => {
      try {
        const [deploymentsResult, geoJsonResult] = await Promise.allSettled([
          fetch(deploymentsUrl, { signal: abortController.signal }),
          fetch(geoJsonUrl, { signal: abortController.signal }),
        ]);

        if (isCancelled) {
          return;
        }

        if (
          deploymentsResult.status === "fulfilled" &&
          deploymentsResult.value.ok
        ) {
          try {
            const rawDeployments = await deploymentsResult.value.json();
            if (!isCancelled) {
              deploymentMetadataRef.current =
                parseDeploymentMetadata(rawDeployments);
            }
          } catch {
            // Fall back to default deployment labels and colors if metadata JSON is invalid.
          }
        }

        if (geoJsonResult.status === "fulfilled" && geoJsonResult.value.ok) {
          const geojson = await geoJsonResult.value.json();
          if (
            !isCancelled &&
            geojson?.type === "FeatureCollection" &&
            Array.isArray(geojson.features) &&
            geojson.features.length > 0
          ) {
            const { enrichedGeoJson, sortTimesByDay } = enrichGeoJsonFeatures(
              geojson,
              deploymentMetadataRef.current,
            );
            geoJsonDataRef.current = enrichedGeoJson;
            sortTimesByDayRef.current = sortTimesByDay;
            setDeployments(
              extractDeploymentsFromGeoJson(
                enrichedGeoJson,
                deploymentMetadataRef.current,
              ),
            );
            renderGeoJsonTimeline(
              map,
              enrichedGeoJson,
              currentDateNumRef.current,
              deploymentMetadataRef.current,
            );
          }
        }
      } catch (err) {
        if (err.name === "AbortError") {
          return;
        }
        console.error("Failed to load ship timeline GeoJSON:", err);
      }
    });

    return () => {
      isCancelled = true;
      abortController.abort();
      map.off("click", GEOJSON_POINTS_LAYER_ID, handlePointClick);
      map.off("mouseenter", GEOJSON_POINTS_LAYER_ID, handlePointMouseEnter);
      map.off("mouseleave", GEOJSON_POINTS_LAYER_ID, handlePointMouseLeave);
      map.off("moveend", handleMoveEnd);
      popupRef.current?.remove();
      popupRootRef.current?.unmount();
      popupRootRef.current = null;
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      geoJsonDataRef.current = null;
      sortTimesByDayRef.current = new Map();
      deploymentMetadataRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    if (selectedDeployment === null) {
      return;
    }

    const activeDeployment = deployments.find(
      (d) => d.value === selectedDeployment,
    );
    if (
      activeDeployment &&
      activeDeployment.minDayCount !== null &&
      currentDateNum < activeDeployment.minDayCount
    ) {
      setSelectedDeployment(null);
    }
  }, [currentDateNum, selectedDeployment, deployments]);

  useEffect(() => {
    const map = mapRef.current;
    const prevDateNum = prevDateNumRef.current;
    prevDateNumRef.current = currentDateNum;

    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    if (!map || !geoJsonDataRef.current) {
      return;
    }

    const daySortTimes = sortTimesByDayRef.current.get(currentDateNum);
    const shouldAnimateDay =
      advancing &&
      currentDateNum === prevDateNum + 1 &&
      intervalMs > 0 &&
      daySortTimes &&
      daySortTimes.length > 0;

    if (!shouldAnimateDay) {
      updateGeoJsonTimeline(
        map,
        geoJsonDataRef.current,
        currentDateNum,
        deploymentMetadataRef.current,
      );
      return;
    }

    const startTime = performance.now();
    let lastVisibleCount = -1;

    const step = (now) => {
      const progress = Math.min((now - startTime) / intervalMs, 1);
      const cutoff = prevDateNum + progress;

      let visibleCount = 0;
      for (let i = 0; i < daySortTimes.length; i += 1) {
        if (daySortTimes[i] <= cutoff) {
          visibleCount += 1;
        } else {
          break;
        }
      }

      if (visibleCount !== lastVisibleCount || progress >= 1) {
        lastVisibleCount = visibleCount;
        updateGeoJsonTimeline(
          map,
          geoJsonDataRef.current,
          progress >= 1 ? currentDateNum : cutoff,
          deploymentMetadataRef.current,
        );
      }

      if (progress < 1) {
        animationFrameRef.current = requestAnimationFrame(step);
      } else {
        animationFrameRef.current = null;
      }
    };

    animationFrameRef.current = requestAnimationFrame(step);

    return () => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
    };
  }, [currentDateNum, advancing, intervalMs]);

  useEffect(() => {
    if (selectedDeployment === null) {
      return;
    }

    const activeDeployment = deployments.find(
      (d) => d.value === selectedDeployment,
    );
    if (
      activeDeployment &&
      activeDeployment.minDayCount !== null &&
      currentDateNum < activeDeployment.minDayCount
    ) {
      setSelectedDeployment(null);
    }
  }, [currentDateNum, selectedDeployment, deployments]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    applyDeploymentOpacity(map, selectedDeployment);
  }, [selectedDeployment]);

  const handleDeploymentClick = (deployment) => {
    onPauseTimeline?.();

    if (selectedDeployment === deployment.value) {
      setSelectedDeployment(null);
      return;
    }

    setSelectedDeployment(deployment.value);
    if (
      deployment.maxDayCount !== null &&
      currentDateNum < deployment.maxDayCount
    ) {
      setCurrentDateNum?.(deployment.maxDayCount);
    }
  };

  if (!styleId) {
    return;
  }

  const activeDeployment =
    selectedDeployment !== null
      ? deployments.find((d) => d.value === selectedDeployment)
      : null;

  return (
    <>
      <div
        className={`ship-timeline-map-container ${browserType}`}
        ref={mapContainerRef}
      />
      {deployments.length > 0 && (
        <div
          className="ship-timeline-legend"
          role="region"
          aria-label="Deployment legend"
        >
          <div className="ship-timeline-legend-title">Deployments</div>
          <ul className="ship-timeline-legend-list">
            {deployments.map((deployment) => {
              const isSelected = selectedDeployment === deployment.value;
              const isDimmed = selectedDeployment !== null && !isSelected;
              return (
                <li
                  key={deployment.value}
                  className="ship-timeline-legend-item"
                >
                  <button
                    type="button"
                    className={`ship-timeline-legend-button${
                      isSelected ? " is-selected" : ""
                    }${isDimmed ? " is-dimmed" : ""}`}
                    style={{ color: deployment.color }}
                    title={deployment.description || undefined}
                    aria-pressed={isSelected}
                    onClick={() => handleDeploymentClick(deployment)}
                  >
                    {deployment.label}
                  </button>
                </li>
              );
            })}
          </ul>
          {activeDeployment?.description && (
            <div className="ship-timeline-legend-description">
              {activeDeployment.description}
            </div>
          )}
        </div>
      )}
    </>
  );
};

export default ShipTimelineMapCanvas;
