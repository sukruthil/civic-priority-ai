let issues = [];
let nextIssueId = 1;
const notifications = [];
let currentLanguage = "en";

const translations = {
  en: {
    choose: "Choose a portal",
    citizen: "Citizen portal",
    authority: "Authority portal",
    report: "Report an issue",
    submitted: "Your report is ready for authority verification."
  },
  kn: {
    choose: "ಪೋರ್ಟಲ್ ಆಯ್ಕೆಮಾಡಿ",
    citizen: "ನಾಗರಿಕ ಪೋರ್ಟಲ್",
    authority: "ಅಧಿಕಾರಿ ಪೋರ್ಟಲ್",
    report: "ಸಮಸ್ಯೆ ವರದಿ ಮಾಡಿ",
    submitted: "ನಿಮ್ಮ ವರದಿಯನ್ನು ಅಧಿಕಾರ ಪರಿಶೀಲನೆಗೆ ಸಲ್ಲಿಸಲಾಗಿದೆ."
  }
};

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function isAllowedImage(file) {
  return file instanceof File
    && ALLOWED_IMAGE_TYPES.has(file.type)
    && file.size > 0
    && file.size <= MAX_IMAGE_BYTES;
}

function calculatePriority(category, severity, emergency, confirmations) {
  const severityScore = { Low: 12, Medium: 28, High: 45, Critical: 55 }[severity] || 28;
  const categoryRisk = /water|drainage|streetlight|public infrastructure/i.test(category) ? 12 : 8;
  const emergencyBonus = emergency ? 20 : 0;
  const confirmationBonus = Math.min((confirmations - 1) * 5, 15);
  const score = Math.min(100, severityScore + categoryRisk + emergencyBonus + confirmationBonus);
  const priority = score >= 80 ? "Critical" : score >= 60 ? "High" : score >= 40 ? "Medium" : "Low";
  return { score, priority };
}

function addNotification(title, message) {
  notifications.unshift({ title, message, time: "Just now" });
  const dot = document.querySelector(".notification-dot");
  if (dot) dot.style.display = "block";
  renderNotifications();
}

function renderNotifications() {
  const list = document.getElementById("notificationsList");
  if (!list) return;
  list.innerHTML = notifications.length
    ? notifications.map((item) => `<div class="notification-item"><strong>${escapeHTML(item.title)}</strong><span>${escapeHTML(item.message)}</span><br><time>${escapeHTML(item.time)}</time></div>`).join("")
    : `<div class="empty-notification">No new notifications</div>`;
}

function exportCSV() {
  const rows = [["Complaint ID", "Category", "Location", "Status", "Priority", "Department"]];
  issues.forEach((issue) => rows.push([issue.complaintId || "", issue.category || "", issue.area, issue.status || "", issue.priority || "", issue.department || ""]));
  citizenReports.filter((report) => report.resolved).forEach((report) => rows.push([report.complaintId || "", report.category || "", report.location, "Resolved", "Resolved", report.department || ""]));
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "civic-priority-reports.csv";
  link.click();
  URL.revokeObjectURL(url);
  showToast("CSV exported", "The report download has started.");
}

function showImageValidationError(file) {
  if (!(file instanceof File) || file.size === 0) {
    showToast("Choose a photo", "Select an image before submitting.");
  } else if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    showToast("Unsupported photo type", "Upload a JPG, PNG, or WebP image.");
  } else {
    showToast("Photo is too large", "Choose an image smaller than 5 MB.");
  }
}

function priorityClass(priority) {
  return escapeHTML(priority.toLowerCase());
}

function renderTable(target = "issueTable", rows = issues.slice(0, 5)) {
  const table = document.getElementById(target);
  if (!table) return;
  if (!rows.length) {
    table.innerHTML = `<tr><td colspan="${target === "issueTable" ? 5 : 5}" style="height:160px;text-align:center;color:#929dab"><strong style="display:block;color:#69778a;margin-bottom:5px">No issues yet</strong>New reports will appear here.</td></tr>`;
    return;
  }
  table.innerHTML = rows.map((issue) => `
    <tr data-issue-id="${escapeHTML(issue.id)}">
      <td><div class="issue-cell"><div class="issue-icon">${escapeHTML(issue.icon)}</div><div><strong>${escapeHTML(issue.title)}</strong><small>${escapeHTML(issue.detail)}</small></div></div></td>
      <td class="area-cell">${escapeHTML(issue.area)}</td>
      <td><span class="priority ${priorityClass(issue.priority)}"><i></i>${escapeHTML(issue.priority)}</span></td>
      ${target === "issueTable" ? `<td class="age">${escapeHTML(issue.age)}</td><td><button class="row-button" aria-label="Open ${escapeHTML(issue.title)}">›</button></td>` : `<td class="age">${escapeHTML(issue.age)}</td><td><span class="score">${escapeHTML(issue.score)}</span></td>`}
    </tr>
  `).join("");
}

