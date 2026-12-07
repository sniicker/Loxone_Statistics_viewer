function seriesName(item) {
    return typeof item.displayName === 'string' && item.displayName ? item.displayName : item.name;
}

(() => {
    'use strict';

    const numberLabel = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 3 });
    const fullTimeLabel = new Intl.DateTimeFormat('de-AT', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC'
    });
    const clockLabel = new Intl.DateTimeFormat('de-AT', {
        hour: '2-digit', minute: '2-digit', timeZone: 'UTC'
    });
    const secondLabel = new Intl.DateTimeFormat('de-AT', {
        hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC'
    });
    const dayLabel = new Intl.DateTimeFormat('de-AT', {
        day: '2-digit', month: '2-digit', timeZone: 'UTC'
    });
    const datedLabel = new Intl.DateTimeFormat('de-AT', {
        day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'
    });
    const dayTimeLabel = new Intl.DateTimeFormat('de-AT', {
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'
    });
    const day = 86400000;
    const timeSteps = [
        1000, 2000, 5000, 10000, 15000, 30000,
        60000, 120000, 300000, 600000, 900000, 1800000,
        3600000, 7200000, 10800000, 14400000, 21600000, 43200000,
        day, 2 * day, 7 * day, 14 * day, 28 * day
    ];
    const strokeGrid = 'rgba(136, 154, 177, 0.15)';
    const strokeAxis = 'rgba(136, 154, 177, 0.28)';
    const strokeGuide = 'rgba(186, 202, 221, 0.70)';
    const muted = '#a1acc0';

    function lowerBound(points, time) {
        let start = 0;
        let end = points.length;
        while (start < end) {
            const middle = Math.floor((start + end) / 2);
            if (points[middle][0] < time) start = middle + 1;
            else end = middle;
        }
        return start;
    }

    function valueAt(series, time) {
        if (time < series.points[0]?.[0] || time > series.points.at(-1)?.[0]) return null;
        const index = lowerBound(series.points, time);
        const sample = series.points[index];
        if (!sample) return null;
        if (sample[0] === time) return sample[1];
        const previous = series.points[index - 1];
        if (!previous) return null;
        if (series.step) return previous[1];
        const ratio = (time - previous[0]) / (sample[0] - previous[0]);
        return previous[1] + ratio * (sample[1] - previous[1]);
    }

    function tickStep(preferred) {
        const magnitude = 10 ** Math.floor(Math.log10(preferred));
        return ([1, 2, 2.5, 5, 10].find(multiplier => multiplier * magnitude >= preferred) || 10) * magnitude;
    }

    function getVerticalScale(min, max, tickCount, digital) {
        if (digital && min >= 0 && max <= 1) return { min: -0.10, max: 1.10, ticks: [0, 1] };
        if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] };
        const pad = min === max ? Math.max(Math.abs(min) * 0.08, 0.5) : (max - min) * 0.06;
        const step = tickStep((max - min + 2 * pad) / tickCount);
        const first = Math.floor((min - pad) / step);
        const last = Math.ceil((max + pad) / step);
        const ticks = Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
        return { min: ticks[0], max: ticks.at(-1), ticks };
    }

    function getFixedScale({ min, max }, tickCount) {
        const ticks = [min];
        const step = tickStep((max - min) / tickCount);
        const first = Math.ceil(min / step);
        for (let index = 0; index <= tickCount; index++) {
            const value = (first + index) * step;
            if (value - min > step * 0.2 && max - value > step * 0.2) ticks.push(value);
        }
        ticks.push(max);
        return { min, max, ticks };
    }

    function getTimeTicks(range, width) {
        const span = range.end - range.start;
        const maxTicks = Math.max(2, Math.floor(width / 114));
        const wanted = span / maxTicks;
        const step = timeSteps.find(interval => interval >= wanted) || Math.ceil(wanted / day) * day;
        const formatter = span >= 330 * day ? datedLabel
            : step >= day ? dayLabel
            : span >= day ? dayTimeLabel
            : step >= 60000 ? clockLabel : secondLabel;
        const ticks = [];
        for (let time = Math.ceil(range.start / step) * step; time <= range.end; time += step) {
            ticks.push({ time, label: formatter.format(time) });
        }
        return ticks;
    }

    function scaleGroups(series, range, height, limits, sideFor) {
        const groups = new Map();
        for (const item of series) {
            const unit = item.unit || 'Wert';
            if (!groups.has(unit)) {
                groups.set(unit, { unit, side: sideFor(unit), min: Infinity, max: -Infinity, digital: true, entries: [] });
            }
            const group = groups.get(unit);
            const first = lowerBound(item.points, range.start);
            const last = lowerBound(item.points, range.end);
            group.entries.push({ item, start: Math.max(0, first - 1), end: Math.min(last + 1, item.points.length) });
            const bounds = [valueAt(item, range.start), valueAt(item, range.end)];
            for (const value of bounds) {
                if (value !== null) {
                    group.min = Math.min(group.min, value);
                    group.max = Math.max(group.max, value);
                }
            }
            for (let index = first; index < last; index++) {
                const value = item.points[index][1];
                group.min = Math.min(group.min, value);
                group.max = Math.max(group.max, value);
            }
            group.digital &&= item.step && unit === 'Zustand';
        }
        return Array.from(groups.values(), group => {
            const count = Math.max(3, Math.floor(height / 68));
            const fixed = limits.get(group.unit);
            const scale = fixed
                ? getFixedScale(fixed, count)
                : getVerticalScale(group.min, group.max, count, group.digital);
            return { ...group, ...scale };
        });
    }

    function appendText(parent, tag, className, value) {
        const element = document.createElement(tag);
        element.className = className;
        element.textContent = value;
        parent.appendChild(element);
        return element;
    }

    class TimeChart {
        constructor({ canvas, surface, tooltip, onRange }) {
            this.canvas = canvas;
            this.surface = surface;
            this.tooltip = tooltip;
            this.onRange = onRange;
            this.context = canvas.getContext('2d');
            this.series = [];
            this.range = null;
            this.cursor = null;
            this.drag = null;
            this.geometry = null;
            this.dirty = true;
            this.frame = 0;

            this.baseLayer = document.createElement('canvas');
            this.resizeObserver = new ResizeObserver(() => this.redraw(true));
            this.resizeObserver.observe(surface);
            canvas.addEventListener('pointermove', event => this.move(event));
            canvas.addEventListener('pointerleave', () => {
                if (!this.drag) {
                    this.cursor = null;
                    this.redraw();
                }
            });
            canvas.addEventListener('pointerdown', event => this.startDrag(event));
            canvas.addEventListener('pointerup', event => this.finishDrag(event));
            canvas.addEventListener('pointercancel', () => this.cancelDrag());
            canvas.addEventListener('lostpointercapture', () => {
                if (this.drag) this.cancelDrag();
            });
            canvas.addEventListener('wheel', event => this.wheel(event), { passive: false });
            canvas.addEventListener('keydown', event => this.keydown(event));
            this.redraw(true);
        }

        update(series, range, limits, sideFor) {
            this.series = series;
            this.range = range && range.end > range.start ? range : null;
            this.limits = limits;
            this.sideFor = sideFor;
            this.redraw(true);
        }

        redraw(baseChanged = false) {
            this.dirty ||= baseChanged;
            if (this.frame) return;
            this.frame = requestAnimationFrame(() => {
                this.frame = 0;
                this.draw();
            });
        }

        draw() {
            const bounds = this.canvas.getBoundingClientRect();
            const width = Math.round(bounds.width);
            const height = Math.round(bounds.height);
            if (width <= 0 || height <= 0) return;
            const ratio = window.devicePixelRatio || 1;
            const pixelWidth = Math.round(width * ratio);
            const pixelHeight = Math.round(height * ratio);
            if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
                this.canvas.width = pixelWidth;
                this.canvas.height = pixelHeight;
                this.baseLayer.width = pixelWidth;
                this.baseLayer.height = pixelHeight;
                this.dirty = true;
            }
            if (this.dirty) {
                this.drawBase(width, height, ratio);
                this.dirty = false;
            }
            const context = this.context;
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.clearRect(0, 0, pixelWidth, pixelHeight);
            context.drawImage(this.baseLayer, 0, 0);
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
            this.drawCursor(context);
        }

        drawBase(width, height, ratio) {
            const context = this.baseLayer.getContext('2d');
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
            context.clearRect(0, 0, width, height);
            const font = '11px "Segoe UI", sans-serif';
            context.font = font;
            const groups = this.range ? scaleGroups(this.series, this.range, height, this.limits, this.sideFor) : [];
            const leftGroups = [];
            const rightGroups = [];
            for (const group of groups) {
                const labelWidth = Math.max(...group.ticks.map(value => context.measureText(numberLabel.format(value)).width));
                group.width = Math.max(38, labelWidth + 18, context.measureText(group.unit).width + 12);
                (group.side === 'left' ? leftGroups : rightGroups).push(group);
            }
            const axisWidth = groups.reduce((total, group) => total + group.width, 0);
            if (axisWidth > width - 125) {
                for (const group of groups) group.width *= (width - 125) / axisWidth;
            }
            const left = 10 + Math.max(29, leftGroups.reduce((total, group) => total + group.width, 0));
            const right = width - 12 - rightGroups.reduce((total, group) => total + group.width, 0);
            const top = 27;
            const bottom = height - 33;
            this.geometry = null;
            if (right <= left + 10 || bottom <= top + 10) return;
            this.geometry = { left, right, top, bottom, width, height };

            let leftAxis = left;
            for (const group of leftGroups) {
                this.drawScale(context, group, leftAxis, 'left', group === groups[0]);
                leftAxis -= group.width;
            }
            let rightAxis = right;
            for (const group of rightGroups) {
                this.drawScale(context, group, rightAxis, 'right', group === groups[0]);
                rightAxis += group.width;
            }
            if (!groups.length) {
                for (let line = 0; line < 6; line++) {
                    const y = top + (bottom - top) * line / 5;
                    this.drawLine(context, left, y, right, y, strokeGrid);
                }
            }
            this.drawLine(context, left, bottom, right, bottom, strokeAxis);
            if (!this.range) return;
            context.font = font;
            context.textAlign = 'center';
            context.textBaseline = 'top';
            for (const tick of getTimeTicks(this.range, right - left)) {
                const x = this.xAt(tick.time);
                this.drawLine(context, x, top, x, bottom, strokeGrid);
                const half = context.measureText(tick.label).width / 2;
                if (x >= half + 4 && x <= width - half - 4) {
                    context.fillStyle = muted;
                    context.fillText(tick.label, x, bottom + 8);
                }
            }
            context.save();
            context.beginPath();
            context.rect(left - 0.75, top - 0.75, right - left + 1.5, bottom - top + 1.5);
            context.clip();
            for (const group of groups) {
                for (const entry of group.entries) this.drawSeries(context, group, entry);
            }
            context.restore();
            this.groups = groups;
        }

        drawLine(context, x0, y0, x1, y1, color) {
            context.beginPath();
            context.strokeStyle = color;
            context.lineWidth = 1;
            context.moveTo(x0, y0);
            context.lineTo(x1, y1);
            context.stroke();
        }

        drawScale(context, group, x, side, grid) {
            const { left, right, top, bottom } = this.geometry;
            const direction = side === 'left' ? -1 : 1;
            const color = group.entries.length === 1 ? group.entries[0].item.color : muted;
            context.textAlign = side === 'left' ? 'right' : 'left';
            context.textBaseline = 'middle';
            context.fillStyle = color;
            const width = Math.max(6, group.width - 9);
            context.fillText(group.unit, x + direction * 7, top - 14, width);
            this.drawLine(context, x, top, x, bottom, strokeAxis);
            group.ticks.forEach(value => {
                const y = this.yAt(value, group);
                if (grid) this.drawLine(context, left, y, right, y, strokeGrid);
                this.drawLine(context, x, y, x + direction * 4, y, strokeAxis);
                context.fillText(numberLabel.format(value), x + direction * 7, y, width);
            });
        }

        drawSeries(context, group, { item, start, end }) {
            const { points, color, step } = item;
            if (start >= end) return;
            context.strokeStyle = color;
            context.fillStyle = color;
            const first = points[start];
            if (end - start === 1) {
                context.beginPath();
                context.arc(this.xAt(first[0]), this.yAt(first[1], group), 2.6, 0, Math.PI * 2);
                context.fill();
                return;
            }
            context.lineWidth = 1.7;
            context.lineJoin = 'round';
            context.lineCap = 'round';
            context.beginPath();
            context.moveTo(this.xAt(first[0]), this.yAt(first[1], group));
            for (let index = start + 1; index < end; index++) {
                const x = this.xAt(points[index][0]);
                if (step) context.lineTo(x, this.yAt(points[index - 1][1], group));
                context.lineTo(x, this.yAt(points[index][1], group));
            }
            context.stroke();
        }

        xAt(time) {
            const { left, right } = this.geometry;
            return left + (time - this.range.start) / (this.range.end - this.range.start) * (right - left);
        }

        yAt(value, group) {
            const { top, bottom } = this.geometry;
            return bottom - (value - group.min) / (group.max - group.min) * (bottom - top);
        }

        timeAt(x) {
            const { left, right } = this.geometry;
            return this.range.start + (x - left) / (right - left) * (this.range.end - this.range.start);
        }

        position(event) {
            const bounds = this.canvas.getBoundingClientRect();
            return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
        }

        contains({ x, y }) {
            const area = this.geometry;
            return this.range && this.series.length > 0 && area
                && x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;
        }

        drawCursor(context) {
            this.tooltip.hidden = true;
            if (!this.geometry || !this.range || !this.series.length || !this.cursor) return;
            const { left, right, top, bottom, width, height } = this.geometry;
            const { x, y } = this.cursor;
            if (this.drag) {
                if (this.drag.pan) return;
                const edge = Math.max(left, Math.min(right, x));
                const start = Math.min(this.drag.start, edge);
                const selectionWidth = Math.abs(edge - this.drag.start);
                context.fillStyle = 'rgba(255, 122, 0, 0.18)';
                context.fillRect(start, top, selectionWidth, bottom - top);
                this.drawLine(context, start, top, start, bottom, strokeGuide);
                this.drawLine(context, start + selectionWidth, top, start + selectionWidth, bottom, strokeGuide);
                return;
            }
            if (!this.contains(this.cursor)) return;
            const rawTime = this.timeAt(x);
            let time = rawTime;
            let closest = 8;
            for (const item of this.series) {
                const index = lowerBound(item.points, rawTime);
                for (const sample of [item.points[index - 1], item.points[index]]) {
                    if (!sample || sample[0] < this.range.start || sample[0] > this.range.end) continue;
                    const distance = Math.abs(this.xAt(sample[0]) - x);
                    if (distance < closest) {
                        closest = distance;
                        time = sample[0];
                    }
                }
            }
            const guideX = this.xAt(time);
            context.save();
            context.setLineDash([3, 4]);
            this.drawLine(context, guideX, top, guideX, bottom, strokeGuide);
            this.drawLine(context, left, y, right, y, strokeGuide);
            context.restore();

            const rows = new Map();
            for (const group of this.groups) {
                for (const { item } of group.entries) {
                    const value = valueAt(item, time);
                    rows.set(item, value);
                    if (value === null || value < group.min || value > group.max) continue;
                    const markerY = this.yAt(value, group);
                    context.beginPath();
                    context.arc(guideX, markerY, 3.8, 0, Math.PI * 2);
                    context.strokeStyle = '#141920';
                    context.lineWidth = 1.4;
                    context.fillStyle = item.color;
                    context.fill();
                    context.stroke();
                }
            }
            this.tooltip.replaceChildren();
            appendText(this.tooltip, 'div', 'chart-tooltip-time', fullTimeLabel.format(time));
            const entries = appendText(this.tooltip, 'div', 'chart-tooltip-entries', '');
            const columns = Math.max(1, Math.min(
                Math.floor((width - 20) / 310),
                Math.ceil(this.series.length * 22 / Math.max(100, height - 48))
            ));
            if (columns > 1) {
                entries.style.display = 'grid';
                entries.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
                entries.style.columnGap = '16px';
            }
            for (const item of this.series) {
                const row = appendText(entries, 'div', 'chart-tooltip-row', '');
                const dot = appendText(row, 'span', 'chart-tooltip-dot', '');
                dot.style.backgroundColor = item.color;
                appendText(row, 'span', 'chart-tooltip-name', seriesName(item));
                const value = rows.get(item);
                const measured = item.points[lowerBound(item.points, time)]?.[0] === time;
                const unit = item.unit && item.unit !== 'Zustand' ? ' ' + item.unit : '';
                const display = value === null ? '—'
                    : `${measured || item.step ? '' : '≈ '}${numberLabel.format(value)}${unit}`;
                appendText(row, 'span', 'chart-tooltip-value', display);
            }
            this.tooltip.hidden = false;
            this.tooltip.style.left = '0px';
            this.tooltip.style.top = '0px';
            const tooltipWidth = this.tooltip.offsetWidth;
            const tooltipHeight = this.tooltip.offsetHeight;
            const offsetX = x + tooltipWidth + 18 <= width ? x + 12 : x - tooltipWidth - 12;
            const offsetY = y + tooltipHeight + 20 <= height ? y + 13 : y - tooltipHeight - 13;
            this.tooltip.style.left = `${Math.max(6, Math.min(width - tooltipWidth - 6, offsetX))}px`;
            this.tooltip.style.top = `${Math.max(6, Math.min(height - tooltipHeight - 6, offsetY))}px`;
        }

        move(event) {
            this.cursor = this.position(event);
            if (this.geometry && this.drag?.pan && this.drag.pointerId === event.pointerId) {
                const width = this.geometry.right - this.geometry.left;
                const offset = (this.drag.start - this.cursor.x) / width * (this.drag.range.end - this.drag.range.start);
                this.onRange({ start: this.drag.range.start + offset, end: this.drag.range.end + offset });
            }
            this.redraw();
        }

        startDrag(event) {
            const position = this.position(event);
            if (event.button !== 0 || !this.contains(position) || event.pointerType === 'touch') return;
            this.drag = { start: position.x, pointerId: event.pointerId, pan: event.shiftKey, range: this.range };
            this.cursor = position;
            this.canvas.setPointerCapture(event.pointerId);
            this.redraw();
        }

        finishDrag(event) {
            if (this.drag?.pointerId !== event.pointerId) return;
            const drag = this.drag;
            const position = this.position(event);
            this.drag = null;
            if (!this.geometry || !this.range) return;
            const end = Math.max(this.geometry.left, Math.min(this.geometry.right, position.x));
            if (!drag.pan && Math.abs(end - drag.start) >= 5) {
                const startTime = this.timeAt(Math.min(end, drag.start));
                const endTime = this.timeAt(Math.max(end, drag.start));
                if (endTime - startTime >= 1000) this.onRange({ start: startTime, end: endTime });
            }
            this.cursor = position;
            this.redraw();
        }

        cancelDrag() {
            this.drag = null;
            this.cursor = null;
            this.redraw();
        }

        zoom(anchor, factor) {
            const span = this.range.end - this.range.start;
            const nextSpan = Math.max(1000, span * factor);
            const fraction = (anchor - this.range.start) / span;
            const start = anchor - nextSpan * fraction;
            this.onRange({ start, end: start + nextSpan });
        }

        wheel(event) {
            const position = this.position(event);
            if (!this.contains(position)) return;
            event.preventDefault();
            const delta = event.deltaY * (event.deltaMode === 1 ? 14 : event.deltaMode === 2 ? 300 : 1);
            const factor = Math.exp(Math.max(-0.9, Math.min(0.9, delta * 0.0025)));
            this.cursor = position;
            this.zoom(this.timeAt(position.x), factor);
            this.redraw();
        }

        keydown(event) {
            if (!this.range || !this.series.length) return;
            const center = (this.range.start + this.range.end) / 2;
            if (event.key === '+' || event.key === '=') {
                this.zoom(center, 0.75);
            } else if (event.key === '-') {
                this.zoom(center, 1 / 0.75);
            } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                const offset = (this.range.end - this.range.start) * (event.key === 'ArrowLeft' ? -0.1 : 0.1);
                this.onRange({ start: this.range.start + offset, end: this.range.end + offset });
            } else {
                return;
            }
            event.preventDefault();
        }
    }

    window.TimeChart = TimeChart;
})();
