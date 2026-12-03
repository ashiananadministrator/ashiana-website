/**
 * Ashiana Co-Operative Housing Society Ltd. — Committee Feedback Google Sheet Logger
 * Target Mailbox / Sheet Owner: committee@ashianasociety.com
 *
 * SETUP INSTRUCTIONS (2 minutes, logged in as committee@ashianasociety.com):
 * 1. Go to https://sheets.new while signed into Google as committee@ashianasociety.com
 *    (or open https://script.google.com -> New Project if you want setupFeedbackLogSheet() to create the Sheet).
 * 2. Open Extensions -> Apps Script, replace Code.gs with this entire file, and Save.
 * 3. Select `setupFeedbackLogSheet` in the toolbar and click Run once to create/format the "Feedback Log" sheet.
 * 4. Click Deploy -> New deployment -> Type: Web app:
 *      - Description: Ashiana Feedback Logger
 *      - Execute as: Me (committee@ashianasociety.com)
 *      - Who has access: Anyone
 * 5. Copy the Web App URL (https://script.google.com/macros/s/.../exec) and set:
 *      - In index.html: window.ASHIANA_SHEETS_WEBHOOK_URL = '<YOUR_WEB_APP_URL>';
 *      - Or in .env: GOOGLE_SHEETS_WEBHOOK_URL="<YOUR_WEB_APP_URL>"
 */

const SHEET_TITLE = "Ashiana CHS — Feedback Log (committee@ashianasociety.com)";
const TAB_NAME = "Feedback Log";
// Optional: if deploying from a secondary Gmail (when Google Workspace restricts "Anyone"),
// paste the target Google Sheet ID from its URL (/d/<SPREADSHEET_ID>/edit) below:
const TARGET_SPREADSHEET_ID = "";
const PROP_SPREADSHEET_ID = "FEEDBACK_LOG_SPREADSHEET_ID";
const PROP_NEXT_SEQ = "NEXT_FEEDBACK_SEQ";

const HEADERS = [
  "Feedback Number",
  "Reference Number",
  "Timestamp (IST)",
  "Name",
  "Building Number / Room Number",
  "Mobile",
  "Email",
  "Subject",
  "Message",
  "Source",
  "Status",
];

function getOrCreateSpreadsheet_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;

  if (TARGET_SPREADSHEET_ID && TARGET_SPREADSHEET_ID.trim().length > 0) {
    return SpreadsheetApp.openById(TARGET_SPREADSHEET_ID.trim());
  }

  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(PROP_SPREADSHEET_ID);
  if (savedId) {
    try {
      return SpreadsheetApp.openById(savedId);
    } catch (_) {
      // Fall through to recreate if deleted
    }
  }

  const created = SpreadsheetApp.create(SHEET_TITLE);
  props.setProperty(PROP_SPREADSHEET_ID, created.getId());
  return created;
}

function getOrCreateLogSheet_() {
  const ss = getOrCreateSpreadsheet_();
  let sheet = ss.getSheetByName(TAB_NAME);
  if (!sheet) {
    const sheets = ss.getSheets();
    sheet = sheets.length === 1 && sheets[0].getLastRow() === 0
      ? sheets[0].setName(TAB_NAME)
      : ss.insertSheet(TAB_NAME);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    const headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
    headerRange
      .setBackground("#0F3D33")
      .setFontColor("#FFFFFF")
      .setFontWeight("bold")
      .setVerticalAlignment("middle");
    sheet.setFrozenRows(1);

    const widths = [125, 230, 170, 180, 210, 150, 220, 240, 420, 120, 120];
    widths.forEach(function (w, idx) {
      sheet.setColumnWidth(idx + 1, w);
    });
  }

  return sheet;
}

function setupFeedbackLogSheet() {
  const ss = getOrCreateSpreadsheet_();
  const sheet = getOrCreateLogSheet_();
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty(PROP_NEXT_SEQ)) {
    props.setProperty(PROP_NEXT_SEQ, "1");
  }
  Logger.log("Feedback Log Sheet ready: %s (Tab: %s)", ss.getUrl(), sheet.getName());
  return ss.getUrl();
}

function formatSeq_(n) {
  var num = parseInt(n, 10);
  if (!num || num < 1) num = 1;
  var s = String(num);
  while (s.length < 4) s = "0" + s;
  return s;
}

function neutralizeFormulaCell_(value, allowLeadingPlusPhone) {
  var str = String(value == null ? "" : value).trim();
  if (!str) return "";
  if (allowLeadingPlusPhone && /^\+[\d\s()-]+$/.test(str)) {
    return str;
  }
  if (/^[=@+\-]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function doGet() {
  var feedbackCount = 0;
  try {
    var sheet = getOrCreateLogSheet_();
    feedbackCount = Math.max(0, sheet.getLastRow() - 1);
  } catch (_) {
    feedbackCount = 0;
  }
  return ContentService.createTextOutput(
    JSON.stringify({
      ok: true,
      service: "Ashiana Feedback Sheet Logger",
      feedbackCount: feedbackCount,
    })
  ).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
    var payload = JSON.parse(raw);

    var buildingRoom = String(payload.buildingRoom || payload.flat || "").trim();
    var name = String(payload.name || "").trim();
    var mobile = String(payload.mobile || "").trim();
    var email = String(payload.email || "").trim();
    var subject = String(payload.subject || "").trim();
    var message = String(payload.message || "").trim();

    if (!name || !buildingRoom || !mobile || !email || !message) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: "Missing mandatory feedback fields." })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var props = PropertiesService.getScriptProperties();
    var sheet = getOrCreateLogSheet_();

    var seqStr = payload.feedbackNumber ? formatSeq_(payload.feedbackNumber) : "";
    if (!seqStr) {
      var storedSeq = parseInt(props.getProperty(PROP_NEXT_SEQ) || "1", 10);
      var rowBasedSeq = Math.max(1, sheet.getLastRow());
      var currentSeq = Math.max(isNaN(storedSeq) ? 1 : storedSeq, rowBasedSeq);
      seqStr = formatSeq_(currentSeq);
      props.setProperty(PROP_NEXT_SEQ, String(currentSeq + 1));
    }

    var referenceNumber = String(payload.referenceNumber || ("FB-" + seqStr + " / " + buildingRoom)).trim();
    var timestampIst = String(
      payload.timestampIst ||
        Utilities.formatDate(new Date(), "Asia/Kolkata", "dd MMM yyyy, hh:mm a")
    );
    var source = String(payload.source || "ashianasociety.com").trim();

    var rowValues = [
      seqStr,
      neutralizeFormulaCell_(referenceNumber, false),
      timestampIst,
      neutralizeFormulaCell_(name, false),
      neutralizeFormulaCell_(buildingRoom, false),
      neutralizeFormulaCell_(mobile, true),
      neutralizeFormulaCell_(email, false),
      neutralizeFormulaCell_(subject, false),
      neutralizeFormulaCell_(message, false),
      source,
      "New",
    ];

    var nextRow = sheet.getLastRow() + 1;
    var range = sheet.getRange(nextRow, 1, 1, HEADERS.length);
    range.setNumberFormat("@");
    range.setValues([rowValues]);

    return ContentService.createTextOutput(
      JSON.stringify({
        ok: true,
        feedbackNumber: seqStr,
        feedbackCount: Math.max(1, nextRow - 1),
        referenceNumber: referenceNumber,
        rowNumber: nextRow,
        spreadsheetUrl: sheet.getParent().getUrl(),
      })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err && err.message ? err.message : err) })
    ).setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}