renderTable();

const dashboardView = document.getElementById("dashboardView");
const alternateView = document.getElementById("alternateView");
const pageTitle = document.getElementById("pageTitle");

function setView(view) {
  document.querySelectorAll(".nav-item[data-view]").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  if (view === "dashboard") {
    dashboardView.hidden = false;
    alternateView.hidden = true;
    pageTitle.textContent = "Operations overview";
    return;
  }
  dashboardView.hidden = true;
  alternateView.hidden = false;

  if (view === "queue") {
    pageTitle.textContent = "Issue queue";
    alternateView.innerHTML = issues.length ? `
      <section class="view-panel">
        <div class="queue-toolbar"><div><strong>${issues.length} issue${issues.length === 1 ? "" : "s"} need review</strong></div><div class="filters"><button class="filter active">All areas</button><button class="filter">Review</button><button class="filter">Assigned</button></div></div>
        <div class="table-wrap"><table class="queue-table"><thead><tr><th>Issue</th><th>Area</th><th>Priority</th><th>Age</th><th>AI score</th></tr></thead><tbody id="queueTable"></tbody></table></div>
      </section>` : `<section class="view-panel" style="height:280px;display:grid;place-content:center;text-align:center;color:#929dab"><strong style="color:#69778a;margin-bottom:6px">No issues to review</strong>Citizen reports will appear here after submission.</section>`;
    if (issues.length) renderTable("queueTable", issues);
  } else if (view === "analytics") {
    pageTitle.textContent = "Analytics";
    alternateView.innerHTML = `<section class="view-panel" style="height:280px;display:grid;place-content:center;text-align:center;color:#929dab"><strong style="color:#69778a;margin-bottom:6px">${issues.length} report${issues.length === 1 ? "" : "s"} submitted</strong>Response and resolution analytics are not available in this prototype.</section>`;
  } else if (view === "map") {
    pageTitle.textContent = "Service map";
    alternateView.innerHTML = `<section class="view-panel" style="height:280px;display:grid;place-content:center;text-align:center;color:#929dab"><strong style="color:#69778a;margin-bottom:6px">${issues.length ? `${issues.length} report locations received` : "No report locations yet"}</strong>Map pins are not available in this prototype. Verify the location from the report before dispatch.</section>`;
  } else if (view === "heatmap") {
    pageTitle.textContent = "Ward heatmap";
    alternateView.innerHTML = `<section class="heatmap-panel"><div class="heatmap-legend"><strong>Complaint density</strong><div><span>Critical zones</span><b>${issues.filter((issue) => issue.priority === "Critical").length}</b></div><div><span>Active reports</span><b>${issues.length}</b></div><div><span>Recurring zones</span><b>${issues.length ? 1 : 0}</b></div></div></section>`;
  } else if (view === "workforce") {
    pageTitle.textContent = "Workforce";
    alternateView.innerHTML = `<section class="workforce-grid">${[
      ["Field Crew 1","Road Maintenance","72%"],
      ["Field Crew 2","Sanitation","48%"],
      ["Electrical Team 3","Electrical","63%"],
      ["Sanitation Team 5","Sanitation","36%"],
      ["Water Crew 4","Water Supply","81%"],
      ["Drainage Team 2","Drainage","55%"]
    ].map(([name,department,load]) => `<article class="worker-card"><strong>${name}</strong><p>${department} · ${load} assigned capacity</p><div class="worker-load"><i style="width:${load}"></i></div></article>`).join("")}</section>`;
  } else if (view === "reports") {
    pageTitle.textContent = "Administrative reports";
    const resolvedCount = citizenReports.filter((report) => report.resolved).length;
    alternateView.innerHTML = `<section><div class="report-tools"><button id="exportCsv">Export CSV</button><button id="exportPdf">Export PDF</button></div><div class="report-summary-grid"><article><strong>${issues.length + resolvedCount}</strong><span>Total complaints</span></article><article><strong>${resolvedCount}</strong><span>Resolved</span></article><article><strong>${issues.length}</strong><span>Pending</span></article><article><strong>${issues.filter((issue) => issue.priority === "Critical").length}</strong><span>Critical unresolved</span></article></div></section>`;
    document.getElementById("exportCsv")?.addEventListener("click", exportCSV);
    document.getElementById("exportPdf")?.addEventListener("click", () => window.print());
  }
}

