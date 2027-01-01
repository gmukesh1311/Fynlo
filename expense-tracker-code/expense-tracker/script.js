"use strict";

/* ========== 1. DATA ==========
   One expense looks like this (money is stored in paise, so ₹120.50 = 12050):
   { id: "x1", paise: 12050, category: "food", date: "2026-12-29", note: "Lunch" } */

const CATEGORIES = {
  food:      "Food",
  transport: "Transport",
  bills:     "Rent and bills",
  shopping:  "Shopping",
  health:    "Health",
  education: "Education",
  fun:       "Entertainment",
  other:     "Other",
};
const STORAGE_KEY = "expense-tracker-v1";

let expenses = [];        // every expense, all months
let budget = 0;           // monthly budget in paise, 0 = not set
let isSample = false;     // true while the demo data is showing
let month = todayText().slice(0, 7);   // the month on screen, "2026-12"
let day = "";              // "2026-12-04" while the list shows a single day, or ""
let editingId = null;     // id of the expense being edited, or null
let undoAction = null;    // function that reverses the last delete


/* ========== 2. SMALL HELPERS ========== */

function $(id) { return document.getElementById(id); }

function todayText() {
  const d = new Date();
  return dateText(d.getFullYear(), d.getMonth(), d.getDate());
}
function dateText(year, monthIndex, day) {
  const two = n => String(n).padStart(2, "0");
  return `${year}-${two(monthIndex + 1)}-${two(day)}`;
}
// shiftMonth("2026-12", 1) gives "2027-01"
function shiftMonth(text, by) {
  const [y, m] = text.split("-").map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return dateText(d.getFullYear(), d.getMonth(), 1).slice(0, 7);
}
function formatMonth(text, style = "long") {
  const [y, m] = text.split("-").map(Number);
  const options = style === "long" ? { month: "long", year: "numeric" } : { month: "short" };
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", options);
}
function rupees(paise) {
  return (paise / 100).toLocaleString("en-IN", {
    style: "currency", currency: "INR",
    minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2,
  });
}
function sum(list) { return list.reduce((total, e) => total + e.paise, 0); }
function plural(n, word) { return `${n} ${word}${n === 1 ? "" : "s"}`; }
function dayName(date) { return `${Number(date.slice(8))} ${formatMonth(date.slice(0, 7)).split(" ")[0]}`; }
function inMonth(text) { return expenses.filter(e => e.date.startsWith(text)); }
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

// Typed text must never be treated as HTML (this prevents XSS attacks)
function escapeHtml(text) {
  const codes = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(text).replace(/[&<>"']/g, c => codes[c]);
}


/* ========== 3. SAVE AND LOAD (localStorage) ========== */

function save() {
  if (isSample) return;                 // never store the demo data
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ expenses, budget }));
  } catch {
    showToast("Could not save in this browser. Download a backup.");
  }
}

function load() {
  let saved = null;
  try { saved = readBackup(localStorage.getItem(STORAGE_KEY)); } catch { /* nothing usable saved */ }
  if (saved) {
    ({ expenses, budget } = saved);
  } else {
    expenses = makeSample();
    budget = 2000000;
    isSample = true;
  }
}

// Turns JSON text into clean data, or throws an error if it is not ours
function readBackup(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data.expenses)) throw new Error("Not a backup file");
  const good = e => e && Number.isSafeInteger(e.paise) && e.paise > 0 &&
    Object.hasOwn(CATEGORIES, e.category) && isRealDate(e.date);
  if (!data.expenses.every(good)) throw new Error("Damaged backup file");
  return {
    expenses: data.expenses.map(e => ({
      id: newId(), paise: e.paise, category: e.category, date: e.date,
      note: String(e.note ?? "").slice(0, 80),
    })),
    budget: Number.isSafeInteger(data.budget) && data.budget > 0 ? data.budget : 0,
  };
}
function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [y, m, d] = text.split("-").map(Number);
  return dateText(y, new Date(y, m - 1, d).getMonth(), new Date(y, m - 1, d).getDate()) === text;
}

