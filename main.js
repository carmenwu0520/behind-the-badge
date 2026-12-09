import * as d3 from 'https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm';

// ---------- filters: one dropdown per field, each with an "Any" option ----------
const FILTERS = [
  { key: 'type', label: 'Type of misconduct' },
  { key: 'contact', label: 'Reason for police contact' },
  { key: 'c_eth', label: 'Complainant ethnicity' },
  { key: 'c_gender', label: 'Complainant gender' },
  { key: 'o_eth', label: 'Officer ethnicity' },
  { key: 'o_gender', label: 'Officer gender' },
  { key: 'o_rank', label: 'Officer rank at incident' },
];

const OUTCOMES = [
  { key: 'S', label: 'Substantiated' },
  { key: 'E', label: 'Exonerated' },
  { key: 'U', label: 'Unsubstantiated' },
];

const MIN_N = 30; // below this, results are flagged as unreliable
const pct = d3.format('.0%');
const num = d3.format(',');
const pts = (a, b) => Math.round(a * 100) - Math.round(b * 100); // difference in percentage points

// ---------- load data ----------
const data = await d3.csv('allegations.csv', (row) => ({
  ...row,
  months: Number(row.months),
  year: Number(row.year),
}));

const selection = Object.fromEntries(FILTERS.map((f) => [f.key, 'Any']));

// share of each outcome in a set of rows
function summarize(rows) {
  const counts = d3.rollup(rows, (v) => v.length, (d) => d.outcome);
  return OUTCOMES.map((o) => ({
    ...o,
    count: counts.get(o.key) ?? 0,
    share: rows.length ? (counts.get(o.key) ?? 0) / rows.length : 0,
  }));
}

const overall = new Map(summarize(data).map((d) => [d.key, d.share]));
const shareFor = (key, value) => summarize(data.filter((d) => d[key] === value))[0].share;

// ---------- example complaints ----------
// Each preset sets some filters and has its own "what to notice" note.
// Notes use live numbers (s = substantiated, e = exonerated, u = unsubstantiated shares).
const PRESETS = {
  all: {
    compare: 'type',
    filters: {},
    note: ({ s, e, u }) =>
      `Across every allegation, only <strong>${pct(s)}</strong> were substantiated. The most common result,
       <strong>${pct(u)}</strong>, is <em>unsubstantiated</em>: no ruling either way. Try an example above to see
       how much these numbers move.`,
  },
  force: {
    compare: 'type',
    filters: { type: 'Force' },
    note: ({ s, e }) =>
      `Only <strong>${pct(s)}</strong> of force allegations were substantiated, about half the overall rate.
       But look at <em>Exonerated</em>: <strong>${pct(e)}</strong>, far past the black tick. The board often agreed
       the force happened and ruled it was allowed.`,
  },
  authority: {
    compare: 'type',
    filters: { type: 'Abuse of Authority' },
    note: ({ s }) =>
      `Abuse-of-authority allegations (like unlawful stops or searches) are the most likely to be upheld:
       <strong>${pct(s)}</strong> substantiated, compared with ${pct(shareFor('type', 'Force'))} for use of force.
       Same board, same officers, very different odds.`,
  },
  warrant: {
    compare: 'contact',
    filters: { contact: 'Executing a warrant' },
    note: ({ s, e }) =>
      `When police were executing a warrant, only <strong>${pct(s)}</strong> of allegations were substantiated
       and <strong>${pct(e)}</strong> were exonerated. Officers acting on a warrant have more legal authority,
       which may be why more of their actions were judged proper.`,
  },
  lieutenant: {
    compare: 'o_rank',
    filters: { o_rank: 'Lieutenant' },
    note: ({ s }) =>
      `Allegations against lieutenants were substantiated <strong>${pct(s)}</strong> of the time, compared with
       ${pct(shareFor('o_rank', 'Police Officer'))} for police officers. Try the other ranks in the
       <em>Officer rank</em> dropdown: the rate drops step by step from police officer to lieutenant.`,
  },
  black: {
    compare: 'c_eth',
    filters: { c_eth: 'Black' },
    note: ({ s }) =>
      `With a Black complainant, <strong>${pct(s)}</strong> of allegations were substantiated. Now click
       <em>White complainant</em>: the bars barely move (${pct(shareFor('c_eth', 'White'))}). Across every
       complainant ethnicity the rate stays within a few points.`,
  },
  white: {
    compare: 'c_eth',
    filters: { c_eth: 'White' },
    note: ({ s }) =>
      `With a White complainant, <strong>${pct(s)}</strong> of allegations were substantiated, versus
       ${pct(shareFor('c_eth', 'Black'))} for Black complainants. Compared with the gap between force and
       abuse of authority, who files the complaint changes very little.`,
  },
};

