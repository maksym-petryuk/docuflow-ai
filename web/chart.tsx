import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { dateLabel, type Stats } from './api';

export default function ProcessingChart({ trend }: { trend: Stats['trend'] }) {
  return (
    <div
      className="chart"
      role="img"
      aria-label={trend.map(({ day, count }) => day + ': ' + count).join(', ')}
    >
      <ResponsiveContainer width="100%" height={235}>
        <AreaChart data={trend} margin={{ left: -22, right: 12, top: 12, bottom: 4 }}>
          <defs>
            <linearGradient id="fill-trend" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#6759E8" stopOpacity={0.3} />
              <stop offset="100%" stopColor="#6759E8" stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--line)" vertical={false} />
          <XAxis
            tickLine={false}
            axisLine={false}
            dataKey="day"
            tickFormatter={(value) =>
              new Date(value + 'T00:00:00Z').toLocaleDateString('en', {
                weekday: 'short',
                timeZone: 'UTC',
              })
            }
            tick={{ fill: 'var(--muted)', fontSize: 12 }}
          />
          <YAxis
            allowDecimals={false}
            axisLine={false}
            tickLine={false}
            tick={{ fill: 'var(--muted)', fontSize: 12 }}
          />
          <Tooltip
            contentStyle={{
              background: 'var(--surface)',
              borderColor: 'var(--line)',
            }}
            labelFormatter={(value) => dateLabel(String(value))}
          />
          <Area
            type="monotone"
            dataKey="count"
            name="Processed"
            fill="url(#fill-trend)"
            stroke="#6759E8"
            strokeWidth={3}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