document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
document.querySelectorAll("[data-view-link]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.viewLink)));

const modal = document.getElementById("issueModal");
document.getElementById("newIssueButton").addEventListener("click", () => modal.hidden = false);
document.getElementById("closeModal").addEventListener("click", () => modal.hidden = true);
modal.addEventListener("click", (event) => { if (event.target === modal) modal.hidden = true; });

function showToast(title, message) {
  document.getElementById("toastTitle").textContent = title;
  document.getElementById("toastMessage").textContent = message;
  const toast = document.getElementById("toast");
  toast.hidden = false;
  window.setTimeout(() => toast.hidden = true, 3500);
}

document.getElementById("issueForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const description = String(data.get("description") || "").trim();
  const location = String(data.get("location") || "").trim();
  const photoFile = data.get("photo");
  const category = String(data.get("category") || "Public infrastructure");
  const severity = String(data.get("severity") || "Medium");
  const latitude = data.get("latitude") ? Number(data.get("latitude")) : null;
  const longitude = data.get("longitude") ? Number(data.get("longitude")) : null;
  if (!description || description.length > 180 || !location || location.length > 200) {
    showToast("Check your report", "Add a short description and a valid issue location.");
    return;
  }
  if (!isAllowedImage(photoFile)) {
    showImageValidationError(photoFile);
    return;
  }
  const title = description.length > 52 ? `${description.slice(0, 49)}...` : description;
  const photoUrl = URL.createObjectURL(photoFile);
  const issueId = nextIssueId++;
  const complaintId = `CP-${new Date().getFullYear()}-${String(issueId).padStart(5, "0")}`;
  const ai = calculatePriority(category, severity, data.get("emergency") === "on", 1);
  const duplicate = issues.find((issue) =>
    issue.category === category &&
    String(issue.area).toLowerCase().trim() === location.toLowerCase()
  );
  citizenReports.unshift({
    id: duplicate ? duplicate.id : issueId,
    complaintId: duplicate ? duplicate.complaintId : complaintId,
    title,
    location,
    category,
    latitude,
    longitude,
    status: "Submitted",
    history: ["Submitted"],
    progress: 18,
    detail: "Report submitted · awaiting verification",
    confirmations: 1,
    emergency: data.get("emergency") === "on",
    anonymous: data.get("anonymous") === "on",
    resolved: false,
    photo: photoUrl
  });
  if (duplicate) {
    duplicate.confirmations = (duplicate.confirmations || 1) + 1;
    const groupedAi = calculatePriority(category, severity, data.get("emergency") === "on", duplicate.confirmations);
    duplicate.score = groupedAi.score;
    duplicate.priority = groupedAi.priority;
  } else {
    issues.unshift({
    id: issueId,
    complaintId,
    title,
    detail: "Citizen report",
    area: location,
    category,
    severity,
    latitude,
    longitude,
    priority: ai.priority,
    age: "Just now",
    icon: "＋",
    score: ai.score,
    status: "Submitted",
    history: ["Submitted"],
    department: "",
    photo: photoUrl,
    description
    });
  }
  document.getElementById("queueCount").textContent = String(issues.length);
  renderTable();
  if (typeof currentPortal !== "undefined" && currentPortal === "citizen") renderCitizenReports();
  modal.hidden = true;
  form.reset();
  if (duplicate) {
    addNotification("Duplicate grouped", `Your report was added to ${duplicate.complaintId} with ${duplicate.confirmations} confirmations.`);
    showToast("Similar issue found", "Your confirmation was grouped with an existing complaint.");
  } else {
    addNotification("Complaint submitted", `${complaintId} was submitted successfully.`);
    showToast("Issue submitted", "Your report is ready for authority verification.");
  }
});