function makeSample() {
  const rows = [   // day, category, rupees, note
    [1, "bills", 6500, "Hostel rent"],      [2, "transport", 1000, "Metro card top-up"],
    [3, "food", 1850, "Groceries"],         [5, "bills", 349, "Mobile recharge"],
    [7, "food", 420, "Dinner with friends"],[9, "education", 799, "Online course"],
    [11, "shopping", 1299, "T-shirts"],     [13, "health", 560, "Pharmacy"],
    [15, "food", 1640, "Groceries"],        [17, "fun", 380, "Movie ticket"],
    [19, "transport", 640, "Auto rides"],   [21, "other", 500, "Birthday gift"],
    [23, "food", 730, "Lunches"],           [25, "education", 450, "Printing and books"],
    [27, "fun", 199, "Music subscription"],
  ];
  const change = [1, 0.86, 1.12, 0.94, 1.2, 0.8];   // makes the months differ
  const result = [];
  change.forEach((factor, back) => {
    const m = shiftMonth(month, -back);
    for (const [day, category, amount, note] of rows) {
      const date = `${m}-${String(day).padStart(2, "0")}`;
      if (date > todayText()) continue;
      const value = category === "bills" ? amount : Math.round(amount * factor);
      result.push({ id: newId(), paise: value * 100, category, date, note });
    }
  });
  return result;
}


/* ========== 4. DRAW THE PAGE ==========
   Any change to the data calls render(), which redraws everything from it. */

function render() {
  const list = inMonth(month);
  if (!day.startsWith(month)) day = "";   // a chosen day belongs to one month
  $("monthName").textContent = formatMonth(month);
  $("nextMonth").disabled = month >= todayText().slice(0, 7);
  $("sampleNote").hidden = !isSample;
  renderSummary(list);
  renderPie(list);
  renderBars();
  renderHeatmap();
  renderList(list);
  markSelection();
  renderGlow(list);
}

// The glow behind the page grows from cool (0) to hot (1) as the budget is used.
// With no budget set, it compares this month with your most expensive month.
function renderGlow(list) {
  const months = [...new Set(expenses.map(e => e.date.slice(0, 7)))];
  const limit = budget || Math.max(1, ...months.map(m => sum(inMonth(m))));
  const heat = Math.min(1, sum(list) / limit);
  $("glow").style.transform = `scale(${0.5 + 0.55 * heat})`;
}

// Adds up each category: [{ key: "food", paise: 464000 }, ...]
function totalsByCategory(list) {
  return Object.keys(CATEGORIES)
    .map(key => ({ key, paise: sum(list.filter(e => e.category === key)) }))
    .filter(row => row.paise > 0);
}

// The month before, cut off at today's date when `text` is the current month (a fair comparison)
function monthBefore(text) {
  const today = todayText(), list = inMonth(shiftMonth(text, -1));
  return today.startsWith(text) ? list.filter(e => e.date.slice(8) <= today.slice(8)) : list;
}

