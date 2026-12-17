const { asyncHandler } = require('../utils/asyncHandler');
const prisma = require('../config/prisma');

const IST = 'Asia/Kolkata';

function istDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function lastSevenDates() {
  const today = istDateString();
  const [year, month, day] = today.split('-').map(Number);
  const lastDate = new Date(Date.UTC(year, month - 1, day, 12));
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(lastDate);
    date.setUTCDate(lastDate.getUTCDate() - (6 - index));
    return date.toISOString().slice(0, 10);
  });
}

function summarizeAttendance(rows, totalPeople) {
  const present = rows.filter((row) => row.status === 'PRESENT' || row.status === 'HALF_DAY').length;
  const late = rows.filter((row) => row.status === 'LATE').length;
  const onLeave = rows.filter((row) => row.status === 'ON_LEAVE').length;
  return {
    present,
    late,
    onLeave,
    absent: Math.max(0, totalPeople - present - late - onLeave),
  };
}

async function getCalendarRules(dates, users) {
  const departmentIds = [...new Set(users.map((user) => user.departmentId).filter(Boolean))];
  const [holidays, weeklyOffs] = await Promise.all([
    prisma.holiday.findMany({
      where: { isActive: true, date: { in: dates.map((date) => new Date(`${date}T00:00:00.000Z`)) } },
      select: { date: true },
    }),
    prisma.weeklyOff.findMany({
      where: { isActive: true, OR: [{ departmentId: null }, { departmentId: { in: departmentIds } }] },
      select: { dayOfWeek: true, departmentId: true },
    }),
  ]);
  return {
    holidays: new Set(holidays.map(({ date }) => date.toISOString().slice(0, 10))),
    weeklyOffs,
  };
}

function isScheduledWorkDay(user, date, calendarRules) {
  if (calendarRules.holidays.has(date)) return false;
  const dayOfWeek = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return !calendarRules.weeklyOffs.some((weeklyOff) =>
    weeklyOff.dayOfWeek === dayOfWeek &&
    (weeklyOff.departmentId === null || weeklyOff.departmentId === user.departmentId));
}

async function getTrend(users, dates) {
  const userIds = users.map(({ id }) => id);
  if (!userIds.length) return dates.map((date) => ({ date, present: 0, late: 0, onLeave: 0 }));
  const [rows, calendarRules] = await Promise.all([
    prisma.attendance.findMany({
      where: { userId: { in: userIds }, dateString: { in: dates } },
      select: { userId: true, dateString: true, status: true },
    }),
    getCalendarRules(dates, users),
  ]);
  return dates.map((date) => {
    const scheduledUsers = users.filter((user) => isScheduledWorkDay(user, date, calendarRules));
    const eligibleIds = new Set(scheduledUsers.map(({ id }) => id));
    const dateRows = rows.filter((row) => row.dateString === date && eligibleIds.has(row.userId));
    const summary = summarizeAttendance(dateRows, scheduledUsers.length);
    return { date, present: summary.present, late: summary.late, onLeave: summary.onLeave, absent: summary.absent };
  });
}

const getHrDashboard = asyncHandler(async (_req, res) => {
  const today = istDateString();
  const dates = lastSevenDates();
  const [employees, totalActiveStaff, todayRows, pendingApprovals, office] = await Promise.all([
    prisma.user.findMany({
      where: { role: 'EMPLOYEE', isActive: true },
      select: { id: true, departmentId: true },
    }),
    prisma.user.count({ where: { isActive: true } }),
    prisma.attendance.findMany({
      where: { dateString: today, user: { role: 'EMPLOYEE', isActive: true } },
      select: { status: true },
    }),
    prisma.leaveRequest.count({ where: { status: 'TL_RECOMMENDED' } }),
    prisma.officeLocation.findFirst({
      where: { isActive: true },
      orderBy: { updatedAt: 'desc' },
      select: { name: true, address: true, latitude: true, longitude: true, geofenceRadiusMeters: true },
    }),
  ]);
  const employeeIds = employees.map(({ id }) => id);
  const [trend, todayRules] = await Promise.all([
    getTrend(employees, dates),
    getCalendarRules([today], employees),
  ]);
  const scheduledToday = employees.filter((employee) => isScheduledWorkDay(employee, today, todayRules)).length;
  return res.json({
    totalActiveStaff,
    totalActiveEmployees: employeeIds.length,
    attendance: summarizeAttendance(todayRows, scheduledToday),
    pendingHrApprovals: pendingApprovals,
    geofence: {
      isConfigured: Boolean(office && office.latitude !== null && office.longitude !== null),
      geofenceRadiusMeters: office ? office.geofenceRadiusMeters : null,
      officeName: office ? office.name : null,
      officeAddress: office ? office.address : null,
    },
    trend,
  });
});

