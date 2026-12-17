import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const chartColors = ['#6366f1', '#22c55e', '#f59e0b', '#94a3b8'];

export function AttendanceDonut({ summary, compact = false }) {
  const data = [
    { name: 'Present', value: summary?.present || 0 },
    { name: 'Late', value: summary?.late || 0 },
    { name: 'On leave', value: summary?.onLeave || 0 },
    { name: 'Absent', value: summary?.absent || 0 },
  ];
  const hasData = data.some((item) => item.value > 0);
  const chartData = hasData ? data : [{ name: 'No data', value: 1 }];
  const colors = hasData ? chartColors : ['#cbd5e1'];
  const total = data.reduce((sum, item) => sum + item.value, 0);

  return (
    <div className={`donut-layout${compact ? ' compact-donut' : ''}`}>
      <div className="donut-chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={chartData} dataKey="value" nameKey="name" innerRadius="69%" outerRadius="92%" paddingAngle={hasData ? 4 : 0} stroke="none" cornerRadius={5}>
              {chartData.map((item, index) => <Cell key={item.name} fill={colors[index % colors.length]} />)}
            </Pie>
            {hasData && <Tooltip />}
          </PieChart>
        </ResponsiveContainer>
        <div className="donut-center"><strong>{total}</strong><span>{compact ? 'days' : 'people'}</span></div>
      </div>
      <div className="donut-legend">
        {data.map((item, index) => (
          <div className="legend-row" key={item.name}><span className="legend-color" style={{ backgroundColor: chartColors[index] }} /><span>{item.name}</span><strong>{item.value}</strong></div>
        ))}
      </div>
    </div>
  );
}

function tickDate(date) {
  if (!date) return '';
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
}

export function TrendArea({ data, dataKey = 'present', color = '#6366f1', label = 'Present' }) {
  return (
    <div className="trend-chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data || []} margin={{ top: 8, right: 4, bottom: 0, left: -20 }}>
          <defs><linearGradient id={`fill-${dataKey}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.28} /><stop offset="95%" stopColor={color} stopOpacity={0.015} /></linearGradient></defs>
          <XAxis dataKey="date" tickFormatter={tickDate} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
          <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
          <Tooltip labelFormatter={tickDate} />
          <Area type="monotone" dataKey={dataKey} name={label} stroke={color} strokeWidth={2.5} fill={`url(#fill-${dataKey})`} activeDot={{ r: 4, strokeWidth: 0 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TrendBars({ data }) {
  return (
    <div className="mini-bar-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data || []} margin={{ top: 10, right: 2, bottom: 0, left: -24 }} barCategoryGap="32%">
          <XAxis dataKey="date" tickFormatter={(value) => new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`))} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
          <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
          <Tooltip />
          <Bar dataKey="present" name="Present" fill="#6366f1" radius={[5, 5, 0, 0]} />
          <Bar dataKey="late" name="Late" fill="#f59e0b" radius={[5, 5, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
