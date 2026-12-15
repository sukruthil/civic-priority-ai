let issues = [];
let nextIssueId = 1;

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
  citizenReports.unshift({
    id: issueId,
    title,
    location,
    status: "Under review",
    progress: 18,
    detail: "Location verification pending",
    resolved: false,
    photo: photoUrl
  });
  issues.unshift({
    id: issueId,
    title,
    detail: "Citizen report",
    area: location,
    priority: "Review",
    age: "Just now",
    icon: "＋",
    score: 50,
    photo: photoUrl,
    description
  });
  document.getElementById("queueCount").textContent = String(Number(document.getElementById("queueCount").textContent) + 1);
  renderTable();
  if (typeof currentPortal !== "undefined" && currentPortal === "citizen") renderCitizenReports();
  modal.hidden = true;
  form.reset();
  showToast("Issue submitted", "Your report is ready for authority verification.");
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

function renderCitizenReports() {
  const reportCards = citizenReports.length ? citizenReports.map((report) => `
        <article class="report-card ${report.resolved ? "resolved" : ""}">
          <div class="report-photo">${report.photo ? `<img src="${escapeHTML(report.photo)}" alt="Photo of ${escapeHTML(report.title)}">` : ""}
            ${report.resolved ? '<span class="resolved-stamp">RESOLVED</span>' : '<span>◎</span>'}
          </div>
          <div class="report-body">
            <h3>${escapeHTML(report.title)}</h3>
            <p>◎ ${escapeHTML(report.location)}</p>
            <div class="report-status"><strong>${escapeHTML(report.status)}</strong><span>${escapeHTML(report.progress)}%</span></div>
            <div class="progress-track"><i style="width:${escapeHTML(report.progress)}%"></i></div>
            <p style="margin-top:10px;margin-bottom:0">${escapeHTML(report.detail)}</p>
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
switchPortal.addEventListener("click", () => {
  appShell.hidden = true;
  citizenView.hidden = true;
  portalChooser.hidden = false;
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
  selectedAuthorityIssue = { id: issue.id, title: issue.title, location: issue.area, photo: issue.photo, description: issue.description };
  const preview = document.getElementById("authorityIssuePreview");
  preview.innerHTML = issue?.photo
    ? `<img src="${escapeHTML(issue.photo)}" alt="Citizen-uploaded issue photo"><p><strong>Citizen report:</strong> ${escapeHTML(issue.description || title)}</p>`
    : `<p><strong>Citizen report:</strong> ${escapeHTML(issue?.description || title)}</p>`;
  resolveModal.hidden = false;
});

document.getElementById("resolveForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const resolvedLocation = String(data.get("resolvedLocation") || "").trim();
  const resolutionNotes = String(data.get("resolutionNotes") || "").trim();
  const photoFile = data.get("resolvedPhoto");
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
  const photoUrl = URL.createObjectURL(photoFile);
  const existing = citizenReports.find((report) => report.id === selectedAuthorityIssue.id);
  if (existing) {
    if (existing.photo?.startsWith("blob:")) URL.revokeObjectURL(existing.photo);
    existing.status = "Resolved";
    existing.progress = 100;
    existing.detail = resolutionNotes;
    existing.resolved = true;
    existing.photo = photoUrl;
    existing.location = resolvedLocation;
  } else {
    citizenReports.unshift({
      title: selectedAuthorityIssue?.title || "Civic issue",
      id: selectedAuthorityIssue.id,
      location: resolvedLocation,
      status: "Resolved",
      progress: 100,
      detail: resolutionNotes,
      resolved: true,
      photo: photoUrl
    });
  }
  const completedIssue = issues.find((issue) => issue.id === selectedAuthorityIssue.id);
  if (completedIssue?.photo?.startsWith("blob:")) URL.revokeObjectURL(completedIssue.photo);
  issues = issues.filter((issue) => issue.id !== selectedAuthorityIssue.id);
  renderTable();
  document.getElementById("queueCount").textContent = String(Math.max(0, issues.length));
  resolveModal.hidden = true;
  selectedAuthorityIssue = null;
  document.getElementById("authorityIssuePreview").textContent = "";
  form.reset();
  showToast("Issue resolved", "The completion photo is now visible to citizens.");
});
