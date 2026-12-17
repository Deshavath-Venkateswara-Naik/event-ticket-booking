// The API sends integers in the smallest unit of this currency.
const money = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', trailingZeroDisplay: 'stripIfInteger',
});
export const formatMoney = (amount) => money.format(amount / 100);

// Shown in the visitor's own time zone, which is therefore part of the text.
const dateTime = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
});
export const formatDateTime = (isoString) => dateTime.format(new Date(isoString));
