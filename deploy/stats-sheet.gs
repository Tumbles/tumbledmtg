// The Google Apps Script web app that writes the site's statistics into a spreadsheet in its owner's Drive
// (apps/web/src/lib/stats.ts sends them). Deploy: Execute as "Me", access "Anyone"; only a sender who knows the
// secret whose SHA-256 is below is accepted, and the spreadsheet itself stays private.
var SECRET_SHA256 = "PUT_HASH_HERE";

function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(data.secret), Utilities.Charset.UTF_8);
  var hex = digest.map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join("");
  if (hex !== SECRET_SHA256) return reply({ ok: false });

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var book = spreadsheet();
    data.tabs.forEach(function (tab) {
      var sheet = book.getSheetByName(tab.name) || book.insertSheet(tab.name);
      var width = Math.max.apply(null, tab.rows.map(function (r) { return r.length; }));
      var values = tab.rows.map(function (r) {
        return r.concat(new Array(width - r.length).fill(""));
      });
      sheet.clearContents();
      sheet.getRange(1, 1, values.length, width).setValues(values);
    });
    var blank = book.getSheetByName("Sheet1");
    if (blank) book.deleteSheet(blank);
  } finally {
    lock.releaseLock();
  }
  return reply({ ok: true });
}

function spreadsheet() {
  var store = PropertiesService.getScriptProperties();
  var id = store.getProperty("spreadsheet");
  if (id) return SpreadsheetApp.openById(id);
  var book = SpreadsheetApp.create("TumbledMTG player one vs player two");
  store.setProperty("spreadsheet", book.getId());
  return book;
}

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
