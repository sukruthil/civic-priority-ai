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

function renderComplaintHistory(history) {
  if (!Array.isArray(history) || !history.length) return "";
  return `<div class="complaint-history">${history.map((event) => `<div><span>${escapeHTML(event.new_status || event)}</span>${event.created_at ? `<time>${escapeHTML(new Date(event.created_at).toLocaleString())}</time>` : ""}</div>`).join("")}</div>`;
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

function recommendDepartment(category) {
  return ({
    Pothole: "Road Maintenance",
    "Garbage accumulation": "Sanitation Department",
    "Damaged streetlight": "Electrical Department",
    "Water leakage": "Water Supply Department",
    Drainage: "Drainage Department",
    "Public infrastructure": "Road Maintenance"
  })[category] || "Public Works";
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

function renderTable(target = "issueTable", rows = issues.filter((issue) => !issue.archivedAt && issue.status !== "Resolved").slice(0, 5)) {
  const table = document.getElementById(target);
  if (!table) return;
  if (!rows.length) {
    table.innerHTML = `<tr><td colspan="${target === "allComplaintsTable" ? 6 : 5}" style="height:160px;text-align:center;color:#929dab"><strong style="display:block;color:#69778a;margin-bottom:5px">No issues yet</strong>New reports will appear here.</td></tr>`;
    return;
  }
  table.innerHTML = rows.map((issue) => target === "allComplaintsTable" ? `
    <tr data-issue-id="${escapeHTML(issue.id)}">
      <td><div class="issue-cell"><div class="issue-icon">${escapeHTML(issue.icon)}</div><div><strong>${escapeHTML(issue.complaintId || issue.title)}</strong><small>${escapeHTML(issue.category)}</small></div></div></td>
      <td class="area-cell">${escapeHTML(issue.area)}</td><td>${issue.archivedAt ? "Archived" : escapeHTML(issue.status)}</td><td>${escapeHTML(issue.department || "Unassigned")}</td>
      <td><span class="priority ${priorityClass(issue.priority)}"><i></i>${escapeHTML(issue.priority)}</span></td><td><button class="row-button" aria-label="Manage ${escapeHTML(issue.complaintId || issue.title)}">›</button></td>
    </tr>` : `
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
document.querySelector(".title-wrap .eyebrow").textContent =
  new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date()).toUpperCase();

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
    const activeIssues = issues.filter((issue) => !issue.archivedAt && issue.status !== "Resolved");
    alternateView.innerHTML = activeIssues.length ? `
      <section class="view-panel">
        <div class="queue-toolbar"><div><strong>${activeIssues.length} active issue${activeIssues.length === 1 ? "" : "s"}</strong></div><div class="filters"><button class="filter active">All areas</button><button class="filter">Review</button><button class="filter">Assigned</button></div></div>
        <div class="table-wrap"><table class="queue-table"><thead><tr><th>Issue</th><th>Area</th><th>Priority</th><th>Age</th><th>AI score</th></tr></thead><tbody id="queueTable"></tbody></table></div>
      </section>` : `<section class="view-panel" style="height:280px;display:grid;place-content:center;text-align:center;color:#929dab"><strong style="color:#69778a;margin-bottom:6px">No issues to review</strong>Citizen reports will appear here after submission.</section>`;
    if (activeIssues.length) renderTable("queueTable", activeIssues);
  } else if (view === "analytics") {
    pageTitle.textContent = "Analytics";
    const activeCount = issues.filter((issue) => !issue.archivedAt && issue.status !== "Resolved").length;
    const resolvedCount = issues.filter((issue) => issue.status === "Resolved").length;
    const categories = groupCounts(issues, (issue) => issue.category);
    const departments = groupCounts(issues, (issue) => issue.department);
    alternateView.innerHTML = `<section class="report-summary-grid"><article><strong>${issues.length}</strong><span>Total complaints</span></article><article><strong>${activeCount}</strong><span>Open complaints</span></article><article><strong>${resolvedCount}</strong><span>Resolved complaints</span></article><article><strong>${issues.filter((issue) => issue.status === "Under Verification").length}</strong><span>Pending verification</span></article></section><section class="nearby-grid" style="margin-top:14px"><article class="view-panel" style="padding:18px"><h2>By category</h2>${categories.length ? categories.map(([category, count]) => `<p>${escapeHTML(category)} <strong style="float:right">${count}</strong></p>`).join("") : "<p>No complaint data yet.</p>"}</article><article class="view-panel" style="padding:18px"><h2>By department</h2>${departments.length ? departments.map(([department, count]) => `<p>${escapeHTML(department)} <strong style="float:right">${count}</strong></p>`).join("") : "<p>No department assignments yet.</p>"}</article></section>`;
  } else if (view === "map") {
    pageTitle.textContent = "Service map";
    const located = issues.filter((issue) => !issue.archivedAt && issue.latitude != null && issue.longitude != null);
    const minLat = located.length ? Math.min(...located.map((issue) => issue.latitude)) : 0;
    const maxLat = located.length ? Math.max(...located.map((issue) => issue.latitude)) : 0;
    const minLng = located.length ? Math.min(...located.map((issue) => issue.longitude)) : 0;
    const maxLng = located.length ? Math.max(...located.map((issue) => issue.longitude)) : 0;
    const pins = located.map((issue) => {
      const x = maxLng === minLng ? 50 : 8 + ((issue.longitude - minLng) / (maxLng - minLng)) * 84;
      const y = maxLat === minLat ? 50 : 8 + ((maxLat - issue.latitude) / (maxLat - minLat)) * 84;
      return `<button class="map-pin" data-map-issue="${escapeHTML(issue.id)}" style="left:${x}%;top:${y}%" title="${escapeHTML(issue.category)} · ${escapeHTML(issue.status)} · ${escapeHTML(issue.latitude)}, ${escapeHTML(issue.longitude)}" aria-label="Open ${escapeHTML(issue.complaintId)}"></button>`;
    }).join("");
    alternateView.innerHTML = `<section class="view-panel"><div class="queue-toolbar"><strong>${located.length} complaint${located.length === 1 ? "" : "s"} with GPS coordinates</strong><span>Map positions are relative to reports shown</span></div><div class="map-placeholder"><div class="map-grid"></div><div class="map-road"></div>${pins || `<div class="heatmap-empty">No reports with GPS coordinates yet.</div>`}<div class="map-legend"><strong>Map markers</strong><div><span>Active / unresolved</span><b>${located.filter((issue) => issue.status !== "Resolved").length}</b></div><div><span>Resolved</span><b>${located.filter((issue) => issue.status === "Resolved").length}</b></div></div></div></section>`;
    alternateView.querySelectorAll("[data-map-issue]").forEach((pin) => pin.addEventListener("click", () => {
      const issue = issues.find((item) => String(item.id) === pin.dataset.mapIssue);
      if (issue) openAuthorityIssue(issue);
    }));
  } else if (view === "heatmap") {
    pageTitle.textContent = "Ward heatmap";
    const located = issues.filter((issue) => !issue.archivedAt && issue.status !== "Resolved" && issue.latitude != null && issue.longitude != null);
    const lats = located.map((issue) => issue.latitude);
    const lngs = located.map((issue) => issue.longitude);
    const minLat = located.length ? Math.min(...lats) : 0, maxLat = located.length ? Math.max(...lats) : 0;
    const minLng = located.length ? Math.min(...lngs) : 0, maxLng = located.length ? Math.max(...lngs) : 0;
    const markers = located.map((issue) => {
      const x = maxLng === minLng ? 50 : 8 + ((issue.longitude - minLng) / (maxLng - minLng)) * 84;
      const y = maxLat === minLat ? 50 : 8 + ((maxLat - issue.latitude) / (maxLat - minLat)) * 84;
      const size = Math.min(58, 24 + Math.min(issue.confirmations || 1, 7) * 5);
      return `<i class="heat-point" title="${escapeHTML(issue.category)} · ${escapeHTML(issue.confirmations || 1)} reports" style="left:${x}%;top:${y}%;width:${size}px;height:${size}px"></i>`;
    }).join("");
    alternateView.innerHTML = `<section class="heatmap-panel">${markers || `<div class="heatmap-empty">No active complaints with GPS coordinates.</div>`}<div class="heatmap-legend"><strong>Complaint density</strong><div><span>Critical reports</span><b>${issues.filter((issue) => issue.priority === "Critical" && !issue.archivedAt).length}</b></div><div><span>Active reports</span><b>${issues.filter((issue) => issue.status !== "Resolved" && !issue.archivedAt).length}</b></div><div><span>GPS locations</span><b>${located.length}</b></div></div></section>`;
  } else if (view === "workforce") {
    pageTitle.textContent = "Workforce";
    alternateView.innerHTML = `<section class="workforce-grid" id="workforceGrid"></section>`;
    window.civicBackend.listWorkforce().then((workers) => {
      const grid = document.getElementById("workforceGrid");
      if (!grid) return;
      grid.innerHTML = workers.length
        ? workers.map((worker) => `<article class="worker-card"><strong>${escapeHTML(worker.full_name || "Authority user")}</strong><p>${escapeHTML(worker.department || "Department not set")} · ${escapeHTML(worker.role)}</p></article>`).join("")
        : `<article class="worker-card">No authority staff have been provisioned yet.</article>`;
    }).catch((error) => showToast("Workforce unavailable", error.message || "Could not load authority staff."));
  } else if (view === "reports") {
    pageTitle.textContent = "Administrative reports";
    const resolvedCount = citizenReports.filter((report) => report.resolved).length;
    alternateView.innerHTML = `<section><div class="report-tools"><input id="complaintSearch" placeholder="Search ID, description, area..." /><button id="exportCsv">Export CSV</button><button id="exportPdf">Print / Save PDF</button></div><div class="report-summary-grid"><article><strong>${citizenReports.length}</strong><span>Total complaints ever</span></article><article><strong>${resolvedCount}</strong><span>Resolved</span></article><article><strong>${citizenReports.filter((report) => report.status === "Under Verification").length}</strong><span>Pending verification</span></article><article><strong>${issues.filter((issue) => issue.priority === "Critical" && issue.status !== "Resolved").length}</strong><span>Critical unresolved</span></article></div><section class="view-panel" style="margin-top:14px"><div class="table-wrap"><table class="queue-table"><thead><tr><th>Complaint</th><th>Location</th><th>Status</th><th>Department</th><th>Priority</th><th>Manage</th></tr></thead><tbody id="allComplaintsTable"></tbody></table></div></section></section>`;
    renderTable("allComplaintsTable", citizenReports);
    document.getElementById("complaintSearch").addEventListener("input", (event) => {
      const query = event.target.value.toLowerCase();
      const filtered = citizenReports.filter((report) => [report.complaintId, report.description, report.area, report.category, report.status].some((value) => String(value || "").toLowerCase().includes(query)));
      renderTable("allComplaintsTable", filtered);
    });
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

document.getElementById("issueForm").addEventListener("submit", async (event) => {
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
  if (!window.civicBackend.configured || !window.civicBackend.user) {
    showToast("Sign in required", "Connect Supabase and sign in before submitting a permanent report.");
    return;
  }
  const submitButton = form.querySelector("[type='submit']");
  submitButton.disabled = true;
  try {
    const ai = calculatePriority(category, severity, data.get("emergency") === "on", 1);
    const result = await window.civicBackend.createComplaint({
      citizenName: window.civicBackend.profile?.full_name,
      category,
      description,
      address: location,
      latitude,
      longitude,
      locationCapturedAt: data.get("capturedAt") || null,
      severity,
      priorityScore: ai.score,
      priorityLabel: ai.priority,
      department: recommendDepartment(category),
      emergency: data.get("emergency") === "on",
      anonymous: data.get("anonymous") === "on"
    }, photoFile);
    await refreshComplaints();
    modal.hidden = true;
    form.reset();
    addNotification("Complaint submitted", `${result.complaint_id} was saved to your account.`);
    showToast("Issue submitted", `${result.complaint_id} is saved and ready for authority verification.`);
  } catch (error) {
    showToast("Could not save report", error.message || "Supabase could not save this complaint.");
  } finally {
    submitButton.disabled = false;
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
  const active = citizenReports.filter((report) => !report.archivedAt && report.status !== "Resolved").length;
  const resolved = citizenReports.filter((report) => report.status === "Resolved").length;
  showToast("Complaint summary", `${citizenReports.length} total complaints · ${active} active · ${resolved} resolved.`);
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
let stopRealtime = null;

async function refreshComplaints() {
  const rows = await window.civicBackend.listComplaints(window.civicBackend.profile?.role);
  issues = rows;
  citizenReports.splice(0, citizenReports.length, ...rows);
  document.getElementById("queueCount").textContent = String(issues.filter((row) => row.status !== "Resolved").length);
  renderTable();
  if (currentPortal === "citizen") renderCitizenReports();
  if (currentPortal === "authority") {
    updateAuthorityMetrics();
    if (!alternateView.hidden && document.querySelector('.nav-item[data-view="queue"].active')) setView("queue");
  }
}

function updateAuthorityMetrics() {
  const allReports = citizenReports;
  const values = document.querySelectorAll(".metric-value");
  const footers = document.querySelectorAll(".metric-foot");
  if (values[0]) values[0].textContent = String(allReports.filter((row) => !row.archivedAt && row.status !== "Resolved").length);
  if (values[1]) values[1].textContent = String(allReports.filter((row) => !row.archivedAt && row.priority === "Critical" && row.status !== "Resolved").length);
  if (values[2]) values[2].textContent = "—";
  if (values[3]) values[3].textContent = allReports.length ? `${Math.round((allReports.filter((row) => row.resolved).length / allReports.length) * 100)}%` : "—";
  if (footers[0]) footers[0].textContent = `${allReports.length} total complaints`;
  if (footers[1]) footers[1].textContent = `${allReports.filter((row) => row.status === "Under Verification").length} pending verification`;
  if (footers[2]) footers[2].textContent = "Response time not yet calculated";
  if (footers[3]) footers[3].textContent = "Based on stored complaints";
  const donutValue = document.querySelector(".donut strong");
  if (donutValue) donutValue.textContent = String(allReports.length);
  const groupedCategories = groupCounts(allReports, (report) => report.category || "Uncategorized");
  const categoryLegend = document.querySelector(".legend");
  if (categoryLegend) {
    categoryLegend.innerHTML = groupedCategories.length
      ? groupedCategories.slice(0, 4).map(([category, count]) => `<div><i class="legend-dot infrastructure"></i><span>${escapeHTML(category)}</span><strong>${count}</strong></div>`).join("")
      : `<div style="display:block;color:#929dab">No complaint data yet.</div>`;
  }
  const duplicates = allReports.filter((report) => report.confirmations > 1);
  const insightList = document.querySelector(".insight-list");
  if (insightList) {
    insightList.innerHTML = duplicates.length
      ? duplicates.slice(0, 3).map((report) => `<div class="insight-item"><div class="insight-icon amber-bg">↗</div><div><strong>Repeated community reports</strong><p>${escapeHTML(report.complaintId)} · ${report.confirmations} confirmations</p></div></div>`).join("")
      : `<div style="height:170px;display:grid;place-content:center;text-align:center;color:#929dab;font-size:10px">${allReports.length ? "No duplicate clusters detected yet." : "Insights appear after verified reports arrive."}</div>`;
  }
  const events = allReports.flatMap((report) => (report.history || []).map((event) => ({ ...event, complaintId: report.complaintId })))
    .filter((event) => event.created_at)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 3);
  const activityList = document.querySelector(".activity-list");
  if (activityList) {
    activityList.innerHTML = events.length
      ? events.map((event) => `<div class="activity"><div class="activity-avatar green">CP</div><p><strong>${escapeHTML(event.new_status)}</strong> · ${escapeHTML(event.complaintId)}<time>${escapeHTML(new Date(event.created_at).toLocaleString())}</time></p></div>`).join("")
      : `<div style="height:120px;display:grid;place-content:center;text-align:center;color:#929dab;font-size:10px">Team activity will appear here.</div>`;
  }
}

function groupCounts(items, keyFn) {
  const counts = new Map();
  for (const item of items) {
    const key = String(keyFn(item) || "Unassigned");
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

async function loadProfileAndEnter(portal, user) {
  try {
    const profile = await window.civicBackend.getProfile(user.id);
    if (portal === "authority" && !["owner", "authority"].includes(profile.role)) {
      showToast("Authority access denied", "This account does not have an authority role. Ask the platform owner to provision access.");
      return;
    }
    if (portal === "citizen" && profile.role !== "citizen") {
      showToast("Citizen account required", "Use a citizen account for citizen reports.");
      return;
    }
    window.civicBackend.user = user;
    window.civicBackend.profile = profile;
    await refreshComplaints();
    if (stopRealtime) stopRealtime();
    stopRealtime = window.civicBackend.subscribe(profile.role, async () => {
      try {
        await refreshComplaints();
        addNotification("Complaint updates", "The complaint list was updated from the cloud.");
      } catch (error) {
        showToast("Update unavailable", error.message || "Could not refresh complaints.");
      }
    });
    if (portal === "citizen") openCitizenPortal();
    else openAuthorityPortal();
    const displayName = profile.full_name || user.user_metadata?.full_name || user.email;
    document.querySelector(".profile strong").textContent = displayName;
  } catch (error) {
    showToast("Account setup incomplete", error.message || "Could not load your profile. Contact the platform owner.");
  }
}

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
            ${renderComplaintHistory(report.history)}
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
  citizenView.querySelectorAll("[data-support-id]").forEach((button) => button.addEventListener("click", async () => {
    const report = citizenReports.find((item) => String(item.id) === button.dataset.supportId);
    if (!report) return;
    try {
      await window.civicBackend.supportComplaint(report.id);
      await refreshComplaints();
      addNotification("Complaint supported", `${report.complaintId} now has your confirmation.`);
    } catch (error) {
      showToast("Could not support report", error.message || "This report may already have your support.");
    }
  }));
  citizenView.querySelectorAll("[data-reopen-id]").forEach((button) => button.addEventListener("click", async () => {
    const report = citizenReports.find((item) => String(item.id) === button.dataset.reopenId);
    if (!report) return;
    const note = window.prompt("What is still unresolved? (optional)") || "Citizen reports issue persists";
    try {
      await window.civicBackend.reopenComplaint(report.id, note);
      await refreshComplaints();
      addNotification("Complaint reopened", `${report.complaintId} was reopened for review.`);
    } catch (error) {
      showToast("Could not reopen complaint", error.message || "The complaint could not be reopened.");
    }
  }));
  citizenView.querySelectorAll("[data-rating]").forEach((button) => button.addEventListener("click", async () => {
    const rating = Number(button.dataset.rating);
    const report = citizenReports.find((item) => String(item.id) === button.closest("[data-rating-id]").dataset.ratingId);
    if (!report) return;
    try {
      await window.civicBackend.submitFeedback(report.id, rating);
      addNotification("Resolution feedback", `Thank you for rating this resolution ${rating}/5.`);
      showToast("Feedback saved", "Your rating has been added to the complaint.");
    } catch (error) {
      showToast("Could not save feedback", error.message || "Feedback could not be saved.");
    }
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
  document.querySelector(".profile strong").textContent = window.civicBackend.profile?.full_name || window.civicBackend.user?.email || "Citizen";
  document.querySelector(".profile small").textContent = "Citizen account";
  document.querySelector(".avatar").textContent = (window.civicBackend.profile?.full_name || window.civicBackend.user?.email || "C").slice(0, 2).toUpperCase();
  renderCitizenReports();
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.remove("active"));
  document.querySelector('[data-citizen-view="myissues"]').classList.add("active");
}

function openAuthorityPortal() {
  currentPortal = "authority";
  portalChooser.hidden = true;
  appShell.hidden = false;
  appShell.className = "app-shell authority-mode";
  citizenView.hidden = true;
  document.getElementById("queueCount").textContent = String(issues.filter((issue) => issue.status !== "Resolved").length);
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
  if (insightList) insightList.innerHTML = `<div style="height:170px;display:grid;place-content:center;text-align:center;color:#929dab;font-size:10px"><strong style="color:#69778a;margin-bottom:5px">No complaint signals yet</strong>Signals appear after reports arrive.</div>`;
  const activityList = document.querySelector(".activity-list");
  if (activityList) activityList.innerHTML = `<div style="height:120px;display:grid;place-content:center;text-align:center;color:#929dab;font-size:10px">Team activity will appear here.</div>`;
  const profile = window.civicBackend.profile;
  document.querySelector(".profile strong").textContent = profile?.full_name || window.civicBackend.user?.email || "Authority";
  document.querySelector(".profile small").textContent = profile?.department || (profile?.role === "owner" ? "Platform owner" : "Authority account");
  document.querySelector(".avatar").textContent = (profile?.full_name || window.civicBackend.user?.email || "A").slice(0, 2).toUpperCase();
  updateAuthorityMetrics();
}

const loginModal = document.getElementById("loginModal");
let selectedPortal = null;
let authMode = "signin";

function loginField(label, name, type = "text", placeholder = "") {
  return `<label>${label}<input name="${name}" type="${type}" required placeholder="${placeholder}" /></label>`;
}

function renderLoginForm() {
  const form = document.getElementById("loginForm");
  const setupNotice = document.getElementById("loginSetupNotice");
  const citizen = selectedPortal === "citizen";
  document.getElementById("loginKicker").textContent = citizen ? "CITIZEN ACCOUNT" : "AUTHORIZED PERSONNEL";
  document.getElementById("loginTitle").textContent = citizen ? "Sign in to report issues" : "Authority sign in";
  document.getElementById("loginCopy").textContent = citizen
    ? "Sign in or create an account to start reporting concerns."
    : "Access is limited to verified municipal personnel.";
  document.getElementById("authTabs").hidden = !citizen;
  setupNotice.hidden = window.civicBackend.configured;
  setupNotice.textContent = window.civicBackend.configured
    ? ""
    : "Sign-in and account creation are unavailable because this website is not connected to its Supabase database yet. The site owner must configure the Supabase project URL and publishable key before accounts can be used.";

  if (authMode === "signin") {
    form.innerHTML = citizen
      ? `${loginField("Email address", "email", "email", "you@example.com")}${loginField("Password", "password", "password", "Enter your password")}<button class="submit-button" type="submit">Sign in <span>→</span></button>`
      : `${loginField("Official email", "email", "email", "name@city.gov")}${loginField("Password", "password", "password", "Enter your password")}<button class="submit-button" type="submit">Secure sign in <span>→</span></button>`;
  } else {
    form.innerHTML = `${loginField("Full name", "name", "text", "Your full name")}<div class="login-row">${loginField("Email address", "email", "email", "you@example.com")}${loginField("Phone number", "phone", "tel", "+1 555 000 0000")}</div>${loginField("Password", "password", "password", "Create a password")}<button class="submit-button" type="submit">Create citizen account <span>→</span></button>`;
  }
  form.querySelectorAll("input").forEach((input) => {
    const label = input.closest("label");
    if (label) input.setAttribute("aria-label", label.firstChild.textContent.trim());
  });
  const submitButton = form.querySelector("[type='submit']");
  if (submitButton) submitButton.disabled = !window.civicBackend.configured;
}

async function showLogin(portal) {
  selectedPortal = portal;
  authMode = "signin";
  document.querySelectorAll(".auth-tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.auth === "signin"));
  if (!window.civicBackend.configured) {
    showToast("Login unavailable", "The site is not connected to its Supabase database yet.");
  }
  if (window.civicBackend.user) {
    await loadProfileAndEnter(portal, window.civicBackend.user);
    return;
  }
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

document.getElementById("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!window.civicBackend.configured) {
    renderLoginForm();
    return;
  }
  const form = event.currentTarget;
  const data = new FormData(form);
  const button = form.querySelector("[type='submit']");
  button.disabled = true;
  try {
    if (authMode === "signup") {
      const result = await window.civicBackend.auth.signUp({
        email: data.get("email"),
        password: data.get("password"),
        fullName: data.get("name"),
        phone: data.get("phone")
      });
      if (!result.session) {
        loginModal.hidden = true;
        showToast("Check your email", "Confirm your address, then sign in to submit reports.");
        return;
      }
      await loadProfileAndEnter("citizen", result.user);
    } else {
      const user = await window.civicBackend.auth.signIn(data.get("email"), data.get("password"));
      await loadProfileAndEnter(selectedPortal, user);
    }
    if (window.civicBackend.user) loginModal.hidden = true;
  } catch (error) {
    showToast("Sign-in failed", error.message || "Authentication could not be completed.");
  } finally {
    button.disabled = false;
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
  citizenView.innerHTML = `<section class="nearby-grid"><div class="mini-map"><div class="mini-map-grid"></div><div id="nearbyMarkers"></div></div><div class="nearby-list"><div class="panel-head" style="border:0;padding:0 0 10px"><div><p class="panel-kicker">NEARBY</p><h2>Community reports</h2></div></div><button id="loadNearby" class="authority-resolve">Use my location to find issues nearby</button><div id="nearbyResults" class="nearby-item">Only approximate locations are shown to protect reporter privacy.</div></div></section>`;
  document.getElementById("loadNearby").addEventListener("click", () => {
    if (!navigator.geolocation) {
      showToast("Location unavailable", "This browser does not support GPS location.");
      return;
    }
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        const reports = await window.civicBackend.nearbyComplaints(coords.latitude, coords.longitude, 5);
        document.getElementById("nearbyMarkers").innerHTML = reports.map((report) => {
          const x = Math.max(8, Math.min(92, 50 + (report.approximate_longitude - coords.longitude) * 700));
          const y = Math.max(8, Math.min(92, 50 - (report.approximate_latitude - coords.latitude) * 900));
          return `<i class="map-marker" style="left:${x}%;top:${y}%" title="${escapeHTML(report.category)} · ${escapeHTML(report.status)}"></i>`;
        }).join("");
        document.getElementById("nearbyResults").innerHTML = reports.length
          ? reports.map((report) => `<div class="nearby-item"><strong>${escapeHTML(report.complaint_id)} · ${escapeHTML(report.category)}</strong><p>${escapeHTML(report.status)} · ${escapeHTML(report.duplicate_count)} confirmations</p><button class="authority-resolve" data-nearby-support="${escapeHTML(report.id)}">Support this issue</button></div>`).join("")
          : `<div class="nearby-item">No active civic issues with shared GPS coordinates were found within 5 km.</div>`;
        citizenView.querySelectorAll("[data-nearby-support]").forEach((button) => button.addEventListener("click", async () => {
          try {
            await window.civicBackend.supportComplaint(button.dataset.nearbySupport);
            await refreshComplaints();
            button.disabled = true;
            button.textContent = "Supported";
          } catch (error) {
            showToast("Could not support report", error.message || "This issue may already have your support.");
          }
        }));
      } catch (error) {
        showToast("Nearby issues unavailable", error.message || "Could not retrieve nearby reports.");
      }
    }, () => showToast("Location permission needed", "Allow location access to find nearby reports."), { enableHighAccuracy: true, timeout: 10000 });
  });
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
switchPortal.addEventListener("click", async () => {
  if (!window.confirm("Sign out of Civic Priority AI?")) return;
  try {
    if (stopRealtime) stopRealtime();
    if (window.civicBackend.configured) await window.civicBackend.auth.signOut();
    window.civicBackend.user = null;
    window.civicBackend.profile = null;
    issues = [];
    citizenReports.splice(0, citizenReports.length);
    appShell.hidden = true;
    citizenView.hidden = true;
    portalChooser.hidden = false;
  } catch (error) {
    showToast("Could not sign out", error.message || "Supabase sign out failed.");
  }
});

document.getElementById("languageToggle").addEventListener("click", (event) => {
  currentLanguage = currentLanguage === "en" ? "kn" : "en";
  event.currentTarget.textContent = currentLanguage === "en" ? "EN" : "ಕನ್ನಡ";
  document.querySelector(".chooser-content h1").textContent = translations[currentLanguage].choose;
  document.querySelector(".citizen-card strong").textContent = translations[currentLanguage].citizen;
  document.querySelector(".authority-card strong").textContent = translations[currentLanguage].authority;
  showToast(currentLanguage === "en" ? "Language changed" : "ಭಾಷೆ ಬದಲಾಯಿಸಲಾಗಿದೆ", currentLanguage === "en" ? "English is active." : "Kannada interface labels are active.");
});

document.getElementById("notificationsButton").addEventListener("click", async () => {
  const panel = document.getElementById("notificationsPanel");
  panel.hidden = false;
  try {
    const saved = await window.civicBackend.listNotifications();
    const list = document.getElementById("notificationsList");
    list.innerHTML = saved.length
      ? saved.map((item) => `<div class="notification-item"><strong>${escapeHTML(item.title)}</strong><span>${escapeHTML(item.message)}</span><br><time>${escapeHTML(new Date(item.created_at).toLocaleString())}</time></div>`).join("")
      : `<div class="empty-notification">No new notifications</div>`;
    await window.civicBackend.markNotificationsRead(saved.filter((item) => !item.read_at).map((item) => item.id));
  } catch (error) {
    showToast("Notifications unavailable", error.message || "Could not load cloud notifications.");
  }
  const dot = document.querySelector(".notification-dot");
  if (dot) dot.style.display = "none";
});
document.getElementById("closeNotifications").addEventListener("click", () => {
  document.getElementById("notificationsPanel").hidden = true;
});

document.getElementById("helpButton").addEventListener("click", () => showToast("Civic support", "Choose a portal to continue."));

if (window.civicBackend.configured) {
  window.civicBackend.auth.onChange((_event, session) => {
    window.civicBackend.user = session?.user || null;
    if (!session) window.civicBackend.profile = null;
  });
  window.civicBackend.auth.getUser().then((user) => {
    window.civicBackend.user = user;
  }).catch(() => {
    window.civicBackend.user = null;
  });
}

const resolveModal = document.getElementById("resolveModal");
document.getElementById("closeResolveModal").addEventListener("click", () => resolveModal.hidden = true);
resolveModal.addEventListener("click", (event) => { if (event.target === resolveModal) resolveModal.hidden = true; });

async function openAuthorityIssue(issue) {
  if (!["owner", "authority"].includes(window.civicBackend.profile?.role)) {
    showToast("Authority access required", "Only authorized personnel can manage complaints.");
    return;
  }
  selectedAuthorityIssue = { id: issue.id, complaintId: issue.complaintId, title: issue.title, location: issue.area, photo: issue.photo, description: issue.description, archivedAt: issue.archivedAt };
  const preview = document.getElementById("authorityIssuePreview");
  const duplicateCount = issue.confirmations || 1;
  const departmentMap = {
    Pothole: "Road Maintenance",
    "Garbage accumulation": "Sanitation Department",
    "Damaged streetlight": "Electrical Department",
    "Water leakage": "Water Supply Department",
    Drainage: "Drainage Department",
    "Public infrastructure": "Road Maintenance"
  };
  const recommendedDepartment = departmentMap[issue.category] || "Road Maintenance";
  const form = document.getElementById("resolveForm");
  form.elements.status.value = issue.status === "Submitted" ? "Under Verification" : issue.status;
  form.elements.department.value = issue.department || recommendedDepartment;
  form.elements.resolvedLocation.value = issue.area || "";
  form.elements.deadline.value = issue.deadline || "";
  form.elements.resolutionNotes.value = issue.resolution_details || "";
  form.elements.locationVerified.checked = Boolean(issue.location_verified);
  try {
    const workers = await window.civicBackend.listWorkforce();
    form.elements.worker.innerHTML = `<option value="">Unassigned</option>${workers.map((worker) => `<option value="${escapeHTML(worker.user_id)}">${escapeHTML(worker.full_name || worker.user_id)} · ${escapeHTML(worker.department || worker.role)}</option>`).join("")}`;
    form.elements.worker.value = issue.worker || "";
  } catch (error) {
    showToast("Workforce unavailable", error.message || "Could not load worker assignments.");
  }
  const before = issue.beforePhoto ? `<a href="${escapeHTML(issue.beforePhoto)}" target="_blank" rel="noopener">View before-repair photo</a>` : "";
  const reasons = Array.isArray(issue.priorityReasons) ? issue.priorityReasons.map(escapeHTML).join(" · ") : "Rule-based severity/category calculation";
  preview.className = "authority-preview ai-preview";
  const mapLink = issue.latitude != null && issue.longitude != null
    ? `<a href="https://www.openstreetmap.org/?mlat=${encodeURIComponent(issue.latitude)}&mlon=${encodeURIComponent(issue.longitude)}#map=17/${encodeURIComponent(issue.latitude)}/${encodeURIComponent(issue.longitude)}" target="_blank" rel="noopener">Open GPS location map</a>`
    : "No GPS coordinates provided";
  preview.innerHTML = `${issue.photo ? `<img src="${escapeHTML(issue.photo)}" alt="Citizen-uploaded issue photo">` : ""}<p><strong>${escapeHTML(issue.complaintId || issue.title)}</strong><br><strong>Citizen report:</strong> ${escapeHTML(issue.description || issue.title)}</p><p><b>AI recommendation (rule-based):</b> ${escapeHTML(issue.score)} / 100 · ${escapeHTML(issue.priority)}<br><b>Reasons:</b> ${reasons}<br><b>Recommended department:</b> ${escapeHTML(recommendedDepartment)}<br><b>Coordinates:</b> ${issue.latitude != null && issue.longitude != null ? `${escapeHTML(issue.latitude)}, ${escapeHTML(issue.longitude)}` : "Not provided"}<br>${mapLink}<br>${before}${issue.resolutionPhoto ? `<br><a href="${escapeHTML(issue.resolutionPhoto)}" target="_blank" rel="noopener">View resolution photo</a>` : ""}</p>${duplicateCount > 1 ? `<div class="duplicate-warning">${duplicateCount} citizen confirmations are grouped with this issue.</div>` : ""}`;
  document.getElementById("archiveComplaint").hidden = window.civicBackend.profile?.role !== "owner";
  document.getElementById("archiveComplaint").textContent = issue.archivedAt ? "Restore complaint" : "Archive complaint";
  document.getElementById("deleteComplaint").hidden = window.civicBackend.profile?.role !== "owner";
  resolveModal.hidden = false;
}

document.addEventListener("click", (event) => {
  const rowButton = event.target.closest("#issueTable .row-button, #queueTable .row-button, #allComplaintsTable .row-button");
  if (!rowButton) return;
  const row = rowButton.closest("tr");
  const issue = issues.find((item) => String(item.id) === row.dataset.issueId);
  if (!issue) {
    showToast("Issue unavailable", "Refresh the queue and select an active report.");
    return;
  }
  openAuthorityIssue(issue);
});

document.getElementById("resolveForm").addEventListener("submit", async (event) => {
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
  const status = String(data.get("status") || "Under Verification");
  const locationVerified = data.get("locationVerified") === "on";
  if (!selectedAuthorityIssue) {
    showToast("No issue selected", "Select an issue from the queue before updating it.");
    return;
  }
  if (!resolvedLocation || resolvedLocation.length > 200 || !locationVerified) {
    showToast("Verify the issue location", "Confirm the location and check the verification box before saving.");
    return;
  }
  if (status === "Resolved") {
    if (!resolutionNotes || !deadline) {
      showToast("Resolution details needed", "Enter completion notes and a completion date.");
      return;
    }
    if (!isAllowedImage(beforeFile)) {
      showImageValidationError(beforeFile);
      return;
    }
    if (!isAllowedImage(photoFile)) {
      showImageValidationError(photoFile);
      return;
    }
  }
  const button = form.querySelector("[type='submit']");
  button.disabled = true;
  try {
    await window.civicBackend.updateComplaint(selectedAuthorityIssue.id, {
      status,
      address: resolvedLocation,
      department,
      worker,
      deadline,
      resolutionDetails: resolutionNotes,
      locationVerified,
      beforePhoto: beforeFile?.size ? beforeFile : null,
      resolutionPhoto: photoFile?.size ? photoFile : null
    });
    const complaintId = selectedAuthorityIssue.complaintId;
    await refreshComplaints();
    resolveModal.hidden = true;
    selectedAuthorityIssue = null;
    document.getElementById("authorityIssuePreview").textContent = "";
    form.reset();
    addNotification(`Complaint ${status.toLowerCase()}`, `${complaintId} was updated.`);
    showToast("Complaint updated", `${complaintId} is now ${status.toLowerCase()}.`);
  } catch (error) {
    showToast("Could not update complaint", error.message || "Supabase rejected the update.");
  } finally {
    button.disabled = false;
  }
});

document.getElementById("archiveComplaint").addEventListener("click", async () => {
  if (window.civicBackend.profile?.role !== "owner" || !selectedAuthorityIssue) return;
  const shouldArchive = !selectedAuthorityIssue.archivedAt;
  if (!window.confirm(shouldArchive ? "Archive this complaint? It will be retained but removed from active views." : "Restore this complaint to active views?")) return;
  try {
    await window.civicBackend.archiveComplaint(selectedAuthorityIssue.id, shouldArchive);
    await refreshComplaints();
    resolveModal.hidden = true;
    selectedAuthorityIssue = null;
    showToast(shouldArchive ? "Complaint archived" : "Complaint restored", shouldArchive ? "The record remains in the database with an archive date." : "The record is available in active views again.");
  } catch (error) {
    showToast("Could not archive complaint", error.message || "Supabase rejected the request.");
  }
});

document.getElementById("deleteComplaint").addEventListener("click", async () => {
  if (window.civicBackend.profile?.role !== "owner" || !selectedAuthorityIssue) return;
  if (!window.confirm("Permanently delete this complaint and its photos? This cannot be undone.")) return;
  try {
    await window.civicBackend.deleteComplaint(selectedAuthorityIssue.id);
    await refreshComplaints();
    resolveModal.hidden = true;
    selectedAuthorityIssue = null;
    showToast("Complaint deleted", "The complaint record and stored photos were deleted.");
  } catch (error) {
    showToast("Could not delete complaint", error.message || "Supabase rejected the request.");
  }
});
