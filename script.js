"use strict";

/* =========================================================
   CONFIG — matches main.py and the training notebook
   ========================================================= */
const CONFIG = {
  apiUrl: "https://mental-health-score-hvxm.onrender.com/predict",
  timeoutMs: 240000,
  // Scale used by the ring and the "out of" label.
  scoreMax: 10,
  // Dropdown values are sent to the API exactly as written here (see StudentData in main.py).
  options: {
    gender: ["Male", "Female"],
    country: ["India", "USA", "Canada", "Australia", "UK", "Germany", "Mexico", "Turkey", "France", "Other"],
    academic_level: ["Undergraduate", "Graduate", "High School"],
    most_used_platform: ["Facebook", "LinkedIn", "Instagram", "Snapchat", "Twitter", "YouTube", "TikTok", "LINE", "KakaoTalk", "VKontakte", "WhatsApp", "WeChat"],
    purpose_of_use: ["Networking", "Education", "Entertainment", "News"],
    stress_level: ["Low", "Medium", "High", "Very High"]
  }
};

/* Smallest and largest values in the training data (from the notebook).
   The model is less reliable outside these, so the result says so. */
const TRAINING_RANGES = {
  age: ["age", 18, 24],
  avg_daily_usage_hours: ["daily usage hours", 1, 8.8],
  daily_unlocks: ["daily unlocks", 62, 273],
  study_hours: ["study hours", 0.3, 8.3],
  physical_activity_hours: ["physical activity hours", 0, 4.1],
  sleep_hours_per_night: ["sleep hours", 3.6, 9.9]
};

/* The 12 request fields, in the order the API example uses. */
const FIELDS = [
  "age", "gender", "country", "academic_level", "most_used_platform", "purpose_of_use",
  "avg_daily_usage_hours", "daily_unlocks", "study_hours", "physical_activity_hours",
  "sleep_hours_per_night", "stress_level"
];
const NUMERIC_FIELDS = ["age", "avg_daily_usage_hours", "daily_unlocks", "study_hours", "physical_activity_hours", "sleep_hours_per_night"];
const STEP_FIELDS = [FIELDS.slice(0, 3), FIELDS.slice(3, 8), FIELDS.slice(8)];

/* ===== Helpers ===== */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const hasGsap = typeof window.gsap !== "undefined";
const animate = hasGsap && !reducedMotion;
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const scrollToElement = (el) => el.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
const storage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } }
};

const state = { step: 0, submitting: false, data: null, charts: [], touched: new Set() };
const form = $("#assessmentForm");

/* =========================================================
   Theme
   ========================================================= */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const button = $("#themeToggle");
  button.setAttribute("aria-pressed", String(theme === "dark"));
  button.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  if (state.data) renderCharts(state.data);
}

function initTheme() {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(storage.get("mhs-theme") || (systemDark ? "dark" : "light"));
  $("#themeToggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    storage.set("mhs-theme", next);
    applyTheme(next);
  });
}

/* =========================================================
   Navigation
   ========================================================= */
function initNavigation() {
  const menu = $("#navMenu");
  const toggle = $("#menuToggle");
  const setMenu = (open) => {
    menu.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  };

  toggle.addEventListener("click", () => setMenu(!menu.classList.contains("open")));
  menu.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });
  document.addEventListener("click", (e) => { if (!e.target.closest("#nav")) setMenu(false); });

  const links = $$(".nav-link");
  const sections = $$("main section[id]");
  const onScroll = () => {
    $("#nav").classList.toggle("scrolled", window.scrollY > 10);
    let current = "home";
    sections.forEach((s) => { if (s.getBoundingClientRect().top <= window.innerHeight * 0.35) current = s.id; });
    links.forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#${current}`));
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

/* =========================================================
   Form setup
   ========================================================= */
function buildOptions() {
  Object.entries(CONFIG.options).forEach(([name, values]) => {
    if (name === "stress_level") return;
    const select = document.getElementById(name);
    select.add(new Option("Select…", ""));
    values.forEach((value) => select.add(new Option(value, value)));
  });

  const group = $("#stressGroup");
  CONFIG.options.stress_level.forEach((value) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    const span = document.createElement("span");
    input.type = "radio";
    input.name = "stress_level";
    input.value = value;
    span.textContent = value;
    label.append(input, span);
    group.append(label);
  });
}

function updateSlider(input) {
  const percent = ((input.value - input.min) / (input.max - input.min)) * 100;
  input.style.setProperty("--fill", `${percent}%`);
  const output = $(`output[for="${input.id}"]`);
  output.textContent = `${Number(input.value)} h`;
}

