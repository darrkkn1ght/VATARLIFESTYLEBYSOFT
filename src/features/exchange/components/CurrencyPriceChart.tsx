import { useEffect, useMemo, useState } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import type { CurrencyRateTickRecord } from '@/lib/supabase/database.types';
import { cn } from '@/lib/utilities/cn';

type TimeRange = '1H' | '24H' | '7D' | 'ALL';

interface CurrencyPriceChartProps {
  ticks: CurrencyRateTickRecord[];
  currentBuyRate: number;
  currentSellRate: number;
  open24h: number;
  high24h: number;
  low24h: number;
  compact?: boolean;
}

export function CurrencyPriceChart({
  ticks,
  currentBuyRate,
  currentSellRate,
  open24h,
  high24h,
  low24h,
  compact = false,
}: CurrencyPriceChartProps) {
  const [range, setRange] = useState<TimeRange>('24H');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [liveClock, setLiveClock] = useState(() =>
    new Date().toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveClock(
        new Date().toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const filteredTicks = useMemo(() => {
    const now = Date.now();
    const cutoffMs =
      range === '1H'
        ? 3_600_000
        : range === '24H'
          ? 86_400_000
          : range === '7D'
            ? 7 * 86_400_000
            : Number.POSITIVE_INFINITY;

    const base = ticks.filter(
      (t) => now - new Date(t.created_at).getTime() <= cutoffMs,
    );

    const list = base.length >= 2 ? base : ticks.slice(-12);
    if (list.length === 0) {
      return [
        {
          id: 'init-1',
          buy_rate_1t: open24h || currentBuyRate,
          buy_rate_500b: Math.round((open24h || currentBuyRate) * 0.52),
          sell_rate_1t: currentSellRate,
          note: 'Open',
          changed_by: null,
          created_at: new Date(now - 3_600_000).toISOString(),
        },
        {
          id: 'init-2',
          buy_rate_1t: currentBuyRate,
          buy_rate_500b: Math.round(currentBuyRate * 0.52),
          sell_rate_1t: currentSellRate,
          note: 'Live',
          changed_by: null,
          created_at: new Date(now).toISOString(),
        },
      ];
    }
    return list;
  }, [currentBuyRate, currentSellRate, open24h, range, ticks]);

  const rangeOpen =
    filteredTicks[0]?.buy_rate_1t ?? open24h ?? currentBuyRate;
  const changeNgn = currentBuyRate - rangeOpen;
  const changePct = rangeOpen > 0 ? (changeNgn / rangeOpen) * 100 : 0;
  const isPositive = changeNgn >= 0;

  const width = 760;
  const height = compact ? 180 : 250;
  const padX = 16;
  const padY = 22;

  const { buyPoints, sellPoints, areaPath, coords, minVal, maxVal } = useMemo(() => {
    const allVals = filteredTicks.flatMap((t) => [t.buy_rate_1t, t.sell_rate_1t]);
    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const padding = Math.max(60, Math.round((rawMax - rawMin) * 0.18));
    const lo = Math.max(0, rawMin - padding);
    const hi = rawMax + padding;
    const span = Math.max(1, hi - lo);

    const pts = filteredTicks.map((tick, idx) => {
      const x =
        padX +
        (idx / Math.max(1, filteredTicks.length - 1)) * (width - padX * 2);
      const buyY =
        height - padY - ((tick.buy_rate_1t - lo) / span) * (height - padY * 2);
      const sellY =
        height - padY - ((tick.sell_rate_1t - lo) / span) * (height - padY * 2);
      return { x, buyY, sellY, tick };
    });

    const buyLine = pts.map((p) => `${p.x.toFixed(1)},${p.buyY.toFixed(1)}`).join(' ');
    const sellLine = pts.map((p) => `${p.x.toFixed(1)},${p.sellY.toFixed(1)}`).join(' ');
    const first = pts[0];
    const last = pts[pts.length - 1];
    const area = `M ${first.x.toFixed(1)},${(height - padY).toFixed(1)} L ${pts
      .map((p) => `${p.x.toFixed(1)},${p.buyY.toFixed(1)}`)
      .join(' L ')} L ${last.x.toFixed(1)},${(height - padY).toFixed(1)} Z`;

    return {
      buyPoints: buyLine,
      sellPoints: sellLine,
      areaPath: area,
      coords: pts,
      minVal: lo,
      maxVal: hi,
    };
  }, [filteredTicks, height]);

  const activePoint =
    hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : coords[coords.length - 1];

  const strokeColor = isPositive ? '#34d399' : '#fb7185';

  return (
    <div className="border border-brand-gold/40 bg-brand-charcoal/80 p-4 sm:p-6">
      {/* Market Ticker Top Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-heading text-[11px] font-semibold tracking-[0.2em] text-brand-gold uppercase">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              LLN / NGN Live Index (1 Trillion)
            </span>
            <span className="border hairline-border bg-brand-black px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
              LIVE &bull; {liveClock}
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
            <span className="font-heading text-3xl font-bold text-brand-white sm:text-4xl">
              ₦{activePoint.tick.buy_rate_1t.toLocaleString()}
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1 border px-2 py-0.5 font-mono text-xs font-semibold',
                isPositive
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                  : 'border-rose-500/45 bg-rose-500/15 text-rose-300',
              )}
            >
              {isPositive ? (
                <TrendingUp className="h-3.5 w-3.5" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5" />
              )}
              {isPositive ? '+' : ''}
              ₦{changeNgn.toLocaleString()} ({isPositive ? '+' : ''}
              {changePct.toFixed(1)}%)
            </span>
            <span className="font-mono text-xs text-brand-muted">
              Sell-Back:{' '}
              <strong className="text-brand-gold">
                ₦{activePoint.tick.sell_rate_1t.toLocaleString()}/T
              </strong>
            </span>
          </div>

          {activePoint.tick.note && (
            <p className="mt-1 font-mono text-[11px] text-brand-muted">
              {new Date(activePoint.tick.created_at).toLocaleString([], {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              &bull; {activePoint.tick.note}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="hidden gap-4 border-r hairline-border pr-4 text-xs sm:flex">
            <div>
              <span className="block text-[10px] text-brand-muted uppercase">24h High</span>
              <span className="font-mono font-semibold text-emerald-300">
                ₦{high24h.toLocaleString()}
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-brand-muted uppercase">24h Low</span>
              <span className="font-mono font-semibold text-rose-300">
                ₦{low24h.toLocaleString()}
              </span>
            </div>
          </div>

          <div className="flex border hairline-border bg-brand-black p-0.5">
            {(['1H', '24H', '7D', 'ALL'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={cn(
                  'cursor-pointer px-2.5 py-1 font-mono text-[11px] transition-colors',
                  range === r
                    ? 'bg-brand-gold font-bold text-brand-black'
                    : 'text-brand-muted hover:text-brand-white',
                )}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive SVG Area Chart */}
      <div className="relative mt-4 overflow-hidden border hairline-border bg-brand-black/90 p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-44 w-full select-none sm:h-60"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="vatarChartFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid Lines */}
          {[0.2, 0.5, 0.8].map((ratio) => {
            const y = padY + ratio * (height - padY * 2);
            const labelVal = Math.round(maxVal - ratio * (maxVal - minVal));
            return (
              <g key={ratio}>
                <line
                  x1={padX}
                  y1={y}
                  x2={width - padX}
                  y2={y}
                  stroke="rgba(255,255,255,0.07)"
                  strokeDasharray="4 4"
                />
                <text
                  x={width - padX - 4}
                  y={y - 4}
                  textAnchor="end"
                  fill="rgba(255,255,255,0.35)"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  ₦{labelVal.toLocaleString()}
                </text>
              </g>
            );
          })}

          {/* Area under Buy Rate */}
          <path d={areaPath} fill="url(#vatarChartFill)" />

          {/* Dashed Sell-Back Spread Line */}
          <polyline
            fill="none"
            stroke="#d4af37"
            strokeWidth="1.6"
            strokeDasharray="5 4"
            strokeOpacity="0.75"
            points={sellPoints}
          />

          {/* Primary Buy Rate Line */}
          <polyline
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={buyPoints}
          />

          {/* Active Point Marker */}
          {activePoint && (
            <g>
              <line
                x1={activePoint.x}
                y1={padY}
                x2={activePoint.x}
                y2={height - padY}
                stroke="rgba(212,175,55,0.35)"
                strokeDasharray="3 3"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.buyY}
                r="5"
                fill={strokeColor}
                stroke="#09090b"
                strokeWidth="2"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.sellY}
                r="4"
                fill="#d4af37"
                stroke="#09090b"
                strokeWidth="1.5"
              />
            </g>
          )}

          {/* Invisible Hover Columns for Touch/Mouse Scrubbing */}
          {coords.map((pt, idx) => {
            const colWidth = width / Math.max(1, coords.length);
            return (
              <rect
                key={pt.tick.id}
                x={Math.max(0, pt.x - colWidth / 2)}
                y={0}
                width={colWidth}
                height={height}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
                onClick={() => setHoverIdx(idx)}
              />
            );
          })}
        </svg>

        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 px-2 text-[11px] text-brand-muted">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2 w-4"
                style={{ backgroundColor: strokeColor }}
              />
              Buy Rate (₦{currentBuyRate.toLocaleString()}/T)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-brand-gold" />
              Sell-Back Rate (₦{currentSellRate.toLocaleString()}/T)
            </span>
          </div>
          <span>Updates live automatically</span>
        </div>
      </div>
    </div>
  );
}