document.getElementById("detectLocation")?.addEventListener("click", () => {
  const status = document.getElementById("locationStatus");
  if (!navigator.geolocation) {
    status.textContent = "GPS is not supported by this browser.";
    return;
  }
  status.textContent = "Detecting current location...";
  navigator.geolocation.getCurrentPosition(
    (position) => {
      const { latitude, longitude } = position.coords;
      document.querySelector("#issueForm [name='latitude']").value = latitude;
      document.querySelector("#issueForm [name='longitude']").value = longitude;
      document.querySelector("#issueForm [name='capturedAt']").value = new Date().toISOString();
      document.querySelector("#issueForm [name='location']").value = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
      status.textContent = `GPS detected: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}.`;
    },
    () => { status.textContent = "Location permission was not granted. Enter the address manually."; },
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

document.getElementById("runAnalysis").addEventListener("click", () => {
  showToast("Weekly summary ready", "Key trends and recommendations are available.");
});

document.querySelectorAll(".insight-item").forEach((item) => {
  item.addEventListener("click", () => showToast(item.dataset.insight, "Details were added to the operations review."));
});

const portalChooser = document.getElementById("portalChooser");
const appShell = document.getElementById("appShell");
const citizenView = document.getElementById("citizenView");
const switchPortal = document.getElementById("switchPortal");
let currentPortal = null;
let selectedAuthorityIssue = null;

const citizenReports = [];

function renderTimeline(status) {
  const stages = ["Submitted", "Under verification", "Verified", "Assigned", "In progress", "Resolved", "Reopened"];
  const indexMap = { Submitted: 0, "Under Verification": 1, Verified: 2, Assigned: 3, "Work in Progress": 4, Resolved: 5, Reopened: 6 };
  const active = indexMap[status] ?? 0;
  return `<div class="timeline">${stages.map((stage, index) => `<div class="timeline-step ${index <= active ? "done" : ""}"><i></i>${stage}</div>`).join("")}</div>`;
}

function renderCitizenReports() {
  const reportCards = citizenReports.length ? citizenReports.map((report) => `
        <article class="report-card ${report.resolved ? "resolved" : ""}">
          <div class="report-photo">${report.photo ? `<img src="${escapeHTML(report.photo)}" alt="Photo of ${escapeHTML(report.title)}">` : ""}
            ${report.resolved ? '<span class="resolved-stamp">RESOLVED</span>' : '<span>◎</span>'}
          </div>
          <div class="report-body">
            <div class="complaint-id">${escapeHTML(report.complaintId || `CP-${String(report.id).padStart(5, "0")}`)} · ${escapeHTML(report.category || "Civic issue")}</div>
            <h3>${escapeHTML(report.title)}</h3>
            <p>◎ ${escapeHTML(report.location)}</p>
            <div class="report-status"><strong>${escapeHTML(report.status)}</strong><span>${escapeHTML(report.progress)}%</span></div>
            <div class="progress-track"><i style="width:${escapeHTML(report.progress)}%"></i></div>
            <p style="margin-top:10px;margin-bottom:0">${escapeHTML(report.detail)}</p>
            ${renderTimeline(report.status)}
            ${report.resolved ? `<div class="rating-row" data-rating-id="${report.id}" aria-label="Rate resolution"><button data-rating="1">★</button><button data-rating="2">★</button><button data-rating="3">★</button><button data-rating="4">★</button><button data-rating="5">★</button></div>` : ""}
            <div class="report-actions"><button data-support-id="${report.id}">Support <span class="support-count">${report.confirmations || 1}</span></button>${report.resolved ? `<button data-reopen-id="${report.id}">Reopen</button>` : ""}</div>
          </div>
        </article>`).join("") : `<article class="report-card" style="grid-column:1/-1"><div class="report-body" style="height:150px;display:grid;place-content:center;text-align:center"><h3 style="margin-bottom:6px">No reports submitted</h3><p>Your uploaded issues will appear here.</p></div></article>`;
  citizenView.innerHTML = `
    <section class="citizen-hero">
      <div><p class="eyebrow" style="color:#a9c1c2">CITIZEN SERVICES</p><h2>What needs attention in your neighborhood?</h2><p>Submit an issue and track its verification and resolution.</p></div>
      <button id="citizenReportButton">＋ Report an issue</button>
    </section>
    <section class="citizen-stats">
      <article class="citizen-stat"><strong>${citizenReports.length}</strong><span>Your reports</span></article>
      <article class="citizen-stat"><strong>${citizenReports.filter((report) => report.status === "Resolved").length}</strong><span>Resolved</span></article>
      <article class="citizen-stat"><strong>${citizenReports.filter((report) => !report.resolved).length}</strong><span>In progress</span></article>
    </section>
    <section><div class="panel-head" style="border:0;padding:0 0 12px"><div><p class="panel-kicker">YOUR ACTIVITY</p><h2>Recent reports</h2></div></div>
      <div class="citizen-reports">${reportCards}</div>
    </section>`;
  document.getElementById("citizenReportButton").addEventListener("click", () => modal.hidden = false);
  citizenView.querySelectorAll("[data-support-id]").forEach((button) => button.addEventListener("click", () => {
    const report = citizenReports.find((item) => String(item.id) === button.dataset.supportId);
    if (!report) return;
    report.confirmations = (report.confirmations || 1) + 1;
    const issue = issues.find((item) => item.id === report.id);
    if (issue) {
      const ai = calculatePriority(report.category || "Public infrastructure", report.severity || "Medium", report.emergency, report.confirmations);
      issue.confirmations = report.confirmations;
      issue.score = ai.score;
      issue.priority = ai.priority;
    }
    addNotification("Complaint supported", `${report.complaintId} now has ${report.confirmations} confirmations.`);
    renderCitizenReports();
  }));
  citizenView.querySelectorAll("[data-reopen-id]").forEach((button) => button.addEventListener("click", () => {
    const report = citizenReports.find((item) => String(item.id) === button.dataset.reopenId);
    if (!report) return;
    report.status = "Reopened";
    report.progress = 45;
    report.resolved = false;
    report.detail = "Citizen reopened this complaint for re-verification";
    if (!report.history.includes("Reopened")) report.history.push("Reopened");
    issues.unshift({ id: report.id, complaintId: report.complaintId, title: report.title, detail: "Reopened by citizen", area: report.location, category: report.category, severity: report.severity, priority: "High", age: "Just now", icon: "↻", score: 72, status: "Reopened", history: report.history, photo: report.photo, description: report.detail });
    addNotification("Complaint reopened", `${report.complaintId} was reopened for review.`);
    renderCitizenReports();
  }));
  citizenView.querySelectorAll("[data-rating]").forEach((button) => button.addEventListener("click", () => {
    const rating = Number(button.dataset.rating);
    addNotification("Resolution feedback", `Thank you for rating this resolution ${rating}/5.`);
  }));
}

function openCitizenPortal() {
  currentPortal = "citizen";
  portalChooser.hidden = true;
  appShell.hidden = false;
  appShell.className = "app-shell citizen-mode";
  dashboardView.hidden = true;
  alternateView.hidden = true;
  citizenView.hidden = false;
  pageTitle.textContent = "Citizen portal";
  document.querySelector(".profile strong").textContent = "Alex Morgan";
  document.querySelector(".profile small").textContent = "Citizen account";
  document.querySelector(".avatar").textContent = "AM";
  renderCitizenReports();
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.remove("active"));
  document.querySelector('[data-citizen-view="myissues"]').classList.add("active");
}

function openAuthorityPortal() {
  currentPortal = "authority";
  portalChooser.hidden = true;
  appShell.hidden = false;
  appShell.className = "app-shell";
  appShell.classList.add("authority-mode");
  citizenView.hidden = true;
  document.getElementById("queueCount").textContent = String(issues.length);
  setView("dashboard");
  const metricValues = document.querySelectorAll(".metric-value");
  const metricFooters = document.querySelectorAll(".metric-foot");
  if (metricValues[0]) metricValues[0].textContent = String(issues.length);
  if (metricValues[1]) metricValues[1].textContent = String(issues.filter((issue) => issue.priority === "Critical").length);
  if (metricValues[2]) metricValues[2].textContent = "—";
  if (metricValues[3]) metricValues[3].textContent = "—";
  if (metricFooters[0]) metricFooters[0].textContent = `${issues.length} submitted`;
  if (metricFooters[1]) metricFooters[1].textContent = "Awaiting authority review";
  if (metricFooters[2]) metricFooters[2].textContent = "No response data yet";
  if (metricFooters[3]) metricFooters[3].textContent = "No resolution data yet";
  const donutValue = document.querySelector(".donut strong");
  if (donutValue) donutValue.textContent = String(issues.length);
  const insightList = document.querySelector(".insight-list");
  if (insightList) insightList.innerHTML = `<div style="height:170px;display:grid;place-content:center;text-align:center;color:#929dab;font-size:10px"><strong style="color:#69778a;margin-bottom:5px">No AI insights yet</strong>Insights appear after issues are submitted.</div>`;
  const activityList = document.querySelector(".activity-list");
  if (activityList) activityList.innerHTML = `<div style="height:120px;display:grid;place-content:center;text-align:center;color:#929dab;font-size:10px">Team activity will appear here.</div>`;
  document.querySelector(".profile strong").textContent = "Olivia Martinez";
  document.querySelector(".profile small").textContent = "City Operations";
  document.querySelector(".avatar").textContent = "OM";
}

const loginModal = document.getElementById("loginModal");
let selectedPortal = null;
let authMode = "signin";

function loginField(label, name, type = "text", placeholder = "") {
  return `<label>${label}<input name="${name}" type="${type}" required placeholder="${placeholder}" /></label>`;
}

function renderLoginForm() {
  const form = document.getElementById("loginForm");
  const citizen = selectedPortal === "citizen";
  document.getElementById("loginKicker").textContent = citizen ? "CITIZEN ACCOUNT" : "AUTHORIZED PERSONNEL";
  document.getElementById("loginTitle").textContent = citizen ? "Sign in to report issues" : "Authority sign in";
  document.getElementById("loginCopy").textContent = citizen
    ? "Sign in or create an account to start reporting concerns."
    : "Access is limited to verified municipal personnel.";

  if (authMode === "signin") {
    form.innerHTML = citizen
      ? `${loginField("Email address", "email", "email", "you@example.com")}${loginField("Password", "password", "password", "Enter your password")}<button class="submit-button" type="submit">Sign in <span>→</span></button>`
      : `${loginField("Official email", "email", "email", "name@city.gov")}${loginField("Employee ID", "employeeId", "text", "e.g. MUN-1042")}${loginField("Password", "password", "password", "Enter your password")}<button class="submit-button" type="submit">Secure sign in <span>→</span></button>`;
  } else {
    form.innerHTML = citizen
      ? `${loginField("Full name", "name", "text", "Your full name")}<div class="login-row">${loginField("Email address", "email", "email", "you@example.com")}${loginField("Phone number", "phone", "tel", "+1 555 000 0000")}</div>${loginField("Password", "password", "password", "Create a password")}<button class="submit-button" type="submit">Create citizen account <span>→</span></button>`
      : `${loginField("Full name", "name", "text", "Your full name")}<div class="login-row">${loginField("Official email", "email", "email", "name@city.gov")}${loginField("Employee ID", "employeeId", "text", "e.g. MUN-1042")}</div>${loginField("Department", "department", "text", "Public works, sanitation, or transit")}${loginField("Password", "password", "password", "Create a password")}<button class="submit-button" type="submit">Submit registration <span>→</span></button>`;
  }
  form.querySelectorAll("input").forEach((input) => {
    const label = input.closest("label");
    if (label) input.setAttribute("aria-label", label.firstChild.textContent.trim());
  });
}

function showLogin(portal) {
  selectedPortal = portal;
  authMode = "signin";
  document.querySelectorAll(".auth-tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.auth === "signin"));
  renderLoginForm();
  loginModal.hidden = false;
}

document.getElementById("enterCitizen").addEventListener("click", () => showLogin("citizen"));
document.getElementById("enterAuthority").addEventListener("click", () => showLogin("authority"));
document.getElementById("closeLoginModal").addEventListener("click", () => loginModal.hidden = true);
loginModal.addEventListener("click", (event) => { if (event.target === loginModal) loginModal.hidden = true; });

document.querySelectorAll(".auth-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    authMode = tab.dataset.auth;
    document.querySelectorAll(".auth-tab").forEach((item) => item.classList.toggle("active", item === tab));
    renderLoginForm();
  });
});

