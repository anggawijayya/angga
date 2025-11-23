const state = {
  staff: [],
  schedule: [],
  totals: [],
  daysInMonth: 0,
  year: new Date().getFullYear(),
  month: new Date().getMonth() + 1,
};

function init() {
  const monthInput = document.getElementById('month');
  monthInput.value = `${state.year}-${String(state.month).padStart(2, '0')}`;
  monthInput.addEventListener('change', (e) => {
    const [y, m] = e.target.value.split('-').map(Number);
    state.year = y;
    state.month = m;
  });

  document.getElementById('add-staff').addEventListener('click', addStaff);
  document.getElementById('generate').addEventListener('click', generateSchedule);
  document.getElementById('download').addEventListener('click', downloadExcel);
  renderStaffList();
}

document.addEventListener('DOMContentLoaded', init);

function parseRequestDays(value, maxDay) {
  if (!value) return [];
  return value
    .split(',')
    .map((d) => Number(d.trim()))
    .filter((d) => Number.isInteger(d) && d >= 1 && (!maxDay || d <= maxDay));
}

function addStaff() {
  const name = document.getElementById('staff-name').value.trim();
  const unit = document.getElementById('staff-unit').value;
  const requests = parseRequestDays(document.getElementById('staff-requests').value);

  if (!name) {
    alert('氏名を入力してください');
    return;
  }

  state.staff.push({ name, unit, requests });
  document.getElementById('staff-name').value = '';
  document.getElementById('staff-requests').value = '';
  renderStaffList();
}

function removeStaff(name) {
  state.staff = state.staff.filter((s) => s.name !== name);
  renderStaffList();
}

