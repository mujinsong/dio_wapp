function pad(value) {
  return String(value).padStart(2, '0')
}

function localParts(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  return {
    sale_start_date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    sale_start_time: `${pad(date.getHours())}:${pad(date.getMinutes())}`
  }
}

function defaults() {
  return localParts(new Date(Date.now() + 60 * 60 * 1000))
}

function toForm(saleStartsAt) {
  const parts = saleStartsAt ? localParts(saleStartsAt) : defaults()
  return Object.assign({ schedule_enabled: Boolean(saleStartsAt) }, parts || defaults())
}

function toISO(form) {
  if (!form || !form.schedule_enabled) {
    return null
  }
  const dateText = String(form.sale_start_date || '').trim()
  const timeText = String(form.sale_start_time || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText) || !/^\d{2}:\d{2}$/.test(timeText)) {
    return ''
  }
  const [year, month, day] = dateText.split('-').map(Number)
  const [hour, minute] = timeText.split(':').map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return ''
  }
  const value = new Date(year, month - 1, day, hour, minute, 0, 0)
  if (
    Number.isNaN(value.getTime()) ||
    value.getFullYear() !== year ||
    value.getMonth() !== month - 1 ||
    value.getDate() !== day ||
    value.getHours() !== hour ||
    value.getMinutes() !== minute
  ) {
    return ''
  }
  return value.toISOString()
}

function format(saleStartsAt) {
  const parts = saleStartsAt ? localParts(saleStartsAt) : null
  return parts ? `${parts.sale_start_date} ${parts.sale_start_time}` : ''
}

function isFuture(saleStartsAt) {
  return Boolean(saleStartsAt) && new Date(saleStartsAt).getTime() > Date.now()
}

module.exports = {
  defaults,
  toForm,
  toISO,
  format,
  isFuture
}
