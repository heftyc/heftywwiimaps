import React, { useRef, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import mapboxgl from "mapbox-gl";
import ShipTimelinePopup from "./ShipTimelinePopup";
import "./ShipTimelineMapCanvas.css";

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_GL_ACCESS_TOKEN;

const styleId = import.meta.env.VITE_MAPBOX_SHIP_TIMELINE_STYLE_ID;
const rawDataSourceId = import.meta.env
  .VITE_MAPBOX_SHIP_TIMELINE_DATA_SOURCE_ID;
const configuredSourceLayer =
  import.meta.env.VITE_MAPBOX_SHIP_TIMELINE_SOURCE_LAYER?.trim() || "";
const geoJsonUrl =
  import.meta.env.VITE_SHIP_TIMELINE_GEOJSON_URL?.trim() ||
  "/data/ship-timeline.geojson";
const deploymentsUrl =
  import.meta.env.VITE_SHIP_TIMELINE_DEPLOYMENTS_URL?.trim() ||
  "/data/deployments.json";

const TIMELINE_SOURCE_ID = "ship-timeline-data";
const TIMELINE_QUERY_LAYER_ID = "ship-timeline-data-query-layer";
const GEOJSON_SOURCE_ID = "ship-timeline-geojson";
const GEOJSON_POINTS_LAYER_ID = "ship-timeline-points-layer";
const LINE_SOURCE_ID = "timeline-connection-line";
const LINE_LAYER_ID = "timeline-connection-line-layer";

const DEFAULT_DEPLOYMENT_COLOR = "#000000";
const OTHER_DEPLOYMENT_OPACITY = 0.15;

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

const addDeploymentColorsToGeoJson = (
  geojson,
  deploymentMetadata = null,
) => ({
  ...geojson,
  features: geojson.features.map((feature) => ({
    ...feature,
    properties: {
      ...(feature.properties || {}),
      _deploymentValue: parseDeploymentValue(feature.properties?.Deployment),
      _deploymentColor: getDeploymentColor(
        feature.properties?.Deployment,
        deploymentMetadata,
      ),
    },
  })),
});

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
      if (maxDayCount !== Infinity && f.properties["Day Count"] !== undefined) {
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
    const dateFilter = ["<=", ["to-number", ["get", "Day Count"]], maxDayCount];
    map.setFilter(GEOJSON_POINTS_LAYER_ID, dateFilter);
  }
};

