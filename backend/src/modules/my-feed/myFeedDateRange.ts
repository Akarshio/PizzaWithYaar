export type MyFeedPreset =
  | "today_so_far"
  | "yesterday"
  | "week_so_far"
  | "last_week"
  | "month_so_far"
  | "last_month"
  | "custom";

export interface MyFeedDateRange {
  startAt: Date;
  endAt: Date;
  label: string;
}

export interface MyFeedDatePeriods {
  current: MyFeedDateRange;
  comparison: MyFeedDateRange;
  preset: MyFeedPreset;
  comparisonDescription: string;
  timezone: "Asia/Kolkata";
}

export class MyFeedDateRangeError extends Error {
  statusCode = 400;
}

const INDIA_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface LocalDateParts {
  year: number;
  month: number;
  day: number;
}

const getIndiaDateParts = (date: Date): LocalDateParts => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);

  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
  };
};

// A UTC midnight is used as a calendar-day serial. Convert it to the
// corresponding Asia/Kolkata instant only at the query boundary.
const calendarSerial = (year: number, month: number, day: number) =>
  Date.UTC(year, month - 1, day);

const indiaMidnightFromSerial = (serial: number) =>
  new Date(serial - INDIA_OFFSET_MS);

const formatCalendarDate = (serial: number) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(serial));

const formatRangeLabel = (start: Date, endExclusive: Date) => {
  const endInclusive = endExclusive.getTime() > start.getTime()
    ? new Date(endExclusive.getTime() - 1)
    : start;
  const startParts = getIndiaDateParts(start);
  const endParts = getIndiaDateParts(endInclusive);
  const startSerial = calendarSerial(
    startParts.year,
    startParts.month,
    startParts.day,
  );
  const endSerial = calendarSerial(
    endParts.year,
    endParts.month,
    endParts.day,
  );

  return startSerial === endSerial
    ? formatCalendarDate(startSerial)
    : `${formatCalendarDate(startSerial)} – ${formatCalendarDate(endSerial)}`;
};

const makeRange = (startSerial: number, endAt: Date): MyFeedDateRange => {
  const startAt = indiaMidnightFromSerial(startSerial);
  return {
    startAt,
    endAt,
    label: formatRangeLabel(startAt, endAt),
  };
};

const parseDateOnly = (value: string, field: string): number => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    throw new MyFeedDateRangeError(`${field} must use YYYY-MM-DD format`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const serial = calendarSerial(year, month, day);
  const parsed = new Date(serial);

  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  ) {
    throw new MyFeedDateRangeError(`${field} is not a valid calendar date`);
  }

  return serial;
};