function renderSummary(list) {
  const total = sum(list);
  const today = todayText();
  const isCurrent = today.startsWith(month);
  const [y, m] = month.split("-").map(Number);
  const days = isCurrent ? Number(today.slice(8)) : new Date(y, m, 0).getDate();

  $("total").textContent = rupees(total);
  $("total").style.setProperty("--chars", rupees(total).length);   // long amounts get smaller text
  $("average").textContent = rupees(Math.round(total / days / 100) * 100);
  $("count").textContent = list.length;
  const top = totalsByCategory(list).sort((a, b) => b.paise - a.paise)[0];
  $("topCategory").textContent = top ? CATEGORIES[top.key] : "None yet";

  // For the current month, compare with the same days of last month
  const previousMonth = shiftMonth(month, -1);
  const before = sum(monthBefore(month)), difference = total - before;
  const name = (isCurrent ? "the same days of " : "") + formatMonth(previousMonth).split(" ")[0];
  $("compare").textContent =
    !before ? `Nothing recorded for ${name}` :
    !difference ? `Same as ${name}` :
    `${rupees(Math.abs(difference))} ${difference > 0 ? "more" : "less"} than ${name}`;

  const left = budget - total;
  const over = budget > 0 && left < 0;
  // Round down, so the orb never says 100% while there is still money left
  const used = !budget ? "No budget" : total > 0 && total / budget < 0.01 ? "<1%" : Math.floor(total / budget * 100) + "%";
  $("orbText").textContent = used;
  $("orb").setAttribute("aria-label", budget ? `${used} of budget used` : "No budget set");
  $("orb").style.setProperty("--level", budget && total ? Math.min(1, Math.max(0.05, total / budget)) : 0);
  $("orb").classList.toggle("dry", !budget || !total);
  $("orb").classList.toggle("unset", !budget);
  $("orb").classList.toggle("over", over);
  $("budgetText").classList.toggle("over", over);
  $("budgetText").textContent = !budget ? "Set a budget to see what is left" :
    over ? `${rupees(-left)} over budget` : `${rupees(left)} left of ${rupees(budget)}`;
  if (document.activeElement !== $("budget")) $("budget").value = budget ? budget / 100 : "";
}

function renderPie(list) {
  const rows = totalsByCategory(list);
  const total = sum(rows);
  const centre = 160, radius = 156;
  let angle = -Math.PI / 2;               // start at 12 o'clock

  // A point on the circle: x = centre + r·cos(angle), y = centre + r·sin(angle)
  const point = a => `${centre + radius * Math.cos(a)} ${centre + radius * Math.sin(a)}`;

  $("pie").innerHTML = rows.map(({ key, paise }) => {
    const share = paise / total;
    const tip = `${CATEGORIES[key]}: ${rupees(paise)} (${percent(share)})`;
    const middle = angle + share * Math.PI;   // a chosen slice moves out along this direction
    const move = rows.length > 1 ? `--x:${8 * Math.cos(middle)}px;--y:${8 * Math.sin(middle)}px` : "";
    const common = `class="slice" style="${move}" fill="var(--${key})" data-category="${key}" data-tip="${tip}"`;
    if (rows.length === 1) return `<circle ${common} cx="${centre}" cy="${centre}" r="${radius}"/>`;
    const end = angle + share * 2 * Math.PI;
    const large = share > 0.5 ? 1 : 0;
    // M = move to centre, L = line to edge, A = arc along the edge, Z = close
    const path = `M${centre} ${centre} L${point(angle)} A${radius} ${radius} 0 ${large} 1 ${point(end)} Z`;
    angle = end;
    return `<path ${common} d="${path}"/>`;
  }).join("") || `<circle cx="160" cy="160" r="156" fill="var(--field)"/>
    <text x="160" y="165" text-anchor="middle">No expenses this month</text>`;

  $("legend").innerHTML = rows.sort((a, b) => b.paise - a.paise).map(({ key, paise }) => `
    <li><button type="button" data-category="${key}">
      <i class="dot" style="background:var(--${key})"></i>
      <span>${CATEGORIES[key]}</span>
      <span class="amount">${rupees(paise)}</span>
      <small>${percent(paise / total)}</small>
    </button></li>`).join("");
}
function percent(share) { return share < 0.01 ? "<1%" : Math.round(share * 100) + "%"; }

