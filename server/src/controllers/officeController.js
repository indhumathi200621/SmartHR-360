const { asyncHandler } = require('../utils/asyncHandler');
const prisma = require('../config/prisma');

const OFFICE_NAME = 'Virtual Tech Services';
const OFFICE_ADDRESS = 'Ram Nagar, Thirumoorthy Street (behind Rakki Cinemas), Ambattur, Chennai - 600053, Tamil Nadu';

const officeSelect = {
  name: true,
  address: true,
  latitude: true,
  longitude: true,
  geofenceRadiusMeters: true,
};

function officeResponse(office) {
  return {
    ...office,
    address: OFFICE_ADDRESS,
    isConfigured: office.latitude !== null && office.longitude !== null,
  };
}

const getOffice = asyncHandler(async (_req, res) => {
  const office = await prisma.officeLocation.findFirst({
    where: { name: OFFICE_NAME, isActive: true },
    orderBy: { updatedAt: 'desc' },
    select: officeSelect,
  });
  if (!office) {
    return res.json({
      name: OFFICE_NAME,
      address: OFFICE_ADDRESS,
      latitude: null,
      longitude: null,
      geofenceRadiusMeters: 50,
      isConfigured: false,
    });
  }
  return res.json(officeResponse(office));
});

const updateOffice = asyncHandler(async (req, res) => {
  const { latitude, longitude } = req.body || {};
  const radius = req.body && req.body.geofenceRadiusMeters !== undefined
    ? req.body.geofenceRadiusMeters
    : 50;

  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    return res.status(400).json({ error: 'Latitude must be a number between -90 and 90' });
  }
  if (
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return res.status(400).json({ error: 'Longitude must be a number between -180 and 180' });
  }
  if (!Number.isSafeInteger(radius) || radius < 1 || radius > 2147483647) {
    return res.status(400).json({ error: 'Geofence radius must be a positive whole number' });
  }

  const result = await prisma.$transaction(async (tx) => {
    const activeOffice = await tx.officeLocation.findFirst({
      where: { name: OFFICE_NAME, isActive: true },
      orderBy: { updatedAt: 'desc' },
    });
    const data = {
      name: OFFICE_NAME,
      address: OFFICE_ADDRESS,
      latitude,
      longitude,
      geofenceRadiusMeters: radius,
      isActive: true,
    };
    const office = activeOffice
      ? await tx.officeLocation.update({ where: { id: activeOffice.id }, data, select: { id: true, ...officeSelect } })
      : await tx.officeLocation.create({ data, select: { id: true, ...officeSelect } });
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'UPDATE_OFFICE_GEOFENCE',
        entityType: 'OfficeLocation',
        entityId: office.id,
        ipAddress: req.ip,
        metadata: { latitude, longitude, geofenceRadiusMeters: radius },
      },
    });
    return office;
  });
  return res.json(officeResponse(result));
});

module.exports = { getOffice, updateOffice };
