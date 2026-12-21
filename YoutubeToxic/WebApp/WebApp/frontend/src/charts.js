import {
  Chart,
  BarController,
  BarElement,
  DoughnutController,
  ArcElement,
  RadarController,
  RadialLinearScale,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
  Legend,
} from 'chart.js';

Chart.register(
  BarController,
  BarElement,
  DoughnutController,
  ArcElement,
  RadarController,
  RadialLinearScale,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
  Legend
);

Chart.defaults.color = '#94a3b8';
Chart.defaults.font.family = '"Inter", system-ui, sans-serif';
Chart.defaults.borderColor = 'rgba(148, 163, 184, 0.12)';

const CATEGORY_COLORS = {
  Toxic: '#22d3ee',
  'Severe Toxic': '#f43f5e',
  Obscene: '#f59e0b',
  Threat: '#a855f7',
  Insult: '#10b981',
  'Identity Hate': '#ec4899',
};

function readJsonScript(id) {
  const el = document.getElementById(id);
  if (!el) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

export function initPredictionCharts() {
  const payload = readJsonScript('prediction-data');
  if (!payload) return null;

  const labels = ['Toxic', 'Severe Toxic', 'Obscene', 'Threat', 'Insult', 'Identity Hate'];
  const pctValues = labels.map((l) => Number(payload.cat_percentages?.[l] ?? 0));
  const colors = labels.map((l) => CATEGORY_COLORS[l]);

  // 1. Category Toxicity Bar Chart
  const barCanvas = document.getElementById('chart-category-bars');
  if (barCanvas) {
    new Chart(barCanvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Flagged Comments (%)',
            data: pctValues,
            backgroundColor: colors.map((c) => `${c}bb`),
            borderColor: colors,
            borderWidth: 1.5,
            borderRadius: 10,
            borderSkipped: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(10, 15, 30, 0.94)',
            borderColor: 'rgba(34, 211, 238, 0.35)',
            borderWidth: 1,
            padding: 12,
            callbacks: {
              label: (ctx) => {
                const cat = labels[ctx.dataIndex];
                const count = payload.cat_counts?.[cat] ?? 0;
                return ` ${ctx.parsed.y}% (${count}/${payload.total_count} comments)`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#cbd5e1', font: { size: 11, weight: '500' } },
          },
          y: {
            beginAtZero: true,
            max: Math.max(10, Math.ceil(Math.max(...pctValues) * 1.25 / 5) * 5),
            ticks: { callback: (v) => `${v}%` },
          },
        },
      },
    });
  }

  // 2. Sentiment Doughnut Chart
  const sentCanvas = document.getElementById('chart-sentiment-donut');
  if (sentCanvas && Array.isArray(payload.results)) {
    const counts = { Positive: 0, Neutral: 0, Negative: 0 };
    payload.results.forEach((r) => {
      if (counts[r.sentiment] !== undefined) counts[r.sentiment] += 1;
    });

    new Chart(sentCanvas, {
      type: 'doughnut',
      data: {
        labels: ['Positive', 'Neutral', 'Negative'],
        datasets: [
          {
            data: [counts.Positive, counts.Neutral, counts.Negative],
            backgroundColor: ['#10b981cc', '#64748bcc', '#f43f5ecc'],
            borderColor: ['#10b981', '#94a3b8', '#f43f5e'],
            borderWidth: 2,
            hoverOffset: 8,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '66%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { padding: 16, usePointStyle: true, pointStyle: 'circle', color: '#cbd5e1' },
          },
          tooltip: {
            backgroundColor: 'rgba(10, 15, 30, 0.94)',
            borderColor: 'rgba(148, 163, 184, 0.3)',
            borderWidth: 1,
            padding: 12,
          },
        },
      },
    });
  }

  // 3. Toxicity Profile Radar Chart
  const radarCanvas = document.getElementById('chart-toxicity-radar');
  if (radarCanvas) {
    new Chart(radarCanvas, {
      type: 'radar',
      data: {
        labels,
        datasets: [
          {
            label: 'Toxicity Share (%)',
            data: pctValues,
            backgroundColor: 'rgba(34, 211, 238, 0.2)',
            borderColor: '#22d3ee',
            borderWidth: 2,
            pointBackgroundColor: colors,
            pointBorderColor: '#050814',
            pointBorderWidth: 1.5,
            pointRadius: 5,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(10, 15, 30, 0.94)',
            borderColor: 'rgba(34, 211, 238, 0.35)',
            borderWidth: 1,
            padding: 10,
          },
        },
        scales: {
          r: {
            beginAtZero: true,
            grid: { color: 'rgba(148, 163, 184, 0.14)' },
            angleLines: { color: 'rgba(148, 163, 184, 0.14)' },
            pointLabels: { color: '#cbd5e1', font: { size: 11 } },
            ticks: { display: false },
          },
        },
      },
    });
  }

  return payload;
}

