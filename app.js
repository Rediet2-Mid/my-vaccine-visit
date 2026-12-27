// My Vaccine Visit
// The page has four parts, in this order:
//   1. SIGN-IN   finish the SMART sign-in and get a client
//   2. GET DATA  ask the FHIR server for this patient's records
//   3. SHOW      put the records on the page, being clear about gaps
//   4. SHARE     encrypt a summary and make a QR code

// The four kinds of record we load, and how each one is described.
var SECTIONS = [
  { type: "Immunization",       title: "Immunizations",              label: "vaccine",   loinc: "11369-6" },
  { type: "AllergyIntolerance", title: "Allergies and Intolerances", label: "allergy",   loinc: "48765-2" },
  { type: "MedicationRequest",  title: "Medication Summary",         label: "medicine",  loinc: "10160-0" },
  { type: "Condition",          title: "Problem List",               label: "condition", loinc: "11450-4" }
];

var record = null; // filled in after the data loads; used by the QR button

// ---------------------------------------------------------------- 1. SIGN-IN

// After sign-in the browser returns with ?code=... in the address.
// ready() trades that one-time code for an access token, and gives us a
// "client" that adds the token to every FHIR request.
var returnedFromSignIn = /[?&](code|error)=/.test(location.search);

FHIR.oauth2.ready().then(start, function (error) {
  byId("loading").hidden = true;
  byId("signed-out").hidden = false;
  // Opening the page without signing in is normal, so only show an
  // error if a sign-in was tried and did not work.
  if (returnedFromSignIn) showError("Sign-in did not finish. Please try again. (" + error.message + ")");
});

async function start(client) {
  try {
    byId("loading").textContent = "Getting your record…";
    record = await loadRecord(client);
    showRecord(record);
    showConnection(client);
  } catch (error) {
    console.error(error);
    byId("signed-out").hidden = false;
    showError("We could not open your record. Your sign-in may have expired. Please sign in again.");
  }
  byId("loading").hidden = true;
}

// --------------------------------------------------------------- 2. GET DATA

async function loadRecord(client) {
  // client.patient.id came back with the access token. It is the patient
  // chosen at sign-in, so we never type in or guess an id.
  var patient = await client.patient.read();
  var results = await Promise.all(SECTIONS.map(function (section) {
    return loadSection(client, section.type);
  }));
  var sections = {};
  SECTIONS.forEach(function (section, i) { sections[section.type] = results[i]; });
  return { patient: patient, sections: sections, server: client.state.serverUrl };
}

// Loads one kind of record and says HOW it went, not just what came back:
//   "ok"         records came back
//   "empty"      the server answered, but had nothing
//   "failed"     the request did not work
//   "no-access"  the patient or server did not grant this permission
async function loadSection(client, type) {
  if (!canRead(client.getState("tokenResponse.scope"), type)) {
    return { status: "no-access", items: [], partial: false };
  }
  try {
    var pages = await client.request(
      type + "?patient=" + encodeURIComponent(client.patient.id) + "&_count=100",
      { pageLimit: 5 } // follow "next page" links, up to 5 pages
    );
    pages = [].concat(pages);
    var items = [];
    pages.forEach(function (page) {
      (page.entry || []).forEach(function (entry) {
        var item = entry.resource;
        // Keep only the type we asked for, and drop records marked as mistakes.
        if (item && item.resourceType === type && !isMistake(item)) items.push(item);
      });
    });
    var lastPage = pages[pages.length - 1];
    var partial = (lastPage.link || []).some(function (link) { return link.relation === "next"; });
    return { status: items.length ? "ok" : "empty", items: items, partial: partial };
  } catch (error) {
    console.error(type, error);
    return { status: "failed", items: [], partial: false };
  }
}

// The server may grant fewer scopes than we asked for, so check what we got.
// Accepts the older style (patient/Condition.read) and the newer (patient/Condition.rs).
function canRead(grantedScopes, type) {
  if (!grantedScopes) return true; // server did not list them: try the request
  return grantedScopes.split(/\s+/).some(function (scope) {
    var match = scope.match(/^(?:patient|user)\/([^.]+)\.([^?]+)/);
    return match && (match[1] === type || match[1] === "*")
      && (match[2] === "read" || match[2] === "*" || /^c?ru?d?s$/.test(match[2]));
  });
}