const getValue = (name) => String(new FormData(form).get(name) ?? "").trim();

/* Returns an error message, or "" when the value is valid. */
function getError(name) {
  const value = getValue(name);
  const label = name.replace(/_/g, " ");

  if (!value) {
    if (name === "age") return "Please enter your age.";
    if (name === "daily_unlocks") return "Please enter your daily unlocks (0 or more).";
    return `Please select your ${label}.`;
  }
  if (!NUMERIC_FIELDS.includes(name)) return "";

  const input = document.getElementById(name);
  const number = Number(value);
  const min = Number(input.min);
  const max = Number(input.max);
  if (!Number.isFinite(number) || number < min || number > max) return `Enter a value from ${min} to ${max}.`;
  if ((name === "age" || name === "daily_unlocks") && !Number.isInteger(number)) return "Enter a whole number.";

  if (name === "sleep_hours_per_night") {
    const total = number + Number(getValue("study_hours")) + Number(getValue("physical_activity_hours"));
    if (total > 24) return "Sleep, study and activity together cannot exceed 24 hours.";
  }
  return "";
}

function validateField(name) {
  const message = getError(name);
  const errorEl = document.getElementById(`${name}-error`);
  errorEl.textContent = message;
  errorEl.closest(".field").classList.toggle("invalid", Boolean(message));
  const control = document.getElementById(name);
  if (control) {
    control.setAttribute("aria-invalid", String(Boolean(message)));
    control.setAttribute("aria-describedby", `${name}-error`);
  }
  return !message;
}

function validateStep(step) {
  const invalid = STEP_FIELDS[step].filter((name) => !validateField(name));
  if (invalid.length) {
    const first = document.getElementById(invalid[0]) || $(`input[name="${invalid[0]}"]`);
    first.focus();
  }
  return invalid.length === 0;
}

/* Progress counts fields the user has filled in (sliders count once moved or their step is passed). */
function updateProgress() {
  const sliders = $$('input[type="range"]', form).map((el) => el.name);
  const done = FIELDS.filter((name) => !getError(name) && (!sliders.includes(name) || state.touched.has(name))).length;
  const percent = Math.round((done / FIELDS.length) * 100);
  $("#progressFill").style.width = `${percent}%`;
  $("#progressBar").setAttribute("aria-valuenow", percent);
  $("#progressPercent").textContent = `${percent}% complete`;
  $("#progressLabel").textContent = `Step ${state.step + 1} of 3`;
}

function showStep(step) {
  state.step = step;
  $$(".form-step").forEach((el, i) => el.classList.toggle("active", i === step));
  $$(".step-tab").forEach((el, i) => {
    el.classList.toggle("active", i === step);
    el.classList.toggle("done", i < step);
    if (i === step) el.setAttribute("aria-current", "step"); else el.removeAttribute("aria-current");
  });
  $("#prevBtn").hidden = step === 0;
  $("#nextBtn").hidden = step === 2;
  $("#submitBtn").hidden = step !== 2;
  updateProgress();
}

function nextStep() {
  if (!validateStep(state.step)) return;
  STEP_FIELDS[state.step].forEach((name) => state.touched.add(name));
  showStep(state.step + 1);
}

function initForm() {
  buildOptions();
  $$('input[type="range"]', form).forEach(updateSlider);

  form.addEventListener("input", (e) => {
    const { name, type } = e.target;
    if (type === "range") updateSlider(e.target);
    state.touched.add(name);
    if (e.target.closest(".field").classList.contains("invalid")) validateField(name);
    if ($("#sleep_hours_per_night-error").textContent) validateField("sleep_hours_per_night");
    $("#formAlert").hidden = true;
    updateProgress();
  });

  $("#nextBtn").addEventListener("click", nextStep);
  $("#prevBtn").addEventListener("click", () => showStep(state.step - 1));
  $("#restartBtn").addEventListener("click", restart);

  /* Enter key moves to the next step instead of doing nothing. */
  form.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName === "INPUT" && state.step < 2) {
      e.preventDefault();
      nextStep();
    }
  });
  form.addEventListener("submit", handleSubmit);
  showStep(0);
}

function restart() {
  form.reset();
  state.touched.clear();
  state.data = null;
  destroyCharts();
  $$('input[type="range"]', form).forEach(updateSlider);
  $$(".field").forEach((el) => el.classList.remove("invalid"));
  $$(".error").forEach((el) => { el.textContent = ""; });
  $("#results").hidden = true;
  $("#dashboard").hidden = true;
  $("#emptyState").hidden = false;
  $("#formAlert").hidden = true;
  showStep(0);
  refreshScroll();
  scrollToElement($("#assessment"));
}