function renderBars() {
  // Six months at a time: this month and the five before it, then the six before those, and so on.
  // The months only change when you leave the group, so a bar never moves when you click it.
  const now = todayText().slice(0, 7);
  const count = text => Number(text.slice(0, 4)) * 12 + Number(text.slice(5));   // months as one number
  const last = shiftMonth(now, -6 * Math.floor((count(now) - count(month)) / 6));
  const months = [-5, -4, -3, -2, -1, 0].map(n => shiftMonth(last, n));
  const totals = months.map(m => sum(inMonth(m)));
  const ghosts = months.map(m => sum(inMonth(shiftMonth(m, -1))));   // the month before each bar
  const highest = Math.max(...totals, ...ghosts, 1);
  const height = paise => paise && Math.max(4, paise / highest * 200);   // small amounts stay visible
  $("ghostKey").hidden = !ghosts.some(Boolean);
  $("paceKey").hidden = true;

  $("bars").innerHTML = months.map((m, i) => {
    const before = formatMonth(shiftMonth(m, -1)).split(" ")[0];
    const byNow = sum(monthBefore(m));
    const showPace = m === now && byNow > 0 && byNow < ghosts[i];    // only while the month is unfinished
    if (showPace) $("paceKey").hidden = false;
    const text = `${formatMonth(m)}: ${rupees(totals[i])}` +
      (ghosts[i] ? `. ${before}: ${rupees(ghosts[i])}` : "") +
      (showPace ? `, ${rupees(byNow)} by this date` : "");
    return `
    <button type="button" data-month="${m}" aria-pressed="${m === month}" aria-label="${text}" data-tip="${text}">
      <span class="plot">
        ${ghosts[i] ? `<b class="ghost" style="height:${height(ghosts[i])}px"></b>` : ""}
        <i style="height:${height(totals[i])}px"></i>
        ${showPace ? `<b class="pace" style="bottom:${height(byNow)}px"></b>` : ""}
      </span>
      <span>${formatMonth(m, "short")}<small>${shortRupees(totals[i])}</small></span>
    </button>`;
  }).join("");
}
function shortRupees(paise) {
  return "₹" + (paise / 100).toLocaleString("en-IN", { notation: "compact", maximumFractionDigits: 1 });
}

// One tile per day. Brightness ranks the day against all your spending days:
// level 1 = your cheapest quarter of days, level 4 = your most expensive quarter.
function renderHeatmap() {
  const totals = {};                      // { "2026-12-04": 185000, ... }
  for (const e of expenses) totals[e.date] = (totals[e.date] ?? 0) + e.paise;
  const amounts = Object.values(totals);
  const level = paise => Math.ceil(amounts.filter(a => a <= paise).length / amounts.length * 4);

  // Days before your first expense, or after today, are blank: they are not "no-spend" days
  const today = todayText();
  const first = Object.keys(totals).sort()[0];
  const counts = date => Boolean(first) && date >= first && date <= today;

  const [y, m] = month.split("-").map(Number);
  const days = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => dateText(y, m - 1, i + 1));
  const column = (new Date(y, m - 1, 1).getDay() + 6) % 7 + 1;      // Monday = 1

  let run = 0, longest = 0, noSpend = 0;
  $("heatmap").innerHTML = days.map((date, i) => {
    const paise = totals[date] ?? 0;
    const free = counts(date) && !paise;
    run = free ? run + 1 : 0;
    longest = Math.max(longest, run);
    if (free) noSpend++;
    const start = i ? "" : ` style="grid-column-start:${column}"`;
    const now = date === today ? ` aria-current="date"` : "";
    const text = `${dayName(date)}: ${paise ? rupees(paise) : "no spending"}`;
    const tile =
      paise ? `<button type="button" class="tile" data-day="${date}" data-level="${level(paise)}"${now} aria-label="${text}" data-tip="${text}">${i + 1}</button>` :
      free ? `<span class="tile" role="img"${now} aria-label="${text}" data-tip="${text}">${i + 1}</span>` :
      `<span class="tile blank" aria-hidden="true">${i + 1}</span>`;
    return `<li${start}>${tile}</li>`;
  }).join("");

  // The live streak counts back from today and may reach into earlier months
  let streak = 0;
  const d = new Date();
  for (let date = today; counts(date) && !totals[date]; streak++) {
    d.setDate(d.getDate() - 1);
    date = dateText(d.getFullYear(), d.getMonth(), d.getDate());
  }

  const isCurrent = today.startsWith(month);
  const counted = days.filter(counts).length;
  const top = days.filter(date => totals[date]).sort((a, b) => totals[b] - totals[a])[0];
  $("streakTitle").textContent = isCurrent ? "No-spend streak" : "Longest no-spend streak";
  $("streak").textContent = plural(isCurrent ? streak : longest, "day");
  $("streakHint").textContent =
    !counted ? "Nothing recorded for this month" :
    !isCurrent ? `Your best run in ${formatMonth(month)}` :
    streak ? `Spend nothing tomorrow to make it ${streak + 1}` : "You spent today. A new streak can start tomorrow.";
  $("noSpend").textContent = counted ? `${noSpend} of ${counted}` : "None yet";
  $("longest").textContent = plural(longest, "day");
  $("highestDay").textContent = top ? `${rupees(totals[top])} on ${Number(top.slice(8))} ${formatMonth(month, "short")}` : "None yet";
}

