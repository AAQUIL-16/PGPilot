
const MATRIX_API_BASE_URL =
  "https://api.heigit.org/openrouteservice/v2/matrix";

const ALLOWED_MODES = [
  "driving-car",
  "foot-walking",
  "cycling-regular",
];

async function calculateCommuteMatrix(
  destinationLatitude,
  destinationLongitude,
  pgs,
  mode = "driving-car"
) {
  const apiKey = process.env.OPENROUTESERVICE_API_KEY;

  if (!apiKey) {
    throw new Error("OPENROUTESERVICE_API_KEY is missing");
  }

  if (!ALLOWED_MODES.includes(mode)) {
    throw new Error(`Unsupported travel mode: ${mode}`);
  }

  if (!Array.isArray(pgs) || pgs.length === 0 || pgs.length > 20) {
    throw new Error("Provide between 1 and 20 PGs");
  }

  const locations = [
    [Number(destinationLongitude), Number(destinationLatitude)],
    ...pgs.map((pg) => [
      Number(pg.longitude),
      Number(pg.latitude),
    ]),
  ];

  const validCoordinates = locations.every(
    ([longitude, latitude]) =>
      Number.isFinite(longitude) &&
      Number.isFinite(latitude) &&
      longitude >= -180 &&
      longitude <= 180 &&
      latitude >= -90 &&
      latitude <= 90
  );

  if (!validCoordinates) {
    throw new Error("Invalid destination or PG coordinates");
  }

  const url = `${MATRIX_API_BASE_URL}/${mode}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  let response;

  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        locations,
        sources: pgs.map((_, index) => index + 1),
        destinations: [0],
        metrics: ["distance", "duration"],
        units: "km",
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("OpenRouteService matrix request timed out");
    }

    throw new Error(`OpenRouteService network error: ${error.message}`);
  } finally {
    clearTimeout(timeout);
  }

  const contentType = response.headers.get("content-type") || "";
  const responseText = await response.text();

  let data;

  try {
    data = JSON.parse(responseText);
  } catch {
    console.error("OpenRouteService returned non-JSON response:", {
      url,
      status: response.status,
      contentType,
      responseStart: responseText.slice(0, 500),
    });

    throw new Error(
      `OpenRouteService returned non-JSON data (HTTP ${response.status})`
    );
  }

  if (!response.ok) {
    console.error("OpenRouteService error:", {
      status: response.status,
      response: data,
    });

    throw new Error(
      data.error?.message ||
      data.message ||
      `OpenRouteService request failed (HTTP ${response.status})`
    );
  }

  if (
    !Array.isArray(data.durations) ||
    !Array.isArray(data.distances) ||
    data.durations.length !== pgs.length ||
    data.distances.length !== pgs.length
  ) {
    throw new Error("OpenRouteService returned an invalid matrix structure");
  }

  return pgs.map((pg, index) => {
    const durationSeconds = data.durations[index]?.[0];
    const distanceKm = data.distances[index]?.[0];

    return {
      googlePlaceId: pg.googlePlaceId,
      name: pg.name,
      roadDistanceKm:
        Number.isFinite(distanceKm)
          ? Number(distanceKm.toFixed(2))
          : null,
      commuteMinutes:
        Number.isFinite(durationSeconds)
          ? Number((durationSeconds / 60).toFixed(1))
          : null,
      mode,
    };
  });
}

module.exports = { calculateCommuteMatrix };