/* =========================================================
   API
   ========================================================= */
function buildPayload() {
  return Object.fromEntries(FIELDS.map((name) => {
    const value = getValue(name);
    return [name, NUMERIC_FIELDS.includes(name) ? Number(value) : value];
  }));
}

/* Turns a FastAPI error body into readable text. */
function describeDetail(body) {
  if (!body || !body.detail) return "";
  if (typeof body.detail === "string") return body.detail;
  if (Array.isArray(body.detail)) {
    return body.detail.map((d) => `${(d.loc || []).slice(-1)[0] || "field"}: ${d.msg}`).join("; ");
  }
  return "";
}

async function requestPrediction(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG.timeoutMs);
  try {
    let response;
    try {
      console.log("API URL:", CONFIG.apiUrl);
console.log("Timeout:", CONFIG.timeoutMs);
console.log("Sending payload:", payload);
      response = await fetch(CONFIG.apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      console.log("Response status:", response.status);
console.log("Response received:", response);
    } 
    catch (error) {
      if (error.name === "AbortError") throw new Error("The server took too long to respond. Please try again.");
      throw new Error("Could not reach the prediction server. Check that FastAPI is running on http://127.0.0.1:8000 and that CORS allows this page.");
    }

    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = describeDetail(body);
      throw new Error(`The server returned an error (${response.status}).${detail ? " " + detail : ""}`);
    }
    const score = body && body.predicted_mental_health_score;
    if (typeof score !== "number" || !Number.isFinite(score)) {
      throw new Error("The server response did not contain a valid predicted_mental_health_score.");
    }
    return score;
  } finally {
    clearTimeout(timer);
  }
}

function setLoading(loading) {
  state.submitting = loading;
  $("#submitBtn").disabled = loading;
  $("#restartBtn").disabled = loading;
  form.hidden = loading;
  $("#loading").hidden = !loading;
}

async function handleSubmit(event) {
  event.preventDefault();
  if (state.submitting) return;

  for (let step = 0; step < STEP_FIELDS.length; step++) {
    if (STEP_FIELDS[step].some((name) => getError(name))) {
      showStep(step);
      validateStep(step);
      return;
    }
  }

  const payload = buildPayload();
  FIELDS.forEach((name) => state.touched.add(name));
  updateProgress();
  $("#formAlert").hidden = true;
  $("#results").hidden = true;
  setLoading(true);

  state.data = payload;
  showDashboard(payload);

  try {
    const score = await requestPrediction(payload);
    setLoading(false);
    showResult(score, payload);
  } catch (error) {
    setLoading(false);
    const alert = $("#formAlert");
    alert.textContent = error.message;
    alert.hidden = false;
    refreshScroll();
  }
}

/* =========================================================
   Results
   ========================================================= */
function countUp(element, end, decimals = 0, duration = 1.4) {
  const write = (v) => { element.textContent = v.toFixed(decimals); };
  if (!animate) return write(end);
  const counter = { value: 0 };
  gsap.to(counter, { value: end, duration, ease: "power2.out", overwrite: true, onUpdate: () => write(counter.value), onComplete: () => write(end) });
}

function getSuggestions(d) {
  const tips = [];
  const minSleep = d.age < 18 ? 8 : 7;

  if (d.sleep_hours_per_night < minSleep) {
    tips.push(`You reported ${d.sleep_hours_per_night} h of sleep. At least ${minSleep} h is generally advised for your age. Try a regular bedtime and put screens away before sleep.`);
  } else {
    tips.push(`Your ${d.sleep_hours_per_night} h of sleep meets the usual minimum for your age. Keeping regular sleep and wake times helps protect it.`);
  }
  if (d.avg_daily_usage_hours >= 4) {
    tips.push(`You reported ${d.avg_daily_usage_hours} h of daily usage. Consider one or two phone-free blocks, such as during meals or study.`);
  }
  if (d.daily_unlocks >= 80) {
    tips.push(`With ${d.daily_unlocks} unlocks a day, turning off non-essential notifications may reduce interruptions.`);
  }
  if (d.physical_activity_hours < (d.age < 18 ? 1 : 0.5)) {
    tips.push("Try adding some movement to your day. Even a short walk is a good start.");
  }
  if (d.study_hours >= 8) {
    tips.push("Long study days benefit from short, planned breaks and some time completely off.");
  }
  if (d.stress_level === "High" || d.stress_level === "Very High") {
    const line = d.country === "India" ? " In India, Tele-MANAS is available on 14416." : "";
    tips.push(`You rated your stress as ${d.stress_level.toLowerCase()}. Please consider talking with a counsellor, doctor or someone you trust.${line}`);
  } else if (d.stress_level === "Medium") {
    tips.push("For moderate stress, breathing exercises, time outdoors or talking with a friend may help.");
  }
  if (tips.length === 1) tips.push("Keep checking in with yourself and make time for people and activities you enjoy.");
  return tips;
}

