export const DEFAULT_PROMOTION_TIME_ZONE = "Asia/Kolkata";

export type CollectionPromotionTimeWindow = {
  start: string; // HH:mm, inclusive
  end: string;   // HH:mm, exclusive
};

export type CollectionPromotionSchedule = {
  timezone: string;
  daysOfWeek: number[]; // 0 = Sunday ... 6 = Saturday
  timeWindows: CollectionPromotionTimeWindow[];
};

const TIME_PATTERN = /^(?:([01]\d|2[0-3]):([0-5]\d)|24:00)$/;
const WEEKDAYS = new Map([
  ["Sun", 0],
  ["Mon", 1],
  ["Tue", 2],
  ["Wed", 3],
  ["Thu", 4],
  ["Fri", 5],
  ["Sat", 6],
]);

const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const parseTime = (value: unknown, fieldName: string): number => {
  if (typeof value !== "string" || !TIME_PATTERN.test(value)) {
    throw new Error(`${fieldName} must use HH:mm format`);
  }
  const [, hours, minutes] = value.match(TIME_PATTERN)!;
  if (value === "24:00") return 24 * 60;
  return Number(hours) * 60 + Number(minutes);
};

const assertValidTimeZone = (timezone: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
  } catch {
    throw new Error("schedule.timezone must be a valid IANA timezone");
  }
};

export const normalizePromotionSchedule = (
  input: unknown,
): CollectionPromotionSchedule => {
  const schedule = asObject(input);
  if (!schedule) throw new Error("schedule must be an object");

  const timezone =
    typeof schedule.timezone === "string" && schedule.timezone.trim()
      ? schedule.timezone.trim()
      : DEFAULT_PROMOTION_TIME_ZONE;
  assertValidTimeZone(timezone);

  const rawDays = Array.isArray(schedule.daysOfWeek) ? schedule.daysOfWeek : [];
  const daysOfWeek = [...new Set(rawDays.map((day) => Number(day)))];
  if (
    daysOfWeek.length === 0 ||
    daysOfWeek.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
  ) {
    throw new Error("schedule.daysOfWeek must contain one or more weekdays (0=Sun ... 6=Sat)");
  }
  daysOfWeek.sort((a, b) => a - b);

  const rawWindows = Array.isArray(schedule.timeWindows)
    ? schedule.timeWindows
    : [];
  if (rawWindows.length === 0 || rawWindows.length > 8) {
    throw new Error("schedule.timeWindows must contain between 1 and 8 time windows");
  }

  const timeWindows = rawWindows.map((window, index) => {
    const record = asObject(window);
    if (!record) throw new Error(`schedule.timeWindows[${index}] must be an object`);
    const start = record.start;
    const end = record.end;
    const startMinutes = parseTime(start, `schedule.timeWindows[${index}].start`);
    const endMinutes = parseTime(end, `schedule.timeWindows[${index}].end`);
    if (endMinutes <= startMinutes) {
      throw new Error(
        `schedule.timeWindows[${index}] must end after it starts; overnight windows are not supported`,
      );
    }
    return {
      start: String(start),
      end: String(end),
      startMinutes,
      endMinutes,
    };
  });

  timeWindows.sort((a, b) => a.startMinutes - b.startMinutes);
  for (let index = 1; index < timeWindows.length; index += 1) {
    const previous = timeWindows[index - 1];
    const current = timeWindows[index];
    if (current.startMinutes < previous.endMinutes) {
      throw new Error("schedule.timeWindows cannot overlap");
    }
  }

  return {
    timezone,
    daysOfWeek,
    timeWindows: timeWindows.map(({ start, end }) => ({ start, end })),
  };
};

export const isValidPromotionSchedule = (input: unknown): input is CollectionPromotionSchedule => {
  try {
    normalizePromotionSchedule(input);
    return true;
  } catch {
    return false;
  }
};

const getZonedClock = (now: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "0";
  return {
    weekday: WEEKDAYS.get(get("weekday")) ?? -1,
    minuteOfDay:
      Number(get("hour")) * 60 +
      Number(get("minute")) +
      Number(get("second")) / 60,
  };
};

export const isPromotionScheduleActive = (
  schedule: CollectionPromotionSchedule,
  now = new Date(),
) => {
  if (!isValidPromotionSchedule(schedule)) return false;
  const { weekday, minuteOfDay } = getZonedClock(now, schedule.timezone);
  if (!schedule.daysOfWeek.includes(weekday)) return false;

  return schedule.timeWindows.some((window) => {
    const start = parseTime(window.start, "schedule.timeWindows.start");
    const end = parseTime(window.end, "schedule.timeWindows.end");
    return minuteOfDay >= start && minuteOfDay < end;
  });
};