document.getElementById("loginForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const name = data.get("name") || (selectedPortal === "citizen" ? "Alex Morgan" : "Olivia Martinez");
  loginModal.hidden = true;
  if (selectedPortal === "citizen") {
    openCitizenPortal();
    document.querySelector(".profile strong").textContent = name;
  } else {
    openAuthorityPortal();
    document.querySelector(".profile strong").textContent = name;
  }
});
document.querySelector('[data-citizen-view="myissues"]').addEventListener("click", () => {
  citizenView.hidden = false;
  dashboardView.hidden = true;
  alternateView.hidden = true;
  pageTitle.textContent = "Citizen portal";
  renderCitizenReports();
});
document.querySelector('[data-citizen-view="nearby"]').addEventListener("click", () => {
  citizenView.hidden = false;
  dashboardView.hidden = true;
  alternateView.hidden = true;
  pageTitle.textContent = "Nearby civic issues";
  const markers = citizenReports.length
    ? citizenReports.slice(0, 6).map((report, index) => `<button class="map-marker" style="left:${18 + (index * 13) % 65}%;top:${18 + (index * 19) % 62}%" title="${escapeHTML(report.title)}" aria-label="${escapeHTML(report.title)}"></button>`).join("")
    : `<button class="map-marker" style="left:30%;top:32%" title="Example pothole" aria-label="Example nearby issue"></button><button class="map-marker" style="left:68%;top:58%;background:#dba047" title="Example streetlight" aria-label="Example nearby issue"></button>`;
  citizenView.innerHTML = `<section class="nearby-grid"><div class="mini-map"><div class="mini-map-grid"></div>${markers}</div><div class="nearby-list"><div class="panel-head" style="border:0;padding:0 0 10px"><div><p class="panel-kicker">NEARBY</p><h2>Community reports</h2></div></div>${citizenReports.length ? citizenReports.map((report) => `<div class="nearby-item"><strong>${escapeHTML(report.category || "Civic issue")}</strong><p>${escapeHTML(report.location)} · ${escapeHTML(report.status)}</p><button class="authority-resolve" data-nearby-support="${report.id}">Support report (${report.confirmations || 1})</button></div>`).join("") : `<div class="nearby-item"><strong>Pothole</strong><p>Oak Avenue · Under verification</p><button class="authority-resolve" disabled>Example report</button></div><div class="nearby-item"><strong>Damaged streetlight</strong><p>Northgate Road · Assigned</p><button class="authority-resolve" disabled>Example report</button></div>`}</div></section>`;
  citizenView.querySelectorAll("[data-nearby-support]").forEach((button) => button.addEventListener("click", () => {
    const report = citizenReports.find((item) => String(item.id) === button.dataset.nearbySupport);
    if (!report) return;
    report.confirmations = (report.confirmations || 1) + 1;
    addNotification("Nearby report supported", `${report.complaintId} has received your confirmation.`);
    button.textContent = `Supported (${report.confirmations})`;
  }));
});
document.querySelector('[data-citizen-view="assistant"]').addEventListener("click", () => {
  citizenView.hidden = false;
  dashboardView.hidden = true;
  alternateView.hidden = true;
  pageTitle.textContent = "Civic assistant";
  citizenView.innerHTML = `<section class="assistant-panel"><div class="chat-log" id="chatLog"><div class="chat-message bot">Namaskara! I can help you report an issue, understand complaint statuses, or find the right civic category.</div></div><div class="chat-input"><input id="chatInput" placeholder="Ask about a civic issue..." /><button id="chatSend">Send</button></div></section>`;
  const send = () => {
    const input = document.getElementById("chatInput");
    const text = input.value.trim();
    if (!text) return;
    const log = document.getElementById("chatLog");
    log.insertAdjacentHTML("beforeend", `<div class="chat-message user">${escapeHTML(text)}</div>`);
    let answer = "Choose a photo, location, short description and category. Use GPS if you want to add exact coordinates.";
    if (/status|track/i.test(text)) answer = "Statuses progress from Submitted, Under Verification, Verified, Assigned, Work in Progress, Resolved, and Reopened if needed.";
    if (/pothole|road/i.test(text)) answer = "Classify road damage as Pothole and select the nearest road or intersection.";
    if (/garbage|waste/i.test(text)) answer = "Select Garbage accumulation and include a nearby landmark or collection point.";
    if (/kannada| ಕನ್ನಡ/i.test(text)) answer = "Kannada support is available as a site-wide language toggle.";
    log.insertAdjacentHTML("beforeend", `<div class="chat-message bot">${escapeHTML(answer)}</div>`);
    input.value = "";
    log.scrollTop = log.scrollHeight;
  };
  document.getElementById("chatSend").addEventListener("click", send);
  document.getElementById("chatInput").addEventListener("keydown", (event) => { if (event.key === "Enter") send(); });
});
switchPortal.addEventListener("click", () => {
  appShell.hidden = true;
  citizenView.hidden = true;
  portalChooser.hidden = false;
});