// The Condition list also holds personal notes, such as housing, work or a
// criminal record. A vaccine clinic does not need those. In this sandbox they
// end in "(finding)", so we show them to the patient but never share them.
// Pregnancy is the exception, because it matters for vaccines.
function isPrivateNote(item) {
  var name = textOf(item.code);
  return item.resourceType === "Condition" && /\(finding\)$/.test(name) && !/pregnan/i.test(name);
}

function isShareable(item) { return !isPrivateNote(item); }

function isMistake(item) {
  return item.status === "entered-in-error"
    || codeOf(item.verificationStatus) === "entered-in-error";
}

// ------------------------------------------------------------------- 3. SHOW

function showRecord(record) {
  var patient = record.patient;
  byId("name").textContent = patientName(patient);
  byId("details").textContent = "Born " + (formatDate(patient.birthDate) || "date not recorded");

  SECTIONS.forEach(function (section) {
    showSection(section, record.sections[section.type]);
  });
  showChecks(record.sections);
  byId("record").hidden = false;
}

function showSection(section, result) {
  var box = byId(section.type);
  box.textContent = "";
  if (result.status !== "ok") {
    add(box, "p", missingMessage(section, result.status), "missing");
    return;
  }
  var lines = section.type === "Immunization"
    ? vaccineLines(result.items)
    : result.items.filter(isShareable).map(describe).sort(byCurrentThenName);

  addList(box, lines.filter(function (line) { return line.current; }),
    "No current entries. Any other entries are listed below.");

  var others = lines.filter(function (line) { return !line.current; });
  if (others.length) {
    var details = add(box, "details");
    add(details, "summary", "Past or other entries (" + others.length + ")");
    addList(details, others);
  }

  var notes = result.items.filter(isPrivateNote);
  if (notes.length) {
    var noteBox = add(box, "details");
    add(noteBox, "summary", "Personal notes, not shared with the clinic (" + notes.length + ")");
    add(noteBox, "p", "These are left out of the QR code. If one matters for your visit, tell your provider.");
    addList(noteBox, notes.map(describe).sort(byCurrentThenName));
  }
  if (result.partial) add(box, "p", "This list is long and may not be complete.", "missing");
}

// The most important wording in the app. "Nothing came back" must never
// be shown as "you have none".
function missingMessage(section, status) {
  if (status === "failed") return "We could not load your " + section.label + " records. This does not mean you have none.";
  if (status === "no-access") return "This app was not given permission to see your " + section.label + " records.";
  return "No " + section.label + " records were found. This does not mean you have none.";
}

function showChecks(sections) {
  var list = byId("checks");
  list.textContent = "";
  SECTIONS.forEach(function (section) {
    var result = sections[section.type];
    if (result.status === "ok" && !result.partial) return;
    var message = result.status === "ok"
      ? "Your " + section.label + " list may not be complete."
      : missingMessage(section, result.status);
    add(list, "li", message + " Tell your provider what you know.");
  });
  if (!list.children.length) {
    add(list, "li", "Records were found in all four sections. Read them and tell your provider if anything is wrong or missing.");
  }
}

// Puts repeat vaccines together: one line per vaccine, with every date.
function vaccineLines(items) {
  var groups = {};
  items.forEach(function (item) {
    var name = textOf(item.vaccineCode) || "Vaccine name not recorded";
    var given = item.status === "completed";
    var key = name + "|" + given;
    groups[key] = groups[key] || { name: name, current: given, dates: [] };
    groups[key].dates.push(item.occurrenceDateTime || "");
  });
  return Object.keys(groups).map(function (key) {
    var group = groups[key];
    group.dates.sort().reverse(); // newest first
    group.latest = group.dates[0];
    var dates = group.dates.map(function (date) { return formatDate(date) || "date not recorded"; });
    group.detail = group.current
      ? (dates.length === 1 ? "1 record: " : dates.length + " records: ") + dates.join("; ")
      : "Recorded as not given: " + dates.join("; ");
    return group;
  }).sort(function (a, b) { return b.latest.localeCompare(a.latest); });
}