export function initSentimentCsvCharts() {
  const payload = readJsonScript('sentiment-data');
  const canvas = document.getElementById('chart-csv-sentiment');
  if (!payload || !canvas) return;

  new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: ['Positive', 'Neutral', 'Negative'],
      datasets: [
        {
          data: [payload.Positive || 0, payload.Neutral || 0, payload.Negative || 0],
          backgroundColor: ['#10b981cc', '#64748bcc', '#f43f5ecc'],
          borderColor: ['#10b981', '#94a3b8', '#f43f5e'],
          borderWidth: 2,
          hoverOffset: 8,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '66%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: { padding: 16, usePointStyle: true, pointStyle: 'circle', color: '#cbd5e1' },
        },
      },
    },
  });
}

export function initBatchToxicCharts() {
  const payload = readJsonScript('batch-toxic-data');
  const canvas = document.getElementById('chart-batch-categories');
  if (!payload || !canvas) return;

  const labels = Object.keys(payload);
  const values = Object.values(payload);
  const colors = labels.map((l) => CATEGORY_COLORS[l] || '#22d3ee');

  new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Hits ≥ 0.50',
          data: values,
          backgroundColor: colors.map((c) => `${c}bb`),
          borderColor: colors,
          borderWidth: 1.5,
          borderRadius: 8,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { beginAtZero: true, ticks: { precision: 0 } },
        y: { grid: { display: false }, ticks: { color: '#cbd5e1' } },
      },
    },
  });
}

export function initCategoryPreviewChart() {
  const canvas = document.getElementById('chart-model-radar');
  if (!canvas) return;

  new Chart(canvas, {
    type: 'radar',
    data: {
      labels: ['Toxic', 'Severe Toxic', 'Obscene', 'Threat', 'Insult', 'Identity Hate'],
      datasets: [
        {
          label: 'Sample Flagged Thread',
          data: [82, 46, 68, 29, 74, 38],
          backgroundColor: 'rgba(244, 63, 94, 0.2)',
          borderColor: '#f43f5e',
          borderWidth: 2,
          pointBackgroundColor: '#fb7185',
        },
        {
          label: 'Decision Threshold (0.50)',
          data: [50, 50, 50, 50, 50, 50],
          backgroundColor: 'rgba(34, 211, 238, 0.06)',
          borderColor: '#22d3ee',
          borderDash: [5, 5],
          borderWidth: 1.5,
          pointRadius: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#cbd5e1', usePointStyle: true, pointStyle: 'circle', padding: 16 },
        },
      },
      scales: {
        r: {
          min: 0,
          max: 100,
          grid: { color: 'rgba(148, 163, 184, 0.14)' },
          angleLines: { color: 'rgba(148, 163, 184, 0.14)' },
          pointLabels: { color: '#e2e8f0', font: { size: 11 } },
          ticks: { display: false },
        },
      },
    },
  });
}

export function initAdminCharts() {
  const payload = readJsonScript('admin-chart-data');
  if (!payload) return;

  const devCanvas = document.getElementById('chart-admin-devices');
  if (devCanvas && payload.devices) {
    const labels = Object.keys(payload.devices);
    const values = Object.values(payload.devices);
    new Chart(devCanvas, {
      type: 'doughnut',
      data: {
        labels: labels.length ? labels : ['None'],
        datasets: [
          {
            data: values.length ? values : [1],
            backgroundColor: ['#22d3eecc', '#8b5cf6cc', '#10b981cc', '#f59e0bcc', '#f43f5ecc'],
            borderColor: ['#22d3ee', '#8b5cf6', '#10b981', '#f59e0b', '#f43f5e'],
            borderWidth: 1.5,
            hoverOffset: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#cbd5e1', usePointStyle: true, pointStyle: 'circle', padding: 12 },
          },
        },
      },
    });
  }

  const actCanvas = document.getElementById('chart-admin-actions');
  if (actCanvas && payload.actions) {
    const labels = Object.keys(payload.actions);
    const values = Object.values(payload.actions);
    new Chart(actCanvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Events',
            data: values,
            backgroundColor: 'rgba(139, 92, 246, 0.72)',
            borderColor: '#a78bfa',
            borderWidth: 1.5,
            borderRadius: 6,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, ticks: { precision: 0 } },
          y: { grid: { display: false }, ticks: { color: '#cbd5e1', font: { size: 10 } } },
        },
      },
    });
  }
}
