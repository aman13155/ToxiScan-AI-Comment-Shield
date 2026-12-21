import './styles.css';
import {
  initBackgroundScene,
  initHeroOrbScene,
  initToxicityBars3D,
} from './three-scene.js';
import {
  initPredictionCharts,
  initSentimentCsvCharts,
  initBatchToxicCharts,
  initCategoryPreviewChart,
  initAdminCharts,
} from './charts.js';
import {
  initIcons,
  initAnimations,
  initTiltCards,
  initDropzones,
  initTableControls,
  initCsvExport,
  initLoadingForms,
  initMobileNav,
  initSampleUrlButtons,
  initPasswordToggle,
  initIstClock,
} from './ui.js';

document.addEventListener('DOMContentLoaded', () => {
  // Core UI & icons
  initIcons();
  initMobileNav();
  initTiltCards();
  initDropzones();
  initTableControls();
  initCsvExport();
  initLoadingForms();
  initSampleUrlButtons();
  initPasswordToggle();
  initIstClock();

  // Ambient Three.js Neural Field background on all pages
  initBackgroundScene();

  // Page-specific 3D scenes & Chart.js visualizations
  const heroOrb = document.getElementById('hero-three-orb');
  if (heroOrb) initHeroOrbScene(heroOrb);

  const predPayload = initPredictionCharts();
  if (predPayload?.cat_percentages) {
    const bars3d = document.getElementById('predict-three-bars');
    if (bars3d) initToxicityBars3D(bars3d, predPayload.cat_percentages);
  }

  initSentimentCsvCharts();
  initBatchToxicCharts();
  initCategoryPreviewChart();
  initAdminCharts();

  // GSAP entrances & animated KPI counters
  initAnimations();
});
