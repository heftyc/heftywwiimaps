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
const GEOJSON_ICONS_LAYER_ID = "ship-timeline-icons-layer";
const LINE_SOURCE_ID = "timeline-connection-line";
const LINE_LAYER_ID = "timeline-connection-line-layer";

const DEFAULT_DEPLOYMENT_COLOR = "#000000";
const OTHER_DEPLOYMENT_OPACITY = 0.15;
const DEFAULT_ICON_SIZE = 1;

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

// Maps numeric GeoJSON "icon" values to filenames in /src/assets/images/icons/.
const POINT_ICON_MAP = {
  // Example: 1: "anchor.svg",
};

const iconModules = import.meta.glob("../../assets/images/icons/*", {
  eager: true,
  import: "default",
});

const ICON_URL_BY_FILENAME = Object.fromEntries(
  Object.entries(iconModules).map(([path, url]) => [
    path.split("/").pop(),
    url,
  ]),
);

const parseIconValue = (rawIcon) => {
  if (
    rawIcon === undefined ||
    rawIcon === null ||
    (typeof rawIcon === "string" && rawIcon.trim() === "")
  ) {
    return null;
  }

  const numericIcon = Number(rawIcon);
  return Number.isFinite(numericIcon) ? numericIcon : null;
};

const getIconInfo = (rawIcon) => {
  const numericIcon = parseIconValue(rawIcon);
  if (numericIcon === null) {
    return null;
  }

  const filename = POINT_ICON_MAP[numericIcon];
  const url = filename ? ICON_URL_BY_FILENAME[filename] : undefined;
  if (!url) {
    return null;
  }

  return {
    imageId: `ship-timeline-icon-${numericIcon}`,
    url,
  };
};

const loadIconImage = (map, imageId, url) =>
  new Promise((resolve) => {
    if (map.hasImage(imageId)) {
      resolve(true);
      return;
    }

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        if (!map.hasImage(imageId)) {
          map.addImage(imageId, img);
        }
        resolve(true);
      } catch (err) {
        console.warn(`Failed to register map icon "${imageId}":`, err);
        resolve(false);
      }
    };
    img.onerror = () => {
      console.warn(`Failed to load map icon from "${url}".`);
      resolve(false);
    };
    img.src = url;
  });

const loadMapIcons = async (map, features) => {
  const iconsToLoad = new Map();

  for (const feature of features) {
    const iconInfo = getIconInfo(feature.properties?.icon);
    if (iconInfo && !iconsToLoad.has(iconInfo.imageId)) {
      iconsToLoad.set(iconInfo.imageId, iconInfo.url);
    }
  }

  const loadedIconIds = new Set();
  await Promise.all(
    Array.from(iconsToLoad.entries()).map(async ([imageId, url]) => {
      const loaded = await loadIconImage(map, imageId, url);
      if (loaded) {
        loadedIconIds.add(imageId);
      }
    }),
  );

  return loadedIconIds;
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

const formatTimeValue = (rawTime) => {
  if (
    rawTime === undefined ||
    rawTime === null ||
    (typeof rawTime === "string" && rawTime.trim() === "")
  ) {
    return "";
  }

  const numericTime = Number(rawTime);
  if (!Number.isFinite(numericTime)) {
    return String(rawTime).trim();
  }

  const hours = Math.floor(numericTime / 100);
  const minutes = Math.round(numericTime % 100);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
};

const formatTimeZone = (rawTimeDifference) => {
  const parsedDiff = parseTimeDifference(rawTimeDifference);
  if (parsedDiff === null) {
    return "";
  }

  // US Navy Zone Description: GCT = local time + Time Difference, so local = GCT - Time Difference.
  const offset = -parsedDiff;
  if (offset === 0) {
    return "GCT";
  }

  const sign = offset > 0 ? "+" : "-";
  const absOffset = Math.abs(offset);
  const hours = Math.floor(absOffset);
  const minutes = Math.round((absOffset - hours) * 60);

  if (minutes === 0) {
    return `GCT${sign}${hours}`;
  }

  return `GCT${sign}${hours}:${String(minutes).padStart(2, "0")}`;
};

/**
 * Enrich GeoJSON features with deployment metadata and a GCT-ordered `_sortTime`.
 * All points belonging to Day Count D are mapped into [D - 1, D] in GCT chronological order
 * (using US Navy Zone Description: GCT = local time + Time Difference).
 */
const enrichGeoJsonFeatures = (
  geojson,
  deploymentMetadata = null,
  loadedIconIds = null,
) => {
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
    features: geojson.features.map((feature, idx) => {
      const iconInfo = getIconInfo(feature.properties?.icon);
      const iconImage =
        iconInfo && loadedIconIds?.has(iconInfo.imageId)
          ? iconInfo.imageId
          : "";

      return {
        ...feature,
        properties: {
          ...(feature.properties || {}),
          _deploymentValue: parseDeploymentValue(
            feature.properties?.Deployment,
          ),
          _deploymentColor: getDeploymentColor(
            feature.properties?.Deployment,
            deploymentMetadata,
          ),
          _iconImage: iconImage,
          _sortTime: sortTimes[idx],
        },
      };
    }),
  };

  return { enrichedGeoJson, sortTimesByDay };
};

