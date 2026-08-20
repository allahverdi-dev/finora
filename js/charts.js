/**
 * Hand-built SVG charts. No charting library.
 *
 * Design rules
 *  - Every builder is a pure function: data in, DOM out. Nothing reads the
 *    store, so charts can be rendered from tests or from any view.
 *  - Every chart ships an accessible equivalent. The SVG itself is
 *    `role="img"` with a summary label, and a visually hidden table carries
 *    the exact figures, because a screen reader cannot read a `<path>`.
 *  - Colour is never the only carrier of meaning: series are labelled and the
 *    underlying table is always present.
 */

import { el, append, clear } from './ui.js';
import { formatMoney, formatMoneyCompact, formatPercent, roundMoney, safeDivide } from './utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/* ============================================================
   SVG primitives
   ============================================================ */

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    node.setAttribute(key, String(value));
  }
  return node;
}

function svgText(content, attrs) {
  const node = svgEl('text', attrs);
  node.textContent = content;
  return node;
}

/**
 * Rounds an axis maximum up to a readable step (1/2/5 x 10^n) so the grid
 * labels are numbers a person would actually write down.
 */
export function niceMax(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

/** Visually hidden data table — the accessible twin of every chart. */
function dataTable(caption, headers, rows) {
  return el('table', { className: 'sr-only' }, [
    el('caption', { text: caption }),
    el('thead', {}, [
      el('tr', {}, headers.map((header) => el('th', { attrs: { scope: 'col' }, text: header })))
    ]),
    el('tbody', {}, rows.map((row) => el('tr', {}, row.map((cell, index) => (
      index === 0
        ? el('th', { attrs: { scope: 'row' }, text: String(cell) })
        : el('td', { text: String(cell) })
    )))))
  ]);
}

function chartFigure({ svg, summary, table, legend = null }) {
  return el('figure', { className: 'chart-frame' }, [
    legend,
    svg,
    table,
    el('figcaption', { className: 'summary-text', text: summary })
  ]);
}

export function chartEmpty(message) {
  return el('p', { className: 'chart-empty', text: message });
}

/* ============================================================
   Legend
   ============================================================ */

export function legend(items) {
  return el('div', { className: 'chart-legend' }, items.map((item) => el('span', {
    className: 'chart-legend__item'
  }, [
    el('span', { className: 'swatch', style: { '--swatch': item.color } }),
    el('span', { text: item.label })
  ])));
}

/* ============================================================
   Cashflow: grouped bars, with an optional net line
   ============================================================ */

/**
 * @param {{
 *   series: Array<{key, label, longLabel, income, expenses, net}>,
 *   currency: string,
 *   width?: number, height?: number,
 *   showNetLine?: boolean,
 *   caption?: string
 * }} options
 */
export function cashflowChart({
  series,
  currency,
  width = 720,
  height = 250,
  showNetLine = false,
  caption = 'Monthly income and spending'
}) {
  if (!series || !series.length) return chartEmpty('No activity in this period yet.');

  const padding = { top: 12, right: 10, bottom: 26, left: 52 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  const peak = Math.max(
    ...series.map((point) => Math.max(point.income, point.expenses)),
    ...(showNetLine ? series.map((point) => Math.abs(point.net)) : []),
    1
  );
  const max = niceMax(peak);

  const svg = svgEl('svg', {
    class: 'chart',
    viewBox: `0 0 ${width} ${height}`,
    height,
    role: 'img',
    'aria-label': `${caption}. Full figures are in the table that follows.`
  });

  // --- horizontal grid + y labels
  const gridSteps = 4;
  for (let step = 0; step <= gridSteps; step += 1) {
    const value = (max / gridSteps) * step;
    const y = padding.top + plotHeight - (plotHeight * step) / gridSteps;
    svg.appendChild(svgEl('line', {
      class: 'chart__grid-line',
      x1: padding.left, x2: width - padding.right, y1: y, y2: y
    }));
    svg.appendChild(svgText(formatMoneyCompact(value, currency), {
      class: 'chart__axis-label',
      x: padding.left - 8, y: y + 3.5, 'text-anchor': 'end'
    }));
  }

  // --- bars
  const slot = plotWidth / series.length;
  const barWidth = Math.max(4, Math.min(18, slot * 0.28));
  const gap = 3;

  const scale = (value) => (plotHeight * value) / max;
  const centreOf = (index) => padding.left + slot * index + slot / 2;

  series.forEach((point, index) => {
    const centre = centreOf(index);
    const incomeHeight = scale(point.income);
    const expenseHeight = scale(point.expenses);

    svg.appendChild(svgEl('rect', {
      class: 'chart__bar chart__bar--in',
      x: centre - barWidth - gap / 2,
      y: padding.top + plotHeight - incomeHeight,
      width: barWidth,
      height: Math.max(point.income > 0 ? 1.5 : 0, incomeHeight),
      rx: 1.5
    }));

    svg.appendChild(svgEl('rect', {
      class: 'chart__bar chart__bar--out',
      x: centre + gap / 2,
      y: padding.top + plotHeight - expenseHeight,
      width: barWidth,
      height: Math.max(point.expenses > 0 ? 1.5 : 0, expenseHeight),
      rx: 1.5
    }));

    svg.appendChild(svgText(point.label, {
      class: 'chart__axis-label',
      x: centre, y: height - 8, 'text-anchor': 'middle'
    }));
  });

  // --- net line
  if (showNetLine) {
    const points = series.map((point, index) => [
      centreOf(index),
      padding.top + plotHeight - scale(Math.max(0, point.net))
    ]);
    const d = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    svg.appendChild(svgEl('path', { class: 'chart__line', d }));
    for (const [x, y] of points) {
      svg.appendChild(svgEl('circle', { class: 'chart__point', cx: x, cy: y, r: 2.6 }));
    }
  }

  const table = dataTable(
    caption,
    ['Month', 'Income', 'Spending', 'Net'],
    series.map((point) => [
      point.longLabel || point.label,
      formatMoney(point.income, currency),
      formatMoney(point.expenses, currency),
      formatMoney(point.net, currency)
    ])
  );

  const totalIncome = roundMoney(series.reduce((total, point) => total + point.income, 0));
  const totalExpenses = roundMoney(series.reduce((total, point) => total + point.expenses, 0));
  const summary = `${formatMoney(totalIncome, currency)} in, ${formatMoney(totalExpenses, currency)} out `
    + `across ${series.length} ${series.length === 1 ? 'month' : 'months'}. `
    + `Net ${formatMoney(totalIncome - totalExpenses, currency)}.`;

  return chartFigure({
    svg,
    table,
    summary,
    legend: legend([
      { label: 'Income', color: 'var(--pos)' },
      { label: 'Spending', color: 'var(--neg)' },
      ...(showNetLine ? [{ label: 'Net', color: 'var(--cat-4)' }] : [])
    ])
  });
}

/* ============================================================
   Donut: share of spending by category
   ============================================================ */

/**
 * @param {{rows: Array<{name, amount, share, color}>, total: number,
 *   currency: string, size?: number, centreLabel?: string}} options
 */
export function donutChart({ rows, total, currency, size = 168, centreLabel = 'Total spent' }) {
  if (!rows || !rows.length || total <= 0) {
    return chartEmpty('Nothing spent in this period yet.');
  }

  const stroke = 20;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const centre = size / 2;

  const svg = svgEl('svg', {
    class: 'donut',
    viewBox: `0 0 ${size} ${size}`,
    width: size,
    height: size,
    role: 'img',
    'aria-label': `Spending split by category, totalling ${formatMoney(total, currency)}.`
  });

  svg.appendChild(svgEl('circle', {
    class: 'donut__track',
    cx: centre, cy: centre, r: radius, 'stroke-width': stroke
  }));

  // Rotate so the first segment starts at 12 o'clock.
  const group = svgEl('g', { transform: `rotate(-90 ${centre} ${centre})` });
  let offset = 0;

  for (const row of rows) {
    const share = Math.max(0, Math.min(row.share, 1));
    if (share <= 0) continue;
    const length = circumference * share;
    group.appendChild(svgEl('circle', {
      class: 'donut__seg',
      cx: centre, cy: centre, r: radius,
      fill: 'none',
      stroke: `var(--cat-${Math.min(Math.max(row.color || 8, 1), 8)})`,
      'stroke-width': stroke,
      'stroke-dasharray': `${length.toFixed(2)} ${(circumference - length).toFixed(2)}`,
      'stroke-dashoffset': (-offset).toFixed(2)
    }));
    offset += length;
  }
  svg.appendChild(group);

  svg.appendChild(svgText(centreLabel.toUpperCase(), {
    class: 'donut__center-label', x: centre, y: centre - 6
  }));
  svg.appendChild(svgText(formatMoneyCompact(total, currency), {
    class: 'donut__center-value', x: centre, y: centre + 14
  }));

  const table = dataTable(
    'Spending by category',
    ['Category', 'Amount', 'Share'],
    rows.map((row) => [row.name, formatMoney(row.amount, currency), formatPercent(row.share, 0)])
  );

  const top = rows[0];
  const summary = `${top.name} is the largest category at ${formatMoney(top.amount, currency)}, `
    + `${formatPercent(top.share, 0)} of ${formatMoney(total, currency)} spent.`;

  return chartFigure({ svg, table, summary });
}

/* ============================================================
   Line: a single value over time
   ============================================================ */

/**
 * @param {{points: Array<{label, longLabel?, value}>, width?, height?,
 *   formatValue?: Function, caption?: string, fillArea?: boolean}} options
 */
export function lineChart({
  points,
  width = 720,
  height = 190,
  formatValue = (value) => String(value),
  caption = 'Trend',
  fillArea = true
}) {
  if (!points || points.length < 2) {
    return chartEmpty('At least two months of data are needed for a trend.');
  }

  const padding = { top: 12, right: 10, bottom: 26, left: 52 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  const values = points.map((point) => point.value);
  const rawMax = Math.max(...values, 0);
  const rawMin = Math.min(...values, 0);
  const max = rawMax === rawMin ? rawMax + 1 : rawMax;
  const min = rawMin;
  const span = max - min || 1;

  const x = (index) => padding.left + (plotWidth * index) / (points.length - 1);
  const y = (value) => padding.top + plotHeight - (plotHeight * (value - min)) / span;

  const svg = svgEl('svg', {
    class: 'chart',
    viewBox: `0 0 ${width} ${height}`,
    height,
    role: 'img',
    'aria-label': `${caption}. Full figures are in the table that follows.`
  });

  for (let step = 0; step <= 3; step += 1) {
    const value = min + (span / 3) * step;
    const lineY = y(value);
    svg.appendChild(svgEl('line', {
      class: 'chart__grid-line', x1: padding.left, x2: width - padding.right, y1: lineY, y2: lineY
    }));
    svg.appendChild(svgText(formatValue(value), {
      class: 'chart__axis-label', x: padding.left - 8, y: lineY + 3.5, 'text-anchor': 'end'
    }));
  }

  if (min < 0 && max > 0) {
    svg.appendChild(svgEl('line', {
      class: 'chart__zero', x1: padding.left, x2: width - padding.right, y1: y(0), y2: y(0)
    }));
  }

  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)} ${y(point.value).toFixed(1)}`).join(' ');

  if (fillArea) {
    const base = y(Math.max(min, 0));
    svg.appendChild(svgEl('path', {
      class: 'chart__area',
      d: `${path} L${x(points.length - 1).toFixed(1)} ${base.toFixed(1)} L${x(0).toFixed(1)} ${base.toFixed(1)} Z`
    }));
  }

  svg.appendChild(svgEl('path', { class: 'chart__line', d: path }));

  points.forEach((point, index) => {
    svg.appendChild(svgEl('circle', {
      class: 'chart__point', cx: x(index), cy: y(point.value), r: 2.8
    }));
    svg.appendChild(svgText(point.label, {
      class: 'chart__axis-label', x: x(index), y: height - 8, 'text-anchor': 'middle'
    }));
  });

  const table = dataTable(
    caption,
    ['Month', 'Value'],
    points.map((point) => [point.longLabel || point.label, formatValue(point.value)])
  );

  const first = points[0];
  const last = points[points.length - 1];
  const direction = last.value > first.value ? 'risen' : last.value < first.value ? 'fallen' : 'stayed level';
  const summary = `${caption}: ${direction} from ${formatValue(first.value)} in ${first.longLabel || first.label} `
    + `to ${formatValue(last.value)} in ${last.longLabel || last.label}.`;

  return chartFigure({ svg, table, summary });
}

/* ============================================================
   Horizontal bars: category ranking
   ============================================================ */

/**
 * Ranked list with an inline bar per row. More legible than a pie for
 * comparing more than four categories.
 */
export function rankedBars({ rows, currency, max = null }) {
  if (!rows || !rows.length) return chartEmpty('No spending to rank yet.');

  const peak = max || Math.max(...rows.map((row) => row.amount), 1);

  return el('div', { className: 'topcat' }, rows.map((row) => {
    const colorVar = `var(--cat-${Math.min(Math.max(row.color || 8, 1), 8)})`;
    return el('div', { className: 'topcat__item' }, [
      el('div', { className: 'topcat__line' }, [
        el('span', { className: 'topcat__name' }, [
          el('span', { className: 'swatch', style: { '--swatch': colorVar } }),
          el('span', { text: row.name })
        ]),
        el('span', { className: 'topcat__figs' }, [
          el('span', { className: 'text-xs text-3', text: formatPercent(row.share, 0) }),
          el('span', { className: 'topcat__amount', text: formatMoney(row.amount, currency) })
        ])
      ]),
      el('div', {
        className: 'topcat__bar',
        attrs: {
          role: 'img',
          'aria-label': `${row.name}: ${formatMoney(row.amount, currency)}, ${formatPercent(row.share, 0)} of spending`
        }
      }, [
        el('div', {
          className: 'topcat__fill',
          style: { '--swatch': colorVar, width: `${safeDivide(row.amount, peak, 0) * 100}%` }
        })
      ])
    ]);
  }));
}

/** Replaces a chart container's contents in one step. */
export function mountChart(host, node) {
  clear(host);
  append(host, [node]);
  return host;
}