function showResult(score, data) {
  const card = $("#results");
  card.hidden = false;
  $("#scoreScale").textContent = `out of ${CONFIG.scoreMax}`;
  $("#suggestions").replaceChildren(...getSuggestions(data).map((text) => {
    const li = document.createElement("li");
    li.textContent = text;
    return li;
  }));

  const outside = Object.entries(TRAINING_RANGES)
    .filter(([name, [, min, max]]) => data[name] < min || data[name] > max)
    .map(([, [label, min, max]]) => `${label} (${min}–${max})`);
  const note = $("#rangeNote");
  note.hidden = outside.length === 0;
  note.textContent = outside.length
    ? `Treat this score with extra caution. Some answers are outside the range the model learned from: ${outside.join(", ")}.`
    : "";

  const ring = $("#ringFg");
  const circumference = 2 * Math.PI * 86;
  const ratio = Math.min(Math.max(score / CONFIG.scoreMax, 0), 1);
  const offset = circumference * (1 - ratio);
  countUp($("#scoreValue"), score, 2, 1.6);

  if (animate) {
    gsap.fromTo(ring, { strokeDashoffset: circumference }, { strokeDashoffset: offset, duration: 1.6, ease: "power2.out" });
    gsap.fromTo(card, { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.7, ease: "power3.out", clearProps: "opacity,transform" });
    gsap.fromTo($$("#suggestions li"), { opacity: 0, x: 20 }, { opacity: 1, x: 0, stagger: 0.1, delay: 0.3, clearProps: "opacity,transform" });
  } else {
    ring.style.strokeDashoffset = offset;
  }
  refreshScroll();
  scrollToElement(card);
  card.focus({ preventScroll: true });
}

/* =========================================================
   Dashboard (Chart.js)
   ========================================================= */
function destroyCharts() {
  state.charts.forEach((chart) => chart.destroy());
  state.charts = [];
}

