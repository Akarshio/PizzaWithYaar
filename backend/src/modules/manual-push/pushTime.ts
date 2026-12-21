const PUSH_TIMEZONE = "Asia/Kolkata" as const;

export const getKolkataDateParts = (value: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: PUSH_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    date: `${values.year}-${values.month}-${values.day}`,
  };
};

export const toKolkataLocalDate = (value: Date): string =>
  getKolkataDateParts(value).date;

export const getKolkataOccurrenceUtc = (localDate: string, sendTime: string): Date => {
  const dateParts = localDate.split("-").map(Number);
  const timeParts = sendTime.split(":").map(Number);
  if (dateParts.length !== 3 || timeParts.length !== 2 ||
      dateParts.some((part) => !Number.isInteger(part)) ||
      timeParts.some((part) => !Number.isInteger(part))) {
    throw new Error("Invalid Kolkata date/time");
  }
  const [year, month, day] = dateParts;
  const [hour, minute] = timeParts;
  // India has no daylight-saving transition; IST is UTC+05:30.
  return new Date(Date.UTC(year, month - 1, day, hour - 5, minute - 30));
};

export const getNextKolkataOccurrence = (sendTime: string, from = new Date()): Date => {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(sendTime)) {
    throw new Error("Send time must use 24-hour HH:mm format");
  }
  const local = getKolkataDateParts(from);
  let candidate = getKolkataOccurrenceUtc(local.date, sendTime);
  if (candidate.getTime() <= from.getTime()) {
    const nextLocalDay = new Date(Date.UTC(local.year, local.month - 1, local.day + 1));
    const nextDate = `${nextLocalDay.getUTCFullYear()}-${String(nextLocalDay.getUTCMonth() + 1).padStart(2, "0")}-${String(nextLocalDay.getUTCDate()).padStart(2, "0")}`;
    candidate = getKolkataOccurrenceUtc(nextDate, sendTime);
  }
  return candidate;
};