let activePreset = 'all';

// note for a custom combination of filters (no preset)
function customNote(summary, n) {
  if (!n) return 'No past allegations match this exact combination. Try setting one of the filters back to <em>Any</em>.';
  const [s, e, u] = summary.map((d) => d.share);
  const diff = pts(s, overall.get('S'));
  const compare =
    Math.abs(diff) < 2
      ? `about the same as the ${pct(overall.get('S'))} for all allegations`
      : `<strong>${Math.abs(diff)} points ${diff > 0 ? 'higher' : 'lower'}</strong> than the ${pct(overall.get('S'))} for all allegations`;
  const top = summary.reduce((a, b) => (b.share > a.share ? b : a));
  let text = `For complaints like yours, <strong>${pct(s)}</strong> were substantiated, ${compare}.
    The most common outcome was <em>${top.label.toLowerCase()}</em> (${pct(top.share)}).`;
  if (n < MIN_N) text += ` With only ${n} matching cases, this could easily be chance.`;
  return text;
}

// ---------- build the dropdowns ----------
const form = d3.select('#filters');

for (const f of FILTERS) {
  // options sorted by how common they are, so the biggest groups come first
  const options = d3
    .rollups(data, (v) => v.length, (d) => d[f.key])
    .sort((a, b) => d3.descending(a[1], b[1]))
    .map(([value]) => value);

  const label = form.append('label');
  label.append('span').text(f.label);
  label
    .append('select')
    .attr('name', f.key)
    .on('change', (event) => {
      selection[f.key] = event.target.value;
      activePreset = null; // the reader is now building their own complaint
      update();
    })
    .selectAll('option')
    .data(['Any', ...options])
    .join('option')
    .attr('value', (d) => d)
    .text((d) => d);
}

form
  .append('button')
  .attr('type', 'button')
  .attr('class', 'reset')
  .text('Reset')
  .on('click', () => applyPreset('all'));

