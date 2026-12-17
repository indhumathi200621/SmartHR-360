require('dotenv').config();

const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const demoUsers = [
  {
    employeeId: 'EMP001',
    email: 'priya.hr@virtualtechservices.com',
    firstName: 'Priya',
    lastName: 'Ramanathan',
    role: 'HR_MANAGER',
    designation: 'HR Manager',
  },
  {
    employeeId: 'EMP002',
    email: 'karthik.tl@virtualtechservices.com',
    firstName: 'Karthik',
    lastName: 'Natarajan',
    role: 'TEAM_LEADER',
    designation: 'Team Leader',
  },
  {
    employeeId: 'EMP003',
    email: 'divya.emp@virtualtechservices.com',
    firstName: 'Divya',
    lastName: 'Balaji',
    role: 'EMPLOYEE',
    designation: 'Employee',
  },
];

async function seed() {
  const passwordHash = await bcrypt.hash('Password@123', 12);

  await prisma.companySetting.upsert({
    where: { key: 'companyProfile' },
    update: {
      value: {
        name: 'Virtual Tech Services',
        address: 'Ram Nagar, Thirumoorthy Street (behind Rakki Cinemas), Ambattur, Chennai - 600053, Tamil Nadu',
      },
    },
    create: {
      key: 'companyProfile',
      value: {
        name: 'Virtual Tech Services',
        address: 'Ram Nagar, Thirumoorthy Street (behind Rakki Cinemas), Ambattur, Chennai - 600053, Tamil Nadu',
      },
    },
  });

  const office = await prisma.officeLocation.findFirst({
    where: { name: 'Virtual Tech Services' },
  });
  const officeData = {
    name: 'Virtual Tech Services',
    address: 'Ram Nagar, Thirumoorthy Street (behind Rakki Cinemas), Ambattur, Chennai - 600053, Tamil Nadu',
    isActive: true,
  };
  if (office) {
    await prisma.officeLocation.update({ where: { id: office.id }, data: officeData });
  } else {
    await prisma.officeLocation.create({
      data: { ...officeData, latitude: null, longitude: null, geofenceRadiusMeters: 50 },
    });
  }

  await prisma.shift.upsert({
    where: { name: 'General Shift' },
    update: { startTime: '09:30', endTime: '18:30', graceMinutes: 15, isActive: true },
    create: { name: 'General Shift', startTime: '09:30', endTime: '18:30', graceMinutes: 15 },
  });

  const leaveTypes = [
    { code: 'CL', name: 'Casual Leave', days: 12, requiresDocument: false, description: 'For personal or urgent needs.' },
    { code: 'SL', name: 'Sick Leave', days: 10, requiresDocument: false, description: 'For illness or medical recovery.' },
    { code: 'EL', name: 'Earned Leave', days: 15, requiresDocument: false, description: 'Planned time off accrued annually.' },
  ];
  const savedLeaveTypes = [];
  for (const leaveType of leaveTypes) {
    savedLeaveTypes.push(
      await prisma.leaveType.upsert({
        where: { code: leaveType.code },
        update: {
          name: leaveType.name,
          description: leaveType.description,
          daysAllowedPerYear: leaveType.days,
          isPaid: true,
          requiresDocument: leaveType.requiresDocument,
          isActive: true,
        },
        create: {
          code: leaveType.code,
          name: leaveType.name,
          description: leaveType.description,
          daysAllowedPerYear: leaveType.days,
          isPaid: true,
          requiresDocument: leaveType.requiresDocument,
        },
      }),
    );
  }

  const users = [];
  for (const user of demoUsers) {
    users.push(
      await prisma.user.upsert({
        where: { employeeId: user.employeeId },
        update: {
          ...user,
          passwordHash,
          isActive: true,
          isActivated: true,
        },
        create: {
          ...user,
          passwordHash,
          isActive: true,
          isActivated: true,
        },
      }),
    );
  }

  let team = await prisma.team.findFirst({
    where: { name: 'Engineering Team', leaderId: users[1].id },
  });
  if (!team) {
    team = await prisma.team.create({
      data: { name: 'Engineering Team', leaderId: users[1].id },
    });
  }
  await prisma.teamMember.upsert({
    where: { userId: users[2].id },
    update: { teamId: team.id },
    create: { userId: users[2].id, teamId: team.id },
  });

  const year = new Date().getFullYear();
  for (const user of users) {
    for (let index = 0; index < leaveTypes.length; index += 1) {
      await prisma.leaveBalance.upsert({
        where: {
          userId_leaveTypeId_year: {
            userId: user.id,
            leaveTypeId: savedLeaveTypes[index].id,
            year,
          },
        },
        update: { allocatedDays: leaveTypes[index].days },
        create: {
          userId: user.id,
          leaveTypeId: savedLeaveTypes[index].id,
          year,
          allocatedDays: leaveTypes[index].days,
        },
      });
    }
  }

  console.log('SmartHR 360 seed data is ready.');
}

seed()
  .catch((error) => {
    console.error('Failed to seed SmartHR 360 data:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
