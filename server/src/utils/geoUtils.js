const EARTH_RADIUS_METERS = 6371000;

function isValidCoordinate(latitude, longitude) {
  return Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180;
}

function haversineDistanceMeters(latitudeA, longitudeA, latitudeB, longitudeB) {
  if (
    !isValidCoordinate(latitudeA, longitudeA) ||
    !isValidCoordinate(latitudeB, longitudeB)
  ) {
    throw new RangeError('Haversine coordinates must be valid latitude and longitude values');
  }
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(latitudeB - latitudeA);
  const longitudeDelta = toRadians(longitudeB - longitudeA);
  const haversine = Math.min(1, Math.max(0,
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(latitudeA)) *
      Math.cos(toRadians(latitudeB)) *
      Math.sin(longitudeDelta / 2) ** 2));
  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function validateGpsAccuracy(accuracyMeters, maximumMeters = 50) {
  const valid = Number.isFinite(accuracyMeters) && accuracyMeters >= 0 && accuracyMeters <= maximumMeters;
  return {
    valid,
    accuracyMeters: Number.isFinite(accuracyMeters) ? accuracyMeters : null,
    maximumMeters,
    message: valid ? null : 'GPS accuracy too poor — move to an open area and retry',
  };
}

module.exports = { haversineDistanceMeters, isValidCoordinate, validateGpsAccuracy };