export const buildMyFeedDatePeriods = (
  preset: MyFeedPreset,
  now = new Date(),
  customStartDate?: string,
  customEndDate?: string,
): MyFeedDatePeriods => {
  const local = getIndiaDateParts(now);
  const today = calendarSerial(local.year, local.month, local.day);
  const todayStart = indiaMidnightFromSerial(today);
  let currentStart: number;
  let currentEnd: Date;
  let comparisonStart: number;
  let comparisonEnd: Date;

  switch (preset) {
    case "today_so_far": {
      currentStart = today;
      currentEnd = now;
      const elapsed = Math.max(0, now.getTime() - todayStart.getTime());
      comparisonStart = today - DAY_MS;
      comparisonEnd = new Date(
        indiaMidnightFromSerial(comparisonStart).getTime() + elapsed,
      );
      break;
    }

    case "yesterday": {
      currentStart = today - DAY_MS;
      currentEnd = todayStart;
      comparisonStart = currentStart - DAY_MS;
      comparisonEnd = indiaMidnightFromSerial(currentStart);
      break;
    }

    case "week_so_far": {
      const dayOfWeek = new Date(today).getUTCDay();
      const daysSinceMonday = (dayOfWeek + 6) % 7;
      currentStart = today - daysSinceMonday * DAY_MS;
      currentEnd = now;
      const elapsed = Math.max(
        0,
        now.getTime() - indiaMidnightFromSerial(currentStart).getTime(),
      );
      comparisonStart = currentStart - 7 * DAY_MS;
      comparisonEnd = new Date(
        indiaMidnightFromSerial(comparisonStart).getTime() + elapsed,
      );
      break;
    }

    case "last_week": {
      const dayOfWeek = new Date(today).getUTCDay();
      const daysSinceMonday = (dayOfWeek + 6) % 7;
      const thisWeekStart = today - daysSinceMonday * DAY_MS;
      currentStart = thisWeekStart - 7 * DAY_MS;
      currentEnd = indiaMidnightFromSerial(thisWeekStart);
      comparisonStart = currentStart - 7 * DAY_MS;
      comparisonEnd = indiaMidnightFromSerial(currentStart);
      break;
    }

    case "month_so_far": {
      const thisMonthStart = calendarSerial(local.year, local.month, 1);
      const previousMonthStart = calendarSerial(local.year, local.month - 1, 1);
      currentStart = thisMonthStart;
      currentEnd = now;
      const elapsed = Math.max(
        0,
        now.getTime() - indiaMidnightFromSerial(thisMonthStart).getTime(),
      );
      comparisonStart = previousMonthStart;
      comparisonEnd = new Date(
        Math.min(
          indiaMidnightFromSerial(previousMonthStart).getTime() + elapsed,
          indiaMidnightFromSerial(thisMonthStart).getTime(),
        ),
      );
      break;
    }

    case "last_month": {
      const thisMonthStart = calendarSerial(local.year, local.month, 1);
      currentStart = calendarSerial(local.year, local.month - 1, 1);
      currentEnd = indiaMidnightFromSerial(thisMonthStart);
      comparisonStart = calendarSerial(local.year, local.month - 2, 1);
      comparisonEnd = indiaMidnightFromSerial(currentStart);
      break;
    }

    case "custom": {
      if (!customStartDate || !customEndDate) {
        throw new MyFeedDateRangeError("Custom start date and end date are required");
      }
      currentStart = parseDateOnly(customStartDate, "Start date");
      const selectedEnd = parseDateOnly(customEndDate, "End date");
      if (currentStart > selectedEnd) {
        throw new MyFeedDateRangeError("Start date must be on or before end date");
      }
      if (selectedEnd > today) {
        throw new MyFeedDateRangeError("End date cannot be in the future");
      }
      const dayCount = Math.floor((selectedEnd - currentStart) / DAY_MS) + 1;
      currentEnd = indiaMidnightFromSerial(selectedEnd + DAY_MS);
      comparisonStart = currentStart - dayCount * DAY_MS;
      comparisonEnd = indiaMidnightFromSerial(currentStart);
      break;
    }

    default:
      throw new MyFeedDateRangeError("Invalid My Feed date preset");
  }

  const current = makeRange(currentStart, currentEnd);
  const comparison = makeRange(comparisonStart, comparisonEnd);

  if (current.endAt.getTime() < current.startAt.getTime()) {
    throw new MyFeedDateRangeError("Selected date range is invalid");
  }
  if (comparison.endAt.getTime() < comparison.startAt.getTime()) {
    throw new MyFeedDateRangeError("Comparison date range is invalid");
  }

  const comparisonDescription: Record<MyFeedPreset, string> = {
    today_so_far: "Yesterday, same elapsed time",
    yesterday: "Previous day",
    week_so_far: "Last week, equivalent elapsed duration",
    last_week: "Previous week",
    month_so_far: "Last month, equivalent elapsed duration",
    last_month: "Previous month",
    custom: "Immediately preceding equal-length range",
  };

  return {
    preset,
    current,
    comparison,
    comparisonDescription: comparisonDescription[preset],
    timezone: "Asia/Kolkata",
  };
};