function applyPreset(name, scroll = false) {
  const preset = PRESETS[name];
  for (const f of FILTERS) selection[f.key] = preset.filters[f.key] ?? 'Any';
  form.selectAll('select').property('value', function () {
    return selection[this.name];
  });
  activePreset = name;
  compareKey = preset.compare;
  d3.select('#compare-dim').property('value', compareKey);
  update();
  if (scroll) document.getElementById('tool').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// preset chips at the top of the tool, and "See ..." buttons in the takeaways
d3.selectAll('[data-preset]').on('click', function () {
  const inTool = this.closest('#tool');
  applyPreset(this.dataset.preset, !inTool);
});

// ---------- chart skeleton (drawn once, then updated) ----------
const width = 640;
const rowH = 46;
const margin = { top: 22, right: 110, bottom: 28, left: 128 };
const height = margin.top + margin.bottom + rowH * OUTCOMES.length;

const svg = d3
  .select('#chart')
  .append('svg')
  .attr('viewBox', `0 0 ${width} ${height}`)
  .attr('role', 'img')
  .attr('aria-label', 'Bar chart of complaint outcomes for the selected filters');

const x = d3.scaleLinear().domain([0, 1]).range([margin.left, width - margin.right]);
const y = d3
  .scaleBand()
  .domain(OUTCOMES.map((d) => d.key))
  .range([margin.top, height - margin.bottom])
  .padding(0.35);

svg
  .append('g')
  .attr('class', 'grid')
  .attr('transform', `translate(0, ${height - margin.bottom})`)
  .call(d3.axisBottom(x).ticks(5).tickFormat(pct).tickSize(-(height - margin.top - margin.bottom)))
  .call((g) => g.select('.domain').remove());

svg
  .append('g')
  .attr('class', 'y-axis')
  .attr('transform', `translate(${margin.left - 10}, 0)`)
  .call(d3.axisLeft(y).tickSize(0).tickFormat((k) => OUTCOMES.find((o) => o.key === k).label))
  .call((g) => g.select('.domain').remove());

const bars = svg.append('g').attr('class', 'bars');
const ticks = svg.append('g').attr('class', 'baseline');
const labels = svg.append('g').attr('class', 'labels');

// baseline ticks never change: share across ALL allegations
ticks
  .selectAll('line')
  .data(OUTCOMES)
  .join('line')
  .attr('x1', (d) => x(overall.get(d.key)))
  .attr('x2', (d) => x(overall.get(d.key)))
  .attr('y1', (d) => y(d.key) - 5)
  .attr('y2', (d) => y(d.key) + y.bandwidth() + 5);

// annotation on the first tick so readers know what the black line means
ticks
  .append('text')
  .attr('class', 'tick-note')
  .attr('x', x(overall.get('S')))
  .attr('y', y('S') - 9)
  .attr('text-anchor', 'middle')
  .text(`all allegations: ${pct(overall.get('S'))}`);

// ---------- tooltip ----------
const tooltip = d3.select('#tooltip');

function showTooltip(event, d, n) {
  tooltip
    .attr('hidden', null)
    .html(
      `<strong>${d.label}</strong><br>
       ${num(d.count)} of ${num(n)} similar allegations (${pct(d.share)})<br>
       <span class="muted">All allegations: ${pct(overall.get(d.key))}</span>`,
    )
    .style('left', `${event.clientX + 14}px`)
    .style('top', `${event.clientY + 14}px`);
}

// ---------- "compare across groups" chart ----------
// Shows one outcome's rate for every value of one field, using all the other filters.
// This makes patterns visible at once (e.g. rank) instead of clicking through a dropdown.
const RANK_ORDER = ['Police Officer', 'Sergeant', 'Detective', 'Lieutenant', 'Captain or above'];
let compareKey = 'type';
let compareOutcome = 'S';

d3.select('#compare-dim')
  .on('change', (event) => {
    compareKey = event.target.value;
    updateCompare();
  })
  .selectAll('option')
  .data(FILTERS)
  .join('option')
  .attr('value', (d) => d.key)
  .text((d) => d.label.toLowerCase());

d3.select('#compare-outcome')
  .selectAll('button')
  .data(OUTCOMES)
  .join('button')
  .attr('type', 'button')
  .text((d) => d.label)
  .on('click', (event, d) => {
    compareOutcome = d.key;
    updateCompare();
  });

const cWidth = 640;
const cRowH = 32;
const cMargin = { top: 24, right: 120, bottom: 24, left: 210 };

const cSvg = d3
  .select('#compare-chart')
  .append('svg')
  .attr('role', 'img')
  .attr('aria-label', 'Bar chart comparing outcome rates across groups');
const cGrid = cSvg.append('g').attr('class', 'grid');
const cBars = cSvg.append('g').attr('class', 'compare-bars');
const cRef = cSvg.append('g').attr('class', 'baseline');

function updateCompare() {
  const outcome = OUTCOMES.find((o) => o.key === compareOutcome);
  d3.select('#compare-outcome')
    .selectAll('button')
    .classed('is-active', (d) => d.key === compareOutcome)
    .attr('aria-pressed', (d) => d.key === compareOutcome);

  // apply every filter except the one being compared
  const rows = data.filter((d) =>
    FILTERS.every((f) => f.key === compareKey || selection[f.key] === 'Any' || d[f.key] === selection[f.key]),
  );
  let groups = d3
    .rollups(
      rows,
      (v) => ({ n: v.length, share: v.filter((d) => d.outcome === compareOutcome).length / v.length }),
      (d) => d[compareKey],
    )
    .map(([value, s]) => ({ value, ...s }));
  groups =
    compareKey === 'o_rank'
      ? groups.sort((a, b) => RANK_ORDER.indexOf(a.value) - RANK_ORDER.indexOf(b.value))
      : groups.sort((a, b) => d3.descending(a.n, b.n));

  const base = overall.get(compareOutcome);
  const height = cMargin.top + cMargin.bottom + cRowH * groups.length;
  cSvg.attr('viewBox', `0 0 ${cWidth} ${height}`);

  const xMax = Math.min(1, Math.max(0.5, d3.max(groups, (d) => d.share) ?? 0) * 1.1);
  const cx = d3.scaleLinear().domain([0, xMax]).range([cMargin.left, cWidth - cMargin.right]).nice();
  const cy = d3
    .scaleBand()
    .domain(groups.map((d) => d.value))
    .range([cMargin.top, height - cMargin.bottom])
    .padding(0.3);

  const t = cSvg.transition().duration(500).ease(d3.easeCubicInOut);

  cGrid
    .attr('transform', `translate(0, ${height - cMargin.bottom})`)
    .transition(t)
    .call(d3.axisBottom(cx).ticks(5).tickFormat(pct).tickSize(-(height - cMargin.top - cMargin.bottom)))
    .call((g) => g.select('.domain').remove());

  const selected = selection[compareKey];

  cBars
    .selectAll('g.row')
    .data(groups, (d) => d.value)
    .join(
      (enter) => {
        const g = enter.append('g').attr('class', 'row').attr('tabindex', 0).attr('role', 'button');
        g.attr('transform', (d) => `translate(0, ${cy(d.value)})`);
        g.append('text').attr('class', 'row-label').attr('x', cMargin.left - 10).attr('text-anchor', 'end').attr('dy', '0.35em');
        g.append('rect').attr('x', cMargin.left).attr('rx', 3).attr('width', 0);
        const v = g.append('text').attr('class', 'row-value').attr('dy', '0.35em');
        v.append('tspan').attr('class', 'value');
        v.append('tspan').attr('class', 'n').attr('dx', 6);
        return g;
      },
      (update) => update,
      (exit) => exit.remove(),
    )
    .classed('is-selected', (d) => d.value === selected)
    .classed('is-dimmed', (d) => selected !== 'Any' && d.value !== selected)
    .classed('is-small', (d) => d.n < MIN_N)
    .attr('aria-label', (d) => `${d.value}: ${pct(d.share)} ${outcome.label.toLowerCase()}, ${num(d.n)} allegations`)
    .on('click', (event, d) => pickGroup(d.value))
    .on('keydown', (event, d) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        pickGroup(d.value);
      }
    })
    .call((g) => g.select('.row-label').attr('y', cy.bandwidth() / 2).text((d) => d.value))
    .call((g) => g.select('rect').attr('height', cy.bandwidth()))
    .call((g) => g.select('.row-value').attr('y', cy.bandwidth() / 2))
    .call((g) => g.select('.value').text((d) => pct(d.share)))
    .call((g) => g.select('.n').text((d) => `n = ${num(d.n)}`))
    .transition(t)
    .attr('transform', (d) => `translate(0, ${cy(d.value)})`)
    .call((g) => g.select('rect').attr('width', (d) => Math.max(0, cx(d.share) - cMargin.left)))
    .call((g) => g.select('.row-value').attr('x', (d) => Math.max(cx(d.share), cx(base)) + 8));

  // reference line: this outcome's rate across all allegations
  cRef
    .selectAll('line')
    .data([base])
    .join('line')
    .attr('y1', cMargin.top - 6)
    .attr('y2', height - cMargin.bottom)
    .transition(t)
    .attr('x1', (d) => cx(d))
    .attr('x2', (d) => cx(d));
  cRef
    .selectAll('text')
    .data([base])
    .join('text')
    .attr('class', 'tick-note')
    .attr('y', cMargin.top - 10)
    .attr('text-anchor', 'middle')
    .text((d) => `all allegations: ${pct(d)}`)
    .transition(t)
    .attr('x', (d) => cx(d));

  // automatic annotation: highest vs lowest (only groups with enough cases)
  const label = FILTERS.find((f) => f.key === compareKey).label.toLowerCase();
  const solid = groups.filter((d) => d.n >= MIN_N);
  let note = '';
  if (solid.length >= 2) {
    const hi = d3.greatest(solid, (d) => d.share);
    const lo = d3.least(solid, (d) => d.share);
    const spread = pts(hi.share, lo.share);
    note = `By ${label}, the ${outcome.label.toLowerCase()} rate ranges from <strong>${pct(lo.share)}</strong>
      (${lo.value}) to <strong>${pct(hi.share)}</strong> (${hi.value}), a <strong>${spread}-point</strong> spread.`;
    if (spread <= 6) note += ' That is a small gap: this factor barely changes the outcome.';
    else if (spread >= 15) note += ' That is a big gap: this factor matters a lot.';
  } else {
    note = 'Too few matching cases to compare groups here. Try loosening the filters above.';
  }
  if (groups.some((d) => d.n < MIN_N)) note += ' Faded bars have fewer than 30 cases.';
  d3.select('#compare-note').html(note);
}