function renderList(list) {
  const words = $("search").value.trim().toLowerCase();
  const category = $("filter").value;
  const shown = list
    .filter(e => !category || e.category === category)
    .filter(e => !day || e.date === day)
    .filter(e => (e.note + " " + CATEGORIES[e.category]).toLowerCase().includes(words))
    .sort((a, b) => b.date.localeCompare(a.date));

  $("list").innerHTML = shown.map(e => {
    const name = escapeHtml(e.note || CATEGORIES[e.category]);
    return `
    <li data-id="${e.id}">
      <i class="dot" style="background:var(--${e.category})"></i>
      <div><b>${name}</b><small>${CATEGORIES[e.category]}, ${Number(e.date.slice(8))} ${formatMonth(e.date.slice(0, 7), "short")}</small></div>
      <span class="amount">${rupees(e.paise)}</span>
      <div class="rowButtons">
        <button type="button" data-edit="${e.id}" aria-label="Edit ${name}">Edit</button>
        <button type="button" data-delete="${e.id}" aria-label="Delete ${name}">Delete</button>
      </div>
    </li>`;
  }).join("");
  const name = [CATEGORIES[category], day && dayName(day)].filter(Boolean).join(", ");
  $("narrowed").hidden = !name;
  $("narrowed").querySelector("span").textContent = name && `${name}: ${plural(shown.length, "expense")}, ${rupees(sum(shown))}`;
  $("narrowed").querySelector(".dot").style.background = category ? `var(--${category})` : "var(--accent)";
  $("empty").hidden = shown.length > 0;
  $("empty").textContent = list.length ? "No expenses match your search." : "Nothing here yet. Add an expense above.";
}


/* ========== 5. DRILL-DOWN: a slice, a category or a day narrows the list ========== */

function narrowList(category, chosenDay = "") {
  $("filter").value = category;
  day = chosenDay;
  markSelection();
  slideRows(() => renderList(inMonth(month)));
}

// Same as above, then brings the list into view if it is off screen
function drillDown(category, chosenDay) {
  narrowList(category, chosenDay);
  if (!category && !chosenDay) return;
  const top = $("listBand").getBoundingClientRect().top;
  if (top < 0 || top > window.innerHeight * 0.55) {
    $("listBand").scrollIntoView({ block: "start", behavior: lessMotion() ? "auto" : "smooth" });
  }
}

// Shows which slice, category and day are chosen, without redrawing the charts
function markSelection() {
  const category = $("filter").value;
  $("pie").classList.toggle("filtered", Boolean($("pie").querySelector(`[data-category="${category}"]`)));
  for (const slice of $("pie").querySelectorAll(".slice")) slice.classList.toggle("chosen", slice.dataset.category === category);
  for (const button of $("legend").querySelectorAll("button")) button.setAttribute("aria-pressed", button.dataset.category === category);
  for (const button of $("heatmap").querySelectorAll("button")) button.setAttribute("aria-pressed", button.dataset.day === day);
}