document.getElementById("languageToggle").addEventListener("click", (event) => {
  currentLanguage = currentLanguage === "en" ? "kn" : "en";
  event.currentTarget.textContent = currentLanguage === "en" ? "EN" : "ಕನ್ನಡ";
  document.querySelector(".chooser-content h1").textContent = translations[currentLanguage].choose;
  document.querySelector(".citizen-card strong").textContent = translations[currentLanguage].citizen;
  document.querySelector(".authority-card strong").textContent = translations[currentLanguage].authority;
  showToast(currentLanguage === "en" ? "Language changed" : "ಭಾಷೆ ಬದಲಾಯಿಸಲಾಗಿದೆ", currentLanguage === "en" ? "English is active." : "Kannada interface labels are active.");
});

document.getElementById("notificationsButton").addEventListener("click", () => {
  const panel = document.getElementById("notificationsPanel");
  panel.hidden = false;
  renderNotifications();
  const dot = document.querySelector(".notification-dot");
  if (dot) dot.style.display = "none";
});
document.getElementById("closeNotifications").addEventListener("click", () => {
  document.getElementById("notificationsPanel").hidden = true;
});

document.getElementById("helpButton").addEventListener("click", () => showToast("Civic support", "Choose a portal to continue."));

const resolveModal = document.getElementById("resolveModal");
document.getElementById("closeResolveModal").addEventListener("click", () => resolveModal.hidden = true);
resolveModal.addEventListener("click", (event) => { if (event.target === resolveModal) resolveModal.hidden = true; });