// clicking a bar adds that group to the complaint (click again to remove it)
function pickGroup(value) {
  selection[compareKey] = selection[compareKey] === value ? 'Any' : value;
  form.select(`select[name="${compareKey}"]`).property('value', selection[compareKey]);
  activePreset = null;
  update();
}

// ---------- update everything when the selection changes ----------
function update() {
  const rows = data.filter((d) => FILTERS.every((f) => selection[f.key] === 'Any' || d[f.key] === selection[f.key]));
  const n = rows.length;
  const summary = summarize(rows);
  const small = n < MIN_N;
  const isAll = FILTERS.every((f) => selection[f.key] === 'Any');

  d3.select('#stat-n').text(num(n));
  d3.select('#stat-months').text(n ? `${d3.median(rows, (d) => d.months)} months` : '–');
  d3.select('#stat-sub').text(n ? pct(summary[0].share) : '–');
  d3.select('#warning').attr('hidden', small && n > 0 ? null : true);
  d3.select('.results').classed('is-small', small);

  // highlight the active example chip
  d3.selectAll('.chip').classed('is-active', function () {
    return this.dataset.preset === activePreset;
  });

  // "what to notice" annotation
  const [s, e, u] = summary.map((d) => d.share);
  const note = activePreset && n ? PRESETS[activePreset].note({ s, e, u }) : customNote(summary, n);
  d3.select('#callout-text').html(note);

  const t = svg.transition().duration(500).ease(d3.easeCubicInOut);

  bars
    .selectAll('rect')
    .data(summary, (d) => d.key) // key keeps each bar tied to its outcome
    .join('rect')
    .attr('x', x(0))
    .attr('y', (d) => y(d.key))
    .attr('height', y.bandwidth())
    .attr('rx', 4)
    .on('mousemove', (event, d) => showTooltip(event, d, n))
    .on('mouseleave', () => tooltip.attr('hidden', true))
    .transition(t)
    .attr('width', (d) => Math.max(0, x(d.share) - x(0)));

  // value label + difference from all allegations, e.g. "13%  −12 pts"
  labels
    .selectAll('text')
    .data(summary, (d) => d.key)
    .join((enter) => {
      const text = enter.append('text').attr('dy', '0.35em');
      text.append('tspan').attr('class', 'value');
      text.append('tspan').attr('class', 'delta').attr('dx', 6);
      return text;
    })
    .attr('y', (d) => y(d.key) + y.bandwidth() / 2)
    .call((text) => text.select('.value').text((d) => (n ? pct(d.share) : '')))
    .call((text) =>
      text
        .select('.delta')
        .text((d) => {
          const diff = pts(d.share, overall.get(d.key));
          if (!n || isAll || Math.abs(diff) < 2) return '';
          return `${diff > 0 ? '+' : '−'}${Math.abs(diff)} pts`;
        })
        .classed('up', (d) => d.share > overall.get(d.key))
        .classed('down', (d) => d.share < overall.get(d.key)),
    )
    .transition(t)
    .attr('x', (d) => Math.max(x(d.share), x(overall.get(d.key))) + 8);

  updateCompare();
}

applyPreset('all');
