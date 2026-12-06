(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const PALETTE = [
    'var(--chart-1)',
    'var(--chart-2)',
    'var(--chart-4)',
    'var(--chart-5)',
    'var(--chart-6)',
    'var(--chart-3)',
    'var(--chart-7)',
  ];

  let tooltipEl = null;
  function ensureTooltip() {
    if (!tooltipEl) {
      tooltipEl = document.createElement('div');
      tooltipEl.className = 'chart-tooltip';
      document.body.appendChild(tooltipEl);
    }
    return tooltipEl;
  }

  function showTooltip(evt, html) {
    const tip = ensureTooltip();
    tip.innerHTML = html;
    tip.classList.add('visible');
    const pad = 12;
    const rect = tip.getBoundingClientRect();
    let x = evt.clientX + 14;
    let y = evt.clientY - rect.height - 12;
    if (x + rect.width > window.innerWidth - pad) x = evt.clientX - rect.width - 14;
    if (y < pad) y = evt.clientY + 18;
    tip.style.left = `${Math.max(pad, x)}px`;
    tip.style.top = `${Math.max(pad, y)}px`;
  }

  function hideTooltip() {
    if (tooltipEl) tooltipEl.classList.remove('visible');
  }

  function svgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    return node;
  }

  function niceMax(rawMax) {
    if (rawMax <= 4) return 4;
    const pow = Math.pow(10, Math.floor(Math.log10(rawMax)));
    const norm = rawMax / pow;
    const step = norm <= 1.2 ? 1.2 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
    return Math.ceil(step * pow);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderEmptyChart(container, text) {
    container.innerHTML = `<div class="empty-state" style="padding:36px 16px"><div class="field-hint">${escapeHtml(text || '暂无统计数据')}</div></div>`;
  }

  function renderTrendChart(container, daily, options = {}) {
    if (!container) return;
    if (!Array.isArray(daily) || daily.length === 0) {
      renderEmptyChart(container, '所选时间范围内暂无发文数据');
      return;
    }

    const showPrivate = Boolean(options.includePrivate);
    const state = { total: true, matched: showPrivate, pushed: showPrivate };

    const wrapper = document.createElement('div');
    const legend = document.createElement('div');
    legend.style.cssText = 'display:flex;align-items:center;gap:14px;margin-bottom:10px;flex-wrap:wrap;font-size:12px;';

    const seriesMeta = [
      { key: 'total', label: '收录发帖', color: 'var(--chart-1)' },
      ...(showPrivate
        ? [
            { key: 'matched', label: '规则命中', color: 'var(--chart-2)' },
            { key: 'pushed', label: 'Telegram 推送', color: 'var(--chart-3)' },
          ]
        : []),
    ];

    const chartBox = document.createElement('div');
    chartBox.className = 'chart-stage';

    function draw() {
      chartBox.innerHTML = '';
      const W = 760;
      const H = options.height || 248;
      const padL = 44;
      const padR = 16;
      const padT = 14;
      const padB = 30;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;

      let rawMax = 1;
      for (const d of daily) {
        if (state.total && d.total > rawMax) rawMax = d.total;
        if (state.matched && (d.matched || 0) > rawMax) rawMax = d.matched || 0;
        if (state.pushed && (d.pushed || 0) > rawMax) rawMax = d.pushed || 0;
      }
      const maxY = niceMax(rawMax);

      const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, style: 'display:block;width:100%;height:auto;overflow:visible;' });
      const defs = svgEl('defs');
      const gradId = `sf-area-${Math.random().toString(36).slice(2, 8)}`;
      const grad = svgEl('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' });
      const stop1 = svgEl('stop', { offset: '0%', 'stop-color': 'var(--chart-1)', 'stop-opacity': '0.22' });
      const stop2 = svgEl('stop', { offset: '100%', 'stop-color': 'var(--chart-1)', 'stop-opacity': '0' });
      grad.append(stop1, stop2);
      defs.appendChild(grad);
      svg.appendChild(defs);

      // 网格与 Y 轴刻度
      const ticks = 4;
      for (let i = 0; i <= ticks; i++) {
        const val = Math.round((maxY * (ticks - i)) / ticks);
        const y = padT + (plotH * i) / ticks;
        svg.appendChild(svgEl('line', {
          x1: padL, y1: y, x2: W - padR, y2: y,
          stroke: 'var(--border)', 'stroke-dasharray': i === ticks ? 'none' : '3 3',
        }));
        const label = svgEl('text', {
          x: padL - 8, y: y + 4, 'text-anchor': 'end',
          fill: 'var(--text-muted)', 'font-size': '11', style: 'font-variant-numeric:tabular-nums;',
        });
        label.textContent = String(val);
        svg.appendChild(label);
      }

      const xFor = (idx) =>
        daily.length === 1 ? padL + plotW / 2 : padL + (plotW * idx) / (daily.length - 1);
      const yFor = (val) => padT + plotH - (Math.max(0, val) / maxY) * plotH;

      // X 轴日期标签（最多 7 个避免拥挤）
      const labelStep = Math.max(1, Math.ceil(daily.length / 7));
      for (let i = 0; i < daily.length; i += labelStep) {
        const t = svgEl('text', {
          x: xFor(i), y: H - 8, 'text-anchor': 'middle',
          fill: 'var(--text-muted)', 'font-size': '11', style: 'font-variant-numeric:tabular-nums;',
        });
        t.textContent = daily[i].date.slice(5);
        svg.appendChild(t);
      }

      function addSeries(key, color, withArea) {
        if (!state[key]) return;
        const pts = daily.map((d, i) => [xFor(i), yFor(d[key] || 0)]);
        if (withArea && pts.length > 0) {
          const areaD = `M ${pts[0][0]} ${padT + plotH} ` +
            pts.map((p) => `L ${p[0]} ${p[1]}`).join(' ') +
            ` L ${pts[pts.length - 1][0]} ${padT + plotH} Z`;
          svg.appendChild(svgEl('path', { d: areaD, fill: `url(#${gradId})` }));
        }
        if (pts.length === 1) {
          svg.appendChild(svgEl('circle', { cx: pts[0][0], cy: pts[0][1], r: 4, fill: color }));
        } else {
          const lineD = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p[0]} ${p[1]}`).join(' ');
          svg.appendChild(svgEl('path', {
            d: lineD, fill: 'none', stroke: color, 'stroke-width': key === 'total' ? '2.25' : '1.75',
            'stroke-linecap': 'round', 'stroke-linejoin': 'round',
          }));
        }
      }

      addSeries('total', 'var(--chart-1)', true);
      if (showPrivate) {
        addSeries('matched', 'var(--chart-2)', false);
        addSeries('pushed', 'var(--chart-3)', false);
      }

      // 悬停准星与交互区
      const guide = svgEl('line', {
        x1: 0, y1: padT, x2: 0, y2: padT + plotH,
        stroke: 'var(--border-strong)', 'stroke-width': '1', visibility: 'hidden',
      });
      const focusDot = svgEl('circle', {
        cx: 0, cy: 0, r: 4.5, fill: 'var(--accent)', stroke: 'var(--bg-surface)', 'stroke-width': '2', visibility: 'hidden',
      });
      svg.append(guide, focusDot);

      const hitWidth = daily.length > 1 ? plotW / (daily.length - 1) : plotW;
      daily.forEach((d, idx) => {
        const cx = xFor(idx);
        const band = svgEl('rect', {
          x: Math.max(padL, cx - hitWidth / 2),
          y: padT,
          width: Math.max(8, hitWidth),
          height: plotH,
          fill: 'transparent',
          style: 'cursor:crosshair;',
        });
        band.addEventListener('mousemove', (evt) => {
          guide.setAttribute('x1', String(cx));
          guide.setAttribute('x2', String(cx));
          guide.setAttribute('visibility', 'visible');
          focusDot.setAttribute('cx', String(cx));
          focusDot.setAttribute('cy', String(yFor(d.total)));
          focusDot.setAttribute('visibility', state.total ? 'visible' : 'hidden');
          const lines = [`<div style="font-weight:600;margin-bottom:4px">${escapeHtml(d.date)}</div>`];
          if (state.total) lines.push(`<div>收录发帖：<b>${d.total}</b></div>`);
          if (showPrivate && state.matched) lines.push(`<div>规则命中：<b>${d.matched || 0}</b></div>`);
          if (showPrivate && state.pushed) lines.push(`<div>成功推送：<b>${d.pushed || 0}</b></div>`);
          showTooltip(evt, lines.join(''));
        });
        band.addEventListener('mouseleave', () => {
          guide.setAttribute('visibility', 'hidden');
          focusDot.setAttribute('visibility', 'hidden');
          hideTooltip();
        });
        svg.appendChild(band);
      });

      chartBox.appendChild(svg);
    }

    seriesMeta.forEach((m) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn active';
      btn.innerHTML = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${m.color};margin-right:6px;"></span>${escapeHtml(m.label)}`;
      btn.addEventListener('click', () => {
        state[m.key] = !state[m.key];
        btn.classList.toggle('active', state[m.key]);
        draw();
      });
      legend.appendChild(btn);
    });

    wrapper.append(legend, chartBox);
    container.innerHTML = '';
    container.appendChild(wrapper);
    draw();
  }

  function renderCategoryDonut(container, categories) {
    if (!container) return;
    if (!Array.isArray(categories) || categories.length === 0) {
      renderEmptyChart(container, '暂无分类占比数据');
      return;
    }

    const total = categories.reduce((acc, c) => acc + c.count, 0);
    const top = categories.slice(0, 6);
    if (categories.length > 6) {
      const rest = categories.slice(6).reduce((acc, c) => acc + c.count, 0);
      top.push({
        category: 'other',
        label: '其他分类',
        count: rest,
        share: total > 0 ? Math.round((rest / total) * 1000) / 10 : 0,
      });
    }

    const layout = document.createElement('div');
    layout.className = 'donut-layout';

    const svgSize = 200;
    const cx = 100;
    const cy = 100;
    const r = 70;
    const circ = 2 * Math.PI * r;
    const svg = svgEl('svg', { viewBox: `0 0 ${svgSize} ${svgSize}`, width: svgSize, height: svgSize, style: 'display:block;margin:0 auto;' });

    let offset = 0;
    const slices = [];
    const legendRows = [];

    const centerVal = svgEl('text', {
      x: cx, y: cy - 2, 'text-anchor': 'middle', fill: 'var(--text-primary)',
      'font-size': '20', 'font-weight': '700', style: 'font-variant-numeric:tabular-nums;',
    });
    centerVal.textContent = String(total);
    const centerLbl = svgEl('text', {
      x: cx, y: cy + 16, 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': '11',
    });
    centerLbl.textContent = '收录总量';

    top.forEach((cat, idx) => {
      const frac = total > 0 ? cat.count / total : 0;
      const dashLen = frac * circ;
      const color = PALETTE[idx % PALETTE.length];
      const arc = svgEl('circle', {
        cx, cy, r,
        fill: 'none',
        stroke: color,
        'stroke-width': '22',
        'stroke-dasharray': `${Math.max(1, dashLen - 1.5)} ${circ}`,
        'stroke-dashoffset': -offset,
        transform: `rotate(-90 ${cx} ${cy})`,
        style: 'cursor:pointer;transition:stroke-width 0.14s ease, opacity 0.14s ease;',
      });
      offset += dashLen;
      slices.push(arc);
      svg.appendChild(arc);
    });
    svg.append(centerVal, centerLbl);

    const legendList = document.createElement('div');
    legendList.className = 'legend-list';

    function setActive(activeIdx) {
      slices.forEach((s, i) => {
        s.setAttribute('stroke-width', i === activeIdx ? '26' : '22');
        s.setAttribute('opacity', activeIdx === -1 || activeIdx === i ? '1' : '0.45');
      });
      legendRows.forEach((row, i) => {
        row.classList.toggle('active', i === activeIdx);
      });
    }

    top.forEach((cat, idx) => {
      const color = PALETTE[idx % PALETTE.length];
      const row = document.createElement('div');
      row.className = 'legend-row';
      row.innerHTML = `
        <span class="legend-dot" style="background:${color}"></span>
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-primary);font-weight:500;">${escapeHtml(cat.label)}</span>
        <span class="bar-track" style="width:74px"><span class="bar-fill" style="width:${Math.min(100, cat.share)}%;background:${color}"></span></span>
        <span class="tnum" style="color:var(--text-secondary);font-weight:600">${cat.count} (${cat.share}%)</span>
      `;
      const onEnter = (evt) => {
        setActive(idx);
        showTooltip(evt, `<b>${escapeHtml(cat.label)}</b><br/>帖子数：${cat.count}（${cat.share}%）`);
      };
      const onLeave = () => {
        setActive(-1);
        hideTooltip();
      };
      row.addEventListener('mouseenter', onEnter);
      row.addEventListener('mousemove', onEnter);
      row.addEventListener('mouseleave', onLeave);
      slices[idx].addEventListener('mouseenter', onEnter);
      slices[idx].addEventListener('mousemove', onEnter);
      slices[idx].addEventListener('mouseleave', onLeave);
      legendRows.push(row);
      legendList.appendChild(row);
    });

    layout.append(svg, legendList);
    container.innerHTML = '';
    container.appendChild(layout);
  }

  function renderHeatmap(container, heatmap) {
    if (!container) return;
    if (!heatmap || !Array.isArray(heatmap.matrix)) {
      renderEmptyChart(container, '暂无活跃时段数据');
      return;
    }

    const { matrix, maxCell } = heatmap;
    const W = 740;
    const H = 204;
    const padL = 42;
    const padT = 10;
    const cellW = 24;
    const cellH = 20;
    const gap = 4;

    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, style: 'display:block;width:100%;height:auto;overflow:visible;' });

    function cellFill(val) {
      if (val <= 0 || maxCell <= 0) return 'var(--bg-subtle)';
      const ratio = val / maxCell;
      if (ratio < 0.25) return 'rgba(99, 91, 255, 0.22)';
      if (ratio < 0.5) return 'rgba(99, 91, 255, 0.44)';
      if (ratio < 0.75) return 'rgba(99, 91, 255, 0.7)';
      return 'rgba(99, 91, 255, 0.96)';
    }

    for (let d = 0; d < 7; d++) {
      const y = padT + d * (cellH + gap);
      const dayLbl = svgEl('text', {
        x: padL - 8, y: y + 14, 'text-anchor': 'end', fill: 'var(--text-muted)', 'font-size': '11',
      });
      dayLbl.textContent = WEEKDAYS[d];
      svg.appendChild(dayLbl);

      for (let h = 0; h < 24; h++) {
        const x = padL + h * (cellW + gap);
        const count = matrix[d]?.[h] || 0;
        const rect = svgEl('rect', {
          x, y, width: cellW, height: cellH, rx: 4,
          fill: cellFill(count),
          stroke: 'var(--border)',
          'stroke-width': '0.5',
          style: 'cursor:pointer;',
        });
        const onMove = (evt) => {
          showTooltip(evt, `<b>${WEEKDAYS[d]} ${String(h).padStart(2, '0')}:00</b><br/>发布数量：<b>${count}</b> 篇`);
        };
        rect.addEventListener('mouseenter', onMove);
        rect.addEventListener('mousemove', onMove);
        rect.addEventListener('mouseleave', hideTooltip);
        svg.appendChild(rect);
      }
    }

    for (let h = 0; h < 24; h += 3) {
      const x = padL + h * (cellW + gap) + cellW / 2;
      const t = svgEl('text', {
        x, y: padT + 7 * (cellH + gap) + 14, 'text-anchor': 'middle',
        fill: 'var(--text-muted)', 'font-size': '11', style: 'font-variant-numeric:tabular-nums;',
      });
      t.textContent = `${String(h).padStart(2, '0')}:00`;
      svg.appendChild(t);
    }

    container.innerHTML = '';
    container.appendChild(svg);
  }

  function renderHourlyBars(container, hourly) {
    if (!container) return;
    if (!Array.isArray(hourly) || hourly.length === 0) {
      renderEmptyChart(container, '暂无时段分布数据');
      return;
    }

    const W = 740;
    const H = 220;
    const padL = 38;
    const padR = 14;
    const padT = 16;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxY = niceMax(Math.max(1, ...hourly.map((x) => x.count)));

    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, style: 'display:block;width:100%;height:auto;overflow:visible;' });

    for (let i = 0; i <= 4; i++) {
      const y = padT + (plotH * i) / 4;
      const val = Math.round((maxY * (4 - i)) / 4);
      svg.appendChild(svgEl('line', {
        x1: padL, y1: y, x2: W - padR, y2: y,
        stroke: 'var(--border)', 'stroke-dasharray': i === 4 ? 'none' : '3 3',
      }));
      const lbl = svgEl('text', {
        x: padL - 8, y: y + 4, 'text-anchor': 'end', fill: 'var(--text-muted)', 'font-size': '11',
        style: 'font-variant-numeric:tabular-nums;',
      });
      lbl.textContent = String(val);
      svg.appendChild(lbl);
    }

    const slotW = plotW / 24;
    const barW = Math.max(8, slotW * 0.62);

    hourly.forEach((item, idx) => {
      const hFrac = item.count / maxY;
      const barH = Math.max(item.count > 0 ? 3 : 0, hFrac * plotH);
      const x = padL + idx * slotW + (slotW - barW) / 2;
      const y = padT + plotH - barH;
      const bar = svgEl('rect', {
        x, y, width: barW, height: barH, rx: 3,
        fill: item.count > 0 ? 'var(--accent)' : 'var(--bg-subtle)',
        style: 'cursor:pointer;transition:opacity 0.12s ease;',
      });
      const onMove = (evt) => {
        bar.setAttribute('opacity', '0.82');
        showTooltip(evt, `<b>${String(item.hour).padStart(2, '0')}:00 – ${String(item.hour).padStart(2, '0')}:59</b><br/>命中帖子：<b>${item.count}</b> 篇`);
      };
      bar.addEventListener('mouseenter', onMove);
      bar.addEventListener('mousemove', onMove);
      bar.addEventListener('mouseleave', () => {
        bar.setAttribute('opacity', '1');
        hideTooltip();
      });
      svg.appendChild(bar);

      if (idx % 3 === 0) {
        const xl = svgEl('text', {
          x: padL + idx * slotW + slotW / 2, y: H - 8, 'text-anchor': 'middle',
          fill: 'var(--text-muted)', 'font-size': '11', style: 'font-variant-numeric:tabular-nums;',
        });
        xl.textContent = String(item.hour).padStart(2, '0');
        svg.appendChild(xl);
      }
    });

    container.innerHTML = '';
    container.appendChild(svg);
  }

  function openFullscreenChart(title, renderFn) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card wide" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="modal-title">${escapeHtml(title)}</h3>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-close="1" aria-label="关闭">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="modal-body" id="fullscreen-chart-body"></div>
      </div>
    `;
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    const close = () => {
      document.removeEventListener('keydown', onKey);
      hideTooltip();
      backdrop.remove();
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close]')) close();
    });
    document.body.appendChild(backdrop);
    renderFn(backdrop.querySelector('#fullscreen-chart-body'));
  }

  window.SeekFeedCharts = {
    renderTrendChart,
    renderCategoryDonut,
    renderHeatmap,
    renderHourlyBars,
    openFullscreenChart,
  };
})();