document.addEventListener("click", (event) => {
  const rowButton = event.target.closest("#issueTable .row-button");
  if (!rowButton) return;
  const row = rowButton.closest("tr");
  const issue = issues.find((item) => String(item.id) === row.dataset.issueId);
  if (!issue) {
    showToast("Issue unavailable", "Refresh the queue and select an active report.");
    return;
  }
  selectedAuthorityIssue = { id: issue.id, complaintId: issue.complaintId, title: issue.title, location: issue.area, photo: issue.photo, description: issue.description };
  const preview = document.getElementById("authorityIssuePreview");
  const duplicateCount = citizenReports.find((report) => report.id === issue.id)?.confirmations || 1;
  const departmentMap = {
    Pothole: "Road Maintenance",
    "Garbage accumulation": "Sanitation Department",
    "Damaged streetlight": "Electrical Department",
    "Water leakage": "Water Supply Department",
    Drainage: "Drainage Department",
    "Public infrastructure": "Road Maintenance"
  };
  const department = departmentMap[issue.category] || "Road Maintenance";
  const departmentSelect = document.querySelector("#resolveForm [name='department']");
  if (departmentSelect) departmentSelect.value = department;
  document.querySelector("#resolveForm [name='resolvedLocation']").value = issue.area || "";
  preview.className = "authority-preview ai-preview";
  preview.innerHTML = issue?.photo
    ? `<img src="${escapeHTML(issue.photo)}" alt="Citizen-uploaded issue photo"><p><strong>Citizen report:</strong> ${escapeHTML(issue.description || issue.title)}</p><p><b>AI score:</b> ${escapeHTML(issue.score)} / 100 · ${escapeHTML(issue.priority)}<br><b>Recommended department:</b> ${escapeHTML(department)}</p>${duplicateCount > 1 ? `<div class="duplicate-warning">${duplicateCount} citizen confirmations detected for this issue.</div>` : ""}`
    : `<p><strong>Citizen report:</strong> ${escapeHTML(issue?.description || issue.title)}</p><p><b>AI score:</b> ${escapeHTML(issue.score)} / 100 · ${escapeHTML(issue.priority)}<br><b>Recommended department:</b> ${escapeHTML(department)}</p>`;
  resolveModal.hidden = false;
});

