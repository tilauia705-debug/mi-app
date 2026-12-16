const cfg = window.APEXRISE_SUPABASE || {};
const supabaseReady = !!(cfg.url && cfg.anonKey && window.supabase);
const db = supabaseReady ? window.supabase.createClient(cfg.url, cfg.anonKey) : null;

let currentUser = null, authMode = "login", timerSeconds = 0, timerHandle = null, timerRunning = false, calendarDate = new Date();

// Estado del temporizador de intervalos (calentamiento / estiramiento)
let intRunning = false, intHandle = null, intPhase = "work", intRound = 1, intRemaining = 30;

// Estado de acordeón abierto por índice de ejercicio
const openAccordions = new Set();

const $ = id => document.getElementById(id);
const days = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const defaults = () => ({
  routine: days.map((d, i) => ({ day: d, type: [0, 2, 4].includes(i) ? "train" : "rest" })),
  calendar: {},
  sessions: [],
  blocks: [],
  notes: "",
  habits: [],
  goals: [],
  records: []
});

let data = defaults(), activePage = "home";

// --- TEMA OSCURO / CLARO ---
function getSavedTheme() {
  try { return localStorage.getItem("apexrise_theme") === "light" ? "light" : "dark"; }
  catch (_) { return "dark"; }
}

function applyTheme(theme) {
  const isLight = theme === "light";
  document.documentElement.classList.toggle("light-theme", isLight);
  try { localStorage.setItem("apexrise_theme", isLight ? "light" : "dark"); } catch (_) {}
  if ($("themeToggleBtn")) {
    $("themeToggleBtn").textContent = isLight ? "🌙 Modo oscuro" : "☀ Modo claro";
  }
}

function toggleTheme() {
  const next = getSavedTheme() === "light" ? "dark" : "light";
  applyTheme(next);
  toast(next === "light" ? "Modo claro activado" : "Modo oscuro activado");
}

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2400);
}