// Turns one allergy, medicine or condition into a name and a detail line.
function describe(item) {
  if (item.resourceType === "MedicationRequest") {
    return {
      name: textOf(item.medicationCodeableConcept)
        || (item.medicationReference && item.medicationReference.display)
        || "Medicine name not recorded",
      current: item.status === "active",
      detail: joinParts(["Prescription " + (item.status || "status not recorded"),
        item.authoredOn && "written " + formatDate(item.authoredOn)])
    };
  }

  var status = codeOf(item.clinicalStatus);
  var verified = codeOf(item.verificationStatus);
  var ruledOut = verified === "refuted";
  // An unknown status stays in the main list, so nothing important is hidden.
  var current = !ruledOut && ["inactive", "resolved", "remission"].indexOf(status) === -1;
  var statusText = ruledOut ? "Ruled out" : capitalize(status) || "Status not recorded";

  if (item.resourceType === "AllergyIntolerance") {
    var reactions = [];
    (item.reaction || []).forEach(function (reaction) {
      (reaction.manifestation || []).forEach(function (m) { if (textOf(m)) reactions.push(textOf(m)); });
    });
    return {
      name: textOf(item.code) || "Allergy name not recorded",
      current: current,
      detail: joinParts([statusText,
        "reaction: " + (reactions.join(", ") || "not recorded"),
        item.criticality === "high" && "high risk"])
    };
  }
  return {
    // Drop the coding label at the end, such as "(disorder)".
    name: textOf(item.code).replace(/ \((disorder|finding|situation)\)$/, "") || "Condition name not recorded",
    current: current,
    detail: joinParts([statusText, item.onsetDateTime && "started " + formatDate(item.onsetDateTime)])
  };
}

// Shows the SMART settings in use. The access token is left out on purpose.
function showConnection(client) {
  var rows = [
    ["Launch type", "Patient standalone"],
    ["FHIR server (iss)", client.state.serverUrl],
    ["Client ID", client.state.clientId],
    ["Redirect URI", client.state.redirectUri],
    ["Permissions asked for", client.state.scope],
    ["Permissions granted", client.getState("tokenResponse.scope") || "Not listed by the server"],
    ["Patient ID", client.patient.id]
  ];
  rows.forEach(function (row) {
    add(byId("connection"), "dt", row[0]);
    add(byId("connection"), "dd", row[1] || "Not available");
  });
}

// ------------------------------------------------------------------ 4. SHARE

byId("share").addEventListener("click", async function () {
  var button = byId("share");
  var status = byId("share-status");
  button.disabled = true;
  try {
    status.textContent = "Encrypting your summary…";
    var link = await createHealthLink(buildSummary(record));
    byId("qr").textContent = "";
    byId("qr").hidden = false;
    new QRCode(byId("qr"), { text: link, width: 260, height: 260, correctLevel: QRCode.CorrectLevel.L });
    byId("share-link").href = link;
    byId("share-link-row").hidden = false;
    status.textContent = "Ready. The clinic can scan this code to open your summary.";
  } catch (error) {
    console.error(error);
    status.textContent = "The QR code could not be made. Please show this page to the clinic instead.";
  }
  button.disabled = false;
});

// Builds one FHIR document laid out like an International Patient Summary:
// a Composition (the table of contents), the Patient, then the records.
function buildSummary(record) {
  var now = new Date().toISOString();
  var patientUrl = record.server + "/Patient/" + record.patient.id;
  var entries = [{ fullUrl: patientUrl, resource: record.patient }];

  var sections = SECTIONS.map(function (section) {
    var result = record.sections[section.type];
    var part = { title: section.title, code: loinc(section.loinc, section.title) };
    if (result.status !== "ok") {
      // Carry the gap into the shared copy too, so the clinic sees it.
      var message = missingMessage(section, result.status);
      part.text = narrative([message]);
      part.emptyReason = {
        coding: [{ system: "http://terminology.hl7.org/CodeSystem/list-empty-reason", code: "unavailable", display: "Unavailable" }],
        text: message
      };
      return part;
    }
    var shared = result.items.filter(isShareable);
    var leftOut = result.items.length - shared.length;
    var lines = section.type === "Immunization" ? vaccineLines(shared) : shared.map(describe);
    var text = lines.map(function (line) { return line.name + " (" + line.detail + ")"; });
    // Tell the clinic that something was left out, without saying what.
    if (leftOut) text.push("Some personal notes were left out. Ask the patient if you need more.");
    if (!shared.length) {
      part.text = narrative(text);
      part.emptyReason = {
        coding: [{ system: "http://terminology.hl7.org/CodeSystem/list-empty-reason", code: "withheld", display: "Information Withheld" }]
      };
      return part;
    }
    if (result.partial) text.push("This list may not be complete.");
    part.text = narrative(text);
    part.entry = shared.map(function (item) {
      var url = record.server + "/" + item.resourceType + "/" + item.id;
      entries.push({ fullUrl: url, resource: item });
      return { reference: url };
    });
    return part;
  });

  entries.unshift({
    fullUrl: "urn:uuid:" + crypto.randomUUID(),
    resource: {
      resourceType: "Composition",
      status: "final",
      type: loinc("60591-5", "Patient summary Document"),
      subject: { reference: patientUrl },
      date: now,
      author: [{ display: "My Vaccine Visit (demo app)" }],
      title: "Patient summary for a vaccine visit",
      section: sections
    }
  });

  return {
    resourceType: "Bundle",
    type: "document",
    identifier: { system: "urn:ietf:rfc:3986", value: "urn:uuid:" + crypto.randomUUID() },
    timestamp: now,
    entry: entries
  };
}

