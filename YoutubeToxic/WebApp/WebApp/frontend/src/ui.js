import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  createIcons,
  Activity,
  AlertOctagon,
  AlertTriangle,
  Angry,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BarChartHorizontal,
  Box,
  Boxes,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  Clock,
  Compass,
  Cpu,
  Download,
  Eye,
  FileScan,
  FileWarning,
  Flame,
  Globe,
  History,
  Info,
  KeyRound,
  Layers,
  LayoutDashboard,
  Link2,
  Lock,
  LogOut,
  Menu,
  MessageCircleHeart,
  MessageSquareWarning,
  Monitor,
  Move3d,
  PieChart,
  Radar,
  RefreshCw,
  Save,
  ScanLine,
  ScanSearch,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  SmilePlus,
  Sparkles,
  Tablet,
  Target,
  Trash2,
  UploadCloud,
  User,
  UserX,
  Youtube,
  Zap,
} from 'lucide';

gsap.registerPlugin(ScrollTrigger);

const ICON_SET = {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Angry,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BarChartHorizontal,
  Box,
  Boxes,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  Clock,
  Compass,
  Cpu,
  Download,
  Eye,
  FileScan,
  FileWarning,
  Flame,
  Globe,
  History,
  Info,
  KeyRound,
  Layers,
  LayoutDashboard,
  Link2,
  Lock,
  LogOut,
  Menu,
  MessageCircleHeart,
  MessageSquareWarning,
  Monitor,
  Move3d,
  PieChart,
  Radar,
  RefreshCw,
  Save,
  ScanLine,
  ScanSearch,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  SmilePlus,
  Sparkles,
  Tablet,
  Target,
  Trash2,
  UploadCloud,
  User,
  UserX,
  Youtube,
  Zap,
};

export function initIcons() {
  createIcons({ icons: ICON_SET });
}

export function initAnimations() {
  const heroItems = document.querySelectorAll('.gsap-hero');
  if (heroItems.length) {
    gsap.from(heroItems, {
      y: 26,
      opacity: 0,
      duration: 0.78,
      stagger: 0.08,
      ease: 'power3.out',
      clearProps: 'transform,opacity',
    });
  }

  document.querySelectorAll('.gsap-reveal').forEach((el) => {
    gsap.from(el, {
      y: 24,
      opacity: 0,
      duration: 0.68,
      ease: 'power2.out',
      clearProps: 'transform,opacity',
      scrollTrigger: {
        trigger: el,
        start: 'top 90%',
        once: true,
      },
    });
  });

  // Animated KPI counters
  document.querySelectorAll('[data-count-to]').forEach((el) => {
    const target = parseFloat(el.dataset.countTo || '0');
    const decimals = parseInt(el.dataset.decimals || '0', 10);
    const suffix = el.dataset.suffix || '';
    const obj = { val: 0 };
    gsap.to(obj, {
      val: target,
      duration: 1.2,
      ease: 'power2.out',
      onUpdate: () => {
        el.textContent = `${obj.val.toFixed(decimals)}${suffix}`;
      },
    });
  });
}

export function initTiltCards() {
  document.querySelectorAll('[data-tilt]').forEach((card) => {
    card.addEventListener('pointermove', (e) => {
      const rect = card.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width - 0.5;
      const y = (e.clientY - rect.top) / rect.height - 0.5;
      card.style.transform = `perspective(900px) rotateX(${(-y * 5).toFixed(2)}deg) rotateY(${(x * 5).toFixed(2)}deg) translateY(-2px)`;
    });
    card.addEventListener('pointerleave', () => {
      card.style.transform = '';
    });
  });
}