const renderGeoJsonTimeline = (
  map,
  geojson,
  maxDayCount,
  deploymentMetadata = null,
) => {
  const coloredGeoJson = addDeploymentColorsToGeoJson(
    geojson,
    deploymentMetadata,
  );
  if (map.getSource(GEOJSON_SOURCE_ID)) {
    map.getSource(GEOJSON_SOURCE_ID).setData(coloredGeoJson);
  } else {
    map.addSource(GEOJSON_SOURCE_ID, {
      type: "geojson",
      data: coloredGeoJson,
    });
  }

  const points = extractSortedPoints(
    geojson.features,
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

  updateGeoJsonTimeline(map, geojson, maxDayCount, deploymentMetadata);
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
  onPauseTimeline,
}) => {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const popupRef = useRef(null);
  const popupRootRef = useRef(null);
  const geoJsonDataRef = useRef(null);
  const deploymentMetadataRef = useRef(null);
  const currentDateNumRef = useRef(currentDateNum);
  const updateVectorLineRef = useRef(null);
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
      //maxBounds: [
      //  [70, -15],
      //  [180, 60],
      //],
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

    map.on("click", GEOJSON_POINTS_LAYER_ID, handlePointClick);
    map.on("mouseenter", GEOJSON_POINTS_LAYER_ID, handlePointMouseEnter);
    map.on("mouseleave", GEOJSON_POINTS_LAYER_ID, handlePointMouseLeave);

    const getResolvedSourceLayer = () => {
      if (configuredSourceLayer) {
        return configuredSourceLayer;
      }
      const source = map.getSource(TIMELINE_SOURCE_ID);
      const vectorLayerIds = source?.vectorLayerIds;
      if (Array.isArray(vectorLayerIds) && vectorLayerIds.length > 0) {
        return vectorLayerIds[0];
      }
      return null;
    };

    const ensureQueryLayer = (sourceLayer) => {
      // Mapbox only fetches vector tiles for a source when at least one visible layer references it
      if (!sourceLayer || map.getLayer(TIMELINE_QUERY_LAYER_ID)) {
        return;
      }
      map.addLayer({
        id: TIMELINE_QUERY_LAYER_ID,
        type: "circle",
        source: TIMELINE_SOURCE_ID,
        "source-layer": sourceLayer,
        paint: {
          "circle-radius": 0,
          "circle-opacity": 0,
        },
      });
    };

    const updateConnectionLine = () => {
      const sourceLayer = getResolvedSourceLayer();
      if (!sourceLayer) {
        return;
      }

      ensureQueryLayer(sourceLayer);

      if (
        !map.getSource(TIMELINE_SOURCE_ID) ||
        !map.isSourceLoaded(TIMELINE_SOURCE_ID)
      ) {
        return;
      }

      // Query all features from the loaded tiles of the source
      let features = [];
      try {
        features = map.querySourceFeatures(TIMELINE_SOURCE_ID, {
          sourceLayer,
          filter: ["has", "Sequence"],
        });
      } catch (e) {
        console.error("Error querying source features:", e);
        return;
      }

      // Deduplicate by Sequence (vector tiles can split or duplicate features across tile boundaries)
      const points = extractSortedPoints(
        features,
        currentDateNumRef.current,
        deploymentMetadataRef.current,
      );
      upsertConnectionLine(map, points);
    };
    updateVectorLineRef.current = updateConnectionLine;

    const handleSourceData = (e) => {
      if (e.sourceId !== TIMELINE_SOURCE_ID) {
        return;
      }

      const sourceLayer = getResolvedSourceLayer();
      if (sourceLayer) {
        ensureQueryLayer(sourceLayer);
      }

      if (map.isSourceLoaded(TIMELINE_SOURCE_ID)) {
        updateConnectionLine();
      }
    };

    const startVectorTimeline = () => {
      const dataSourceId = rawDataSourceId?.trim().replace(/^mapbox:\/\//, "");
      if (!dataSourceId) {
        console.warn("Missing VITE_MAPBOX_SHIP_TIMELINE_DATA_SOURCE_ID.");
        return;
      }

      if (!dataSourceId.includes(".")) {
        console.warn(
          `VITE_MAPBOX_SHIP_TIMELINE_DATA_SOURCE_ID ("${dataSourceId}") is missing the Mapbox username prefix (expected "username.tileset_id").`,
        );
      }

      if (!map.getSource(TIMELINE_SOURCE_ID)) {
        map.addSource(TIMELINE_SOURCE_ID, {
          type: "vector",
          url: `mapbox://${dataSourceId}`,
        });
      }

      const initialSourceLayer = getResolvedSourceLayer();
      if (initialSourceLayer) {
        ensureQueryLayer(initialSourceLayer);
      }

      map.on("sourcedata", handleSourceData);
      updateConnectionLine();
    };

    let isCancelled = false;
    const abortController = new AbortController();

    // Prefer GeoJSON when available; fall back to existing vector-tile infrastructure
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
            geoJsonDataRef.current = geojson;
            setDeployments(
              extractDeploymentsFromGeoJson(
                geojson,
                deploymentMetadataRef.current,
              ),
            );
            renderGeoJsonTimeline(
              map,
              geojson,
              currentDateNumRef.current,
              deploymentMetadataRef.current,
            );
            return;
          }
        }
      } catch (err) {
        if (err.name === "AbortError") {
          return;
        }
      }

      if (!isCancelled) {
        startVectorTimeline();
      }
    });

    return () => {
      isCancelled = true;
      abortController.abort();
      map.off("click", GEOJSON_POINTS_LAYER_ID, handlePointClick);
      map.off("mouseenter", GEOJSON_POINTS_LAYER_ID, handlePointMouseEnter);
      map.off("mouseleave", GEOJSON_POINTS_LAYER_ID, handlePointMouseLeave);
      map.off("sourcedata", handleSourceData);
      popupRef.current?.remove();
      popupRootRef.current?.unmount();
      popupRootRef.current = null;
      geoJsonDataRef.current = null;
      deploymentMetadataRef.current = null;
      updateVectorLineRef.current = null;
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
    if (!map) {
      return;
    }

    if (geoJsonDataRef.current) {
      updateGeoJsonTimeline(
        map,
        geoJsonDataRef.current,
        currentDateNum,
        deploymentMetadataRef.current,
      );
    } else if (
      map.getSource(TIMELINE_SOURCE_ID) &&
      map.isSourceLoaded(TIMELINE_SOURCE_ID)
    ) {
      updateVectorLineRef.current?.();
    }
  }, [currentDateNum]);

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