// Makes a SMART Health Link: lock the summary with a new key, store the
// locked file, then put the file's address and the key inside the link.
// (From the starter app, tidied up.)
async function createHealthLink(summary) {
  var jose = await import("https://cdn.jsdelivr.net/npm/jose@4.15.5/+esm");
  var key = crypto.getRandomValues(new Uint8Array(32));
  var lockedFile = await new jose.CompactEncrypt(new TextEncoder().encode(JSON.stringify(summary)))
    .setProtectedHeader({ alg: "dir", enc: "A256GCM", cty: "application/fhir+json" })
    .encrypt(key);

  var host = "https://api.vaxx.link/api/shl";
  var created = await fetch(host, {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}"
  });
  if (!created.ok) throw new Error("Link server answered " + created.status);
  var place = await created.json();
  var uploaded = await fetch(host + "/" + encodeURIComponent(place.id) + "/file", {
    method: "POST",
    headers: { "content-type": "application/fhir+json", authorization: "Bearer " + place.managementToken },
    body: lockedFile
  });
  if (!uploaded.ok) throw new Error("Link server answered " + uploaded.status);

  // The key travels only in the link after the #, which browsers do not send to servers.
  var payload = { url: host + "/" + place.id, key: base64url(key), label: "Vaccine visit summary" };
  return "https://viewer.tcpdev.org/shlink.html#shlink:/"
    + base64url(new TextEncoder().encode(JSON.stringify(payload)));
}

// ------------------------------------------------------------- small helpers

byId("sign-out").addEventListener("click", function () {
  sessionStorage.clear(); // this is where the library keeps the access token
  location.href = "index.html";
});

function byId(id) { return document.getElementById(id); }

function add(parent, tag, text, className) {
  var node = document.createElement(tag);
  if (text) node.textContent = text; // textContent, so record text can't run as code
  if (className) node.className = className;
  parent.appendChild(node);
  return node;
}

function addList(parent, lines, emptyText) {
  if (!lines.length) { if (emptyText) add(parent, "p", emptyText); return; }
  var list = add(parent, "ul");
  lines.forEach(function (line) {
    add(add(list, "li", line.name), "span", line.detail, "sub");
  });
}

function showError(message) {
  byId("error").textContent = message;
  byId("error").hidden = false;
}

function textOf(concept) {
  if (!concept) return "";
  var coding = (concept.coding || [])[0] || {};
  return concept.text || coding.display || coding.code || "";
}

function codeOf(concept) {
  return ((concept && concept.coding || [])[0] || {}).code || "";
}

function patientName(patient) {
  var names = patient.name || [];
  var name = names.filter(function (n) { return n.use === "official"; })[0] || names[0];
  if (!name) return "Name not recorded";
  return name.text || (name.given || []).concat(name.family || []).join(" ") || "Name not recorded";
}

// FHIR dates can be just a year or a year and month. Show only what is there.
function formatDate(value) {
  if (!value) return "";
  var parts = value.slice(0, 10).split("-");
  var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return [parts[1] && months[parts[1] - 1], parts[2] && Number(parts[2]) + ",", parts[0]].filter(Boolean).join(" ");
}

function byCurrentThenName(a, b) { return (b.current - a.current) || a.name.localeCompare(b.name); }
function joinParts(parts) { return parts.filter(Boolean).join(", "); }
function capitalize(text) { return text.charAt(0).toUpperCase() + text.slice(1); }
function loinc(code, display) { return { coding: [{ system: "http://loinc.org", code: code, display: display }] }; }

function narrative(lines) {
  var safe = lines.map(function (line) {
    return "<li>" + line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</li>";
  });
  return { status: "generated", div: '<div xmlns="http://www.w3.org/1999/xhtml"><ul>' + safe.join("") + "</ul></div>" };
}

function base64url(bytes) {
  var binary = "";
  bytes.forEach(function (byte) { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