function lessMotion() { return matchMedia("(prefers-reduced-motion: reduce)").matches; }

// Note where each row is, redraw, then slide the rows that stayed from their old place to the new one
function slideRows(redraw) {
  if (lessMotion()) return redraw();
  const list = $("list"), timing = { duration: 350, easing: "cubic-bezier(.2, .8, .2, 1)" };
  const place = row => row.getBoundingClientRect().top - list.getBoundingClientRect().top;
  const before = new Map([...list.children].map(row => [row.dataset.id, place(row)]));
  const oldHeight = list.offsetHeight;
  list.getAnimations().forEach(a => a.cancel());
  redraw();
  const moves = [...list.children].map(row => [row, before.get(row.dataset.id), place(row)]);
  const newHeight = list.offsetHeight;
  for (const [row, was, now] of moves) {
    row.animate(was === undefined ? { opacity: [0, 1] } : { transform: [`translateY(${was - now}px)`, "none"] }, timing);
  }
  list.animate({ height: [oldHeight + "px", newHeight + "px"], overflow: ["clip", "clip"] }, timing);
}


/* ========== 6. ADD, EDIT, DELETE ========== */

function submitForm(event) {
  event.preventDefault();                // stop the browser reloading the page
  const data = {
    paise: Math.round(Number($("amount").value) * 100),
    category: $("category").value,
    date: $("date").value,
    note: $("note").value.trim(),
  };
  if (editingId) {
    expenses = expenses.map(e => e.id === editingId ? { ...e, ...data } : e);
    showToast("Expense updated");
  } else {
    if (isSample) startFresh();
    expenses.push({ id: newId(), ...data });
    showToast(`${rupees(data.paise)} added`);
  }
  month = data.date.slice(0, 7);         // jump to the month you just changed
  day = "";
  resetForm();
  save();
  render();
}

function startEdit(id) {
  const e = expenses.find(item => item.id === id);
  editingId = id;
  $("amount").value = e.paise / 100;
  $("category").value = e.category;
  $("date").value = e.date;
  $("note").value = e.note;
  $("formTitle").textContent = "Edit expense";
  $("submit").textContent = "Save changes";
  $("cancelEdit").hidden = false;
  $("form").scrollIntoView({ block: "center" });
  $("amount").focus();
}

function resetForm() {
  editingId = null;
  $("form").reset();
  $("date").value = $("date").max = todayText();
  $("formTitle").textContent = "Add an expense";
  $("submit").textContent = "Add expense";
  $("cancelEdit").hidden = true;
}

function deleteExpense(id) {
  const removed = expenses.find(e => e.id === id);
  if (editingId === id) resetForm();
  expenses = expenses.filter(e => e.id !== id);
  save();
  render();
  showToast("Expense deleted", () => { expenses.push(removed); save(); render(); });
}

function startFresh() {
  expenses = [];
  budget = 0;
  isSample = false;
  resetForm();
}


/* ========== 7. FILES: CSV in and out, backup, restore ========== */

function makeCsv() {
  // Quotes protect commas; the leading ' stops Excel running a note as a formula
  const cell = v => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const rows = [...expenses].sort((a, b) => a.date.localeCompare(b.date))
    .map(e => [e.date, CATEGORIES[e.category], e.note, (e.paise / 100).toFixed(2)]);
  return "\ufeff" + [["Date", "Category", "Note", "Amount (INR)"], ...rows]
    .map(row => row.map(cell).join(",")).join("\r\n");
}

