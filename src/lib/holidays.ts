export interface PublicHoliday {
  date: string;
  name: string;
  tentative?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

export const toIsoDate = (y: number, m: number, d: number): string =>
  `${y}-${pad(m)}-${pad(d)}`;

export const todayIso = (): string => {
  const d = new Date();
  return toIsoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
};

const shiftUtc = (y: number, m: number, d: number, offset: number): string => {
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
};

const easterSunday = (y: number): [number, number] => {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  return [Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1];
};

const EID_DATES: Record<number, [string, string]> = {
  2025: ['2025-03-31', '2025-06-07'],
  2026: ['2026-03-20', '2026-05-27'],
  2027: ['2027-03-10', '2027-05-17'],
};

// Rwanda National & EduPulse Inter-School Network Public Holidays
export function getRwandaPublicHolidays(year: number): PublicHoliday[] {
  const list: PublicHoliday[] = [];
  const add = (date: string, name: string, tentative = false) => {
    if (!list.some((item) => item.date === date && item.name === name)) {
      list.push({ date, name, tentative });
    }
  };

  const addFixed = (m: number, d: number, name: string) => {
    add(toIsoDate(year, m, d), name);
    const weekday = new Date(Date.UTC(year, m - 1, d)).getUTCDay();
    if (weekday === 6) add(shiftUtc(year, m, d, 2), `${name} (observed)`);
    if (weekday === 0) add(shiftUtc(year, m, d, 1), `${name} (observed)`);
  };

  addFixed(1, 1, "New Year's Day");
  addFixed(1, 2, "Day after New Year's Day");
  addFixed(2, 1, "National Heroes' Day");
  addFixed(4, 7, 'Genocide Against the Tutsi Memorial Day');
  addFixed(5, 1, 'Labour Day');
  addFixed(7, 1, 'Independence Day');
  addFixed(7, 4, 'Liberation Day');

  const aug1Day = new Date(Date.UTC(year, 7, 1)).getUTCDay();
  add(toIsoDate(year, 8, 1 + ((5 - aug1Day + 7) % 7)), 'Umuganura Day');

  addFixed(8, 15, 'Assumption of Mary');
  addFixed(12, 25, 'Christmas Day');
  addFixed(12, 26, 'Boxing Day');

  const [em, ed] = easterSunday(year);
  add(shiftUtc(year, em, ed, -2), 'Good Friday');
  add(shiftUtc(year, em, ed, 1), 'Easter Monday');

  if (EID_DATES[year]) {
    add(EID_DATES[year][0], 'Eid al-Fitr', true);
    add(EID_DATES[year][1], 'Eid al-Adha', true);
  }

  return list.sort((a, b) => a.date.localeCompare(b.date));
}