function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function safe(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function getIntervalVolume() {
  const raw = parseInt($("intVolume")?.value ?? "85", 10);
  return Math.max(0, Math.min(1, (Number.isNaN(raw) ? 85 : raw) / 100));
}

function playTone(freq, duration, delaySec = 0, type = "square", peakGain = 0.28) {
  const vol = getIntervalVolume();
  if (vol <= 0) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    const maxG = Math.min(0.45, peakGain * vol);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(maxG, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch (_) {}
}

function alertPhaseChange(kind = "switch") {
  if (kind === "done") {
    playTone(784, 0.16, 0.00, "triangle", 0.34);
    playTone(988, 0.16, 0.20, "triangle", 0.34);
    playTone(1175, 0.28, 0.40, "triangle", 0.36);
    return;
  }
  playTone(880, 0.15, 0.00, "square", 0.26);
  playTone(880, 0.15, 0.21, "square", 0.26);
}

async function persist() {
  if (!currentUser) return;
  const { error } = await db
    .from("apexrise_data")
    .upsert({ user_id: currentUser.id, payload: data, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) {
    console.error(error);
    toast("No se pudo sincronizar. Revisá tu conexión.");
  }
}

async function loadData() {
  const { data: row, error } = await db
    .from("apexrise_data")
    .select("payload")
    .eq("user_id", currentUser.id)
    .maybeSingle();
  if (error) throw error;
  if (row?.payload) {
    data = { ...defaults(), ...row.payload };
    normalizeBlocks();
  } else {
    data = defaults();
    await persist();
  }
  renderAll();
}

function normalizeBlocks() {
  if (!Array.isArray(data.blocks)) {
    data.blocks = [];
    return;
  }
  data.blocks = data.blocks.map((b, idx) => {
    const sets = Math.max(1, parseInt(b.sets, 10) || 3);
    let exercisesList = Array.isArray(b.exercises) ? b.exercises : [];
    if (!exercisesList.length && (b.name || b.reps)) {
      exercisesList = [{ name: b.name || "", reps: b.reps || "10" }];
    }
    if (!exercisesList.length) {
      exercisesList = [{ name: "", reps: "10" }];
    }
    return {
      name: b.name && !Array.isArray(b.exercises) ? `Bloque ${idx + 1}` : (b.name || `Bloque ${idx + 1}`),
      sets,
      exercises: exercisesList.map(ex => ({ name: ex.name || "", reps: ex.reps || "10" }))
    };
  });
}

function showPage(page) {
  activePage = page;
  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  $(page + "Page").classList.add("active");
  document.querySelectorAll("[data-page]").forEach(b => b.classList.toggle("active", b.dataset.page === page));
  $("settingsMenu").classList.add("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (page === "routine") renderRoutine();
  if (page === "progress") renderProgress();
  if (page === "habits") renderHabits();
  if (page === "exercises") renderExercises();
  if (page === "train") {
    renderBlocks();
    renderIntervalUI();
  }
}

function showApp() {
  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  const mail = currentUser.email || "";
  $("userEmail").textContent = mail;
  if ($("homeUserEmail")) $("homeUserEmail").textContent = mail;
  applyTheme(getSavedTheme());
  showPage("home");
  renderAll();
}

function renderAll() {
  renderHome();
  renderRoutine();
  renderBlocks();
  renderExercises();
  renderProgress();
  renderHabits();
  renderIntervalUI();
}

function renderHome() {
  $("homeSessions").textContent = data.sessions.length;
  $("homeHabits").textContent = data.habits.length;
  $("homeStreak").textContent = calcStreak();
}

function calcStreak() {
  let n = 0, d = new Date();
  for (let i = 0; i < 365; i++) {
    const k = dateKey(d);
    if (data.habits.length && data.habits.every(h => h.done?.includes(k))) n++;
    else if (i > 0) break;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

function renderRoutine() {
  const plan = $("weekPlan");
  plan.innerHTML = data.routine.map((x, i) =>
    `<div class="day-card"><b>${x.day}</b><select data-routine="${i}"><option value="train" ${x.type === "train" ? "selected" : ""}>Entrenar</option><option value="rest" ${x.type === "rest" ? "selected" : ""}>Descanso</option></select></div>`
  ).join("");
  plan.querySelectorAll("select").forEach(s => {
    s.onchange = () => {
      data.routine[+s.dataset.routine].type = s.value;
      persist();
      renderCalendar();
    };
  });
  renderCalendar();
}

function renderCalendar() {
  const y = calendarDate.getFullYear(), m = calendarDate.getMonth(), first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
  $("monthLabel").textContent = first.toLocaleDateString("es-AR", { month: "long", year: "numeric" });
  let html = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map(x => `<div class="weekday">${x}</div>`).join("");
  let offset = (first.getDay() + 6) % 7;
  for (let i = 0; i < offset; i++) html += '<div class="cal-day empty"></div>';
  for (let day = 1; day <= last.getDate(); day++) {
    const d = new Date(y, m, day), k = dateKey(d), status = data.calendar[k] || "planned";
    html += `<button type="button" class="cal-day ${status}" data-date="${k}" title="Tocar para cambiar estado">${day}</button>`;
  }
  $("calendar").innerHTML = html;
  $("calendar").querySelectorAll("[data-date]").forEach(b => {
    b.onclick = () => {
      const k = b.dataset.date, order = ["planned", "done", "missed", "rest"];
      data.calendar[k] = order[(order.indexOf(data.calendar[k] || "planned") + 1) % order.length];
      persist();
      renderCalendar();
    };
  });
}

function renderBlocks() {
  normalizeBlocks();
  const el = $("blocks");
  if (!data.blocks.length) {
    el.innerHTML = '<p class="muted">Todavía no agregaste bloques. Tocá «＋ Agregar bloque» y sumá tus ejercicios con repeticiones.</p>';
    return;
  }

  el.innerHTML = data.blocks.map((b, bIdx) => {
    const exHtml = (b.exercises || []).map((ex, eIdx) => `
      <div class="ex-row">
        <input type="text" value="${safe(ex.name)}" data-ex-name="${bIdx}:${eIdx}" placeholder="Ejercicio (ej. Sentadilla)">
        <input type="text" class="reps-input" value="${safe(ex.reps)}" data-ex-reps="${bIdx}:${eIdx}" placeholder="Reps (ej. 12)">
        <button type="button" class="remove-ex" data-remove-ex="${bIdx}:${eIdx}" title="Quitar ejercicio">×</button>
      </div>
    `).join("");

    return `
      <div class="block-item">
        <div class="block-top">
          <input type="text" value="${safe(b.name)}" data-block-name="${bIdx}" placeholder="Nombre del bloque (ej. Bloque A)">
          <label class="inline-sets">
            <span>Series</span>
            <input type="number" min="1" max="30" value="${b.sets || 3}" data-block-sets="${bIdx}">
          </label>
          <button type="button" data-remove-block="${bIdx}" title="Eliminar bloque">×</button>
        </div>
        <div class="block-exercises">
          ${exHtml}
        </div>
        <div class="block-actions">
          <button type="button" class="small-btn" data-add-ex="${bIdx}">＋ Agregar ejercicio</button>
        </div>
      </div>
    `;
  }).join("");

  el.querySelectorAll("[data-block-name]").forEach(inp => {
    inp.onchange = () => { data.blocks[+inp.dataset.blockName].name = inp.value; persist(); };
  });
  el.querySelectorAll("[data-block-sets]").forEach(inp => {
    inp.onchange = () => {
      data.blocks[+inp.dataset.blockSets].sets = Math.max(1, parseInt(inp.value, 10) || 1);
      persist();
    };
  });
  el.querySelectorAll("[data-remove-block]").forEach(btn => {
    btn.onclick = () => { data.blocks.splice(+btn.dataset.removeBlock, 1); renderBlocks(); persist(); };
  });
  el.querySelectorAll("[data-add-ex]").forEach(btn => {
    btn.onclick = () => {
      data.blocks[+btn.dataset.addEx].exercises.push({ name: "", reps: "10" });
      renderBlocks();
      persist();
    };
  });
  el.querySelectorAll("[data-ex-name]").forEach(inp => {
    inp.onchange = () => {
      const [bIdx, eIdx] = inp.dataset.exName.split(":").map(Number);
      data.blocks[bIdx].exercises[eIdx].name = inp.value;
      persist();
    };
  });
  el.querySelectorAll("[data-ex-reps]").forEach(inp => {
    inp.onchange = () => {
      const [bIdx, eIdx] = inp.dataset.exReps.split(":").map(Number);
      data.blocks[bIdx].exercises[eIdx].reps = inp.value;
      persist();
    };
  });
  el.querySelectorAll("[data-remove-ex]").forEach(btn => {
    btn.onclick = () => {
      const [bIdx, eIdx] = btn.dataset.removeEx.split(":").map(Number);
      data.blocks[bIdx].exercises.splice(eIdx, 1);
      if (!data.blocks[bIdx].exercises.length) {
        data.blocks[bIdx].exercises.push({ name: "", reps: "10" });
      }
      renderBlocks();
      persist();
    };
  });
}

function summarizeBlock(b) {
  const bName = b.name?.trim() || "Bloque";
  const sets = b.sets || 3;
  const exList = (b.exercises || [])
    .filter(e => (e.name || "").trim())
    .map(e => `${e.name.trim()} (${e.reps || "10"} reps)`);
  if (!exList.length) return `${bName}: ${sets} series`;
  return `${bName}: ${sets} series · ${exList.join(", ")}`;
}

function getIntervalSettings() {
  const work = Math.max(5, parseInt($("intWorkSec")?.value, 10) || 30);
  const rest = Math.max(0, parseInt($("intRestSec")?.value, 10) || 0);
  const rounds = Math.max(1, parseInt($("intRounds")?.value, 10) || 1);
  return { work, rest, rounds };
}

function formatMMSS(sec) {
  const s = Math.max(0, sec);
  const m = String(Math.floor(s / 60)).padStart(2, "0");
  const r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
}

function renderIntervalUI() {
  if (!$("intDisplay")) return;
  const { rounds } = getIntervalSettings();
  $("intDisplay").textContent = formatMMSS(intRemaining);
  $("intRoundLabel").textContent = `Ronda ${Math.min(intRound, rounds)} de ${rounds}`;
  const phaseEl = $("intPhaseLabel");
  if (intPhase === "rest") {
    phaseEl.textContent = "DESCANSO / CAMBIO";
    phaseEl.className = "int-phase rest";
  } else {
    phaseEl.textContent = "INTERVALO ACTIVO";
    phaseEl.className = "int-phase work";
  }
}

function resetIntervalTimer() {
  intRunning = false;
  clearInterval(intHandle);
  intHandle = null;
  const { work } = getIntervalSettings();
  intPhase = "work";
  intRound = 1;
  intRemaining = work;
  renderIntervalUI();
}

function startIntervalTimer() {
  if (intRunning) return;
  const { work, rest, rounds } = getIntervalSettings();
  if (intRemaining <= 0) {
    intPhase = "work";
    intRound = 1;
    intRemaining = work;
  }
  intRunning = true;
  renderIntervalUI();
  alertPhaseChange("switch");

  intHandle = setInterval(() => {
    intRemaining--;
    if (intRemaining > 0) {
      renderIntervalUI();
      return;
    }

    if (intPhase === "work" && rest > 0) {
      intPhase = "rest";
      intRemaining = rest;
      alertPhaseChange("switch");
      renderIntervalUI();
      return;
    }

    if (intRound < rounds) {
      intRound++;
      intPhase = "work";
      intRemaining = work;
      alertPhaseChange("switch");
      renderIntervalUI();
    } else {
      intRunning = false;
      clearInterval(intHandle);
      intHandle = null;
      intRemaining = 0;
      alertPhaseChange("done");
      renderIntervalUI();
      toast("¡Temporizador de intervalos completado!");
    }
  }, 1000);
}

// --- BIBLIOTECA DE 100 EJERCICIOS CON ILUSTRACIONES SENCILLAS ESTÁTICAS ---
const exercises = [
  // 1. Piernas y Glúteos — Sin equipo (12)
  ["Sentadilla al aire (Air Squat)", "Piernas y glúteos · Sin equipo", "squat", "Pies al ancho de hombros, baja cadera atrás y abajo manteniendo torso erguido y rodillas alineadas con pies; sube empujando el suelo.", "Sin equipo."],
  ["Sentadilla isométrica en pared (Wall Sit)", "Piernas y glúteos · Sin equipo", "squat", "Espalda apoyada en la pared, muslos paralelos al suelo y rodillas a 90°; mantén el abdomen firme sin apoyar manos en las piernas.", "Sin equipo (pared)."],
  ["Zancada frontal alterna", "Piernas y glúteos · Sin equipo", "lunge", "Da un paso largo adelante, baja ambas rodillas hasta ~90° sin golpear la rodilla trasera y vuelve impulsándote con el talón delantero.", "Sin equipo."],
  ["Zancada trasera (Reverse Lunge)", "Piernas y glúteos · Sin equipo", "lunge", "Lleva una pierna atrás, baja controlando el recorrido con el torso ligeramente inclinado y regresa al centro manteniendo el peso en el pie delantero.", "Sin equipo."],
  ["Zancada lateral (Side Lunge)", "Piernas y glúteos · Sin equipo", "lunge", "Paso amplio hacia un lado, flexiona esa cadera y rodilla enviando glúteo atrás mientras la otra pierna queda extendida; empuja para volver.", "Sin equipo."],
  ["Puente de glúteo en suelo", "Piernas y glúteos · Sin equipo", "bridge", "Tumbado boca arriba con rodillas flexionadas y pies apoyados, eleva la cadera apretando glúteos hasta alinear hombros, cadera y rodillas sin hiperextender lumbar.", "Sin equipo."],
  ["Puente de glúteo a una pierna", "Piernas y glúteos · Sin equipo", "bridge", "Igual al puente clásico pero con una pierna extendida o elevada; evita que la cadera caiga hacia el lado libre.", "Sin equipo."],
  ["Patada de glúteo en cuadrupedia", "Piernas y glúteos · Sin equipo", "bridge", "A cuatro apoyos, eleva una pierna flexionada o extendida hacia atrás apretando el glúteo sin arquear la zona lumbar.", "Sin equipo."],
  ["Abducción de cadera en cuadrupedia (Hydrant)", "Piernas y glúteos · Sin equipo", "raise", "Desde cuadrupedia con core firme, abre una pierna hacia el costado manteniendo el ángulo de la rodilla sin rotar el tronco.", "Sin equipo."],
  ["Sentadilla búlgara sin carga", "Piernas y glúteos · Sin equipo", "lunge", "Pie trasero elevado en un banco o silla; baja verticalmente flexionando la pierna delantera y sube empujando con el talón.", "Banco o silla."],
  ["Sentadilla con salto (Jump Squat)", "Piernas y glúteos · Sin equipo", "squat", "Realiza una sentadilla controlada y explota hacia arriba aterrizando suave con rodillas semiflexionadas para absorber el impacto.", "Sin equipo."],
  ["Elevación de talones de pie sin carga", "Piernas y glúteos · Sin equipo", "raise", "De pie al borde de un escalón o suelo, sube a puntas apretando gemelos arriba y baja lento estirando el tobillo.", "Sin equipo (o escalón)."],

  // 1. Piernas y Glúteos — Con equipo (13)
  ["Sentadilla con barra trasera (Barbell Back Squat)", "Piernas y glúteos · Con equipo", "squat", "Barra apoyada en trapecios/deltoides posteriores, pecho alto, baja rompiendo cadera y rodillas a la vez y sube manteniendo columna neutra.", "Barra y discos."],
  ["Sentadilla frontal con barra", "Piernas y glúteos · Con equipo", "squat", "Barra apoyada en el frente de los hombros con codos altos; exige mayor verticalidad del torso y énfasis en cuádriceps.", "Barra y discos."],
  ["Sentadilla goblet con mancuerna o kettlebell", "Piernas y glúteos · Con equipo", "squat", "Sostén el peso pegado al pecho con codos abajo; baja profundo manteniendo el torso erguido entre las rodillas.", "Mancuerna o kettlebell."],
  ["Sentadilla hack en máquina o con barra", "Piernas y glúteos · Con equipo", "squat", "Espalda guiada o barra por detrás de las piernas; baja controlando y empuja con toda la planta del pie.", "Máquina hack o barra."],
  ["Prensa de piernas", "Piernas y glúteos · Con equipo", "squat", "Pies al ancho de hombros en la plataforma, baja sin que se despeguen los glúteos del respaldo ni bloquees las rodillas arriba con violencia.", "Prensa de piernas."],
  ["Extensión de piernas en máquina", "Piernas y glúteos · Con equipo", "press", "Ajusta el rodillo sobre los tobillos, extiende las rodillas apretando cuádriceps arriba y baja despacio sin rebotar.", "Máquina de extensión de piernas."],
  ["Curl femoral tumbado en máquina", "Piernas y glúteos · Con equipo", "curl", "Cadera pegada al banco, flexiona las rodillas acercando los talones a los glúteos sin levantar la pelvis.", "Camilla / máquina de curl femoral."],
  ["Curl femoral sentado en máquina", "Piernas y glúteos · Con equipo", "curl", "Asegura el muslo con el rodillo superior, flexiona las rodillas con control y regresa despacio.", "Máquina de curl femoral sentado."],
  ["Peso muerto rumano con barra o mancuernas", "Piernas y glúteos · Con equipo", "hinge", "Rodillas con leve flexión fija, empuja la cadera atrás manteniendo la espalda neutra y el peso cerca de las piernas hasta sentir el estiramiento femoral.", "Barra o mancuernas."],
  ["Peso muerto convencional", "Piernas y glúteos · Con equipo", "hinge", "Barra sobre mediopié, agarre firme, espalda neutra y pecho proyectado; empuja el suelo con las piernas y bloquea cadera arriba.", "Barra y discos."],
  ["Hip thrust con barra o mancuerna", "Piernas y glúteos · Con equipo", "bridge", "Espalda alta apoyada en un banco, barra sobre la cadera con almohadilla; eleva la pelvis hasta extensión completa apretando glúteos y baja controlado.", "Banco, barra/mancuerna y almohadilla."],
  ["Abducción de cadera en máquina", "Piernas y glúteos · Con equipo", "raise", "Sentado con torso erguido y espalda apoyada, separa las piernas contra la resistencia sin balancear el tronco.", "Máquina de abducción."],
  ["Elevación de talones en máquina o con mancuerna", "Piernas y glúteos · Con equipo", "raise", "Sube al máximo en punta de pie con pausa de 1 segundo arriba y desciende lento en cada repetición.", "Máquina o mancuerna."],

  // 2. Pecho — Sin equipo (6)
  ["Flexión de brazos estándar (Push-up)", "Pecho · Sin equipo", "press", "Manos un poco más abiertas que los hombros, cuerpo en línea recta de cabeza a talones; baja hasta rozar el pecho y empuja sin abrir codos a 90°.", "Sin equipo."],
  ["Flexión con manos juntas (Diamond Push-up)", "Pecho · Sin equipo", "press", "Manos juntas formando un diamante bajo el pecho; enfatiza tríceps y porción interna del pectoral manteniendo el core firme.", "Sin equipo."],
  ["Flexión declinada (pies elevados)", "Pecho · Sin equipo", "press", "Pies sobre un banco o elevación, manos en el suelo; aumenta la carga sobre el pectoral superior y hombros frontales.", "Banco o elevación."],
  ["Flexión inclinada (manos elevadas)", "Pecho · Sin equipo", "press", "Manos apoyadas en un banco o superficie alta; facilita el movimiento y permite enfocar el recorrido inferior del pecho.", "Banco o superficie elevada."],
  ["Flexión arqueada (Archer Push-up)", "Pecho · Sin equipo", "lunge", "Desplaza el peso hacia un brazo mientras el otro se extiende hacia el lado, alternando lados con control.", "Sin equipo."],
  ["Isométrico en fondo de flexión", "Pecho · Sin equipo", "core", "Mantén la posición baja de la flexión a unos centímetros del suelo con codos flexionados y abdomen activado.", "Sin equipo."],

  // 2. Pecho — Con equipo (9)
  ["Press de banca plano con barra", "Pecho · Con equipo", "press", "Escápulas retraídas y apoyadas, agarre algo más ancho que hombros; baja la barra al tercio inferior del esternón y empuja hacia arriba.", "Banco plano, barra y discos."],
  ["Press inclinado con barra o mancuernas", "Pecho · Con equipo", "press", "Banco a 30°–45°; baja el peso hacia la parte superior del pecho y empuja en línea con los hombros sin elevar demasiado los hombros.", "Banco inclinado y barra o mancuernas."],
  ["Press declinado con barra o mancuernas", "Pecho · Con equipo", "press", "Banco en ligera declinación; enfatiza la zona inferior del pectoral manteniendo la cabeza y espalda estables.", "Banco declinado y barra o mancuernas."],
  ["Press plano con mancuernas", "Pecho · Con equipo", "press", "Mancuernas a los lados del pecho con ángulo de ~45° en los codos; baja estirando el pectoral y junta sin chocar violentamente las pesas arriba.", "Banco plano y mancuernas."],
  ["Aperturas con mancuernas en banco plano (Fly)", "Pecho · Con equipo", "raise", "Codos con ligera flexión fija, abre los brazos en arco hasta notar estiramiento en el pecho y ciérralos como abrazando un árbol.", "Banco plano y mancuernas."],
  ["Aperturas en polea alta o media (Crossover)", "Pecho · Con equipo", "raise", "Paso al frente para estabilidad, inclina levemente el torso y lleva las manos hacia adelante y abajo o al centro apretando el pecho.", "Polea doble."],
  ["Fondos en paralelas inclinados hacia adelante", "Pecho · Con equipo", "press", "Inclina el torso al frente y abre ligeramente los codos para cargar el pectoral inferior y medio sin forzar los hombros.", "Barras paralelas."],
  ["Press en máquina pectoral (Chest Press)", "Pecho · Con equipo", "press", "Ajusta el asiento para que las manijas queden a la altura del pecho medio; empuja extendiendo casi por completo y vuelve controlado.", "Máquina de press pectoral."],
  ["Peck deck / Contractora", "Pecho · Con equipo", "raise", "Ajusta el asiento y los brazos para alinear el codo con el hombro; junta las almohadillas apretando el pectoral y regresa lento.", "Máquina peck deck / contractora."],

  // 3. Espalda — Sin equipo (8)
  ["Superman en suelo", "Espalda · Sin equipo", "bridge", "Tumbado boca abajo, eleva simultáneamente pecho, brazos y piernas con control apretando glúteos y espalda baja sin forzar el cuello.", "Sin equipo."],
  ["Ángel en suelo (Reverse Snow Angel)", "Espalda · Sin equipo", "raise", "Boca abajo, desliza los brazos desde delante de la cabeza hasta la cadera manteniendo pecho y brazos ligeramente elevados.", "Sin equipo."],
  ["Dominadas pronas (Pull-up)", "Espalda · Sin equipo", "pull", "Colgado de una barra con agarre prono algo más ancho que hombros; tira llevando el pecho hacia la barra y deprime escápulas.", "Barra de dominadas."],
  ["Dominadas supinas (Chin-up)", "Espalda · Sin equipo", "pull", "Agarre supino al ancho de hombros; tira activando dorsal y bíceps manteniendo el cuerpo sin balanceos excesivos.", "Barra de dominadas."],
  ["Remo invertido en barra baja o mesa firme", "Espalda · Sin equipo", "pull", "Cuerpo alineado bajo la barra, tira del pecho hacia ella juntando escápulas y baja controlado.", "Barra baja o mesa firme."],
  ["Extensión lumbar en suelo (Bird-Dog)", "Espalda · Sin equipo", "core", "A cuatro apoyos, extiende brazo opuesto y pierna contraria sin rotar la cadera ni arquear la cintura.", "Sin equipo."],
  ["Retracción escapular colgado", "Espalda · Sin equipo", "pull", "Desde suspensión en barra, tira solo de los hombros hacia abajo y atrás sin doblar los codos para activar trapecio y dorsal.", "Barra de dominadas."],
  ["Remo con toalla anclada", "Espalda · Sin equipo", "pull", "Sujeta una toalla resistente anclada en punto fijo, inclínate atrás con cuerpo rígido y tira del pecho hacia las manos.", "Toalla resistente y punto de anclaje firme."],

  // 3. Espalda — Con equipo (12)
  ["Remo con barra inclinado (Bent-Over Row)", "Espalda · Con equipo", "pull", "Torso inclinado ~45°, espalda neutra, tira de la barra hacia el abdomen bajo/ombligo juntando escápulas y baja controlado.", "Barra y discos."],
  ["Remo con mancuerna a una mano", "Espalda · Con equipo", "pull", "Apoya una mano y rodilla en un banco, espalda neutra; tira de la mancuerna hacia la cadera sin girar el torso.", "Mancuerna y banco."],
  ["Remo en polea baja (Seated Cable Row)", "Espalda · Con equipo", "pull", "Torso erguido con leve flexión de rodillas, tira del agarre hacia el abdomen juntando escápulas y deja que los brazos se estiren sin perder postura.", "Polea baja y agarre."],
  ["Jalón al pecho en polea alta (Lat Pulldown)", "Espalda · Con equipo", "pull", "Sujeta la barra ancha, inclina levemente el torso atrás y tira de la barra hacia la parte alta del pecho llevando codos abajo.", "Polea alta y barra ancha."],
  ["Jalón con agarre neutro o estrecho", "Espalda · Con equipo", "pull", "Usa triángulo o barra estrecha; tira hacia el pecho manteniendo el pecho alto y evitando encoger los hombros.", "Polea alta y triángulo/barra estrecha."],
  ["Pullover en polea alta o con mancuerna", "Espalda · Con equipo", "pull", "Con brazos casi extendidos y core firme, lleva el peso desde arriba hacia los muslos/cadera enfocando el dorsal ancho.", "Polea alta o mancuerna."],
  ["Remo en máquina con apoyo al pecho (Chest-Supported Row)", "Espalda · Con equipo", "pull", "Pecho apoyado en la almohadilla para eliminar impulso; tira hacia atrás juntando escápulas y vuelve lento.", "Máquina de remo con apoyo al pecho."],
  ["Remo en T (T-Bar Row)", "Espalda · Con equipo", "pull", "Cadera atrás, espalda neutra y agarre firme; tira del peso hacia el pecho/abdomen manteniendo los codos cerca del cuerpo.", "Remo en T / barra anclada."],
  ["Encogimientos de hombros con barra o mancuernas", "Espalda · Con equipo", "raise", "Eleva los hombros directamente hacia las orejas para trabajar el trapecio superior, haz pausa arriba y baja sin rodar hombros.", "Barra o mancuernas."],
  ["Pájaros con mancuernas inclinado (Rear Delt Fly)", "Espalda · Con equipo", "raise", "Torso inclinado hacia adelante con espalda neutra, abre los brazos hacia los lados con codo levemente flexionado enfocando deltoide posterior.", "Mancuernas."],
  ["Face pull en polea", "Espalda · Con equipo", "pull", "Polea a la altura del pecho/rostro con cuerda; tira hacia la cara separando las manos y rotando externamente los hombros.", "Polea y cuerda."],
  ["Hiperextensiones en banco romano", "Espalda · Con equipo", "hinge", "Cadera apoyada en el cojín, baja el torso con control y sube hasta alinear el cuerpo con glúteos y espalda baja firmes.", "Banco romano."],

  // 4. Hombros — Sin equipo (4)
  ["Flexión en pica (Pike Push-up)", "Hombros · Sin equipo", "press", "Cadera alta en forma de \"V\" invertida; baja la coronilla hacia el suelo flexionando codos y empuja arriba enfocando hombros.", "Sin equipo."],
  ["Flexión vertical contra pared (Handstand Push-up)", "Hombros · Sin equipo", "press", "Con apoyo de pies en la pared y core tenso, baja controlando el recorrido y empuja arriba sin arquear en exceso la lumbar.", "Pared."],
  ["Elevaciones laterales sin peso (tempo/isométrico)", "Hombros · Sin equipo", "raise", "Brazos a los costados, eleva hasta la altura del hombro con tensión constante y ritmo lento para generar fatiga metabólica.", "Sin equipo."],
  ["Círculos y rotaciones de hombro con tensión", "Hombros · Sin equipo", "raise", "Con brazos extendidos y firmeza escapular, realiza círculos cortos y controlados para activar deltoides y estabilizadores.", "Sin equipo."],

  // 4. Hombros — Con equipo (8)
  ["Press militar de pie con barra (Overhead Press)", "Hombros · Con equipo", "press", "Barra en clavículas, glúteos y abdomen firmes; presiona verticalmente pasando la cabeza por delante al bloquear arriba.", "Barra y discos."],
  ["Press de hombros sentado con mancuernas", "Hombros · Con equipo", "press", "Respaldo casi vertical, mancuernas a la altura de las orejas; empuja hacia arriba sin chocarlas y baja con control.", "Banco con respaldo y mancuernas."],
  ["Press en máquina de hombros", "Hombros · Con equipo", "press", "Ajusta el asiento para que los agarres queden a la altura de los hombros; sube sin bloquear bruscamente y baja lento.", "Máquina de press de hombros."],
  ["Elevaciones laterales con mancuernas", "Hombros · Con equipo", "raise", "Leve inclinación del torso y codo suavemente flexionado; sube hasta la altura del hombro sin balancear el cuerpo.", "Mancuernas."],
  ["Elevaciones laterales en polea", "Hombros · Con equipo", "raise", "Polea baja a un lado, tira del cable hacia afuera hasta la altura del hombro manteniendo tensión constante en todo el rango.", "Polea baja."],
  ["Elevaciones frontales con mancuerna, disco o barra", "Hombros · Con equipo", "raise", "Eleva el peso al frente hasta la altura de los hombros con el torso estable y baja despacio.", "Mancuerna, disco o barra."],
  ["Remo al mentón con barra o polea", "Hombros · Con equipo", "pull", "Tira del agarre hacia arriba manteniendo el peso cerca del cuerpo y los codos por encima de las manos sin forzar muñecas.", "Barra o polea."],
  ["Press Arnold con mancuernas", "Hombros · Con equipo", "press", "Comienza con palmas hacia ti frente al pecho, rota las muñecas hacia afuera mientras subes hasta terminar en press por encima de la cabeza.", "Mancuernas."],

  // 5. Brazos: Bíceps y Tríceps — Sin equipo (5)
  ["Fondos entre bancos (Bench Dips)", "Brazos: Bíceps y Tríceps · Sin equipo", "press", "Manos en el borde de un banco o silla y pies apoyados en el suelo o en otro banco; baja flexionando codos hasta ~90° sin adelantar en exceso los hombros.", "Bancos o sillas firmes."],
  ["Extensión de tríceps en suelo (Floor Skullcrusher sin carga/isométrico)", "Brazos: Bíceps y Tríceps · Sin equipo", "press", "Apoya antebrazos y codos en el suelo y mantén tensión o presiona isométricamente para activar tríceps.", "Sin equipo."],
  ["Curl de bíceps isométrico en puerta o marco", "Brazos: Bíceps y Tríceps · Sin equipo", "curl", "Sujeta un punto firme con codo a 90° y tira aplicando fuerza constante sin mover el hombro.", "Puerta o marco firme."],
  ["Flexión cerrada de tríceps en suelo", "Brazos: Bíceps y Tríceps · Sin equipo", "press", "Codos pegados a las costillas durante todo el descenso y ascenso para concentrar el esfuerzo en los tríceps.", "Sin equipo."],
  ["Chin-up isométrico arriba", "Brazos: Bíceps y Tríceps · Sin equipo", "curl", "Mantén la barbilla por encima de la barra con codos flexionados y dorsales/bíceps contraídos.", "Barra de dominadas."],

  // 5. Brazos: Bíceps y Tríceps — Con equipo (9)
  ["Curl de bíceps con barra recta o EZ", "Brazos: Bíceps y Tríceps · Con equipo", "curl", "Codos fijos a los costados, sube la barra flexionando los codos sin balancear el torso y baja controlado hasta extender casi del todo.", "Barra recta o barra EZ."],
  ["Curl alterno con mancuernas", "Brazos: Bíceps y Tríceps · Con equipo", "curl", "Sube una mancuerna supinando la muñeca (girando la palma hacia arriba) y baja controlando antes de alternar.", "Mancuernas."],
  ["Curl martillo con mancuernas", "Brazos: Bíceps y Tríceps · Con equipo", "curl", "Palmas enfrentadas (agarre neutro) durante todo el movimiento; trabaja braquial, bíceps y antebrazo.", "Mancuernas."],
  ["Curl en banco Scott / Predicador", "Brazos: Bíceps y Tríceps · Con equipo", "curl", "Apoya la parte posterior del brazo en el atril, baja sin soltar la tensión abajo y sube sin despegar el codo.", "Banco Scott y barra o mancuerna."],
  ["Curl en polea baja", "Brazos: Bíceps y Tríceps · Con equipo", "curl", "Agarre de barra o cuerda desde polea baja, mantén los codos pegados al cuerpo y sube concentrando el bíceps.", "Polea baja y barra o cuerda."],
  ["Extensión de tríceps en polea alta (Pushdown)", "Brazos: Bíceps y Tríceps · Con equipo", "press", "Codos fijos a los lados del torso, extiende los antebrazos hacia abajo y vuelve sin que los codos se vayan adelante.", "Polea alta y barra o cuerda."],
  ["Press francés (Skullcrusher) con barra EZ o mancuernas", "Brazos: Bíceps y Tríceps · Con equipo", "press", "Tumbado en banco, baja el peso hacia la frente o detrás de la cabeza manteniendo los codos estables y extiende arriba.", "Banco y barra EZ o mancuernas."],
  ["Copa / Extensión de tríceps por encima de la cabeza", "Brazos: Bíceps y Tríceps · Con equipo", "press", "Con mancuerna o polea, baja el peso detrás de la cabeza estirando la cabeza larga del tríceps y extiende arriba.", "Mancuerna o polea."],
  ["Patada de tríceps con mancuerna", "Brazos: Bíceps y Tríceps · Con equipo", "press", "Torso inclinado y codo fijado alto paralelo al costado; extiende el antebrazo hacia atrás apretando el tríceps.", "Mancuerna."],

  // 6. Core / Abdomen y Zona Media — Sin equipo (8)
  ["Plancha frontal (Plank)", "Core / Abdomen y Zona Media · Sin equipo", "core", "Apoyo en antebrazos y puntas de pies (o rodillas); mantén cuerpo alineado apretando glúteos y abdomen sin dejar caer la cadera.", "Sin equipo."],
  ["Plancha lateral (Side Plank)", "Core / Abdomen y Zona Media · Sin equipo", "core", "Apoyo en un antebrazo y borde externo del pie; eleva la cadera formando una línea recta y evita que el tronco rote.", "Sin equipo."],
  ["Crunch abdominal en suelo", "Core / Abdomen y Zona Media · Sin equipo", "core", "Lumbares pegadas al suelo, manos suaves tras la cabeza o en el pecho; eleva los hombros flexionando la columna sin tirar del cuello.", "Sin equipo."],
  ["Elevación de piernas tumbado (Leg Raise)", "Core / Abdomen y Zona Media · Sin equipo", "bridge", "Boca arriba con zona baja pegada al suelo, sube las piernas juntas y controladas hasta ~90° y bájalas sin arquear la lumbar.", "Sin equipo."],
  ["Dead Bug", "Core / Abdomen y Zona Media · Sin equipo", "core", "Boca arriba con brazos arriba y rodillas a 90°; baja lentamente brazo y pierna opuestos manteniendo la espalda baja en contacto con el suelo.", "Sin equipo."],
  ["Mountain Climbers", "Core / Abdomen y Zona Media · Sin equipo", "lunge", "En posición de plancha alta, lleva las rodillas alternadamente hacia el pecho manteniendo cadera baja y ritmo controlado.", "Sin equipo."],
  ["Hollow Body Hold", "Core / Abdomen y Zona Media · Sin equipo", "core", "Boca arriba, despega hombros y piernas ligeramente del suelo manteniendo la zona lumbar pegada y el abdomen en tensión constante.", "Sin equipo."],
  ["Bicicleta abdominal (Bicycle Crunch)", "Core / Abdomen y Zona Media · Sin equipo", "core", "Lleva codo hacia rodilla contraria extendiendo la otra pierna con movimiento fluido y controlado, sin jalar el cuello.", "Sin equipo."],

  // 6. Core / Abdomen y Zona Media — Con equipo (6)
  ["Rueda abdominal (Ab Wheel Rollout)", "Core / Abdomen y Zona Media · Con equipo", "core", "Desde rodillas o pies, rueda hacia adelante manteniendo abdomen y glúteos firmes sin que la lumbar se hunda, y vuelve tirando con el core.", "Rueda abdominal."],
  ["Crunch en polea alta", "Core / Abdomen y Zona Media · Con equipo", "core", "De rodillas frente a polea alta con cuerda, flexiona el torso hacia abajo usando el abdomen y no la cadera.", "Polea alta y cuerda."],
  ["Elevación de piernas colgado (Hanging Leg Raise)", "Core / Abdomen y Zona Media · Con equipo", "bridge", "Colgado de barra sin balanceos, sube las rodillas o piernas rectas activando el abdomen inferior y baja controlado.", "Barra fija."],
  ["Pallof Press en polea o banda", "Core / Abdomen y Zona Media · Con equipo", "press", "De pie de lado al anclaje, empuja las manos al frente y resiste la rotación del torso manteniendo la cintura firme.", "Polea o banda elástica."],
  ["Ruso / Giro con balón medicinal o disco", "Core / Abdomen y Zona Media · Con equipo", "core", "Ligeramente inclinado atrás con pies elevados o apoyados, rota el torso de lado a lado con control desde el core.", "Balón medicinal o disco."],
  ["Plancha con arrastre de pesa (Plank Pull-Through)", "Core / Abdomen y Zona Media · Con equipo", "core", "En plancha alta con pies algo separados, pasa una mancuerna de un lado a otro por debajo del pecho sin que bascule la cadera.", "Mancuerna."]
];

function renderSimpleIllustration(pattern) {
  const icons = {
    squat: `<svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
      <line x1="10" y1="54" x2="54" y2="54" stroke="#64748b" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="32" cy="17" r="5" fill="#08bce9"/>
      <path d="M32 22 L32 35 L22 44 L22 53 M32 35 L42 44 L42 53" fill="none" stroke="#ff572d" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="32" y1="25" x2="45" y2="29" stroke="#08bce9" stroke-width="3.2" stroke-linecap="round"/>
    </svg>`,
    lunge: `<svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
      <line x1="8" y1="54" x2="56" y2="54" stroke="#64748b" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="30" cy="16" r="5" fill="#08bce9"/>
      <path d="M30 21 L30 34 L43 43 L43 53 M30 34 L17 44 L15 53" fill="none" stroke="#ff572d" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    bridge: `<svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
      <line x1="8" y1="52" x2="56" y2="52" stroke="#64748b" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="17" cy="46" r="4.5" fill="#08bce9"/>
      <path d="M21 47 L36 33 L46 51" fill="none" stroke="#ff572d" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    hinge: `<svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
      <line x1="10" y1="54" x2="54" y2="54" stroke="#64748b" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="35" y1="33" x2="35" y2="53" stroke="#08bce9" stroke-width="3.5" stroke-linecap="round"/>
      <line x1="35" y1="33" x2="21" y2="21" stroke="#ff572d" stroke-width="3.6" stroke-linecap="round"/>
      <circle cx="19" cy="19" r="4.5" fill="#08bce9"/>
      <line x1="21" y1="23" x2="21" y2="43" stroke="#08bce9" stroke-width="3" stroke-linecap="round"/>
    </svg>`,
    press: `<svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
      <circle cx="32" cy="21" r="5" fill="#08bce9"/>
      <rect x="26" y="27" width="12" height="17" rx="4" fill="#ff572d"/>
      <path d="M26 29 L17 21 L17 12 M38 29 L47 21 L47 12" fill="none" stroke="#08bce9" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    pull: `<svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
      <line x1="14" y1="12" x2="50" y2="12" stroke="#64748b" stroke-width="3" stroke-linecap="round"/>
      <circle cx="32" cy="27" r="4.5" fill="#08bce9"/>
      <rect x="27" y="33" width="10" height="16" rx="4" fill="#ff572d"/>
      <path d="M27 35 L21 23 L21 13 M37 35 L43 23 L43 13" fill="none" stroke="#08bce9" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    raise: `<svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
      <circle cx="32" cy="20" r="5" fill="#08bce9"/>
      <rect x="27" y="26" width="10" height="18" rx="4" fill="#ff572d"/>
      <line x1="27" y1="28" x2="12" y2="28" stroke="#08bce9" stroke-width="3.5" stroke-linecap="round"/>
      <line x1="37" y1="28" x2="52" y2="28" stroke="#08bce9" stroke-width="3.5" stroke-linecap="round"/>
    </svg>`,
    curl: `<svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
      <circle cx="32" cy="18" r="5" fill="#08bce9"/>
      <rect x="26" y="24" width="12" height="20" rx="4" fill="#ff572d"/>
      <line x1="38" y1="27" x2="43" y2="41" stroke="#08bce9" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="43" cy="42" r="3" fill="#ff572d"/>
    </svg>`,
    core: `<svg viewBox="0 0 64 64" width="60" height="60" aria-hidden="true">
      <line x1="8" y1="49" x2="56" y2="49" stroke="#64748b" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="16" cy="38" r="4.5" fill="#08bce9"/>
      <line x1="20" y1="40" x2="45" y2="40" stroke="#ff572d" stroke-width="4.4" stroke-linecap="round"/>
      <line x1="22" y1="40" x2="22" y2="48" stroke="#08bce9" stroke-width="3" stroke-linecap="round"/>
      <line x1="45" y1="40" x2="49" y2="48" stroke="#08bce9" stroke-width="3" stroke-linecap="round"/>
    </svg>`
  };
  return icons[pattern] || icons.squat;
}

function getBodyPartLabel(zoneText) {
  const low = (zoneText || "").toLowerCase();
  if (low.includes("piernas")) return "Piernas y glúteos";
  if (low.includes("pecho")) return "Pecho";
  if (low.includes("espalda")) return "Espalda";
  if (low.includes("hombros")) return "Hombros";
  if (low.includes("brazos")) return "Brazos";
  if (low.includes("core")) return "Core";
  return zoneText || "General";
}

function getEquipmentTag(zoneText) {
  return (zoneText || "").toLowerCase().includes("sin equipo") ? "Sin equipo" : "Con equipo";
}

function renderExercises() {
  const q = ($("exerciseSearch")?.value || "").trim().toLowerCase();
  const bodyFilter = $("bodyPartFilter")?.value || "all";
  const eqFilter = $("equipmentFilter")?.value || "all";

  const items = exercises
    .map((e, idx) => ({ e, idx }))
    .filter(({ e }) => {
      const zonePart = getBodyPartLabel(e[1]);
      const eqPart = getEquipmentTag(e[1]);
      if (bodyFilter !== "all" && zonePart !== bodyFilter) return false;
      if (eqFilter !== "all" && eqPart !== eqFilter) return false;
      if (q) {
        const hay = `${e[0]} ${e[1]} ${e[3]} ${e[4]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

  if ($("exerciseCount")) {
    $("exerciseCount").textContent = `Mostrando ${items.length} de ${exercises.length} ejercicios · Tocá una tarjeta para desplegar la técnica`;
  }

  if (!items.length) {
    $("exerciseList").innerHTML = '<p class="muted">No se encontraron ejercicios con esos filtros.</p>';
    return;
  }

  $("exerciseList").innerHTML = items.map(({ e, idx }) => {
    const isOpen = openAccordions.has(idx);
    const zoneTag = getBodyPartLabel(e[1]);
    const eqTag = getEquipmentTag(e[1]);
    return `
      <article class="exercise-card ${isOpen ? "open" : ""}" data-ex-idx="${idx}">
        <button type="button" class="exercise-trigger" aria-expanded="${isOpen}">
          <div class="exercise-thumb">${renderSimpleIllustration(e[2])}</div>
          <div class="exercise-head-info">
            <h3>${safe(e[0])}</h3>
            <div class="exercise-badges">
              <span class="badge-tag">${safe(zoneTag)}</span>
              <span class="badge-tag">${safe(eqTag)}</span>
            </div>
          </div>
          <span class="accordion-chevron" aria-hidden="true">⌄</span>
        </button>
        <div class="exercise-accordion-body">
          <p>${safe(e[3])}</p>
          <div class="eq-line"><b>Equipo:</b> ${safe(e[4])}</div>
        </div>
      </article>
    `;
  }).join("");

  $("exerciseList").querySelectorAll(".exercise-trigger").forEach(btn => {
    btn.onclick = () => {
      const card = btn.closest(".exercise-card");
      const idx = +card.dataset.exIdx;
      if (openAccordions.has(idx)) openAccordions.delete(idx);
      else openAccordions.add(idx);
      card.classList.toggle("open");
      btn.setAttribute("aria-expanded", card.classList.contains("open"));
    };
  });
}

function renderProgress() {
  const n = data.sessions.length;
  const mins = data.sessions.reduce((a, s) => a + (s.seconds || 0), 0);
  $("totalSessions").textContent = n;
  $("totalMinutes").textContent = Math.round(mins / 60);
  $("totalBlocks").textContent = data.sessions.reduce((a, s) => a + (s.blocks?.length || 0), 0);

  const weeks = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i) * 7);
    const start = new Date(d);
    start.setDate(start.getDate() - 6);
    return data.sessions.filter(s => new Date(s.date) >= start && new Date(s.date) <= d).length;
  });
  const max = Math.max(1, ...weeks);
  $("progressChart").innerHTML = weeks.map((v, i) =>
    `<div class="bar" style="height:${Math.max(5, v / max * 100)}%"><span>${i === 6 ? "Hoy" : `S-${6 - i}`}</span></div>`
  ).join("");

  $("records").innerHTML = data.records.map((r, i) =>
    `<div class="list-item"><span><b>${safe(r.name)}</b><br><small>${safe(r.value)}</small></span><button type="button" data-del-record="${i}">×</button></div>`
  ).join("") || '<p class="muted">Todavía no hay récords guardados.</p>';
  $("records").querySelectorAll("[data-del-record]").forEach(b => {
    b.onclick = () => { data.records.splice(+b.dataset.delRecord, 1); persist(); renderProgress(); };
  });

  $("history").innerHTML = [...data.sessions].reverse().map(s => {
    const detail = (s.blocks || []).map(summarizeBlock).join(" · ");
    return `<div class="list-item"><span><b>${new Date(s.date).toLocaleString("es-AR")}</b><br><small>${Math.round((s.seconds || 0) / 60)} min · ${(s.blocks || []).length} bloques · ${safe(s.notes || "Sin notas")}</small>${detail ? `<br><small class="hist-detail">${safe(detail)}</small>` : ""}</span></div>`;
  }).join("") || '<p class="muted">Tu historial aparecerá acá cuando guardes tu primera sesión.</p>';
}

function renderHabits() {
  const today = dateKey();
  $("habitList").innerHTML = data.habits.map((h, i) =>
    `<div class="list-item"><label class="check-row"><input type="checkbox" data-habit="${i}" ${(h.done || []).includes(today) ? "checked" : ""}><span><b>${safe(h.name)}</b><br><small>Racha: ${habitStreak(h)} días</small></span></label><button type="button" data-del-habit="${i}">×</button></div>`
  ).join("") || '<p class="muted">Agregá un hábito para empezar.</p>';

  $("goalList").innerHTML = data.goals.map((g, i) =>
    `<div class="list-item"><label class="check-row"><input type="checkbox" data-goal="${i}" ${g.done ? "checked" : ""}><span>${safe(g.name)}</span></label><button type="button" data-del-goal="${i}">×</button></div>`
  ).join("") || '<p class="muted">Todavía no hay metas. Definí una que te motive.</p>';

  $("habitList").querySelectorAll("[data-habit]").forEach(x => {
    x.onchange = () => {
      let h = data.habits[+x.dataset.habit];
      h.done = h.done || [];
      h.done = x.checked ? [...new Set([...h.done, today])] : h.done.filter(d => d !== today);
      persist();
      renderHabits();
      renderHome();
    };
  });
  $("habitList").querySelectorAll("[data-del-habit]").forEach(x => {
    x.onclick = () => { data.habits.splice(+x.dataset.delHabit, 1); persist(); renderHabits(); };
  });
  $("goalList").querySelectorAll("[data-goal]").forEach(x => {
    x.onchange = () => { data.goals[+x.dataset.goal].done = x.checked; persist(); };
  });
  $("goalList").querySelectorAll("[data-del-goal]").forEach(x => {
    x.onclick = () => { data.goals.splice(+x.dataset.delGoal, 1); persist(); renderHabits(); };
  });
}

function habitStreak(h) {
  let n = 0, d = new Date();
  for (let i = 0; i < 365; i++) {
    if ((h.done || []).includes(dateKey(d))) n++;
    else break;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

function updateTimer() {
  const h = String(Math.floor(timerSeconds / 3600)).padStart(2, "0");
  const m = String(Math.floor(timerSeconds % 3600 / 60)).padStart(2, "0");
  const s = String(timerSeconds % 60).padStart(2, "0");
  $("timer").textContent = `${h}:${m}:${s}`;
}

$("loginTab").onclick = () => setAuthMode("login");
$("signupTab").onclick = () => setAuthMode("signup");

function setAuthMode(m) {
  authMode = m;
  $("loginTab").classList.toggle("active", m === "login");
  $("signupTab").classList.toggle("active", m === "signup");
  $("authSubmit").textContent = m === "login" ? "Entrar" : "Crear cuenta";
  $("password").autocomplete = m === "login" ? "current-password" : "new-password";
  $("authMessage").textContent = "";
}

$("authForm").onsubmit = async e => {
  e.preventDefault();
  if (!supabaseReady) {
    $("authMessage").textContent = "Servicio de sincronización no disponible en este momento.";
    return;
  }
  const email = $("email").value.trim(), password = $("password").value;
  const res = authMode === "signup"
    ? await db.auth.signUp({ email, password })
    : await db.auth.signInWithPassword({ email, password });
  if (res.error) { $("authMessage").textContent = res.error.message; return; }
  if (authMode === "signup" && !res.data.session) {
    $("authMessage").textContent = "Cuenta creada. Revisá tu correo para confirmar el registro.";
    return;
  }
  currentUser = res.data.user;
  try { await loadData(); showApp(); }
  catch (err) { $("authMessage").textContent = "No se pudieron cargar tus datos: " + err.message; }
};

function openSettingsMenu(anchorBtn) {
  const menu = $("settingsMenu");
  const isOpen = !menu.classList.contains("hidden");
  if (isOpen) {
    menu.classList.add("hidden");
    return;
  }
  if (anchorBtn) {
    const rect = anchorBtn.getBoundingClientRect();
    menu.style.top = `${Math.round(rect.bottom + 8)}px`;
    const rightOffset = Math.max(16, Math.round(window.innerWidth - rect.right));
    menu.style.right = `${rightOffset}px`;
  }
  menu.classList.remove("hidden");
}

$("settingsToggle").onclick = e => {
  e.stopPropagation();
  openSettingsMenu(e.currentTarget);
};
if ($("homeSettingsBtn")) {
  $("homeSettingsBtn").onclick = e => {
    e.stopPropagation();
    openSettingsMenu(e.currentTarget);
  };
}
document.addEventListener("click", e => {
  const menu = $("settingsMenu");
  if (!menu.classList.contains("hidden") && !menu.contains(e.target)) {
    menu.classList.add("hidden");
  }
});

$("settingsMenu").onclick = async e => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const a = btn.dataset.action;
  if (a === "theme") {
    toggleTheme();
    return;
  }
  if (a === "logout") {
    if (db) await db.auth.signOut();
    currentUser = null;
    $("settingsMenu").classList.add("hidden");
    $("appView").classList.add("hidden");
    $("authView").classList.remove("hidden");
    toast("Sesión cerrada");
    return;
  }
  if (a === "sync") toast("Sincronización en la nube activa");
  if (a === "profile") toast(currentUser?.email || "Usuario activo");
  $("settingsMenu").classList.add("hidden");
};

document.querySelectorAll("[data-page]").forEach(b => b.addEventListener("click", () => showPage(b.dataset.page)));

$("addBlock").onclick = () => {
  const num = (data.blocks?.length || 0) + 1;
  data.blocks.push({ name: `Bloque ${num}`, sets: 3, exercises: [{ name: "", reps: "10" }] });
  renderBlocks();
  persist();
};

$("presetWarmup").onclick = () => {
  $("intWorkSec").value = 30;
  $("intRestSec").value = 10;
  $("intRounds").value = 6;
  resetIntervalTimer();
  toast("Preset de calentamiento cargado");
};
$("presetStretch").onclick = () => {
  $("intWorkSec").value = 35;
  $("intRestSec").value = 5;
  $("intRounds").value = 5;
  resetIntervalTimer();
  toast("Preset de estiramiento cargado");
};
["intWorkSec", "intRestSec", "intRounds"].forEach(id => {
  $(id).onchange = () => { if (!intRunning) resetIntervalTimer(); };
});
$("intStart").onclick = startIntervalTimer;
$("intPause").onclick = () => { intRunning = false; clearInterval(intHandle); intHandle = null; };
$("intReset").onclick = resetIntervalTimer;
$("intVolume").oninput = () => {
  $("intVolLabel").textContent = `${$("intVolume").value}%`;
};
$("intTestSound").onclick = () => {
  alertPhaseChange("switch");
};

$("timerStart").onclick = () => {
  if (timerRunning) return;
  timerRunning = true;
  timerHandle = setInterval(() => { timerSeconds++; updateTimer(); }, 1000);
};
$("timerPause").onclick = () => { timerRunning = false; clearInterval(timerHandle); };
$("timerReset").onclick = () => { timerRunning = false; clearInterval(timerHandle); timerSeconds = 0; updateTimer(); };

$("saveSession").onclick = async () => {
  if (!data.blocks.length && !$("sessionNotes").value.trim()) {
    toast("Agregá un bloque o una nota antes de guardar.");
    return;
  }
  data.sessions.push({
    date: new Date().toISOString(),
    seconds: timerSeconds,
    blocks: JSON.parse(JSON.stringify(data.blocks)),
    notes: $("sessionNotes").value
  });
  data.calendar[dateKey()] = "done";
  await persist();
  timerRunning = false;
  clearInterval(timerHandle);
  timerSeconds = 0;
  updateTimer();
  data.blocks = [];
  $("sessionNotes").value = "";
  renderAll();
  $("trainMessage").textContent = "Entrenamiento guardado y sincronizado.";
};

$("saveRoutine").onclick = () => { persist(); toast("Rutina guardada"); };
$("prevMonth").onclick = () => { calendarDate.setMonth(calendarDate.getMonth() - 1); renderCalendar(); };
$("nextMonth").onclick = () => { calendarDate.setMonth(calendarDate.getMonth() + 1); renderCalendar(); };
$("exerciseSearch").oninput = renderExercises;
$("bodyPartFilter").onchange = renderExercises;
$("equipmentFilter").onchange = renderExercises;

$("addRecord").onclick = () => {
  const n = $("recordName").value.trim(), v = $("recordValue").value.trim();
  if (!n || !v) return;
  data.records.push({ name: n, value: v });
  $("recordName").value = "";
  $("recordValue").value = "";
  persist();
  renderProgress();
};
$("addHabit").onclick = () => {
  const n = $("habitName").value.trim();
  if (!n) return;
  data.habits.push({ name: n, done: [] });
  $("habitName").value = "";
  persist();
  renderHabits();
  renderHome();
};
$("addGoal").onclick = () => {
  const n = $("goalName").value.trim();
  if (!n) return;
  data.goals.push({ name: n, done: false });
  $("goalName").value = "";
  persist();
  renderHabits();
};

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.protocol === "http:")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(console.warn));
}

if (supabaseReady) {
  db.auth.getSession().then(async ({ data: s }) => {
    if (s.session) {
      currentUser = s.session.user;
      try { await loadData(); showApp(); }
      catch (e) { console.error(e); }
    }
  });
  db.auth.onAuthStateChange(async (event, s) => {
    if (event === "SIGNED_IN" && s && !currentUser) {
      currentUser = s.user;
      try { await loadData(); showApp(); }
      catch (e) { console.error(e); }
    }
  });
}

applyTheme(getSavedTheme());
resetIntervalTimer();
renderExercises();