async function download(filename, text) {
  if (window.claude?.use) {              // on claude.ai, ask Claude's page to save it
    try {
      const downloads = await window.claude.use("downloads");
      if (!downloads) return showToast("Downloads are not available in this view");
      await downloads.save({ filename, data: text });
    } catch { showToast("Download was not completed"); }
    return;
  }
  const link = document.createElement("a");   // anywhere else, the normal browser way
  link.href = URL.createObjectURL(new Blob([text]));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Splits CSV text into rows of cells. Commas inside "quotes" are part of the cell.
function parseCsv(text) {
  const rows = [[""]];
  let quoted = false;
  text = text.replace(/^\ufeff/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i], row = rows[rows.length - 1];
    if (quoted) {
      if (c !== '"') row[row.length - 1] += c;
      else if (text[i + 1] === '"') { row[row.length - 1] += '"'; i++; }   // "" means one "
      else quoted = false;
    }
    else if (c === '"') quoted = true;
    else if (c === ",") row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return rows.filter(row => row.some(cell => cell.trim()));
}

// Accepts 2026-12-29, 29/12/2026 and 29-12-2026 (day first). Returns "" if it is not a date.
function readDate(text) {
  const parts = text.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  const date = parts ? `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}` : text.trim();
  return isRealDate(date) && date <= todayText() ? date : "";
}

// Turns CSV text into { good: [expenses], bad: number of rows it could not read }
function readCsv(text) {
  const [head = [], ...rows] = parseCsv(text);
  const column = (...names) => head.findIndex(h => names.some(n => h.trim().toLowerCase().startsWith(n)));
  const at = { date: column("date"), amount: column("amount"), category: column("category"), note: column("note", "description") };
  if (at.date < 0 || at.amount < 0) throw new Error("Date and Amount columns are needed");
  const good = [];
  for (const row of rows) {
    const date = readDate(row[at.date] ?? "");
    const paise = Math.round(Number((row[at.amount] ?? "").replace(/[₹,\s]/g, "")) * 100);
    const name = (row[at.category] ?? "").trim().toLowerCase();
    const category = Object.keys(CATEGORIES).find(k => k === name || CATEGORIES[k].toLowerCase() === name) ?? "other";
    const note = (row[at.note] ?? "").trim().replace(/^'(?=[=+\-@])/, "").slice(0, 80);
    if (date && paise > 0 && paise <= 1e9) good.push({ id: newId(), paise, category, date, note });
  }
  return { good, bad: rows.length - good.length };
}

async function importFile(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  let result;
  try { result = readCsv(await file.text()); }
  catch { return showToast("That file needs a first row with Date and Amount columns"); }

  const old = { expenses, budget, isSample };
  if (isSample) startFresh();
  // Skip rows you already have, so importing the same file twice is safe
  const key = e => [e.date, e.paise, e.category, e.note].join("|");
  const have = new Map();
  for (const e of expenses) have.set(key(e), (have.get(key(e)) ?? 0) + 1);
  const fresh = result.good.filter(e => {
    const count = have.get(key(e)) ?? 0;
    if (count) have.set(key(e), count - 1);
    return !count;
  });
  if (!fresh.length) {
    ({ expenses, budget, isSample } = old);
    render();
    return showToast(result.good.length ? "You already have all of these expenses" : "No expenses could be read from that file");
  }
  expenses = [...expenses, ...fresh];
  month = fresh.map(e => e.date).sort().at(-1).slice(0, 7);
  save();
  render();
  const already = result.good.length - fresh.length;
  showToast(`${fresh.length} expenses added` + (already ? `, ${already} already there` : "") +
    (result.bad ? `, ${result.bad} rows not readable` : ""), () => putBack(old));
}

// Used by Undo after an import or a restore
function putBack(old) {
  ({ expenses, budget } = old);
  save();                                 // put the earlier data back first
  isSample = old.isSample;
  if (isSample) try { localStorage.removeItem(STORAGE_KEY); } catch { /* storage is off */ }
  render();
}

async function restoreFile(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const restored = readBackup(await file.text());
    const old = { expenses, budget, isSample };
    ({ expenses, budget } = restored);
    isSample = false;
    resetForm(); save(); render();
    showToast(`${expenses.length} expenses restored`, () => putBack(old));
  } catch { showToast("That file is not a backup from this tracker"); }
}


/* ========== 8. TOAST MESSAGE AND CHART TOOLTIP ========== */

let toastTimer;
function showToast(message, undo = null) {
  undoAction = undo;
  $("toast").querySelector("span").textContent = message;
  $("toast").querySelector("button").hidden = !undo;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, undo ? 8000 : 3000);
}

