export interface MyFeedDailyPaymentTotal {
  date: string;
  sales: number;
  paidOrders: number;
}

export interface MyFeedDailySale {
  date: string;
  sales: number;
}

export interface MyFeedDailyAov {
  date: string;
  averageOrderValue: number;
  paidOrders: number;
}

export interface MyFeedDailySeries {
  dailySales: MyFeedDailySale[];
  dailyAov: MyFeedDailyAov[];
}

const formatIndiaDateKey = (date: Date): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "00";

  return `${part("year")}-${part("month")}-${part("day")}`;
};

const addCalendarDay = (dateKey: string): string => {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1))
    .toISOString()
    .slice(0, 10);
};

/**
 * Fills every Asia/Kolkata calendar date covered by an [startAt, endAt)
 * reporting range. An empty range at midnight still includes its current
 * calendar date with zero values, which keeps the Today-so-far chart stable.
 */
export const buildMyFeedDailySeries = (
  startAt: Date,
  endAt: Date,
  totals: MyFeedDailyPaymentTotal[],
): MyFeedDailySeries => {
  const firstDate = formatIndiaDateKey(startAt);
  const lastIncludedInstant = endAt.getTime() > startAt.getTime()
    ? new Date(endAt.getTime() - 1)
    : startAt;
  const lastDate = formatIndiaDateKey(lastIncludedInstant);

  const totalsByDate = new Map<string, MyFeedDailyPaymentTotal>();
  for (const item of totals) {
    const existing = totalsByDate.get(item.date);
    totalsByDate.set(item.date, {
      date: item.date,
      sales: (existing?.sales ?? 0) + Number(item.sales ?? 0),
      paidOrders: (existing?.paidOrders ?? 0) + Number(item.paidOrders ?? 0),
    });
  }

  const dailySales: MyFeedDailySale[] = [];
  const dailyAov: MyFeedDailyAov[] = [];

  for (let date = firstDate; date <= lastDate; date = addCalendarDay(date)) {
    const day = totalsByDate.get(date);
    const sales = Number(day?.sales ?? 0);
    const paidOrders = Number(day?.paidOrders ?? 0);

    dailySales.push({ date, sales });
    dailyAov.push({
      date,
      averageOrderValue: paidOrders > 0 ? sales / paidOrders : 0,
      paidOrders,
    });
  }

  return { dailySales, dailyAov };
};