export function initDropzones() {
  document.querySelectorAll('[data-dropzone]').forEach((zone) => {
    const input = zone.querySelector('input[type="file"]');
    const label = zone.querySelector('[data-file-label]');
    if (!input) return;

    const updateLabel = (file) => {
      if (!label) return;
      if (file) {
        const sizeKb = (file.size / 1024).toFixed(1);
        label.textContent = `${file.name} (${sizeKb} KB)`;
        label.classList.remove('text-slate-400');
        label.classList.add('text-cyan-300');
      }
    };

    input.addEventListener('change', () => {
      if (input.files?.length) updateLabel(input.files[0]);
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      zone.addEventListener(evt, (e) => {
        e.preventDefault();
        zone.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      zone.addEventListener(evt, (e) => {
        e.preventDefault();
        zone.classList.remove('is-dragover');
      });
    });

    zone.addEventListener('drop', (e) => {
      const files = e.dataTransfer?.files;
      if (files?.length) {
        input.files = files;
        updateLabel(files[0]);
      }
    });
  });
}

export function initTableControls() {
  document.querySelectorAll('[data-table-container]').forEach((container) => {
    const table = container.querySelector('table');
    if (!table) return;
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    const searchInput = container.querySelector('[data-table-search]');
    const chips = container.querySelectorAll('[data-filter-chip]');
    const countBadge = container.querySelector('[data-visible-count]');

    let activeFilter = 'all';
    let query = '';

    const applyFilter = () => {
      let visible = 0;
      rows.forEach((row) => {
        const text = row.innerText.toLowerCase();
        const tags = (row.dataset.tags || '').toLowerCase().split(',');
        const matchesQuery = !query || text.includes(query);
        const matchesFilter = activeFilter === 'all' || tags.includes(activeFilter);
        const show = matchesQuery && matchesFilter;
        row.style.display = show ? '' : 'none';
        if (show) visible += 1;
      });
      if (countBadge) countBadge.textContent = `${visible}`;
    };

    searchInput?.addEventListener('input', (e) => {
      query = e.target.value.trim().toLowerCase();
      applyFilter();
    });

    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        chips.forEach((c) => c.classList.remove('is-active'));
        chip.classList.add('is-active');
        activeFilter = (chip.dataset.filterChip || 'all').toLowerCase();
        applyFilter();
      });
    });
  });
}

export function initCsvExport() {
  document.querySelectorAll('[data-export-csv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const selector = btn.dataset.exportCsv;
      const filename = btn.dataset.exportFilename || 'toxiscan_results.csv';
      const table = document.querySelector(selector);
      if (!table) return;

      const csvRows = [];
      const headers = Array.from(table.querySelectorAll('thead th')).map((th) =>
        `"${th.innerText.replace(/"/g, '""').trim()}"`
      );
      csvRows.push(headers.join(','));

      table.querySelectorAll('tbody tr').forEach((tr) => {
        if (tr.style.display === 'none') return;
        const cols = Array.from(tr.querySelectorAll('td')).map((td) =>
          `"${td.innerText.replace(/\s+/g, ' ').replace(/"/g, '""').trim()}"`
        );
        csvRows.push(cols.join(','));
      });

      const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
  });
}

export function initLoadingForms() {
  const overlay = document.getElementById('loading-overlay');
  const msgEl = document.getElementById('loading-message');
  if (!overlay) return;

  document.querySelectorAll('form[data-loading-message]').forEach((form) => {
    form.addEventListener('submit', () => {
      if (msgEl) msgEl.textContent = form.dataset.loadingMessage || 'Analyzing comments…';
      overlay.classList.add('is-visible');
    });
  });
}

export function initMobileNav() {
  const toggle = document.getElementById('mobile-nav-toggle');
  const menu = document.getElementById('mobile-nav-menu');
  if (!toggle || !menu) return;
  toggle.addEventListener('click', () => {
    menu.classList.toggle('hidden');
  });
}

export function initSampleUrlButtons() {
  document.querySelectorAll('[data-fill-input]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.querySelector(btn.dataset.fillInput);
      if (target) {
        target.value = btn.dataset.fillValue || '';
        target.focus();
      }
    });
  });
}

export function initPasswordToggle() {
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.querySelector(btn.dataset.togglePassword);
      if (!input) return;
      input.type = input.type === 'password' ? 'text' : 'password';
    });
  });
}

export function initIstClock() {
  const el = document.getElementById('ist-live-clock');
  if (!el) return;

  const formatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const tick = () => {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date()).map((p) => [p.type, p.value])
    );
    el.textContent = `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} IST`;
  };

  tick();
  setInterval(tick, 1000);
}