function moveTip(event) {
  const target = event.target.closest?.("[data-tip]");
  $("tip").hidden = !target;
  if (!target) return;
  $("tip").textContent = target.dataset.tip;
  const room = window.innerWidth - $("tip").offsetWidth - 8;
  $("tip").style.left = Math.max(8, Math.min(event.clientX + 12, room)) + "px";
  $("tip").style.top = Math.max(8, event.clientY - 44) + "px";
}


/* ========== 9. EVENTS: connect the buttons to the functions ========== */

function goToMonth(text) { month = text; render(); }

$("prevMonth").addEventListener("click", () => goToMonth(shiftMonth(month, -1)));
$("nextMonth").addEventListener("click", () => goToMonth(shiftMonth(month, 1)));
$("form").addEventListener("submit", submitForm);
$("cancelEdit").addEventListener("click", resetForm);
$("clearSample").addEventListener("click", () => { startFresh(); save(); render(); });
$("search").addEventListener("input", render);
$("filter").addEventListener("change", () => narrowList($("filter").value));
$("showAll").addEventListener("click", () => { narrowList(""); $("filter").focus({ preventScroll: true }); });
$("budget").addEventListener("input", () => {
  budget = Math.max(0, Math.round(Number($("budget").value) * 100)) || 0;
  save();
  render();
});
// One listener on the parent handles every row (event delegation)
$("list").addEventListener("click", event => {
  const { edit, delete: remove } = event.target.dataset;
  if (edit) startEdit(edit);
  if (remove) deleteExpense(remove);
});
// Choosing the same slice, category or day again shows everything
for (const id of ["pie", "legend"]) $(id).addEventListener("click", event => {
  const key = event.target.closest("[data-category]")?.dataset.category;
  if (key) drillDown($("filter").value === key ? "" : key);
});
$("heatmap").addEventListener("click", event => {
  const chosen = event.target.closest("[data-day]")?.dataset.day;
  if (chosen) drillDown("", day === chosen ? "" : chosen);
});
$("bars").addEventListener("click", event => {
  const chosen = event.target.closest("button")?.dataset.month;
  if (!chosen) return;
  goToMonth(chosen);
  document.querySelector(`#bars [data-month="${chosen}"]`)?.focus();
});
$("exportCsv").addEventListener("click", () => download("expenses.csv", makeCsv()));
$("backup").addEventListener("click", () =>
  download("expense-backup.json", JSON.stringify({ expenses, budget }, null, 2)));
$("restore").addEventListener("change", restoreFile);
$("importCsv").addEventListener("change", importFile);
$("toast").querySelector("button").addEventListener("click", () => {
  $("toast").hidden = true;
  undoAction?.();
});
document.addEventListener("pointermove", moveTip);
document.addEventListener("scroll", () => { $("tip").hidden = true; }, { passive: true });


/* ========== 10. START ========== */

const options = Object.entries(CATEGORIES).map(([key, name]) => `<option value="${key}">${name}</option>`).join("");
$("category").innerHTML = options;
$("filter").innerHTML = `<option value="">All categories</option>` + options;
load();
resetForm();
render();

// claude.ai only: keep a half-typed expense if the page is updated while open
const FIELDS = ["amount", "category", "date", "note"];
window.claude?.hot?.snapshot(() => ({ fields: FIELDS.map(id => editingId ? "" : $(id).value) }));
window.claude?.hot?.ready?.(old => old?.fields?.[2] && FIELDS.forEach((id, i) => { $(id).value = old.fields[i]; }));
