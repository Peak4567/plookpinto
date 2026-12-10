/**
 * Google Apps Script Web App สำหรับรับ Log จาก GitHub Actions ลง Google Sheet "PlookPinto | Log Update"
 *
 * วิธีติดตั้ง (ใช้เวลา 1 นาที ไม่ต้องสร้าง Google Cloud Project):
 * 1. เปิด Google Sheet -> เมนู Extensions (ส่วนขยาย) -> Apps Script
 * 2. วางโค้ดนี้แทนที่เนื้อหาเดิม (หากต้องการตั้งรหัสผ่าน ให้ใส่ใน WEBHOOK_SECRET ด้านล่างและตั้งใน GitHub Secret ชื่อ GSHEET_WEBHOOK_SECRET)
 * 3. กด Deploy (ทำให้ใช้งานได้) -> New deployment -> Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. คัดลอก Web app URL ไปใส่ใน GitHub Repository -> Settings -> Secrets and variables -> Actions -> New repository secret
 *    - Name: GSHEET_WEBHOOK_URL
 *    - Value: <Web app URL>
 */

const DETAIL_SHEET_NAME = 'รายละเอียดการอัปเดต';
const OVERVIEW_SHEET_NAME = 'ภาพรวมเวอร์ชั่น';
const WEBHOOK_SECRET = ''; // (Optional) ตั้งให้ตรงกับ GitHub Secret GSHEET_WEBHOOK_SECRET

function bumpSemver(current, hint) {
  const m = String(current || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  const major = m ? Number(m[1]) : 1;
  const minor = m ? Number(m[2]) : 2;
  const patch = m ? Number(m[3]) : 0;
  if (hint === 'major') return `v${major + 1}.0.0`;
  if (hint === 'minor') return `v${major}.${minor + 1}.0`;
  return `v${major}.${minor}.${patch + 1}`;
}

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents || '{}');
    if (WEBHOOK_SECRET && payload.secret !== WEBHOOK_SECRET) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const detailSheet = ss.getSheetByName(DETAIL_SHEET_NAME);
    const overviewSheet = ss.getSheetByName(OVERVIEW_SHEET_NAME);
    const entries = payload.entries || [];
    if (entries.length === 0) {
      return ContentService.createTextOutput(JSON.stringify({ ok: true, added: 0 }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // Read existing Log IDs and commit hashes to prevent duplicates
    const lastDetailRow = Math.max(detailSheet.getLastRow(), 1);
    const existingData = lastDetailRow > 1
      ? detailSheet.getRange(2, 1, lastDetailRow - 1, 11).getValues()
      : [];
    let maxLogNum = 0;
    const loggedHashes = {};
    existingData.forEach(function (row) {
      const m = String(row[0] || '').match(/^LOG-(\d+)$/i);
      if (m) maxLogNum = Math.max(maxLogNum, Number(m[1]));
      const note = String(row[10] || '');
      const matches = note.match(/\b[0-9a-f]{7,40}\b/gi) || [];
      matches.forEach(function (h) { loggedHashes[h.toLowerCase()] = true; });
    });

    const freshEntries = entries.filter(function (entry) {
      return !loggedHashes[String(entry.hash || '').toLowerCase()];
    });
    if (freshEntries.length === 0) {
      return ContentService.createTextOutput(JSON.stringify({ ok: true, added: 0, skipped: entries.length }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // Read existing versions in ภาพรวมเวอร์ชั่น
    const overviewVals = overviewSheet.getRange(1, 1, 30, 2).getValues();
    const existingVersions = [];
    let totalRow = -1;
    let filterRow = -1;
    for (let i = 0; i < overviewVals.length; i++) {
      const colB = String(overviewVals[i][1] || '').trim();
      if (colB === 'รวมทั้งหมด') totalRow = i + 1;
      if (colB === 'เลือกเวอร์ชั่น:') filterRow = i + 1;
      if (i >= 2 && (totalRow === -1 || i + 1 < totalRow) && /^v\d+\.\d+\.\d+$/.test(colB)) {
        existingVersions.push(colB);
      }
    }

    const latestVersion = existingVersions[0] || 'v1.2.0';
    const targetVersion = payload.explicitVersion || bumpSemver(latestVersion, payload.bumpHint || 'patch');

    // Append rows to รายละเอียดการอัปเดต
    const newRows = freshEntries.map(function (entry, idx) {
      const logId = 'LOG-' + String(maxLogNum + idx + 1).padStart(3, '0');
      return [
        logId,
        targetVersion,
        entry.date,
        entry.module,
        entry.type,
        entry.title,
        entry.details,
        entry.impact,
        entry.qaStatus || 'Released',
        entry.owner,
        entry.notes,
      ];
    });
    detailSheet.getRange(lastDetailRow + 1, 1, newRows.length, 11).setValues(newRows);

    // Add new version to ภาพรวมเวอร์ชั่น if needed
    if (existingVersions.indexOf(targetVersion) === -1 && totalRow > 3) {
      overviewSheet.insertRowAfter(3);
      overviewSheet.getRange(3, 2, 1, 9).copyTo(overviewSheet.getRange(4, 2, 1, 9));
      const allVersions = [targetVersion].concat(existingVersions).map(function (v) { return [v]; });
      overviewSheet.getRange(3, 2, allVersions.length, 1).setValues(allVersions);
      if (filterRow > 0) {
        overviewSheet.getRange(filterRow + 1, 3).setValue(targetVersion);
      }
    }

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, version: targetVersion, added: newRows.length })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