function createChart(id, type, labels, values, options = {}) {
  const palette = document.documentElement.dataset.theme === "dark"
    ? ["#A8C5B5", "#5FA88C", "#DCEFE5", "#3F7D67"]
    : ["#164E41", "#6FA58C", "#A8C5B5", "#3C7A66"];
  const isDoughnut = type === "doughnut";
  const text = cssVar("--muted");
  const grid = cssVar("--border");
  const horizontal = options.indexAxis === "y";

  const valueAxis = { beginAtZero: true, max: options.max, ticks: { color: text }, grid: { color: grid } };
  const labelAxis = { ticks: { color: text }, grid: { display: false } };

  state.charts.push(new Chart(document.getElementById(id), {
    type,
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: isDoughnut ? [palette[0], cssVar("--mint")] : palette,
        borderWidth: 0,
        borderRadius: isDoughnut ? 0 : 10,
        maxBarThickness: 64
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: reducedMotion ? false : { duration: 1100 },
      indexAxis: options.indexAxis || "x",
      cutout: isDoughnut ? "70%" : undefined,
      plugins: {
        legend: { display: isDoughnut, position: "bottom", labels: { color: text, usePointStyle: true } },
        tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${ctx.raw} ${options.unit || "h"}` } }
      },
      scales: isDoughnut ? {} : (horizontal ? { x: valueAxis, y: labelAxis } : { x: labelAxis, y: valueAxis })
    }
  }));
}

function renderCharts(d) {
  if (typeof window.Chart === "undefined") return;
  destroyCharts();
  const round = (n) => Math.round(n * 10) / 10;

  createChart("screenChart", "doughnut", ["Screen time", "Rest of day"], [d.avg_daily_usage_hours, round(24 - d.avg_daily_usage_hours)]);
  createChart("sleepStudyChart", "bar", ["Sleep", "Study"], [d.sleep_hours_per_night, d.study_hours]);
  createChart("activityChart", "doughnut", ["Physical activity", "Rest of day"], [d.physical_activity_hours, round(24 - d.physical_activity_hours)]);
  createChart("unlockChart", "bar", ["Your unlocks"], [d.daily_unlocks], { unit: "unlocks" });
  createChart("overviewChart", "bar", ["Screen time", "Study", "Sleep", "Activity"],
    [d.avg_daily_usage_hours, d.study_hours, d.sleep_hours_per_night, d.physical_activity_hours], { indexAxis: "y" });
}

function showDashboard(d) {
  $("#emptyState").hidden = true;
  $("#dashboard").hidden = false;

  const decimals = (n) => (Number.isInteger(n) ? 0 : 1);
  countUp($("#statScreen"), d.avg_daily_usage_hours, decimals(d.avg_daily_usage_hours));
  countUp($("#statSleep"), d.sleep_hours_per_night, decimals(d.sleep_hours_per_night));
  countUp($("#statStudy"), d.study_hours, decimals(d.study_hours));
  countUp($("#statUnlocks"), d.daily_unlocks);

  $("#activityNote").textContent = `${d.physical_activity_hours} h per day`;
  const waking = 24 - d.sleep_hours_per_night;
  $("#unlockNote").textContent = waking > 0
    ? `About ${(d.daily_unlocks / waking).toFixed(1)} per waking hour`
    : "Unlocks per day";

  if (typeof window.Chart === "undefined") {
    $$(".chart-box").forEach((box) => { box.textContent = "Charts could not load. Check your internet connection."; });
  } else {
    renderCharts(d);
  }
  refreshScroll();
}

/* =========================================================
   Animations (GSAP)
   ========================================================= */
function refreshScroll() {
  if (animate && window.ScrollTrigger) ScrollTrigger.refresh();
}

function initAnimations() {
  if (!animate) return;
  gsap.from(".hero-anim", { opacity: 0, y: 30, duration: 0.8, stagger: 0.12, ease: "power3.out", clearProps: "opacity,transform" });
  $$("[data-count]").forEach((el) => countUp(el, Number(el.dataset.count), 0, 1.8));

  if (!window.ScrollTrigger) return;
  gsap.registerPlugin(ScrollTrigger);
  $$(".reveal").forEach((el) => {
    const siblings = $$(":scope > .reveal", el.parentElement);
    gsap.from(el, {
      opacity: 0, y: 36, duration: 0.8, ease: "power3.out",
      delay: siblings.indexOf(el) * 0.1,
      clearProps: "opacity,transform",
      scrollTrigger: { trigger: el, start: "top 88%", once: true }
    });
  });
}

/* =========================================================
   Lottie illustrations (animation data is built here,
   so there are no external JSON files to break)
   ========================================================= */
function pulsingRings(color, size, frames = 120) {
  const still = (k) => ({ a: 0, k });
  const ease = { i: { x: [0.6], y: [1] }, o: { x: [0.4], y: [0] } };

  const layers = [0, 1, 2].map((i) => {
    const diameter = size * (0.5 + i * 0.22);
    const scale = [100, 100, 100];
    const big = [112 - i * 2, 112 - i * 2, 100];
    return {
      ddd: 0, ind: i + 1, ty: 4, nm: `ring-${i}`, sr: 1, ip: 0, op: frames, st: 0, bm: 0, ao: 0,
      ks: {
        o: still(70 - i * 20), r: still(0), p: still([200, 200, 0]), a: still([0, 0, 0]),
        s: { a: 1, k: [{ t: 0, s: scale, ...ease }, { t: frames / 2 + i * 8, s: big, ...ease }, { t: frames, s: scale }] }
      },
      shapes: [{
        ty: "gr", nm: "group",
        it: [
          { ty: "el", p: still([0, 0]), s: still([diameter, diameter]) },
          { ty: "st", c: still(color), o: still(100), w: still(7), lc: 2, lj: 2 },
          { ty: "tr", p: still([0, 0]), a: still([0, 0]), s: still([100, 100]), r: still(0), o: still(100) }
        ]
      }]
    };
  });
  return { v: "5.7.4", fr: 30, ip: 0, op: frames, w: 400, h: 400, ddd: 0, assets: [], layers };
}

function initLottie() {
  if (typeof window.lottie === "undefined") return; // the CSS spinner and SVG illustration remain
  const load = (selector, data) => lottie.loadAnimation({
    container: $(selector), renderer: "svg", loop: !reducedMotion, autoplay: !reducedMotion, animationData: data
  });
  load("#heroLottie", pulsingRings([0.659, 0.773, 0.71, 1], 370, 180));
  load("#loadingLottie", pulsingRings([0.435, 0.647, 0.549, 1], 370, 60));
}

/* ===== Start ===== */
$("#year").textContent = new Date().getFullYear();
initTheme();
initNavigation();
initForm();
initLottie();
initAnimations();
