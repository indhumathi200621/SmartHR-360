const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function toDateKey(value) {
  if (typeof value === 'string') return value.slice(0, 10);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default function MonthlyCalendarGrid({ month, holidays = [], compact = false }) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const today = toDateKey(new Date());
  const holidaysByDate = new Map();

  holidays.forEach((holiday) => {
    const date = toDateKey(holiday.date);
    holidaysByDate.set(date, [...(holidaysByDate.get(date) || []), holiday]);
  });

  return (
    <div className={`monthly-calendar${compact ? ' compact' : ''}`}>
      <div className="monthly-calendar-grid monthly-calendar-weekdays">
        {weekdays.map((weekday) => <span key={weekday}>{weekday}</span>)}
      </div>
      <div className="monthly-calendar-grid">
        {Array.from({ length: firstWeekday }, (_, index) => <span className="monthly-calendar-empty" key={`empty-${index}`} />)}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const day = index + 1;
          const date = toDateKey(new Date(year, monthIndex, day));
          const dayHolidays = holidaysByDate.get(date) || [];
          const holidayNames = dayHolidays.map(({ name }) => name).join(', ');
          const weekday = new Date(year, monthIndex, day).getDay();
          const accessibleDate = new Intl.DateTimeFormat('en-IN', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          }).format(new Date(year, monthIndex, day));
          return (
            <span
              className={`monthly-calendar-day${date === today ? ' today' : ''}${weekday === 0 ? ' weekly-off' : ''}${dayHolidays.length ? ` has-holiday ${dayHolidays[0].type === 'GOVT' ? 'holiday-govt-day' : 'holiday-company-day'}` : ''}`}
              key={date}
              title={holidayNames ? `${holidayNames}${dayHolidays[0].type ? ` · ${dayHolidays[0].type === 'GOVT' ? 'Government' : 'Company'} holiday` : ''}` : accessibleDate}
              aria-label={`${accessibleDate}${holidayNames ? `: ${holidayNames}` : ''}`}
              role="img"
            >
              <span className="monthly-calendar-day-number">{day}</span>
              {dayHolidays.length > 0 && <i className={`holiday-${dayHolidays[0].type === 'GOVT' ? 'govt' : 'company'}`} aria-hidden="true" />}
            </span>
          );
        })}
      </div>
    </div>
  );
}