document.getElementById("resolveForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const resolvedLocation = String(data.get("resolvedLocation") || "").trim();
  const resolutionNotes = String(data.get("resolutionNotes") || "").trim();
  const photoFile = data.get("resolvedPhoto");
  const beforeFile = data.get("beforePhoto");
  const department = String(data.get("department") || "");
  const worker = String(data.get("worker") || "");
  const deadline = String(data.get("deadline") || "");
  if (!selectedAuthorityIssue) {
    showToast("No issue selected", "Select an issue from the queue before resolving it.");
    return;
  }
  if (!resolvedLocation || resolvedLocation.length > 200 || !resolutionNotes || resolutionNotes.length > 500) {
    showToast("Check resolution details", "Enter a verified location and concise resolution notes.");
    return;
  }
  if (!isAllowedImage(photoFile)) {
    showImageValidationError(photoFile);
    return;
  }
  if (!isAllowedImage(beforeFile)) {
    showToast("Before photo required", "Upload a JPG, PNG, or WebP before-repair photo.");
    return;
  }
  if (!deadline) {
    showToast("Completion deadline required", "Set a work completion deadline.");
    return;
  }
  const photoUrl = URL.createObjectURL(photoFile);
  const beforePhotoUrl = URL.createObjectURL(beforeFile);
  const existing = citizenReports.find((report) => report.id === selectedAuthorityIssue.id);
  if (existing) {
    if (existing.photo?.startsWith("blob:")) URL.revokeObjectURL(existing.photo);
    existing.status = "Resolved";
    existing.progress = 100;
    existing.detail = resolutionNotes;
    existing.status = "Resolved";
    existing.history = existing.history ? [...new Set([...existing.history, "Verified", "Assigned", "Work in Progress", "Resolved"])] : ["Submitted", "Resolved"];
    existing.resolved = true;
    existing.photo = photoUrl;
    existing.beforePhoto = beforePhotoUrl;
    existing.location = resolvedLocation;
    existing.department = department;
    existing.worker = worker;
    existing.deadline = deadline;
  } else {
    citizenReports.unshift({
      title: selectedAuthorityIssue?.title || "Civic issue",
      id: selectedAuthorityIssue.id,
      complaintId: selectedAuthorityIssue.complaintId,
      location: resolvedLocation,
      status: "Resolved",
      history: ["Submitted", "Verified", "Assigned", "Work in Progress", "Resolved"],
      progress: 100,
      detail: resolutionNotes,
      resolved: true,
      photo: photoUrl,
      beforePhoto: beforePhotoUrl,
      department,
      worker,
      deadline
    });
  }
  const completedIssue = issues.find((issue) => issue.id === selectedAuthorityIssue.id);
  if (completedIssue?.photo?.startsWith("blob:")) URL.revokeObjectURL(completedIssue.photo);
  issues = issues.filter((issue) => issue.id !== selectedAuthorityIssue.id);
  renderTable();
  document.getElementById("queueCount").textContent = String(Math.max(0, issues.length));
  resolveModal.hidden = true;
  const resolvedComplaintId = selectedAuthorityIssue?.complaintId;
  selectedAuthorityIssue = null;
  document.getElementById("authorityIssuePreview").textContent = "";
  form.reset();
  addNotification("Complaint resolved", `${resolvedComplaintId || "The complaint"} was resolved and verification photos were attached.`);
  showToast("Issue resolved", "The completion photo is now visible to citizens.");
});