function renderStaffList() {
  const container = document.getElementById('staff-list');
  if (!state.staff.length) {
    container.innerHTML = '<p class="hint">スタッフを追加してください。</p>';
    return;
  }

  container.innerHTML = state.staff
    .map(
      (s) => `
      <div class="staff-row">
        <div class="name">${s.name}</div>
        <div>${s.unit}</div>
        <div>${s.requests.length ? 'リクエスト: ' + s.requests.join(',') : 'リクエストなし'}</div>
        <div><button data-name="${s.name}">削除</button></div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => removeStaff(btn.dataset.name));
  });
}

function createEmptyRecord(staff, days) {
  return {
    ...staff,
    schedule: Array(days + 1).fill(null),
    counts: {
      '早A': 0,
      '日B': 0,
      '遅B': 0,
      '遅D': 0,
      '夜勤': 0,
      公: 0,
      total: 0,
    },
    requestSet: new Set(staff.requests || []),
    nightStreak: 0,
    nextNightDay: null,
  };
}

function getDaysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function isAvailable(record, day) {
  return !record.schedule[day];
}

function markRest(record, day, options = {}) {
  if (!record.schedule[day]) {
    record.schedule[day] = options.request ? '公*' : '公';
    record.counts['公'] += 1;
  }
}

function assignNight(records, day) {
  let candidate = records.find((r) => r.nextNightDay === day && isAvailable(r, day));
  if (!candidate) {
    const sorted = [...records].sort((a, b) => {
      if (a.counts['夜勤'] !== b.counts['夜勤']) return a.counts['夜勤'] - b.counts['夜勤'];
      return a.counts.total - b.counts.total;
    });
    candidate = sorted.find((r) => isAvailable(r, day));
  }

  if (!candidate) return null;

  candidate.schedule[day] = '夜勤';
  candidate.counts['夜勤'] += 1;
  candidate.counts.total += 1;

  if (candidate.nightStreak === 1) {
    candidate.nightStreak = 0;
    candidate.nextNightDay = null;
    const restDay = day + 1;
    if (restDay < candidate.schedule.length) {
      markRest(candidate, restDay);
    }
  } else {
    candidate.nightStreak = 1;
    candidate.nextNightDay = day + 1;
  }
  return candidate;
}

function pickStaff(records, day, filterFn) {
  const candidates = records
    .filter((r) => isAvailable(r, day) && filterFn(r))
    .sort((a, b) => {
      if (a.counts.total !== b.counts.total) return a.counts.total - b.counts.total;
      return a.name.localeCompare(b.name, 'ja');
    });
  return candidates[0] || null;
}

function ensureBaseHolidays(record, days) {
  const target = 10;
  let offCount = record.counts['公'];
  let day = 1;
  while (offCount < target && day <= days) {
    if (!record.schedule[day]) {
      markRest(record, day);
      offCount += 1;
      const next = day + 1;
      if (offCount < target && next <= days && !record.schedule[next]) {
        markRest(record, next);
        offCount += 1;
        day = next + 1;
        continue;
      }
    }
    day += 1;
  }
}

function applyRequests(record, days) {
  record.requestSet.forEach((req) => {
    if (req >= 1 && req <= days) {
      markRest(record, req, { request: true });
    }
  });
}

function assignRestAfterRequests(records, days) {
  records.forEach((rec) => {
    applyRequests(rec, days);
    ensureBaseHolidays(rec, days);
  });
}

function buildSchedule(staffList, year, month) {
  const days = getDaysInMonth(year, month);
  const records = staffList.map((s) => createEmptyRecord(s, days));
  assignRestAfterRequests(records, days);

  for (let day = 1; day <= days; day += 1) {
    assignNight(records, day);

    const dayB = pickStaff(records, day, () => true);
    if (dayB) {
      const unitLabel = dayB.unit === 'ダイヤモンド' ? 'ダ' : 'サ';
      dayB.schedule[day] = `日B(${unitLabel})`;
      dayB.counts['日B'] += 1;
      dayB.counts.total += 1;
    }

    const earlyDiamond = pickStaff(records, day, (r) => r.unit === 'ダイヤモンド');
    if (earlyDiamond) {
      earlyDiamond.schedule[day] = '早A';
      earlyDiamond.counts['早A'] += 1;
      earlyDiamond.counts.total += 1;
    }

    const earlySango = pickStaff(records, day, (r) => r.unit === 'サンゴ');
    if (earlySango) {
      earlySango.schedule[day] = '早A';
      earlySango.counts['早A'] += 1;
      earlySango.counts.total += 1;
    }

    const lateUnitForB = dayB ? dayB.unit : null;
    const lateBUnit = lateUnitForB || 'ダイヤモンド';
    const lateDUnit = lateBUnit === 'ダイヤモンド' ? 'サンゴ' : 'ダイヤモンド';

    const lateB = pickStaff(records, day, (r) => r.unit === lateBUnit);
    if (lateB) {
      const unitLabel = lateB.unit === 'ダイヤモンド' ? 'ダ' : 'サ';
      lateB.schedule[day] = `遅B(${unitLabel})`;
      lateB.counts['遅B'] += 1;
      lateB.counts.total += 1;
    }

    const lateD = pickStaff(records, day, (r) => r.unit === lateDUnit);
    if (lateD) {
      const unitLabel = lateD.unit === 'ダイヤモンド' ? 'ダ' : 'サ';
      lateD.schedule[day] = `遅D(${unitLabel})`;
      lateD.counts['遅D'] += 1;
      lateD.counts.total += 1;
    }
  }

  records.forEach((rec, idx) => {
    for (let day = 1; day <= days; day += 1) {
      if (!rec.schedule[day]) {
        markRest(rec, day);
      }
    }
    rec.index = idx;
  });

  return { records, days };
}

function renderTotals(records) {
  const container = document.getElementById('total-list');
  container.innerHTML = records
    .map((r) => {
      const totalShifts = r.counts.total;
      return `
        <div class="card">
          <h3>${r.name}</h3>
          <div class="badge">${r.unit}</div>
          <div>総シフト: <strong>${totalShifts}</strong></div>
          <div class="muted">早A: ${r.counts['早A']} / 日B: ${r.counts['日B']} / 遅B: ${r.counts['遅B']} / 遅D: ${r.counts['遅D']} / 夜勤: ${r.counts['夜勤']} / 公: ${r.counts['公']}</div>
        </div>
      `;
    })
    .join('');
}

function renderResult(records, days) {
  const container = document.getElementById('result');
  const headerCells = ['スタッフ'];
  for (let d = 1; d <= days; d += 1) headerCells.push(`${d}日`);

  const rows = records
    .map((rec) => {
      const cells = [`<th class="sticky">${rec.name}</th>`];
      for (let d = 1; d <= days; d += 1) {
        const val = rec.schedule[d];
        const isRequest = val === '公*';
        const display = isRequest ? '公' : val || '';
        const cls = isRequest ? 'tag-request' : val === '公' ? 'muted' : '';
        cells.push(`<td class="${cls}">${display}</td>`);
      }
      return `<tr>${cells.join('')}</tr>`;
    })
    .join('');

  container.innerHTML = `
    <div class="table-wrapper">
      <table id="schedule-table">
        <thead><tr>${headerCells.map((h, i) => `<th class="${i === 0 ? 'sticky' : ''}">${h}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function generateSchedule() {
  if (!state.staff.length) {
    alert('スタッフを追加してください');
    return;
  }
  const monthVal = document.getElementById('month').value;
  if (!monthVal) {
    alert('対象月を選択してください');
    return;
  }
  const [year, month] = monthVal.split('-').map(Number);
  state.year = year;
  state.month = month;

  const { records, days } = buildSchedule(state.staff, year, month);
  state.schedule = records;
  state.daysInMonth = days;

  renderTotals(records);
  renderResult(records, days);
  document.getElementById('download').disabled = false;
}

function tableToSheetData(records, days) {
  const header = ['スタッフ'];
  for (let d = 1; d <= days; d += 1) header.push(`${d}日`);
  const data = [header];
  records.forEach((rec) => {
    const row = [rec.name];
    for (let d = 1; d <= days; d += 1) {
      const val = rec.schedule[d];
      row.push(val === '公*' ? '公(リクエスト)' : val);
    }
    data.push(row);
  });
  return data;
}

function downloadExcel() {
  if (!state.schedule.length) return;
  const wb = XLSX.utils.book_new();
  const data = tableToSheetData(state.schedule, state.daysInMonth);
  const ws = XLSX.utils.aoa_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'シフト');
  const fileName = `shift_${state.year}_${String(state.month).padStart(2, '0')}.xlsx`;
  XLSX.writeFile(wb, fileName);
}