/**
 * Prevent line segments from wrapping around the globe when crossing the antimeridian.
 */
const unwrapLngNear = (lng, refLng) => {
  let adjLng = lng;
  while (adjLng - refLng > 180) adjLng -= 360;
  while (adjLng - refLng < -180) adjLng += 360;
  return adjLng;
};

const unwrapLineCoords = (coords) => {
  const unwrapped = [];
  for (const [lng, lat] of coords) {
    if (unwrapped.length === 0) {
      unwrapped.push([lng, lat]);
      continue;
    }
    const prevLng = unwrapped[unwrapped.length - 1][0];
    unwrapped.push([unwrapLngNear(lng, prevLng), lat]);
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
      const rawSortTime =
        f.properties._sortTime !== undefined
          ? Number(f.properties._sortTime)
          : Number(f.properties["Day Count"]);
      const sortTime = Number.isFinite(rawSortTime) ? rawSortTime : 0;

      if (maxDayCount !== Infinity && f.properties._sortTime !== undefined) {
        const parsedSortTime = Number(f.properties._sortTime);
        if (!Number.isNaN(parsedSortTime) && parsedSortTime > maxDayCount) {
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
      const rawDayCount = f.properties["Day Count"];
      const dayCount =
        rawDayCount !== undefined && rawDayCount !== null && rawDayCount !== ""
          ? Number(rawDayCount)
          : NaN;

      const sequence = Number(f.properties.Sequence);
      if (!Number.isNaN(sequence) && !pointsBySequence.has(sequence)) {
        pointsBySequence.set(sequence, {
          sequence,
          sortTime,
          dayCount: Number.isFinite(dayCount) ? dayCount : null,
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

const getVisiblePointsWithPartialSegment = (
  allPoints,
  cutoff,
  windowStart = null,
  windowEnd = null,
) => {
  const visiblePoints = [];
  let nextPoint = null;

  for (let i = 0; i < allPoints.length; i += 1) {
    const point = allPoints[i];
    if (point.sortTime <= cutoff) {
      visiblePoints.push(point);
    } else if (nextPoint === null) {
      nextPoint = point;
    }
  }

  let partialSegment = null;
  if (
    windowStart !== null &&
    windowEnd !== null &&
    visiblePoints.length > 0 &&
    nextPoint !== null
  ) {
    const lastVisible = visiblePoints[visiblePoints.length - 1];
    const isConsecutiveDay =
      lastVisible.dayCount !== null &&
      nextPoint.dayCount !== null &&
      nextPoint.dayCount === lastVisible.dayCount + 1;
    const isWithinCurrentOrNextDay =
      nextPoint.sortTime <= windowEnd ||
      (isConsecutiveDay && nextPoint.dayCount === windowEnd + 1);

    if (isWithinCurrentOrNextDay) {
      const segStart = isConsecutiveDay
        ? lastVisible.sortTime
        : Math.max(lastVisible.sortTime, windowStart);
      const segEnd = nextPoint.sortTime;
      const segDuration = segEnd - segStart;

      if (segDuration > 0 && cutoff > segStart && cutoff < segEnd) {
        partialSegment = {
          target: nextPoint,
          progress: (cutoff - segStart) / segDuration,
        };
      }
    }
  }

  return { visiblePoints, partialSegment };
};

const upsertConnectionLine = (map, points, partialSegment = null) => {
  const lineFeatures = [];
  const unwrappedCoords =
    points.length > 0 ? unwrapLineCoords(points.map((p) => p.coordinates)) : [];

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

  if (partialSegment && unwrappedCoords.length > 0) {
    const startCoord = unwrappedCoords[unwrappedCoords.length - 1];
    const [targetLng, targetLat] = partialSegment.target.coordinates;
    const unwrappedTargetLng = unwrapLngNear(targetLng, startCoord[0]);
    const t = partialSegment.progress;
    const interpCoord = [
      startCoord[0] + (unwrappedTargetLng - startCoord[0]) * t,
      startCoord[1] + (targetLat - startCoord[1]) * t,
    ];
    lineFeatures.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [startCoord, interpCoord],
      },
      properties: {
        color: partialSegment.target.color,
        deployment: partialSegment.target.deployment,
      },
    });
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
  allPoints,
  maxDayCount,
  options = {},
) => {
  const {
    windowStart = null,
    windowEnd = null,
    updatePointsFilter = true,
  } = options;
  const { visiblePoints, partialSegment } = getVisiblePointsWithPartialSegment(
    allPoints,
    maxDayCount,
    windowStart,
    windowEnd,
  );
  upsertConnectionLine(map, visiblePoints, partialSegment);

  if (updatePointsFilter) {
    const dateFilter = ["<=", ["to-number", ["get", "_sortTime"]], maxDayCount];
    if (map.getLayer(GEOJSON_POINTS_LAYER_ID)) {
      map.setFilter(GEOJSON_POINTS_LAYER_ID, [
        "all",
        dateFilter,
        ["==", ["coalesce", ["get", "_iconImage"], ""], ""],
      ]);
    }
    if (map.getLayer(GEOJSON_ICONS_LAYER_ID)) {
      map.setFilter(GEOJSON_ICONS_LAYER_ID, [
        "all",
        dateFilter,
        ["!=", ["coalesce", ["get", "_iconImage"], ""], ""],
      ]);
    }
  }
};

const renderGeoJsonTimeline = (
  map,
  enrichedGeoJson,
  allPoints,
  maxDayCount,
) => {
  if (map.getSource(GEOJSON_SOURCE_ID)) {
    map.getSource(GEOJSON_SOURCE_ID).setData(enrichedGeoJson);
  } else {
    map.addSource(GEOJSON_SOURCE_ID, {
      type: "geojson",
      data: enrichedGeoJson,
    });
  }

  const { visiblePoints } = getVisiblePointsWithPartialSegment(
    allPoints,
    maxDayCount,
  );
  upsertConnectionLine(map, visiblePoints);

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

  if (!map.getLayer(GEOJSON_ICONS_LAYER_ID)) {
    map.addLayer({
      id: GEOJSON_ICONS_LAYER_ID,
      type: "symbol",
      source: GEOJSON_SOURCE_ID,
      layout: {
        "icon-image": ["get", "_iconImage"],
        "icon-size": DEFAULT_ICON_SIZE,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
  }

  updateGeoJsonTimeline(map, allPoints, maxDayCount);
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

  if (map.getLayer(GEOJSON_ICONS_LAYER_ID)) {
    const iconOpacity = isSelected
      ? ["case", ["==", ["get", "_deploymentValue"], selectedDeployment], 1, 0]
      : 1;
    map.setPaintProperty(GEOJSON_ICONS_LAYER_ID, "icon-opacity", iconOpacity);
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
  const allSortedPointsRef = useRef([]);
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
      const time = formatTimeValue(feature.properties?.Time);
      const timeZone = formatTimeZone(
        feature.properties?.["Time Difference"] ??
          feature.properties?.["time difference"],
      );
      const description =
        typeof feature.properties?.Description === "string"
          ? feature.properties.Description.trim()
          : "";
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
      popupRootRef.current.render(
        <ShipTimelinePopup
          date={date}
          time={time}
          timeZone={timeZone}
          description={description}
        />,
      );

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
    map.on("click", GEOJSON_ICONS_LAYER_ID, handlePointClick);
    map.on("mouseenter", GEOJSON_ICONS_LAYER_ID, handlePointMouseEnter);
    map.on("mouseleave", GEOJSON_ICONS_LAYER_ID, handlePointMouseLeave);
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
            const loadedIconIds = await loadMapIcons(map, geojson.features);
            if (isCancelled) {
              return;
            }
            const { enrichedGeoJson, sortTimesByDay } = enrichGeoJsonFeatures(
              geojson,
              deploymentMetadataRef.current,
              loadedIconIds,
            );
            const allSortedPoints = extractSortedPoints(
              enrichedGeoJson.features,
              Infinity,
              deploymentMetadataRef.current,
            );
            geoJsonDataRef.current = enrichedGeoJson;
            allSortedPointsRef.current = allSortedPoints;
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
              allSortedPoints,
              currentDateNumRef.current,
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
      map.off("click", GEOJSON_ICONS_LAYER_ID, handlePointClick);
      map.off("mouseenter", GEOJSON_ICONS_LAYER_ID, handlePointMouseEnter);
      map.off("mouseleave", GEOJSON_ICONS_LAYER_ID, handlePointMouseLeave);
      map.off("moveend", handleMoveEnd);
      popupRef.current?.remove();
      popupRootRef.current?.unmount();
      popupRootRef.current = null;
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      geoJsonDataRef.current = null;
      allSortedPointsRef.current = [];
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
        allSortedPointsRef.current,
        currentDateNum,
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

      const pointsChanged = visibleCount !== lastVisibleCount || progress >= 1;
      if (pointsChanged) {
        lastVisibleCount = visibleCount;
      }

      updateGeoJsonTimeline(
        map,
        allSortedPointsRef.current,
        progress >= 1 ? currentDateNum : cutoff,
        {
          windowStart: prevDateNum,
          windowEnd: currentDateNum,
          updatePointsFilter: pointsChanged,
        },
      );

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