const getTlDashboard = asyncHandler(async (req, res) => {
  const today = istDateString();
  const dates = lastSevenDates();
  const teams = await prisma.team.findMany({
    where: { leaderId: req.user.id, isActive: true },
    select: {
      id: true,
      name: true,
      members: {
        where: { user: { isActive: true } },
        select: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              departmentId: true,
              designation: true,
              attendance: {
                where: { dateString: today },
                select: { status: true, checkInTime: true, checkOutTime: true },
                take: 1,
              },
            },
          },
        },
      },
    },
  });
  const members = teams.flatMap((team) => team.members.map(({ user }) => user));
  const memberIds = members.map(({ id }) => id);
  const [todayRows, pendingReviews, trend, todayRules] = await Promise.all([
    memberIds.length
      ? prisma.attendance.findMany({
        where: { userId: { in: memberIds }, dateString: today },
        select: { status: true },
      })
      : Promise.resolve([]),
    memberIds.length
      ? prisma.leaveRequest.count({
        where: { userId: { in: memberIds }, status: 'PENDING' },
      })
      : Promise.resolve(0),
    getTrend(members, dates),
    getCalendarRules([today], members),
  ]);
  const scheduledToday = members.filter((member) => isScheduledWorkDay(member, today, todayRules)).length;
  return res.json({
    teams: teams.map(({ id, name }) => ({ id, name })),
    teamSize: members.length,
    attendance: summarizeAttendance(todayRows, scheduledToday),
    pendingTlReviews: pendingReviews,
    members: members.map((member) => ({
      id: member.id,
      name: `${member.firstName} ${member.lastName}`,
      designation: member.designation,
      attendance: member.attendance[0] || null,
    })),
    trend,
  });
});

const getEmployeeDashboard = asyncHandler(async (req, res) => {
  const today = istDateString();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [user, attendanceRows, balances] = await Promise.all([
    prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        employeeShifts: {
          where: {
            effectiveFrom: { lte: new Date(`${today}T00:00:00.000Z`) },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(`${today}T00:00:00.000Z`) } }],
          },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
          select: { shift: { select: { name: true, startTime: true, endTime: true, graceMinutes: true } } },
        },
      },
    }),
    prisma.attendance.findMany({
      where: { userId: req.user.id, dateString: { gte: monthStart, lte: today } },
      orderBy: { dateString: 'desc' },
      select: {
        dateString: true,
        status: true,
        checkInTime: true,
        checkOutTime: true,
        totalWorkingMinutes: true,
      },
    }),
    prisma.leaveBalance.findMany({
      where: { userId: req.user.id, year: Number(today.slice(0, 4)), leaveType: { code: { in: ['CL', 'SL', 'EL'] } } },
      select: {
        allocatedDays: true,
        usedDays: true,
        leaveType: { select: { code: true, name: true } },
      },
    }),
  ]);
  const todayAttendance = attendanceRows.find((row) => row.dateString === today) || null;
  const attendedRows = attendanceRows.filter((row) => ['PRESENT', 'HALF_DAY', 'LATE'].includes(row.status));
  const monthlyAttendance = {
    present: attendanceRows.filter((row) => ['PRESENT', 'HALF_DAY'].includes(row.status)).length,
    late: attendanceRows.filter((row) => row.status === 'LATE').length,
    onLeave: attendanceRows.filter((row) => row.status === 'ON_LEAVE').length,
    absent: attendanceRows.filter((row) => row.status === 'ABSENT').length,
    workingMinutes: attendedRows.reduce((total, row) => total + row.totalWorkingMinutes, 0),
    daysRecorded: attendanceRows.length,
  };
  const leaveBalances = ['CL', 'SL', 'EL'].map((code) => {
    const balance = balances.find((item) => item.leaveType.code === code);
    const allocated = balance ? Number(balance.allocatedDays) : 0;
    const used = balance ? Number(balance.usedDays) : 0;
    return {
      code,
      name: balance ? balance.leaveType.name : { CL: 'Casual Leave', SL: 'Sick Leave', EL: 'Earned Leave' }[code],
      allocated,
      used,
      remaining: Math.max(0, allocated - used),
    };
  });
  return res.json({
    today: todayAttendance,
    shift: user && user.employeeShifts[0] ? user.employeeShifts[0].shift : null,
    monthlyAttendance,
    leaveBalances,
    recentAttendance: attendanceRows.slice(0, 7),
  });
});

module.exports = { getHrDashboard, getTlDashboard, getEmployeeDashboard };
